use crate::engine::StepdRuntime;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Path, Query, State};
use axum::http::{header, StatusCode};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use chrono::Utc;
use futures::{SinkExt, StreamExt};
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::Arc;
use stepd_core::{
    AppSettings, BodyPosition, ClientCommand, Language, MuscleGameId, PatientProfile,
    SensorConnectionState, ServerEvent, SessionRecord, SessionType, SimulatorScenario,
};
use stepd_games::muscle_game_catalog;
use tower_http::cors::CorsLayer;
use tower_http::services::ServeDir;
use uuid::Uuid;

fn load_kiosk_index_html(frontend_dir: &std::path::Path) -> String {
    let patient_index = frontend_dir.join("apps").join("patient").join("index.html");
    let root_index = frontend_dir.join("index.html");
    let chosen = if patient_index.is_file() {
        patient_index
    } else {
        root_index
    };
    let raw = std::fs::read_to_string(&chosen).unwrap_or_else(|_| {
        "<!doctype html><html><head><title>StepD Box</title></head><body><div id=\"root\">StepD Box UI not built</div></body></html>".to_string()
    });
    let flag = "<script>window.__STEPD_BOX_KIOSK__=true;</script>";
    if raw.contains("<head>") {
        raw.replacen("<head>", &format!("<head>{flag}"), 1)
    } else {
        format!("{flag}{raw}")
    }
}

pub fn build_router(runtime: StepdRuntime, assets_dir: PathBuf, frontend_dir: PathBuf) -> Router {
    let kiosk_html = Arc::new(load_kiosk_index_html(&frontend_dir));
    let frontend_assets = frontend_dir.join("assets");
    let assets_service = ServeDir::new(frontend_assets).fallback(ServeDir::new(assets_dir));
    let fallback_html = Arc::clone(&kiosk_html);
    let root_html = Arc::clone(&kiosk_html);
    let spa_service = ServeDir::new(&frontend_dir)
        .append_index_html_on_directories(false)
        .fallback(get(move || {
            let html = Arc::clone(&fallback_html);
            async move { Html((*html).clone()) }
        }));

    Router::new()
        .route(
            "/",
            get(move || {
                let html = Arc::clone(&root_html);
                async move { Html((*html).clone()) }
            }),
        )
        .route("/api/health", get(health))
        .route("/api/bootstrap", get(bootstrap))
        .route("/api/games", get(get_games_catalog))
        .route("/api/sensors", get(get_sensors))
        .route("/api/sensors/scan", post(scan_sensors))
        .route("/api/sensors/reconnect", post(reconnect_sensors))
        .route("/api/sensors/role", post(set_sensor_role))
        .route("/api/sensors/identify", post(identify_sensor))
        .route("/api/calibration/start", post(start_calibration))
        .route("/api/calibration/cancel", post(cancel_calibration))
        .route("/api/session/start", post(start_session))
        .route("/api/session/start-game", post(start_muscle_game))
        .route("/api/session/pause", post(pause_session))
        .route("/api/session/resume", post(resume_session))
        .route("/api/session/stop", post(stop_session))
        .route("/api/simulator", post(set_simulator))
        .route("/api/sessions", get(list_sessions))
        .route("/api/sessions/:id", get(get_session))
        .route("/api/sessions/:id/export.csv", get(export_session_csv))
        .route("/api/scoreboard", get(get_scoreboard))
        .route("/api/profiles", get(list_profiles).post(upsert_profile))
        .route("/api/settings", get(get_settings).put(update_settings))
        .route("/ws", get(ws_handler))
        .nest_service("/assets", assets_service)
        .fallback_service(spa_service)
        .layer(CorsLayer::permissive())
        .with_state(runtime)
}

async fn health(State(rt): State<StepdRuntime>) -> Json<Value> {
    let g = rt.inner.lock().await;
    let sensors = g.sensor_hub.statuses();
    let streaming_count = sensors
        .iter()
        .filter(|s| s.state == SensorConnectionState::Streaming)
        .count();
    Json(json!({
        "ok": true,
        "product": "StepD Box",
        "protocol": "stepd-mg24-v1",
        "version": env!("CARGO_PKG_VERSION"),
        "arch": std::env::consts::ARCH,
        "os": std::env::consts::OS,
        "uptime_seconds": g.started_instant.elapsed().as_secs(),
        "system_state": g.state,
        "transport_mode": g.config.transport_mode,
        "simulator_scenario": g.simulator.scenario(),
        "streaming_sensors": streaming_count,
        "offline_mode": true,
    }))
}

