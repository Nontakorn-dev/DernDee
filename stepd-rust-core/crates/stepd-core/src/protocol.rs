use crate::sensor::{BodyPosition, SensorStatus};
use crate::session::{
    ClinicalRiskAssessment, Language, MuscleGameId, SessionRecord, SessionType,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Top-level StepD Box runtime state machine.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SystemState {
    Booting,
    Ready,
    Calibrating,
    ActiveSession,
    SessionPaused,
    Summary,
    ErrorRecovery,
}

/// Built-in wire-accurate MG24 + Force Plate simulator scenarios.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SimulatorScenario {
    Off,
    IdleStanding,
    NormalWalk,
    StrokeSlowWalk,
    WateringTrunkLean,
    MarbleTrunk2d,
    SunriseSitToStand,
    LanternKneeExt,
    MarchAlternating,
    BellHamstringCurl,
    MangoHeelRaise,
    BridgeToeRaise,
    ScaleWeightShift,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AudioCue {
    CountdownTick,
    CountdownGo,
    HoldStart,
    RepSuccess,
    BeatTick,
    DrumBoom,
    BellRing,
    SetComplete,
    CalibrationDone,
    Warning,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AvatarClipId {
    Idle,
    Greeting,
    Caution,
    Posture,
    Clearance,
    Ready,
    Energy,
    Rhythm,
    Balance,
    Praise,
    Invite,
    RestA,
    RestB,
    NearEnd,
    TurnRest,
    WalkwayFaster0,
    WalkwayFaster1,
    WalkwayFaster2,
    WalkwayLonger0,
    WalkwayLonger1,
    WalkwayLonger2,
    WalkwayKeep0,
    WalkwayKeep1,
    WalkwayKeep2,
}

impl AvatarClipId {
    pub fn webm_filename(self) -> &'static str {
        match self {
            Self::Idle => "11.webm",
            Self::Greeting => "1_IDLE_PROFESSIONAL.webm",
            Self::Caution => "2_GESTURE_CAUTION_LIFT.webm",
            Self::Posture => "3_GESTURE_POSTURE_ALIGN.webm",
            Self::Clearance => "4_GESTURE_MIMIC_BEND.webm",
            Self::Ready => "5_GESTURE_EXTEND_FORWARD.webm",
            Self::Energy => "6_GESTURE_HURRY_ROLL.webm",
            Self::Rhythm => "7_GESTURE_CONDUCTOR.webm",
            Self::Balance => "8_GESTURE_BALANCE_SCALES.webm",
            Self::Praise => "9_GESTURE_THUMBS_UP.webm",
            Self::Invite => "10_GESTURE_INVITE_WALK.webm",
            Self::RestA => "12_REST_BREAK_A.webm",
            Self::RestB => "13_REST_BREAK_B.webm",
            Self::NearEnd => "14_NEAR_END.webm",
            Self::TurnRest => "15_TURN_REST.webm",
            Self::WalkwayFaster0 => "16_WALKWAY_FASTER_3a1.webm",
            Self::WalkwayFaster1 => "16_WALKWAY_FASTER_3a2.webm",
            Self::WalkwayFaster2 => "16_WALKWAY_FASTER_3a3.webm",
            Self::WalkwayLonger0 => "17_WALKWAY_LONGER_STEP_3b1.webm",
            Self::WalkwayLonger1 => "17_WALKWAY_LONGER_STEP_3b2.webm",
            Self::WalkwayLonger2 => "17_WALKWAY_LONGER_STEP_3b3.webm",
            Self::WalkwayKeep0 => "18_WALKWAY_KEEP_3c1.webm",
            Self::WalkwayKeep1 => "18_WALKWAY_KEEP_3c2.webm",
            Self::WalkwayKeep2 => "18_WALKWAY_KEEP_3c3.webm",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CoachEvent {
    pub clip: AvatarClipId,
    pub message_th: String,
    pub message_en: String,
    pub intent: String,
    pub timestamp_ms: u64,
}

/// Spoken Thai voice cue keyed by exact FNV-1a hash matching `/assets/voice/<voice_id>.mp3`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct VoiceCueEvent {
    pub text_th: String,
    pub text_en: String,
    pub voice_id: String,
    pub interrupt: bool,
}

/// Exact FNV-1a 32-bit hash over UTF-16 code units matching `shared/gamification/ui/voice.js::lineId`.
pub fn thai_voice_line_id(text: &str) -> String {
    let mut h: u32 = 0x811c_9dc5;
    for unit in text.encode_utf16() {
        h ^= u32::from(unit);
        h = h.wrapping_mul(0x0100_0193);
    }
    format!("{h:08x}")
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CalibrationProgress {
    pub active: bool,
    pub progress_pct: f64,
    pub remaining_ms: u64,
    pub sensors_ready: Vec<BodyPosition>,
    pub error: Option<String>,
}

/// Live biomechanics & segment tilt summary pushed to the UI at ~30 Hz.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct LiveTelemetrySnapshot {
    pub timestamp_ms: u64,
    pub total_steps: u32,
    pub cadence_spm: f64,
    pub speed_mps: f64,
    pub step_length_m: f64,
    pub stride_length_m: f64,
    pub clearance_cm: f64,
    pub symmetry_percent: Option<f64>,
    /// Per-segment signed tilt (deg from 2 s neutral pose) for MG24 Muscle Games.
    pub trunk_tilt_deg: Option<f64>,
    pub trunk_lean_deg: Option<[f64; 2]>, // [side_deg, fwd_deg]
    pub left_thigh_tilt_deg: Option<f64>,
    pub right_thigh_tilt_deg: Option<f64>,
    pub left_shank_tilt_deg: Option<f64>,
    pub right_shank_tilt_deg: Option<f64>,
    pub left_foot_tilt_deg: Option<f64>,
    pub right_foot_tilt_deg: Option<f64>,
    pub force_left_kg: Option<f64>,
    pub force_right_kg: Option<f64>,
    pub ai_risk: Option<ClinicalRiskAssessment>,
}

/// Commands sent from the pure-presentation frontend to the Rust backend.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ClientCommand {
    ScanSensors,
    ReconnectSensors,
    SetSensorRole {
        device_id: String,
        position: BodyPosition,
    },
    IdentifySensor {
        device_id: String,
        seconds: u8,
    },
    StartCalibration,
    CancelCalibration,
    StartSession {
        session_type: SessionType,
        #[serde(default)]
        config: Value,
    },
    StartMuscleGame {
        game_id: MuscleGameId,
        level: u8,
        #[serde(default)]
        manual_mode: bool,
    },
    SetManualInput {
        value_x: f64,
        value_y: f64,
    },
    PauseSession,
    ResumeSession,
    StopSession,
    SetSimulatorScenario {
        scenario: SimulatorScenario,
    },
    SetLanguage {
        language: Language,
    },
}

/// Real-time events pushed over WebSocket from Rust backend to presentation frontend.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ServerEvent {
    SystemStateChanged {
        state: SystemState,
        active_session_type: Option<SessionType>,
        active_game_id: Option<MuscleGameId>,
        simulator_scenario: SimulatorScenario,
    },
    SensorsUpdated {
        sensors: Vec<SensorStatus>,
    },
    CalibrationUpdated {
        calibration: CalibrationProgress,
    },
    TelemetryTick {
        telemetry: LiveTelemetrySnapshot,
    },
    GameSnapshot {
        session_type: SessionType,
        game_id: Option<MuscleGameId>,
        state: Value,
    },
    CoachCue {
        event: CoachEvent,
    },
    VoiceCue {
        event: VoiceCueEvent,
    },
    AudioCue {
        cue: AudioCue,
    },
    SessionCompleted {
        session: SessionRecord,
    },
    Error {
        message: String,
    },
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn voice_line_id_matches_js_fnv1a_utf16() {
        // Golden hashes from DernDee_Web-app/public/gamification/assets/voice/manifest.json
        assert_eq!(thai_voice_line_id("สาม"), "06d2d5f4");
        assert_eq!(thai_voice_line_id("สอง"), "14cede95");
        assert_eq!(thai_voice_line_id("เริ่ม"), "70c7107b");
        assert_eq!(thai_voice_line_id("โน้มตัวไปข้างหน้า"), "fcd9c6cd");
        assert_eq!(thai_voice_line_id("ค้างไว้ รดน้ำ"), "2b43a3fd");
    }
}
