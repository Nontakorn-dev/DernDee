use std::f64::consts::{PI, SQRT_2};

/// Direct Form II Transposed 2nd-order Butterworth low-pass IIR filter.
/// Replaces the legacy 5-sample boxcar with a proper flat-passband filter.
#[derive(Debug, Clone)]
pub struct ButterworthLowPass2 {
    b0: f64,
    b1: f64,
    b2: f64,
    a1: f64,
    a2: f64,
    z1: f64,
    z2: f64,
    initialized: bool,
}

impl ButterworthLowPass2 {
    pub fn new(sample_rate_hz: f64, cutoff_hz: f64) -> Self {
        let fs = sample_rate_hz.max(1.0);
        let fc = cutoff_hz.clamp(0.1, fs * 0.45);
        let k = (PI * fc / fs).tan();
        let norm = 1.0 / (1.0 + SQRT_2 * k + k * k);
        let b0 = k * k * norm;
        let b1 = 2.0 * b0;
        let b2 = b0;
        let a1 = 2.0 * (k * k - 1.0) * norm;
        let a2 = (1.0 - SQRT_2 * k + k * k) * norm;
        Self {
            b0,
            b1,
            b2,
            a1,
            a2,
            z1: 0.0,
            z2: 0.0,
            initialized: false,
        }
    }

    #[inline]
    pub fn update(&mut self, x: f64) -> f64 {
        if !self.initialized {
            // Initialize steady state to first sample to prevent startup ringing.
            self.z1 = x * (1.0 - self.b0);
            self.z2 = x * (self.b2 - self.a2);
            self.initialized = true;
            return x;
        }
        let y = self.b0 * x + self.z1;
        self.z1 = self.b1 * x - self.a1 * y + self.z2;
        self.z2 = self.b2 * x - self.a2 * y;
        y
    }

    pub fn reset(&mut self) {
        self.z1 = 0.0;
        self.z2 = 0.0;
        self.initialized = false;
    }
}

/// Zero-phase forward-backward 2nd-order Butterworth filter (`filtfilt`) for window analysis.
/// Preserves exact gait event timestamps (zero phase lag) while attenuating high-frequency noise.
pub fn filtfilt_butterworth2(signal: &[f64], sample_rate_hz: f64, cutoff_hz: f64) -> Vec<f64> {
    if signal.len() < 4 {
        return signal.to_vec();
    }
    let mut fwd = ButterworthLowPass2::new(sample_rate_hz, cutoff_hz);
    let mut pass1 = Vec::with_capacity(signal.len());
    for &x in signal {
        pass1.push(fwd.update(x));
    }

    let mut rev = ButterworthLowPass2::new(sample_rate_hz, cutoff_hz);
    let mut out = vec![0.0; signal.len()];
    for i in (0..signal.len()).rev() {
        out[i] = rev.update(pass1[i]);
    }
    out
}

/// Time-constant-normalized exponential smoothing factor: `alpha = 1 - exp(-dt / tau)`.
#[inline]
pub fn dt_ema_alpha(dt_s: f64, tau_s: f64) -> f64 {
    if dt_s <= 0.0 {
        return 0.0;
    }
    if tau_s <= 1e-6 {
        return 1.0;
    }
    (1.0 - (-dt_s / tau_s).exp()).clamp(0.0, 1.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn butterworth_preserves_dc_and_attenuates_high_freq() {
        let dc = vec![5.0; 100];
        let out_dc = filtfilt_butterworth2(&dc, 100.0, 10.0);
        assert!((out_dc[50] - 5.0).abs() < 1e-3);

        // 40 Hz sine at 100 Hz sample rate with 8 Hz cutoff should be heavily attenuated.
        let hf: Vec<f64> = (0..200)
            .map(|i| (2.0 * PI * 40.0 * (i as f64) / 100.0).sin())
            .collect();
        let out_hf = filtfilt_butterworth2(&hf, 100.0, 8.0);
        let max_mid = out_hf[40..160]
            .iter()
            .map(|v| v.abs())
            .fold(0.0_f64, f64::max);
        assert!(max_mid < 0.05, "expected heavy attenuation, got {max_mid}");
    }
}
