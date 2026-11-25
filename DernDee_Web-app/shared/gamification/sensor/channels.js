// Body segments the sensors can be placed on, and the helpers games use to turn segment
// readings into their one game value. A frame from the sensor hub looks like
//   { segments: { trunk: { tilt, lean:[side, fwd] }, thighR: { tilt }, … }, t }
// Each game lists the roles it needs in signal.roles and maps them in signal.fromSegments(seg).
import { ROLE, ROLE_NAMES } from './protocol.js';

export { ROLE, ROLE_NAMES };

export const ROLE_LABEL_TH = {
  trunk: 'ลำตัว (หน้าอก)', thighL: 'ต้นขาซ้าย', thighR: 'ต้นขาขวา', shankL: 'หน้าแข้งซ้าย',
  shankR: 'หน้าแข้งขวา', footL: 'หลังเท้าซ้าย', footR: 'หลังเท้าขวา',
};

export const roleId = (name) => Math.max(0, ROLE_NAMES.indexOf(name));
export const roleName = (id) => ROLE_NAMES[id] || 'none';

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
