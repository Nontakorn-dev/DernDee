use crate::event_detector::{detect_gait_cycles, GaitDetectorConfig};
use crate::integrator::integrate_stride_spatial;
use crate::realtime_step::{RealtimeStepLiftTracker, RealtimeStepOutput};
use std::collections::{BTreeMap, VecDeque};
use stepd_core::{
    BodyPosition, ForcePlateSample, FusedImuSample, GaitCycleMetric, LiveTelemetrySnapshot,
    SensorMount, Side,
};

const BUFFER_CAPACITY: usize = 1248; // ~12 s @ 104 Hz
const ANALYSIS_INTERVAL_MS: f64 = 400.0;
const SEGMENT_STALE_MS: f64 = 1200.0;

#[derive(Debug, Clone)]
struct ShankChannel {
    side: Side,
    timestamps_ms: VecDeque<f64>,
    gx_dps: VecDeque<f64>,
    ay_g: VecDeque<f64>,
    az_g: VecDeque<f64>,
    shank_angle_deg: VecDeque<f64>,
    last_analysis_ms: f64,
    last_counted_hs_end_ms: f64,
    cycles: Vec<GaitCycleMetric>,
    step_count: u32,
}

impl ShankChannel {
    fn new(side: Side) -> Self {
        Self {
            side,
            timestamps_ms: VecDeque::with_capacity(BUFFER_CAPACITY + 1),
            gx_dps: VecDeque::with_capacity(BUFFER_CAPACITY + 1),
            ay_g: VecDeque::with_capacity(BUFFER_CAPACITY + 1),
            az_g: VecDeque::with_capacity(BUFFER_CAPACITY + 1),
            shank_angle_deg: VecDeque::with_capacity(BUFFER_CAPACITY + 1),
            last_analysis_ms: -1000.0,
            last_counted_hs_end_ms: -1.0,
            cycles: Vec::new(),
            step_count: 0,
        }
    }

    fn push(&mut self, sample: &FusedImuSample, cfg: &GaitDetectorConfig) -> Vec<GaitCycleMetric> {
        if self.timestamps_ms.len() >= BUFFER_CAPACITY {
            self.timestamps_ms.pop_front();
            self.gx_dps.pop_front();
            self.ay_g.pop_front();
            self.az_g.pop_front();
            self.shank_angle_deg.pop_front();
        }
        self.timestamps_ms.push_back(sample.raw.timestamp_ms);
        self.gx_dps.push_back(sample.gyro_corrected_dps.x);
        self.ay_g.push_back(sample.raw.accel_g.y);
        self.az_g.push_back(sample.raw.accel_g.z);
        self.shank_angle_deg.push_back(sample.euler.pitch_deg);

        if self.timestamps_ms.len() < 200
            || (sample.raw.timestamp_ms - self.last_analysis_ms) < ANALYSIS_INTERVAL_MS
        {
            return Vec::new();
        }
        self.last_analysis_ms = sample.raw.timestamp_ms;

        let ts: Vec<f64> = self.timestamps_ms.iter().copied().collect();
        let gx: Vec<f64> = self.gx_dps.iter().copied().collect();
        let ay: Vec<f64> = self.ay_g.iter().copied().collect();
        let az: Vec<f64> = self.az_g.iter().copied().collect();
        let ang: Vec<f64> = self.shank_angle_deg.iter().copied().collect();

        let (smoothed, detected) = detect_gait_cycles(&gx, &ts, cfg);
        let mut newly_completed = Vec::new();

        for cycle in detected {
            if cycle.hs_end_ms <= self.last_counted_hs_end_ms + 50.0 {
                continue;
            }
            self.last_counted_hs_end_ms = cycle.hs_end_ms;
            self.step_count += 2; // 1 full unilateral stride == 2 steps

            let spatial = integrate_stride_spatial(
                &ay,
                &az,
                &ang,
                &smoothed,
                &ts,
                cycle.hs_start_idx,
                cycle.to_idx,
                cycle.hs_end_idx,
            );
            let cadence_spm = if cycle.stride_time_s > 0.0 {
                (2.0 / cycle.stride_time_s) * 60.0
            } else {
                0.0
            };
            let speed_mps = if cycle.stride_time_s > 0.0 {
                spatial.stride_length_m / cycle.stride_time_s
            } else {
                0.0
            };

            let metric = GaitCycleMetric {
                cycle_index: self.cycles.len() as u32 + 1,
                recorded_at_ms: cycle.hs_end_ms,
                side: Some(self.side),
                step_length_m: spatial.step_length_m,
                stride_length_m: spatial.stride_length_m,
                step_time_s: cycle.stride_time_s * 0.5,
                stride_time_s: cycle.stride_time_s,
                stance_time_s: cycle.stance_time_s,
                swing_time_s: cycle.swing_time_s,
                stance_pct: cycle.stance_pct,
                swing_pct: cycle.swing_pct,
                max_clearance_m: spatial.clearance_m,
                speed_mps,
                cadence_spm,
                peak_shank_angle_deg: spatial.peak_shank_angle_deg,
                symmetry_percent: None,
            };
            self.cycles.push(metric.clone());
            newly_completed.push(metric);
        }

        newly_completed
    }
}

