import React from 'react';
import { BarChart3, Calendar, Footprints, Star } from 'lucide-react';
import { GAME_ACCENTS, t } from '../i18n';
import {
  DailyScoreboard,
  Language,
  MuscleGameMeta,
  SessionRecord,
} from '../types';

interface HistoryViewProps {
  lang: Language;
  scoreboard: DailyScoreboard | null;
  sessions: SessionRecord[];
  gamesCatalog: MuscleGameMeta[];
  onSelectSession: (session: SessionRecord) => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  lang,
  scoreboard,
  sessions,
  gamesCatalog,
  onSelectSession,
}) => {
  const week = scoreboard?.week ?? [];
  const maxPts = Math.max(100, ...week.map((d) => d.points));

  return (
    <div className="h-full overflow-y-auto px-8 py-6 flex flex-col gap-6">
      {/* 7-Day Activity Bar Chart */}
      <div className="rounded-3xl bg-slate-900 border border-slate-700 p-6">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-3">
            <BarChart3 className="w-7 h-7 text-amber-400" />
            <h2 className="text-2xl font-black text-white">
              {t(lang, 'ความก้าวหน้า 7 วันล่าสุด', 'Last 7 Days Progress')}
            </h2>
          </div>
          <div className="text-lg font-bold text-slate-300">
            {t(lang, 'แต้มสะสมทั้งหมด', 'Total Points')}:{' '}
            <span className="text-amber-300 font-black">
              {scoreboard?.total_points.toLocaleString() ?? 0}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-4 items-end h-44">
          {week.map((day) => {
            const pct = Math.max(8, Math.round((day.points / maxPts) * 100));
            return (
              <div key={day.date} className="flex flex-col items-center h-full justify-end gap-2">
                <div className="text-sm font-black text-amber-200">{day.points}</div>
                <div className="w-full max-w-16 flex-1 bg-slate-950 rounded-2xl border border-slate-800 flex items-end overflow-hidden">
                  <div
                    className="w-full bg-gradient-to-t from-emerald-500 to-amber-400 rounded-t-xl transition-all"
                    style={{ height: `${pct}%` }}
                  />
                </div>
                <div className="text-xs font-bold text-slate-400">
                  {day.date.slice(5)} ({day.games_completed}g)
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Session List */}
      <div className="rounded-3xl bg-slate-900 border border-slate-700 p-6 flex-1">
        <div className="flex items-center gap-3 mb-4">
          <Calendar className="w-7 h-7 text-sky-400" />
          <h3 className="text-2xl font-black text-white">
            {t(lang, 'บันทึกการฝึกในเครื่อง (SQLite ออฟไลน์)', 'Local Session History (Offline SQLite)')}
          </h3>
        </div>

        {sessions.length === 0 ? (
          <div className="text-xl text-slate-400 py-8 text-center">
            {t(lang, 'ยังไม่มีบันทึกการฝึก เริ่มฝึกจากหน้าหลักได้เลย', 'No sessions recorded yet.')}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {sessions.map((s) => {
              const gameMeta = s.summary.game_id
                ? gamesCatalog.find((g) => g.id === s.summary.game_id)
                : null;
              const accent = s.summary.game_id ? GAME_ACCENTS[s.summary.game_id] : null;
              return (
                <button
                  key={s.id}
                  onClick={() => onSelectSession(s)}
                  className="w-full text-left rounded-2xl bg-slate-950/80 hover:bg-slate-800 border border-slate-800 hover:border-sky-400 p-4 flex items-center justify-between gap-4 transition"
                >
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-2xl bg-slate-900 border border-slate-700 flex items-center justify-center text-2xl">
                      {accent ? accent.emoji : <Footprints className="w-6 h-6 text-emerald-400" />}
                    </div>
                    <div>
                      <div className="text-xl font-black text-white flex items-center gap-2">
                        <span>
                          {gameMeta
                            ? lang === 'th'
                              ? gameMeta.name_th
                              : gameMeta.name_en
                            : t(lang, 'เดินอิสระ (Free Walk)', 'Free Walk')}
                        </span>
                        {!s.summary.is_clinical && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 text-xs font-bold">
                            {s.summary.input_source}
                          </span>
                        )}
                      </div>
                      <div className="text-sm text-slate-400">
                        {new Date(s.ended_at).toLocaleString()} · {Math.round(s.summary.duration_seconds)}s
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-5">
                    {s.session_type === 'muscle_game' ? (
                      <>
                        <div className="flex items-center gap-1 text-amber-300 font-black text-xl">
                          <Star className="w-5 h-5 fill-amber-300" />
                          <span>{s.summary.stars ?? 0}/3</span>
                        </div>
                        <div className="text-xl font-black text-emerald-300">
                          {s.summary.score ?? 0} {t(lang, 'แต้ม', 'pts')}
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="text-xl font-black text-emerald-300">
                          {s.summary.total_steps} {t(lang, 'ก้าว', 'steps')}
                        </div>
                        <div className="text-lg font-bold text-sky-300">
                          {s.summary.avg_speed_mps
                            ? `${s.summary.avg_speed_mps.toFixed(2)} m/s`
                            : '—'}
                        </div>
                      </>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
