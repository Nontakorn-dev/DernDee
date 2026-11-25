// Game signals: turn the sensor hub's per-segment readings into the one value a game needs.
// A frame looks like { segments: { trunk: { tilt, lean:[side, fwd] }, thighR: { tilt }, … }, t }.
// Each game lists the roles it needs in signal.roles and maps them in signal.fromSegments(seg).

const tiltOf = (seg, name) => {
  const s = seg?.[name];
  return s && Number.isFinite(s.tilt) ? s.tilt : null;
};

// value of one segment's tilt, or null while that sensor is missing/stale
export const tilt = (name) => (seg) => tiltOf(seg, name);

// mean of whichever of the named segments are present (e.g. one or both feet)
export const meanTilt = (...names) => (seg) => {
  const v = names.map((n) => tiltOf(seg, n)).filter((x) => x != null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

// two segments → a pair (both required)
export const pairTilt = (a, b) => (seg) => {
  const x = tiltOf(seg, a), y = tiltOf(seg, b);
  return x == null || y == null ? null : [x, y];
};

// trunk lean as a centre-of-pressure proxy: degrees / fullDeg, clamped to the unit disc
export const leanVector = (name, fullDeg = 18) => (seg) => {
  const l = seg?.[name]?.lean;
  if (!l || !l.every(Number.isFinite)) return null;
  let x = l[0] / fullDeg, y = l[1] / fullDeg;
  const r = Math.hypot(x, y);
  if (r > 1) { x /= r; y /= r; }
  return [x, y];
};

// does this frame have live readings for every role a game needs? An inner array means
// "any of these" (e.g. [['footL', 'footR']] — one or both feet).
export const hasRoles = (frame, roles = []) => !!frame?.segments && roles.length > 0
  && roles.every((r) => (Array.isArray(r) ? r.some((x) => frame.segments[x]) : frame.segments[r]));
export const flatRoles = (roles = []) => roles.flat();
