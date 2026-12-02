import React, { useEffect, useState } from 'react';
import { Cpu, Save, Sliders, User, Volume2 } from 'lucide-react';
import { api } from '../api/client';
import { t } from '../i18n';
import { AppSettings, HealthPayload, Language, PatientProfile } from '../types';

interface SettingsViewProps {
  lang: Language;
  settings: AppSettings;
  profile: PatientProfile | null;
  onUpdateSettings: (next: AppSettings) => Promise<void>;
  onUpdateProfile: (payload: {
    id?: string;
    full_name: string;
    height_cm: number;
    shank_length_cm?: number | null;
    daily_step_goal: number;
    language: Language;
  }) => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  lang,
  settings,
  profile,
  onUpdateSettings,
  onUpdateProfile,
}) => {
  const [fullName, setFullName] = useState(profile?.full_name ?? 'คุณสมชาย');
  const [heightCm, setHeightCm] = useState(String(profile?.height_cm ?? 165));
  const [stepGoal, setStepGoal] = useState(String(profile?.daily_step_goal ?? 1000));
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthPayload | null>(null);

  useEffect(() => {
    api.health().then(setHealth).catch(() => undefined);
  }, []);

  const toggle = async (key: keyof AppSettings) => {
    const cur = settings[key];
    if (typeof cur !== 'boolean') return;
    await onUpdateSettings({ ...settings, [key]: !cur });
  };

  const handleSaveProfile = async () => {
    await onUpdateProfile({
      id: profile?.id,
      full_name: fullName.trim() || 'StepD User',
      height_cm: Number(heightCm) || 165,
      shank_length_cm: profile?.shank_length_cm ?? null,
      daily_step_goal: Number(stepGoal) || 1000,
      language: settings.language,
    });
    setSavedNotice(t(lang, 'บันทึกข้อมูลผู้ใช้แล้ว', 'Profile saved'));
    window.setTimeout(() => setSavedNotice(null), 2500);
  };

  return (
    <div className="h-full overflow-y-auto px-8 py-6 grid grid-cols-12 gap-6">
      {/* Left: Display, Audio, Voice & BLE Settings */}
      <div className="col-span-6 rounded-3xl bg-slate-900 border border-slate-700 p-6 flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <Sliders className="w-7 h-7 text-emerald-400" />
          <h2 className="text-2xl font-black text-white">
            {t(lang, 'การตั้งค่าระบบและเสียง', 'System, Voice & Display')}
          </h2>
        </div>

        {/* Language */}
        <div className="flex items-center justify-between p-4 rounded-2xl bg-slate-950 border border-slate-800">
          <span className="text-xl font-bold text-white">
            {t(lang, 'ภาษาแสดงผล', 'Display Language')}
          </span>
          <div className="flex gap-2">
            {(['th', 'en'] as Language[]).map((code) => (
              <button
                key={code}
                onClick={() => onUpdateSettings({ ...settings, language: code })}
                className={`px-5 py-2.5 rounded-xl font-black text-lg ${
                  settings.language === code
                    ? 'bg-emerald-400 text-slate-950'
                    : 'bg-slate-800 text-slate-300'
                }`}
              >
                {code === 'th' ? 'ไทย' : 'English'}
              </button>
            ))}
          </div>
        </div>

        <ToggleRow
          label={t(lang, 'เสียงพูดแนะนำภาษาไทย (MP3 ออฟไลน์)', 'Thai Voice Coaching (Local MP3)')}
          value={settings.voice_enabled}
          onToggle={() => toggle('voice_enabled')}
        />
        <ToggleRow
          label={t(lang, 'เสียงเอฟเฟกต์เกม (SFX)', 'Game Sound Effects (WebAudio)')}
          value={settings.audio_enabled}
          onToggle={() => toggle('audio_enabled')}
        />
        <ToggleRow
          label={t(lang, 'โหมดกราฟคลินิกอย่างง่าย (Simple Gauge)', 'Simple Clinical Gauge View')}
          value={settings.simple_game_view}
          onToggle={() => toggle('simple_game_view')}
        />
        <ToggleRow
          label={t(lang, 'โหมดคอนทราสต์สูง (High Contrast)', 'High Contrast Senior Mode')}
          value={settings.high_contrast}
          onToggle={() => toggle('high_contrast')}
        />
        <ToggleRow
          label={t(lang, 'เชื่อมต่อเซ็นเซอร์ BLE อัตโนมัติ', 'Auto-Reconnect MG24 BLE')}
          value={settings.auto_reconnect_ble}
          onToggle={() => toggle('auto_reconnect_ble')}
        />

        {/* Volume */}
        <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800">
          <div className="flex items-center justify-between mb-2">
            <span className="text-lg font-bold text-white flex items-center gap-2">
              <Volume2 className="w-5 h-5 text-sky-400" />
              {t(lang, 'ระดับเสียง', 'Volume')}
            </span>
            <span className="text-lg font-black text-emerald-300">
              {Math.round(settings.audio_volume * 100)}%
            </span>
          </div>
          <div className="flex gap-2">
            {[0.3, 0.6, 0.9, 1.0].map((vol) => (
              <button
                key={vol}
                onClick={() => onUpdateSettings({ ...settings, audio_volume: vol })}
                className={`flex-1 py-2 rounded-xl font-black ${
                  Math.abs(settings.audio_volume - vol) < 0.08
                    ? 'bg-sky-400 text-slate-950'
                    : 'bg-slate-800 text-slate-300'
                }`}
              >
                {Math.round(vol * 100)}%
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Right: Patient Profile + Appliance Diagnostics */}
      <div className="col-span-6 flex flex-col gap-6">
        <div className="rounded-3xl bg-slate-900 border border-slate-700 p-6 flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <User className="w-7 h-7 text-amber-400" />
            <h2 className="text-2xl font-black text-white">
              {t(lang, 'ข้อมูลผู้ฝึก (สำหรับคำนวณความยาวก้าว)', 'Patient Profile (Anthropometrics)')}
            </h2>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="text-base font-bold text-slate-300">{t(lang, 'ชื่อ', 'Name')}</span>
            <input
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="px-4 py-3 rounded-2xl bg-slate-950 border border-slate-700 text-xl font-bold text-white"
            />
          </label>

          <div className="grid grid-cols-2 gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-base font-bold text-slate-300">
                {t(lang, 'ส่วนสูง (ซม.)', 'Height (cm)')}
              </span>
              <input
                type="number"
                value={heightCm}
                onChange={(e) => setHeightCm(e.target.value)}
                className="px-4 py-3 rounded-2xl bg-slate-950 border border-slate-700 text-xl font-bold text-white"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-base font-bold text-slate-300">
                {t(lang, 'เป้าหมายก้าวต่อวัน', 'Daily Step Goal')}
              </span>
              <input
                type="number"
                value={stepGoal}
                onChange={(e) => setStepGoal(e.target.value)}
                className="px-4 py-3 rounded-2xl bg-slate-950 border border-slate-700 text-xl font-bold text-white"
              />
            </label>
          </div>

          <button
            onClick={handleSaveProfile}
            className="py-4 rounded-2xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-black text-xl flex items-center justify-center gap-2"
          >
            <Save className="w-6 h-6" />
            <span>{t(lang, 'บันทึกโปรไฟล์', 'Save Profile')}</span>
          </button>
          {savedNotice && (
            <div className="text-center text-emerald-300 font-bold text-lg">{savedNotice}</div>
          )}
        </div>

        <div className="rounded-3xl bg-slate-900 border border-slate-700 p-6">
          <div className="flex items-center gap-3 mb-3">
            <Cpu className="w-7 h-7 text-sky-400" />
            <h3 className="text-xl font-black text-white">
              {t(lang, 'สถานะอุปกรณ์ StepD Box', 'Appliance Diagnostics')}
            </h3>
          </div>
          <div className="grid grid-cols-2 gap-3 text-base text-slate-300">
            <div>Protocol: <strong className="text-emerald-300">{health?.protocol ?? 'stepd-mg24-v1'}</strong></div>
            <div>Arch/OS: <strong className="text-white">{health ? `${health.arch} / ${health.os}` : '—'}</strong></div>
            <div>Transport: <strong className="text-sky-300">{health?.transport_mode ?? '—'}</strong></div>
            <div>Uptime: <strong className="text-white">{health ? `${health.uptime_seconds}s` : '—'}</strong></div>
            <div>Offline: <strong className="text-emerald-300">100% Local</strong></div>
            <div>Version: <strong className="text-white">v{health?.version ?? '1.0.0'}</strong></div>
          </div>
        </div>
      </div>
    </div>
  );
};

const ToggleRow: React.FC<{ label: string; value: boolean; onToggle: () => void }> = ({
  label,
  value,
  onToggle,
}) => (
  <button
    onClick={onToggle}
    className="w-full flex items-center justify-between p-4 rounded-2xl bg-slate-950 border border-slate-800 hover:border-slate-600"
  >
    <span className="text-lg font-bold text-white text-left">{label}</span>
    <span
      className={`px-4 py-1.5 rounded-full text-base font-black ${
        value ? 'bg-emerald-400 text-slate-950' : 'bg-slate-800 text-slate-400'
      }`}
    >
      {value ? 'ON' : 'OFF'}
    </span>
  </button>
);