#[derive(Debug, Clone, Copy)]
struct SegmentReading {
    tilt_deg: f64,
    lean_deg: [f64; 2],
    host_ms: f64,
}

/// Unified biomechanics engine coordinating MG24 per-segment tilts (for all 9 Muscle Games),
/// bilateral shank gait analysis (for Free Walk), and Force Plate loading.
#[derive(Debug)]
pub struct BiomechanicsEngine {
    cfg: GaitDetectorConfig,
    shanks: BTreeMap<Side, ShankChannel>,
    lift_trackers: BTreeMap<BodyPosition, RealtimeStepLiftTracker>,
    segments: BTreeMap<BodyPosition, SegmentReading>,
    last_shank_yaw_deg: Option<f64>,
    last_force: Option<(f64, ForcePlateSample)>,
    last_lift_outputs: BTreeMap<BodyPosition, RealtimeStepOutput>,
    all_cycles: Vec<GaitCycleMetric>,
}

impl Default for BiomechanicsEngine {
    fn default() -> Self {
        Self::new()
    }
}

impl BiomechanicsEngine {
    pub fn new() -> Self {
        Self {
            cfg: GaitDetectorConfig {
                sample_rate_hz: 104.0,
                ..GaitDetectorConfig::default()
            },
            shanks: BTreeMap::new(),
            lift_trackers: BTreeMap::new(),
            segments: BTreeMap::new(),
            last_shank_yaw_deg: None,
            last_force: None,
            last_lift_outputs: BTreeMap::new(),
            all_cycles: Vec::new(),
        }
    }

    pub fn reset_session(&mut self) {
        self.shanks.clear();
        for t in self.lift_trackers.values_mut() {
            t.reset();
        }
        self.all_cycles.clear();
        self.last_lift_outputs.clear();
    }

    pub fn ingest_force_plate(&mut self, sample: ForcePlateSample, host_now_ms: f64) {
        self.last_force = Some((host_now_ms, sample));
    }

    /// Ingest an in-order (lossless) sample into gait cycle analysis.
    /// Backlog samples are STILL fed here so Free Walk gait analysis stays lossless!
    pub fn ingest_ordered_imu(
        &mut self,
        sample: &FusedImuSample,
    ) -> (Vec<GaitCycleMetric>, Option<RealtimeStepOutput>) {
        let pos = sample.raw.position;
        let mut new_cycles = Vec::new();
        let mut step_out = None;

        if matches!(pos.mount(), SensorMount::Shank | SensorMount::Foot) {
            let tracker = self
                .lift_trackers
                .entry(pos)
                .or_insert_with(|| RealtimeStepLiftTracker::new(pos.mount()));
            let out = tracker.update(sample);
            self.last_lift_outputs.insert(pos, out);
            step_out = Some(out);
        }

        if pos.mount() == SensorMount::Shank {
            if let Some(side) = pos.side() {
                let channel = self
                    .shanks
                    .entry(side)
                    .or_insert_with(|| ShankChannel::new(side));
                let mut completed = channel.push(sample, &self.cfg);
                let sym = self.compute_symmetry_percent();
                for c in &mut completed {
                    c.symmetry_percent = sym;
                    self.all_cycles.push(c.clone());
                }
                new_cycles = completed;
            }
        }

        (new_cycles, step_out)
    }

    /// Ingest a live-edge (non-backlog) sample for real-time Muscle Games & walkway yaw tracking.
    pub fn ingest_live_imu(&mut self, sample: &FusedImuSample) {
        if sample.raw.backlog {
            return;
        }
        let pos = sample.raw.position;
        self.segments.insert(
            pos,
            SegmentReading {
                tilt_deg: sample.segment_tilt_deg,
                lean_deg: sample.segment_lean_deg,
                host_ms: sample.raw.host_timestamp_ms,
            },
        );
        if pos.mount() == SensorMount::Shank {
            self.last_shank_yaw_deg = Some(sample.euler.yaw_deg);
        }
    }

    pub fn last_shank_yaw_deg(&self) -> Option<f64> {
        self.last_shank_yaw_deg
    }

