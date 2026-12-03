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
    connected: { text: 'เชื่อมต่อแล้ว', className: 'bg-[#E6F6EF] text-[#147A55] border-[#BFE7D5]' },
    connecting: { text: 'กำลังเชื่อมต่อ…', className: 'bg-[#E7F2F8] text-[#0F6CBD] border-[#C6E0F2]' },
    reconnecting: { text: 'เชื่อมต่อใหม่…', className: 'bg-[#FEF3E7] text-[#B86014] border-[#F6D6B4]' },
    idle: { text: 'รอเชื่อมต่อ', className: 'bg-[#F2F6F8] text-[#5B7582] border-[#DCE8F0]' },
};

const FAULT_TEXT = {
    battery: 'แบตต่ำ กรุณาชาร์จ',
    imu: 'เซนเซอร์ขัดข้อง ลองปิดแล้วเปิดใหม่',
};

function SensorCard({ node, onRole, onIdentify, onRemove }) {
    const state = STATE_STYLE[node.state] || STATE_STYLE.idle;
    const connecting = node.state === 'connecting' || node.state === 'reconnecting';
    const isBoxNode = node.transport === 'stepd-box';
    return (
        <div className="bg-white rounded-2xl shadow-[0_2px_10px_rgba(15,43,58,0.04)] p-4 sm:p-5 border border-[#DCE8F0]">
            <div className="flex items-start justify-between gap-3 mb-3.5">
                <div className="min-w-0">
                    <p className="text-base sm:text-lg font-semibold text-[#0F2B3A] truncate">{node.name}</p>
                    <span className={`mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-xs font-medium ${state.className}`}>
                        {connecting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        {state.text}
                        {node.live && <span className="w-1.5 h-1.5 rounded-full bg-[#159A6E]" aria-label="กำลังส่งข้อมูล" />}
                    </span>
                </div>
                {!isBoxNode && (
                    <button
                        type="button"
                        onClick={() => onRemove(node.id)}
                        className="p-2 rounded-xl text-[#94A8B3] hover:text-red-600 hover:bg-red-50 transition-colors"
                        title="ลบเซนเซอร์"
                    >
                        <Trash2 className="w-4 h-4" />
                    </button>
                )}
            </div>

            <label className="block text-xs font-medium text-[#5B7582] mb-1" htmlFor={`role-${node.id}`}>
                ตำแหน่งติดเซนเซอร์
            </label>
            <select
                id={`role-${node.id}`}
                value={node.role || ''}
                onChange={(event) => onRole(node.id, event.target.value || null)}
                className="w-full rounded-xl border border-[#CFE0EA] bg-[#F7FBFD] px-3 py-2.5 text-sm font-medium text-[#0F2B3A] focus:border-[#0B7280] focus:outline-none"
            >
                <option value="">เลือกตำแหน่ง</option>
                {ASSIGNABLE_ROLES.map((role) => (
                    <option key={role} value={role}>{ROLE_LABEL_TH[role]}</option>
                ))}
            </select>

            <div className="flex items-center gap-3 mt-3.5 text-xs font-medium text-[#4A6572]">
                {node.battery != null && (
                    <span className={`flex items-center gap-1 ${node.lowBattery ? 'text-red-600' : ''}`}>
                        <Battery className="w-4 h-4" /> {node.battery}%
                    </span>
                )}
                <button
                    type="button"
                    onClick={() => onIdentify(node.id)}
                    disabled={node.state !== 'connected'}
                    className="ml-auto flex items-center gap-1.5 rounded-xl border border-[#CFE0EA] bg-[#F7FBFD] px-3 py-1.5 text-[#0B7280] hover:bg-[#E6F4F5] disabled:opacity-40"
                >
                    <Radio className="w-3.5 h-3.5" /> กะพริบไฟ
                </button>
            </div>

            {node.fault && (
                <p className="mt-2.5 flex items-center gap-1.5 text-xs font-medium text-red-700">
                    <AlertCircle className="w-4 h-4 flex-shrink-0" /> {FAULT_TEXT[node.fault]}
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

    // Native Bluetooth scanner modal for iOS / iPadOS Capacitor app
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
            setScanError(String(scanErr?.message || scanErr || 'ค้นหาไม่สำเร็จ ลองอีกครั้ง'));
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
            setError(String(err?.message || err || 'เชื่อมต่อไม่สำเร็จ'));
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
            if (!cancelled) setError(msg || 'เชื่อมต่อไม่สำเร็จ');
        } finally {
            setPairing(false);
        }
    };

    return (
        <div className="min-h-screen bg-[#F4F8FB] text-[#0F2B3A] flex flex-col">
            <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-[#E1ECF2]">
                <div className="mx-auto max-w-5xl px-4 sm:px-6 h-14 flex items-center justify-between">
                    <button onClick={() => navigate(returnTo)} className="p-1.5 -ml-1.5 text-[#4A6572] hover:text-[#0F2B3A]" aria-label="ย้อนกลับ">
                        <ArrowLeft className="w-5 h-5" />
                    </button>
                    <img src={stepdeeLogo} alt="StepDee" className="h-8 object-contain" />
                    <div className="w-6" />
                </div>
            </header>

            <main className="flex-1 mx-auto w-full max-w-5xl px-4 sm:px-6 py-5 pb-[calc(2rem+env(safe-area-inset-bottom,0px))]">
                <div className="flex items-center justify-between gap-4 mb-5">
                    <div>
                        <h1 className="text-xl sm:text-2xl font-bold text-[#0F2B3A]">เซนเซอร์</h1>
                        <p className="text-xs sm:text-sm text-[#5B7582] mt-0.5">
                            เชื่อมต่อแล้ว {summary.connected} ตัว
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={pair}
                        disabled={!support.ok || pairing}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#0B7280] px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#095E6A] disabled:opacity-50"
                    >
                        {pairing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                        เพิ่มเซนเซอร์
                    </button>
                </div>

                {!support.ok && (
                    <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-[#F6D6B4] bg-[#FEF8F0] p-3.5 text-xs sm:text-sm font-medium text-[#9A5212]">
                        <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" /> {support.reason}
                    </div>
                )}
                {error && (
                    <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 p-3.5 text-xs sm:text-sm font-medium text-red-700">
                        <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" /> {error}
                    </div>
                )}

                {summary.nodes.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-[#C7DCE6] bg-white p-8 text-center">
                        <div className="w-12 h-12 mx-auto rounded-2xl bg-[#E7F2F8] text-[#0B7280] flex items-center justify-center mb-3">
                            <Bluetooth className="w-6 h-6" />
                        </div>
                        <p className="text-base font-semibold text-[#0F2B3A]">ยังไม่มีเซนเซอร์</p>
                        <p className="text-xs sm:text-sm text-[#5B7582] mt-1">เปิดเซนเซอร์ แล้วกด “เพิ่มเซนเซอร์”</p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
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
                    <div className="mt-6 flex justify-end">
                        <button
                            type="button"
                            onClick={() => navigate(returnTo === '/home' ? '/therapy' : returnTo)}
                            className="inline-flex items-center gap-2 rounded-full bg-[#159A6E] hover:bg-[#11825C] px-6 py-3 text-sm sm:text-base font-semibold text-white shadow-sm"
                        >
                            ไปฝึกต่อ <ArrowRight className="w-4 h-4" />
                        </button>
                    </div>
                )}
            </main>

            {scanOpen && (
                <div className="fixed inset-0 z-50 bg-[#0F2B3A]/45 backdrop-blur-sm flex items-end sm:items-center justify-center p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
                    <div className="w-full max-w-md rounded-3xl bg-white shadow-2xl border border-[#DCE8F0] p-5 max-h-[78vh] flex flex-col">
                        <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#ECF3F7]">
                            <div className="flex items-center gap-2">
                                <Bluetooth className="w-5 h-5 text-[#0B7280]" />
                                <h2 className="text-lg font-bold text-[#0F2B3A]">เลือกเซนเซอร์</h2>
                            </div>
                            <button
                                type="button"
                                onClick={closeNativeScan}
                                className="p-1.5 rounded-full bg-[#F2F6F8] text-[#5B7582]"
                                aria-label="ปิด"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="mt-3 flex items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2 font-medium text-[#0B7280]">
                                {scanning && <Loader2 className="w-3.5 h-3.5 animate-spin flex-shrink-0" />}
                                <span>{scanning ? 'กำลังค้นหา…' : 'พร้อมค้นหา'}</span>
                            </div>
                            <button
                                type="button"
                                onClick={runNativeScan}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#E6F4F5] px-2.5 py-1 text-xs font-semibold text-[#0B7280]"
                            >
                                <RefreshCw className="w-3 h-3" /> ค้นหาใหม่
                            </button>
                        </div>

                        {scanError && (
                            <div className="mt-3 rounded-2xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">
                                <p>{scanError}</p>
                                <button
                                    type="button"
                                    onClick={() => hub.openNativeSettings()}
                                    className="mt-2 inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white"
                                >
                                    <Settings className="w-3.5 h-3.5" /> ตั้งค่าบลูทูธ
                                </button>
                            </div>
                        )}

                        <div className="mt-3 flex-1 overflow-y-auto space-y-2 min-h-[140px]">
                            {foundDevices.length === 0 ? (
                                <div className="rounded-2xl border border-dashed border-[#CFE0EA] bg-[#F7FBFD] p-6 text-center text-xs text-[#5B7582]">
                                    เปิดสวิตช์เซนเซอร์ใกล้เครื่อง แล้วรอสักครู่…
                                </div>
                            ) : (
                                foundDevices.map((dev) => (
                                    <button
                                        key={dev.id}
                                        type="button"
                                        onClick={() => handleSelectScannedDevice(dev)}
                                        className="w-full rounded-2xl border border-[#DCE8F0] bg-[#F7FBFD] hover:bg-[#E6F4F5] px-4 py-3 flex items-center justify-between gap-3 text-left"
                                    >
                                        <div className="min-w-0">
                                            <p className="text-sm font-semibold text-[#0F2B3A] truncate">{dev.name}</p>
                                            {dev.rssi != null && (
                                                <p className="text-[11px] text-[#5B7582]">{dev.rssi} dBm</p>
                                            )}
                                        </div>
                                        <span className="shrink-0 rounded-full bg-[#0B7280] px-3.5 py-1.5 text-xs font-semibold text-white">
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
