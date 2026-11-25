import { band, in1, err1 } from '../core/runner.js';

export { band };
export const pc = (x) => Math.round(Math.max(0, Math.min(1, x)) * 100);
export const sec = (x) => (Math.round(x * 10) / 10).toFixed(1);
export const score3 = (...xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

// Defaults for games driven by one number (a joint angle or a load ratio).
export function oneD(spec) {
  const [slo, shi] = spec.start;
  const rest = spec.signal.rest;
  const easier = (t) => {
    const d = (t.to - rest) * 0.2;
    return band(t.lo - d, t.hi - d);
  };
  return {
    inTarget: (v, t) => !!t && in1(v, t),
    inStartForCue: (v) => v >= slo && v <= shi,
    plan: `${spec.reps} ครั้ง · ค้าง ${spec.hold} วินาที`,
    session: () => ({
      reps: spec.reps,
      hold: spec.hold,
      minLower: spec.minLower ?? 1.6,
      target: spec.target,
      inStart: (v) => v >= slo && v <= shi,
      inTarget: in1,
      err: err1,
      restErr: (v) => Math.min(1, Math.abs(v - rest) / Math.max(1e-6, shi - slo)),
      amount: spec.amount || ((v) => v),
      easier: spec.easier || easier,
    }),
    ...spec,
  };
}
