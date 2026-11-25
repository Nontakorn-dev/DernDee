// Free Walk analyses the shank sensors: one leg or both.
import {
  GAIT_MAX_VISIBLE_SHANK_SENSORS,
  GAIT_SENSOR_STALE_AFTER_MS,
} from './gaitRuntimeConfig.js';

export const WALK_ROLES = ['shankL', 'shankR'];

const SIDE_ORDER = { L: 0, R: 1 };
const isWalkSensor = (node) => WALK_ROLES.includes(node.role);

// hub summary → is a shank sensor connected / streaming right now?
export const hasConnectedShankSensor = (summary) => summary.nodes.some((node) => isWalkSensor(node) && node.state === 'connected');
export const hasLiveShankSensor = (summary) => summary.nodes.some((node) => isWalkSensor(node) && node.live);

function sortSensorStates(left, right) {
  const sideDelta = (SIDE_ORDER[left?.side] ?? 2) - (SIDE_ORDER[right?.side] ?? 2);
  return sideDelta || (right?.lastSeenAt || 0) - (left?.lastSeenAt || 0);
}

// the shank sensors heard from recently, left first, at most `maxVisibleSensors`
export function resolveVisibleShankSensorKeys(sensorStates = [], {
  staleAfterMs = GAIT_SENSOR_STALE_AFTER_MS,
  maxVisibleSensors = GAIT_MAX_VISIBLE_SHANK_SENSORS,
} = {}) {
  const now = Date.now();
  return sensorStates
    .filter((state) => now - (state.lastSeenAt || 0) <= staleAfterMs && state.sensorMount === 'shank')
    .sort(sortSensorStates)
    .slice(0, maxVisibleSensors)
    .map((state) => state.sensorKey);
}
