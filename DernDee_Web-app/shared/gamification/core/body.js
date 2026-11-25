// Body model for the movement pictograms (intro card + hub). Lengths in metres.
export const SEG = {
  spineY: 0.06, shoulderY: 0.5, shoulderZ: 0.215, neckY: 0.56, headY: 0.14, headR: 0.125,
  upperArm: 0.29, forearm: 0.27, hipY: -0.04, hipZ: 0.095, thigh: 0.4, shank: 0.4,
  sole: 0.085, heel: -0.05, toe: 0.17,
};

// Pose angles in degrees, figure facing +x:
// trunk +forward, hip +flexion, knee +flexion, ankle +dorsiflexion, sh +shoulder flexion, el +elbow flexion.
export const BASE = {
  trunk: 0, side: 0, neck: 0, hipL: 0, hipR: 0, kneeL: 0, kneeR: 0, ankleL: 0, ankleR: 0,
  abdL: 0, abdR: 0, shL: 8, shR: 8, elL: 12, elR: 12, shAbdL: 6, shAbdR: 6,
};
export const SEATED = { ...BASE, hipL: 90, hipR: 90, kneeL: 90, kneeR: 90, shL: 30, shR: 30, elL: 40, elR: 40 };
