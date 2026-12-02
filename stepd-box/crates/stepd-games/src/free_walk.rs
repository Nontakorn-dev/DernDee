use crate::{avg_cycles, GameTickOutput};
use serde::{Deserialize, Serialize};
use serde_json::json;
use stepd_ai::{ClinicalThresholds, CoachProtocol, OfflineCoachOrchestrator};
use stepd_core::{
    AvatarClipId, CoachEvent, GaitCycleMetric, LiveTelemetrySnapshot, SessionSummary,
};
use stepd_gait::{WalkwaySnapshot, WalkwayTracker};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FreeWalkSnapshot {
    pub elapsed_s: f64,
    pub total_steps: u32,
    pub walkway: WalkwaySnapshot,
    pub cadence_spm: f64,
    pub speed_mps: f64,
    pub step_length_m: f64,
    pub stride_length_m: f64,
    pub clearance_cm: f64,
    pub symmetry_percent: Option<f64>,
    pub active_clip: AvatarClipId,
    pub active_message_th: String,
    pub active_message_en: String,
}

#[derive(Debug, Clone)]
pub struct FreeWalkGame {
    elapsed_s: f64,
    total_steps: u32,
    walkway: WalkwayTracker,
    coach: OfflineCoachOrchestrator,
    last_telemetry: LiveTelemetrySnapshot,
    active_clip: AvatarClipId,
    active_message_th: String,
    active_message_en: String,
    clip_expires_at_ms: u64,
    is_real_device: bool,
}

impl FreeWalkGame {
    pub fn new(thresholds: ClinicalThresholds, is_real_device: bool) -> Self {
        Self {
            elapsed_s: 0.0,
            total_steps: 0,
            walkway: WalkwayTracker::default(),
            coach: OfflineCoachOrchestrator::new(CoachProtocol::Walkway5m, thresholds),
            last_telemetry: LiveTelemetrySnapshot::default(),
            active_clip: AvatarClipId::Idle,
            active_message_th: String::new(),
            active_message_en: String::new(),
            clip_expires_at_ms: 0,
            is_real_device,
        }
    }

    pub fn start(&mut self, now_ms: u64) -> Option<CoachEvent> {
        let ev = self.coach.emit_greeting(now_ms)?;
        self.apply_coach_event(&ev, now_ms);
        Some(ev)
    }

    pub fn on_gait_cycle(&mut self, cycle: &GaitCycleMetric, now_ms: u64) -> Option<CoachEvent> {
        let ev = self.coach.on_gait_cycle(cycle, now_ms)?;
        self.apply_coach_event(&ev, now_ms);
        Some(ev)
    }

    pub fn ingest_yaw(&mut self, yaw_deg: f64, now_ms: u64) -> Vec<CoachEvent> {
        if let Some(w_ev) = self.walkway.ingest_yaw(yaw_deg, now_ms as f64) {
            let cues = self.coach.on_walkway_event(&w_ev, now_ms);
            if let Some(last) = cues.last() {
                self.apply_coach_event(last, now_ms);
            }
            return cues;
        }
        Vec::new()
    }

    pub fn tick(
        &mut self,
        dt_s: f64,
        now_ms: u64,
        telemetry: &LiveTelemetrySnapshot,
        out: &mut GameTickOutput,
    ) {
        self.elapsed_s += dt_s;
        self.total_steps = telemetry.total_steps;
        self.last_telemetry = telemetry.clone();

        if let Some(w_ev) = self.walkway.ingest_steps(telemetry.total_steps, now_ms as f64) {
            for cue in self.coach.on_walkway_event(&w_ev, now_ms) {
                self.apply_coach_event(&cue, now_ms);
                out.coach_events.push(cue);
            }
        }

        if let Some(idle_cue) = self.coach.check_idle(now_ms) {
            self.apply_coach_event(&idle_cue, now_ms);
            out.coach_events.push(idle_cue);
        }

        if self.active_clip != AvatarClipId::Idle && now_ms >= self.clip_expires_at_ms {
            self.active_clip = AvatarClipId::Idle;
        }
    }

    fn apply_coach_event(&mut self, ev: &CoachEvent, now_ms: u64) {
        self.active_clip = ev.clip;
        self.active_message_th = ev.message_th.clone();
        self.active_message_en = ev.message_en.clone();
        self.clip_expires_at_ms = now_ms + 7000;
    }

    pub fn snapshot(&self) -> FreeWalkSnapshot {
        let w = self.walkway.snapshot();
        let (step_len, stride_len, cadence, speed) = if let Some(ref leg) = w.last_leg {
            (
                leg.step_length_m,
                leg.stride_length_m,
                leg.cadence_spm,
                leg.speed_mps,
            )
        } else {
            (
                self.last_telemetry.step_length_m,
                self.last_telemetry.stride_length_m,
                self.last_telemetry.cadence_spm,
                self.last_telemetry.speed_mps,
            )
        };
        FreeWalkSnapshot {
            elapsed_s: self.elapsed_s,
            total_steps: self.total_steps,
            walkway: w,
            cadence_spm: cadence,
            speed_mps: speed,
            step_length_m: step_len,
            stride_length_m: stride_len,
            clearance_cm: self.last_telemetry.clearance_cm,
            symmetry_percent: self.last_telemetry.symmetry_percent,
            active_clip: self.active_clip,
            active_message_th: self.active_message_th.clone(),
            active_message_en: self.active_message_en.clone(),
        }
    }

    pub fn build_summary(
        &self,
        cycles: &[GaitCycleMetric],
        symmetry: Option<f64>,
        _cv_pct: Option<f64>,
    ) -> SessionSummary {
        let w = self.walkway.snapshot();
        let avg_step = avg_cycles(cycles, |c| c.step_length_m)
            .or_else(|| w.last_leg.as_ref().map(|l| l.step_length_m));
        let avg_stride = avg_cycles(cycles, |c| c.stride_length_m)
            .or_else(|| avg_step.map(|s| s * 2.0));
        let avg_cad = avg_cycles(cycles, |c| c.cadence_spm)
            .or_else(|| w.last_leg.as_ref().map(|l| l.cadence_spm));
        let avg_speed = avg_cycles(cycles, |c| c.speed_mps)
            .or_else(|| w.last_leg.as_ref().map(|l| l.speed_mps));
        let avg_clear = avg_cycles(cycles, |c| c.max_clearance_m);

        SessionSummary {
            duration_seconds: self.elapsed_s,
            total_steps: self.total_steps,
            cadence_spm: avg_cad,
            avg_speed_mps: avg_speed,
            avg_step_length_m: avg_step,
            avg_stride_length_m: avg_stride,
            avg_clearance_m: avg_clear,
            symmetry_percent: symmetry,
            stride_time_cv_pct: None,
            goal_progress_percent: ((self.total_steps as f64 / 100.0) * 100.0).clamp(0.0, 100.0),
            score: None,
            stars: None,
            game_id: None,
            input_source: if self.is_real_device {
                "device".into()
            } else {
                "sim".into()
            },
            is_clinical: self.is_real_device && self.total_steps > 0,
            ai_risk: None,
            coach_recap_th: None,
            coach_recap_en: None,
            details: json!({
                "walkway_protocol": "walkway_5m_offline",
                "walkway_length_m": w.length_m,
                "completed_legs": w.completed_legs,
                "offline_ai_coach": true,
            }),
        }
    }
}