async fn get_games_catalog() -> Json<Value> {
    Json(json!({ "games": muscle_game_catalog() }))
}

async fn bootstrap(State(rt): State<StepdRuntime>) -> Result<Json<Value>, ApiError> {
    let g = rt.inner.lock().await;
    let profiles = g.storage.list_profiles()?;
    let active_profile = profiles
        .iter()
        .find(|p| p.id == g.settings.active_profile_id)
        .or_else(|| profiles.first())
        .cloned();
    let pid = active_profile
        .as_ref()
        .map(|p| p.id.clone())
        .unwrap_or_else(|| "default-senior".to_string());
    let scoreboard = g.storage.get_daily_scoreboard(&pid)?;
    let recent_sessions = g.storage.list_sessions(&pid, 25)?;

    Ok(Json(json!({
        "system_state": g.state,
        "active_session_type": g.active_game.as_ref().map(|a| a.session_type()),
        "active_game_id": g.active_game.as_ref().and_then(|a| a.muscle_game_id()),
        "game_snapshot": g.active_game.as_ref().map(|a| a.snapshot()),
        "simulator_scenario": g.simulator.scenario(),
        "settings": g.settings,
        "profiles": profiles,
        "active_profile": active_profile,
        "sensors": g.sensor_hub.statuses(),
        "telemetry": g.latest_telemetry,
        "games_catalog": muscle_game_catalog(),
        "scoreboard": scoreboard,
        "recent_sessions": recent_sessions,
        "last_completed_session": g.last_completed_session,
    })))
}

async fn get_sensors(State(rt): State<StepdRuntime>) -> Json<Value> {
    let sensors = rt.get_sensors().await;
    Json(json!({ "sensors": sensors }))
}

async fn scan_sensors(State(rt): State<StepdRuntime>) -> Result<Json<Value>, ApiError> {
    rt.handle_command(ClientCommand::ScanSensors).await?;
    Ok(Json(json!({ "ok": true })))
}

async fn reconnect_sensors(State(rt): State<StepdRuntime>) -> Result<Json<Value>, ApiError> {
    rt.handle_command(ClientCommand::ReconnectSensors).await?;
    Ok(Json(json!({ "ok": true })))
}

#[derive(Debug, Deserialize)]
struct SetRoleBody {
    device_id: String,
    position: BodyPosition,
}

async fn set_sensor_role(
    State(rt): State<StepdRuntime>,
    Json(body): Json<SetRoleBody>,
) -> Result<Json<Value>, ApiError> {
    rt.handle_command(ClientCommand::SetSensorRole {
        device_id: body.device_id,
        position: body.position,
    })
    .await?;
    Ok(Json(json!({ "ok": true })))
}

#[derive(Debug, Deserialize)]
struct IdentifyBody {
    device_id: String,
    #[serde(default = "default_identify_secs")]
    seconds: u8,
}

fn default_identify_secs() -> u8 {
    3
}

async fn identify_sensor(
    State(rt): State<StepdRuntime>,
    Json(body): Json<IdentifyBody>,
) -> Result<Json<Value>, ApiError> {
    rt.handle_command(ClientCommand::IdentifySensor {
        device_id: body.device_id,
        seconds: body.seconds,
    })
    .await?;
    Ok(Json(json!({ "ok": true })))
}

async fn start_calibration(State(rt): State<StepdRuntime>) -> Result<Json<Value>, ApiError> {
    rt.handle_command(ClientCommand::StartCalibration).await?;
    Ok(Json(json!({ "ok": true })))
}

async fn cancel_calibration(State(rt): State<StepdRuntime>) -> Result<Json<Value>, ApiError> {
    rt.handle_command(ClientCommand::CancelCalibration).await?;
    Ok(Json(json!({ "ok": true })))
}

#[derive(Debug, Deserialize)]
struct StartSessionBody {
    session_type: SessionType,
    #[serde(default)]
    config: Value,
}

