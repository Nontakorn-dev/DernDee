use axum::body::{to_bytes, Body};
use axum::http::{Request, StatusCode};
use serde_json::{json, Value};
use std::path::PathBuf;
use stepd_ai::{ClinicalThresholds, CoachProtocol, OfflineCoachOrchestrator};
use stepd_core::{BoxConfig, LiveTelemetrySnapshot, MuscleGameId, TransportMode};
use stepd_gait::WalkwayTracker;
use stepd_games::{ExercisePhase, GameTickOutput, MuscleGameEngine};
use stepd_server::api::build_router;
use stepd_server::engine::StepdRuntime;
use stepd_storage::Storage;
use tower::ServiceExt;

#[test]
fn marble_2d_completes_all_6_directions_and_scores() {
    let mut g = MuscleGameEngine::new(MuscleGameId::Marble, 0, false, true);
    let mut out = GameTickOutput::default();
    let rest = LiveTelemetrySnapshot {
        trunk_lean_deg: Some([0.0, 0.0]),
        ..Default::default()
    };
    for _ in 0..180 {
        g.tick(0.02, &rest, &mut out);
    }
    assert_eq!(g.snapshot().phase, ExercisePhase::Ready);

    for _ in 0..6 {
        // Settle at home
        for _ in 0..35 {
            g.tick(0.02, &rest, &mut out);
        }
        let tgt = g.snapshot().target_2d.expect("2D target");
        let hold_tel = LiveTelemetrySnapshot {
            trunk_lean_deg: Some([tgt[0] * 18.0, tgt[1] * 18.0]),
            ..Default::default()
        };
        for _ in 0..115 {
            g.tick(0.02, &hold_tel, &mut out);
        }
        for _ in 0..65 {
            g.tick(0.02, &rest, &mut out);
        }
    }
    assert!(g.is_completed());
    assert!(g.stars() >= 2);
}

#[test]
fn scale_force_plate_alternates_right_and_left_weight_shifts() {
    let mut g = MuscleGameEngine::new(MuscleGameId::Scale, 0, false, true);
    let mut out = GameTickOutput::default();
    let center = LiveTelemetrySnapshot {
        force_left_kg: Some(32.0),
        force_right_kg: Some(32.0),
        ..Default::default()
    };
    for _ in 0..180 {
        g.tick(0.02, &center, &mut out);
    }

    for rep in 0..8u32 {
        for _ in 0..30 {
            g.tick(0.02, &center, &mut out);
        }
        let shift = if rep.is_multiple_of(2) {
            LiveTelemetrySnapshot {
                force_left_kg: Some(17.0),
                force_right_kg: Some(47.0), // 73.4% right
                ..Default::default()
            }
        } else {
            LiveTelemetrySnapshot {
                force_left_kg: Some(47.0),
                force_right_kg: Some(17.0), // 73.4% left
                ..Default::default()
            }
        };
        for _ in 0..115 {
            g.tick(0.02, &shift, &mut out);
        }
        for _ in 0..65 {
            g.tick(0.02, &center, &mut out);
        }
    }
    assert!(g.is_completed());
    assert_eq!(g.snapshot().rep, 8);
}

#[test]
fn walkway_and_offline_coach_handle_near_end_and_180_turn() {
    let mut w = WalkwayTracker::new(5.0);
    let thresholds = ClinicalThresholds {
        min_clearance_m: 0.022,
        min_step_length_m: 0.35,
        walkway_min_step_length_m: 0.40,
        min_cadence_spm: 65.0,
        walkway_min_cadence_spm: 70.0,
        walkway_min_speed_mps: 0.50,
        min_symmetry_pct: 85.0,
    };
    let mut coach = OfflineCoachOrchestrator::new(CoachProtocol::Walkway5m, thresholds);
    assert!(coach.emit_greeting(0).is_some());

    w.ingest_yaw(0.0, 100.0);
    let ev = w.ingest_steps(9, 4500.0);
    assert!(matches!(ev, Some(stepd_gait::WalkwayEvent::NearEnd { .. })));

    assert!(w.ingest_yaw(80.0, 5000.0).is_none());
    assert!(w.ingest_yaw(155.0, 5250.0).is_none());
    let turn_ev = w.ingest_yaw(175.0, 5550.0);
    assert!(matches!(
        turn_ev,
        Some(stepd_gait::WalkwayEvent::TurnCompleted(_))
    ));
    let cues = coach.on_walkway_event(turn_ev.as_ref().unwrap(), 5550);
    assert_eq!(cues.len(), 1);
    assert!(cues[0].intent.starts_with("walkway_"));
}

#[tokio::test]
async fn http_api_health_bootstrap_and_games_catalog_work() {
    let cfg = BoxConfig {
        transport_mode: TransportMode::Simulator,
        ..Default::default()
    };
    let storage = Storage::open_in_memory().unwrap();
    let rt = StepdRuntime::new(cfg, storage).unwrap();
    let app = build_router(rt, PathBuf::from("./assets"), PathBuf::from("./frontend/dist"));

    let resp = app
        .clone()
        .oneshot(Request::builder().uri("/api/health").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body = to_bytes(resp.into_body(), 1024 * 1024).await.unwrap();
    let parsed: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(parsed["ok"], json!(true));
    assert_eq!(parsed["protocol"], json!("stepd-mg24-v1"));
    assert_eq!(parsed["offline_mode"], json!(true));

    let resp2 = app
        .oneshot(
            Request::builder()
                .uri("/api/bootstrap")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp2.status(), StatusCode::OK);
    let body2 = to_bytes(resp2.into_body(), 1024 * 1024).await.unwrap();
    let boot: Value = serde_json::from_slice(&body2).unwrap();
    assert_eq!(boot["system_state"], json!("ready"));
    assert_eq!(boot["sensors"].as_array().unwrap().len(), 8);
    assert_eq!(boot["games_catalog"].as_array().unwrap().len(), 9);
}
