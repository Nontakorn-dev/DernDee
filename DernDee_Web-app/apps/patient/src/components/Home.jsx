import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useUserAuth } from '@shared/context/UserAuthContext.jsx';
import { useAppLanguage } from '@shared/hooks/useAppLanguage.js';
import { fetchPatientDailyProgress } from '@shared/services/sessionService.js';
import { useSensorSummary } from '@shared/hooks/useSensorSummary.js';
import { GAME_ART } from '@shared/gamification/ui/icons.js';
import {
    Home as HomeIcon,
    User,
    Settings,
    Bluetooth,
    Clock,
    TrendingUp,
    Video,
    Bell,
    LogOut,
    Play,
    Footprints,
    ChevronRight,
    ArrowUpRight,
} from 'lucide-react';
import stepdeeLogo from '@shared/assets/images/stepdee-logo.png';
import doctorImageSrc from '@shared/assets/images/doctor.png';

const tapClass =
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2';

const DAILY_EXERCISE_GOAL = 3;

const formatDayKey = (d = new Date()) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function readLocalTherapyStats(patientId) {
    try {
        const raw = window.localStorage.getItem(`stepd.g.${patientId || 'guest'}.progress.v1`);
        if (!raw) return { today: 0, streak: 0, points: 0 };
        const parsed = JSON.parse(raw) || {};
        const days = parsed.days || {};
        const todayKey = formatDayKey();
        const today = Array.isArray(days[todayKey]) ? days[todayKey].length : 0;

        let streak = 0;
        const cursor = new Date();
        if (!days[formatDayKey(cursor)]) cursor.setDate(cursor.getDate() - 1);
        while (days[formatDayKey(cursor)]) {
            streak += 1;
            cursor.setDate(cursor.getDate() - 1);
        }

        const points = Number(parsed.points?.total || 0);
        return { today, streak, points };
    } catch {
        return { today: 0, streak: 0, points: 0 };
    }
}

const Avatar = ({ src, name, initials, size = 'md' }) => {
    const dim = size === 'sm'
        ? 'w-9 h-9 text-xs'
        : 'w-12 h-12 sm:w-14 sm:h-14 md:portrait:w-16 md:portrait:h-16 text-base sm:text-lg md:portrait:text-xl';
    return (
        <div className={`${dim} ring-2 ring-white rounded-full overflow-hidden bg-sky-100 text-sky-800 font-semibold flex items-center justify-center shrink-0`}>
            {src ? <img src={src} alt={name} className="w-full h-full object-cover" /> : initials}
        </div>
    );
};

