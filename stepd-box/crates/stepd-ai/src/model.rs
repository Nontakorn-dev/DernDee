use serde::{Deserialize, Serialize};
use std::path::Path;
use stepd_core::{ClinicalRiskAssessment, RiskLevel, StepdError, StepdResult};

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct FeatureWeight {
    #[serde(alias = "target_m", alias = "target_spm", alias = "target_mps", alias = "target_pct", alias = "target_cv_pct")]
    pub target: f64,
    #[serde(alias = "scale_m", alias = "scale_spm", alias = "scale_mps", alias = "scale_pct", alias = "scale_cv_pct")]
    pub scale: f64,
    pub weight: f64,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct ModelFeatures {
    pub low_clearance_deficit: FeatureWeight,
    pub short_step_deficit: FeatureWeight,
    pub slow_cadence_deficit: FeatureWeight,
    pub slow_speed_deficit: FeatureWeight,
    pub asymmetry_deficit: FeatureWeight,
    pub variability_excess: FeatureWeight,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct RiskBands {
    pub low_max: f64,
    pub moderate_max: f64,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct ClinicalThresholds {
    pub min_clearance_m: f64,
    pub min_step_length_m: f64,
    pub walkway_min_step_length_m: f64,
    pub min_cadence_spm: f64,
    pub walkway_min_cadence_spm: f64,
    pub walkway_min_speed_mps: f64,
    pub min_symmetry_pct: f64,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct GaitRiskModelWeights {
    pub model_id: String,
    pub version: String,
    pub description: String,
    pub bias: f64,
    pub features: ModelFeatures,
    pub risk_bands: RiskBands,
    pub clinical_thresholds: ClinicalThresholds,
}

#[derive(Debug, Clone, Default)]
pub struct GaitFeatureInput {
    pub clearance_m: Option<f64>,
    pub step_length_m: Option<f64>,
    pub cadence_spm: Option<f64>,
    pub speed_mps: Option<f64>,
    pub symmetry_percent: Option<f64>,
    pub stride_time_cv_pct: Option<f64>,
}

/// Trait allowing clean future drop-in of ONNX/tract models alongside the embedded logistic model.
pub trait GaitInferenceModel: Send + Sync {
    fn model_id(&self) -> &str;
    fn infer(&self, input: &GaitFeatureInput) -> ClinicalRiskAssessment;
}

/// Embedded local logistic-regression clinical gait risk classifier loaded from JSON weights.
#[derive(Debug, Clone)]
pub struct LocalGaitRiskModel {
    weights: GaitRiskModelWeights,
}

impl Default for LocalGaitRiskModel {
    fn default() -> Self {
        let embedded = include_str!("../../../models/gait_risk_v1.json");
        let weights: GaitRiskModelWeights =
            serde_json::from_str(embedded).expect("embedded gait_risk_v1.json must be valid");
        Self { weights }
    }
}

impl LocalGaitRiskModel {
    pub fn load_from_path(path: &Path) -> StepdResult<Self> {
        let text = std::fs::read_to_string(path)
            .map_err(|e| StepdError::AiModel(format!("failed to read {}: {e}", path.display())))?;
        let weights: GaitRiskModelWeights = serde_json::from_str(&text)
            .map_err(|e| StepdError::AiModel(format!("invalid model json: {e}")))?;
        Ok(Self { weights })
    }

    pub fn load_or_default(models_dir: &Path) -> Self {
        let path = models_dir.join("gait_risk_v1.json");
        match Self::load_from_path(&path) {
            Ok(m) => m,
            Err(err) => {
                tracing::warn!("using embedded gait risk model (external load failed: {err})");
                Self::default()
            }
        }
    }

    pub fn thresholds(&self) -> &ClinicalThresholds {
        &self.weights.clinical_thresholds
    }
}

impl GaitInferenceModel for LocalGaitRiskModel {
    fn model_id(&self) -> &str {
        &self.weights.model_id
    }

    fn infer(&self, input: &GaitFeatureInput) -> ClinicalRiskAssessment {
        let f = &self.weights.features;
        let t = &self.weights.clinical_thresholds;
        let mut z = self.weights.bias;
        let mut findings = Vec::new();

        let deficit = |val: f64, fw: &FeatureWeight| -> f64 {
            ((fw.target - val) / fw.scale.max(1e-6)).clamp(0.0, 2.5)
        };
        let excess = |val: f64, fw: &FeatureWeight| -> f64 {
            ((val - fw.target) / fw.scale.max(1e-6)).clamp(0.0, 2.5)
        };

        if let Some(cl) = input.clearance_m.filter(|v| *v > 0.0 && v.is_finite()) {
            z += f.low_clearance_deficit.weight * deficit(cl, &f.low_clearance_deficit);
            if cl < t.min_clearance_m {
                findings.push("low_clearance".to_string());
            }
        }
        if let Some(sl) = input.step_length_m.filter(|v| *v > 0.0 && v.is_finite()) {
            z += f.short_step_deficit.weight * deficit(sl, &f.short_step_deficit);
            if sl < t.min_step_length_m {
                findings.push("short_step".to_string());
            }
        }
        if let Some(cad) = input.cadence_spm.filter(|v| *v > 0.0 && v.is_finite()) {
            z += f.slow_cadence_deficit.weight * deficit(cad, &f.slow_cadence_deficit);
            if cad < t.min_cadence_spm {
                findings.push("slow_cadence".to_string());
            }
        }
        if let Some(spd) = input.speed_mps.filter(|v| *v > 0.0 && v.is_finite()) {
            z += f.slow_speed_deficit.weight * deficit(spd, &f.slow_speed_deficit);
            if spd < t.walkway_min_speed_mps {
                findings.push("slow_speed".to_string());
            }
        }
        if let Some(sym) = input.symmetry_percent.filter(|v| v.is_finite()) {
            z += f.asymmetry_deficit.weight * deficit(sym, &f.asymmetry_deficit);
            if sym < t.min_symmetry_pct {
                findings.push("asymmetry".to_string());
            }
        }
        if let Some(cv) = input.stride_time_cv_pct.filter(|v| v.is_finite()) {
            z += f.variability_excess.weight * excess(cv, &f.variability_excess);
            if cv > f.variability_excess.target {
                findings.push("high_variability".to_string());
            }
        }

        let risk_score = (1.0 / (1.0 + (-z).exp())).clamp(0.0, 1.0);
        let risk_level = if risk_score <= self.weights.risk_bands.low_max {
            RiskLevel::Low
        } else if risk_score <= self.weights.risk_bands.moderate_max {
            RiskLevel::Moderate
        } else {
            RiskLevel::High
        };

        let (recommendation_th, recommendation_en) = match findings.first().map(|s| s.as_str()) {
            Some("low_clearance") => (
                "ยกปลายเท้าและเข่าให้สูงขึ้นอีกนิด เพื่อลดโอกาสสะดุดครับ".to_string(),
                "Lift your toes and knees slightly higher to reduce tripping risk.".to_string(),
            ),
            Some("short_step") => (
                "ลองก้าวเท้าไปข้างหน้าให้ยาวและมั่นคงขึ้นอีกนิดครับ".to_string(),
                "Try taking slightly longer, steady steps forward.".to_string(),
            ),
            Some("slow_cadence") | Some("slow_speed") => (
                "ลองเร่งจังหวะก้าวให้สม่ำเสมอขึ้นอีกนิดนะครับ".to_string(),
                "Try keeping a slightly brisker, steady stepping rhythm.".to_string(),
            ),
            Some("asymmetry") => (
                "ลองลงน้ำหนักและก้าวเท้าซ้ายขวาให้เท่ากันมากขึ้นครับ".to_string(),
                "Focus on matching your left and right step timing and length.".to_string(),
            ),
            Some("high_variability") => (
                "รักษาจังหวะการเดินให้นิ่งและสม่ำเสมอในทุกก้าวนะครับ".to_string(),
                "Keep your walking pace steady and consistent from step to step.".to_string(),
            ),
            _ => (
                "จังหวะและท่าเดินดีมากครับ รักษามาตรฐานนี้ไว้ได้เลยครับ".to_string(),
                "Excellent gait stability and control. Keep up this steady form!".to_string(),
            ),
        };

        ClinicalRiskAssessment {
            model_id: self.weights.model_id.clone(),
            risk_score,
            risk_level,
            primary_findings: findings,
            recommendation_th,
            recommendation_en,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn healthy_gait_scores_low_and_impaired_gait_scores_high() {
        let model = LocalGaitRiskModel::default();

        let healthy = model.infer(&GaitFeatureInput {
            clearance_m: Some(0.06),
            step_length_m: Some(0.60),
            cadence_spm: Some(105.0),
            speed_mps: Some(1.05),
            symmetry_percent: Some(96.0),
            stride_time_cv_pct: Some(3.0),
        });
        assert_eq!(healthy.risk_level, RiskLevel::Low);
        assert!(healthy.primary_findings.is_empty());

        let impaired = model.infer(&GaitFeatureInput {
            clearance_m: Some(0.01),
            step_length_m: Some(0.22),
            cadence_spm: Some(50.0),
            speed_mps: Some(0.32),
            symmetry_percent: Some(72.0),
            stride_time_cv_pct: Some(16.0),
        });
        assert_eq!(impaired.risk_level, RiskLevel::High);
        assert!(impaired.primary_findings.contains(&"low_clearance".to_string()));
    }
}
