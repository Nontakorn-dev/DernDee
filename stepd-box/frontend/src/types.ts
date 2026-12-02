export type Language = 'th' | 'en';

export type BodyPosition =
  | 'trunk'
  | 'left_thigh'
  | 'right_thigh'
  | 'left_shank'
  | 'right_shank'
  | 'left_foot'
  | 'right_foot'
  | 'force_plate';

export type SensorConnectionState =
  | 'disconnected'
  | 'scanning'
  | 'connecting'
  | 'connected'
  | 'streaming'
  | 'reconnecting'
  | 'stale'
  | 'error';

export type SystemState =
  | 'booting'
  | 'ready'
  | 'calibrating'
  | 'active_session'
  | 'session_paused'
  | 'summary'
  | 'error_recovery';

export type SessionType = 'free_walk' | 'muscle_game';

export type MuscleGameId =
  | 'watering'
  | 'marble'
  | 'sunrise'
  | 'lantern'
  | 'march'
  | 'bell'
  | 'mango'
  | 'bridge'
  | 'scale';

export type MeterType = 'vbar' | 'radar' | 'dual' | 'split';

export type ExercisePhase =
  | 'countdown'
  | 'ready'
  | 'go'
  | 'hold'
  | 'return'
  | 'settle'
  | 'done';

export type SimulatorScenario =
  | 'off'
  | 'idle_standing'
  | 'normal_walk'
  | 'stroke_slow_walk'
  | 'watering_trunk_lean'
  | 'marble_trunk2d'
  | 'sunrise_sit_to_stand'
  | 'lantern_knee_ext'
  | 'march_alternating'
  | 'bell_hamstring_curl'
  | 'mango_heel_raise'
  | 'bridge_toe_raise'
  | 'scale_weight_shift';

export type AudioCue =
  | 'countdown_tick'
  | 'countdown_go'
  | 'hold_start'
  | 'rep_success'
  | 'beat_tick'
  | 'drum_boom'
  | 'bell_ring'
  | 'set_complete'
  | 'calibration_done'
  | 'warning';

export type AvatarClipId =
  | 'idle'
  | 'greeting'
  | 'caution'
  | 'posture'
  | 'clearance'
  | 'ready'
  | 'energy'
  | 'rhythm'
  | 'balance'
  | 'praise'
  | 'invite'
  | 'rest_a'
  | 'rest_b'
  | 'near_end'
  | 'turn_rest'
  | 'walkway_faster0'
  | 'walkway_faster1'
  | 'walkway_faster2'
  | 'walkway_longer0'
  | 'walkway_longer1'
  | 'walkway_longer2'
  | 'walkway_keep0'
  | 'walkway_keep1'
  | 'walkway_keep2';

export interface SensorStatus {
  position: BodyPosition;
  device_id: string | null;
  device_name: string;
  state: SensorConnectionState;
  is_simulated: boolean;
  rssi_dbm: number | null;
  battery_mv: number | null;
  battery_pct: number | null;
  firmware_version: number | null;
  odr_hz: number;
  packet_rate_hz: number;
  total_samples: number;
  retransmitted_samples: number;
  lost_samples: number;
  crc_errors: number;
  last_seen_ms: number | null;
  reconnect_attempts: number;
  calibrated: boolean;
}

export interface PatientProfile {
  id: string;
  full_name: string;
  height_cm: number;
  shank_length_cm: number | null;
  daily_step_goal: number;
  language: Language;
  created_at: string;
  updated_at: string;
}

export interface AppSettings {
  active_profile_id: string;
  language: Language;
  audio_enabled: boolean;
  voice_enabled: boolean;
  audio_volume: number;
  high_contrast: boolean;
  simple_game_view: boolean;
  auto_reconnect_ble: boolean;
}

export interface ClinicalRiskAssessment {
  model_id: string;
  risk_score: number;
  risk_level: 'low' | 'moderate' | 'high';
  primary_findings: string[];
  recommendation_th: string;
  recommendation_en: string;
}

export interface LevelSpec {
  label: string;
  lo: number;
  hi: number;
  hold_s: number;
}

