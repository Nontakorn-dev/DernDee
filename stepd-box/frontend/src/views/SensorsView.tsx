import React from 'react';
import {
  Battery,
  Bluetooth,
  CheckCircle2,
  Cpu,
  Lightbulb,
  RefreshCw,
  Sliders,
} from 'lucide-react';
import { IMU_ROLES, POSITION_LABELS, SIMULATOR_SCENARIO_LABELS, t } from '../i18n';
import {
  BodyPosition,
  CalibrationProgress,
  Language,
  SensorStatus,
  SimulatorScenario,
} from '../types';

interface SensorsViewProps {
  lang: Language;
  sensors: SensorStatus[];
  calibration: CalibrationProgress | null;
  simulatorScenario: SimulatorScenario;
  onScan: () => void;
  onReconnect: () => void;
  onSetRole: (deviceId: string, position: BodyPosition) => void;
  onIdentify: (deviceId: string) => void;
  onStartCalibration: () => void;
  onCancelCalibration: () => void;
  onSelectSimulator: (scenario: SimulatorScenario) => void;
}

const ALL_SCENARIOS: SimulatorScenario[] = [
  'off',
  'idle_standing',
  'normal_walk',
  'stroke_slow_walk',
  'watering_trunk_lean',
  'marble_trunk2d',
  'sunrise_sit_to_stand',
  'lantern_knee_ext',
  'march_alternating',
  'bell_hamstring_curl',
  'mango_heel_raise',
  'bridge_toe_raise',
  'scale_weight_shift',
];

