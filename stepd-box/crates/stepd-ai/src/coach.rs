use crate::model::ClinicalThresholds;
use stepd_core::{AvatarClipId, CoachEvent, GaitCycleMetric};
use stepd_gait::{CompletedWalkwayLeg, WalkwayEvent};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CoachProtocol {
    Walkway5m,
    OpenGait,
}

/// Deterministic timestamp-driven offline coaching orchestrator.
/// Never calls `Date::now()` or cloud APIs — every cue pairs polite Central Thai & English text
/// with a local prerecorded Avatar clip.
#[derive(Debug, Clone)]
pub struct OfflineCoachOrchestrator {
    protocol: CoachProtocol,
    thresholds: ClinicalThresholds,
    greeting_sent: bool,
    last_cue_ms: f64,
    last_step_ms: Option<f64>,
    last_idle_cue_ms: f64,
    last_alert_intent: Option<String>,
    repeat_alert_count: u8,
    consecutive_good_cycles: u8,
    variant_counter: usize,
}

impl OfflineCoachOrchestrator {
    pub fn new(protocol: CoachProtocol, thresholds: ClinicalThresholds) -> Self {
        Self {
            protocol,
            thresholds,
            greeting_sent: false,
            last_cue_ms: -60_000.0,
            last_step_ms: None,
            last_idle_cue_ms: -60_000.0,
            last_alert_intent: None,
            repeat_alert_count: 0,
            consecutive_good_cycles: 0,
            variant_counter: 0,
        }
    }

    pub fn emit_greeting(&mut self, now_ms: u64) -> Option<CoachEvent> {
        if self.greeting_sent {
            return None;
        }
        self.greeting_sent = true;
        self.last_cue_ms = now_ms as f64;
        self.last_step_ms = Some(now_ms as f64);
        Some(CoachEvent {
            clip: AvatarClipId::Greeting,
            message_th: "สวัสดีครับ พร้อมเริ่มฝึกเดินกันเลยนะครับ ก้าวอย่างมั่นคงนะครับ".to_string(),
            message_en: "Hello! Ready to begin walking. Take calm, steady steps.".to_string(),
            intent: "greeting".to_string(),
            timestamp_ms: now_ms,
        })
    }

    pub fn on_walkway_event(&mut self, event: &WalkwayEvent, now_ms: u64) -> Vec<CoachEvent> {
        let mut cues = Vec::new();
        match event {
            WalkwayEvent::NearEnd { .. } => {
                self.last_cue_ms = now_ms as f64;
                cues.push(CoachEvent {
                    clip: AvatarClipId::NearEnd,
                    message_th: "ใกล้สุดทางเดิน 5 เมตรแล้วครับ เตรียมชะลอแล้วค่อยๆ กลับตัวนะครับ"
                        .to_string(),
                    message_en: "Approaching the 5-meter mark. Slow down and prepare to turn safely."
                        .to_string(),
                    intent: "near_end".to_string(),
                    timestamp_ms: now_ms,
                });
            }
            WalkwayEvent::TurnCompleted(leg) => {
                self.last_cue_ms = now_ms as f64;
                cues.push(self.select_walkway_leg_cue(leg, now_ms));
            }
        }
        cues
    }

    fn select_walkway_leg_cue(&mut self, leg: &CompletedWalkwayLeg, now_ms: u64) -> CoachEvent {
        let v = self.variant_counter % 3;
        self.variant_counter += 1;

        if leg.improved_vs_previous {
            let clip = match v {
                0 => AvatarClipId::WalkwayKeep0,
                1 => AvatarClipId::WalkwayKeep1,
                _ => AvatarClipId::WalkwayKeep2,
            };
            return CoachEvent {
                clip,
                message_th: "รอบนี้ดีขึ้นกว่าเดิมมากเลยครับ รักษาจังหวะนี้ไว้ได้เลยครับ".to_string(),
                message_en: "That lap improved nicely! Keep up this steady form.".to_string(),
                intent: "walkway_keep".to_string(),
                timestamp_ms: now_ms,
            };
        }

        if leg.step_length_m < self.thresholds.walkway_min_step_length_m {
            let clip = match v {
                0 => AvatarClipId::WalkwayLonger0,
                1 => AvatarClipId::WalkwayLonger1,
                _ => AvatarClipId::WalkwayLonger2,
            };
            return CoachEvent {
                clip,
                message_th: "รอบต่อไปลองก้าวให้ยาวขึ้นอีกนิดนะครับ".to_string(),
                message_en: "On the next lap, try taking slightly longer steps.".to_string(),
                intent: "walkway_longer_step".to_string(),
                timestamp_ms: now_ms,
            };
        }

        if leg.cadence_spm < self.thresholds.walkway_min_cadence_spm
            || leg.speed_mps < self.thresholds.walkway_min_speed_mps
        {
            let clip = match v {
                0 => AvatarClipId::WalkwayFaster0,
                1 => AvatarClipId::WalkwayFaster1,
                _ => AvatarClipId::WalkwayFaster2,
            };
            return CoachEvent {
                clip,
                message_th: "รอบต่อไปลองเร่งจังหวะก้าวให้กระชับขึ้นอีกนิดนะครับ".to_string(),
                message_en: "On the next lap, try a slightly brisker walking rhythm.".to_string(),
                intent: "walkway_faster".to_string(),
                timestamp_ms: now_ms,
            };
        }

        let clip = match v {
            0 => AvatarClipId::WalkwayKeep0,
            1 => AvatarClipId::WalkwayKeep1,
            _ => AvatarClipId::WalkwayKeep2,
        };
        CoachEvent {
            clip,
            message_th: "เดินได้นิ่งและมั่นคงดีมากครับ เดินต่อในจังหวะนี้ได้เลยครับ".to_string(),
            message_en: "Steady, well-controlled walking! Keep this exact pace.".to_string(),
            intent: "walkway_keep".to_string(),
            timestamp_ms: now_ms,
        }
    }

