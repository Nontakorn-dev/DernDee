import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, StepdSocket } from './api/client';
import {
  playAudioCue,
  playVoiceCue,
  preloadVoiceManifest,
  stopVoicePlayback,
} from './audio/cuePlayer';
import { TopBar } from './components/TopBar';
import { useRemoteNav } from './hooks/useRemoteNav';
import { t } from './i18n';
import {
  AppSettings,
  BodyPosition,
  CalibrationProgress,
  CoachEvent,
  DailyScoreboard,
  FreeWalkSnapshot,
  Language,
  LiveTelemetrySnapshot,
  MuscleGameId,
  MuscleGameMeta,
  MuscleGameSnapshot,
  PatientProfile,
  SensorStatus,
  ServerEvent,
  SessionRecord,
  SimulatorScenario,
  SystemState,
} from './types';
import { FreeWalkView } from './views/FreeWalkView';
import { HistoryView } from './views/HistoryView';
import { HomeView } from './views/HomeView';
import { MuscleGameView } from './views/MuscleGameView';
import { SensorsView } from './views/SensorsView';
import { SettingsView } from './views/SettingsView';
import { SummaryView } from './views/SummaryView';

type Route =
  | 'home'
  | 'sensors'
  | 'free_walk'
  | 'muscle_game'
  | 'summary'
  | 'history'
  | 'settings';

const DEFAULT_SETTINGS: AppSettings = {
  active_profile_id: 'default-senior',
  language: 'th',
  audio_enabled: true,
  voice_enabled: true,
  audio_volume: 0.9,
  high_contrast: false,
  simple_game_view: false,
  auto_reconnect_ble: true,
};