export const SensorsView: React.FC<SensorsViewProps> = ({
  lang,
  sensors,
  calibration,
  simulatorScenario,
  onScan,
  onReconnect,
  onSetRole,
  onIdentify,
  onStartCalibration,
  onCancelCalibration,
  onSelectSimulator,
}) => {
  const streamingCount = sensors.filter((s) => s.state === 'streaming').length;
  const isCalibrating = Boolean(calibration?.active);

  return (
    <div className="h-full overflow-y-auto px-8 py-6 flex flex-col gap-6">
      {/* Control Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-slate-900 border border-slate-700 rounded-3xl p-5">
        <div>
          <h2 className="text-2xl font-black text-white">
            {t(lang, 'จัดการเซ็นเซอร์ StepD MG24 & แผ่นวัดแรงกด', 'StepD MG24 BLE & Force Plate Hub')}
          </h2>
          <div className="text-base text-slate-400 mt-0.5">
            {t(
              lang,
              `กำลังสตรีม ${streamingCount} / ${sensors.length} ตัว (เชื่อมต่ออัตโนมัติ + ARQ กู้คืนแพ็กเก็ตไม่หาย)`,
              `${streamingCount} / ${sensors.length} live (Auto-reconnect + lossless MG24 ARQ)`
            )}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={onScan}
            className="px-5 py-3.5 rounded-2xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-black text-lg flex items-center gap-2"
          >
            <Bluetooth className="w-6 h-6" />
            <span>{t(lang, 'สแกน BLE', 'Scan BLE')}</span>
          </button>
          <button
            onClick={onReconnect}
            className="px-5 py-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white font-bold text-lg flex items-center gap-2"
          >
            <RefreshCw className="w-5 h-5" />
            <span>{t(lang, 'เชื่อมต่อใหม่', 'Reconnect')}</span>
          </button>
          {isCalibrating ? (
            <button
              onClick={onCancelCalibration}
              className="px-5 py-3.5 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white font-black text-lg"
            >
              {t(lang, 'ยกเลิกคาลิเบรต', 'Cancel Calib')}
            </button>
          ) : (
            <button
              onClick={onStartCalibration}
              className="px-5 py-3.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-lg flex items-center gap-2"
            >
              <Sliders className="w-5 h-5" />
              <span>{t(lang, 'คาลิเบรตยืนนิ่ง 3 วิ', '3s Stand Calibration')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Calibration Progress Banner */}
      {calibration && (calibration.active || calibration.error || calibration.progress_pct >= 100) && (
        <div
          className={`rounded-3xl p-5 border-2 ${
            calibration.error
              ? 'bg-rose-950/60 border-rose-500/60 text-rose-100'
              : calibration.active
              ? 'bg-sky-950/60 border-sky-400/60 text-sky-100'
              : 'bg-emerald-950/60 border-emerald-400/60 text-emerald-100'
          }`}
        >
          <div className="flex items-center justify-between text-xl font-black">
            <span>
              {calibration.error
                ? `${t(lang, 'คาลิเบรตไม่สำเร็จ', 'Calibration Failed')}: ${calibration.error}`
                : calibration.active
                ? t(lang, 'กรุณายืนนิ่งๆ กำลังวัดค่าศูนย์...', 'Stand still — calibrating sensors...')
                : t(lang, 'คาลิเบรตสำเร็จแล้ว!', 'Calibration Complete!')}
            </span>
            <span>{Math.round(calibration.progress_pct)}%</span>
          </div>
          <div className="h-3.5 rounded-full bg-slate-950 mt-3 overflow-hidden">
            <div
              className="h-full bg-emerald-400 transition-all duration-150"
              style={{ width: `${Math.min(100, Math.round(calibration.progress_pct))}%` }}
            />
          </div>
        </div>
      )}

      {/* 8 Sensor Slots Grid */}
      <div className="grid grid-cols-4 gap-4">
        {sensors.map((s) => {
          const isStreaming = s.state === 'streaming';
          const isWarning = s.state === 'reconnecting' || s.state === 'stale';
          const canManageMg24 =
            s.position !== 'force_plate' && Boolean(s.device_id) && !s.is_simulated;

          return (
            <div
              key={s.position}
              className={`rounded-3xl p-4 border-2 flex flex-col justify-between gap-3 ${
                isStreaming
                  ? 'bg-slate-900 border-emerald-500/60'
                  : isWarning
                  ? 'bg-slate-900 border-amber-500/60'
                  : 'bg-slate-900/70 border-slate-800'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="px-2.5 py-0.5 rounded-lg bg-slate-800 text-xs font-black text-sky-300">
                    {POSITION_LABELS[s.position].short}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold uppercase ${
                      isStreaming
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : isWarning
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {s.is_simulated ? 'SIM' : s.state}
                  </span>
                </div>

                <div className="text-xl font-black text-white mt-2">
                  {POSITION_LABELS[s.position][lang]}
                </div>
                <div className="text-xs text-slate-400 truncate">{s.device_name}</div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs font-bold text-slate-300 bg-slate-950/70 rounded-2xl p-2.5">
                <div className="flex items-center gap-1">
                  <Battery className="w-4 h-4 text-emerald-400" />
                  <span>{s.battery_pct !== null ? `${s.battery_pct}%` : '—'}</span>
                </div>
                <div className="text-right">
                  {s.packet_rate_hz > 0 ? `${s.packet_rate_hz.toFixed(0)} Hz` : '0 Hz'}
                </div>
                <div>
                  ARQ: <span className="text-sky-300">{s.retransmitted_samples}</span>
                </div>
                <div className="text-right">
                  Lost:{' '}
                  <span className={s.lost_samples > 0 ? 'text-rose-400' : 'text-emerald-400'}>
                    {s.lost_samples}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                {s.calibrated ? (
                  <span className="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-300">
                    <CheckCircle2 className="w-4 h-4" />
                    {t(lang, 'คาลิเบรตแล้ว', 'Calibrated')}
                  </span>
                ) : (
                  <span className="text-xs font-bold text-slate-500">
                    {s.firmware_version ? `FW v${s.firmware_version}` : t(lang, 'ยังไม่คาลิเบรต', 'Uncalibrated')}
                  </span>
                )}

                {canManageMg24 && s.device_id && (
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => onIdentify(s.device_id!)}
                      className="p-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/35 text-amber-200"
                      title={t(lang, 'กะพริบไฟ LED ระบุตัว', 'Blink LED Identify')}
                    >
                      <Lightbulb className="w-4 h-4" />
                    </button>
                    <select
                      aria-label="Assign Role"
                      value={s.position}
                      onChange={(e) => onSetRole(s.device_id!, e.target.value as BodyPosition)}
                      className="bg-slate-800 border border-slate-600 rounded-xl px-2 py-1 text-xs font-bold text-white"
                    >
                      {IMU_ROLES.map((role) => (
                        <option key={role} value={role}>
                          {POSITION_LABELS[role].short}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Built-in MG24 + Force Plate Simulator Panel */}
      <div className="rounded-3xl bg-slate-900 border border-slate-700 p-5">
        <div className="flex items-center gap-3 mb-4">
          <Cpu className="w-7 h-7 text-amber-400" />
          <div>
            <h3 className="text-xl font-black text-white">
              {t(lang, 'โหมดจำลองเซ็นเซอร์ MG24 ในตัว (สำหรับทดสอบโดยไม่ต้องต่อบอร์ด)', 'Built-in Wire-Accurate MG24 + Force Plate Simulator')}
            </h3>
            <p className="text-sm text-slate-400">
              {t(
                lang,
                'สร้างเฟรม 0xD1/0x51 + CRC-16 เหมือนบอร์ดจริง ผ่านตัวถอดรหัสและ ARQ เดียวกันทุกขั้นตอน',
                'Emits real CRC-16 0xD1/0x51 MG24 frames through the exact same Rust decoder, ARQ, and TiltTracker pipeline.'
              )}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-3">
          {ALL_SCENARIOS.map((sc) => {
            const active = simulatorScenario === sc;
            const info = SIMULATOR_SCENARIO_LABELS[sc];
            return (
              <button
                key={sc}
                onClick={() => onSelectSimulator(sc)}
                className={`px-4 py-3 rounded-2xl text-left font-bold text-sm border-2 transition ${
                  active
                    ? 'bg-amber-400 text-slate-950 border-amber-200 shadow-lg'
                    : 'bg-slate-950/70 text-slate-200 border-slate-800 hover:border-slate-500'
                }`}
              >
                {lang === 'th' ? info.th : info.en}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
