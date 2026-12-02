import React from 'react';
import { Activity, ArrowLeft, Bluetooth, Cpu, Home, WifiOff } from 'lucide-react';
import { t } from '../i18n';
import { Language, PatientProfile, SensorStatus, SimulatorScenario } from '../types';

interface TopBarProps {
  lang: Language;
  title: string;
  showBack: boolean;
  onBack: () => void;
  onHome: () => void;
  profile: PatientProfile | null;
  sensors: SensorStatus[];
  wsConnected: boolean;
  simulatorScenario: SimulatorScenario;
}

export const TopBar: React.FC<TopBarProps> = ({
  lang,
  title,
  showBack,
  onBack,
  onHome,
  profile,
  sensors,
  wsConnected,
  simulatorScenario,
}) => {
  const streaming = sensors.filter((s) => s.state === 'streaming').length;
  const reconnecting = sensors.filter((s) => s.state === 'reconnecting').length;

  return (
    <header className="flex items-center justify-between px-8 py-4 bg-slate-900/95 border-b border-slate-800 shrink-0">
      <div className="flex items-center gap-4">
        {showBack ? (
          <button
            onClick={onBack}
            className="flex items-center gap-2 px-5 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 text-xl font-bold text-white"
          >
            <ArrowLeft className="w-7 h-7" />
            <span>{t(lang, 'กลับ', 'Back')}</span>
          </button>
        ) : (
          <div className="flex items-center gap-3">
            <img
              src="/assets/brand/StepDee_logo.png"
              alt="StepD Box"
              className="h-12 w-auto object-contain rounded-xl bg-white/95 px-2 py-1"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
            />
            <div>
              <div className="text-2xl font-extrabold tracking-tight text-emerald-400">
                StepD Box
              </div>
              <div className="text-sm text-slate-400">
                {t(lang, 'ระบบฟื้นฟูการเดินแบบออฟไลน์', 'Standalone Offline Gait Rehab')}
              </div>
            </div>
          </div>
        )}
        {showBack && <h1 className="text-3xl font-extrabold text-white ml-2">{title}</h1>}
      </div>

      <div className="flex items-center gap-4">
        {simulatorScenario !== 'off' && (
          <div className="flex items-center gap-2 px-4 py-2 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-200 text-lg font-bold">
            <Cpu className="w-5 h-5" />
            <span>SIM: {simulatorScenario}</span>
          </div>
        )}

        <div
          className={`flex items-center gap-2 px-4 py-2 rounded-full text-lg font-bold border ${
            streaming > 0
              ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
              : reconnecting > 0
              ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
              : 'bg-slate-800 border-slate-700 text-slate-300'
          }`}
        >
          <Bluetooth className="w-5 h-5" />
          <span>
            {streaming} {t(lang, 'เซ็นเซอร์', 'Sensors')}
          </span>
        </div>

        <div
          className={`flex items-center gap-2 px-4 py-2 rounded-full text-lg font-bold border ${
            wsConnected
              ? 'bg-sky-500/15 border-sky-400/40 text-sky-200'
              : 'bg-rose-500/20 border-rose-400/50 text-rose-200'
          }`}
        >
          {wsConnected ? <Activity className="w-5 h-5" /> : <WifiOff className="w-5 h-5" />}
          <span>{wsConnected ? t(lang, 'ออฟไลน์พร้อมใช้', 'Local Ready') : t(lang, 'กำลังเชื่อมต่อ...', 'Reconnecting...')}</span>
        </div>

        {profile && (
          <div className="px-4 py-2 rounded-2xl bg-slate-800 border border-slate-700 text-lg font-bold text-slate-100">
            {profile.full_name}
          </div>
        )}

        {showBack && (
          <button
            onClick={onHome}
            className="p-3 rounded-2xl bg-slate-800 hover:bg-slate-700 text-white"
            aria-label="Home"
          >
            <Home className="w-7 h-7" />
          </button>
        )}
      </div>
    </header>
  );
};