const Home = () => {
    const { logOut, profile, refreshProfile, user } = useUserAuth();
    const language = useAppLanguage();
    const isTh = language === 'th';
    const isKiosk = typeof window !== 'undefined' && Boolean(window.__STEPD_BOX_KIOSK__);
    const navigate = useNavigate();
    const [loading, setLoading] = useState(true);
    const connectedCount = useSensorSummary((summary) => summary.connected);
    const [stepsProgress, setStepsProgress] = useState({ current: 0, target: 500 });
    const [heroImage, setHeroImage] = useState(doctorImageSrc);

    const patientId = user?.uid || user?.id || null;
    const therapyStats = useMemo(() => readLocalTherapyStats(patientId), [patientId]);

    useEffect(() => {
        const fetchUserProfile = async () => {
            if (!user) {
                setLoading(false);
                return;
            }

            try {
                if (typeof window !== 'undefined' && window.__STEPD_BOX_KIOSK__) {
                    const targetSteps = Number(profile?.preferences?.dailyStepGoal) || 500;
                    let currentSteps = 0;
                    try {
                        const res = await fetch('/api/scoreboard');
                        if (res.ok) {
                            const board = await res.json();
                            currentSteps = Number(board?.today_steps || 0);
                        }
                    } catch {
                        // keep 0
                    }
                    setStepsProgress({ current: currentSteps, target: targetSteps });
                    return;
                }
                const data = profile || await refreshProfile();
                const configuredTargetSteps = Number(data?.preferences?.dailyStepGoal);
                const targetSteps = Number.isFinite(configuredTargetSteps) && configuredTargetSteps > 0
                    ? configuredTargetSteps
                    : 500;
                const dailyProgress = await fetchPatientDailyProgress(user.uid, targetSteps);

                setStepsProgress({
                    current: dailyProgress.currentSteps,
                    target: dailyProgress.targetSteps,
                });
            } catch (error) {
                console.error('Error fetching user profile:', error);
                setStepsProgress({ current: 0, target: 500 });
            } finally {
                setLoading(false);
            }
        };

        fetchUserProfile();
    }, [profile, refreshProfile, user]);

    const handleLogout = async () => {
        try {
            await logOut();
            navigate('/');
        } catch (err) {
            console.log(err.message);
        }
    };

    const displayName = profile?.full_name || user?.displayName || (isTh ? 'ผู้ใช้' : 'Patient');
    const avatarUrl = profile?.avatar_url || user?.photoURL;
    const initials = displayName
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0])
        .join('')
        .toUpperCase() || 'SD';

    const hour = new Date().getHours();
    const timeGreeting = isTh
        ? (hour < 12 ? 'สวัสดีตอนเช้า' : hour < 17 ? 'สวัสดีตอนบ่าย' : 'สวัสดีตอนเย็น')
        : (hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening');

    const formattedDate = useMemo(() => {
        try {
            return new Intl.DateTimeFormat(isTh ? 'th-TH' : 'en-US', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
            }).format(new Date());
        } catch {
            return '';
        }
    }, [isTh]);

    const stepsPercentage = Math.min((stepsProgress.current / Math.max(stepsProgress.target, 1)) * 100, 100);
    const remainingSteps = Math.max(0, stepsProgress.target - stepsProgress.current);
    const isConnected = connectedCount > 0;
    const ringRadius = 30;
    const ringCircumference = 2 * Math.PI * ringRadius;
    const ringOffset = ringCircumference * (1 - stepsPercentage / 100);

    if (loading) {
        return (
            <div className="stepd-page flex items-center justify-center">
                <div className="flex flex-col items-center gap-3">
                    <div className="w-9 h-9 border-[3px] border-sky-200 border-t-sky-600 rounded-full animate-spin" />
                    <p className="text-[15px] font-medium text-slate-600">
                        {isTh ? 'กำลังโหลด...' : 'Loading...'}
                    </p>
                </div>
            </div>
        );
    }

    const featuredExercises = [
        {
            id: 'walk',
            name: isTh ? 'เดินอิสระ' : 'Free Walk',
            action: isTh ? 'เดินฝึกพร้อมโค้ช AI' : 'Walk with AI Coach',
            placement: isTh ? 'ติดเซนเซอร์: หน้าแข้ง' : 'Sensor: Shank',
            tint: 'bg-emerald-50/90',
            onClick: () => navigate('/walk-session'),
        },
        {
            id: 'watering',
            name: isTh ? 'รดน้ำต้นไม้' : 'Garden Watering',
            action: isTh ? 'โน้มตัวไปข้างหน้า' : 'Lean forward',
            placement: isTh ? 'ติดเซนเซอร์: ลำตัว' : 'Sensor: Trunk',
            tint: 'bg-teal-50/90',
            onClick: () => navigate('/therapy#watering'),
        },
        {
            id: 'marble',
            name: isTh ? 'กลิ้งไข่มุกหาบัว' : 'Lotus Marble',
            action: isTh ? 'ถ่ายน้ำหนักซ้าย–ขวา' : 'Shift weight gently',
            placement: isTh ? 'ติดเซนเซอร์: ลำตัว' : 'Sensor: Trunk',
            tint: 'bg-sky-50/90',
            onClick: () => navigate('/therapy#marble'),
        },
        {
            id: 'sunrise',
            name: isTh ? 'รับแสงยามเช้า' : 'Morning Sunrise',
            action: isTh ? 'ฝึกลุกยืนจากเก้าอี้' : 'Sit to stand',
            placement: isTh ? 'ติดเซนเซอร์: ต้นขาขวา' : 'Sensor: Right Thigh',
            tint: 'bg-amber-50/90',
            onClick: () => navigate('/therapy#sunrise'),
        },
    ];

    const quickActions = [
        {
            key: 'sensor',
            title: isTh ? 'เซนเซอร์' : 'Sensors',
            subtitle: isConnected
                ? (isTh ? `เชื่อมแล้ว ${connectedCount} ตัว` : `${connectedCount} connected`)
                : (isTh ? 'แตะเพื่อเชื่อมต่อ' : 'Tap to connect'),
            icon: Bluetooth,
            iconWrap: 'bg-sky-50 text-sky-600',
            subColor: isConnected ? 'text-emerald-600 font-medium' : 'text-slate-500',
            onClick: () => navigate('/device-connection'),
            connected: isConnected,
        },
        {
            key: 'history',
            title: isTh ? 'ประวัติการฝึก' : 'History',
            subtitle: isTh ? 'ดูย้อนหลัง' : 'Past sessions',
            icon: Clock,
            iconWrap: 'bg-emerald-50 text-emerald-600',
            subColor: 'text-slate-500',
            onClick: () => navigate('/history'),
        },
        {
            key: 'analysis',
            title: isTh ? 'ผลวิเคราะห์เดิน' : 'Gait Analysis',
            subtitle: isTh ? 'สรุปการเดินล่าสุด' : 'Latest summary',
            icon: TrendingUp,
            iconWrap: 'bg-violet-50 text-violet-600',
            subColor: 'text-slate-500',
            onClick: () => navigate('/walk-summary'),
        },
        {
            key: 'telemedicine',
            title: isTh ? 'ปรึกษาแพทย์' : 'Telemedicine',
            subtitle: isTh ? 'แชทกับนักกายภาพ' : 'Message therapist',
            icon: Video,
            iconWrap: 'bg-amber-50 text-amber-600',
            subColor: 'text-slate-500',
            onClick: () => navigate('/telemedicine'),
        },
    ];

    return (
        <div className="stepd-page flex flex-col">
            {/* Responsive Top Bar: Original compact header on Portrait, Segmented Nav on iPad Landscape / MacBook / TV */}
            <header className="stepd-topbar px-4 sm:px-6 lg:px-8">
                <div className="mx-auto max-w-5xl md:portrait:max-w-[740px] md:landscape:max-w-[1120px] flex items-center justify-between gap-4">
                    <img src={stepdeeLogo} alt="StepD" className="h-8 sm:h-9 md:portrait:h-10 object-contain" />

                    {/* Landscape Widescreen Segmented Navigation */}
                    <nav
                        aria-label={isTh ? 'เมนูหลัก' : 'Main Navigation'}
                        className="hidden md:landscape:flex items-center gap-1 rounded-full bg-slate-900/[0.045] p-1"
                    >
                        <button
                            type="button"
                            aria-current="page"
                            className={`h-9 px-4 rounded-full bg-white text-[#0f2942] text-sm font-semibold shadow-[0_1px_4px_rgba(15,41,66,0.08)] ${tapClass}`}
                        >
                            {isTh ? 'หน้าหลัก' : 'Home'}
                        </button>
                        <button
                            type="button"
                            onClick={() => navigate('/therapy')}
                            className={`h-9 px-4 rounded-full text-slate-600 hover:text-[#0f2942] text-sm font-medium transition-colors ${tapClass}`}
                        >
                            {isTh ? 'กายภาพบำบัด' : 'Therapy'}
                        </button>
                        <button
                            type="button"
                            onClick={() => navigate('/history')}
                            className={`h-9 px-4 rounded-full text-slate-600 hover:text-[#0f2942] text-sm font-medium transition-colors ${tapClass}`}
                        >
                            {isTh ? 'ประวัติการฝึก' : 'History'}
                        </button>
                        <button
                            type="button"
                            onClick={() => navigate('/settings')}
                            className={`h-9 px-4 rounded-full text-slate-600 hover:text-[#0f2942] text-sm font-medium transition-colors ${tapClass}`}
                        >
                            {isTh ? 'ตั้งค่า' : 'Settings'}
                        </button>
                    </nav>

                    {/* Right Utility Controls */}
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => navigate('/device-connection')}
                            className={`hidden md:landscape:inline-flex items-center gap-2 h-9 px-3.5 rounded-full text-[13px] font-semibold transition-colors ${
                                isConnected
                                    ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100/80'
                                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/75'
                            } ${tapClass}`}
                        >
                            <span className={`w-2 h-2 rounded-full ${isConnected ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                            {isConnected
                                ? (isTh ? `เซนเซอร์ ${connectedCount} ตัว` : `${connectedCount} ready`)
                                : (isTh ? 'เชื่อมเซนเซอร์' : 'Connect Sensor')}
                        </button>

                        <button
                            type="button"
                            onClick={() => navigate('/profile')}
                            title={displayName}
                            aria-label={isTh ? 'โปรไฟล์' : 'Profile'}
                            className={`hidden md:landscape:inline-flex items-center justify-center rounded-full hover:opacity-90 transition-opacity ${tapClass}`}
                        >
                            <Avatar src={avatarUrl} name={displayName} initials={initials} size="sm" />
                        </button>

                        {!isKiosk && (
                            <button
                                type="button"
                                onClick={handleLogout}
                                className={`hidden md:landscape:inline-flex items-center justify-center w-9 h-9 rounded-full text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors ${tapClass}`}
                                aria-label={isTh ? 'ออกจากระบบ' : 'Sign Out'}
                                title={isTh ? 'ออกจากระบบ' : 'Sign Out'}
                            >
                                <LogOut className="w-[18px] h-[18px]" />
                            </button>
                        )}

                        <button
                            type="button"
                            className={`relative w-10 h-10 md:landscape:w-9 md:landscape:h-9 rounded-full text-slate-600 hover:bg-slate-100/80 flex items-center justify-center transition-colors ${tapClass}`}
                            aria-label={isTh ? 'การแจ้งเตือน' : 'Notifications'}
                        >
                            <Bell className="w-[21px] h-[21px] md:landscape:w-[20px] md:landscape:h-[20px]" />
                            <span className="absolute top-2 right-2.5 md:landscape:top-1.5 md:landscape:right-2 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-white" />
                        </button>
                    </div>
                </div>
            </header>

            {/* ================= PORTRAIT VIEW (iPhone exact layout + proportionally scaled iPad Portrait) ================= */}
            <main className="md:landscape:hidden flex-1 mx-auto w-full max-w-5xl md:max-w-[740px] px-4 sm:px-6 md:px-7 pt-4 md:pt-6 pb-24 md:pb-[98px] flex flex-col gap-3.5 sm:gap-4 md:gap-5">
                <section className="grid gap-3.5 md:gap-4">
                    <article className="rounded-[22px] md:rounded-[26px] bg-white/95 ring-1 ring-slate-900/[0.04] shadow-[0_2px_12px_rgba(15,41,66,0.05)] px-4 py-3.5 sm:p-5 md:px-6 md:py-5 flex items-center gap-3.5 md:gap-4">
                        <Avatar src={avatarUrl} name={displayName} initials={initials} />
                        <div className="min-w-0 flex-1">
                            <p className="text-xs md:text-[14px] font-medium text-slate-500">
                                {isTh ? 'สวัสดีคุณ' : 'Welcome back'}
                            </p>
                            <h1 className="text-lg sm:text-xl md:text-[24px] font-bold tracking-tight truncate text-slate-900">
                                {displayName}
                            </h1>
                        </div>
                        {!isKiosk && (
                            <button
                                type="button"
                                onClick={handleLogout}
                                className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-2 md:px-4 md:py-2.5 rounded-full text-xs sm:text-sm md:text-[15px] font-medium text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors ${tapClass}`}
                            >
                                <LogOut className="w-4 h-4 md:w-[18px] md:h-[18px]" />
                                {isTh ? 'ออก' : 'Sign Out'}
                            </button>
                        )}
                    </article>

                    <article className="rounded-[22px] md:rounded-[26px] bg-white/95 ring-1 ring-slate-900/[0.04] shadow-[0_2px_12px_rgba(15,41,66,0.05)] px-4 py-3.5 sm:p-5 md:px-6 md:py-5 flex flex-col justify-center">
                        <div className="flex items-center gap-3 md:gap-4">
                            <div className="w-10 h-10 md:w-[52px] md:h-[52px] rounded-2xl md:rounded-[18px] bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                                <Footprints className="w-5 h-5 md:w-6 md:h-6" aria-hidden="true" />
                            </div>
                            <div className="min-w-0 flex-1">
                                <p className="text-xs md:text-[14px] font-medium text-slate-500">
                                    {isTh ? 'ก้าวเดินวันนี้' : 'Today’s Walk'}
                                </p>
                                <p className="text-xl sm:text-2xl md:text-[28px] font-bold tabular-nums leading-tight text-slate-900">
                                    {stepsProgress.current.toLocaleString()}
                                    <span className="text-sm sm:text-base md:text-[17px] font-medium text-slate-400">
                                        {' '}/ {stepsProgress.target.toLocaleString()} {isTh ? 'ก้าว' : 'steps'}
                                    </span>
                                </p>
                            </div>
                            <span className="text-sm md:text-[17px] font-semibold tabular-nums text-emerald-600">
                                {Math.round(stepsPercentage)}%
                            </span>
                        </div>
                        <div
                            className="mt-3 md:mt-4 h-2 md:h-2.5 rounded-full bg-slate-100 overflow-hidden"
                            role="progressbar"
                            aria-valuenow={stepsProgress.current}
                            aria-valuemin={0}
                            aria-valuemax={stepsProgress.target}
                            aria-label={isTh ? 'ก้าวเดินวันนี้' : 'Daily step goal'}
                        >
                            <div
                                className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                                style={{ width: `${Math.max(stepsPercentage, stepsProgress.current > 0 ? 3 : 0)}%` }}
                            />
                        </div>
                    </article>
                </section>

                <section className="relative overflow-hidden rounded-[26px] md:rounded-[30px] min-h-[172px] sm:min-h-[212px] md:min-h-[272px] bg-gradient-to-br from-[#2563EB] via-[#329CF5] to-[#22C1B4] shadow-[0_10px_28px_rgba(37,99,235,0.22)] flex items-center">
                    <div className="relative z-10 w-full p-5 sm:p-7 md:p-9 pr-[42%] sm:pr-[38%] md:pr-[40%] text-left">
                        <h2 className="text-white text-[24px] sm:text-3xl md:text-[40px] font-bold tracking-tight leading-tight">
                            {isTh ? 'กายภาพบำบัด' : 'Therapy'}
                        </h2>
                        <p className="text-white/90 text-sm sm:text-base md:text-[19px] mt-1 md:mt-2 leading-snug">
                            {isTh ? 'ฝึกเดินและบริหารกล้ามเนื้อ' : 'Walking & muscle exercises'}
                        </p>
                        <button
                            type="button"
                            className={`mt-4 md:mt-6 inline-flex items-center justify-center gap-2 md:gap-2.5 h-11 md:h-[52px] px-5 md:px-7 rounded-full bg-white text-sky-700 font-semibold text-[15px] md:text-[17px] shadow-sm hover:bg-sky-50 active:scale-[0.98] transition-all ${tapClass}`}
                            onClick={() => navigate('/therapy')}
                        >
                            <Play className="w-4 h-4 md:w-5 md:h-5 fill-current" aria-hidden="true" />
                            {isTh ? 'เริ่มฝึกเลย' : 'Start Therapy'}
                        </button>
                    </div>
                    {heroImage ? (
                        <img
                            src={heroImage}
                            alt=""
                            className="absolute right-[-6px] md:right-3 bottom-[-14px] md:bottom-[-10px] h-[94%] max-h-[162px] sm:h-[106%] sm:max-h-[248px] md:h-[104%] md:max-h-[296px] w-auto object-contain object-bottom pointer-events-none select-none drop-shadow-md"
                            onError={() => setHeroImage(null)}
                        />
                    ) : null}
                </section>

                <section className="grid grid-cols-2 gap-3 sm:gap-3.5 md:gap-5 md:flex-1 md:grid-rows-2">
                    {quickActions.map((action) => {
                        const Icon = action.icon;
                        return (
                            <button
                                key={action.key}
                                type="button"
                                onClick={action.onClick}
                                className={`rounded-[22px] md:rounded-[26px] bg-white/95 ring-1 ring-slate-900/[0.04] shadow-[0_2px_12px_rgba(15,41,66,0.05)] ${tapClass} min-h-[126px] md:min-h-[168px] p-4 md:p-6 text-left flex flex-col items-start justify-between gap-3 md:gap-4 active:scale-[0.98] transition-all`}
                            >
                                <div className={`relative w-11 h-11 md:w-14 md:h-14 rounded-2xl md:rounded-[18px] flex items-center justify-center ${action.iconWrap}`}>
                                    <Icon className="w-[22px] h-[22px] md:w-7 md:h-7" aria-hidden="true" />
                                    {action.connected ? (
                                        <span className="absolute -top-0.5 -right-0.5 w-3 h-3 md:w-3.5 md:h-3.5 rounded-full bg-emerald-500 ring-2 ring-white" />
                                    ) : null}
                                </div>
                                <div>
                                    <p className="text-[16px] md:text-[21px] font-semibold leading-snug text-slate-900">{action.title}</p>
                                    <p className={`text-[13px] md:text-[15px] mt-0.5 md:mt-1 leading-snug ${action.subColor}`}>
                                        {action.subtitle}
                                    </p>
                                </div>
                            </button>
                        );
                    })}
                </section>
            </main>

            {/* ================= LANDSCAPE WIDESCREEN VIEW (iPad Landscape / MacBook / StepD Box TV) ================= */}
            <main className="hidden md:landscape:block flex-1 mx-auto w-full max-w-[1120px] px-6 lg:px-8 pt-7 pb-10 space-y-6">
                {/* Editorial Greeting */}
                <div className="flex items-baseline justify-between gap-4">
                    <div>
                        <p className="text-[13.5px] font-medium text-slate-500">
                            {timeGreeting}
                        </p>
                        <h1 className="text-[26px] lg:text-[28px] font-bold tracking-tight text-[#0f2942] leading-tight mt-0.5">
                            {displayName}
                        </h1>
                    </div>
                    {formattedDate && (
                        <p className="text-[13.5px] font-medium text-slate-500 shrink-0">
                            {formattedDate}
                        </p>
                    )}
                </div>

                {/* ROW 1: Hero Therapy Card (7 cols) + Today's Overview Card (5 cols) */}
                <div className="grid grid-cols-12 gap-4 lg:gap-5 items-stretch">
                    <section className="col-span-7 relative overflow-hidden rounded-[26px] bg-gradient-to-br from-[#1d5fd6] via-[#2574e8] to-[#3498e8] shadow-[0_12px_30px_rgba(29,95,214,0.18)] grid grid-cols-[1fr_186px] lg:grid-cols-[1fr_224px] items-stretch">
                        <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_85%_88%,rgba(255,255,255,0.22),transparent_58%)]"
                        />

                        <div className="relative z-10 min-w-0 p-6 lg:p-7 flex flex-col justify-between gap-4">
                            <div>
                                <p className="text-[13px] font-medium tracking-wide text-white/80">
                                    {isTh ? 'โปรแกรมฟื้นฟูประจำวัน' : 'Daily Rehabilitation'}
                                </p>
                                <h2 className="text-white text-[28px] lg:text-[34px] font-bold tracking-tight leading-[1.15] mt-1">
                                    {isTh ? 'กายภาพบำบัด' : 'Therapy'}
                                </h2>
                                <p className="text-white/90 text-[14.5px] lg:text-[15.5px] mt-2 leading-relaxed max-w-[30ch]">
                                    {isTh
                                        ? 'ฝึกเดินและบริหารกล้ามเนื้อ 9 ท่า พร้อมโค้ช AI แนะนำแบบเรียลไทม์'
                                        : 'Guided walking & 9 interactive muscle exercises with live AI coaching'}
                                </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2.5 pt-1">
                                <button
                                    type="button"
                                    className={`inline-flex items-center justify-center gap-2 h-11 px-6 rounded-full bg-white text-[#154db8] font-semibold text-[15px] shadow-sm hover:bg-sky-50 active:scale-[0.98] transition-all ${tapClass}`}
                                    onClick={() => navigate('/therapy')}
                                >
                                    <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                                    {isTh ? 'เริ่มฝึกเลย' : 'Start Therapy'}
                                </button>
                                <button
                                    type="button"
                                    className={`inline-flex items-center justify-center gap-1.5 h-11 px-5 rounded-full bg-white/15 hover:bg-white/25 ring-1 ring-white/25 text-white font-medium text-[14px] backdrop-blur-sm active:scale-[0.98] transition-all ${tapClass}`}
                                    onClick={() => navigate('/walk-session')}
                                >
                                    <Footprints className="w-4 h-4" />
                                    {isTh ? 'เดินอิสระ' : 'Free Walk'}
                                </button>
                            </div>
                        </div>

                        <div className="relative z-10 flex items-end justify-center self-end pt-3 pr-3 lg:pr-4">
                            {heroImage ? (
                                <img
                                    src={heroImage}
                                    alt=""
                                    className="w-full max-h-[224px] lg:max-h-[248px] object-contain object-bottom pointer-events-none select-none drop-shadow-[0_10px_20px_rgba(12,42,96,0.22)]"
                                    onError={() => setHeroImage(null)}
                                />
                            ) : null}
                        </div>
                    </section>

                    <article className="col-span-5 rounded-[26px] bg-white ring-1 ring-slate-900/[0.045] shadow-[0_2px_14px_rgba(15,41,66,0.05)] p-5 lg:p-6 flex flex-col justify-between">
                        <div className="flex items-center justify-between gap-2">
                            <h2 className="text-[13.5px] font-semibold text-slate-500">
                                {isTh ? 'ความคืบหน้าวันนี้' : 'Today’s Progress'}
                            </h2>
                            <button
                                type="button"
                                onClick={() => navigate('/history')}
                                className={`inline-flex items-center gap-0.5 text-[13px] font-semibold text-blue-600 hover:text-blue-700 ${tapClass}`}
                            >
                                {isTh ? 'ดูประวัติ' : 'History'}
                                <ChevronRight className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="flex items-center gap-4 my-4">
                            <div className="relative w-[74px] h-[74px] shrink-0 flex items-center justify-center">
                                <svg className="w-[74px] h-[74px] -rotate-90" viewBox="0 0 74 74" aria-hidden="true">
                                    <circle cx="37" cy="37" r={ringRadius} fill="none" stroke="#e9f0f6" strokeWidth="7" />
                                    <circle
                                        cx="37"
                                        cy="37"
                                        r={ringRadius}
                                        fill="none"
                                        stroke="#10b981"
                                        strokeWidth="7"
                                        strokeLinecap="round"
                                        strokeDasharray={ringCircumference}
                                        strokeDashoffset={ringOffset}
                                        className="transition-all duration-500"
                                    />
                                </svg>
                                <span className="absolute text-[13px] font-bold tabular-nums text-emerald-700">
                                    {Math.round(stepsPercentage)}%
                                </span>
                            </div>

                            <div className="min-w-0 flex-1">
                                <p className="text-xs font-medium text-slate-400">
                                    {isTh ? 'ก้าวเดินวันนี้' : 'Steps today'}
                                </p>
                                <p className="text-[28px] font-bold tabular-nums leading-tight text-[#0f2942] mt-0.5">
                                    {stepsProgress.current.toLocaleString()}
                                    <span className="text-sm font-medium text-slate-400">
                                        {' '}/ {stepsProgress.target.toLocaleString()} {isTh ? 'ก้าว' : 'steps'}
                                    </span>
                                </p>
                                <p className="text-[12.5px] text-slate-500 mt-1">
                                    {remainingSteps > 0
                                        ? (isTh ? `อีก ${remainingSteps.toLocaleString()} ก้าวจะถึงเป้าหมาย` : `${remainingSteps.toLocaleString()} steps to daily goal`)
                                        : (isTh ? 'ครบเป้าหมายวันนี้แล้ว!' : 'Daily goal reached!')}
                                </p>
                            </div>
                        </div>

                        <div className="grid grid-cols-3 divide-x divide-slate-100 pt-3.5 border-t border-slate-100 text-center">
                            <div className="px-1">
                                <p className="text-[17px] font-bold tabular-nums text-[#0f2942]">
                                    {therapyStats.today}/{DAILY_EXERCISE_GOAL}
                                </p>
                                <p className="text-[11.5px] font-medium text-slate-500 mt-0.5">
                                    {isTh ? 'ท่าฝึกวันนี้' : 'Exercises'}
                                </p>
                            </div>
                            <div className="px-1">
                                <p className="text-[17px] font-bold tabular-nums text-[#0f2942]">
                                    {therapyStats.streak}
                                    <span className="text-xs font-medium text-slate-400 ml-0.5">
                                        {isTh ? 'วัน' : 'd'}
                                    </span>
                                </p>
                                <p className="text-[11.5px] font-medium text-slate-500 mt-0.5">
                                    {isTh ? 'ต่อเนื่อง' : 'Streak'}
                                </p>
                            </div>
                            <div className="px-1">
                                <p className="text-[17px] font-bold tabular-nums text-[#0f2942]">
                                    {therapyStats.points.toLocaleString()}
                                </p>
                                <p className="text-[11.5px] font-medium text-slate-500 mt-0.5">
                                    {isTh ? 'แต้มสะสม' : 'Points'}
                                </p>
                            </div>
                        </div>
                    </article>
                </div>

                {/* ROW 2: Quick-Start Featured Exercises */}
                <section className="space-y-3">
                    <div className="flex items-center justify-between gap-4">
                        <h2 className="text-[17px] lg:text-[18px] font-bold tracking-tight text-[#0f2942]">
                            {isTh ? 'เริ่มฝึกได้ทันที' : 'Quick Start'}
                        </h2>
                        <button
                            type="button"
                            onClick={() => navigate('/therapy')}
                            className={`inline-flex items-center gap-0.5 text-[13.5px] font-semibold text-blue-600 hover:text-blue-700 ${tapClass}`}
                        >
                            {isTh ? 'ดูทั้งหมด 10 ท่า' : 'View all 10 exercises'}
                            <ChevronRight className="w-4 h-4" />
                        </button>
                    </div>

                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                        {featuredExercises.map((item) => (
                            <button
                                key={item.id}
                                type="button"
                                onClick={item.onClick}
                                className={`group rounded-[22px] bg-white ring-1 ring-slate-900/[0.045] shadow-[0_2px_12px_rgba(15,41,66,0.045)] hover:shadow-[0_10px_24px_rgba(15,41,66,0.09)] hover:-translate-y-0.5 active:translate-y-0 transition-all p-4 text-left flex flex-col justify-between gap-3 ${tapClass}`}
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <div
                                        className={`w-12 h-12 rounded-[14px] ${item.tint} p-1.5 flex items-center justify-center shrink-0 [&>svg]:w-full [&>svg]:h-full`}
                                        dangerouslySetInnerHTML={{ __html: GAME_ART[item.id] || '' }}
                                    />
                                    <span className="w-8 h-8 rounded-full bg-slate-100/90 text-slate-500 group-hover:bg-blue-600 group-hover:text-white flex items-center justify-center transition-colors shrink-0">
                                        <ArrowUpRight className="w-4 h-4" />
                                    </span>
                                </div>

                                <div>
                                    <p className="text-[15.5px] font-bold text-[#0f2942] leading-snug">
                                        {item.name}
                                    </p>
                                    <p className="text-[12.5px] text-slate-500 mt-0.5 leading-snug">
                                        {item.action}
                                    </p>
                                </div>

                                <div className="inline-flex items-center gap-1.5 rounded-[10px] bg-[#eef5fb] px-2.5 py-1.5 text-[12px] font-semibold text-[#1e4b6e]">
                                    <span className="w-1.5 h-1.5 rounded-full bg-sky-500 shrink-0" />
                                    <span className="truncate">{item.placement}</span>
                                </div>
                            </button>
                        ))}
                    </div>
                </section>

                {/* ROW 3: Sleek Horizontal Quick Tools */}
                <section className="space-y-3">
                    <h2 className="text-[17px] lg:text-[18px] font-bold tracking-tight text-[#0f2942]">
                        {isTh ? 'เครื่องมือและรายงาน' : 'Tools & Reports'}
                    </h2>

                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                        {quickActions.map((action) => {
                            const Icon = action.icon;
                            return (
                                <button
                                    key={action.key}
                                    type="button"
                                    onClick={action.onClick}
                                    className={`group rounded-[20px] bg-white/95 hover:bg-white ring-1 ring-slate-900/[0.045] shadow-[0_2px_10px_rgba(15,41,66,0.04)] hover:shadow-[0_8px_20px_rgba(15,41,66,0.08)] p-4 text-left flex items-center gap-3 active:scale-[0.98] transition-all ${tapClass}`}
                                >
                                    <div className={`relative w-11 h-11 rounded-[14px] flex items-center justify-center shrink-0 ${action.iconWrap}`}>
                                        <Icon className="w-[21px] h-[21px]" aria-hidden="true" />
                                        {action.connected ? (
                                            <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white" />
                                        ) : null}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <p className="text-[15px] font-semibold leading-snug text-[#0f2942] truncate">
                                            {action.title}
                                        </p>
                                        <p className={`text-[12.5px] mt-0.5 leading-snug truncate ${action.subColor}`}>
                                            {action.subtitle}
                                        </p>
                                    </div>
                                    <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-slate-500 group-hover:translate-x-0.5 transition-all shrink-0" />
                                </button>
                            );
                        })}
                    </div>
                </section>
            </main>

            {/* Portrait-only Bottom Tab Bar */}
            <nav
                aria-label={isTh ? 'เมนูหลัก' : 'Main Navigation'}
                className="md:landscape:hidden fixed inset-x-0 bottom-0 z-30 bg-white/88 backdrop-blur-xl border-t border-slate-900/[0.06] pb-[env(safe-area-inset-bottom,0px)]"
            >
                <div className="mx-auto max-w-5xl md:max-w-[740px] grid grid-cols-3">
                    <button
                        type="button"
                        onClick={() => navigate('/profile')}
                        className={`h-[56px] md:h-[66px] flex flex-col items-center justify-center gap-0.5 md:gap-1 text-slate-400 hover:text-slate-700 ${tapClass}`}
                    >
                        <User className="w-[21px] h-[21px] md:w-6 md:h-6" />
                        <span className="text-[11px] md:text-[13px] font-medium">{isTh ? 'โปรไฟล์' : 'Profile'}</span>
                    </button>
                    <button
                        type="button"
                        aria-current="page"
                        className={`h-[56px] md:h-[66px] flex flex-col items-center justify-center gap-0.5 md:gap-1 text-blue-600 ${tapClass}`}
                    >
                        <HomeIcon className="w-[21px] h-[21px] md:w-6 md:h-6" />
                        <span className="text-[11px] md:text-[13px] font-semibold">{isTh ? 'หน้าหลัก' : 'Home'}</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => navigate('/settings')}
                        className={`h-[56px] md:h-[66px] flex flex-col items-center justify-center gap-0.5 md:gap-1 text-slate-400 hover:text-slate-700 ${tapClass}`}
                    >
                        <Settings className="w-[21px] h-[21px] md:w-6 md:h-6" />
                        <span className="text-[11px] md:text-[13px] font-medium">{isTh ? 'ตั้งค่า' : 'Settings'}</span>
                    </button>
                </div>
            </nav>
        </div>
    );
};

export default Home;