async fn start_session(
    State(rt): State<StepdRuntime>,
    Json(body): Json<StartSessionBody>,
) -> Result<Json<Value>, ApiError> {
    rt.handle_command(ClientCommand::StartSession {
        session_type: body.session_type,
        config: body.config,
    })
    .await?;
    Ok(Json(json!({ "ok": true })))
}

#[derive(Debug, Deserialize)]
struct StartMuscleGameBody {
    game_id: MuscleGameId,
    #[serde(default)]
    level: u8,
    #[serde(default)]
    manual_mode: bool,
}

async fn start_muscle_game(
    State(rt): State<StepdRuntime>,
    Json(body): Json<StartMuscleGameBody>,
) -> Result<Json<Value>, ApiError> {
    rt.handle_command(ClientCommand::StartMuscleGame {
        game_id: body.game_id,
        level: body.level,
        manual_mode: body.manual_mode,
    })
    .await?;
    Ok(Json(json!({ "ok": true })))
}

async fn pause_session(State(rt): State<StepdRuntime>) -> Result<Json<Value>, ApiError> {
    rt.handle_command(ClientCommand::PauseSession).await?;
    Ok(Json(json!({ "ok": true })))
}

async fn resume_session(State(rt): State<StepdRuntime>) -> Result<Json<Value>, ApiError> {
    rt.handle_command(ClientCommand::ResumeSession).await?;
    Ok(Json(json!({ "ok": true })))
}

async fn stop_session(State(rt): State<StepdRuntime>) -> Result<Json<Value>, ApiError> {
    rt.handle_command(ClientCommand::StopSession).await?;
    let last: Option<SessionRecord> = rt.inner.lock().await.last_completed_session.clone();
    Ok(Json(json!({ "ok": true, "session": last })))
}

#[derive(Debug, Deserialize)]
struct SimulatorBody {
    scenario: SimulatorScenario,
}

async fn set_simulator(
    State(rt): State<StepdRuntime>,
    Json(body): Json<SimulatorBody>,
) -> Result<Json<Value>, ApiError> {
    rt.handle_command(ClientCommand::SetSimulatorScenario {
        scenario: body.scenario,
    })
    .await?;
    Ok(Json(json!({ "ok": true, "scenario": body.scenario })))
}

#[derive(Debug, Deserialize)]
struct ListSessionsQuery {
    limit: Option<usize>,
}

async fn list_sessions(
    State(rt): State<StepdRuntime>,
    Query(q): Query<ListSessionsQuery>,
) -> Result<Json<Value>, ApiError> {
    let g = rt.inner.lock().await;
    let sessions = g
        .storage
        .list_sessions(&g.settings.active_profile_id, q.limit.unwrap_or(50))?;
    Ok(Json(json!({ "sessions": sessions })))
}

async fn get_session(
    State(rt): State<StepdRuntime>,
    Path(id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let g = rt.inner.lock().await;
    let Some((session, cycles)) = g.storage.get_session(&id)? else {
        return Err(ApiError::not_found("session not found"));
    };
    Ok(Json(json!({ "session": session, "gait_metrics": cycles })))
}

async fn export_session_csv(
    State(rt): State<StepdRuntime>,
    Path(id): Path<String>,
) -> Result<Response, ApiError> {
    let g = rt.inner.lock().await;
    let csv = g.storage.export_session_csv(&id)?;
    Ok((
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "text/csv; charset=utf-8"),
            (
                header::CONTENT_DISPOSITION,
                "attachment; filename=\"stepd-session.csv\"",
            ),
        ],
        csv,
    )
        .into_response())
}

async fn get_scoreboard(State(rt): State<StepdRuntime>) -> Result<Json<Value>, ApiError> {
    let g = rt.inner.lock().await;
    let board = g
        .storage
        .get_daily_scoreboard(&g.settings.active_profile_id)?;
    Ok(Json(json!(board)))
}

async fn list_profiles(State(rt): State<StepdRuntime>) -> Result<Json<Value>, ApiError> {
    let g = rt.inner.lock().await;
    let profiles = g.storage.list_profiles()?;
    Ok(Json(json!({ "profiles": profiles })))
}

#[derive(Debug, Deserialize)]
struct UpsertProfileBody {
    id: Option<String>,
    full_name: String,
    height_cm: f64,
    shank_length_cm: Option<f64>,
    daily_step_goal: u32,
    language: Language,
}