    pub fn cycles(&self) -> &[GaitCycleMetric] {
        &self.all_cycles
    }

    pub fn compute_symmetry_percent(&self) -> Option<f64> {
        let left = self.shanks.get(&Side::Left)?;
        let right = self.shanks.get(&Side::Right)?;
        let lc = left.cycles.last()?;
        let rc = right.cycles.last()?;
        let time_sym = robinson_symmetry_pct(lc.stride_time_s, rc.stride_time_s);
        let len_sym = robinson_symmetry_pct(lc.step_length_m, rc.step_length_m);
        Some(0.5 * (time_sym + len_sym))
    }

    pub fn stride_time_cv_pct(&self) -> Option<f64> {
        if self.all_cycles.len() < 3 {
            return None;
        }
        let vals: Vec<f64> = self.all_cycles.iter().map(|c| c.stride_time_s).collect();
        let mean = vals.iter().sum::<f64>() / vals.len() as f64;
        if mean <= 1e-6 {
            return None;
        }
        let std = stepd_imu::sample_std(&vals);
        Some(((std / mean) * 100.0).clamp(0.0, 100.0))
    }

    pub fn total_steps(&self) -> u32 {
        self.shanks
            .values()
            .map(|c| c.step_count)
            .max()
            .unwrap_or(0)
    }

    pub fn max_realtime_lift_cm(&self) -> f64 {
        self.last_lift_outputs
            .values()
            .map(|o| o.lift_cm)
            .fold(0.0_f64, f64::max)
    }

    fn fresh_segment(&self, pos: BodyPosition, now_f: f64) -> Option<SegmentReading> {
        let r = self.segments.get(&pos).copied()?;
        ((now_f - r.host_ms).abs() <= SEGMENT_STALE_MS).then_some(r)
    }

    pub fn snapshot(&self, now_ms: u64) -> LiveTelemetrySnapshot {
        let now_f = now_ms as f64;
        let recent: Vec<&GaitCycleMetric> = self.all_cycles.iter().rev().take(5).collect();
        let avg = |f: fn(&GaitCycleMetric) -> f64| -> f64 {
            if recent.is_empty() {
                0.0
            } else {
                recent.iter().map(|c| f(c)).sum::<f64>() / recent.len() as f64
            }
        };

        let fresh_force = self
            .last_force
            .as_ref()
            .filter(|(t, _)| (now_f - *t).abs() <= SEGMENT_STALE_MS)
            .map(|(_, f)| f);

        let trunk = self.fresh_segment(BodyPosition::Trunk, now_f);
        LiveTelemetrySnapshot {
            timestamp_ms: now_ms,
            total_steps: self.total_steps(),
            cadence_spm: avg(|c| c.cadence_spm),
            speed_mps: avg(|c| c.speed_mps),
            step_length_m: avg(|c| c.step_length_m),
            stride_length_m: avg(|c| c.stride_length_m),
            clearance_cm: self
                .max_realtime_lift_cm()
                .max(avg(|c| c.max_clearance_m * 100.0)),
            symmetry_percent: self.compute_symmetry_percent(),
            trunk_tilt_deg: trunk.map(|r| r.tilt_deg),
            trunk_lean_deg: trunk.map(|r| r.lean_deg),
            left_thigh_tilt_deg: self
                .fresh_segment(BodyPosition::LeftThigh, now_f)
                .map(|r| r.tilt_deg),
            right_thigh_tilt_deg: self
                .fresh_segment(BodyPosition::RightThigh, now_f)
                .map(|r| r.tilt_deg),
            left_shank_tilt_deg: self
                .fresh_segment(BodyPosition::LeftShank, now_f)
                .map(|r| r.tilt_deg),
            right_shank_tilt_deg: self
                .fresh_segment(BodyPosition::RightShank, now_f)
                .map(|r| r.tilt_deg),
            left_foot_tilt_deg: self
                .fresh_segment(BodyPosition::LeftFoot, now_f)
                .map(|r| r.tilt_deg),
            right_foot_tilt_deg: self
                .fresh_segment(BodyPosition::RightFoot, now_f)
                .map(|r| r.tilt_deg),
            force_left_kg: fresh_force.map(|f| f.left_kg),
            force_right_kg: fresh_force.map(|f| f.right_kg),
            ai_risk: None,
        }
    }
}

#[inline]
pub fn robinson_symmetry_pct(left: f64, right: f64) -> f64 {
    let denom = 0.5 * (left.abs() + right.abs());
    if denom <= 1e-6 {
        return 100.0;
    }
    let si = (left - right).abs() / denom;
    ((1.0 - si) * 100.0).clamp(0.0, 100.0)
}
