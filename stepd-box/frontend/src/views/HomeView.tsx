import React, { useMemo, useState } from 'react';
import {
  Bluetooth,
  CheckCircle2,
  Flame,
  Footprints,
  History,
  Play,
  Settings,
  Sparkles,
  Star,
  Trophy,
} from 'lucide-react';
import { GAME_ACCENTS, POSITION_LABELS, t } from '../i18n';
import {
  BodyPosition,
  DailyScoreboard,
  Language,
  MuscleGameId,
  MuscleGameMeta,
  PatientProfile,
  SensorStatus,
} from '../types';

interface HomeViewProps {
  lang: Language;
  profile: PatientProfile | null;
  sensors: SensorStatus[];
  gamesCatalog: MuscleGameMeta[];
  scoreboard: DailyScoreboard | null;
  onStartFreeWalk: () => void;
  onStartMuscleGame: (gameId: MuscleGameId, level: number, manualMode: boolean) => void;
  onOpenSensors: () => void;
  onOpenHistory: () => void;
  onOpenSettings: () => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  lang,
  profile,
  sensors,
  gamesCatalog,
  scoreboard,
  onStartFreeWalk,
  onStartMuscleGame,
  onOpenSensors,
  onOpenHistory,
  onOpenSettings,
}) => {
  const [selectedLevels, setSelectedLevels] = useState<Record<string, number>>({});

  const streamingPositions = useMemo(() => {
    const set = new Set<BodyPosition>();
    for (const s of sensors) {
      if (s.state === 'streaming') {
        set.add(s.position);
      }
    }
    return set;
  }, [sensors]);

  const progressMap = useMemo(() => {
    const map = new Map<string, DailyScoreboard['games'][number]>();
    for (const g of scoreboard?.games ?? []) {
      map.set(g.game_id, g);
    }
    return map;
  }, [scoreboard]);

  const todaySteps = scoreboard?.today_steps ?? 0;
  const stepGoal = scoreboard?.daily_step_goal ?? profile?.daily_step_goal ?? 1000;
  const stepPct = Math.min(100, Math.round((todaySteps / Math.max(1, stepGoal)) * 100));

  const gamesDone = scoreboard?.today_games_done ?? 0;
  const gamesGoal = scoreboard?.daily_games_goal ?? 3;
  const gamesPct = Math.min(100, Math.round((gamesDone / Math.max(1, gamesGoal)) * 100));

  const hasFreeWalkSensors =
    streamingPositions.has('left_shank') ||
    streamingPositions.has('right_shank') ||
    streamingPositions.has('left_foot') ||
    streamingPositions.has('right_foot');

  const getLevelForGame = (gameId: MuscleGameId): number => {
    if (selectedLevels[gameId] !== undefined) {
      return selectedLevels[gameId];
    }
    return progressMap.get(gameId)?.suggested_level ?? 0;
  };

  const isGameSensorReady = (game: MuscleGameMeta): boolean => {
    if (game.id === 'mango') {
      return streamingPositions.has('left_foot') || streamingPositions.has('right_foot');
    }
    return game.required_roles.every((role) => streamingPositions.has(role));
  };

  return (
    <div className="h-full overflow-y-auto px-8 py-6 flex flex-col gap-6">
      {/* Top Daily Goals & Navigation Strip */}
      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-5 rounded-3xl bg-gradient-to-br from-slate-900 to-slate-800/90 border border-slate-700 p-5 flex items-center justify-between gap-5">
          <div className="flex-1">
            <div className="text-lg font-semibold text-slate-300">
              {t(lang, 'เป้าหมายการเดินวันนี้', "Today's Walking Goal")}
            </div>
            <div className="text-4xl font-black text-emerald-300 mt-1">
              {todaySteps.toLocaleString()}{' '}
              <span className="text-xl font-bold text-slate-400">
                / {stepGoal.toLocaleString()} {t(lang, 'ก้าว', 'steps')}
              </span>
            </div>
            <div className="h-3.5 rounded-full bg-slate-950 overflow-hidden mt-3 border border-slate-700">
              <div
                className="h-full bg-gradient-to-r from-emerald-500 to-teal-300 transition-all duration-500"
                style={{ width: `${stepPct}%` }}
              />
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-3xl font-black text-white">{stepPct}%</div>
            <div className="text-sm text-slate-400">{profile?.full_name ?? 'StepD'}</div>
          </div>
        </div>

        <div className="col-span-4 rounded-3xl bg-gradient-to-br from-slate-900 to-slate-800/90 border border-slate-700 p-5 flex items-center justify-between gap-4">
          <div className="flex-1">
            <div className="text-lg font-semibold text-slate-300">
              {t(lang, 'ภารกิจเกมกล้ามเนื้อวันนี้', 'Daily Muscle Mission')}
            </div>
            <div className="flex items-center gap-4 mt-1">
              <span className="text-4xl font-black text-amber-300">
                {gamesDone}/{gamesGoal}
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/20 text-amber-200 text-base font-bold">
                <Trophy className="w-4 h-4" />
                {scoreboard?.today_points ?? 0} {t(lang, 'แต้ม', 'pts')}
              </span>
              <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-orange-500/20 text-orange-200 text-base font-bold">
                <Flame className="w-4 h-4" />
                {scoreboard?.streak_days ?? 0}d
              </span>
            </div>
            <div className="h-3 rounded-full bg-slate-950 overflow-hidden mt-3 border border-slate-700">
              <div
                className="h-full bg-gradient-to-r from-amber-500 to-yellow-300 transition-all duration-500"
                style={{ width: `${gamesPct}%` }}
              />
            </div>
          </div>
          <div className="flex flex-col items-center px-3 py-2 rounded-2xl bg-slate-950/70 border border-slate-700">
            <Star className="w-6 h-6 text-yellow-400 fill-yellow-400" />
            <span className="text-xl font-black text-white mt-0.5">
              {scoreboard?.total_stars ?? 0}
            </span>
          </div>
        </div>

        <div className="col-span-3 grid grid-cols-3 gap-3">
          <button
            onClick={onOpenSensors}
            className="rounded-3xl bg-slate-900 border-2 border-slate-700 hover:border-sky-400 p-3 flex flex-col items-center justify-center gap-2 transition"
          >
            <Bluetooth className="w-8 h-8 text-sky-400" />
            <span className="text-base font-extrabold text-white">
              {t(lang, 'เซ็นเซอร์', 'Sensors')}
            </span>
            <span className="text-xs font-bold text-slate-400">
              {streamingPositions.size}/8 {t(lang, 'พร้อม', 'live')}
            </span>
          </button>

          <button
            onClick={onOpenHistory}
            className="rounded-3xl bg-slate-900 border-2 border-slate-700 hover:border-amber-400 p-3 flex flex-col items-center justify-center gap-2 transition"
          >
            <History className="w-8 h-8 text-amber-400" />
            <span className="text-base font-extrabold text-white">
              {t(lang, 'ประวัติ', 'History')}
            </span>
            <span className="text-xs font-bold text-slate-400">
              {t(lang, '7 วัน', '7 days')}
            </span>
          </button>

          <button
            onClick={onOpenSettings}
            className="rounded-3xl bg-slate-900 border-2 border-slate-700 hover:border-emerald-400 p-3 flex flex-col items-center justify-center gap-2 transition"
          >
            <Settings className="w-8 h-8 text-emerald-400" />
            <span className="text-base font-extrabold text-white">
              {t(lang, 'ตั้งค่า', 'Settings')}
            </span>
            <span className="text-xs font-bold text-slate-400">
              {lang.toUpperCase()}
            </span>
          </button>
        </div>
      </div>

      {/* Free Walk Hero Card */}
      <div className="rounded-3xl bg-gradient-to-r from-emerald-900/95 via-teal-900/90 to-sky-900/90 border-2 border-emerald-400/50 p-6 flex items-center justify-between gap-6 shadow-xl">
        <div className="flex items-center gap-6">
          <div className="w-20 h-20 rounded-3xl bg-emerald-500/25 border border-emerald-300/40 flex items-center justify-center shrink-0">
            <Footprints className="w-11 h-11 text-emerald-200" />
          </div>
          <div>
            <div className="flex items-center gap-3">
              <h2 className="text-3xl font-black text-white">
                {t(lang, 'เดินอิสระ (Free Walk 5 เมตร)', 'Free Walk (5m Clinical Gait)')}
              </h2>
              <span
                className={`px-3 py-1 rounded-full text-sm font-bold ${
                  hasFreeWalkSensors
                    ? 'bg-emerald-400/25 text-emerald-100 border border-emerald-300/40'
                    : 'bg-amber-400/20 text-amber-100 border border-amber-300/40'
                }`}
              >
                {hasFreeWalkSensors
                  ? t(lang, 'MG24 หน้าแข้ง/เท้า พร้อมแล้ว', 'MG24 Shank/Foot Ready')
                  : t(lang, 'ต่อ MG24 หน้าแข้ง หรือเปิดจำลอง', 'Connect Shank IMU or Simulator')}
              </span>
            </div>
            <p className="text-xl text-emerald-100/90 mt-1">
              {t(
                lang,
                'วัดจังหวะก้าว ความเร็ว ความยาวก้าว ความสมมาตร พร้อมโค้ชอวาตาร์และประเมินความเสี่ยงออฟไลน์ 100%',
                'Real-time cadence, speed, stride length, symmetry, offline avatar coaching, and fall-risk assessment.'
              )}
            </p>
          </div>
        </div>

        <button
          onClick={onStartFreeWalk}
          className="px-8 py-5 rounded-2xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-2xl font-black flex items-center gap-3 shrink-0 shadow-lg"
        >
          <Play className="w-8 h-8 fill-slate-950" />
          <span>{t(lang, 'เริ่มเดิน', 'Start Walk')}</span>
        </button>
      </div>

      {/* 9 StepD Muscle Games Catalog */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <Sparkles className="w-7 h-7 text-amber-300" />
            <h2 className="text-2xl font-black text-white">
              {t(lang, '9 เกมฝึกกล้ามเนื้อ StepD (กายภาพบำบัด)', '9 StepD Muscle Rehabilitation Games')}
            </h2>
          </div>
          <div className="text-base text-slate-400 font-semibold">
            {t(
              lang,
              'ใช้ปุ่มลูกศรบนรีโมตเพื่อเลือกเกมและระดับ 1–3',
              'Use TV remote D-Pad to choose a game and level 1–3'
            )}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-5 pb-4">
          {gamesCatalog.map((game) => {
            const accent = GAME_ACCENTS[game.id];
            const prog = progressMap.get(game.id);
            const level = getLevelForGame(game.id);
            const sensorReady = isGameSensorReady(game);
            const bestStars = prog?.best_stars ?? 0;
            const levelSpec = game.levels[level] ?? game.levels[0];

            return (
              <div
                key={game.id}
                className={`rounded-3xl bg-gradient-to-br ${accent.gradient} border-2 ${accent.border} p-5 flex flex-col justify-between gap-4 shadow-lg`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <span className="text-4xl leading-none">{accent.emoji}</span>
                      <div>
                        <h3 className="text-2xl font-black text-white leading-tight">
                          {lang === 'th' ? game.name_th : game.name_en}
                        </h3>
                        <div className="text-base font-semibold text-white/80">
                          {lang === 'th' ? game.action_th : game.action_en}
                        </div>
                      </div>
                    </div>

                    {prog?.done_today && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-400/25 text-emerald-100 text-xs font-extrabold border border-emerald-300/40 shrink-0">
                        <CheckCircle2 className="w-4 h-4" />
                        {t(lang, 'วันนี้', 'Today')}
                      </span>
                    )}
                  </div>

                  {/* Muscle, Posture, and Sensor Chips */}
                  <div className="flex flex-wrap items-center gap-2 mt-3">
                    <span className="px-2.5 py-1 rounded-xl bg-black/30 text-white/90 text-sm font-bold">
                      {lang === 'th' ? game.posture_th : game.posture_en}
                    </span>
                    <span className="px-2.5 py-1 rounded-xl bg-black/30 text-white/90 text-sm font-bold">
                      {lang === 'th' ? game.muscle_th : game.muscle_en}
                    </span>
                    <span
                      className={`px-2.5 py-1 rounded-xl text-sm font-extrabold border ${
                        sensorReady
                          ? 'bg-emerald-400/25 border-emerald-300/50 text-emerald-100'
                          : 'bg-slate-950/50 border-white/20 text-white/75'
                      }`}
                    >
                      {game.required_roles.map((r) => POSITION_LABELS[r].short).join(' + ')}
                      {sensorReady ? ' ✓' : ''}
                    </span>
                  </div>
                </div>

                {/* Level 1-3 Selector + Best Stars */}
                <div className="flex items-center justify-between gap-2 bg-black/25 rounded-2xl p-2">
                  <div className="flex items-center gap-1.5">
                    {[0, 1, 2].map((lvl) => {
                      const active = level === lvl;
                      const lvlStars = prog?.level_stars[lvl] ?? 0;
                      return (
                        <button
                          key={lvl}
                          onClick={() =>
                            setSelectedLevels((prev) => ({ ...prev, [game.id]: lvl }))
                          }
                          className={`px-3 py-1.5 rounded-xl text-sm font-extrabold transition ${
                            active
                              ? 'bg-white text-slate-950 shadow'
                              : 'bg-white/10 text-white/85 hover:bg-white/20'
                          }`}
                        >
                          L{lvl + 1}
                          {lvlStars > 0 ? ` ★${lvlStars}` : ''}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-1 pr-2 text-sm font-bold text-amber-200">
                    <Star className="w-4 h-4 fill-amber-300 text-amber-300" />
                    <span>{bestStars}/3</span>
                  </div>
                </div>

                {/* Target Band + Launch Buttons */}
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-bold text-white/85">
                    {game.reps} {t(lang, 'ครั้ง', 'reps')} · {levelSpec.label}
                  </div>
                  <div className="flex items-center gap-2">
                    {!sensorReady && (
                      <button
                        onClick={() => onStartMuscleGame(game.id, level, true)}
                        className="px-3.5 py-2.5 rounded-xl bg-black/35 hover:bg-black/50 border border-white/25 text-white text-sm font-bold"
                        title={t(lang, 'ทดลองด้วยรีโมต/คีย์บอร์ด', 'Try with keyboard/remote')}
                      >
                        {t(lang, 'ทดลอง', 'Demo')}
                      </button>
                    )}
                    <button
                      onClick={() => onStartMuscleGame(game.id, level, false)}
                      className="px-5 py-2.5 rounded-xl bg-white hover:bg-emerald-100 text-slate-950 text-base font-black flex items-center gap-2 shadow"
                    >
                      <Play className="w-5 h-5 fill-slate-950" />
                      <span>{t(lang, 'เริ่มฝึก', 'Start')}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
