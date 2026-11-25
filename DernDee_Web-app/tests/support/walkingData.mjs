// Synthetic shank IMU data for one walker, in the gait frame and units of shared/gait/walkSample.js:
//   X → right (medio-lateral), Y → down along the shank, Z → forward; g and deg/s, ~100 Hz.
// Shank angular velocity peaks ~350 deg/s in swing; stance ~62 % of the cycle.

const SAMPLE_RATE = 100;

export function generateWalkingData(options = {}) {
  const numStrides = options.numStrides || 8;
  const strideTime = options.strideTime || 1.1;
  const peakAngVel = options.peakAngVel || 350;
  const hsAngVel = options.hsAngVel || -180;
  const noiseLevel = options.noiseLevel || 1.0;
  const stancePct = 0.62;
  const dt = 1.0 / SAMPLE_RATE;
  const samples = [];

  for (let s = 0; s < numStrides; s++) {
    const currentStrideTime = strideTime * (1.0 + (Math.random() - 0.5) * 0.06);
    const currentSamples = Math.round(currentStrideTime * SAMPLE_RATE);

    for (let i = 0; i < currentSamples; i++) {
      const t = i / currentSamples;
      const gx = generateShankAngularVelocity(t, stancePct, peakAngVel, hsAngVel, noiseLevel);
      const { ax, ay, az } = generateAccelerometer(t, generateShankAngle(t, stancePct), stancePct, noiseLevel);
      samples.push({
        seq: samples.length,
        timestamp: samples.length * dt,
        ax, ay, az,
        gx,
        gy: (Math.random() - 0.5) * 10 * noiseLevel,
        gz: (Math.random() - 0.5) * 15 * noiseLevel,
      });
    }
  }

  return { samples };
}
function generateShankAngularVelocity(t, stancePct, peak, hsDip, noise) {
  let gx = 0;

  if (t < 0.05) {
    const phase = t / 0.05;
    gx = hsDip * Math.exp(-phase * 3) * Math.cos(phase * Math.PI);
  } else if (t < 0.15) {
    const phase = (t - 0.05) / 0.10;
    gx = -20 + 60 * phase;
  } else if (t < stancePct * 0.6) {
    const phase = (t - 0.15) / (stancePct * 0.6 - 0.15);
    gx = 40 + 20 * Math.sin(phase * Math.PI);
  } else if (t < stancePct) {
    const phase = (t - stancePct * 0.6) / (stancePct - stancePct * 0.6);
    gx = 60 - 80 * Math.sin(phase * Math.PI * 0.7);
    if (phase > 0.3 && phase < 0.7) {
      gx -= 40 * Math.exp(-Math.pow((phase - 0.5) / 0.1, 2));
    }
  } else {
    const swingPhase = (t - stancePct) / (1.0 - stancePct);
    gx = peak * Math.sin(swingPhase * Math.PI);
    if (swingPhase > 0.75) {
      const termPhase = (swingPhase - 0.75) / 0.25;
      gx -= (peak + Math.abs(hsDip)) * termPhase * termPhase;
    }
  }

  gx += (Math.random() - 0.5) * 8 * noise;
  return gx;
}

function generateShankAngle(t, stancePct) {
  if (t < stancePct) {
    const phase = t / stancePct;
    return -15 + 35 * phase;
  }

  const phase = (t - stancePct) / (1.0 - stancePct);
  return 20 - 35 * (1 - Math.cos(phase * Math.PI)) / 2;
}

function generateAccelerometer(t, shankAngle, stancePct, noise) {
  const thetaRad = shankAngle * Math.PI / 180;

  let ay = -Math.cos(thetaRad);
  let az = -Math.sin(thetaRad);
  let ax = 0;

  if (t < 0.08) {
    const impactPhase = t / 0.08;
    const impact = 2.5 * Math.exp(-impactPhase * 5) * Math.sin(impactPhase * Math.PI * 8);
    ay += impact;
    az += impact * 0.4;
  }

  if (t > stancePct - 0.05 && t < stancePct + 0.05) {
    const toPushPhase = (t - (stancePct - 0.05)) / 0.10;
    ay += 0.3 * Math.sin(toPushPhase * Math.PI);
  }

  if (t > stancePct) {
    const swingPhase = (t - stancePct) / (1.0 - stancePct);
    az += 0.2 * Math.sin(swingPhase * Math.PI * 2);
  }

  ax += (Math.random() - 0.5) * 0.05 * noise;
  ay += (Math.random() - 0.5) * 0.04 * noise;
  az += (Math.random() - 0.5) * 0.04 * noise;

  return { ax, ay, az };
}

