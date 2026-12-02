use stepd_imu::{filtfilt_butterworth2, median};

#[derive(Debug, Clone)]
pub struct GaitDetectorConfig {
    pub sample_rate_hz: f64,
    pub filter_cutoff_hz: f64,
    pub hs_prominence_dps: f64,
    pub to_prominence_dps: f64,
    pub min_stride_time_s: f64,
    pub max_stride_time_s: f64,
    pub min_hs_separation_s: f64,
    pub hs_threshold_floor_dps: f64,
    pub hs_threshold_ceiling_dps: f64,
    pub hs_envelope_scale: f64,
    pub to_search_start_pct: f64,
    pub to_search_end_pct: f64,
}

impl Default for GaitDetectorConfig {
    fn default() -> Self {
        Self {
            sample_rate_hz: 100.0,
            filter_cutoff_hz: 8.0,
            hs_prominence_dps: 40.0,
            to_prominence_dps: 25.0,
            min_stride_time_s: 0.70,
            max_stride_time_s: 4.00,
            min_hs_separation_s: 0.65,
            hs_threshold_floor_dps: 12.0,
            hs_threshold_ceiling_dps: 50.0,
            hs_envelope_scale: 0.28,
            to_search_start_pct: 0.20,
            to_search_end_pct: 0.80,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct DetectedCycle {
    pub hs_start_idx: usize,
    pub hs_end_idx: usize,
    pub to_idx: Option<usize>,
    pub msv_idx: Option<usize>,
    pub hs_start_ms: f64,
    pub hs_end_ms: f64,
    pub stride_time_s: f64,
    pub stance_time_s: Option<f64>,
    pub swing_time_s: Option<f64>,
    pub stance_pct: Option<f64>,
    pub swing_pct: Option<f64>,
}

/// Detect closed gait cycles (HS -> HS) from sagittal shank angular velocity (`gx` in deg/s)
/// and monotonic timestamps (`timestamps_ms`).
///
/// Key correctness fix vs legacy JS:
/// Every Heel Strike candidate MUST satisfy `smoothed[i] < 0.0` (strictly negative trough),
/// preventing positive double-peaked swing dips from being misclassified as heel strikes.
pub fn detect_gait_cycles(
    ang_vel_dps: &[f64],
    timestamps_ms: &[f64],
    cfg: &GaitDetectorConfig,
) -> (Vec<f64>, Vec<DetectedCycle>) {
    let n = ang_vel_dps.len().min(timestamps_ms.len());
    if n < 50 {
        return (ang_vel_dps.to_vec(), Vec::new());
    }

    let smoothed = filtfilt_butterworth2(&ang_vel_dps[..n], cfg.sample_rate_hz, cfg.filter_cutoff_hz);
    let min_dist = ((cfg.min_hs_separation_s * cfg.sample_rate_hz).round() as usize).max(10);
    let env_win = ((0.8 * cfg.sample_rate_hz).round() as usize).max(min_dist);

    // 1. Find strictly negative local minima with sufficient prominence and spacing.
    let mut candidates: Vec<usize> = Vec::new();
    for i in 1..(n - 1) {
        if smoothed[i] >= 0.0 {
            continue;
        }
        if smoothed[i] < smoothed[i - 1] && smoothed[i] <= smoothed[i + 1] {
            let left_start = i.saturating_sub(env_win);
            let right_end = (i + env_win).min(n - 1);
            let left_max = smoothed[left_start..=i]
                .iter()
                .copied()
                .fold(f64::NEG_INFINITY, f64::max);
            let right_max = smoothed[i..=right_end]
                .iter()
                .copied()
                .fold(f64::NEG_INFINITY, f64::max);
            let prominence = (left_max - smoothed[i]).min(right_max - smoothed[i]);
            if prominence < cfg.hs_prominence_dps {
                continue;
            }

            if let Some(&last_idx) = candidates.last() {
                if i - last_idx < min_dist {
                    if smoothed[i] < smoothed[last_idx] {
                        *candidates.last_mut().unwrap() = i;
                    }
                    continue;
                }
            }
            candidates.push(i);
        }
    }

    // 2. Adaptive amplitude filter using local swing peak envelope & recent accepted history.
    let mut accepted_hs: Vec<usize> = Vec::new();
    let mut recent_peaks: Vec<f64> = Vec::new();
    let mut recent_hs_abs: Vec<f64> = Vec::new();

    for idx in candidates {
        let hs_abs = smoothed[idx].abs();
        let left_start = idx.saturating_sub(env_win);
        let right_end = (idx + env_win).min(n - 1);
        let local_peak = smoothed[left_start..=right_end]
            .iter()
            .copied()
            .fold(0.0_f64, f64::max);

        let mut comps = Vec::with_capacity(3);
        if local_peak > 0.0 {
            comps.push(local_peak * cfg.hs_envelope_scale);
        }
        if !recent_peaks.is_empty() {
            let tail = &recent_peaks[recent_peaks.len().saturating_sub(3)..];
            comps.push(median(tail) * cfg.hs_envelope_scale);
        }
        if !recent_hs_abs.is_empty() {
            let tail = &recent_hs_abs[recent_hs_abs.len().saturating_sub(3)..];
            comps.push(median(tail) * 0.60);
        }

        let thresh = if comps.is_empty() {
            cfg.hs_threshold_ceiling_dps
        } else {
            median(&comps).clamp(cfg.hs_threshold_floor_dps, cfg.hs_threshold_ceiling_dps)
        };

        if hs_abs < thresh {
            continue;
        }
        if let Some(&prev_idx) = accepted_hs.last() {
            let dt_s = (timestamps_ms[idx] - timestamps_ms[prev_idx]) / 1000.0;
            if dt_s < cfg.min_hs_separation_s {
                continue;
            }
        }

        accepted_hs.push(idx);
        if local_peak > 0.0 {
            recent_peaks.push(local_peak);
        }
        recent_hs_abs.push(hs_abs);
    }

    // 3. Pair consecutive HS events into validated closed strides.
    let mut cycles = Vec::new();
    let mut prev_stance_ratio: Option<f64> = None;

    for pair in accepted_hs.windows(2) {
        let hs_start = pair[0];
        let hs_end = pair[1];
        let stride_time_s = (timestamps_ms[hs_end] - timestamps_ms[hs_start]) / 1000.0;
        if stride_time_s < cfg.min_stride_time_s || stride_time_s > cfg.max_stride_time_s {
            continue;
        }

        let span = hs_end - hs_start;
        if span < 12 {
            continue;
        }

        // MSV: positive-going zero crossing in first 50% of stride.
        let msv_start = (hs_start + 3).min(hs_end - 1);
        let msv_end = (hs_start + (span * 50) / 100).min(hs_end - 1);
        let msv_idx = (msv_start..msv_end).find(|&i| smoothed[i] <= 0.0 && smoothed[i + 1] > 0.0);

        // TO: prominent local minimum in [to_search_start_pct, to_search_end_pct] of stride.
        let to_start = hs_start + ((span as f64 * cfg.to_search_start_pct) as usize).max(2);
        let to_end = (hs_start + (span as f64 * cfg.to_search_end_pct) as usize).min(hs_end - 2);
        let to_idx = find_most_prominent_min(&smoothed, to_start, to_end, cfg.to_prominence_dps);

        let (stance_time_s, swing_time_s, stance_pct, swing_pct) = if let Some(ti) = to_idx {
            let st = ((timestamps_ms[ti] - timestamps_ms[hs_start]) / 1000.0)
                .clamp(0.0, stride_time_s);
            let sw = (stride_time_s - st).max(0.0);
            let st_pct = (st / stride_time_s) * 100.0;
            prev_stance_ratio = Some((st / stride_time_s).clamp(0.35, 0.85));
            (Some(st), Some(sw), Some(st_pct), Some(100.0 - st_pct))
        } else if let Some(ratio) = prev_stance_ratio {
            let st = stride_time_s * ratio;
            let sw = stride_time_s - st;
            (
                Some(st),
                Some(sw),
                Some(ratio * 100.0),
                Some((1.0 - ratio) * 100.0),
            )
        } else {
            (None, None, None, None)
        };

        cycles.push(DetectedCycle {
            hs_start_idx: hs_start,
            hs_end_idx: hs_end,
            to_idx,
            msv_idx,
            hs_start_ms: timestamps_ms[hs_start],
            hs_end_ms: timestamps_ms[hs_end],
            stride_time_s,
            stance_time_s,
            swing_time_s,
            stance_pct,
            swing_pct,
        });
    }

    (smoothed, cycles)
}

fn find_most_prominent_min(
    s: &[f64],
    start: usize,
    end: usize,
    min_prominence: f64,
) -> Option<usize> {
    if end <= start + 2 || end >= s.len() {
        return None;
    }
    let mut best: Option<(usize, f64)> = None;
    for i in (start + 1)..end {
        if s[i] < s[i - 1] && s[i] <= s[i + 1] {
            let left_max = s[start..=i]
                .iter()
                .copied()
                .fold(f64::NEG_INFINITY, f64::max);
            let right_max = s[i..=end]
                .iter()
                .copied()
                .fold(f64::NEG_INFINITY, f64::max);
            let prom = (left_max - s[i]).min(right_max - s[i]);
            if prom >= min_prominence {
                match best {
                    None => best = Some((i, prom)),
                    Some((_, bp)) if prom > bp => best = Some((i, prom)),
                    _ => {}
                }
            }
        }
    }
    best.map(|(i, _)| i)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f64::consts::PI;

    #[test]
    fn detects_synthetic_gait_strides_accurately() {
        // Generate 6 seconds of 100 Hz gait with 1.1s stride period (~109 spm).
        let fs = 100.0;
        let n = 600;
        let stride_s = 1.1;
        let mut gx = Vec::with_capacity(n);
        let mut ts = Vec::with_capacity(n);
        for i in 0..n {
            let t = i as f64 / fs;
            let phase = (t % stride_s) / stride_s;
            // Realistic shank sagittal gyro: negative HS spike (~0.0), quiet stance (0.05..0.55),
            // negative TO trough (~0.60), large positive swing peak (~0.80).
            let v = if phase < 0.08 {
                -110.0 * (PI * phase / 0.08).sin()
            } else if phase < 0.55 {
                5.0 * (2.0 * PI * phase).sin()
            } else if phase < 0.65 {
                -70.0 * (PI * (phase - 0.55) / 0.10).sin()
            } else {
                240.0 * (PI * (phase - 0.65) / 0.35).sin()
            };
            gx.push(v);
            ts.push(t * 1000.0);
        }

        let (_, cycles) = detect_gait_cycles(&gx, &ts, &GaitDetectorConfig::default());
        assert!(
            cycles.len() >= 3 && cycles.len() <= 5,
            "expected 3-5 strides, got {}",
            cycles.len()
        );
        for c in &cycles {
            assert!(
                (c.stride_time_s - stride_s).abs() < 0.08,
                "stride_time_s={}",
                c.stride_time_s
            );
        }
    }

    #[test]
    fn rejects_positive_double_peak_dips() {
        let n = 400;
        let ts: Vec<f64> = (0..n).map(|i| i as f64 * 10.0).collect();
        // Always positive signal with deep dips down to +20 dps — must detect ZERO heel strikes!
        let gx: Vec<f64> = (0..n)
            .map(|i| 120.0 + 100.0 * (2.0 * PI * (i as f64) / 100.0).sin())
            .collect();
        let (_, cycles) = detect_gait_cycles(&gx, &ts, &GaitDetectorConfig::default());
        assert!(cycles.is_empty(), "positive dips must never register as HS");
    }
}
