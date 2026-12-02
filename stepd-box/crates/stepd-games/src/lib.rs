//! Unified rehabilitation game & therapy state machines in pure Rust (`refactor/stepd-clean`).
//!
//! Powers:
//! - Free Walk (5m walkway + offline AI coach + local Avatar clips + gait analytics)
//! - All 9 StepD Muscle Games (`watering`, `marble`, `sunrise`, `lantern`, `march`, `bell`, `mango`, `bridge`, `scale`)

pub mod catalog;
pub mod free_walk;
pub mod muscle_engine;

pub use catalog::*;
pub use free_walk::*;
pub use muscle_engine::*;

use serde_json::{json, Value};
use stepd_ai::{generate_session_recap, ClinicalThresholds};
use stepd_core::{
    AudioCue, ClinicalRiskAssessment, CoachEvent, GaitCycleMetric, LiveTelemetrySnapshot,
    MuscleGameId, SensorStatus, SessionSummary, SessionType, VoiceCueEvent,
};

#[derive(Debug, Default)]
pub struct GameTickOutput {
    pub audio_cues: Vec<AudioCue>,
    pub coach_events: Vec<CoachEvent>,
    pub voice_cues: Vec<VoiceCueEvent>,
    pub completed_now: bool,
}

#[derive(Debug, Clone)]
pub enum ActiveGame {
    FreeWalk(Box<FreeWalkGame>),
    MuscleGame(Box<MuscleGameEngine>),
}

impl ActiveGame {
    pub fn free_walk(thresholds: ClinicalThresholds, is_real_device: bool) -> Self {
        Self::FreeWalk(Box::new(FreeWalkGame::new(thresholds, is_real_device)))
    }

    pub fn muscle_game(
        game_id: MuscleGameId,
        level: u8,
        manual_mode: bool,
        is_real_device: bool,
    ) -> Self {
        Self::MuscleGame(Box::new(MuscleGameEngine::new(
            game_id,
            level,
            manual_mode,
            is_real_device,
        )))
    }

    pub fn session_type(&self) -> SessionType {
        match self {
            Self::FreeWalk(_) => SessionType::FreeWalk,
            Self::MuscleGame(_) => SessionType::MuscleGame,
        }
    }

    pub fn muscle_game_id(&self) -> Option<MuscleGameId> {
        match self {
            Self::FreeWalk(_) => None,
            Self::MuscleGame(g) => Some(g.game_id()),
        }
    }

    pub fn on_start(&mut self, now_ms: u64) -> GameTickOutput {
        let mut out = GameTickOutput::default();
        if let Self::FreeWalk(g) = self {
            if let Some(ev) = g.start(now_ms) {
                out.coach_events.push(ev);
            }
        }
        out
    }

    pub fn set_manual_input(&mut self, value_x: f64, value_y: f64) {
        if let Self::MuscleGame(g) = self {
            g.set_manual_input(value_x, value_y);
        }
    }

    pub fn on_gait_cycle(&mut self, cycle: &GaitCycleMetric, now_ms: u64) -> GameTickOutput {
        let mut out = GameTickOutput::default();
        if let Self::FreeWalk(g) = self {
            if let Some(ev) = g.on_gait_cycle(cycle, now_ms) {
                out.coach_events.push(ev);
            }
        }
        out
    }

    pub fn on_walkway_yaw(&mut self, yaw_deg: f64, now_ms: u64) -> GameTickOutput {
        let mut out = GameTickOutput::default();
        if let Self::FreeWalk(g) = self {
            for ev in g.ingest_yaw(yaw_deg, now_ms) {
                out.coach_events.push(ev);
            }
        }
        out
    }

    pub fn tick(
        &mut self,
        dt_s: f64,
        now_ms: u64,
        telemetry: &LiveTelemetrySnapshot,
    ) -> GameTickOutput {
        let mut out = GameTickOutput::default();
        match self {
            Self::FreeWalk(g) => g.tick(dt_s, now_ms, telemetry, &mut out),
            Self::MuscleGame(g) => g.tick(dt_s, telemetry, &mut out),
        }
        out
    }

    pub fn snapshot(&self) -> Value {
        match self {
            Self::FreeWalk(g) => json!(g.snapshot()),
            Self::MuscleGame(g) => json!(g.snapshot()),
        }
    }

    pub fn muscle_progress_update(&self) -> Option<(MuscleGameId, u8, u8, u32)> {
        if let Self::MuscleGame(g) = self {
            if g.is_completed() {
                return Some((g.game_id(), g.level(), g.stars(), g.points()));
            }
        }
        None
    }

    pub fn build_summary(
        &self,
        cycles: &[GaitCycleMetric],
        symmetry: Option<f64>,
        cv_pct: Option<f64>,
        risk: Option<ClinicalRiskAssessment>,
        sensors: &[SensorStatus],
    ) -> SessionSummary {
        let mut summary = match self {
            Self::FreeWalk(g) => g.build_summary(cycles, symmetry, cv_pct),
            Self::MuscleGame(g) => g.build_summary(sensors),
        };
        summary.stride_time_cv_pct = cv_pct;
        summary.ai_risk = risk.clone();
        let (recap_th, recap_en) =
            generate_session_recap(self.session_type(), &summary, risk.as_ref());
        summary.coach_recap_th = Some(recap_th);
        summary.coach_recap_en = Some(recap_en);
        summary
    }
}

pub(crate) fn avg_cycles(cycles: &[GaitCycleMetric], f: fn(&GaitCycleMetric) -> f64) -> Option<f64> {
    if cycles.is_empty() {
        return None;
    }
    Some(cycles.iter().map(f).sum::<f64>() / cycles.len() as f64)
}
