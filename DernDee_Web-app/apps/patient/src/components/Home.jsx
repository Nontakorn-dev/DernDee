import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useUserAuth } from '@shared/context/UserAuthContext.jsx';
import { useAppLanguage } from '@shared/hooks/useAppLanguage.js';
import { fetchPatientDailyProgress } from '@shared/services/sessionService.js';
import { useSensorSummary } from '@shared/hooks/useSensorSummary.js';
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
} from 'lucide-react';
import stepdeeLogo from '@shared/assets/images/stepdee-logo.png';
import doctorImageSrc from '@shared/assets/images/doctor.png';

const tapClass =
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2';

const Avatar = ({ src, name, initials, size = 'md' }) => {
    const dim = size === 'sm' ? 'w-9 h-9 text-xs' : 'w-12 h-12 text-base';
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
    const stepsPercentage = Math.min((stepsProgress.current / Math.max(stepsProgress.target, 1)) * 100, 100);
    const remainingSteps = Math.max(0, stepsProgress.target - stepsProgress.current);
    const isConnected = connectedCount > 0;
    const ringRadius = 26;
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
            {/* Responsive Top Bar: compact on phones, full desktop/iPad nav on md+ */}
            <header className="stepd-topbar px-4 sm:px-6 lg:px-8">
                <div className="mx-auto max-w-6xl flex items-center justify-between gap-4">
                    <img src={stepdeeLogo} alt="StepDee" className="h-8 sm:h-9 object-contain" />

                    {/* Desktop / iPad Landscape Navigation */}
                    <nav aria-label={isTh ? 'เมนูหลัก' : 'Main Navigation'} className="hidden md:flex items-center gap-1 rounded-full bg-slate-100/90 p-1">
                        <button
                            type="button"
                            aria-current="page"
                            className={`h-9 px-4 rounded-full bg-white text-blue-600 text-sm font-semibold shadow-sm ${tapClass}`}
                        >
                            {isTh ? 'หน้าหลัก' : 'Home'}
                        </button>
                        <button
                            type="button"
                            onClick={() => navigate('/therapy')}
                            className={`h-9 px-4 rounded-full text-slate-600 hover:text-slate-900 text-sm font-medium transition-colors ${tapClass}`}
                        >
                            {isTh ? 'กายภาพบำบัด' : 'Therapy'}
                        </button>
                        <button
                            type="button"
                            onClick={() => navigate('/profile')}
                            className={`h-9 px-4 rounded-full text-slate-600 hover:text-slate-900 text-sm font-medium transition-colors ${tapClass}`}
                        >
                            {isTh ? 'โปรไฟล์' : 'Profile'}
                        </button>
                        <button
                            type="button"
                            onClick={() => navigate('/settings')}
                            className={`h-9 px-4 rounded-full text-slate-600 hover:text-slate-900 text-sm font-medium transition-colors ${tapClass}`}
                        >
                            {isTh ? 'ตั้งค่า' : 'Settings'}
                        </button>
                    </nav>

                    <div className="flex items-center gap-2">
                        {/* Compact profile pill on md+ */}
                        <button
                            type="button"
                            onClick={() => navigate('/profile')}
                            className={`hidden md:inline-flex items-center gap-2.5 pl-1.5 pr-3.5 py-1 rounded-full bg-slate-100/80 hover:bg-slate-200/70 transition-colors ${tapClass}`}
                        >
                            <Avatar src={avatarUrl} name={displayName} initials={initials} size="sm" />
                            <span className="text-sm font-semibold text-slate-800 max-w-[140px] truncate">{displayName}</span>
                        </button>

                        {!isKiosk && (
                            <button
                                type="button"
                                onClick={handleLogout}
                                className={`hidden md:inline-flex items-center justify-center w-9 h-9 rounded-full text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors ${tapClass}`}
                                aria-label={isTh ? 'ออกจากระบบ' : 'Sign Out'}
                                title={isTh ? 'ออกจากระบบ' : 'Sign Out'}
                            >
                                <LogOut className="w-[18px] h-[18px]" />
                            </button>
                        )}

                        <button
                            type="button"
                            className={`relative w-10 h-10 rounded-full text-slate-600 hover:bg-slate-100/80 flex items-center justify-center transition-colors ${tapClass}`}
                            aria-label={isTh ? 'การแจ้งเตือน' : 'Notifications'}
                        >
                            <Bell className="w-[21px] h-[21px]" />
                            <span className="absolute top-2 right-2.5 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-white" />
                        </button>
                    </div>
                </div>
            </header>

            <main className="flex-1 flex flex-col md:justify-center mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 pt-4 pb-24 md:py-7 lg:py-8">
                {/* Phone-only compact greeting card */}
                <article className="md:hidden rounded-[22px] bg-white/95 ring-1 ring-slate-900/[0.04] shadow-[0_2px_12px_rgba(15,41,66,0.05)] px-4 py-3.5 mb-3.5 flex items-center gap-3.5">
                    <Avatar src={avatarUrl} name={displayName} initials={initials} />
                    <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-slate-500">
                            {isTh ? 'สวัสดีคุณ' : 'Welcome back'}
                        </p>
                        <h1 className="text-lg font-bold tracking-tight truncate text-slate-900">
                            {displayName}
                        </h1>
                    </div>
                    {!isKiosk && (
                        <button
                            type="button"
                            onClick={handleLogout}
                            className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-medium text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors ${tapClass}`}
                        >
                            <LogOut className="w-4 h-4" />
                            {isTh ? 'ออก' : 'Sign Out'}
                        </button>
                    )}
                </article>

                {/* iPad Landscape / MacBook / TV greeting header */}
                <div className="hidden md:flex items-end justify-between mb-5">
                    <div>
                        <p className="text-sm font-medium text-slate-500">
                            {isTh ? 'สวัสดีคุณ' : 'Welcome back'}
                        </p>
                        <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900">
                            {displayName}
                        </h1>
                    </div>
                    <button
                        type="button"
                        onClick={() => navigate('/device-connection')}
                        className={`inline-flex items-center gap-2 h-10 px-4 rounded-full bg-white/90 ring-1 ring-slate-900/[0.06] shadow-sm text-sm font-semibold transition-colors hover:bg-white ${isConnected ? 'text-emerald-700' : 'text-slate-600'} ${tapClass}`}
                    >
                        <span className={`w-2.5 h-2.5 rounded-full ${isConnected ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                        {isConnected
                            ? (isTh ? `เซนเซอร์พร้อม ${connectedCount} ตัว` : `${connectedCount} sensor ready`)
                            : (isTh ? 'ยังไม่ได้เชื่อมเซนเซอร์' : 'No sensor connected')}
                        <ChevronRight className="w-4 h-4 text-slate-400" />
                    </button>
                </div>

                {/* Responsive Bento Grid: stacked on phones, balanced 12-col split on iPad/MacBook/TV */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 sm:gap-4 lg:gap-5 items-stretch">
                    {/* Hero Therapy Card (Left 7 cols on md+) */}
                    <section className="md:col-span-7 relative overflow-hidden rounded-[26px] md:rounded-[30px] min-h-[176px] sm:min-h-[212px] md:min-h-[390px] xl:min-h-[430px] bg-gradient-to-br from-[#2563EB] via-[#329CF5] to-[#22C1B4] shadow-[0_14px_34px_rgba(37,99,235,0.22)] flex items-center md:items-end">
                        <div className="relative z-10 w-full p-5 sm:p-7 md:p-8 lg:p-9 pr-[38%] sm:pr-[42%] md:pr-[44%] text-left flex flex-col justify-between md:h-full">
                            <div>
                                <span className="hidden md:inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 text-white text-xs font-semibold backdrop-blur-sm mb-4">
                                    <span className={`w-2 h-2 rounded-full ${isConnected ? 'bg-emerald-300' : 'bg-white/70'}`} />
                                    {isConnected
                                        ? (isTh ? `พร้อมฝึก · เซนเซอร์ ${connectedCount} ตัว` : `Ready · ${connectedCount} sensor`)
                                        : (isTh ? 'กายภาพบำบัดประจำวัน' : 'Daily Rehabilitation')}
                                </span>
                                <h2 className="text-white text-[24px] sm:text-3xl md:text-4xl lg:text-[42px] font-bold tracking-tight leading-[1.12]">
                                    {isTh ? 'กายภาพบำบัด' : 'Therapy'}
                                </h2>
                                <p className="text-white/90 text-sm sm:text-base lg:text-lg mt-1.5 md:mt-2.5 leading-snug max-w-[26ch]">
                                    {isTh ? 'ฝึกเดินและบริหารกล้ามเนื้อ 9 ท่า พร้อมโค้ชแนะนำแบบเรียลไทม์' : 'Guided walking & 9 interactive muscle exercises with live feedback'}
                                </p>
                            </div>

                            <div className="mt-4 md:mt-8 flex flex-wrap items-center gap-2.5">
                                <button
                                    type="button"
                                    className={`inline-flex items-center justify-center gap-2 h-11 md:h-12 px-5 md:px-7 rounded-full bg-white text-blue-700 font-semibold text-[15px] md:text-base shadow-md hover:bg-sky-50 active:scale-[0.98] transition-all ${tapClass}`}
                                    onClick={() => navigate('/therapy')}
                                >
                                    <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                                    {isTh ? 'เริ่มฝึกเลย' : 'Start Therapy'}
                                </button>
                                <button
                                    type="button"
                                    className={`hidden sm:inline-flex items-center justify-center gap-1.5 h-11 md:h-12 px-5 rounded-full bg-white/18 hover:bg-white/25 text-white font-medium text-sm md:text-[15px] backdrop-blur-sm transition-all ${tapClass}`}
                                    onClick={() => navigate('/walk-session')}
                                >
                                    <Footprints className="w-4 h-4" />
                                    {isTh ? 'เดินอิสระ' : 'Free Walk'}
                                </button>
                            </div>
                        </div>

                        {heroImage ? (
                            <img
                                src={heroImage}
                                alt=""
                                className="absolute right-[-6px] md:right-2 lg:right-4 bottom-[-14px] md:bottom-[-18px] h-[94%] max-h-[168px] sm:h-[104%] sm:max-h-[244px] md:h-[88%] md:max-h-[340px] lg:h-[92%] lg:max-h-[385px] w-auto object-contain object-bottom pointer-events-none select-none drop-shadow-lg"
                                onError={() => setHeroImage(null)}
                            />
                        ) : null}
                    </section>

                    {/* Right Column (Right 5 cols on md+): Today's Walk + 2x2 Quick Actions */}
                    <div className="md:col-span-5 flex flex-col gap-3.5 sm:gap-4">
                        {/* Today's Walk Summary Card */}
                        <article className="rounded-[22px] md:rounded-[26px] bg-white/95 ring-1 ring-slate-900/[0.04] shadow-[0_2px_12px_rgba(15,41,66,0.05)] p-4 sm:p-5 flex items-center gap-4">
                            <div className="relative w-16 h-16 shrink-0 flex items-center justify-center">
                                <svg className="w-16 h-16 -rotate-90" viewBox="0 0 64 64" aria-hidden="true">
                                    <circle cx="32" cy="32" r={ringRadius} fill="none" stroke="#e2e8f0" strokeWidth="6" />
                                    <circle
                                        cx="32"
                                        cy="32"
                                        r={ringRadius}
                                        fill="none"
                                        stroke="#10b981"
                                        strokeWidth="6"
                                        strokeLinecap="round"
                                        strokeDasharray={ringCircumference}
                                        strokeDashoffset={ringOffset}
                                        className="transition-all duration-500"
                                    />
                                </svg>
                                <span className="absolute text-xs font-bold tabular-nums text-emerald-700">
                                    {Math.round(stepsPercentage)}%
                                </span>
                            </div>

                            <div className="min-w-0 flex-1">
                                <p className="text-xs font-medium text-slate-500">
                                    {isTh ? 'ก้าวเดินวันนี้' : 'Today’s Walk'}
                                </p>
                                <p className="text-2xl font-bold tabular-nums leading-tight text-slate-900 mt-0.5">
                                    {stepsProgress.current.toLocaleString()}
                                    <span className="text-sm font-medium text-slate-400">
                                        {' '}/ {stepsProgress.target.toLocaleString()} {isTh ? 'ก้าว' : 'steps'}
                                    </span>
                                </p>
                                <p className="text-xs text-slate-500 mt-1">
                                    {remainingSteps > 0
                                        ? (isTh ? `อีก ${remainingSteps.toLocaleString()} ก้าวจะถึงเป้าหมาย` : `${remainingSteps.toLocaleString()} steps to daily goal`)
                                        : (isTh ? 'ครบเป้าหมายวันนี้แล้ว!' : 'Daily goal reached!')}
                                </p>
                            </div>
                        </article>

                        {/* 2x2 Quick Action Cards */}
                        <section className="flex-1 grid grid-cols-2 gap-3 sm:gap-3.5">
                            {quickActions.map((action) => {
                                const Icon = action.icon;
                                return (
                                    <button
                                        key={action.key}
                                        type="button"
                                        onClick={action.onClick}
                                        className={`rounded-[22px] md:rounded-[24px] bg-white/95 hover:bg-white ring-1 ring-slate-900/[0.04] shadow-[0_2px_12px_rgba(15,41,66,0.05)] hover:shadow-[0_6px_20px_rgba(15,41,66,0.08)] ${tapClass} min-h-[124px] md:min-h-[132px] p-4 sm:p-5 text-left flex flex-col items-start justify-between gap-3 active:scale-[0.98] transition-all`}
                                    >
                                        <div className={`relative w-11 h-11 rounded-2xl flex items-center justify-center ${action.iconWrap}`}>
                                            <Icon className="w-[22px] h-[22px]" aria-hidden="true" />
                                            {action.connected ? (
                                                <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white" />
                                            ) : null}
                                        </div>
                                        <div>
                                            <p className="text-[16px] font-semibold leading-snug text-slate-900">{action.title}</p>
                                            <p className={`text-[13px] mt-0.5 leading-snug ${action.subColor}`}>
                                                {action.subtitle}
                                            </p>
                                        </div>
                                    </button>
                                );
                            })}
                        </section>
                    </div>
                </div>
            </main>

            {/* Phone-only Bottom Tab Bar (hidden on iPad landscape / MacBook / TV) */}
            <nav
                aria-label={isTh ? 'เมนูหลัก' : 'Main Navigation'}
                className="md:hidden fixed inset-x-0 bottom-0 z-30 bg-white/88 backdrop-blur-xl border-t border-slate-900/[0.06] pb-[env(safe-area-inset-bottom,0px)]"
            >
                <div className="mx-auto max-w-5xl grid grid-cols-3">
                    <button
                        type="button"
                        onClick={() => navigate('/profile')}
                        className={`h-[56px] flex flex-col items-center justify-center gap-0.5 text-slate-400 hover:text-slate-700 ${tapClass}`}
                    >
                        <User className="w-[21px] h-[21px]" />
                        <span className="text-[11px] font-medium">{isTh ? 'โปรไฟล์' : 'Profile'}</span>
                    </button>
                    <button
                        type="button"
                        aria-current="page"
                        className={`h-[56px] flex flex-col items-center justify-center gap-0.5 text-blue-600 ${tapClass}`}
                    >
                        <HomeIcon className="w-[21px] h-[21px]" />
                        <span className="text-[11px] font-semibold">{isTh ? 'หน้าหลัก' : 'Home'}</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => navigate('/settings')}
                        className={`h-[56px] flex flex-col items-center justify-center gap-0.5 text-slate-400 hover:text-slate-700 ${tapClass}`}
                    >
                        <Settings className="w-[21px] h-[21px]" />
                        <span className="text-[11px] font-medium">{isTh ? 'ตั้งค่า' : 'Settings'}</span>
                    </button>
                </div>
            </nav>
        </div>
    );
};

export default Home;
