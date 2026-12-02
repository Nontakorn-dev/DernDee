import React from 'react';
import { Footprints, Gauge, Pause, Play, ShieldAlert, Square } from 'lucide-react';
import { AVATAR_CLIP_FILES, t } from '../i18n';
import {
  CoachEvent,
  FreeWalkSnapshot,
  Language,
  LiveTelemetrySnapshot,
} from '../types';

interface FreeWalkViewProps {
  lang: Language;
  snapshot: FreeWalkSnapshot | null;
  telemetry: LiveTelemetrySnapshot | null;
  coachEvent: CoachEvent | null;
  paused: boolean;
  onPauseToggle: () => void;
  onStop: () => void;
}

export const FreeWalkView: React.FC<FreeWalkViewProps> = ({
  lang,
  snapshot,
  telemetry,
  coachEvent,
  paused,
  onPauseToggle,
  onStop,
}) => {
  const clip = coachEvent?.clip ?? snapshot?.active_clip ?? 'idle';
  const clipFile = AVATAR_CLIP_FILES[clip] ?? '11.webm';
  const coachText =
    lang === 'th'
      ? coachEvent?.message_th || snapshot?.active_message_th || 'พร้อมเดินไปข้างหน้าอย่างมั่นคงครับ'
      : coachEvent?.message_en || snapshot?.active_message_en || 'Walk forward at a comfortable steady pace.';

  const steps = snapshot?.total_steps ?? telemetry?.total_steps ?? 0;
  const cadence = snapshot?.cadence_spm ?? telemetry?.cadence_spm ?? 0;
  const speed = snapshot?.speed_mps ?? telemetry?.speed_mps ?? 0;
  const stepLen = snapshot?.step_length_m ?? telemetry?.step_length_m ?? 0;
  const clearance = snapshot?.clearance_cm ?? telemetry?.clearance_cm ?? 0;
  const symmetry = snapshot?.symmetry_percent ?? telemetry?.symmetry_percent;
  const risk = telemetry?.ai_risk;

  const elapsed = Math.floor(snapshot?.elapsed_s ?? 0);
  const mm = String(Math.floor(elapsed / 60)).padStart(2, '0');
  const ss = String(elapsed % 60).padStart(2, '0');

  return (
    <div className="h-full px-8 py-5 grid grid-cols-12 gap-6 overflow-hidden">
      {/* Left: Offline Avatar Coach + 5m Walkway Progress */}
      <div className="col-span-5 flex flex-col gap-4 min-h-0">
        <div className="flex-1 rounded-3xl bg-gradient-to-b from-slate-900 to-slate-950 border-2 border-emerald-500/40 p-5 flex flex-col items-center justify-between relative overflow-hidden">
          <div className="w-full flex items-center justify-between z-10">
            <span className="px-4 py-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-extrabold text-base">
              {t(lang, 'โค้ช StepD (ออฟไลน์)', 'Offline Rehab Coach')}
            </span>
            <span className="text-2xl font-black text-white tabular-nums">
              {mm}:{ss}
            </span>
          </div>

          <video
            key={clipFile}
            src={`/assets/avatar/${clipFile}`}
            autoPlay
            loop
            muted
            playsInline
            className="w-full max-h-72 object-contain rounded-2xl my-2"
          />

          <div className="w-full rounded-2xl bg-slate-900/95 border border-slate-700 p-4 text-center z-10">
            <div className="text-2xl font-black text-white leading-snug">{coachText}</div>
          </div>
        </div>

        {/* 5m Walkway Lap Progress */}
        <div className="rounded-3xl bg-slate-900 border border-slate-700 p-4">
          <div className="flex items-center justify-between text-lg font-extrabold text-slate-200">
            <span>
              {t(lang, 'ทางเดิน 5 เมตร · รอบที่', '5m Walkway · Lap')}{' '}
              {snapshot?.walkway.lap ?? 1}
            </span>
            <span className="text-emerald-300 uppercase text-sm">
              {snapshot?.walkway.phase ?? 'walking_out'}
            </span>
          </div>
          <div className="h-4 rounded-full bg-slate-950 mt-2.5 overflow-hidden border border-slate-800">
            <div
              className="h-full bg-gradient-to-r from-emerald-500 to-sky-400 transition-all duration-200"
              style={{ width: `${Math.min(100, Math.round(snapshot?.walkway.lap_progress_pct ?? 0))}%` }}
            />
          </div>
        </div>
      </div>

      {/* Right: Live Biomechanics Grid + Controls */}
      <div className="col-span-7 flex flex-col gap-5 min-h-0">
        <div className="grid grid-cols-3 gap-4 flex-1">
          <MetricCard
            label={t(lang, 'จำนวนก้าวทั้งหมด', 'Total Steps')}
            value={String(steps)}
            unit={t(lang, 'ก้าว', 'steps')}
            accent="text-emerald-300"
            icon={<Footprints className="w-7 h-7 text-emerald-400" />}
          />
          <MetricCard
            label={t(lang, 'ความเร็วการเดิน', 'Walking Speed')}
            value={speed.toFixed(2)}
            unit="m/s"
            accent="text-sky-300"
            icon={<Gauge className="w-7 h-7 text-sky-400" />}
          />
          <MetricCard
            label={t(lang, 'จังหวะก้าว (Cadence)', 'Cadence')}
            value={cadence.toFixed(0)}
            unit="spm"
            accent="text-amber-300"
          />
          <MetricCard
            label={t(lang, 'ความยาวก้าว', 'Step Length')}
            value={(stepLen * 100).toFixed(0)}
            unit="cm"
            accent="text-teal-300"
          />
          <MetricCard
            label={t(lang, 'การยกเท้า (Clearance)', 'Foot Clearance')}
            value={clearance.toFixed(1)}
            unit="cm"
            accent="text-indigo-300"
          />
          <MetricCard
            label={t(lang, 'ความสมมาตร ซ้าย/ขวา', 'L/R Symmetry')}
            value={symmetry !== null && symmetry !== undefined ? `${symmetry.toFixed(0)}%` : '—'}
            unit={t(lang, 'โรบินสัน', 'Robinson')}
            accent="text-purple-300"
          />
        </div>

        {/* Live Offline AI Risk Banner */}
        <div className="rounded-3xl bg-slate-900 border border-slate-700 p-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <ShieldAlert
              className={`w-8 h-8 shrink-0 ${
                risk?.risk_level === 'high'
                  ? 'text-rose-400'
                  : risk?.risk_level === 'moderate'
                  ? 'text-amber-400'
                  : 'text-emerald-400'
              }`}
            />
            <div>
              <div className="text-lg font-black text-white">
                {t(lang, 'การประเมินความเสี่ยงออฟไลน์ (Local AI)', 'Offline Clinical Risk Model')}:{' '}
                <span className="uppercase text-emerald-300">
                  {risk ? `${risk.risk_level} (${Math.round(risk.risk_score * 100)}%)` : t(lang, 'กำลังเก็บข้อมูล...', 'Sampling...')}
                </span>
              </div>
              <div className="text-base text-slate-300">
                {risk
                  ? lang === 'th'
                    ? risk.recommendation_th
                    : risk.recommendation_en
                  : t(lang, 'เดินอย่างน้อย 4 ก้าวเพื่อเริ่มวิเคราะห์ความเสี่ยง', 'Walk at least 4 steps for live risk assessment.')}
              </div>
            </div>
          </div>
        </div>

        {/* Large Senior-Friendly Action Controls */}
        <div className="grid grid-cols-2 gap-4 shrink-0">
          <button
            onClick={onPauseToggle}
            className="py-5 rounded-3xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-2xl font-black flex items-center justify-center gap-3 shadow-lg"
          >
            {paused ? <Play className="w-8 h-8 fill-slate-950" /> : <Pause className="w-8 h-8" />}
            <span>{paused ? t(lang, 'เดินต่อ', 'Resume Walk') : t(lang, 'พักชั่วคราว', 'Pause Walk')}</span>
          </button>

          <button
            onClick={onStop}
            className="py-5 rounded-3xl bg-rose-600 hover:bg-rose-500 text-white text-2xl font-black flex items-center justify-center gap-3 shadow-lg"
          >
            <Square className="w-8 h-8 fill-white" />
            <span>{t(lang, 'จบการฝึกและบันทึกผล', 'Finish & Save')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

const MetricCard: React.FC<{
  label: string;
  value: string;
  unit: string;
  accent: string;
  icon?: React.ReactNode;
}> = ({ label, value, unit, accent, icon }) => (
  <div className="rounded-3xl bg-slate-900 border border-slate-700 p-5 flex flex-col justify-between">
    <div className="flex items-center justify-between">
      <span className="text-base font-bold text-slate-400">{label}</span>
      {icon}
    </div>
    <div className="mt-2">
      <div className={`text-5xl font-black tabular-nums ${accent}`}>{value}</div>
      <div className="text-base font-bold text-slate-400 mt-1">{unit}</div>
    </div>
  </div>
);
