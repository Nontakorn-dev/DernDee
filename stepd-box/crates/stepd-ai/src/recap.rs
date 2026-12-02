use stepd_core::{ClinicalRiskAssessment, SessionSummary, SessionType};

/// Generates empathetic, clinically grounded Thai & English post-session summaries
/// completely offline (zero cloud LLM required).
pub fn generate_session_recap(
    session_type: SessionType,
    summary: &SessionSummary,
    risk: Option<&ClinicalRiskAssessment>,
) -> (String, String) {
    let mins = (summary.duration_seconds / 60.0).floor() as u32;
    let secs = (summary.duration_seconds % 60.0).round() as u32;
    let dur_th = if mins > 0 {
        format!("{mins} นาที {secs} วินาที")
    } else {
        format!("{secs} วินาที")
    };
    let dur_en = if mins > 0 {
        format!("{mins}m {secs}s")
    } else {
        format!("{secs}s")
    };

    match session_type {
        SessionType::FreeWalk => {
            let steps = summary.total_steps;
            let cad = summary.cadence_spm.unwrap_or(0.0);
            let step_cm = summary.avg_step_length_m.unwrap_or(0.0) * 100.0;
            let rec_th = risk
                .map(|r| r.recommendation_th.as_str())
                .unwrap_or("ทำได้ดีมากครับ ฝึกต่อเนื่องสม่ำเสมอทุกวันนะครับ");
            let rec_en = risk
                .map(|r| r.recommendation_en.as_str())
                .unwrap_or("Great consistency! Keep practicing daily.");

            let th = format!(
                "วันนี้เดินได้ทั้งหมด {steps} ก้าว ใช้เวลา {dur_th} (จังหวะเฉลี่ย {cad:.0} ก้าว/นาที ระยะก้าว {step_cm:.0} ซม.) {rec_th}"
            );
            let en = format!(
                "Completed {steps} steps in {dur_en} (avg {cad:.0} spm, step length {step_cm:.0} cm). {rec_en}"
            );
            (th, en)
        }
        SessionType::MuscleGame => {
            let stars = summary.stars.unwrap_or(1);
            let pts = summary.score.unwrap_or(0);
            let game_name = summary
                .details
                .get("game_name")
                .and_then(|v| v.as_str())
                .unwrap_or("ฝึกกล้ามเนื้อ");
            let reps_ok = summary
                .details
                .get("reps_success")
                .and_then(|v| v.as_u64())
                .unwrap_or(u64::from(summary.total_steps));
            let reps_tgt = summary
                .details
                .get("reps_target")
                .and_then(|v| v.as_u64())
                .unwrap_or(reps_ok.max(1));

            let praise_th = match stars {
                3 => "เยี่ยมมากครับ ควบคุมจังหวะและการค้างได้ดีมากครับ",
                2 => "ดีมากครับ ทำได้อย่างสม่ำเสมอ ลองขยับด่านถัดไปได้เลยครับ",
                _ => "ทำได้ดีครับ ฝึกต่ออีกนิดจะยิ่งมั่นคงขึ้นครับ",
            };
            let praise_en = match stars {
                3 => "Outstanding control and steady hold!",
                2 => "Great job! Smooth and consistent movement.",
                _ => "Good effort! Keep practicing for even smoother control.",
            };

            let th = format!(
                "จบชุดฝึก \"{game_name}\" สำเร็จ {reps_ok}/{reps_tgt} ครั้ง ใน {dur_th} ได้ {stars} ดาว ({pts} คะแนน) {praise_th}"
            );
            let en = format!(
                "Finished \"{game_name}\" ({reps_ok}/{reps_tgt} reps in {dur_en}, {stars} stars, {pts} pts). {praise_en}"
            );
            (th, en)
        }
    }
}
