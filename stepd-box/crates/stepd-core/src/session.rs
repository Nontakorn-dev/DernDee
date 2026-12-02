use crate::sensor::{BodyPosition, Side};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Language {
    #[default]
    Th,
    En,
}

/// Canonical session types on `refactor/stepd-clean`: Free Walk + 9 StepD Muscle Games.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SessionType {
    FreeWalk,
    MuscleGame,
}

impl SessionType {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::FreeWalk => "free_walk",
            Self::MuscleGame => "muscle_game",
        }
    }

    pub fn from_str_id(s: &str) -> Option<Self> {
        match s {
            "free_walk" => Some(Self::FreeWalk),
            "muscle_game" => Some(Self::MuscleGame),
            _ => None,
        }
    }
}

/// The 9 physiotherapist-designed StepD Muscle Games (`refactor/stepd-clean`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MuscleGameId {
    Watering,
    Marble,
    Sunrise,
    Lantern,
    March,
    Bell,
    Mango,
    Bridge,
    Scale,
}

impl MuscleGameId {
    pub const ALL: [MuscleGameId; 9] = [
        Self::Watering,
        Self::Marble,
        Self::Sunrise,
        Self::Lantern,
        Self::March,
        Self::Bell,
        Self::Mango,
        Self::Bridge,
        Self::Scale,
    ];

    pub fn id(self) -> &'static str {
        match self {
            Self::Watering => "watering",
            Self::Marble => "marble",
            Self::Sunrise => "sunrise",
            Self::Lantern => "lantern",
            Self::March => "march",
            Self::Bell => "bell",
            Self::Mango => "mango",
            Self::Bridge => "bridge",
            Self::Scale => "scale",
        }
    }

    pub fn from_id(s: &str) -> Option<Self> {
        match s {
            "watering" => Some(Self::Watering),
            "marble" => Some(Self::Marble),
            "sunrise" => Some(Self::Sunrise),
            "lantern" => Some(Self::Lantern),
            "march" => Some(Self::March),
            "bell" => Some(Self::Bell),
            "mango" => Some(Self::Mango),
            "bridge" => Some(Self::Bridge),
            "scale" => Some(Self::Scale),
            _ => None,
        }
    }

    pub fn required_roles(self) -> &'static [BodyPosition] {
        match self {
            Self::Watering | Self::Marble => &[BodyPosition::Trunk],
            Self::Sunrise => &[BodyPosition::RightThigh],
            Self::Lantern | Self::Bell => &[BodyPosition::RightShank],
            Self::March => &[BodyPosition::LeftThigh, BodyPosition::RightThigh],
            Self::Mango => &[BodyPosition::LeftFoot, BodyPosition::RightFoot], // any of
            Self::Bridge => &[BodyPosition::RightFoot],
            Self::Scale => &[BodyPosition::ForcePlate],
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PatientProfile {
    pub id: String,
    pub full_name: String,
    pub height_cm: f64,
    pub shank_length_cm: Option<f64>,
    pub daily_step_goal: u32,
    pub language: Language,
    pub created_at: String,
    pub updated_at: String,
}

impl PatientProfile {
    pub fn effective_shank_length_m(&self) -> f64 {
        if let Some(cm) = self.shank_length_cm {
            if cm.is_finite() && cm > 15.0 && cm < 80.0 {
                return cm / 100.0;
            }
        }
        if self.height_cm.is_finite() && self.height_cm > 80.0 && self.height_cm < 230.0 {
            return 0.246 * (self.height_cm / 100.0);
        }
        0.42
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AppSettings {
    pub active_profile_id: String,
    pub language: Language,
    pub audio_enabled: bool,
    pub voice_enabled: bool,
    pub audio_volume: f32,
    pub high_contrast: bool,
    /// When true, muscle games show the high-contrast clinical simple gauge view instead of illustrated scene.
    pub simple_game_view: bool,
    pub auto_reconnect_ble: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            active_profile_id: "default-senior".to_string(),
            language: Language::Th,
            audio_enabled: true,
            voice_enabled: true,
            audio_volume: 0.9,
            high_contrast: false,
            simple_game_view: false,
            auto_reconnect_ble: true,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RiskLevel {
    Low,
    Moderate,
    High,
}

/// One completed gait cycle / stride observation (Free Walk).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct GaitCycleMetric {
    pub cycle_index: u32,
    pub recorded_at_ms: f64,
    pub side: Option<Side>,
    pub step_length_m: f64,
    pub stride_length_m: f64,
    pub step_time_s: f64,
    pub stride_time_s: f64,
    pub stance_time_s: Option<f64>,
    pub swing_time_s: Option<f64>,
    pub stance_pct: Option<f64>,
    pub swing_pct: Option<f64>,
    pub max_clearance_m: f64,
    pub speed_mps: f64,
    pub cadence_spm: f64,
    pub peak_shank_angle_deg: f64,
    pub symmetry_percent: Option<f64>,
}

/// Offline AI clinical risk assessment snapshot.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ClinicalRiskAssessment {
    pub model_id: String,
    pub risk_score: f64,
    pub risk_level: RiskLevel,
    pub primary_findings: Vec<String>,
    pub recommendation_th: String,
    pub recommendation_en: String,
}

/// Unified session summary supporting Free Walk gait analytics and `stepd.exercise.v1` muscle games.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SessionSummary {
    pub duration_seconds: f64,
    pub total_steps: u32,
    pub cadence_spm: Option<f64>,
    pub avg_speed_mps: Option<f64>,
    pub avg_step_length_m: Option<f64>,
    pub avg_stride_length_m: Option<f64>,
    pub avg_clearance_m: Option<f64>,
    pub symmetry_percent: Option<f64>,
    pub stride_time_cv_pct: Option<f64>,
    pub goal_progress_percent: f64,
    pub score: Option<u32>,
    pub stars: Option<u8>,
    pub game_id: Option<MuscleGameId>,
    pub input_source: String, // "device" | "sim" | "manual"
    pub is_clinical: bool,
    pub ai_risk: Option<ClinicalRiskAssessment>,
    pub coach_recap_th: Option<String>,
    pub coach_recap_en: Option<String>,
    pub details: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SessionRecord {
    pub id: String,
    pub profile_id: String,
    pub session_type: SessionType,
    pub started_at: String,
    pub ended_at: String,
    pub summary: SessionSummary,
}

/// Per-game persistent progression (`shared/gamification/core/progress.js`).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct MuscleGameProgress {
    pub game_id: String,
    pub best_stars: u8,
    pub level_stars: [u8; 3],
    pub suggested_level: u8, // 0..2
    pub plays: u32,
    pub done_today: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DailyScorePoint {
    pub date: String,
    pub points: u32,
    pub games_completed: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DailyScoreboard {
    pub today_date: String,
    pub today_points: u32,
    pub total_points: u32,
    pub today_games_done: usize,
    pub daily_games_goal: usize,
    pub total_stars: u32,
    pub streak_days: u32,
    pub today_steps: u32,
    pub daily_step_goal: u32,
    pub week: Vec<DailyScorePoint>,
    pub games: Vec<MuscleGameProgress>,
}
