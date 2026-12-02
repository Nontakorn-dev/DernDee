use serde::{Deserialize, Serialize};
use stepd_core::unwrap_delta_deg;
use stepd_imu::dt_ema_alpha;

pub const WALKWAY_LENGTH_M: f64 = 5.0;
pub const WALKWAY_NEAR_END_M: f64 = 4.2;
pub const WALKWAY_TURN_MIN_PROGRESS_M: f64 = 3.5;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WalkwayDirection {
    Out,
    Back,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CompletedWalkwayLeg {
    pub leg_index: u32,
    pub direction: WalkwayDirection,
    pub steps: u32,
    pub duration_s: f64,
    pub step_length_m: f64,
    pub stride_length_m: f64,
    pub cadence_spm: f64,
    pub speed_mps: f64,
    pub improved_vs_previous: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum WalkwayEvent {
    NearEnd { progress_m: f64 },
    TurnCompleted(CompletedWalkwayLeg),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct WalkwaySnapshot {
    pub length_m: f64,
    pub progress_m: f64,
    pub direction: WalkwayDirection,
    pub leg_index: u32,
    pub leg_steps: u32,
    pub calibrated_step_length_m: f64,
    pub completed_legs: usize,
    pub last_leg: Option<CompletedWalkwayLeg>,
}

/// Fixed 5-meter out-and-back walkway tracker with dt-scaled circular yaw heading EMA
/// and physiological step-length clamping.
#[derive(Debug, Clone)]
pub struct WalkwayTracker {
    length_m: f64,
    progress_m: f64,
    direction: WalkwayDirection,
    leg_index: u32,
    leg_steps: u32,
    last_total_steps: u32,
    calibrated_step_length_m: f64,
    leg_started_ms: Option<f64>,
    last_step_ms: Option<f64>,
    near_end_emitted: bool,
    turn_emitted: bool,
    last_turn_ms: f64,
    walk_heading_deg: Option<f64>,
    heading_frozen: bool,
    turn_left_cone_ms: Option<f64>,
    turn_hold_started_ms: Option<f64>,
    last_yaw_ms: Option<f64>,
    completed_legs: Vec<CompletedWalkwayLeg>,
}

impl Default for WalkwayTracker {
    fn default() -> Self {
        Self::new(WALKWAY_LENGTH_M)
    }
}

impl WalkwayTracker {
    pub fn new(length_m: f64) -> Self {
        Self {
            length_m: length_m.max(2.0),
            progress_m: 0.0,
            direction: WalkwayDirection::Out,
            leg_index: 0,
            leg_steps: 0,
            last_total_steps: 0,
            calibrated_step_length_m: 0.50,
            leg_started_ms: None,
            last_step_ms: None,
            near_end_emitted: false,
            turn_emitted: false,
            last_turn_ms: -10_000.0,
            walk_heading_deg: None,
            heading_frozen: false,
            turn_left_cone_ms: None,
            turn_hold_started_ms: None,
            last_yaw_ms: None,
            completed_legs: Vec::new(),
        }
    }

    pub fn ingest_steps(&mut self, total_steps: u32, now_ms: f64) -> Option<WalkwayEvent> {
        if total_steps <= self.last_total_steps {
            return None;
        }
        let delta = total_steps - self.last_total_steps;
        self.last_total_steps = total_steps;

        if self.leg_started_ms.is_none() {
            self.leg_started_ms = Some(now_ms);
        }
        self.last_step_ms = Some(now_ms);
        self.leg_steps += delta;
        self.progress_m =
            (self.progress_m + self.calibrated_step_length_m * delta as f64).min(self.length_m);

        if self.leg_steps >= 2 || self.progress_m >= 1.0 {
            self.turn_emitted = false;
        }

        if !self.near_end_emitted && self.progress_m >= WALKWAY_NEAR_END_M {
            self.near_end_emitted = true;
            return Some(WalkwayEvent::NearEnd {
                progress_m: self.progress_m,
            });
        }
        None
    }

    pub fn ingest_yaw(&mut self, yaw_deg: f64, now_ms: f64) -> Option<WalkwayEvent> {
        let dt_s = self
            .last_yaw_ms
            .map(|p| ((now_ms - p) / 1000.0).clamp(0.005, 0.2))
            .unwrap_or(0.01);
        self.last_yaw_ms = Some(now_ms);

        let heading = match self.walk_heading_deg {
            Some(h) => h,
            None => {
                self.walk_heading_deg = Some(yaw_deg);
                return None;
            }
        };

        let offset = unwrap_delta_deg(heading, yaw_deg);
        let abs_offset = offset.abs();

        if !self.heading_frozen {
            if abs_offset < 60.0 {
                let alpha = dt_ema_alpha(dt_s, 0.40); // equivalent to ~0.025 at 100Hz
                self.walk_heading_deg = Some(stepd_core::wrap_angle_deg(heading + offset * alpha));
                self.turn_left_cone_ms = None;
                self.turn_hold_started_ms = None;
            } else {
                self.heading_frozen = true;
                self.turn_left_cone_ms = Some(now_ms);
            }
        } else if abs_offset < 35.0 {
            self.heading_frozen = false;
            self.turn_left_cone_ms = None;
            self.turn_hold_started_ms = None;
        }

        let can_turn = self.progress_m >= WALKWAY_TURN_MIN_PROGRESS_M
            && !self.turn_emitted
            && self.last_step_ms.is_some()
            && (now_ms - self.last_turn_ms) >= 8000.0;

        if !can_turn {
            return None;
        }

        let left_cone_ok = self
            .turn_left_cone_ms
            .map(|t| (now_ms - t) >= 180.0)
            .unwrap_or(false);

        if left_cone_ok && abs_offset >= 100.0 {
            let hold_start = *self.turn_hold_started_ms.get_or_insert(now_ms);
            if (now_ms - hold_start) >= 250.0 {
                return Some(WalkwayEvent::TurnCompleted(self.complete_leg(now_ms, yaw_deg)));
            }
        } else {
            self.turn_hold_started_ms = None;
        }

        None
    }

    fn complete_leg(&mut self, now_ms: f64, new_heading_deg: f64) -> CompletedWalkwayLeg {
        let duration_s = ((now_ms - self.leg_started_ms.unwrap_or(now_ms)) / 1000.0).max(0.5);
        let steps = self.leg_steps.max(1);
        let raw_step_len = self.length_m / steps as f64;
        // Physiological clamp prevents 1-step outlier from breaking future distance estimation.
        let step_length_m = raw_step_len.clamp(0.20, 0.95);
        let stride_length_m = step_length_m * 2.0;
        let cadence_spm = (steps as f64 / duration_s) * 60.0;
        let speed_mps = self.length_m / duration_s;

        let improved_vs_previous = self.completed_legs.last().is_some_and(|prev| {
            step_length_m > prev.step_length_m + 0.015
                || (step_length_m >= prev.step_length_m - 0.01
                    && (cadence_spm > prev.cadence_spm + 3.0 || speed_mps > prev.speed_mps + 0.04))
        });

        let leg = CompletedWalkwayLeg {
            leg_index: self.leg_index,
            direction: self.direction,
            steps,
            duration_s,
            step_length_m,
            stride_length_m,
            cadence_spm,
            speed_mps,
            improved_vs_previous,
        };

        self.calibrated_step_length_m = step_length_m;
        self.completed_legs.push(leg.clone());

        self.leg_index += 1;
        self.direction = if self.leg_index.is_multiple_of(2) {
            WalkwayDirection::Out
        } else {
            WalkwayDirection::Back
        };
        self.leg_steps = 0;
        self.progress_m = 0.0;
        self.leg_started_ms = Some(now_ms);
        self.near_end_emitted = false;
        self.turn_emitted = true;
        self.last_turn_ms = now_ms;
        self.walk_heading_deg = Some(new_heading_deg);
        self.heading_frozen = false;
        self.turn_left_cone_ms = None;
        self.turn_hold_started_ms = None;

        leg
    }

    pub fn snapshot(&self) -> WalkwaySnapshot {
        WalkwaySnapshot {
            length_m: self.length_m,
            progress_m: self.progress_m,
            direction: self.direction,
            leg_index: self.leg_index,
            leg_steps: self.leg_steps,
            calibrated_step_length_m: self.calibrated_step_length_m,
            completed_legs: self.completed_legs.len(),
            last_leg: self.completed_legs.last().cloned(),
        }
    }
}
