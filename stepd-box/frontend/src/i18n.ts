import { AvatarClipId, BodyPosition, Language, MuscleGameId, SimulatorScenario } from './types';

export function t(lang: Language, th: string, en: string): string {
  return lang === 'th' ? th : en;
}

export const POSITION_LABELS: Record<BodyPosition, { th: string; en: string; short: string }> = {
  trunk: { th: 'ลำตัว (หน้าอก)', en: 'Trunk (Chest)', short: 'TRUNK' },
  left_thigh: { th: 'ต้นขาซ้าย', en: 'Left Thigh', short: 'L-THIGH' },
  right_thigh: { th: 'ต้นขาขวา', en: 'Right Thigh', short: 'R-THIGH' },
  left_shank: { th: 'หน้าแข้งซ้าย', en: 'Left Shank', short: 'L-SHANK' },
  right_shank: { th: 'หน้าแข้งขวา', en: 'Right Shank', short: 'R-SHANK' },
  left_foot: { th: 'เท้าซ้าย', en: 'Left Foot', short: 'L-FOOT' },
  right_foot: { th: 'เท้าขวา', en: 'Right Foot', short: 'R-FOOT' },
  force_plate: { th: 'แผ่นวัดแรงกด', en: 'Force Plate', short: 'PLATE' },
};

export const IMU_ROLES: BodyPosition[] = [
  'trunk',
  'left_thigh',
  'right_thigh',
  'left_shank',
  'right_shank',
  'left_foot',
  'right_foot',
];

export const SIMULATOR_SCENARIO_LABELS: Record<
  SimulatorScenario,
  { th: string; en: string; category: 'off' | 'walk' | 'game' }
> = {
  off: { th: 'ปิดจำลอง (ใช้ BLE จริง)', en: 'Off (Real MG24 BLE)', category: 'off' },
  idle_standing: { th: 'ยืนนิ่ง (สำหรับคาลิเบรต)', en: 'Idle Standing (Calibrate)', category: 'walk' },
  normal_walk: { th: 'เดินปกติ (Free Walk)', en: 'Normal Walk (Free Walk)', category: 'walk' },
  stroke_slow_walk: { th: 'เดินช้า/ไม่สมมาตร (Stroke)', en: 'Slow Asymmetric Walk', category: 'walk' },
  watering_trunk_lean: { th: 'รดน้ำต้นไม้ (Trunk Lean)', en: 'Watering (Trunk Lean)', category: 'game' },
  marble_trunk2d: { th: 'ไข่มุกสระบัว (Trunk 2D)', en: 'Marble Pond (Trunk 2D)', category: 'game' },
  sunrise_sit_to_stand: { th: 'อาทิตย์ขึ้น (Sit-to-Stand)', en: 'Sunrise (Sit-to-Stand)', category: 'game' },
  lantern_knee_ext: { th: 'ปล่อยโคม (เหยียดเข่า)', en: 'Lantern (Knee Ext)', category: 'game' },
  march_alternating: { th: 'ตีกลองย่ำเท้า (March)', en: 'March Drum (Alternating)', category: 'game' },
  bell_hamstring_curl: { th: 'ตีระฆัง (งอเข่า)', en: 'Temple Bell (Hamstring)', category: 'game' },
  mango_heel_raise: { th: 'สอยมะม่วง (เขย่งส้น)', en: 'Mango Pick (Heel Raise)', category: 'game' },
  bridge_toe_raise: { th: 'ยกสะพาน (กระดกปลายเท้า)', en: 'Drawbridge (Toe Raise)', category: 'game' },
  scale_weight_shift: { th: 'ตาชั่งทอง (Force Plate)', en: 'Gold Scale (Force Plate)', category: 'game' },
};

export const GAME_TO_SIMULATOR: Record<MuscleGameId, SimulatorScenario> = {
  watering: 'watering_trunk_lean',
  marble: 'marble_trunk2d',
  sunrise: 'sunrise_sit_to_stand',
  lantern: 'lantern_knee_ext',
  march: 'march_alternating',
  bell: 'bell_hamstring_curl',
  mango: 'mango_heel_raise',
  bridge: 'bridge_toe_raise',
  scale: 'scale_weight_shift',
};