export interface MuscleGameMeta {
  id: MuscleGameId;
  name_th: string;
  name_en: string;
  action_th: string;
  action_en: string;
  muscle_th: string;
  muscle_en: string;
  region: string;
  posture_th: string;
  posture_en: string;
  kit: 'imu' | 'plate';
  required_roles: BodyPosition[];
  meter_type: MeterType;
  meter_label_th: string;
  meter_unit: string;
  meter_min: number;
  meter_max: number;
  reps: number;
  min_lower_s: number;
  start_lo: number;
  start_hi: number;
  rest_value: number;
  levels: [LevelSpec, LevelSpec, LevelSpec];
  cue_ready_th: string;
  cue_go_th: string;
  cue_again_th: string;
  cue_hold_th: string;
  cue_return_th: string;
  cue_great_th: string;
}

export interface MuscleGameProgress {
  game_id: string;
  best_stars: number;
  level_stars: [number, number, number];
  suggested_level: number;
  plays: number;
  done_today: boolean;
}

export interface DailyScorePoint {
  date: string;
  points: number;
  games_completed: number;
}

export interface DailyScoreboard {
  today_date: string;
  today_points: number;
  total_points: number;
  today_games_done: number;
  daily_games_goal: number;
  total_stars: number;
  streak_days: number;
  today_steps: number;
  daily_step_goal: number;
  week: DailyScorePoint[];
  games: MuscleGameProgress[];
}

export interface LiveTelemetrySnapshot {
  timestamp_ms: number;
  total_steps: number;
  cadence_spm: number;
  speed_mps: number;
  step_length_m: number;
  stride_length_m: number;
  clearance_cm: number;
  symmetry_percent: number | null;
  trunk_tilt_deg: number | null;
  trunk_lean_deg: [number, number] | null;
  left_thigh_tilt_deg: number | null;
  right_thigh_tilt_deg: number | null;
  left_shank_tilt_deg: number | null;
  right_shank_tilt_deg: number | null;
  left_foot_tilt_deg: number | null;
  right_foot_tilt_deg: number | null;
  force_left_kg: number | null;
  force_right_kg: number | null;
  ai_risk: ClinicalRiskAssessment | null;
}

export interface CalibrationProgress {
  active: boolean;
  progress_pct: number;
  remaining_ms: number;
  sensors_ready: BodyPosition[];
  error: string | null;
}

export interface CoachEvent {
  clip: AvatarClipId;
  message_th: string;
  message_en: string;
  intent: string;
  timestamp_ms: number;
}

export interface VoiceCueEvent {
  text_th: string;
  text_en: string;
  voice_id: string;
  interrupt: boolean;
}

export interface PerRepRecord {
  rep: number;
  success: boolean;
  peak: number;
  hold: number;
  rise: number;
  lower: number;
  eased: boolean;
  band: unknown;
  side?: string;
  timing_ms?: number;
}

export interface ExerciseV1Details {
  schema?: string;
  exercise?: string;
  level?: number;
  reps?: { done: number; target: number };
  stars?: number;
  points?: number;
  duration_s?: number;
  input_source?: string;
  per_rep?: PerRepRecord[];
  quality?: {
    peak_mean_deg?: number;
    hold_mean_s?: number;
    smoothness_pct?: number;
    eased_reps?: number;
  };
  [key: string]: unknown;
}

export interface SessionSummary {
  duration_seconds: number;
  total_steps: number;
  cadence_spm: number | null;
  avg_speed_mps: number | null;
  avg_step_length_m: number | null;
  avg_stride_length_m: number | null;
  avg_clearance_m: number | null;
  symmetry_percent: number | null;
  stride_time_cv_pct: number | null;
  goal_progress_percent: number;
  score: number | null;
  stars: number | null;
  game_id: MuscleGameId | null;
  input_source: 'device' | 'sim' | 'manual' | string;
  is_clinical: boolean;
  ai_risk: ClinicalRiskAssessment | null;
  coach_recap_th: string | null;
  coach_recap_en: string | null;
  details: ExerciseV1Details;
}

