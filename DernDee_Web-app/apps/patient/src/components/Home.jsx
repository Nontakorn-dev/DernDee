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
} from 'lucide-react';
import stepdeeLogo from '@shared/assets/images/stepdee-logo.png';
import doctorImageSrc from '@shared/assets/images/doctor.png';

const tapClass =
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2';

const Avatar = ({ src, name, initials }) => (
    <div className="w-12 h-12 sm:w-14 sm:h-14 text-base sm:text-lg ring-2 ring-white rounded-full overflow-hidden bg-sky-100 text-sky-800 font-semibold flex items-center justify-center shrink-0">
        {src ? <img src={src} alt={name} className="w-full h-full object-cover" /> : initials}
    </div>
);

const Home = () => {
    const { logOut, profile, refreshProfile, user } = useUserAuth();
    const language = useAppLanguage();
    const isTh = language === 'th';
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
    const isConnected = connectedCount > 0;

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
            <header className="stepd-topbar px-4 sm:px-6">
                <div className="mx-auto max-w-5xl flex items-center justify-between gap-3">
                    <img src={stepdeeLogo} alt="StepDee" className="h-8 sm:h-9 object-contain" />
                    <button
                        type="button"
                        className={`relative w-10 h-10 rounded-full text-slate-600 hover:bg-slate-100/80 flex items-center justify-center transition-colors ${tapClass}`}
                        aria-label={isTh ? 'การแจ้งเตือน' : 'Notifications'}
                    >
                        <Bell className="w-[21px] h-[21px]" />
                        <span className="absolute top-2 right-2.5 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-white" />
                    </button>
                </div>
            </header>

            <main className="flex-1 mx-auto w-full max-w-5xl px-4 sm:px-6 pt-4 pb-24 space-y-3.5 sm:space-y-4">
                <section className="grid gap-3.5 lg:grid-cols-2">
                    <article className="rounded-[22px] bg-white/95 ring-1 ring-slate-900/[0.04] shadow-[0_2px_12px_rgba(15,41,66,0.05)] px-4 py-3.5 sm:p-5 flex items-center gap-3.5">
                        <Avatar src={avatarUrl} name={displayName} initials={initials} />
                        <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium text-slate-500">
                                {isTh ? 'สวัสดีคุณ' : 'Welcome back'}
                            </p>
                            <h1 className="text-lg sm:text-xl font-bold tracking-tight truncate text-slate-900">
                                {displayName}
                            </h1>
                        </div>
                        <button
                            type="button"
                            onClick={handleLogout}
                            className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs sm:text-sm font-medium text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors ${tapClass}`}
                        >
                            <LogOut className="w-4 h-4" />
                            {isTh ? 'ออก' : 'Sign Out'}
                        </button>
                    </article>

                    <article className="rounded-[22px] bg-white/95 ring-1 ring-slate-900/[0.04] shadow-[0_2px_12px_rgba(15,41,66,0.05)] px-4 py-3.5 sm:p-5 flex flex-col justify-center">
                        <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                                <Footprints className="w-5 h-5" aria-hidden="true" />
                            </div>
                            <div className="min-w-0 flex-1">
                                <p className="text-xs font-medium text-slate-500">
                                    {isTh ? 'ก้าวเดินวันนี้' : 'Today’s Walk'}
                                </p>
                                <p className="text-xl sm:text-2xl font-bold tabular-nums leading-tight text-slate-900">
                                    {stepsProgress.current.toLocaleString()}
                                    <span className="text-sm sm:text-base font-medium text-slate-400">
                                        {' '}/ {stepsProgress.target.toLocaleString()} {isTh ? 'ก้าว' : 'steps'}
                                    </span>
                                </p>
                            </div>
                            <span className="text-sm font-semibold tabular-nums text-emerald-600">
                                {Math.round(stepsPercentage)}%
                            </span>
                        </div>
                        <div
                            className="mt-3 h-2 rounded-full bg-slate-100 overflow-hidden"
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

                <section className="relative overflow-hidden rounded-[26px] min-h-[168px] sm:min-h-[212px] bg-gradient-to-r from-[#2F7CF6] via-[#34A4F4] to-[#24C3B4] shadow-[0_10px_28px_rgba(37,99,235,0.20)] flex items-center">
                    <div className="relative z-10 w-full p-5 sm:p-7 pr-[38%] sm:pr-8 sm:max-w-[58%] text-left">
                        <h2 className="text-white text-[24px] sm:text-4xl font-bold tracking-tight leading-tight">
                            {isTh ? 'กายภาพบำบัด' : 'Therapy'}
                        </h2>
                        <p className="text-white/90 text-sm sm:text-base mt-1 leading-snug">
                            {isTh ? 'ฝึกเดินและบริหารกล้ามเนื้อ' : 'Walking & muscle rehab'}
                        </p>
                        <button
                            type="button"
                            className={`mt-4 inline-flex items-center justify-center gap-2 h-11 px-5 rounded-full bg-white text-sky-700 font-semibold text-[15px] shadow-sm hover:bg-sky-50 active:scale-[0.98] transition-all ${tapClass}`}
                            onClick={() => navigate('/therapy')}
                        >
                            <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                            {isTh ? 'เริ่มฝึกเลย' : 'Start Therapy'}
                        </button>
                    </div>
                    {heroImage ? (
                        <img
                            src={heroImage}
                            alt=""
                            className="absolute right-[-6px] bottom-[-14px] h-[94%] max-h-[162px] sm:h-[106%] sm:max-h-[248px] w-auto object-contain object-bottom pointer-events-none select-none drop-shadow-md"
                            onError={() => setHeroImage(null)}
                        />
                    ) : null}
                </section>

                <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-3.5">
                    {quickActions.map((action) => {
                        const Icon = action.icon;
                        return (
                            <button
                                key={action.key}
                                type="button"
                                onClick={action.onClick}
                                className={`rounded-[22px] bg-white/95 ring-1 ring-slate-900/[0.04] shadow-[0_2px_12px_rgba(15,41,66,0.05)] ${tapClass} min-h-[126px] p-4 text-left flex flex-col items-start justify-between gap-3 active:scale-[0.98] transition-all`}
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
            </main>

            <nav
                aria-label={isTh ? 'เมนูหลัก' : 'Main Navigation'}
                className="fixed inset-x-0 bottom-0 z-30 bg-white/88 backdrop-blur-xl border-t border-slate-900/[0.06] pb-[env(safe-area-inset-bottom,0px)]"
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
