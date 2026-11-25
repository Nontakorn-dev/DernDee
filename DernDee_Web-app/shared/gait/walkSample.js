// One sample from the sensor hub (shared/sensor/sensorHub.js → onSamples) → the sample the gait
// pipeline reads. Only shank sensors are used by Free Walk; anything else returns null.
//
// Gait frame of the shank algorithms (gaitProcessor, gaitCalibration, orientationTracker):
//   X → right (medio-lateral): gx is the sagittal shank angular velocity, positive in swing
//   Y → down along the shank:  standing still reads ay ≈ −1 g
//   Z → forward (anterior)
// Units: g and deg/s.
//
// SENSOR_TO_GAIT_AXES maps the StepD sensor's own axes onto that frame. It is the identity until
// the enclosure's shank mounting is confirmed on the bench: strap the sensor on, stand still and
// check ay ≈ −1 g, then swing the leg forward and check gx goes positive. Fix any mismatch here only.
import { describeRole } from '../sensor/roles.js';

export const SENSOR_TO_GAIT_AXES = Object.freeze({
  x: { from: 'x', sign: 1 },
  y: { from: 'y', sign: 1 },
  z: { from: 'z', sign: 1 },
});

export function toWalkSample(sample, axes = SENSOR_TO_GAIT_AXES) {
  const { segment, side } = describeRole(sample?.role);
  if (segment !== 'shank') return null;
  const axis = (kind, target) => sample[kind + axes[target].from] * axes[target].sign;
  return {
    sensorKey: sample.role,
    side,
    sensorMount: 'shank',
    backlog: !!sample.backlog,
    ax: axis('a', 'x'),
    ay: axis('a', 'y'),
    az: axis('a', 'z'),
    gx: axis('g', 'x'),
    gy: axis('g', 'y'),
    gz: axis('g', 'z'),
    timestampMs: sample.tMs,
  };
}
