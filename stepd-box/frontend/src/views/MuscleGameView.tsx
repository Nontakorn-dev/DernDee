import React, { useEffect, useRef } from 'react';
import {
  AlertTriangle,
  Eye,
  Flame,
  Gamepad2,
  Pause,
  Play,
  Square,
  Trophy,
} from 'lucide-react';
import { GAME_ACCENTS, POSITION_LABELS, t } from '../i18n';
import { Language, MuscleGameSnapshot } from '../types';

interface MuscleGameViewProps {
  lang: Language;
  snapshot: MuscleGameSnapshot | null;
  paused: boolean;
  simpleView: boolean;
  onToggleSimpleView: () => void;
  onManualInput: (valueX: number, valueY: number) => void;
  onPauseToggle: () => void;
  onStop: () => void;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export const MuscleGameView: React.FC<MuscleGameViewProps> = ({
  lang,
  snapshot,
  paused,
  simpleView,
  onToggleSimpleView,
  onManualInput,
  onPauseToggle,
  onStop,
}) => {
  const manualRef = useRef({ x: 0, y: 0 });
  const isManual = snapshot?.input_source === 'manual';

  // Keyboard / remote manual override when running in manual/demo mode
  useEffect(() => {
    if (!snapshot || !isManual) return;

    const meta = snapshot.meta;
    const isRadar = meta.meter_type === 'radar';
    const isSplit = meta.meter_type === 'split';
    const isDual = meta.meter_type === 'dual';

    const onKeyDown = (e: KeyboardEvent) => {
      if (isRadar) {
        const step = 0.14;
        if (e.key === 'ArrowRight') manualRef.current.x = clamp(manualRef.current.x + step, -1, 1);
        else if (e.key === 'ArrowLeft') manualRef.current.x = clamp(manualRef.current.x - step, -1, 1);
        else if (e.key === 'ArrowUp') manualRef.current.y = clamp(manualRef.current.y + step, -1, 1);
        else if (e.key === 'ArrowDown') manualRef.current.y = clamp(manualRef.current.y - step, -1, 1);
        else if (e.key === ' ') {
          manualRef.current = { x: 0, y: 0 };
        } else {
          return;
        }
        e.preventDefault();
        onManualInput(manualRef.current.x, manualRef.current.y);
        return;
      }

      if (isDual) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          manualRef.current.x = 55;
          manualRef.current.y = 0;
          onManualInput(55, 0);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          manualRef.current.x = 0;
          manualRef.current.y = 55;
          onManualInput(0, 55);
        } else if (e.key === 'ArrowDown' || e.key === ' ') {
          e.preventDefault();
          manualRef.current = { x: 0, y: 0 };
          onManualInput(0, 0);
        }
        return;
      }

      if (isSplit) {
        const step = 0.08;
        if (e.key === 'ArrowRight') {
          manualRef.current.x = clamp((manualRef.current.x || 0.5) + step, 0.1, 0.9);
        } else if (e.key === 'ArrowLeft') {
          manualRef.current.x = clamp((manualRef.current.x || 0.5) - step, 0.1, 0.9);
        } else if (e.key === ' ') {
          manualRef.current.x = 0.5;
        } else {
          return;
        }
        e.preventDefault();
        onManualInput(manualRef.current.x, 0);
        return;
      }

      // 1D vbar games
      const span = meta.meter_max - meta.meter_min;
      const step = span * 0.12;
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
        e.preventDefault();
        manualRef.current.x = clamp(manualRef.current.x + step, meta.meter_min, meta.meter_max);
        onManualInput(manualRef.current.x, 0);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
        e.preventDefault();
        manualRef.current.x = clamp(manualRef.current.x - step, meta.meter_min, meta.meter_max);
        onManualInput(manualRef.current.x, 0);
      } else if (e.key === ' ') {
        e.preventDefault();
        manualRef.current.x = meta.rest_value;
        onManualInput(meta.rest_value, 0);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [snapshot?.game_id, isManual, onManualInput]);

  if (!snapshot) {
    return (
      <div className="h-full flex items-center justify-center text-2xl font-bold text-slate-300">
        {t(lang, 'กำลังเตรียมเกมฝึกกล้ามเนื้อ...', 'Preparing muscle game...')}
      </div>
    );
  }

  const { meta } = snapshot;
  const accent = GAME_ACCENTS[snapshot.game_id];
  const inHold = snapshot.phase === 'hold';
  const progressPct = Math.min(
    100,
    Math.round((snapshot.rep / Math.max(1, snapshot.target_reps)) * 100)
  );

  // Normalized 0..1 reading for illustrated visuals
  const norm1d = clamp(
    (snapshot.value - meta.meter_min) / Math.max(1e-6, meta.meter_max - meta.meter_min),
    0,
    1
  );
  const bandLoNorm = clamp(
    (snapshot.target_lo - meta.meter_min) / Math.max(1e-6, meta.meter_max - meta.meter_min),
    0,
    1
  );
  const bandHiNorm = clamp(
    (snapshot.target_hi - meta.meter_min) / Math.max(1e-6, meta.meter_max - meta.meter_min),
    0,
    1
  );

  return (
    <div className="h-full px-8 py-5 flex flex-col gap-5 relative overflow-hidden">
      {/* Top Game HUD */}
      <div className="grid grid-cols-12 gap-4 items-center shrink-0">
        <div className="col-span-5 flex items-center gap-4 bg-slate-900/90 border border-slate-700 rounded-3xl px-5 py-3">
          <span className="text-4xl">{accent.emoji}</span>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-2xl font-black text-white">
                {lang === 'th' ? meta.name_th : meta.name_en}
              </h2>
              <span className="px-2.5 py-0.5 rounded-full bg-white/15 text-sm font-extrabold text-white">
                L{snapshot.level + 1}
              </span>
              {snapshot.input_source !== 'device' && (
                <span className="px-2.5 py-0.5 rounded-full bg-amber-500/25 border border-amber-400/50 text-amber-200 text-xs font-extrabold uppercase">
                  {snapshot.input_source}
                </span>
              )}
            </div>
            <div className="text-base text-slate-300 font-semibold">
              {lang === 'th' ? meta.muscle_th : meta.muscle_en} ·{' '}
              {lang === 'th' ? meta.posture_th : meta.posture_en}
            </div>
          </div>
        </div>

        <div className="col-span-3 bg-slate-900/90 border border-slate-700 rounded-3xl px-5 py-3 text-center">
          <div className="text-sm font-bold text-slate-400">
            {t(lang, 'จำนวนครั้ง', 'Reps Completed')}
          </div>
          <div className="text-4xl font-black text-emerald-300">
            {snapshot.rep}{' '}
            <span className="text-2xl text-slate-400">/ {snapshot.target_reps}</span>
          </div>
          <div className="h-2 rounded-full bg-slate-800 mt-1.5 overflow-hidden">
            <div
              className="h-full bg-emerald-400 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        <div className="col-span-2 bg-slate-900/90 border border-slate-700 rounded-3xl px-4 py-3 flex items-center justify-around">
          <div className="text-center">
            <div className="flex items-center justify-center gap-1 text-amber-300 font-black text-2xl">
              <Trophy className="w-5 h-5" />
              {snapshot.score_points}
            </div>
            <div className="text-xs font-bold text-slate-400">{t(lang, 'แต้ม', 'Points')}</div>
          </div>
          <div className="text-center">
            <div className="flex items-center justify-center gap-1 text-orange-300 font-black text-2xl">
              <Flame className="w-5 h-5" />
              {snapshot.streak}
            </div>
            <div className="text-xs font-bold text-slate-400">{t(lang, 'ต่อเนื่อง', 'Streak')}</div>
          </div>
        </div>

        <div className="col-span-2 flex items-center justify-end gap-2">
          <button
            onClick={onToggleSimpleView}
            className="px-4 py-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white font-bold flex items-center gap-2"
            title={t(lang, 'สลับมุมมองกราฟคลินิก', 'Toggle Clinical Gauge View')}
          >
            <Eye className="w-6 h-6" />
            <span className="text-sm">
              {simpleView ? t(lang, 'ภาพเกม', 'Scene') : t(lang, 'กราฟ', 'Gauge')}
            </span>
          </button>
          <button
            onClick={onPauseToggle}
            className="p-3.5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black"
            aria-label="Pause"
          >
            {paused ? <Play className="w-6 h-6" /> : <Pause className="w-6 h-6" />}
          </button>
          <button
            onClick={onStop}
            className="p-3.5 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white font-black"
            aria-label="Stop"
          >
            <Square className="w-6 h-6" />
          </button>
        </div>
      </div>

      {/* Main Stage: Illustrated Game OR Clinical Simple Gauge */}
      <div className="flex-1 grid grid-cols-12 gap-5 min-h-0">
        {/* Left/Center Primary Stage */}
        <div
          className={`col-span-8 rounded-3xl border-2 relative overflow-hidden flex flex-col justify-between p-6 ${
            simpleView
              ? 'bg-slate-950 border-slate-600'
              : `bg-gradient-to-b ${accent.gradient} ${accent.border}`
          }`}
        >
          {/* Cue Banner */}
          <div className="flex items-center justify-between gap-4 z-10">
            <div className="px-6 py-3 rounded-2xl bg-slate-950/75 border border-white/20 backdrop-blur">
              <div className="text-3xl font-black text-white">{snapshot.cue_th}</div>
              {snapshot.feedback_th && (
                <div className="text-xl font-extrabold text-amber-300 mt-0.5">
                  {snapshot.feedback_th}
                </div>
              )}
            </div>

            {snapshot.hold_progress > 0 && (
              <div className="px-5 py-3 rounded-2xl bg-emerald-500/30 border-2 border-emerald-300 text-emerald-100 text-2xl font-black">
                {t(lang, 'ค้างไว้', 'HOLD')} {Math.round(snapshot.hold_progress * 100)}%
              </div>
            )}
          </div>

          {/* Core Visual Canvas */}
          <div className="flex-1 flex items-center justify-center min-h-0 py-3">
            {simpleView ? (
              <ClinicalSimpleGauge
                snapshot={snapshot}
                norm1d={norm1d}
                bandLoNorm={bandLoNorm}
                bandHiNorm={bandHiNorm}
                lang={lang}
              />
            ) : (
              <IllustratedGameScene
                snapshot={snapshot}
                norm1d={norm1d}
                bandLoNorm={bandLoNorm}
                bandHiNorm={bandHiNorm}
                inHold={inHold}
                lang={lang}
              />
            )}
          </div>

          {/* Hold Progress Bar */}
          <div className="z-10">
            <div className="h-5 rounded-full bg-slate-950/70 border border-white/20 overflow-hidden">
              <div
                className={`h-full transition-all duration-100 ${
                  inHold ? 'bg-emerald-400' : 'bg-sky-400/70'
                }`}
                style={{ width: `${Math.round(snapshot.hold_progress * 100)}%` }}
              />
            </div>
          </div>

          {/* Countdown Overlay */}
          {snapshot.phase === 'countdown' && snapshot.countdown_word_th && (
            <div className="absolute inset-0 bg-slate-950/75 backdrop-blur-sm flex flex-col items-center justify-center z-20">
              <div className="text-8xl font-black text-amber-300 drop-shadow-lg">
                {snapshot.countdown_word_th}
              </div>
              <div className="text-2xl font-bold text-white/90 mt-4">{meta.cue_ready_th}</div>
            </div>
          )}

          {/* Sensor Disconnected Pause Banner */}
          {snapshot.sensor_waiting && (
            <div className="absolute inset-0 bg-slate-950/85 backdrop-blur-sm flex flex-col items-center justify-center gap-4 p-8 text-center z-30">
              <AlertTriangle className="w-16 h-16 text-amber-400" />
              <div className="text-3xl font-black text-white">
                {t(lang, 'รอสัญญาณเซ็นเซอร์ MG24', 'Waiting for Required Sensor')}
              </div>
              <div className="text-xl text-slate-300">
                {meta.required_roles.map((r) => POSITION_LABELS[r][lang]).join(' + ')}
              </div>
              <div className="text-lg text-slate-400">
                {t(
                  lang,
                  'กรุณาเปิดเซ็นเซอร์ หรือกลับไปหน้าเซ็นเซอร์เพื่อเปิดโหมดจำลอง',
                  'Turn on the sensor or enable a Simulator Scenario on the Sensors screen.'
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right Telemetry & Manual Control Panel */}
        <div className="col-span-4 flex flex-col gap-4">
          <div className="rounded-3xl bg-slate-900 border border-slate-700 p-5 flex-1 flex flex-col justify-between">
            <div>
              <div className="text-lg font-bold text-slate-400">{meta.meter_label_th}</div>
              <div className="text-5xl font-black text-white mt-1 tabular-nums">
                {meta.meter_type === 'split'
                  ? `${Math.round(snapshot.value * 100)}%`
                  : meta.meter_type === 'radar'
                  ? `${Math.round(snapshot.value * 100)}%, ${Math.round(
                      snapshot.value_secondary * 100
                    )}%`
                  : `${snapshot.value.toFixed(1)}${meta.meter_unit}`}
              </div>
              <div className="mt-3 px-4 py-2.5 rounded-2xl bg-slate-950 border border-slate-800 text-lg font-bold text-emerald-300">
                {t(lang, 'โซนเป้าหมาย', 'Target Band')}:{' '}
                {meta.meter_type === 'split'
                  ? `${Math.round(snapshot.target_lo * 100)}–${Math.round(
                      snapshot.target_hi * 100
                    )}%`
                  : meta.meter_type === 'radar'
                  ? meta.levels[snapshot.level]?.label
                  : `${snapshot.target_lo.toFixed(0)}–${snapshot.target_hi.toFixed(0)}${
                      meta.meter_unit
                    }`}
              </div>

              {snapshot.weight_share_right !== null && (
                <div className="mt-3 px-4 py-2.5 rounded-2xl bg-slate-950 border border-slate-800">
                  <div className="text-sm text-slate-400 font-bold">
                    {t(lang, 'สมดุลน้ำหนัก ซ้าย / ขวา', 'Weight Balance L / R')}
                  </div>
                  <div className="text-xl font-black text-sky-300 mt-0.5">
                    {Math.round((1 - snapshot.weight_share_right) * 100)}% /{' '}
                    {Math.round(snapshot.weight_share_right * 100)}%
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-2 text-base text-slate-300">
              <div className="flex justify-between">
                <span>{t(lang, 'สถานะรอบ', 'Phase')}</span>
                <span className="font-black uppercase text-amber-300">{snapshot.phase}</span>
              </div>
              <div className="flex justify-between">
                <span>{t(lang, 'เวลา', 'Elapsed')}</span>
                <span className="font-black text-white">
                  {Math.floor(snapshot.elapsed_s)}s
                </span>
              </div>
              <div className="flex justify-between">
                <span>{t(lang, 'เซ็นเซอร์', 'Sensors')}</span>
                <span className="font-bold text-sky-300">
                  {meta.required_roles.map((r) => POSITION_LABELS[r].short).join(' + ')}
                </span>
              </div>
            </div>
          </div>

          {/* Manual / Demo Remote Pad */}
          {isManual && (
            <div className="rounded-3xl bg-slate-900 border-2 border-amber-400/50 p-4 flex flex-col gap-3">
              <div className="flex items-center gap-2 text-amber-300 font-extrabold text-base">
                <Gamepad2 className="w-5 h-5" />
                <span>{t(lang, 'ควบคุมโหมดทดลอง (ปุ่มลูกศร)', 'Demo Control (Arrow Keys)')}</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => {
                    if (meta.meter_type === 'radar' && snapshot.target_2d) {
                      manualRef.current = { x: snapshot.target_2d[0], y: snapshot.target_2d[1] };
                      onManualInput(snapshot.target_2d[0], snapshot.target_2d[1]);
                    } else if (meta.meter_type === 'dual') {
                      const isL = snapshot.active_side !== 'R';
                      onManualInput(isL ? 55 : 0, isL ? 0 : 55);
                    } else {
                      const mid = (snapshot.target_lo + snapshot.target_hi) / 2;
                      manualRef.current.x = mid;
                      onManualInput(mid, 0);
                    }
                  }}
                  className="py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-base"
                >
                  {t(lang, 'เข้าโซนเป้าหมาย', 'Hit Target')}
                </button>
                <button
                  onClick={() => {
                    const rest = meta.meter_type === 'split' ? 0.5 : meta.rest_value;
                    manualRef.current = { x: rest, y: 0 };
                    onManualInput(rest, 0);
                  }}
                  className="py-3 rounded-2xl bg-slate-700 hover:bg-slate-600 text-white font-black text-base"
                >
                  {t(lang, 'กลับท่าเริ่มต้น', 'Return Rest')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* ---------- High-Contrast Clinical Simple Gauge View ---------- */
const ClinicalSimpleGauge: React.FC<{
  snapshot: MuscleGameSnapshot;
  norm1d: number;
  bandLoNorm: number;
  bandHiNorm: number;
  lang: Language;
}> = ({ snapshot, norm1d, bandLoNorm, bandHiNorm, lang }) => {
  const { meta } = snapshot;

  if (meta.meter_type === 'radar') {
    const [tx, ty, tr] = snapshot.target_2d ?? [0, 0.55, 0.2];
    const px = 150 + clamp(snapshot.value, -1, 1) * 115;
    const py = 150 - clamp(snapshot.value_secondary, -1, 1) * 115;
    const gx = 150 + tx * 115;
    const gy = 150 - ty * 115;
    return (
      <svg viewBox="0 0 300 300" className="w-80 h-80">
        <circle cx="150" cy="150" r="125" fill="#0f172a" stroke="#475569" strokeWidth="4" />
        <line x1="150" y1="25" x2="150" y2="275" stroke="#334155" strokeWidth="2" />
        <line x1="25" y1="150" x2="275" y2="150" stroke="#334155" strokeWidth="2" />
        <circle
          cx={gx}
          cy={gy}
          r={Math.max(18, tr * 115)}
          fill="rgba(52,211,153,0.28)"
          stroke="#34d399"
          strokeWidth="4"
        />
        <circle cx={px} cy={py} r="14" fill="#fbbf24" stroke="#ffffff" strokeWidth="3" />
      </svg>
    );
  }

  if (meta.meter_type === 'dual') {
    const leftPct = clamp((snapshot.value / 70) * 100, 0, 100);
    const rightPct = clamp((snapshot.value_secondary / 70) * 100, 0, 100);
    return (
      <div className="w-full max-w-xl grid grid-cols-2 gap-10 items-end h-72">
        {[
          { label: t(lang, 'ซ้าย (L)', 'LEFT'), pct: leftPct, active: snapshot.active_side === 'L' },
          { label: t(lang, 'ขวา (R)', 'RIGHT'), pct: rightPct, active: snapshot.active_side === 'R' },
        ].map((col) => (
          <div key={col.label} className="flex flex-col items-center h-full justify-end gap-3">
            <div
              className={`w-28 flex-1 rounded-3xl bg-slate-900 border-4 relative overflow-hidden ${
                col.active ? 'border-amber-400' : 'border-slate-700'
              }`}
            >
              <div
                className="absolute bottom-0 left-0 right-0 bg-emerald-400 transition-all duration-75"
                style={{ height: `${col.pct}%` }}
              />
            </div>
            <div className="text-2xl font-black text-white">{col.label}</div>
          </div>
        ))}
      </div>
    );
  }

  if (meta.meter_type === 'split') {
    const pct = clamp(snapshot.value * 100, 0, 100);
    const lo = clamp(snapshot.target_lo * 100, 0, 100);
    const hi = clamp(snapshot.target_hi * 100, 0, 100);
    return (
      <div className="w-full max-w-2xl flex flex-col gap-5">
        <div className="flex justify-between text-2xl font-black text-slate-200">
          <span>{t(lang, 'ซ้าย', 'LEFT')}</span>
          <span>50 / 50</span>
          <span>{t(lang, 'ขวา', 'RIGHT')}</span>
        </div>
        <div className="h-20 rounded-3xl bg-slate-900 border-4 border-slate-600 relative overflow-hidden">
          <div
            className="absolute top-0 bottom-0 bg-emerald-500/35 border-x-4 border-emerald-400"
            style={{ left: `${lo}%`, width: `${Math.max(4, hi - lo)}%` }}
          />
          <div
            className="absolute top-1 bottom-1 w-4 -ml-2 rounded-full bg-amber-300 shadow-lg"
            style={{ left: `${pct}%` }}
          />
        </div>
      </div>
    );
  }

  // Default vbar clinical gauge
  return (
    <div className="flex items-center gap-10 h-72">
      <div className="w-32 h-full rounded-3xl bg-slate-900 border-4 border-slate-600 relative overflow-hidden">
        <div
          className="absolute left-0 right-0 bg-emerald-500/35 border-y-4 border-emerald-400"
          style={{
            bottom: `${bandLoNorm * 100}%`,
            height: `${Math.max(6, (bandHiNorm - bandLoNorm) * 100)}%`,
          }}
        />
        <div
          className="absolute bottom-0 left-0 right-0 bg-amber-400/80 transition-all duration-75"
          style={{ height: `${norm1d * 100}%` }}
        />
      </div>
      <div className="text-left space-y-3">
        <div className="text-6xl font-black text-white tabular-nums">
          {snapshot.value.toFixed(1)}
          {meta.meter_unit}
        </div>
        <div className="text-2xl font-bold text-emerald-300">
          {t(lang, 'เป้าหมาย', 'Target')}: {snapshot.target_lo.toFixed(0)}–
          {snapshot.target_hi.toFixed(0)}
          {meta.meter_unit}
        </div>
      </div>
    </div>
  );
};

/* ---------- Illustrated Scene Renderer for All 9 StepD Muscle Games ---------- */
const IllustratedGameScene: React.FC<{
  snapshot: MuscleGameSnapshot;
  norm1d: number;
  bandLoNorm: number;
  bandHiNorm: number;
  inHold: boolean;
  lang: Language;
}> = ({ snapshot, norm1d, bandLoNorm, bandHiNorm, inHold, lang }) => {
  switch (snapshot.game_id) {
    case 'marble': {
      const [tx, ty, tr] = snapshot.target_2d ?? [0, 0.55, 0.2];
      const px = 210 + clamp(snapshot.value, -1, 1) * 125;
      const py = 165 - clamp(snapshot.value_secondary, -1, 1) * 125;
      const gx = 210 + tx * 125;
      const gy = 165 - ty * 125;
      return (
        <svg viewBox="0 0 420 330" className="w-full max-w-lg h-full">
          <ellipse cx="210" cy="165" rx="180" ry="145" fill="#0c4a6e" stroke="#38bdf8" strokeWidth="4" />
          <ellipse cx="210" cy="165" rx="125" ry="125" fill="none" stroke="rgba(186,230,253,0.25)" strokeDasharray="6 6" strokeWidth="2" />
          {/* Lotus Target */}
          <g transform={`translate(${gx}, ${gy})`}>
            <circle r={Math.max(22, tr * 125)} fill="rgba(52,211,153,0.22)" stroke="#34d399" strokeWidth="3" />
            <circle r={inHold ? 22 : 16} fill="#f472b6" opacity="0.9" />
            <circle r="7" fill="#fde047" />
          </g>
          {/* Pearl */}
          <circle cx={px} cy={py} r="15" fill="#fef9c3" stroke="#ffffff" strokeWidth="3" />
        </svg>
      );
    }

    case 'march': {
      const leftUp = snapshot.value > 20;
      const rightUp = snapshot.value_secondary > 20;
      return (
        <div className="w-full max-w-xl flex flex-col items-center gap-6">
          <div className="w-full h-5 rounded-full bg-black/40 border border-white/20 overflow-hidden">
            <div
              className="h-full bg-amber-300 transition-all duration-75"
              style={{ width: `${Math.round(snapshot.beat_progress * 100)}%` }}
            />
          </div>
          <div className="grid grid-cols-2 gap-12 w-full">
            {[
              { side: 'L', label: t(lang, 'กลองซ้าย', 'LEFT DRUM'), up: leftUp },
              { side: 'R', label: t(lang, 'กลองขวา', 'RIGHT DRUM'), up: rightUp },
            ].map((drum) => {
              const target = snapshot.active_side === drum.side;
              return (
                <div
                  key={drum.side}
                  className={`rounded-full aspect-square max-h-52 mx-auto w-52 flex flex-col items-center justify-center border-8 transition-transform duration-100 ${
                    target
                      ? 'bg-amber-400/30 border-amber-300 scale-105'
                      : 'bg-black/30 border-white/20'
                  } ${drum.up ? 'ring-8 ring-emerald-400' : ''}`}
                >
                  <span className="text-5xl">🥁</span>
                  <span className="text-2xl font-black text-white mt-2">{drum.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    case 'scale': {
      const tiltDeg = (snapshot.value - 0.5) * 40;
      return (
        <svg viewBox="0 0 420 280" className="w-full max-w-lg h-full">
          <rect x="195" y="130" width="30" height="120" rx="8" fill="#fbbf24" />
          <rect x="135" y="242" width="150" height="22" rx="10" fill="#d97706" />
          <g transform={`rotate(${tiltDeg}, 210, 130)`}>
            <rect x="60" y="122" width="300" height="16" rx="8" fill="#fde68a" />
            <circle cx="95" cy="175" r="34" fill={snapshot.active_side === 'L' ? '#34d399' : '#a78bfa'} />
            <circle cx="325" cy="175" r="34" fill={snapshot.active_side === 'R' ? '#34d399' : '#a78bfa'} />
            <text x="95" y="183" textAnchor="middle" fill="#0f172a" fontSize="22" fontWeight="900">
              L
            </text>
            <text x="325" y="183" textAnchor="middle" fill="#0f172a" fontSize="22" fontWeight="900">
              R
            </text>
          </g>
        </svg>
      );
    }

    default: {
      // Unified rich illustrated vertical stage + target zone indicator for the 6 1D games
      // (watering, sunrise, lantern, bell, mango, bridge)
      const yPos = 250 - norm1d * 200;
      const bandTop = 250 - bandHiNorm * 200;
      const bandHeight = Math.max(16, (bandHiNorm - bandLoNorm) * 200);
      const icons: Record<string, string> = {
        watering: '🌻',
        sunrise: '☀️',
        lantern: '🏮',
        bell: '🔔',
        mango: '🥭',
        bridge: '🌉',
      };
      return (
        <div className="w-full h-full flex items-center justify-center gap-10">
          <svg viewBox="0 0 360 280" className="w-96 h-full">
            {/* Background track */}
            <rect x="40" y="25" width="280" height="235" rx="28" fill="rgba(15,23,42,0.55)" stroke="rgba(255,255,255,0.2)" strokeWidth="3" />
            {/* Target green zone */}
            <rect
              x="52"
              y={bandTop}
              width="256"
              height={bandHeight}
              rx="14"
              fill={inHold ? 'rgba(52,211,153,0.45)' : 'rgba(52,211,153,0.22)'}
              stroke="#34d399"
              strokeWidth="3"
              strokeDasharray={inHold ? undefined : '8 6'}
            />
            {/* Rising Fill Column */}
            <rect
              x="145"
              y={yPos}
              width="70"
              height={Math.max(8, 252 - yPos)}
              rx="18"
              fill={inHold ? '#34d399' : '#fbbf24'}
              opacity="0.85"
            />
            {/* Illustrated Hero Token */}
            <g transform={`translate(180, ${yPos})`}>
              <circle r="30" fill="#0f172a" stroke={inHold ? '#34d399' : '#fde047'} strokeWidth="4" />
              <text x="0" y="12" textAnchor="middle" fontSize="32">
                {icons[snapshot.game_id] ?? '✨'}
              </text>
            </g>
          </svg>
        </div>
      );
    }
  }
};
