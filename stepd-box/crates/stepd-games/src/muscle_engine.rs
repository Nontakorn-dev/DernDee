use crate::catalog::{game_meta, MuscleGameMeta};
use crate::GameTickOutput;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use stepd_core::{
    thai_voice_line_id, AudioCue, LiveTelemetrySnapshot, MuscleGameId, SensorStatus,
    SessionSummary, VoiceCueEvent,
};

const COUNTDOWN_STEP_S: f64 = 0.85;
const LEAVE_GRACE_S: f64 = 0.35;
const EASE_AFTER_S: f64 = 8.0;
const SETTLE_S: f64 = 0.45;
const REST_S: f64 = 1.0;

const MARCH_BEAT_S: f64 = 1.6;
const MARCH_WINDOW_S: f64 = 0.6;
const MARCH_FIRST_BEAT_S: f64 = 1.8;

const MARBLE_DIRS: [(f64, &str); 6] = [
    (90.0, "ไปข้างหน้า"),
    (0.0, "ไปทางขวา"),
    (180.0, "ไปทางซ้าย"),
    (45.0, "ไปหน้า–ขวา"),
    (135.0, "ไปหน้า–ซ้าย"),
    (270.0, "ไปข้างหลัง"),
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExercisePhase {
    Countdown,
    Ready,
    Go,
    Hold,
    Return,
    Settle,
    Done,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PerRepRecord {
    pub rep: u32,
    pub success: bool,
    pub peak: f64,
    pub hold: f64,
    pub rise: f64,
    pub lower: f64,
    pub eased: bool,
    pub band: Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub side: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub timing_ms: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MuscleGameSnapshot {
    pub game_id: MuscleGameId,
    pub meta: MuscleGameMeta,
    pub level: u8, // 0..2
    pub phase: ExercisePhase,
    pub countdown_word_th: Option<String>,
    pub rep: u32,
    pub target_reps: u32,
    pub value: f64,
    pub value_secondary: f64,
    pub target_lo: f64,
    pub target_hi: f64,
    pub target_2d: Option<[f64; 3]>, // [x, y, r] for Marble
    pub active_side: Option<String>, // "L" | "R" for March & Scale
    pub hold_progress: f64,          // 0..1
    pub beat_progress: f64,          // 0..1 for March
    pub score_points: u32,
    pub streak: u32,
    pub cue_th: String,
    pub feedback_th: Option<String>,
    pub elapsed_s: f64,
    pub sensor_waiting: bool,
    pub input_source: String, // "device" | "sim" | "manual"
    pub weight_share_right: Option<f64>,
    pub completed: bool,
}

#[derive(Debug, Clone)]
pub struct MuscleGameEngine {
    meta: MuscleGameMeta,
    level: u8,
    phase: ExercisePhase,
    countdown_idx: usize,
    countdown_t: f64,
    elapsed_s: f64,
    phase_t: f64,
    ready_t: f64,
    hold_t: f64,
    out_t: f64,
    rep_start_t: f64,
    lower_start_t: f64,
    rep: u32,
    records: Vec<PerRepRecord>,

    // Current rep scratchpad
    cur_peak: f64,
    cur_rise: f64,
    cur_lower: f64,
    cur_hold_err_sum: f64,
    cur_hold_n: f64,
    cur_rest_err_sum: f64,
    cur_rest_n: f64,
    cur_eased: bool,
    cur_retry: bool,
    cur_target_lo: f64,
    cur_target_hi: f64,
    cur_target_2d: Option<[f64; 3]>,
    cur_side: Option<&'static str>,

    // March-specific beat tracking
    march_k: u32,
    march_fired_k: i32,
    march_hit_t: Option<f64>,
    march_beat_progress: f64,

    // Scoring & feedback
    points: u32,
    streak: u32,
    cue_th: String,
    feedback_th: Option<String>,
    last_value: f64,
    last_value_2: f64,
    weight_share_right: Option<f64>,
    weight_shares: Vec<f64>,
    sensor_waiting: bool,
    manual_mode: bool,
    manual_x: f64,
    manual_y: f64,
    input_source: String,
}

impl MuscleGameEngine {
    pub fn new(game_id: MuscleGameId, level: u8, manual_mode: bool, is_real_device: bool) -> Self {
        let meta = game_meta(game_id);
        let lvl = level.min(2);
        let mut engine = Self {
            cue_th: meta.cue_ready_th.clone(),
            meta,
            level: lvl,
            phase: ExercisePhase::Countdown,
            countdown_idx: 0,
            countdown_t: 0.0,
            elapsed_s: 0.0,
            phase_t: 0.0,
            ready_t: 0.0,
            hold_t: 0.0,
            out_t: 0.0,
            rep_start_t: 0.0,
            lower_start_t: 0.0,
            rep: 0,
            records: Vec::new(),
            cur_peak: f64::NEG_INFINITY,
            cur_rise: 0.0,
            cur_lower: 0.0,
            cur_hold_err_sum: 0.0,
            cur_hold_n: 0.0,
            cur_rest_err_sum: 0.0,
            cur_rest_n: 0.0,
            cur_eased: false,
            cur_retry: false,
            cur_target_lo: 0.0,
            cur_target_hi: 0.0,
            cur_target_2d: None,
            cur_side: None,
            march_k: 0,
            march_fired_k: -1,
            march_hit_t: None,
            march_beat_progress: 0.0,
            points: 0,
            streak: 0,
            feedback_th: None,
            last_value: 0.0,
            last_value_2: 0.0,
            weight_share_right: None,
            weight_shares: Vec::new(),
            sensor_waiting: false,
            manual_mode,
            manual_x: 0.0,
            manual_y: 0.0,
            input_source: if manual_mode {
                "manual".into()
            } else if is_real_device {
                "device".into()
            } else {
                "sim".into()
            },
        };
        engine.reset_rep_target();
        engine
    }

    pub fn game_id(&self) -> MuscleGameId {
        self.meta.id
    }

    pub fn level(&self) -> u8 {
        self.level
    }

    pub fn is_completed(&self) -> bool {
        self.phase == ExercisePhase::Done
    }

    pub fn set_manual_input(&mut self, value_x: f64, value_y: f64) {
        self.manual_mode = true;
        self.input_source = "manual".into();
        self.manual_x = value_x;
        self.manual_y = value_y;
    }

    fn level_spec(&self) -> &crate::catalog::LevelSpec {
        &self.meta.levels[usize::from(self.level)]
    }

    fn reset_rep_target(&mut self) {
        let lvl = self.level_spec().clone();
        self.cur_peak = f64::NEG_INFINITY;
        self.cur_rise = 0.0;
        self.cur_lower = 0.0;
        self.cur_hold_err_sum = 0.0;
        self.cur_hold_n = 0.0;
        self.cur_rest_err_sum = 0.0;
        self.cur_rest_n = 0.0;
        self.cur_eased = false;
        self.cur_retry = false;
        self.ready_t = 0.0;
        self.hold_t = 0.0;
        self.out_t = 0.0;
        self.cur_target_2d = None;
        self.cur_side = None;

        match self.meta.id {
            MuscleGameId::Marble => {
                let (deg, _) = MARBLE_DIRS[(self.rep as usize) % MARBLE_DIRS.len()];
                let rad = deg.to_radians();
                let reach = lvl.lo; // 1.0, 1.12, 1.25
                let dist = (if (deg - 270.0).abs() < 1.0 { 0.44 } else { 0.58 }) * reach;
                let r = 0.16;
                self.cur_target_2d = Some([rad.cos() * dist, rad.sin() * dist, r]);
                self.cur_target_lo = (dist - r).max(0.0);
                self.cur_target_hi = dist + r;
            }
            MuscleGameId::Scale => {
                let is_left = !self.rep.is_multiple_of(2);
                self.cur_side = Some(if is_left { "L" } else { "R" });
                if is_left {
                    self.cur_target_lo = 1.0 - lvl.hi;
                    self.cur_target_hi = 1.0 - lvl.lo;
                } else {
                    self.cur_target_lo = lvl.lo;
                    self.cur_target_hi = lvl.hi;
                }
            }
            MuscleGameId::March => {
                let is_right = !self.march_k.is_multiple_of(2);
                self.cur_side = Some(if is_right { "R" } else { "L" });
                self.cur_target_lo = lvl.lo;
                self.cur_target_hi = lvl.hi;
            }
            _ => {
                self.cur_target_lo = lvl.lo;
                self.cur_target_hi = lvl.hi;
            }
        }
    }

    fn push_voice(out: &mut GameTickOutput, text_th: &str, interrupt: bool) {
        out.voice_cues.push(VoiceCueEvent {
            text_th: text_th.to_string(),
            text_en: String::new(),
            voice_id: thai_voice_line_id(text_th),
            interrupt,
        });
    }

    fn read_signal(&self, tel: &LiveTelemetrySnapshot) -> Option<(f64, f64)> {
        if self.manual_mode {
            return Some((self.manual_x, self.manual_y));
        }
        match self.meta.id {
            MuscleGameId::Watering => tel.trunk_tilt_deg.map(|v| (v, 0.0)),
            MuscleGameId::Marble => tel.trunk_lean_deg.map(|[sx, fy]| {
                let mut x = sx / 18.0;
                let mut y = fy / 18.0;
                let r = x.hypot(y);
                if r > 1.0 {
                    x /= r;
                    y /= r;
                }
                (x, y)
            }),
            MuscleGameId::Sunrise => tel.right_thigh_tilt_deg.map(|v| (v, 0.0)),
            MuscleGameId::Lantern | MuscleGameId::Bell => tel.right_shank_tilt_deg.map(|v| (v, 0.0)),
            MuscleGameId::March => match (tel.left_thigh_tilt_deg, tel.right_thigh_tilt_deg) {
                (Some(l), Some(r)) => Some((l, r)),
                _ => None,
            },
            MuscleGameId::Mango => match (tel.left_foot_tilt_deg, tel.right_foot_tilt_deg) {
                (Some(l), Some(r)) => Some((0.5 * (l + r), 0.0)),
                (Some(v), None) | (None, Some(v)) => Some((v, 0.0)),
                (None, None) => None,
            },
            MuscleGameId::Bridge => tel.right_foot_tilt_deg.map(|v| (v, 0.0)),
            MuscleGameId::Scale => match (tel.force_left_kg, tel.force_right_kg) {
                (Some(fl), Some(fr)) if fl + fr > 1.0 => Some((fr / (fl + fr), 0.0)),
                _ => None,
            },
        }
    }

    pub fn tick(
        &mut self,
        dt_s: f64,
        telemetry: &LiveTelemetrySnapshot,
        out: &mut GameTickOutput,
    ) {
        if self.phase == ExercisePhase::Done {
            return;
        }

        // Capture optional L/R force weight share for Sunrise sit-to-stand
        if let (Some(fl), Some(fr)) = (telemetry.force_left_kg, telemetry.force_right_kg) {
            if fl + fr > 1.0 {
                self.weight_share_right = Some(fr / (fl + fr));
            }
        }

        // 1. Countdown phase ("สาม" -> "สอง" -> "หนึ่ง" -> "เริ่ม")
        if self.phase == ExercisePhase::Countdown {
            const WORDS: [&str; 4] = ["สาม", "สอง", "หนึ่ง", "เริ่ม"];
            if self.countdown_t == 0.0 && self.countdown_idx == 0 {
                Self::push_voice(out, WORDS[0], true);
                out.audio_cues.push(AudioCue::CountdownTick);
            }
            self.countdown_t += dt_s;
            if self.countdown_t >= COUNTDOWN_STEP_S {
                self.countdown_t -= COUNTDOWN_STEP_S;
                self.countdown_idx += 1;
                if self.countdown_idx < WORDS.len() {
                    Self::push_voice(out, WORDS[self.countdown_idx], true);
                    out.audio_cues.push(if self.countdown_idx == 3 {
                        AudioCue::CountdownGo
                    } else {
                        AudioCue::CountdownTick
                    });
                } else {
                    self.phase = if self.meta.id == MuscleGameId::March {
                        ExercisePhase::Go
                    } else {
                        ExercisePhase::Ready
                    };
                    self.phase_t = 0.0;
                    self.cue_th = self.meta.cue_go_th.clone();
                }
            }
            return;
        }

        // 2. Sensor signal availability check (pauses automatically if sensor drops!)
        let Some((v1, v2)) = self.read_signal(telemetry) else {
            self.sensor_waiting = true;
            return;
        };
        self.sensor_waiting = false;
        self.last_value = v1;
        self.last_value_2 = v2;
        self.elapsed_s += dt_s;
        self.phase_t += dt_s;

        if self.meta.id == MuscleGameId::March {
            self.tick_march(v1, v2, out);
        } else if self.meta.id == MuscleGameId::Marble {
            self.tick_marble(dt_s, v1, v2, out);
        } else {
            self.tick_1d(dt_s, v1, out);
        }
    }

    fn tick_1d(&mut self, dt_s: f64, v: f64, out: &mut GameTickOutput) {
        let hold_req = self.level_spec().hold_s;
        let in_start = v >= self.meta.start_lo && v <= self.meta.start_hi;
        let in_target = v >= self.cur_target_lo && v <= self.cur_target_hi;
        let amount = if self.meta.id == MuscleGameId::Scale && self.cur_side == Some("L") {
            1.0 - v
        } else {
            v
        };

        match self.phase {
            ExercisePhase::Ready => {
                self.ready_t = if in_start { self.ready_t + dt_s } else { 0.0 };
                if self.ready_t >= SETTLE_S {
                    self.rep_start_t = self.elapsed_s;
                    self.phase = ExercisePhase::Go;
                    self.phase_t = 0.0;
                    let go_cue = if self.meta.id == MuscleGameId::Scale {
                        if self.cur_side == Some("R") {
                            "ถ่ายน้ำหนักไปทางขวา"
                        } else {
                            "ถ่ายน้ำหนักไปทางซ้าย"
                        }
                    } else {
                        self.meta.cue_go_th.as_str()
                    };
                    self.cue_th = go_cue.to_string();
                    Self::push_voice(out, go_cue, true);
                }
            }
            ExercisePhase::Go => {
                self.cur_peak = self.cur_peak.max(amount);
                if in_target {
                    if self.cur_rise == 0.0 {
                        self.cur_rise = (self.elapsed_s - self.rep_start_t).max(0.1);
                    }
                    self.out_t = 0.0;
                    self.phase = ExercisePhase::Hold;
                    self.phase_t = 0.0;
                    self.cue_th = self.meta.cue_hold_th.clone();
                    out.audio_cues.push(AudioCue::HoldStart);
                    Self::push_voice(out, &self.meta.cue_hold_th, true);
                } else if !self.cur_eased && self.phase_t >= EASE_AFTER_S {
                    let mid = 0.5 * (self.cur_target_lo + self.cur_target_hi);
                    let shift = (mid - self.meta.rest_value) * 0.2;
                    self.cur_target_lo -= shift;
                    self.cur_target_hi -= shift;
                    self.cur_eased = true;
                }
            }
            ExercisePhase::Hold => {
                self.cur_peak = self.cur_peak.max(amount);
                if in_target {
                    self.out_t = 0.0;
                    self.hold_t += dt_s;
                    let mid = 0.5 * (self.cur_target_lo + self.cur_target_hi);
                    let width = (self.cur_target_hi - self.cur_target_lo).max(1e-6);
                    let err = ((v - mid).abs() / width).min(1.0);
                    self.cur_hold_err_sum += err * dt_s;
                    self.cur_hold_n += dt_s;
                    if let Some(ws) = self.weight_share_right {
                        self.weight_shares.push(ws);
                    }
                    if self.hold_t >= hold_req {
                        self.lower_start_t = self.elapsed_s;
                        self.phase = ExercisePhase::Return;
                        self.phase_t = 0.0;
                        self.cue_th = self.meta.cue_return_th.clone();
                        let cue = if self.meta.id == MuscleGameId::Bell {
                            AudioCue::BellRing
                        } else {
                            AudioCue::RepSuccess
                        };
                        out.audio_cues.push(cue);
                        Self::push_voice(out, &self.meta.cue_return_th, false);
                    }
                } else {
                    self.out_t += dt_s;
                    if self.out_t > LEAVE_GRACE_S {
                        self.hold_t = (self.hold_t - 0.4).max(0.0);
                        self.cur_retry = true;
                        self.phase = ExercisePhase::Go;
                        self.phase_t = 0.0;
                        self.cue_th = self.meta.cue_again_th.clone();
                        Self::push_voice(out, &self.meta.cue_again_th, true);
                    }
                }
            }
            ExercisePhase::Return => {
                if in_start {
                    self.cur_lower = (self.elapsed_s - self.lower_start_t).max(0.1);
                    self.phase = ExercisePhase::Settle;
                    self.phase_t = 0.0;
                }
            }
            ExercisePhase::Settle => {
                let width = (self.meta.start_hi - self.meta.start_lo).max(1e-6);
                let err = ((v - self.meta.rest_value).abs() / width).min(1.0);
                self.cur_rest_err_sum += err * dt_s;
                self.cur_rest_n += dt_s;
                if self.phase_t >= REST_S {
                    self.commit_rep(true, None, out);
                }
            }
            ExercisePhase::Countdown | ExercisePhase::Done => {}
        }
    }

    fn tick_marble(&mut self, dt_s: f64, vx: f64, vy: f64, out: &mut GameTickOutput) {
        let [tx, ty, tr] = self.cur_target_2d.unwrap_or([0.0, 0.58, 0.16]);
        let hold_req = self.level_spec().hold_s;
        let in_home = vx.hypot(vy) <= 0.13;
        let dist_t = (vx - tx).hypot(vy - ty);
        let in_target = dist_t <= tr;
        let target_norm = tx.hypot(ty).max(1e-6);
        let proj = (vx * tx + vy * ty) / target_norm;

        match self.phase {
            ExercisePhase::Ready => {
                self.ready_t = if in_home { self.ready_t + dt_s } else { 0.0 };
                if self.ready_t >= 0.6 {
                    self.rep_start_t = self.elapsed_s;
                    self.phase = ExercisePhase::Go;
                    self.phase_t = 0.0;
                    let (_, dir_th) = MARBLE_DIRS[(self.rep as usize) % MARBLE_DIRS.len()];
                    let cue = format!("เอนตัว{dir_th}");
                    self.cue_th = cue.clone();
                    Self::push_voice(out, &cue, true);
                }
            }
            ExercisePhase::Go => {
                self.cur_peak = self.cur_peak.max(proj);
                if in_target {
                    if self.cur_rise == 0.0 {
                        self.cur_rise = (self.elapsed_s - self.rep_start_t).max(0.1);
                    }
                    self.out_t = 0.0;
                    self.phase = ExercisePhase::Hold;
                    self.phase_t = 0.0;
                    self.cue_th = self.meta.cue_hold_th.clone();
                    out.audio_cues.push(AudioCue::HoldStart);
                    Self::push_voice(out, &self.meta.cue_hold_th, true);
                } else if !self.cur_eased && self.phase_t >= EASE_AFTER_S {
                    self.cur_target_2d = Some([tx * 0.8, ty * 0.8, tr * 1.15]);
                    self.cur_eased = true;
                }
            }
            ExercisePhase::Hold => {
                self.cur_peak = self.cur_peak.max(proj);
                if in_target {
                    self.out_t = 0.0;
                    self.hold_t += dt_s;
                    let err = (dist_t / tr.max(1e-6)).min(1.0);
                    self.cur_hold_err_sum += err * dt_s;
                    self.cur_hold_n += dt_s;
                    if self.hold_t >= hold_req {
                        self.lower_start_t = self.elapsed_s;
                        self.phase = ExercisePhase::Return;
                        self.phase_t = 0.0;
                        self.cue_th = self.meta.cue_return_th.clone();
                        out.audio_cues.push(AudioCue::RepSuccess);
                        Self::push_voice(out, &self.meta.cue_return_th, false);
                    }
                } else {
                    self.out_t += dt_s;
                    if self.out_t > LEAVE_GRACE_S {
                        self.hold_t = (self.hold_t - 0.4).max(0.0);
                        self.cur_retry = true;
                        self.phase = ExercisePhase::Go;
                        self.phase_t = 0.0;
                    }
                }
            }
            ExercisePhase::Return => {
                if in_home {
                    self.cur_lower = (self.elapsed_s - self.lower_start_t).max(0.1);
                    self.phase = ExercisePhase::Settle;
                    self.phase_t = 0.0;
                }
            }
            ExercisePhase::Settle => {
                let err = (vx.hypot(vy) / 0.13).min(1.0);
                self.cur_rest_err_sum += err * dt_s;
                self.cur_rest_n += dt_s;
                if self.phase_t >= REST_S {
                    self.commit_rep(true, None, out);
                }
            }
            ExercisePhase::Countdown | ExercisePhase::Done => {}
        }
    }

    fn tick_march(&mut self, left_deg: f64, right_deg: f64, out: &mut GameTickOutput) {
        let tk = MARCH_FIRST_BEAT_S + f64::from(self.march_k) * MARCH_BEAT_S;
        self.march_beat_progress =
            (1.0 - ((tk - self.elapsed_s) / MARCH_BEAT_S)).clamp(0.0, 1.0);

        if self.march_fired_k < self.march_k as i32 && self.elapsed_s >= tk {
            self.march_fired_k = self.march_k as i32;
            out.audio_cues.push(AudioCue::BeatTick);
        }

        let side_val = if self.march_k.is_multiple_of(2) {
            self.cur_side = Some("L");
            left_deg
        } else {
            self.cur_side = Some("R");
            right_deg
        };

        if self.elapsed_s >= tk - MARCH_WINDOW_S {
            self.cur_peak = self.cur_peak.max(side_val);
            if self.march_hit_t.is_none() && side_val >= self.cur_target_lo {
                self.march_hit_t = Some(self.elapsed_s);
                out.audio_cues.push(AudioCue::DrumBoom);
            }
        }

        if self.elapsed_s >= tk + MARCH_WINDOW_S {
            let timing_ms = self.march_hit_t.map(|ht| ((ht - tk) * 1000.0).round() as i32);
            let ok = self.march_hit_t.is_some();
            self.march_hit_t = None;
            self.march_k += 1;
            self.commit_rep(ok, timing_ms, out);
        }
    }

    fn commit_rep(&mut self, success: bool, timing_ms: Option<i32>, out: &mut GameTickOutput) {
        if success {
            if self.cur_retry {
                self.streak = 0;
                self.points += 60;
            } else {
                self.streak += 1;
                self.points += 100 + self.streak.saturating_sub(1).min(5) * 20;
            }
            self.feedback_th = Some("ดีมาก".into());
        } else {
            self.streak = 0;
            self.feedback_th = Some("ลองใหม่รอบหน้านะ".into());
        }

        let band = if let Some([x, y, r]) = self.cur_target_2d {
            let d = x.hypot(y);
            json!({ "lo": round2((d - r).max(0.0)), "hi": round2(d + r), "x": round2(x), "y": round2(y) })
        } else {
            json!({ "lo": round2(self.cur_target_lo), "hi": round2(self.cur_target_hi) })
        };

        self.records.push(PerRepRecord {
            rep: self.rep + 1,
            success,
            peak: if self.cur_peak.is_finite() {
                round2(self.cur_peak)
            } else {
                0.0
            },
            hold: round2(self.hold_t),
            rise: round2(self.cur_rise),
            lower: round2(self.cur_lower),
            eased: self.cur_eased,
            band,
            side: self.cur_side.map(|s| s.to_string()),
            timing_ms,
        });

        self.rep += 1;
        if self.rep >= self.meta.reps {
            self.phase = ExercisePhase::Done;
            self.cue_th = self.meta.cue_great_th.clone();
            out.audio_cues.push(AudioCue::SetComplete);
            Self::push_voice(out, &self.meta.cue_great_th, true);
            out.completed_now = true;
        } else {
            self.reset_rep_target();
            self.phase = if self.meta.id == MuscleGameId::March {
                ExercisePhase::Go
            } else {
                ExercisePhase::Ready
            };
            self.phase_t = 0.0;
        }
    }

    pub fn score_0_to_1(&self) -> f64 {
        if self.records.is_empty() {
            return 0.0;
        }
        let n = self.records.len() as f64;
        let success_rate = self.records.iter().filter(|r| r.success).count() as f64 / n;
        let avg_peak = self.records.iter().map(|r| r.peak).sum::<f64>() / n;
        let target_lo = self.level_spec().lo.max(1e-3);
        let peak_ratio = (avg_peak / target_lo).clamp(0.0, 1.0);
        let lower_ratio = if self.meta.min_lower_s > 0.0 {
            self.records
                .iter()
                .map(|r| (r.lower / self.meta.min_lower_s).clamp(0.0, 1.0))
                .sum::<f64>()
                / n
        } else {
            success_rate
        };
        ((success_rate + peak_ratio + lower_ratio) / 3.0).clamp(0.0, 1.0)
    }

    pub fn stars(&self) -> u8 {
        if !self.is_completed() {
            return 0;
        }
        let s = self.score_0_to_1();
        if s > 0.85 {
            3
        } else if s > 0.60 {
            2
        } else {
            1
        }
    }

    pub fn points(&self) -> u32 {
        self.points
    }

    pub fn snapshot(&self) -> MuscleGameSnapshot {
        const WORDS: [&str; 4] = ["สาม", "สอง", "หนึ่ง", "เริ่ม"];
        let hold_req = self.level_spec().hold_s.max(0.01);
        MuscleGameSnapshot {
            game_id: self.meta.id,
            meta: self.meta.clone(),
            level: self.level,
            phase: self.phase,
            countdown_word_th: (self.phase == ExercisePhase::Countdown)
                .then(|| WORDS[self.countdown_idx.min(3)].to_string()),
            rep: self.rep,
            target_reps: self.meta.reps,
            value: self.last_value,
            value_secondary: self.last_value_2,
            target_lo: self.cur_target_lo,
            target_hi: self.cur_target_hi,
            target_2d: self.cur_target_2d,
            active_side: self.cur_side.map(|s| s.to_string()),
            hold_progress: (self.hold_t / hold_req).clamp(0.0, 1.0),
            beat_progress: self.march_beat_progress,
            score_points: self.points,
            streak: self.streak,
            cue_th: self.cue_th.clone(),
            feedback_th: self.feedback_th.clone(),
            elapsed_s: self.elapsed_s,
            sensor_waiting: self.sensor_waiting,
            input_source: self.input_source.clone(),
            weight_share_right: self.weight_share_right,
            completed: self.is_completed(),
        }
    }

    /// Build exact `stepd.exercise.v1` session summary.
    pub fn build_summary(&self, sensors: &[SensorStatus]) -> SessionSummary {
        let reps_done = self.records.len() as u32;
        let reps_success = self.records.iter().filter(|r| r.success).count() as u32;
        let score = self.score_0_to_1();
        let stars = self.stars();
        let is_clinical = self.input_source == "device" && reps_done > 0;
        let progress_pct =
            ((reps_done as f64 / self.meta.reps.max(1) as f64) * 100.0).clamp(0.0, 100.0);

        let sensor_summary: Vec<Value> = sensors
            .iter()
            .filter(|s| self.meta.required_roles.contains(&s.position))
            .map(|s| {
                json!({
                    "role": s.position.role_key(),
                    "name": s.device_name,
                    "firmware": s.firmware_version,
                    "battery": s.battery_pct,
                    "lost": s.lost_samples,
                    "retransmitted": s.retransmitted_samples,
                })
            })
            .collect();

        let details = json!({
            "schema": "stepd.exercise.v1",
            "game_id": self.meta.id.id(),
            "game_name": self.meta.name_th,
            "action": self.meta.action_th,
            "muscle": { "th": self.meta.muscle_th, "en": self.meta.muscle_en },
            "level": self.level + 1,
            "completed": self.is_completed(),
            "reps_target": self.meta.reps,
            "reps_done": reps_done,
            "reps_success": reps_success,
            "stars": stars,
            "points": self.points,
            "score": round3(score),
            "active_seconds": self.elapsed_s.round() as u32,
            "input_source": self.input_source,
            "per_rep": self.records,
            "sensors": sensor_summary,
        });

        SessionSummary {
            duration_seconds: self.elapsed_s,
            total_steps: reps_success,
            cadence_spm: None,
            avg_speed_mps: None,
            avg_step_length_m: None,
            avg_stride_length_m: None,
            avg_clearance_m: None,
            symmetry_percent: None,
            stride_time_cv_pct: None,
            goal_progress_percent: progress_pct,
            score: Some(self.points),
            stars: Some(stars),
            game_id: Some(self.meta.id),
            input_source: self.input_source.clone(),
            is_clinical,
            ai_risk: None,
            coach_recap_th: None,
            coach_recap_en: None,
            details,
        }
    }
}

#[inline]
fn round2(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

#[inline]
fn round3(v: f64) -> f64 {
    (v * 1000.0).round() / 1000.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn watering_completes_8_reps_and_emits_stepd_exercise_v1() {
        let mut g = MuscleGameEngine::new(MuscleGameId::Watering, 0, false, true);
        let mut out = GameTickOutput::default();

        // Finish 4-step countdown (4 * 0.85 = 3.4s)
        let neutral = LiveTelemetrySnapshot {
            trunk_tilt_deg: Some(0.0),
            ..Default::default()
        };
        for _ in 0..180 {
            g.tick(0.02, &neutral, &mut out);
        }
        assert_eq!(g.snapshot().phase, ExercisePhase::Ready);

        // Execute 8 clean reps (settle at 0 -> hold at 33 deg for 2.1s -> return to 0 -> settle 1.1s)
        let hold_tel = LiveTelemetrySnapshot {
            trunk_tilt_deg: Some(33.0),
            ..Default::default()
        };
        for _ in 0..8 {
            for _ in 0..30 {
                g.tick(0.02, &neutral, &mut out);
            }
            for _ in 0..115 {
                g.tick(0.02, &hold_tel, &mut out);
            }
            for _ in 0..65 {
                g.tick(0.02, &neutral, &mut out);
            }
        }

        assert!(g.is_completed(), "all 8 reps should complete");
        assert!(g.stars() >= 2);
        let sum = g.build_summary(&[]);
        assert_eq!(sum.details["schema"], json!("stepd.exercise.v1"));
        assert_eq!(sum.details["reps_success"], json!(8));
        assert!(sum.is_clinical);
    }

    #[test]
    fn march_completes_16_alternating_beats() {
        let mut g = MuscleGameEngine::new(MuscleGameId::March, 0, false, false);
        let mut out = GameTickOutput::default();
        let rest = LiveTelemetrySnapshot {
            left_thigh_tilt_deg: Some(0.0),
            right_thigh_tilt_deg: Some(0.0),
            ..Default::default()
        };
        // Countdown
        for _ in 0..180 {
            g.tick(0.02, &rest, &mut out);
        }
        // Lift both legs high during beats so every alternating side hits
        let high = LiveTelemetrySnapshot {
            left_thigh_tilt_deg: Some(55.0),
            right_thigh_tilt_deg: Some(55.0),
            ..Default::default()
        };
        for _ in 0..1600 {
            g.tick(0.02, &high, &mut out);
            if g.is_completed() {
                break;
            }
        }
        assert!(g.is_completed());
        assert_eq!(g.snapshot().rep, 16);
    }
}
