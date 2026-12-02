use serde_json::json;
use std::time::Duration;
use stepd_core::{
    BoxConfig, ClientCommand, MuscleGameId, SessionType, SimulatorScenario, SystemState,
    TransportMode,
};
use stepd_server::engine::StepdRuntime;
use stepd_storage::Storage;

fn make_sim_runtime() -> StepdRuntime {
    let cfg = BoxConfig {
        transport_mode: TransportMode::Simulator,
        ..Default::default()
    };
    let storage = Storage::open_in_memory().expect("in-memory storage");
    StepdRuntime::new(cfg, storage).expect("runtime creation")
}

#[tokio::test]
async fn e2e_mg24_calibration_and_free_walk_session_persists_with_ai_recap() {
    let rt = make_sim_runtime();
    rt.spawn_background_tasks().await;

    rt.handle_command(ClientCommand::SetSimulatorScenario {
        scenario: SimulatorScenario::IdleStanding,
    })
    .await
    .unwrap();
    tokio::time::sleep(Duration::from_millis(200)).await;

    rt.handle_command(ClientCommand::StartCalibration)
        .await
        .unwrap();
    assert_eq!(rt.inner.lock().await.state, SystemState::Calibrating);

    tokio::time::sleep(Duration::from_millis(3350)).await;
    assert_eq!(rt.inner.lock().await.state, SystemState::Ready);

    let sensors = rt.get_sensors().await;
    assert!(sensors.iter().any(|s| s.calibrated));
    assert!(sensors.iter().any(|s| s.battery_pct == Some(88)));

    rt.handle_command(ClientCommand::SetSimulatorScenario {
        scenario: SimulatorScenario::NormalWalk,
    })
    .await
    .unwrap();
    rt.handle_command(ClientCommand::StartSession {
        session_type: SessionType::FreeWalk,
        config: json!({}),
    })
    .await
    .unwrap();
    assert_eq!(rt.inner.lock().await.state, SystemState::ActiveSession);

    tokio::time::sleep(Duration::from_millis(4200)).await;

    rt.handle_command(ClientCommand::PauseSession).await.unwrap();
    assert_eq!(rt.inner.lock().await.state, SystemState::SessionPaused);
    rt.handle_command(ClientCommand::ResumeSession).await.unwrap();
    assert_eq!(rt.inner.lock().await.state, SystemState::ActiveSession);

    rt.handle_command(ClientCommand::StopSession).await.unwrap();
    assert_eq!(rt.inner.lock().await.state, SystemState::Summary);

    let g = rt.inner.lock().await;
    let rec = g.last_completed_session.as_ref().unwrap();
    assert_eq!(rec.session_type, SessionType::FreeWalk);
    assert!(rec.summary.total_steps >= 2);
    assert!(rec.summary.coach_recap_th.is_some());
    assert!(rec.summary.ai_risk.is_some());

    let loaded = g.storage.get_session(&rec.id).unwrap().unwrap();
    assert!(!loaded.1.is_empty());
    let csv = g.storage.export_session_csv(&rec.id).unwrap();
    assert!(csv.lines().count() >= 2);
}

#[tokio::test]
async fn e2e_muscle_game_watering_starts_runs_and_saves_stepd_exercise_v1() {
    let rt = make_sim_runtime();
    rt.spawn_background_tasks().await;

    rt.handle_command(ClientCommand::SetSimulatorScenario {
        scenario: SimulatorScenario::WateringTrunkLean,
    })
    .await
    .unwrap();
    rt.handle_command(ClientCommand::StartMuscleGame {
        game_id: MuscleGameId::Watering,
        level: 0,
        manual_mode: false,
    })
    .await
    .unwrap();

    tokio::time::sleep(Duration::from_millis(600)).await;
    rt.handle_command(ClientCommand::StopSession).await.unwrap();

    let g = rt.inner.lock().await;
    let rec = g.last_completed_session.as_ref().unwrap();
    assert_eq!(rec.session_type, SessionType::MuscleGame);
    assert_eq!(rec.summary.details["schema"], json!("stepd.exercise.v1"));
    assert_eq!(rec.summary.details["game_id"], json!("watering"));
    assert!(rec.summary.coach_recap_th.is_some());
}

#[tokio::test]
async fn strict_ble_mode_rejects_simulator_override() {
    let cfg = BoxConfig {
        transport_mode: TransportMode::Ble,
        ..Default::default()
    };
    let storage = Storage::open_in_memory().unwrap();
    let rt = StepdRuntime::new(cfg, storage).unwrap();
    let res = rt
        .handle_command(ClientCommand::SetSimulatorScenario {
            scenario: SimulatorScenario::NormalWalk,
        })
        .await;
    assert!(res.is_err());
}