async fn upsert_profile(
    State(rt): State<StepdRuntime>,
    Json(body): Json<UpsertProfileBody>,
) -> Result<Json<Value>, ApiError> {
    let now = Utc::now().to_rfc3339();
    let profile = PatientProfile {
        id: body.id.unwrap_or_else(|| Uuid::new_v4().to_string()),
        full_name: body.full_name.trim().to_string(),
        height_cm: body.height_cm.clamp(90.0, 220.0),
        shank_length_cm: body.shank_length_cm,
        daily_step_goal: body.daily_step_goal.clamp(50, 20_000),
        language: body.language,
        created_at: now.clone(),
        updated_at: now,
    };
    let g = rt.inner.lock().await;
    g.storage.upsert_profile(&profile)?;
    Ok(Json(json!({ "profile": profile })))
}

async fn get_settings(State(rt): State<StepdRuntime>) -> Json<AppSettings> {
    Json(rt.inner.lock().await.settings.clone())
}

async fn update_settings(
    State(rt): State<StepdRuntime>,
    Json(settings): Json<AppSettings>,
) -> Result<Json<AppSettings>, ApiError> {
    let mut g = rt.inner.lock().await;
    g.storage.save_settings(&settings)?;
    if let Some(tx) = &g.ble_cmd_tx {
        let _ = tx.try_send(stepd_ble::native_ble::BleCommand::SetAutoReconnect(
            settings.auto_reconnect_ble,
        ));
    }
    g.settings = settings.clone();
    Ok(Json(settings))
}

async fn ws_handler(ws: WebSocketUpgrade, State(rt): State<StepdRuntime>) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_ws(socket, rt))
}

async fn handle_ws(socket: WebSocket, rt: StepdRuntime) {
    let (mut sender, mut receiver) = socket.split();
    let mut rx = rt.events_tx.subscribe();

    {
        let g = rt.inner.lock().await;
        let init_events = vec![
            ServerEvent::SystemStateChanged {
                state: g.state,
                active_session_type: g.active_game.as_ref().map(|a| a.session_type()),
                active_game_id: g.active_game.as_ref().and_then(|a| a.muscle_game_id()),
                simulator_scenario: g.simulator.scenario(),
            },
            ServerEvent::SensorsUpdated {
                sensors: g.sensor_hub.statuses(),
            },
        ];
        for ev in init_events {
            if let Ok(txt) = serde_json::to_string(&ev) {
                let _ = sender.send(Message::Text(txt)).await;
            }
        }
    }

    let send_task = tokio::spawn(async move {
        while let Ok(ev) = rx.recv().await {
            if let Ok(txt) = serde_json::to_string(&ev) {
                if sender.send(Message::Text(txt)).await.is_err() {
                    break;
                }
            }
        }
    });

    while let Some(Ok(msg)) = receiver.next().await {
        if let Message::Text(txt) = msg {
            match serde_json::from_str::<ClientCommand>(&txt) {
                Ok(cmd) => {
                    if let Err(err) = rt.handle_command(cmd).await {
                        let _ = rt.events_tx.send(ServerEvent::Error {
                            message: err.to_string(),
                        });
                    }
                }
                Err(err) => {
                    let _ = rt.events_tx.send(ServerEvent::Error {
                        message: format!("invalid command payload: {err}"),
                    });
                }
            }
        }
    }

    send_task.abort();
}

struct ApiError {
    status: StatusCode,
    message: String,
}

impl ApiError {
    fn not_found(msg: &str) -> Self {
        Self {
            status: StatusCode::NOT_FOUND,
            message: msg.to_string(),
        }
    }
}

impl From<stepd_core::StepdError> for ApiError {
    fn from(value: stepd_core::StepdError) -> Self {
        let status = match value {
            stepd_core::StepdError::NotFound(_) => StatusCode::NOT_FOUND,
            stepd_core::StepdError::InvalidInput(_)
            | stepd_core::StepdError::InvalidStateTransition { .. } => StatusCode::BAD_REQUEST,
            _ => StatusCode::INTERNAL_SERVER_ERROR,
        };
        Self {
            status,
            message: value.to_string(),
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.status, Json(json!({ "error": self.message }))).into_response()
    }
}
