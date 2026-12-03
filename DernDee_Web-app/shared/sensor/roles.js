// Body segments a StepD sensor can be worn on. The role id is stored in the sensor (SET_ROLE) and
// in this browser, so a sensor keeps its place between sessions.
import { ROLE, ROLE_NAMES } from './protocol.js';

export { ROLE, ROLE_NAMES };

export const ROLE_LABEL_TH = {
  trunk: 'ลำตัว (หน้าอก)', thighL: 'ต้นขาซ้าย', thighR: 'ต้นขาขวา', shankL: 'หน้าแข้งซ้าย',
  shankR: 'หน้าแข้งขวา', footL: 'หลังเท้าซ้าย', footR: 'หลังเท้าขวา',
};

export const ROLE_LABEL_EN = {
  trunk: 'Trunk (Chest)', thighL: 'Left Thigh', thighR: 'Right Thigh', shankL: 'Left Shank',
  shankR: 'Right Shank', footL: 'Left Foot', footR: 'Right Foot',
};

export function getRoleLabel(role, lang = 'en') {
  const map = lang === 'th' ? ROLE_LABEL_TH : ROLE_LABEL_EN;
  return map[role] || role || '';
}

// roles in the order the device page lists them
export const ASSIGNABLE_ROLES = ROLE_NAMES.filter((name) => name !== 'none');

export const roleId = (name) => Math.max(0, ROLE_NAMES.indexOf(name));
export const roleName = (id) => ROLE_NAMES[id] || 'none';

// side and segment of a role: 'shankL' → { side: 'L', segment: 'shank' }
export function describeRole(role) {
  const m = /^(thigh|shank|foot)([LR])$/.exec(role || '');
  if (m) return { segment: m[1], side: m[2] };
  return { segment: role === 'trunk' ? 'trunk' : null, side: null };
}