export const App: React.FC = () => {
  const [route, setRoute] = useState<Route>('home');
  const [wsConnected, setWsConnected] = useState(false);
  const [systemState, setSystemState] = useState<SystemState>('ready');
  const [simulatorScenario, setSimulatorScenario] = useState<SimulatorScenario>('off');
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [profile, setProfile] = useState<PatientProfile | null>(null);
  const [sensors, setSensors] = useState<SensorStatus[]>([]);
  const [gamesCatalog, setGamesCatalog] = useState<MuscleGameMeta[]>([]);
  const [scoreboard, setScoreboard] = useState<DailyScoreboard | null>(null);
  const [calibration, setCalibration] = useState<CalibrationProgress | null>(null);
  const [telemetry, setTelemetry] = useState<LiveTelemetrySnapshot | null>(null);
  const [freeWalkSnap, setFreeWalkSnap] = useState<FreeWalkSnapshot | null>(null);
  const [muscleSnap, setMuscleSnap] = useState<MuscleGameSnapshot | null>(null);
  const [coachEvent, setCoachEvent] = useState<CoachEvent | null>(null);
  const [recentSessions, setRecentSessions] = useState<SessionRecord[]>([]);
  const [summarySession, setSummarySession] = useState<SessionRecord | null>(null);
  const [errorToast, setErrorToast] = useState<string | null>(null);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const socketRef = useRef<StepdSocket | null>(null);

  const lang = settings.language;

  const showToast = useCallback((msg: string) => {
    setErrorToast(msg);
    window.setTimeout(() => setErrorToast((cur) => (cur === msg ? null : cur)), 4500);
  }, []);

  const loadBootstrap = useCallback(async () => {
    try {
      const data = await api.bootstrap();
      setSystemState(data.system_state);
      setSimulatorScenario(data.simulator_scenario);
      setSettings(data.settings);
      setProfile(data.active_profile);
      setSensors(data.sensors);
      setTelemetry(data.telemetry);
      setGamesCatalog(data.games_catalog);
      setScoreboard(data.scoreboard);
      setRecentSessions(data.recent_sessions);
      if (data.last_completed_session) {
        setSummarySession(data.last_completed_session);
      }
      if (
        (data.system_state === 'active_session' || data.system_state === 'session_paused') &&
        data.active_session_type
      ) {
        if (data.active_session_type === 'free_walk') {
          setFreeWalkSnap(data.game_snapshot as FreeWalkSnapshot | null);
          setRoute('free_walk');
        } else {
          setMuscleSnap(data.game_snapshot as MuscleGameSnapshot | null);
          setRoute('muscle_game');
        }
      }
    } catch (err) {
      showToast(String(err));
    }
  }, [showToast]);

  useEffect(() => {
    preloadVoiceManifest();
    loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    const socket = new StepdSocket(
      (ev: ServerEvent) => {
        switch (ev.type) {
          case 'system_state_changed':
            setSystemState(ev.state);
            setSimulatorScenario(ev.simulator_scenario);
            if (ev.state === 'active_session' && ev.active_session_type) {
              setRoute(ev.active_session_type === 'free_walk' ? 'free_walk' : 'muscle_game');
            }
            break;
          case 'sensors_updated':
            setSensors(ev.sensors);
            break;
          case 'calibration_updated':
            setCalibration(ev.calibration);
            break;
          case 'telemetry_tick':
            setTelemetry(ev.telemetry);
            break;
          case 'game_snapshot':
            if (ev.session_type === 'free_walk') {
              setFreeWalkSnap(ev.state as FreeWalkSnapshot);
            } else {
              setMuscleSnap(ev.state as MuscleGameSnapshot);
            }
            break;
          case 'coach_cue':
            setCoachEvent(ev.event);
            break;
          case 'voice_cue':
            playVoiceCue(
              ev.event,
              settingsRef.current.voice_enabled,
              settingsRef.current.audio_volume
            );
            break;
          case 'audio_cue':
            playAudioCue(
              ev.cue,
              settingsRef.current.audio_enabled,
              settingsRef.current.audio_volume
            );
            break;
          case 'session_completed':
            stopVoicePlayback();
            setSummarySession(ev.session);
            setRoute('summary');
            loadBootstrap();
            break;
          case 'error':
            showToast(ev.message);
            break;
        }
      },
      setWsConnected
    );
    socketRef.current = socket;
    socket.connect();
    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [loadBootstrap, showToast]);

  const isInActiveSession =
    (systemState === 'active_session' || systemState === 'session_paused') &&
    (route === 'free_walk' || route === 'muscle_game');

  const handlePauseToggle = useCallback(async () => {
    if (!isInActiveSession) return;
    try {
      if (systemState === 'session_paused') {
        await api.resumeSession();
      } else {
        await api.pauseSession();
      }
    } catch (err) {
      showToast(String(err));
    }
  }, [isInActiveSession, systemState, showToast]);

  const handleStopSession = useCallback(async () => {
    try {
      stopVoicePlayback();
      const res = await api.stopSession();
      if (res.session) {
        setSummarySession(res.session);
        setRoute('summary');
      } else {
        setRoute('home');
      }
      await loadBootstrap();
    } catch (err) {
      showToast(String(err));
    }
  }, [loadBootstrap, showToast]);

  const handleBack = useCallback(() => {
    if (isInActiveSession) {
      handleStopSession();
    } else if (route !== 'home') {
      setRoute('home');
    }
  }, [isInActiveSession, handleStopSession, route]);

  const handleHome = useCallback(() => {
    if (isInActiveSession) {
      handleStopSession();
    } else {
      setRoute('home');
    }
  }, [isInActiveSession, handleStopSession]);

  const disableNavArrows = route === 'muscle_game' && muscleSnap?.input_source === 'manual';

  useRemoteNav({
    onBack: handleBack,
    onHome: handleHome,
    onPauseToggle: handlePauseToggle,
    disableArrows: disableNavArrows,
  });

  const handleStartFreeWalk = async () => {
    try {
      setCoachEvent(null);
      setFreeWalkSnap(null);
      await api.startSession('free_walk', {});
      setRoute('free_walk');
    } catch (err) {
      showToast(String(err));
    }
  };

  const handleStartMuscleGame = async (
    gameId: MuscleGameId,
    level: number,
    manualMode: boolean
  ) => {
    try {
      setMuscleSnap(null);
      await api.startMuscleGame(gameId, level, manualMode);
      setRoute('muscle_game');
    } catch (err) {
      showToast(String(err));
    }
  };

  const handleManualInput = useCallback((valueX: number, valueY: number) => {
    socketRef.current?.send({
      type: 'set_manual_input',
      value_x: valueX,
      value_y: valueY,
    });
  }, []);

  const handleUpdateSettings = async (next: AppSettings) => {
    try {
      const saved = await api.updateSettings(next);
      setSettings(saved);
    } catch (err) {
      showToast(String(err));
    }
  };

  const handleUpdateProfile = async (payload: {
    id?: string;
    full_name: string;
    height_cm: number;
    shank_length_cm?: number | null;
    daily_step_goal: number;
    language: Language;
  }) => {
    try {
      const res = await api.upsertProfile(payload);
      setProfile(res.profile);
      await loadBootstrap();
    } catch (err) {
      showToast(String(err));
    }
  };

  const pageTitle = (() => {
    switch (route) {
      case 'sensors':
        return t(lang, 'เซ็นเซอร์ MG24 & คาลิเบรต', 'MG24 Sensors & Calibration');
      case 'free_walk':
        return t(lang, 'เดินอิสระ (Free Walk)', 'Free Walk');
      case 'muscle_game':
        return muscleSnap
          ? lang === 'th'
            ? muscleSnap.meta.name_th
            : muscleSnap.meta.name_en
          : t(lang, 'เกมฝึกกล้ามเนื้อ', 'Muscle Game');
      case 'summary':
        return t(lang, 'สรุปผลการฝึก', 'Session Summary');
      case 'history':
        return t(lang, 'ประวัติการฝึก 7 วัน', '7-Day History');
      case 'settings':
        return t(lang, 'ตั้งค่าระบบ', 'Settings');
      default:
        return 'StepD Box';
    }
  })();

  return (
    <div
      className={`h-screen w-screen flex flex-col overflow-hidden select-none ${
        settings.high_contrast ? 'bg-black text-white' : 'bg-slate-950 text-slate-100'
      }`}
    >
      <TopBar
        lang={lang}
        title={pageTitle}
        showBack={route !== 'home'}
        onBack={handleBack}
        onHome={handleHome}
        profile={profile}
        sensors={sensors}
        wsConnected={wsConnected}
        simulatorScenario={simulatorScenario}
      />

      {errorToast && (
        <div className="mx-8 mt-3 px-5 py-3 rounded-2xl bg-rose-600/90 text-white text-lg font-bold shadow-lg shrink-0">
          {errorToast}
        </div>
      )}

      <main className="flex-1 min-h-0 overflow-hidden">
        {route === 'home' && (
          <HomeView
            lang={lang}
            profile={profile}
            sensors={sensors}
            gamesCatalog={gamesCatalog}
            scoreboard={scoreboard}
            onStartFreeWalk={handleStartFreeWalk}
            onStartMuscleGame={handleStartMuscleGame}
            onOpenSensors={() => setRoute('sensors')}
            onOpenHistory={() => {
              loadBootstrap();
              setRoute('history');
            }}
            onOpenSettings={() => setRoute('settings')}
          />
        )}

        {route === 'sensors' && (
          <SensorsView
            lang={lang}
            sensors={sensors}
            calibration={calibration}
            simulatorScenario={simulatorScenario}
            onScan={() => api.scanSensors().catch((e) => showToast(String(e)))}
            onReconnect={() => api.reconnectSensors().catch((e) => showToast(String(e)))}
            onSetRole={(deviceId: string, pos: BodyPosition) =>
              api.setSensorRole(deviceId, pos).catch((e) => showToast(String(e)))
            }
            onIdentify={(deviceId: string) =>
              api.identifySensor(deviceId, 3).catch((e) => showToast(String(e)))
            }
            onStartCalibration={() =>
              api.startCalibration().catch((e) => showToast(String(e)))
            }
            onCancelCalibration={() =>
              api.cancelCalibration().catch((e) => showToast(String(e)))
            }
            onSelectSimulator={(scenario) =>
              api.setSimulator(scenario).catch((e) => showToast(String(e)))
            }
          />
        )}

        {route === 'free_walk' && (
          <FreeWalkView
            lang={lang}
            snapshot={freeWalkSnap}
            telemetry={telemetry}
            coachEvent={coachEvent}
            paused={systemState === 'session_paused'}
            onPauseToggle={handlePauseToggle}
            onStop={handleStopSession}
          />
        )}

        {route === 'muscle_game' && (
          <MuscleGameView
            lang={lang}
            snapshot={muscleSnap}
            paused={systemState === 'session_paused'}
            simpleView={settings.simple_game_view}
            onToggleSimpleView={() =>
              handleUpdateSettings({
                ...settings,
                simple_game_view: !settings.simple_game_view,
              })
            }
            onManualInput={handleManualInput}
            onPauseToggle={handlePauseToggle}
            onStop={handleStopSession}
          />
        )}

        {route === 'summary' && (
          <SummaryView
            lang={lang}
            session={summarySession}
            gamesCatalog={gamesCatalog}
            onDone={() => {
              setRoute('home');
              loadBootstrap();
            }}
          />
        )}

        {route === 'history' && (
          <HistoryView
            lang={lang}
            scoreboard={scoreboard}
            sessions={recentSessions}
            gamesCatalog={gamesCatalog}
            onSelectSession={(s) => {
              setSummarySession(s);
              setRoute('summary');
            }}
          />
        )}

        {route === 'settings' && (
          <SettingsView
            lang={lang}
            settings={settings}
            profile={profile}
            onUpdateSettings={handleUpdateSettings}
            onUpdateProfile={handleUpdateProfile}
          />
        )}
      </main>
    </div>
  );
};

export default App;
