use stepd_core::{DEG_TO_RAD, GRAVITY_MPS2};

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct StrideSpatialMetrics {
    /// Integrated single-leg stride displacement (HS -> next same-leg HS), in meters.
    pub stride_length_m: f64,
    /// Estimated single step length (`stride_length_m / 2`), in meters.
    pub step_length_m: f64,
    /// Maximum vertical foot/shank clearance excursion during swing, in meters.
    pub clearance_m: f64,
    /// Peak shank sagittal angle during swing, in degrees.
    pub peak_shank_angle_deg: f64,
}

/// Variable-dt trapezoidal integration.
pub fn trapezoidal_integrate_var_dt(values: &[f64], timestamps_ms: &[f64]) -> Vec<f64> {
    let n = values.len().min(timestamps_ms.len());
    if n == 0 {
        return Vec::new();
    }
    let mut out = vec![0.0; n];
    for i in 1..n {
        let dt_s = ((timestamps_ms[i] - timestamps_ms[i - 1]) / 1000.0).clamp(0.001, 0.10);
        out[i] = out[i - 1] + 0.5 * (values[i - 1] + values[i]) * dt_s;
    }
    out
}

/// Linear ZUPT velocity drift removal forcing `v_corr[0] == 0` and `v_corr[n-1] == 0`
/// parameterized by actual elapsed time (not sample index).
pub fn zupt_linear_drift_correct(vel: &[f64], timestamps_ms: &[f64]) -> Vec<f64> {
    let n = vel.len().min(timestamps_ms.len());
    if n < 2 {
        return vel.to_vec();
    }
    let t0 = timestamps_ms[0];
    let total_t = (timestamps_ms[n - 1] - t0).max(1e-6);
    let v0 = vel[0];
    let dv = vel[n - 1] - v0;
    let mut out = Vec::with_capacity(n);
    for i in 0..n {
        let frac = ((timestamps_ms[i] - t0) / total_t).clamp(0.0, 1.0);
        out.push(vel[i] - (v0 + dv * frac));
    }
    out
}

/// Integrate swing-phase 2D linear acceleration to compute stride length and vertical clearance.
///
/// Anchors the integration start to Toe-Off (when detected) or the quiet mid-stance exit
/// rather than blindly cutting off at 0.40 s post-HS (which broke slow stroke gait in legacy JS).
#[allow(clippy::too_many_arguments)]
pub fn integrate_stride_spatial(
    ay_g: &[f64],
    az_g: &[f64],
    shank_angle_deg: &[f64],
    smoothed_gx_dps: &[f64],
    timestamps_ms: &[f64],
    hs_start_idx: usize,
    to_idx: Option<usize>,
    hs_end_idx: usize,
) -> StrideSpatialMetrics {
    let n = ay_g
        .len()
        .min(az_g.len())
        .min(shank_angle_deg.len())
        .min(smoothed_gx_dps.len())
        .min(timestamps_ms.len());

    if hs_end_idx >= n || hs_end_idx <= hs_start_idx + 4 {
        return StrideSpatialMetrics {
            stride_length_m: 0.60,
            step_length_m: 0.30,
            clearance_m: 0.03,
            peak_shank_angle_deg: 0.0,
        };
    }

    // Anchor swing window start: prefer measured TO; otherwise find end of quiet mid-stance
    // before the swing peak (works across both normal 1.0s and stroke 3.5s strides).
    let peak_idx = (hs_start_idx..=hs_end_idx)
        .max_by(|&a, &b| smoothed_gx_dps[a].total_cmp(&smoothed_gx_dps[b]))
        .unwrap_or((hs_start_idx + hs_end_idx) / 2);

    let swing_start = if let Some(ti) = to_idx {
        ti.clamp(hs_start_idx + 2, peak_idx.max(hs_start_idx + 2))
    } else {
        // Walk backwards from peak_idx to find last quiet point (|gx| <= 12 dps).
        let mut s = hs_start_idx + ((hs_end_idx - hs_start_idx) / 3);
        for i in (hs_start_idx + 2..peak_idx).rev() {
            if smoothed_gx_dps[i].abs() <= 12.0 {
                s = i;
                break;
            }
        }
        s
    };

    let slice_start = swing_start.min(hs_end_idx - 3);
    let slice_end = hs_end_idx;
    let len = slice_end - slice_start + 1;

    let mut a_horiz = Vec::with_capacity(len);
    let mut a_vert_lin = Vec::with_capacity(len);
    let mut peak_angle = f64::NEG_INFINITY;

    for i in slice_start..=slice_end {
        let theta = shank_angle_deg[i] * DEG_TO_RAD;
        let ay = ay_g[i] * GRAVITY_MPS2;
        let az = az_g[i] * GRAVITY_MPS2;
        let a_v = -ay * theta.cos() + az * theta.sin();
        let a_h = -ay * theta.sin() - az * theta.cos();
        a_vert_lin.push(a_v - GRAVITY_MPS2);
        a_horiz.push(a_h);
        if shank_angle_deg[i] > peak_angle {
            peak_angle = shank_angle_deg[i];
        }
    }

    let ts_slice = &timestamps_ms[slice_start..=slice_end];
    let vh = zupt_linear_drift_correct(&trapezoidal_integrate_var_dt(&a_horiz, ts_slice), ts_slice);
    let vv = zupt_linear_drift_correct(
        &trapezoidal_integrate_var_dt(&a_vert_lin, ts_slice),
        ts_slice,
    );
    let ph = trapezoidal_integrate_var_dt(&vh, ts_slice);
    let pv = trapezoidal_integrate_var_dt(&vv, ts_slice);

    let raw_stride = ph.last().copied().unwrap_or(0.0).abs();
    let stride_length_m = raw_stride.clamp(0.30, 1.80);
    let step_length_m = (stride_length_m * 0.5).clamp(0.15, 0.90);

    let pv_min = pv.iter().copied().fold(f64::INFINITY, f64::min);
    let pv_max = pv.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    let clearance_m = (pv_max - pv_min).clamp(0.0, 0.30);

    StrideSpatialMetrics {
        stride_length_m,
        step_length_m,
        clearance_m,
        peak_shank_angle_deg: if peak_angle.is_finite() {
            peak_angle
        } else {
            0.0
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn zupt_drift_correction_zeros_endpoints() {
        let ts: Vec<f64> = (0..50).map(|i| i as f64 * 10.0).collect();
        let vel: Vec<f64> = (0..50).map(|i| 0.5 + 0.04 * i as f64).collect();
        let corr = zupt_linear_drift_correct(&vel, &ts);
        assert!(corr[0].abs() < 1e-9);
        assert!(corr.last().unwrap().abs() < 1e-9);
    }
}
