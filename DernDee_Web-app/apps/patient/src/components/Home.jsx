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
    LogOut,
    Play,
    Footprints,
} from 'lucide-react';
import stepdeeLogo from '@shared/assets/images/stepdee-logo.png';
import doctorImageSrc from '@shared/assets/images/doctor.png';

const tapClass =
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B7280] focus-visible:ring-offset-2';

const Avatar = ({ src, name, initials }) => (
    <div className="w-12 h-12 sm:w-14 sm:h-14 text-base sm:text-lg ring-2 ring-[#DCE8F0] rounded-full overflow-hidden bg-[#E6F3F5] text-[#0B7280] font-semibold flex items-center justify-center shrink-0">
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

    const displayName = profile?.full_name || user?.displayName || 'ผู้รับการฟื้นฟู';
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
            <div className="min-h-screen bg-[#F4F8FB] flex items-center justify-center">
                <div className="flex flex-col items-center gap-3">
                    <div className="w-9 h-9 border-[3px] border-[#CFE3EA] border-t-[#0B7280] rounded-full animate-spin" />
                    <p className="text-sm font-medium text-[#4A6572]">กำลังโหลด…</p>
                </div>
            </div>
        );
    }

    const quickActions = [
        {
            title: 'เซนเซอร์',
            sub: isConnected ? `เชื่อมต่อแล้ว ${connectedCount} ตัว` : 'ยังไม่เชื่อมต่อ',
            icon: Bluetooth,
            iconWrap: isConnected ? 'bg-[#E6F6EF] text-[#147A55]' : 'bg-[#E7F2F8] text-[#0F6CBD]',
            onClick: () => navigate('/device-connection'),
            connected: isConnected,
        },
        {
            title: 'ประวัติการฝึก',
            sub: 'บันทึกย้อนหลัง',
            icon: Clock,
            iconWrap: 'bg-[#E6F4F4] text-[#0B7280]',
            onClick: () => navigate('/history'),
        },
        {
            title: 'ผลวิเคราะห์',
            sub: 'สรุปการเดิน',
            icon: TrendingUp,
            iconWrap: 'bg-[#EEF2FB] text-[#2F5EC4]',
            onClick: () => navigate('/walk-summary'),
        },
        {
            title: 'ปรึกษาแพทย์',
            sub: 'แชทและนัดหมาย',
            icon: Video,
            iconWrap: 'bg-[#FEF3E7] text-[#C26A18]',
            onClick: () => navigate('/telemedicine'),
        },
    ];

    return (
        <div className="min-h-screen bg-[#F4F8FB] text-[#0F2B3A] flex flex-col">
            <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-[#E1ECF2]">
                <div className="mx-auto max-w-5xl px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
                    <img src={stepdeeLogo} alt="StepDee" className="h-8 object-contain" />
                    <button
                        type="button"
                        onClick={handleLogout}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#DCE7F0] bg-[#F8FBFD] text-xs font-medium text-[#4A6572] hover:text-[#0F2B3A] ${tapClass}`}
                    >
                        <LogOut className="w-3.5 h-3.5" />
                        ออก
                    </button>
                </div>
            </header>

            <main className="flex-1 mx-auto w-full max-w-5xl px-4 sm:px-6 py-4 sm:py-6 pb-28 space-y-4">
                {/* Patient Summary + Daily Step Progress */}
                <section className="grid gap-3 sm:grid-cols-2">
                    <article className="rounded-2xl border border-[#DCE8F0] bg-white px-4 py-3.5 shadow-[0_2px_10px_rgba(15,43,58,0.04)] flex items-center gap-3.5">
                        <Avatar src={avatarUrl} name={displayName} initials={initials} />
                        <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium text-[#5B7582]">สวัสดี</p>
                            <h1 className="text-lg sm:text-xl font-semibold tracking-tight truncate text-[#0F2B3A]">
                                {displayName}
                            </h1>
                        </div>
                    </article>

                    <article className="rounded-2xl border border-[#DCE8F0] bg-white px-4 py-3.5 shadow-[0_2px_10px_rgba(15,43,58,0.04)] flex flex-col justify-center">
                        <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5">
                                <div className="w-9 h-9 rounded-xl bg-[#E6F6EF] text-[#147A55] flex items-center justify-center shrink-0">
                                    <Footprints className="w-4 h-4" aria-hidden="true" />
                                </div>
                                <span className="text-sm font-medium text-[#4A6572]">ก้าววันนี้</span>
                            </div>
                            <p className="text-lg font-semibold tabular-nums text-[#0F2B3A]">
                                {stepsProgress.current}
                                <span className="text-sm font-normal text-[#6C8490]"> / {stepsProgress.target}</span>
                            </p>
                        </div>
                        <div
                            className="mt-3 h-2 rounded-full bg-[#E6EFF4] overflow-hidden"
                            role="progressbar"
                            aria-valuenow={stepsProgress.current}
                            aria-valuemin={0}
                            aria-valuemax={stepsProgress.target}
                            aria-label="ก้าวเดินวันนี้"
                        >
                            <div
                                className="h-full rounded-full bg-[#159A6E] transition-all duration-500"
                                style={{ width: `${Math.max(stepsPercentage, stepsProgress.current > 0 ? 3 : 0)}%` }}
                            />
                        </div>
                    </article>
                </section>

                {/* Clinical Primary Therapy Action */}
                <section className="relative overflow-hidden rounded-3xl min-h-[164px] sm:min-h-[200px] bg-gradient-to-br from-[#0B7280] via-[#0E8391] to-[#149A9A] shadow-[0_10px_28px_rgba(11,114,128,0.20)] flex items-center">
                    <div className="relative z-10 w-full p-5 sm:p-7 pr-[38%] sm:pr-8 sm:max-w-[58%] text-left">
                        <p className="text-xs font-medium uppercase tracking-wider text-white/80">
                            โปรแกรมฟื้นฟู
                        </p>
                        <h2 className="text-white text-2xl sm:text-3xl font-bold tracking-tight mt-1">
                            เริ่มฝึกกายภาพ
                        </h2>
                        <p className="text-white/85 text-xs sm:text-sm font-normal mt-1">
                            เดินอิสระ · เกมฝึกกล้ามเนื้อ
                        </p>
                        <button
                            type="button"
                            className={`mt-4 inline-flex items-center justify-center gap-2 min-h-11 px-5 rounded-full bg-white text-[#0B7280] font-semibold text-sm sm:text-base shadow-sm hover:bg-[#F0F9FA] ${tapClass}`}
                            onClick={() => navigate('/therapy')}
                        >
                            <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                            เริ่มฝึก
                        </button>
                    </div>
                    {heroImage ? (
                        <img
                            src={heroImage}
                            alt=""
                            className="absolute right-[-4px] bottom-[-14px] h-[94%] max-h-[162px] sm:h-[104%] sm:max-h-[220px] w-auto object-contain object-bottom pointer-events-none select-none opacity-95"
                            onError={() => setHeroImage(null)}
                        />
                    ) : null}
                </section>

                {/* 4 Clean Medical Feature Tiles */}
                <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    {quickActions.map((action) => {
                        const Icon = action.icon;
                        return (
                            <button
                                key={action.title}
                                type="button"
                                onClick={action.onClick}
                                className={`rounded-2xl border border-[#DCE8F0] bg-white hover:border-[#0B7280]/40 shadow-[0_2px_10px_rgba(15,43,58,0.04)] ${tapClass} min-h-[124px] p-4 text-left flex flex-col items-start justify-between gap-3 active:scale-[0.99] transition-all`}
                            >
                                <div className={`relative w-11 h-11 rounded-xl flex items-center justify-center ${action.iconWrap}`}>
                                    <Icon className="w-5 h-5" aria-hidden="true" />
                                    {action.connected ? (
                                        <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-[#159A6E] ring-2 ring-white" />
                                    ) : null}
                                </div>
                                <div>
                                    <p className="text-[15px] font-semibold leading-tight text-[#0F2B3A]">
                                        {action.title}
                                    </p>
                                    <p className="text-xs text-[#5B7582] mt-1 leading-snug">
                                        {action.sub}
                                    </p>
                                </div>
                            </button>
                        );
                    })}
                </section>
            </main>

            {/* Fixed Bottom Navigation with Safe Area */}
            <nav className="fixed bottom-0 left-0 right-0 z-20 bg-white/95 backdrop-blur-md border-t border-[#E1ECF2] pb-[env(safe-area-inset-bottom,0px)]">
                <div className="mx-auto max-w-5xl grid grid-cols-3">
                    <button
                        type="button"
                        onClick={() => navigate('/profile')}
                        className={`min-h-[60px] flex flex-col items-center justify-center gap-0.5 text-[#7A919E] hover:text-[#0F2B3A] ${tapClass}`}
                    >
                        <User className="w-5 h-5" />
                        <span className="text-[11px] font-medium">โปรไฟล์</span>
                    </button>
                    <button
                        type="button"
                        aria-current="page"
                        className={`min-h-[60px] flex flex-col items-center justify-center gap-0.5 text-[#0B7280] ${tapClass}`}
                    >
                        <HomeIcon className="w-5 h-5" />
                        <span className="text-[11px] font-semibold">หน้าหลัก</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => navigate('/settings')}
                        className={`min-h-[60px] flex flex-col items-center justify-center gap-0.5 text-[#7A919E] hover:text-[#0F2B3A] ${tapClass}`}
                    >
                        <Settings className="w-5 h-5" />
                        <span className="text-[11px] font-medium">ตั้งค่า</span>
                    </button>
                </div>
            </nav>
        </div>
    );
};

export default Home;
