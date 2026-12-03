import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
    AlertCircle,
    ArrowLeft,
    ArrowRight,
    Battery,
    Bluetooth,
    Loader2,
    Plus,
    Radio,
    RefreshCw,
    Settings,
    Trash2,
    X,
} from 'lucide-react';
import stepdeeLogo from '@shared/assets/images/stepdee-logo.png';
import { getSensorHub } from '@shared/sensor/sensorService.js';
import { ASSIGNABLE_ROLES, ROLE_LABEL_TH } from '@shared/sensor/roles.js';
import { useSensorSummary } from '@shared/hooks/useSensorSummary.js';

const STATE_STYLE = {
    connected: { text: 'เชื่อมต่อแล้ว', className: 'bg-emerald-50 text-emerald-800 border-emerald-300' },
    connecting: { text: 'กำลังเชื่อมต่อ…', className: 'bg-sky-50 text-sky-800 border-sky-300' },
    reconnecting: { text: 'เชื่อมต่อใหม่…', className: 'bg-amber-50 text-amber-800 border-amber-300' },
    idle: { text: 'รอเชื่อมต่อ', className: 'bg-slate-100 text-slate-700 border-slate-300' },
};

const FAULT_TEXT = {
    battery: 'แบตเตอรี่ต่ำ กรุณาชาร์จเซนเซอร์',
    imu: 'เซนเซอร์ขัดข้อง ลองปิดแล้วเปิดใหม่',
};

