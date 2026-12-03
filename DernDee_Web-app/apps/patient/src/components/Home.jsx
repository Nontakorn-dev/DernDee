import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useUserAuth } from '@shared/context/UserAuthContext.jsx';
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
    Heart,
    Activity,
} from 'lucide-react';
import stepdeeLogo from '@shared/assets/images/stepdee-logo.png';
import doctorImageSrc from '@shared/assets/images/doctor.png';

const tapClass =
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2';

const Avatar = ({ src, name, initials }) => (
    <div className="w-16 h-16 sm:w-[76px] sm:h-[76px] text-xl sm:text-2xl ring-4 ring-white rounded-full overflow-hidden bg-sky-200 text-sky-900 font-bold flex items-center justify-center shrink-0 shadow-sm">
        {src ? <img src={src} alt={name} className="w-full h-full object-cover" /> : initials}
    </div>
);

const Home = () => {
    const { logOut, profile, refreshProfile, user } = useUserAuth();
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

    const displayName = profile?.full_name || user?.displayName || 'ผู้ใช้';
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
                <div className="flex flex-col items-center gap-4">
                    <div className="w-12 h-12 border-4 border-sky-200 border-t-sky-600 rounded-full animate-spin" />
                    <p className="text-lg font-semibold text-slate-700">กำลังโหลดหน้าหลัก...</p>
                </div>
            </div>
        );
    }

    const quickActions = [
        {
            key: 'sensor',
            title: 'เชื่อมเซนเซอร์',
            subtitle: isConnected
                ? `เชื่อมต่อแล้ว ${connectedCount} ตัว`
                : 'แตะเพื่อเชื่อมต่อ',
            icon: Bluetooth,
            iconWrap: 'bg-sky-500 text-white',
            card: 'bg-sky-50 border-sky-200 hover:border-sky-400 hover:bg-sky-100/80',
            titleColor: 'text-sky-950',
            subColor: isConnected ? 'text-emerald-700 font-semibold' : 'text-slate-600',
            onClick: () => navigate('/device-connection'),
            connected: isConnected,
        },
        {
            key: 'history',
            title: 'ประวัติการฝึก',
            subtitle: 'ดูผลการฝึกย้อนหลัง',
            icon: Clock,
            iconWrap: 'bg-emerald-500 text-white',
            card: 'bg-emerald-50 border-emerald-200 hover:border-emerald-400 hover:bg-emerald-100/80',
            titleColor: 'text-emerald-950',
            subColor: 'text-slate-600',
            onClick: () => navigate('/history'),
        },
        {
            key: 'analysis',
            title: 'ผลวิเคราะห์เดิน',
            subtitle: 'สรุปการเดินล่าสุด',
            icon: TrendingUp,
            iconWrap: 'bg-violet-500 text-white',
            card: 'bg-violet-50 border-violet-200 hover:border-violet-400 hover:bg-violet-100/80',
            titleColor: 'text-violet-950',
            subColor: 'text-slate-600',
            onClick: () => navigate('/walk-summary'),
        },
        {
            key: 'telemedicine',
            title: 'ปรึกษาแพทย์',
            subtitle: 'พูดคุยกับนักกายภาพ',
            icon: Video,
            iconWrap: 'bg-orange-500 text-white',
            card: 'bg-orange-50 border-orange-200 hover:border-orange-400 hover:bg-orange-100/80',
            titleColor: 'text-orange-950',
            subColor: 'text-slate-600',
            onClick: () => navigate('/telemedicine'),
        },
    ];

    return (
        <div className="stepd-page flex flex-col">
            <header className="stepd-topbar px-4 sm:px-6">
                <div className="mx-auto max-w-6xl flex items-center justify-between gap-3">
                    <img src={stepdeeLogo} alt="StepDee" className="h-10 sm:h-11 object-contain" />
                    <button
                        type="button"
                        className={`relative w-12 h-12 rounded-full bg-sky-50 border border-sky-100 text-sky-700 flex items-center justify-center ${tapClass}`}
                        aria-label="การแจ้งเตือน"
                    >
                        <Bell className="w-6 h-6" />
                        <span className="absolute top-2.5 right-2.5 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-white" />
                    </button>
                </div>
            </header>

            <main className="flex-1 mx-auto w-full max-w-6xl px-4 sm:px-6 pt-4 sm:pt-6 pb-28 space-y-4 sm:space-y-5">
                {/* Profile & Daily Walk Row */}
                <section className="grid gap-4 lg:grid-cols-2">
                    <article className="rounded-[28px] border-2 border-sky-200 bg-sky-50 shadow-[0_8px_24px_rgba(14,165,233,0.10)] p-4 sm:p-6">
                        <div className="flex items-center gap-3.5 sm:gap-4">
                            <Avatar src={avatarUrl} name={displayName} initials={initials} />
                            <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium text-sky-700">สวัสดีคุณ</p>
                                <h1 className="text-xl sm:text-2xl font-bold tracking-tight truncate text-sky-950 leading-tight">
                                    {displayName}
                                </h1>
                            </div>
                            <button
                                type="button"
                                onClick={handleLogout}
                                className={`shrink-0 inline-flex items-center justify-center gap-1.5 min-h-[46px] px-3.5 sm:px-4 rounded-full border-2 border-sky-400 text-sky-800 font-bold text-sm sm:text-base bg-white hover:bg-sky-100 whitespace-nowrap ${tapClass}`}
                            >
                                <LogOut className="w-4 h-4" />
                                ออก
                            </button>
                        </div>
                    </article>

                    <article className="rounded-[28px] border-2 border-emerald-200 bg-emerald-50 shadow-[0_8px_24px_rgba(16,185,129,0.12)] p-5 sm:p-6 flex flex-col justify-center">
                        <div className="flex items-center gap-3.5">
                            <div className="w-13 h-13 p-3 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0 shadow-sm">
                                <Footprints className="w-6 h-6" aria-hidden="true" />
                            </div>
                            <div className="min-w-0 flex-1">
                                <p className="text-base font-semibold text-emerald-800">ก้าวเดินวันนี้</p>
                                <p className="text-2xl sm:text-3xl font-extrabold tabular-nums leading-tight text-emerald-950">
                                    {stepsProgress.current.toLocaleString()}
                                    <span className="text-lg sm:text-xl text-emerald-700/75 font-semibold"> / {stepsProgress.target.toLocaleString()} ก้าว</span>
                                </p>
                            </div>
                        </div>
                        <div
                            className="mt-4 h-3.5 rounded-full bg-emerald-200/90 overflow-hidden"
                            role="progressbar"
                            aria-valuenow={stepsProgress.current}
                            aria-valuemin={0}
                            aria-valuemax={stepsProgress.target}
                            aria-label="ก้าวเดินวันนี้"
                        >
                            <div
                                className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                                style={{ width: `${Math.max(stepsPercentage, stepsProgress.current > 0 ? 3 : 0)}%` }}
                            />
                        </div>
                    </article>
                </section>

                {/* Hero Therapy Banner */}
                <section className="relative overflow-hidden rounded-[28px] sm:rounded-[32px] min-h-[192px] sm:min-h-[236px] bg-gradient-to-r from-[#2563EB] via-[#38BDF8] to-[#2DD4BF] shadow-[0_14px_36px_rgba(37,99,235,0.24)] flex items-center">
                    <Activity className="hidden sm:block absolute right-24 top-6 w-24 h-24 text-white/15" aria-hidden="true" />
                    <Heart className="hidden sm:block absolute right-8 top-16 w-16 h-16 text-white/10" aria-hidden="true" />
                    <Footprints className="hidden sm:block absolute right-36 bottom-8 w-20 h-20 text-white/10" aria-hidden="true" />

                    <div className="relative z-10 w-full p-5 sm:p-8 pr-[38%] sm:pr-8 sm:max-w-[58%] text-left">
                        <h2 className="text-white text-[28px] sm:text-4xl md:text-5xl font-extrabold tracking-tight leading-tight drop-shadow-sm">
                            กายภาพบำบัด
                        </h2>
                        <p className="text-white/95 text-base sm:text-xl font-medium mt-1.5 leading-snug">
                            ฝึกเดินและบริหารกล้ามเนื้อ
                        </p>
                        <button
                            type="button"
                            className={`mt-4 sm:mt-6 inline-flex items-center justify-center gap-2.5 min-h-[54px] px-6 sm:px-7 rounded-full bg-white text-sky-700 font-extrabold text-lg sm:text-xl shadow-md hover:bg-sky-50 active:scale-[0.98] transition-all ${tapClass}`}
                            onClick={() => navigate('/therapy')}
                        >
                            <Play className="w-5 h-5 fill-current" aria-hidden="true" />
                            เริ่มฝึกเลย
                        </button>
                    </div>
                    {heroImage ? (
                        <img
                            src={heroImage}
                            alt=""
                            className="absolute right-[-8px] bottom-[-18px] h-[96%] max-h-[185px] sm:h-[108%] sm:max-h-[280px] w-auto object-contain object-bottom pointer-events-none select-none drop-shadow-lg"
                            onError={() => setHeroImage(null)}
                        />
                    ) : null}
                </section>

                {/* Color-coded Quick Action Grid */}
                <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
                    {quickActions.map((action) => {
                        const Icon = action.icon;
                        return (
                            <button
                                key={action.key}
                                type="button"
                                onClick={action.onClick}
                                className={`rounded-[28px] border-2 shadow-[0_8px_20px_rgba(15,23,42,0.06)] ${action.card} ${tapClass} min-h-[164px] p-5 text-left flex flex-col items-start justify-between gap-3.5 active:scale-[0.98] transition-all`}
                            >
                                <div className={`relative w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm ${action.iconWrap}`}>
                                    <Icon className="w-7 h-7" aria-hidden="true" />
                                    {action.connected ? (
                                        <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-emerald-400 ring-2 ring-white" />
                                    ) : null}
                                </div>
                                <div>
                                    <p className={`text-lg sm:text-xl font-bold leading-snug ${action.titleColor}`}>{action.title}</p>
                                    <p className={`text-sm sm:text-base mt-1 leading-snug ${action.subColor}`}>
                                        {action.subtitle}
                                    </p>
                                </div>
                            </button>
                        );
                    })}
                </section>
            </main>

            {/* Fixed Bottom Navigation */}
            <nav
                aria-label="เมนูหลัก"
                className="fixed inset-x-0 bottom-0 z-30 bg-white/95 backdrop-blur-md border-t border-sky-200/80 shadow-[0_-4px_20px_rgba(15,41,66,0.06)] pb-[env(safe-area-inset-bottom,0px)]"
            >
                <div className="mx-auto max-w-6xl grid grid-cols-3">
                    <button
                        type="button"
                        onClick={() => navigate('/profile')}
                        className={`min-h-[70px] flex flex-col items-center justify-center gap-1 text-slate-500 hover:text-sky-700 ${tapClass}`}
                    >
                        <User className="w-6 h-6" />
                        <span className="text-sm font-semibold">โปรไฟล์</span>
                    </button>
                    <button
                        type="button"
                        aria-current="page"
                        className={`min-h-[70px] flex flex-col items-center justify-center gap-1 text-sky-600 ${tapClass}`}
                    >
                        <HomeIcon className="w-6 h-6" />
                        <span className="text-sm font-bold">หน้าหลัก</span>
                        <span className="w-7 h-1 rounded-full bg-sky-500" />
                    </button>
                    <button
                        type="button"
                        onClick={() => navigate('/settings')}
                        className={`min-h-[70px] flex flex-col items-center justify-center gap-1 text-slate-500 hover:text-sky-700 ${tapClass}`}
                    >
                        <Settings className="w-6 h-6" />
                        <span className="text-sm font-semibold">ตั้งค่า</span>
                    </button>
                </div>
            </nav>
        </div>
    );
};

export default Home;
