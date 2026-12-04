import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Moon, Sun, Globe, Bell, Shield, Info, Trash2, Download, Target, User, Wifi, ChevronDown } from 'lucide-react';
import { useUserAuth } from '@shared/context/UserAuthContext.jsx';
import { deleteOwnAccount, updateUserPreferences } from '@shared/services/profileService.js';
import { fetchPatientHistorySessions } from '@shared/services/sessionService.js';
import { getSensorHub } from '@shared/sensor/sensorService.js';
import { useSensorSummary } from '@shared/hooks/useSensorSummary.js';
import {
    applyUserPreferences,
    normalizeUserPreferences,
} from '@shared/services/userPreferences.js';
import stepdeeLogo from '@shared/assets/images/stepdee-logo.png';

const Settings = () => {
    const navigate = useNavigate();
    const { user, profile, refreshProfile, logOut } = useUserAuth();
    const [preferences, setPreferences] = useState(normalizeUserPreferences(profile?.preferences));
    const [saving, setSaving] = useState(false);
    const [exporting, setExporting] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');
    const hub = getSensorHub();
    const sensorSummary = useSensorSummary();
    const [boxUrl, setBoxUrl] = useState(() => sensorSummary.box?.url || 'stepd-box.local:8080');
    const [boxExpanded, setBoxExpanded] = useState(false);

    useEffect(() => {
        setPreferences(normalizeUserPreferences(profile?.preferences));
    }, [profile?.preferences]);

    const persistPreferences = async (nextPreferences) => {
        if (!user?.uid) {
            return;
        }

        const normalized = applyUserPreferences(nextPreferences);
        setPreferences(normalized);
        setSaving(true);
        setError('');
        setMessage('');

        try {
            if (typeof window !== 'undefined' && window.__STEPD_BOX_KIOSK__) {
                await fetch('/api/settings', {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ language: normalized.language }),
                }).catch(() => {});
                applyUserPreferences(normalized);
                setMessage('Settings saved');
                window.setTimeout(() => setMessage(''), 2000);
                return;
            }
            const updatedProfile = await updateUserPreferences(user.uid, normalized);
            applyUserPreferences(updatedProfile.preferences);
            await refreshProfile();
            setMessage('Settings saved');
            window.setTimeout(() => setMessage(''), 2000);
        } catch (saveError) {
            console.error('Failed to save settings:', saveError);
            setError(saveError.message || 'Failed to save settings');
            setPreferences(normalizeUserPreferences(profile?.preferences));
            applyUserPreferences(profile?.preferences);
        } finally {
            setSaving(false);
        }
    };

    const handleToggle = (key) => {
        const nextValue = !preferences[key];
        void persistPreferences({
            ...preferences,
            [key]: nextValue,
        });
    };

    const handleThemeToggle = () => {
        void persistPreferences({
            ...preferences,
            theme: preferences.theme === 'dark' ? 'light' : 'dark',
        });
    };

    const handleLanguageChange = (event) => {
        void persistPreferences({
            ...preferences,
            language: event.target.value,
        });
    };

    const handleDailyStepGoalChange = (event) => {
        setPreferences((current) => ({
            ...current,
            dailyStepGoal: event.target.value,
        }));
    };

    const handleDailyStepGoalBlur = () => {
        const dailyStepGoal = Number(preferences.dailyStepGoal);
        void persistPreferences({
            ...preferences,
            dailyStepGoal,
        });
    };

    const handleNotificationsToggle = async () => {
        const enabling = !preferences.notifications;

        if (enabling && typeof Notification !== 'undefined' && Notification.permission === 'default') {
            const permission = await Notification.requestPermission();
            if (permission !== 'granted') {
                setError('Browser notifications were not allowed. The reminder preference was not turned on.');
                return;
            }
        }

        void persistPreferences({
            ...preferences,
            notifications: enabling,
        });
    };

    const handleExportData = async () => {
        if (!user?.uid) {
            return;
        }

        setExporting(true);
        setError('');

        try {
            const sessions = await fetchPatientHistorySessions(user.uid);
            const payload = {
                exportedAt: new Date().toISOString(),
                profile: {
                    id: user.uid,
                    email: user.email,
                    fullName: profile?.full_name || user.displayName,
                    phone: profile?.phone || '',
                    preferences: normalizeUserPreferences(profile?.preferences),
                },
                sessions: sessions.map((session) => ({
                    id: session.id,
                    sessionType: session.sessionType,
                    sessionLabel: session.sessionLabel,
                    startTime: session.startTime,
                    duration: session.duration,
                    totalSteps: session.totalSteps,
                    cadence: session.cadence,
                    stepLength: session.stepLength,
                    strideLength: session.strideLength,
                    walkingSpeed: session.walkingSpeed,
                    clearance: session.clearance,
                    status: session.status,
                })),
            };

            const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = `stepd-data-${user.uid.slice(0, 8)}.json`;
            anchor.click();
            URL.revokeObjectURL(url);
            setMessage('Data exported');
            window.setTimeout(() => setMessage(''), 2000);
        } catch (exportError) {
            console.error('Failed to export data:', exportError);
            setError(exportError.message || 'Failed to export data');
        } finally {
            setExporting(false);
        }
    };

    const handleDeleteAccount = async () => {
        const confirmed = window.confirm('This permanently deletes your account, sessions, and chat. This cannot be undone.');
        if (!confirmed) {
            return;
        }

        const typed = window.prompt('Type DELETE to confirm account deletion.');
        if (typed !== 'DELETE') {
            return;
        }

        setDeleting(true);
        setError('');

        try {
            await deleteOwnAccount();
            await logOut().catch(() => null);
            window.location.assign('/login');
        } catch (deleteError) {
            console.error('Failed to delete account:', deleteError);
            setError(deleteError.message || 'Failed to delete account');
            setDeleting(false);
        }
    };

    const labels = preferences.language === 'en'
        ? {
            title: 'Settings',
            subtitle: 'These choices are saved to your profile',
            appearance: 'Appearance',
            darkMode: 'Dark mode',
            darkModeHelp: 'Use a darker theme across the patient app',
            language: 'Language',
            languageHelp: 'Applies to every screen and exercise game',
            therapy: 'Therapy',
            stepGoal: 'Daily step goal',
            stepGoalHelp: 'Used on the home progress card',
            notifications: 'Notifications',
            reminders: 'Therapy reminders',
            remindersHelp: 'Allow this browser to show reminder alerts',
            privacy: 'Privacy',
            dataSharing: 'Share data with my doctor',
            dataSharingHelp: 'Required to attach session results in telemedicine chat',
            analytics: 'Usage analytics',
            analyticsHelp: 'Allow StepD to keep anonymous product improvement data',
            data: 'Your data',
            exportData: 'Export data',
            exportHelp: 'Download your profile and session history as JSON',
            deleteAccount: 'Delete account',
            deleteHelp: 'Permanently remove this account and stored records',
            about: 'About',
            version: 'App version',
            developerMode: 'Developer mode',
            developerModeHelp: 'Allow demo and simulated mode inside games without connecting a sensor',
            saved: 'Settings saved',
        }
        : {
            title: 'การตั้งค่า',
            subtitle: 'ค่าเหล่านี้ถูกบันทึกลงโปรไฟล์ของคุณ',
            appearance: 'การแสดงผล',
            darkMode: 'โหมดมืด',
            darkModeHelp: 'ใช้ธีมมืดทั้งแอปผู้ป่วย',
            language: 'ภาษา',
            languageHelp: 'เปลี่ยนภาษาทุกหน้าและในเกมฝึก',
            therapy: 'การฝึก',
            stepGoal: 'เป้าหมายก้าวต่อวัน',
            stepGoalHelp: 'ใช้กับการ์ดความคืบหน้าหน้าแรก',
            notifications: 'การแจ้งเตือน',
            reminders: 'เตือนการฝึก',
            remindersHelp: 'อนุญาตให้เบราว์เซอร์นี้แสดงการแจ้งเตือน',
            privacy: 'ความเป็นส่วนตัว',
            dataSharing: 'แชร์ข้อมูลกับแพทย์',
            dataSharingHelp: 'ต้องเปิดเพื่อแนบผลเซสชันในแชทเทเลเมดิซีน',
            analytics: 'ข้อมูลการใช้งาน',
            analyticsHelp: 'อนุญาตให้เก็บข้อมูลไม่ระบุตัวตนเพื่อพัฒนาแอป',
            data: 'ข้อมูลของคุณ',
            exportData: 'ส่งออกข้อมูล',
            exportHelp: 'ดาวน์โหลดโปรไฟล์และประวัติเซสชันเป็น JSON',
            deleteAccount: 'ลบบัญชี',
            deleteHelp: 'ลบบัญชีและข้อมูลที่เก็บไว้ถาวร',
            about: 'เกี่ยวกับแอป',
            version: 'เวอร์ชันแอป',
            developerMode: 'โหมดผู้พัฒนา',
            developerModeHelp: 'เปิดใช้โหมดสาธิตและจำลองสัญญาณในเกมโดยไม่ต้องเชื่อมเซนเซอร์',
            saved: 'บันทึกแล้ว',
        };

    return (
        <div className="stepd-page flex flex-col">
            <header className="stepd-topbar px-4 sm:px-6">
                <div className="mx-auto max-w-4xl md:portrait:max-w-[740px] flex items-center justify-between gap-3">
                    <button
                        type="button"
                        onClick={() => navigate('/home')}
                        className="w-10 h-10 -ml-1 rounded-full text-slate-700 hover:bg-slate-100 flex items-center justify-center transition-colors"
                        aria-label="กลับหน้าหลัก"
                    >
                        <ArrowLeft className="w-[22px] h-[22px]" />
                    </button>
                    <img src={stepdeeLogo} alt="StepD" className="h-8 sm:h-9 md:portrait:h-10 object-contain" />
                    <div className="w-10" />
                </div>
            </header>

            <main className="flex-1 w-full p-4 sm:p-6 md:portrait:px-7 md:portrait:pt-6 pb-[max(2.5rem,env(safe-area-inset-bottom))] max-w-4xl md:portrait:max-w-[740px] mx-auto">
                <div className="bg-white/95 ring-1 ring-slate-900/[0.05] rounded-[24px] shadow-[0_2px_12px_rgba(15,41,66,0.05)] p-5 mb-4">
                    <div className="flex items-center gap-4">
                        <div className="w-13 h-13 p-3 rounded-2xl bg-sky-50 text-blue-600 flex items-center justify-center shrink-0">
                            <User className="w-6 h-6" />
                        </div>
                        <div className="min-w-0 flex-1">
                            <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{labels.title}</h1>
                            <p className="text-sm text-slate-500 mt-0.5">{labels.subtitle}</p>
                        </div>
                        {(saving || message) && (
                            <span className="text-xs font-semibold text-blue-600 bg-sky-50 px-3 py-1 rounded-full shrink-0">{saving ? 'กำลังบันทึก...' : labels.saved}</span>
                        )}
                    </div>
                    {error && (
                        <p className="mt-3 rounded-xl bg-rose-50 px-3.5 py-2 text-sm font-medium text-rose-700">{error}</p>
                    )}
                </div>

                <div className="bg-white border-2 border-blue-100 rounded-2xl sm:rounded-3xl shadow-2xl p-4 sm:p-6 mb-4">
                    <h3 className="text-lg sm:text-xl font-bold text-gray-800 mb-4 flex items-center gap-2">
                        {preferences.theme === 'dark' ? <Moon className="w-6 h-6 text-blue-600" /> : <Sun className="w-6 h-6 text-blue-600" />}
                        {labels.appearance}
                    </h3>
                    <div className="flex items-center justify-between gap-4 p-4 bg-gray-50 rounded-xl">
                        <div>
                            <div className="text-sm sm:text-base font-semibold text-gray-800">{labels.darkMode}</div>
                            <div className="text-xs sm:text-sm text-gray-600">{labels.darkModeHelp}</div>
                        </div>
                        <label className="relative inline-flex items-center cursor-pointer">
                            <input type="checkbox" checked={preferences.theme === 'dark'} onChange={handleThemeToggle} className="sr-only peer" />
                            <div className="w-11 h-6 bg-gray-200 rounded-full peer peer-checked:bg-blue-600 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-all peer-checked:after:translate-x-full"></div>
                        </label>
                    </div>
                </div>

                <div className="bg-white border-2 border-blue-100 rounded-2xl sm:rounded-3xl shadow-2xl p-4 sm:p-6 mb-4">
                    <h3 className="text-lg sm:text-xl font-bold text-gray-800 mb-4 flex items-center gap-2">
                        <Globe className="w-6 h-6 text-blue-600" />
                        {labels.language}
                    </h3>
                    <label className="text-sm font-semibold text-gray-700 mb-2 block">{labels.languageHelp}</label>
                    <select
                        value={preferences.language}
                        onChange={handleLanguageChange}
                        className="w-full px-4 py-2.5 rounded-xl border-2 border-blue-300 focus:border-blue-600 focus:outline-none text-sm sm:text-base text-gray-900"
                    >
                        <option value="th">ไทย (Thai)</option>
                        <option value="en">English</option>
                    </select>
                </div>

                <div className="bg-white border-2 border-blue-100 rounded-2xl sm:rounded-3xl shadow-2xl p-4 sm:p-6 mb-4">
                    <h3 className="text-lg sm:text-xl font-bold text-gray-800 mb-4 flex items-center gap-2">
                        <Target className="w-6 h-6 text-blue-600" />
                        {labels.therapy}
                    </h3>
                    <label className="text-sm font-semibold text-gray-800 block mb-2">{labels.stepGoal}</label>
                    <input
                        type="number"
                        min="1"
                        step="1"
                        value={preferences.dailyStepGoal}
                        onChange={handleDailyStepGoalChange}
                        onBlur={handleDailyStepGoalBlur}
                        className="w-full px-4 py-2.5 rounded-xl border-2 border-blue-300 focus:border-blue-600 focus:outline-none text-sm sm:text-base text-gray-900"
                    />
                    <p className="mt-2 text-xs sm:text-sm text-gray-600">{labels.stepGoalHelp}</p>
                </div>

                <div className="bg-white border-2 border-blue-100 rounded-2xl sm:rounded-3xl shadow-2xl p-4 sm:p-6 mb-4">
                    <h3 className="text-lg sm:text-xl font-bold text-gray-800 mb-4 flex items-center gap-2">
                        <Bell className="w-6 h-6 text-blue-600" />
                        {labels.notifications}
                    </h3>
                    <div className="flex items-center justify-between gap-4 p-4 bg-gray-50 rounded-xl">
                        <div>
                            <div className="text-sm sm:text-base font-semibold text-gray-800">{labels.reminders}</div>
                            <div className="text-xs sm:text-sm text-gray-600">{labels.remindersHelp}</div>
                        </div>
                        <label className="relative inline-flex items-center cursor-pointer">
                            <input type="checkbox" checked={preferences.notifications} onChange={() => void handleNotificationsToggle()} className="sr-only peer" />
                            <div className="w-11 h-6 bg-gray-200 rounded-full peer peer-checked:bg-blue-600 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-all peer-checked:after:translate-x-full"></div>
                        </label>
                    </div>
                </div>

                <div className="bg-white border-2 border-blue-100 rounded-2xl sm:rounded-3xl shadow-2xl p-4 sm:p-6 mb-4">
                    <h3 className="text-lg sm:text-xl font-bold text-gray-800 mb-4 flex items-center gap-2">
                        <Shield className="w-6 h-6 text-blue-600" />
                        {labels.privacy}
                    </h3>
                    <div className="space-y-3">
                        <div className="flex items-center justify-between gap-4 p-4 bg-gray-50 rounded-xl">
                            <div>
                                <div className="text-sm sm:text-base font-semibold text-gray-800">{labels.dataSharing}</div>
                                <div className="text-xs sm:text-sm text-gray-600">{labels.dataSharingHelp}</div>
                            </div>
                            <label className="relative inline-flex items-center cursor-pointer">
                                <input type="checkbox" checked={preferences.dataSharing} onChange={() => handleToggle('dataSharing')} className="sr-only peer" />
                                <div className="w-11 h-6 bg-gray-200 rounded-full peer peer-checked:bg-blue-600 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-all peer-checked:after:translate-x-full"></div>
                            </label>
                        </div>
                        <div className="flex items-center justify-between gap-4 p-4 bg-gray-50 rounded-xl">
                            <div>
                                <div className="text-sm sm:text-base font-semibold text-gray-800">{labels.analytics}</div>
                                <div className="text-xs sm:text-sm text-gray-600">{labels.analyticsHelp}</div>
                            </div>
                            <label className="relative inline-flex items-center cursor-pointer">
                                <input type="checkbox" checked={preferences.analytics} onChange={() => handleToggle('analytics')} className="sr-only peer" />
                                <div className="w-11 h-6 bg-gray-200 rounded-full peer peer-checked:bg-blue-600 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-all peer-checked:after:translate-x-full"></div>
                            </label>
                        </div>
                    </div>
                </div>

                <div className="bg-white border-2 border-blue-100 rounded-2xl sm:rounded-3xl shadow-2xl p-4 sm:p-6 mb-4">
                    <h3 className="text-lg sm:text-xl font-bold text-gray-800 mb-4 flex items-center gap-2">
                        <Download className="w-6 h-6 text-blue-600" />
                        {labels.data}
                    </h3>
                    <div className="space-y-3">
                        <button
                            type="button"
                            onClick={() => void handleExportData()}
                            disabled={exporting}
                            className="w-full flex items-center justify-between gap-4 p-4 bg-blue-50 hover:bg-blue-100 rounded-xl transition-colors disabled:opacity-60"
                        >
                            <div className="flex items-center gap-3 text-left">
                                <Download className="w-5 h-5 text-blue-600" />
                                <div>
                                    <div className="text-sm sm:text-base font-semibold text-gray-800">{labels.exportData}</div>
                                    <div className="text-xs sm:text-sm text-gray-600">{labels.exportHelp}</div>
                                </div>
                            </div>
                        </button>
                        <button
                            type="button"
                            onClick={() => void handleDeleteAccount()}
                            disabled={deleting}
                            className="w-full flex items-center justify-between gap-4 p-4 bg-red-50 hover:bg-red-100 rounded-xl transition-colors disabled:opacity-60"
                        >
                            <div className="flex items-center gap-3 text-left">
                                <Trash2 className="w-5 h-5 text-red-600" />
                                <div>
                                    <div className="text-sm sm:text-base font-semibold text-red-800">{labels.deleteAccount}</div>
                                    <div className="text-xs sm:text-sm text-red-600">{labels.deleteHelp}</div>
                                </div>
                            </div>
                        </button>
                    </div>
                </div>

                <div className="bg-white border-2 border-blue-100 rounded-2xl sm:rounded-3xl shadow-2xl p-4 sm:p-6 mb-4">
                    <h3 className="text-lg sm:text-xl font-bold text-gray-800 mb-4 flex items-center gap-2">
                        <Info className="w-6 h-6 text-blue-600" />
                        {labels.about}
                    </h3>
                    <div className="p-4 bg-gray-50 rounded-xl flex items-center justify-between">
                        <span className="text-sm sm:text-base font-semibold text-gray-800">{labels.version}</span>
                        <span className="text-sm text-gray-600">1.0.0</span>
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-4 p-4 bg-gray-50 rounded-xl">
                        <div>
                            <div className="text-sm sm:text-base font-semibold text-gray-800">{labels.developerMode}</div>
                            <div className="text-xs sm:text-sm text-gray-600">{labels.developerModeHelp}</div>
                        </div>
                        <label className="relative inline-flex items-center cursor-pointer shrink-0">
                            <input
                                type="checkbox"
                                checked={Boolean(preferences.developerMode)}
                                onChange={() => void persistPreferences({
                                    ...preferences,
                                    developerMode: !preferences.developerMode,
                                })}
                                className="sr-only peer"
                            />
                            <div className="w-11 h-6 bg-gray-200 rounded-full peer peer-checked:bg-blue-600 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-all peer-checked:after:translate-x-full"></div>
                        </label>
                    </div>

                    {/* Subtle collapsible StepD Box Wi-Fi bridge inside Settings */}
                    <div className="mt-3 rounded-xl border border-gray-200 bg-gray-50/70 overflow-hidden">
                        <button
                            type="button"
                            onClick={() => setBoxExpanded((open) => !open)}
                            className="w-full px-4 py-3 flex items-center justify-between text-left text-xs sm:text-sm font-semibold text-gray-600 hover:bg-gray-100/70 transition-colors"
                        >
                            <span className="flex items-center gap-2">
                                <Wifi className="w-4 h-4 text-gray-500" />
                                {preferences.language === 'en' ? 'StepD Box (Wi-Fi Bridge)' : 'เชื่อมต่อ StepD Box (ขั้นสูง)'}
                                {sensorSummary.box?.connected && (
                                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[11px] font-bold">
                                        {preferences.language === 'en' ? 'Connected' : 'เชื่อมต่อแล้ว'}
                                    </span>
                                )}
                            </span>
                            <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform ${boxExpanded ? 'rotate-180' : ''}`} />
                        </button>
                        {boxExpanded && (
                            <form
                                onSubmit={(e) => {
                                    e.preventDefault();
                                    hub.connectBox(boxUrl);
                                }}
                                className="px-4 pb-4 pt-2 border-t border-gray-200/80 space-y-2.5"
                            >
                                <p className="text-xs text-gray-500">
                                    {preferences.language === 'en'
                                        ? 'Optional: connect to a StepD Box on the same Wi-Fi network.'
                                        : 'ตัวเลือกเสริม: เชื่อมต่อกล่อง StepD Box ในวง Wi-Fi เดียวกัน'}
                                </p>
                                <div className="flex flex-wrap gap-2">
                                    <input
                                        type="text"
                                        value={boxUrl}
                                        onChange={(e) => setBoxUrl(e.target.value)}
                                        placeholder="stepd-box.local:8080"
                                        className="flex-1 min-w-[180px] rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-800 focus:border-blue-500 focus:outline-none"
                                    />
                                    {sensorSummary.box?.connected || sensorSummary.box?.state === 'connecting' || sensorSummary.box?.state === 'reconnecting' ? (
                                        <button
                                            type="button"
                                            onClick={() => hub.disconnectBox()}
                                            className="rounded-lg bg-gray-200 px-3.5 py-2 text-xs font-bold text-gray-800 hover:bg-gray-300"
                                        >
                                            {preferences.language === 'en' ? 'Disconnect' : 'ตัดการเชื่อมต่อ'}
                                        </button>
                                    ) : (
                                        <button
                                            type="submit"
                                            className="rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-700"
                                        >
                                            {preferences.language === 'en' ? 'Connect' : 'เชื่อมต่อ'}
                                        </button>
                                    )}
                                </div>
                                {sensorSummary.box?.error && (
                                    <p className="text-xs font-semibold text-amber-700">{sensorSummary.box.error}</p>
                                )}
                            </form>
                        )}
                    </div>
                </div>
            </main>
        </div>
    );
};

export default Settings;