export interface SessionRecord {
  id: string;
  profile_id: string;
  session_type: SessionType;
  started_at: string;
  ended_at: string;
  summary: SessionSummary;
}

export interface WalkwaySnapshot {
  phase: 'walking_out' | 'near_end' | 'turning' | 'returning' | 'rest';
  lap: number;
  lap_steps: number;
  lap_progress_pct: number;
}

export interface FreeWalkSnapshot {
  elapsed_s: number;
  total_steps: number;
  walkway: WalkwaySnapshot;
  cadence_spm: number;
  speed_mps: number;
  step_length_m: number;
  stride_length_m: number;
  clearance_cm: number;
  symmetry_percent: number | null;
  active_clip: AvatarClipId;
  active_message_th: string;
  active_message_en: string;
}

export interface MuscleGameSnapshot {
  game_id: MuscleGameId;
  meta: MuscleGameMeta;
  level: number;
  phase: ExercisePhase;
  countdown_word_th: string | null;
  rep: number;
  target_reps: number;
  value: number;
  value_secondary: number;
  target_lo: number;
  target_hi: number;
  target_2d: [number, number, number] | null;
  active_side: 'L' | 'R' | null;
  hold_progress: number;
  beat_progress: number;
  score_points: number;
  streak: number;
  cue_th: string;
  feedback_th: string | null;
  elapsed_s: number;
  sensor_waiting: boolean;
  input_source: string;
  weight_share_right: number | null;
  completed: boolean;
}

export interface BootstrapPayload {
  system_state: SystemState;
  active_session_type: SessionType | null;
  active_game_id: MuscleGameId | null;
  game_snapshot: unknown;
  simulator_scenario: SimulatorScenario;
  settings: AppSettings;
  profiles: PatientProfile[];
  active_profile: PatientProfile | null;
  sensors: SensorStatus[];
  telemetry: LiveTelemetrySnapshot;
  games_catalog: MuscleGameMeta[];
  scoreboard: DailyScoreboard;
  recent_sessions: SessionRecord[];
  last_completed_session: SessionRecord | null;
}

export interface HealthPayload {
  ok: boolean;
  product: string;
  protocol: string;
  version: string;
  arch: string;
  os: string;
  uptime_seconds: number;
  system_state: SystemState;
  transport_mode: string;
  simulator_scenario: SimulatorScenario;
  streaming_sensors: number;
  offline_mode: boolean;
}

export type ServerEvent =
  | {
      type: 'system_state_changed';
      state: SystemState;
      active_session_type: SessionType | null;
      active_game_id: MuscleGameId | null;
      simulator_scenario: SimulatorScenario;
    }
  | { type: 'sensors_updated'; sensors: SensorStatus[] }
  | { type: 'calibration_updated'; calibration: CalibrationProgress }
  | { type: 'telemetry_tick'; telemetry: LiveTelemetrySnapshot }
  | {
      type: 'game_snapshot';
      session_type: SessionType;
      game_id: MuscleGameId | null;
      state: unknown;
    }
  | { type: 'coach_cue'; event: CoachEvent }
  | { type: 'voice_cue'; event: VoiceCueEvent }
  | { type: 'audio_cue'; cue: AudioCue }
  | { type: 'session_completed'; session: SessionRecord }
  | { type: 'error'; message: string };

export type ClientCommand =
  | { type: 'scan_sensors' }
  | { type: 'reconnect_sensors' }
  | { type: 'set_sensor_role'; device_id: string; position: BodyPosition }
  | { type: 'identify_sensor'; device_id: string; seconds: number }
  | { type: 'start_calibration' }
  | { type: 'cancel_calibration' }
  | { type: 'start_session'; session_type: SessionType; config?: Record<string, unknown> }
  | { type: 'start_muscle_game'; game_id: MuscleGameId; level: number; manual_mode?: boolean }
  | { type: 'set_manual_input'; value_x: number; value_y: number }
  | { type: 'pause_session' }
  | { type: 'resume_session' }
  | { type: 'stop_session' }
  | { type: 'set_simulator_scenario'; scenario: SimulatorScenario }
  | { type: 'set_language'; language: Language };