export const GAME_ACCENTS: Record<
  MuscleGameId,
  { emoji: string; gradient: string; border: string; badge: string }
> = {
  watering: {
    emoji: '🌻',
    gradient: 'from-emerald-700/90 to-teal-900/95',
    border: 'border-emerald-400/50',
    badge: 'bg-emerald-500/20 text-emerald-200',
  },
  marble: {
    emoji: '🪷',
    gradient: 'from-cyan-700/90 to-sky-950/95',
    border: 'border-cyan-400/50',
    badge: 'bg-cyan-500/20 text-cyan-200',
  },
  sunrise: {
    emoji: '🌅',
    gradient: 'from-amber-600/90 to-orange-950/95',
    border: 'border-amber-400/50',
    badge: 'bg-amber-500/20 text-amber-200',
  },
  lantern: {
    emoji: '🏮',
    gradient: 'from-orange-700/90 to-rose-950/95',
    border: 'border-orange-400/50',
    badge: 'bg-orange-500/20 text-orange-200',
  },
  march: {
    emoji: '🥁',
    gradient: 'from-rose-700/90 to-red-950/95',
    border: 'border-rose-400/50',
    badge: 'bg-rose-500/20 text-rose-200',
  },
  bell: {
    emoji: '🔔',
    gradient: 'from-yellow-700/90 to-amber-950/95',
    border: 'border-yellow-400/50',
    badge: 'bg-yellow-500/20 text-yellow-200',
  },
  mango: {
    emoji: '🥭',
    gradient: 'from-lime-700/90 to-emerald-950/95',
    border: 'border-lime-400/50',
    badge: 'bg-lime-500/20 text-lime-200',
  },
  bridge: {
    emoji: '🌉',
    gradient: 'from-indigo-700/90 to-slate-950/95',
    border: 'border-indigo-400/50',
    badge: 'bg-indigo-500/20 text-indigo-200',
  },
  scale: {
    emoji: '⚖️',
    gradient: 'from-purple-700/90 to-violet-950/95',
    border: 'border-purple-400/50',
    badge: 'bg-purple-500/20 text-purple-200',
  },
};

export const AVATAR_CLIP_FILES: Record<AvatarClipId, string> = {
  idle: '11.webm',
  greeting: '1_IDLE_PROFESSIONAL.webm',
  caution: '2_GESTURE_CAUTION_LIFT.webm',
  posture: '3_GESTURE_POSTURE_ALIGN.webm',
  clearance: '4_GESTURE_MIMIC_BEND.webm',
  ready: '5_GESTURE_EXTEND_FORWARD.webm',
  energy: '6_GESTURE_HURRY_ROLL.webm',
  rhythm: '7_GESTURE_CONDUCTOR.webm',
  balance: '8_GESTURE_BALANCE_SCALES.webm',
  praise: '9_GESTURE_THUMBS_UP.webm',
  invite: '10_GESTURE_INVITE_WALK.webm',
  rest_a: '12_REST_BREAK_A.webm',
  rest_b: '13_REST_BREAK_B.webm',
  near_end: '14_NEAR_END.webm',
  turn_rest: '15_TURN_REST.webm',
  walkway_faster0: '16_WALKWAY_FASTER_3a1.webm',
  walkway_faster1: '16_WALKWAY_FASTER_3a2.webm',
  walkway_faster2: '16_WALKWAY_FASTER_3a3.webm',
  walkway_longer0: '17_WALKWAY_LONGER_STEP_3b1.webm',
  walkway_longer1: '17_WALKWAY_LONGER_STEP_3b2.webm',
  walkway_longer2: '17_WALKWAY_LONGER_STEP_3b3.webm',
  walkway_keep0: '18_WALKWAY_KEEP_3c1.webm',
  walkway_keep1: '18_WALKWAY_KEEP_3c2.webm',
  walkway_keep2: '18_WALKWAY_KEEP_3c3.webm',
};
