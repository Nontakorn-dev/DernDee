import React from 'react';
import { Award, CheckCircle2, Download, Home, ShieldCheck, Star } from 'lucide-react';
import { GAME_ACCENTS, t } from '../i18n';
import { Language, MuscleGameMeta, SessionRecord } from '../types';

interface SummaryViewProps {
  lang: Language;
  session: SessionRecord | null;
  gamesCatalog: MuscleGameMeta[];
  onDone: () => void;
}

export const SummaryView: React.FC<SummaryViewProps> = ({
  lang,
  session,
  gamesCatalog,
  onDone,
}) => {
  if (!session) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-5">
        <div className="text-2xl font-bold text-slate-300">
          {t(lang, 'ไม่พบข้อมูลสรุปรอบฝึก', 'No session summary available.')}
        </div>
        <button
          onClick={onDone}
          className="px-8 py-4 rounded-2xl bg-emerald-500 text-slate-950 font-black text-xl"
        >
          {t(lang, 'กลับหน้าหลัก', 'Back to Home')}
        </button>
      </div>
    );
  }

  const { summary } = session;
  const isMuscleGame = session.session_type === 'muscle_game';
  const gameMeta = summary.game_id
    ? gamesCatalog.find((g) => g.id === summary.game_id) ?? null
    : null;
  const accent = summary.game_id ? GAME_ACCENTS[summary.game_id] : null;
  const stars = summary.stars ?? 0;
  const perRep = Array.isArray(summary.details?.per_rep) ? summary.details.per_rep : [];

  return (
    <div className="h-full overflow-y-auto px-8 py-6 flex flex-col gap-6">
      {/* Header Banner */}
      <div className="rounded-3xl bg-gradient-to-r from-emerald-900/90 to-slate-900 border-2 border-emerald-400/50 p-6 flex items-center justify-between gap-6">
        <div className="flex items-center gap-5">
          <div className="w-20 h-20 rounded-3xl bg-emerald-400/20 border border-emerald-300/40 flex items-center justify-center text-5xl">
            {accent ? accent.emoji : '🏆'}
          </div>
          <div>
            <div className="flex items-center gap-3">
              <h2 className="text-3xl font-black text-white">
                {isMuscleGame && gameMeta
                  ? lang === 'th'
                    ? gameMeta.name_th
                    : gameMeta.name_en
                  : t(lang, 'สรุปผลการเดินอิสระ (Free Walk)', 'Free Walk Session Summary')}
              </h2>
              <span
                className={`px-3 py-1 rounded-full text-sm font-extrabold ${
                  summary.is_clinical
                    ? 'bg-emerald-400/25 text-emerald-100 border border-emerald-300/50'
                    : 'bg-amber-400/25 text-amber-100 border border-amber-300/50'
                }`}
              >
                {summary.is_clinical
                  ? t(lang, 'ข้อมูลคลินิก (MG24 จริง)', 'Clinical (MG24 Device)')
                  : `${t(lang, 'โหมดทดสอบ', 'Test Mode')}: ${summary.input_source}`}
              </span>
            </div>
            <div className="text-lg text-slate-300 mt-1">
              {t(lang, 'ระยะเวลา', 'Duration')}: {Math.round(summary.duration_seconds)}s ·{' '}
              {new Date(session.ended_at).toLocaleString()}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <a
            href={`/api/sessions/${session.id}/export.csv`}
            className="px-5 py-4 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white font-bold text-lg flex items-center gap-2"
          >
            <Download className="w-5 h-5" />
            <span>CSV</span>
          </a>
          <button
            onClick={onDone}
            className="px-7 py-4 rounded-2xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-black text-xl flex items-center gap-2"
          >
            <Home className="w-6 h-6" />
            <span>{t(lang, 'กลับหน้าหลัก', 'Done')}</span>
          </button>
        </div>
      </div>

      {/* Offline Coach Recap */}
      {(summary.coach_recap_th || summary.coach_recap_en) && (
        <div className="rounded-3xl bg-slate-900 border border-slate-700 p-5 flex items-start gap-4">
          <Award className="w-9 h-9 text-amber-300 shrink-0 mt-0.5" />
          <div>
            <div className="text-sm font-bold text-amber-300 uppercase">
              {t(lang, 'คำแนะนำสรุปผล (ออฟไลน์)', 'Offline Clinical Recap')}
            </div>
            <p className="text-2xl font-bold text-white mt-1 leading-relaxed">
              {lang === 'th' ? summary.coach_recap_th : summary.coach_recap_en}
            </p>
          </div>
        </div>
      )}

      {/* Muscle Game Details (stepd.exercise.v1) */}
      {isMuscleGame ? (
        <div className="grid grid-cols-12 gap-5">
          <div className="col-span-4 rounded-3xl bg-slate-900 border border-slate-700 p-6 flex flex-col items-center justify-center gap-4">
            <div className="flex items-center gap-2">
              {[1, 2, 3].map((idx) => (
                <Star
                  key={idx}
                  className={`w-14 h-14 ${
                    idx <= stars
                      ? 'text-yellow-400 fill-yellow-400'
                      : 'text-slate-700'
                  }`}
                />
              ))}
            </div>
            <div className="text-5xl font-black text-amber-300">
              {summary.score ?? 0} {t(lang, 'แต้ม', 'pts')}
            </div>
            <div className="text-xl font-bold text-slate-300">
              {summary.details?.reps?.done ?? perRep.length} /{' '}
              {summary.details?.reps?.target ?? gameMeta?.reps ?? 8}{' '}
              {t(lang, 'ครั้งสำเร็จ', 'reps completed')}
            </div>
          </div>

          <div className="col-span-8 rounded-3xl bg-slate-900 border border-slate-700 p-5">
            <h3 className="text-xl font-black text-white mb-3">
              {t(lang, 'บันทึกแต่ละครั้ง (stepd.exercise.v1)', 'Per-Rep Clinical Log (stepd.exercise.v1)')}
            </h3>
            {perRep.length === 0 ? (
              <div className="text-slate-400 text-lg">
                {t(lang, 'ยังไม่มีรอบที่ทำสำเร็จ', 'No completed reps recorded.')}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-base">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="py-2 pr-3">#</th>
                      <th className="py-2 pr-3">{t(lang, 'ผล', 'Status')}</th>
                      <th className="py-2 pr-3">{t(lang, 'ค่าสูงสุด', 'Peak')}</th>
                      <th className="py-2 pr-3">{t(lang, 'ค้างไว้', 'Hold')}</th>
                      <th className="py-2 pr-3">{t(lang, 'ผ่อนเป้า', 'Eased')}</th>
                      <th className="py-2">{t(lang, 'ข้าง/จังหวะ', 'Side / Timing')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {perRep.map((r) => (
                      <tr key={r.rep} className="border-b border-slate-800/60 text-slate-200">
                        <td className="py-2 pr-3 font-black">{r.rep}</td>
                        <td className="py-2 pr-3">
                          <span
                            className={`inline-flex items-center gap-1 font-bold ${
                              r.success ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            {r.success ? 'OK' : 'Miss'}
                          </span>
                        </td>
                        <td className="py-2 pr-3 font-bold tabular-nums">{r.peak.toFixed(1)}</td>
                        <td className="py-2 pr-3 tabular-nums">{r.hold.toFixed(2)}s</td>
                        <td className="py-2 pr-3">{r.eased ? t(lang, 'ใช่', 'Yes') : '—'}</td>
                        <td className="py-2">
                          {r.side ?? '—'}
                          {r.timing_ms !== undefined ? ` (${r.timing_ms}ms)` : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Free Walk Clinical Metrics + Local AI Risk */
        <div className="grid grid-cols-12 gap-5">
          <div className="col-span-8 grid grid-cols-3 gap-4">
            <StatTile label={t(lang, 'ก้าวทั้งหมด', 'Total Steps')} value={String(summary.total_steps)} />
            <StatTile
              label={t(lang, 'ความเร็วเฉลี่ย', 'Avg Speed')}
              value={summary.avg_speed_mps ? `${summary.avg_speed_mps.toFixed(2)} m/s` : '—'}
            />
            <StatTile
              label={t(lang, 'จังหวะก้าว', 'Cadence')}
              value={summary.cadence_spm ? `${summary.cadence_spm.toFixed(0)} spm` : '—'}
            />
            <StatTile
              label={t(lang, 'ความยาวก้าว', 'Step Length')}
              value={summary.avg_step_length_m ? `${(summary.avg_step_length_m * 100).toFixed(0)} cm` : '—'}
            />
            <StatTile
              label={t(lang, 'ความสมมาตร', 'Symmetry')}
              value={summary.symmetry_percent ? `${summary.symmetry_percent.toFixed(0)}%` : '—'}
            />
            <StatTile
              label={t(lang, 'ความแปรปรวนจังหวะ', 'Stride CV%')}
              value={summary.stride_time_cv_pct ? `${summary.stride_time_cv_pct.toFixed(1)}%` : '—'}
            />
          </div>

          <div className="col-span-4 rounded-3xl bg-slate-900 border border-slate-700 p-5 flex flex-col justify-between">
            <div className="flex items-center gap-3">
              <ShieldCheck className="w-8 h-8 text-emerald-400" />
              <div className="text-xl font-black text-white">
                {t(lang, 'การประเมินความเสี่ยง AI', 'Local AI Risk Score')}
              </div>
            </div>
            {summary.ai_risk ? (
              <div className="mt-3 space-y-2">
                <div className="text-4xl font-black uppercase text-amber-300">
                  {summary.ai_risk.risk_level} ({Math.round(summary.ai_risk.risk_score * 100)}%)
                </div>
                <p className="text-base text-slate-300">
                  {lang === 'th'
                    ? summary.ai_risk.recommendation_th
                    : summary.ai_risk.recommendation_en}
                </p>
              </div>
            ) : (
              <div className="text-slate-400">
                {t(lang, 'จำนวนก้าวยังน้อยเกินไปสำหรับประเมิน', 'Not enough strides for risk model.')}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const StatTile: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="rounded-3xl bg-slate-900 border border-slate-700 p-5">
    <div className="text-base font-bold text-slate-400">{label}</div>
    <div className="text-4xl font-black text-white mt-2 tabular-nums">{value}</div>
  </div>
);