function SensorCard({ node, onRole, onIdentify, onRemove }) {
    const state = STATE_STYLE[node.state] || STATE_STYLE.idle;
    const connecting = node.state === 'connecting' || node.state === 'reconnecting';
    const isBoxNode = node.transport === 'stepd-box';
    return (
        <div className="bg-white rounded-[28px] border-2 border-sky-200 shadow-[0_8px_24px_rgba(15,41,66,0.07)] p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3 mb-4">
                <div className="min-w-0">
                    <p className="text-xl sm:text-2xl font-bold text-slate-900 truncate">{node.name}</p>
                    <span className={`mt-2 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border-2 text-sm sm:text-base font-bold ${state.className}`}>
                        {connecting && <Loader2 className="w-4 h-4 animate-spin" />}
                        {node.live && !connecting && <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" aria-label="กำลังส่งข้อมูล" />}
                        {state.text}
                    </span>
                </div>
                {!isBoxNode && (
                    <button
                        type="button"
                        onClick={() => onRemove(node.id)}
                        className="w-11 h-11 rounded-2xl bg-rose-50 text-rose-600 hover:bg-rose-100 flex items-center justify-center shrink-0"
                        title="ลบเซนเซอร์"
                        aria-label="ลบเซนเซอร์"
                    >
                        <Trash2 className="w-5 h-5" />
                    </button>
                )}
            </div>

            <label className="block text-base font-semibold text-slate-700 mb-2" htmlFor={`role-${node.id}`}>
                ตำแหน่งที่ติดเซนเซอร์
            </label>
            <select
                id={`role-${node.id}`}
                value={node.role || ''}
                onChange={(event) => onRole(node.id, event.target.value || null)}
                className="w-full min-h-[56px] rounded-2xl border-2 border-sky-200 bg-sky-50/70 px-4 py-3 text-lg font-bold text-slate-900 focus:border-blue-500 focus:outline-none"
            >
                <option value="">— เลือกตำแหน่ง —</option>
                {ASSIGNABLE_ROLES.map((role) => (
                    <option key={role} value={role}>{ROLE_LABEL_TH[role]}</option>
                ))}
            </select>

            <div className="flex flex-wrap items-center gap-3 mt-4 text-base font-semibold text-slate-700">
                {node.battery != null && (
                    <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 ${node.lowBattery ? 'text-rose-600 border-rose-200 bg-rose-50' : ''}`}>
                        <Battery className="w-5 h-5" /> แบต {node.battery}%
                    </span>
                )}
                <button
                    type="button"
                    onClick={() => onIdentify(node.id)}
                    disabled={node.state !== 'connected'}
                    className="ml-auto min-h-[48px] inline-flex items-center gap-2 rounded-2xl border-2 border-sky-200 bg-sky-50 px-4 py-2 text-base font-bold text-sky-800 hover:bg-sky-100 disabled:opacity-40"
                >
                    <Radio className="w-5 h-5" /> กะพริบไฟ
                </button>
            </div>

            {node.fault && (
                <p className="mt-3 flex items-center gap-2 rounded-2xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-base font-semibold text-rose-700">
                    <AlertCircle className="w-5 h-5 flex-shrink-0" /> {FAULT_TEXT[node.fault]}
                </p>
            )}
        </div>
    );
}

const DeviceConnection = () => {
    const navigate = useNavigate();
    const location = useLocation();
    const returnTo = location.state?.returnTo || '/home';
    const hub = getSensorHub();
    const summary = useSensorSummary();
    const support = hub.support();
    const useNativeScanner = hub.canNativeScan();

    const [pairing, setPairing] = useState(false);
    const [error, setError] = useState('');

    // Native Bluetooth scanner modal for iOS / iPadOS app
    const [scanOpen, setScanOpen] = useState(false);
    const [scanning, setScanning] = useState(false);
    const [scanError, setScanError] = useState('');
    const [foundDevices, setFoundDevices] = useState([]);

    const runNativeScan = async () => {
        setScanError('');
        setFoundDevices([]);
        setScanning(true);
        try {
            await hub.startNativeScan({
                allDevices: false,
                onDevice: (dev) => {
                    setFoundDevices((prev) => {
                        const idx = prev.findIndex((d) => d.id === dev.id);
                        if (idx >= 0) {
                            const next = [...prev];
                            next[idx] = dev;
                            return next;
                        }
                        return [...prev, dev];
                    });
                },
            });
        } catch (scanErr) {
            setScanning(false);
            setScanError(String(scanErr?.message || scanErr || 'ค้นหาเซนเซอร์ไม่สำเร็จ ลองอีกครั้ง'));
        }
    };

    const closeNativeScan = async () => {
        setScanOpen(false);
        setScanning(false);
        await hub.stopNativeScan().catch(() => {});
    };

    useEffect(() => () => {
        if (useNativeScanner) hub.stopNativeScan().catch(() => {});
    }, [hub, useNativeScanner]);

    const handleSelectScannedDevice = async (dev) => {
        try {
            await closeNativeScan();
            await hub.connectNativeDevice(dev);
        } catch (err) {
            setError(String(err?.message || err || 'เชื่อมต่อไม่สำเร็จ ลองอีกครั้ง'));
        }
    };

    const pair = async () => {
        setError('');
        if (useNativeScanner) {
            setScanOpen(true);
            runNativeScan();
            return;
        }
        setPairing(true);
        try {
            await hub.pair();
        } catch (pairError) {
            const msg = String(pairError?.message || '');
            const cancelled = pairError?.name === 'NotFoundError' || /cancel/i.test(msg);
            if (!cancelled) setError(msg || 'เชื่อมต่อไม่สำเร็จ ลองอีกครั้ง');
        } finally {
            setPairing(false);
        }
    };

    return (
        <div className="stepd-page flex flex-col">
            <header className="stepd-topbar px-4 sm:px-6">
                <div className="mx-auto max-w-5xl flex items-center justify-between gap-3">
                    <button
                        type="button"
                        onClick={() => navigate(returnTo)}
                        className="w-12 h-12 rounded-2xl bg-sky-50 border border-sky-200 text-sky-800 hover:bg-sky-100 flex items-center justify-center"
                        aria-label="ย้อนกลับ"
                    >
                        <ArrowLeft className="w-6 h-6" />
                    </button>
                    <img src={stepdeeLogo} alt="StepDee" className="h-10 sm:h-11 object-contain" />
                    <div className="w-12" />
                </div>
            </header>

            <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-[max(2rem,env(safe-area-inset-bottom))] space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                    <div>
                        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                            เชื่อมต่อเซนเซอร์
                        </h1>
                        <p className="text-base sm:text-lg text-slate-700 font-medium mt-1">
                            เชื่อมต่อแล้ว {summary.connected} จาก {summary.nodes.length} ตัว
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={pair}
                        disabled={!support.ok || pairing}
                        className="w-full sm:w-auto min-h-[58px] inline-flex items-center justify-center gap-2.5 rounded-full bg-blue-600 px-7 py-3 text-lg font-extrabold text-white shadow-[0_8px_22px_rgba(37,99,235,0.28)] hover:bg-blue-700 active:scale-[0.98] disabled:opacity-50 transition-all"
                    >
                        {pairing ? <Loader2 className="w-5 h-5 animate-spin" /> : <Plus className="w-6 h-6" />}
                        เพิ่มเซนเซอร์
                    </button>
                </div>

                {!support.ok && (
                    <div className="flex items-start gap-3 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-base text-amber-900 font-semibold">
                        <AlertCircle className="w-6 h-6 flex-shrink-0 mt-0.5" /> {support.reason}
                    </div>
                )}
                {error && (
                    <div className="flex items-start gap-3 rounded-2xl border-2 border-rose-300 bg-rose-50 p-4 text-base text-rose-800 font-semibold">
                        <AlertCircle className="w-6 h-6 flex-shrink-0 mt-0.5" /> {error}
                    </div>
                )}

                {summary.nodes.length === 0 ? (
                    <div className="rounded-[28px] border-2 border-dashed border-sky-300 bg-white/85 p-10 text-center shadow-[0_6px_20px_rgba(15,41,66,0.05)]">
                        <div className="w-16 h-16 mx-auto rounded-full bg-sky-100 text-blue-600 flex items-center justify-center mb-4">
                            <Bluetooth className="w-9 h-9" />
                        </div>
                        <p className="text-xl font-bold text-slate-900">ยังไม่มีเซนเซอร์</p>
                        <p className="text-base sm:text-lg text-slate-600 mt-1.5">
                            เปิดสวิตช์เซนเซอร์ แล้วกดปุ่ม “เพิ่มเซนเซอร์” ด้านบน
                        </p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
                        {summary.nodes.map((node) => (
                            <SensorCard
                                key={node.id}
                                node={node}
                                onRole={hub.setRole}
                                onIdentify={hub.identify}
                                onRemove={hub.remove}
                            />
                        ))}
                    </div>
                )}

                {summary.connected > 0 && (
                    <div className="pt-2 flex justify-end">
                        <button
                            type="button"
                            onClick={() => navigate(returnTo === '/home' ? '/therapy' : returnTo)}
                            className="w-full sm:w-auto min-h-[60px] inline-flex items-center justify-center gap-2.5 rounded-full bg-gradient-to-r from-emerald-500 to-teal-600 px-8 py-3.5 text-xl font-extrabold text-white shadow-[0_10px_24px_rgba(16,185,129,0.28)] active:scale-[0.98] transition-all"
                        >
                            ไปเริ่มฝึกเลย <ArrowRight className="w-6 h-6" />
                        </button>
                    </div>
                )}
            </main>

            {/* Native Bluetooth scanner sheet */}
            {scanOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
                    <div className="w-full max-w-md rounded-[30px] bg-white shadow-2xl border-2 border-sky-200 p-5 sm:p-6 max-h-[82vh] flex flex-col">
                        <div className="flex items-center justify-between gap-3 pb-3.5 border-b border-slate-100">
                            <div className="flex items-center gap-2.5">
                                <Bluetooth className="w-6 h-6 text-blue-600" />
                                <h2 className="text-xl font-extrabold text-slate-900">เลือกเซนเซอร์ StepD</h2>
                            </div>
                            <button
                                type="button"
                                onClick={closeNativeScan}
                                className="w-10 h-10 rounded-full bg-slate-100 text-slate-700 hover:bg-slate-200 flex items-center justify-center"
                                aria-label="ปิด"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <div className="mt-3.5 flex items-center justify-between gap-2 text-base">
                            <div className="flex items-center gap-2 font-semibold text-blue-700">
                                {scanning && <Loader2 className="w-5 h-5 animate-spin flex-shrink-0" />}
                                <span>{scanning ? 'กำลังค้นหา…' : 'พร้อมค้นหา'}</span>
                            </div>
                            <button
                                type="button"
                                onClick={runNativeScan}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-50 border border-sky-200 px-3.5 py-2 text-sm font-bold text-blue-700 hover:bg-sky-100"
                            >
                                <RefreshCw className="w-4 h-4" /> ค้นหาใหม่
                            </button>
                        </div>

                        {scanError && (
                            <div className="mt-3.5 rounded-2xl border-2 border-rose-200 bg-rose-50 p-4 text-base font-semibold text-rose-800">
                                <p className="flex items-start gap-2">
                                    <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
                                    <span>{scanError}</span>
                                </p>
                                <button
                                    type="button"
                                    onClick={() => hub.openNativeSettings()}
                                    className="mt-3 min-h-[46px] inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-sm font-bold text-white"
                                >
                                    <Settings className="w-4 h-4" /> เปิดตั้งค่าบลูทูธ
                                </button>
                            </div>
                        )}

                        <div className="mt-4 flex-1 overflow-y-auto space-y-3 min-h-[160px]">
                            {foundDevices.length === 0 ? (
                                <div className="rounded-2xl border-2 border-dashed border-sky-200 bg-sky-50/50 p-7 text-center text-base text-slate-600">
                                    เปิดสวิตช์เซนเซอร์ใกล้ๆ เครื่อง แล้วรอสักครู่…
                                </div>
                            ) : (
                                foundDevices.map((dev) => (
                                    <button
                                        key={dev.id}
                                        type="button"
                                        onClick={() => handleSelectScannedDevice(dev)}
                                        className="w-full min-h-[68px] rounded-2xl border-2 border-sky-200 bg-sky-50/70 hover:bg-sky-100 px-4 py-3.5 flex items-center justify-between gap-3 text-left active:scale-[0.99] transition-all"
                                    >
                                        <div className="min-w-0">
                                            <p className="text-lg font-bold text-slate-900 truncate">{dev.name}</p>
                                        </div>
                                        <span className="shrink-0 rounded-full bg-blue-600 px-5 py-2.5 text-base font-bold text-white shadow-sm">
                                            เชื่อมต่อ
                                        </span>
                                    </button>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default DeviceConnection;