    pub fn on_gait_cycle(&mut self, cycle: &GaitCycleMetric, now_ms: u64) -> Option<CoachEvent> {
        let now_f = now_ms as f64;
        self.last_step_ms = Some(now_f);

        if self.protocol == CoachProtocol::Walkway5m {
            // Walkway protocol focuses feedback cleanly on near-end & turn checkpoints.
            return None;
        }

        if now_f - self.last_cue_ms < 6000.0 {
            return None;
        }

        let candidate = if cycle.max_clearance_m > 0.0
            && cycle.max_clearance_m < self.thresholds.min_clearance_m
        {
            Some((
                "low_clearance",
                AvatarClipId::Caution,
                "ระวังสะดุดนะครับ ลองยกปลายเท้าและเข่าให้สูงขึ้นอีกนิดครับ",
                "Watch your step — lift your foot slightly higher during swing.",
            ))
        } else if cycle.step_length_m > 0.0
            && cycle.step_length_m < self.thresholds.min_step_length_m
        {
            Some((
                "short_step",
                AvatarClipId::Ready,
                "ก้าวสั้นไปนิดครับ ลองก้าวไปข้างหน้าให้ยาวขึ้นอีกหน่อยครับ",
                "Steps are a bit short — try reaching slightly farther forward.",
            ))
        } else if cycle.cadence_spm > 0.0 && cycle.cadence_spm < self.thresholds.min_cadence_spm {
            Some((
                "slow_cadence",
                AvatarClipId::Rhythm,
                "ลองเพิ่มจังหวะการก้าวให้ต่อเนื่องขึ้นอีกนิดนะครับ",
                "Try a slightly quicker, steady walking rhythm.",
            ))
        } else {
            None
        };

        if let Some((intent, clip, th, en)) = candidate {
            self.consecutive_good_cycles = 0;
            if self.last_alert_intent.as_deref() == Some(intent) {
                self.repeat_alert_count += 1;
                if self.repeat_alert_count >= 3 {
                    return None;
                }
            } else {
                self.last_alert_intent = Some(intent.to_string());
                self.repeat_alert_count = 1;
            }
            self.last_cue_ms = now_f;
            return Some(CoachEvent {
                clip,
                message_th: th.to_string(),
                message_en: en.to_string(),
                intent: intent.to_string(),
                timestamp_ms: now_ms,
            });
        }

        self.consecutive_good_cycles += 1;
        if self.consecutive_good_cycles >= 5 {
            self.consecutive_good_cycles = 0;
            self.last_alert_intent = None;
            self.repeat_alert_count = 0;
            self.last_cue_ms = now_f;
            return Some(CoachEvent {
                clip: AvatarClipId::Praise,
                message_th: "เยี่ยมมากครับ ท่าเดินและจังหวะดีมากเลยครับ".to_string(),
                message_en: "Great form! Your walking rhythm looks very steady.".to_string(),
                intent: "praise".to_string(),
                timestamp_ms: now_ms,
            });
        }
        None
    }

    /// Periodic idle prompt if the patient pauses without stepping for >= 12 seconds.
    pub fn check_idle(&mut self, now_ms: u64) -> Option<CoachEvent> {
        let now_f = now_ms as f64;
        let last_step = self.last_step_ms?;
        if now_f - last_step >= 12_000.0
            && now_f - self.last_cue_ms >= 10_000.0
            && now_f - self.last_idle_cue_ms >= 14_000.0
        {
            self.last_cue_ms = now_f;
            self.last_idle_cue_ms = now_f;
            return Some(CoachEvent {
                clip: AvatarClipId::Invite,
                message_th: "พักหายใจสักครู่ แล้วพร้อมเมื่อไหร่ลองก้าวเดินต่อได้เลยนะครับ"
                    .to_string(),
                message_en: "Take a brief breath, and resume walking whenever you feel ready."
                    .to_string(),
                intent: "idle_resume".to_string(),
                timestamp_ms: now_ms,
            });
        }
        None
    }
}
