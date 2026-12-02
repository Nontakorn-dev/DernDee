import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
    AlertCircle,
    ArrowLeft,
    ArrowRight,
    Battery,
    Bluetooth,
    Cpu,
    Loader2,
    Plus,
    Radio,
    RefreshCw,
    Settings,
    Trash2,
    Wifi,
    WifiOff,
    X,
} from 'lucide-react';
import stepdeeLogo from '@shared/assets/images/stepdee-logo.png';
import { getSensorHub } from '@shared/sensor/sensorService.js';
import { ASSIGNABLE_ROLES, ROLE_LABEL_TH } from '@shared/sensor/roles.js';
import { useSensorSummary } from '@shared/hooks/useSensorSummary.js';

const STATE_STYLE = {
    connected: { text: 'เชื่อมต่อแล้ว', className: 'bg-green-50 text-green-700 border-green-300' },
    connecting: { text: 'กำลังเชื่อมต่อ…', className: 'bg-blue-50 text-blue-700 border-blue-300' },
    reconnecting: { text: 'กำลังเชื่อมต่อใหม่…', className: 'bg-amber-50 text-amber-700 border-amber-300' },
    idle: { text: 'รอเชื่อมต่อ', className: 'bg-gray-50 text-gray-600 border-gray-300' },
};

const FAULT_TEXT = {
    battery: 'แบตเตอรี่ต่ำ กรุณาชาร์จเซนเซอร์',
    imu: 'เซนเซอร์วัดการเคลื่อนไหวขัดข้อง ลองปิดแล้วเปิดเซนเซอร์ใหม่',
};

function SensorCard({ node, onRole, onIdentify, onRemove }) {
    const state = STATE_STYLE[node.state] || STATE_STYLE.idle;
    const connecting = node.state === 'connecting' || node.state === 'reconnecting';
    const isBoxNode = node.transport === 'stepd-box';
    return (
        <div className="bg-white rounded-3xl shadow-xl p-5 sm:p-6 border-2 border-blue-100">
            <div className="flex items-start justify-between gap-3 mb-4">
                <div className="min-w-0">
                    <div className="flex items-center gap-2">
                        <p className="text-lg sm:text-xl font-extrabold text-gray-900 truncate">{node.name}</p>
                        {isBoxNode && (
                            <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-700">
                                StepD Box
                            </span>
                        )}
                    </div>
                    <span className={`mt-2 inline-flex items-center gap-2 px-3 py-1 rounded-lg border-2 text-xs sm:text-sm font-bold ${state.className}`}>
                        {connecting && <Loader2 className="w-4 h-4 animate-spin" />}
                        {state.text}
                        {node.live && <span className="w-2 h-2 rounded-full bg-green-500" aria-label="กำลังส่งข้อมูล" />}
                    </span>
                </div>
                {!isBoxNode && (
                    <button
                        type="button"
                        onClick={() => onRemove(node.id)}
                        className="p-2.5 rounded-xl text-red-600 hover:bg-red-50"
                        title="ลบเซนเซอร์"
                    >
                        <Trash2 className="w-5 h-5" />
                    </button>
                )}
            </div>

            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1" htmlFor={`role-${node.id}`}>
                ตำแหน่งที่ติด
            </label>
            <select
                id={`role-${node.id}`}
                value={node.role || ''}
                onChange={(event) => onRole(node.id, event.target.value || null)}
                className="w-full rounded-xl border-2 border-blue-200 bg-blue-50 px-3 py-2.5 text-base font-bold text-gray-900"
            >
                <option value="">— เลือกตำแหน่ง —</option>
                {ASSIGNABLE_ROLES.map((role) => (
                    <option key={role} value={role}>{ROLE_LABEL_TH[role]}</option>
                ))}
            </select>

            <div className="flex flex-wrap items-center gap-3 mt-4 text-sm font-semibold text-gray-700">
                {node.battery != null && (
                    <span className={`flex items-center gap-1.5 ${node.lowBattery ? 'text-red-600' : ''}`}>
                        <Battery className="w-4 h-4" /> {node.battery}%
                    </span>
                )}
                {node.retransmitted > 0 && (
                    <span className="text-blue-700 text-xs">กู้คืน ARQ {node.retransmitted}</span>
                )}
                {node.lost > 0 && <span className="text-amber-700">ข้อมูลหาย {node.lost} ตัวอย่าง</span>}
                <button
                    type="button"
                    onClick={() => onIdentify(node.id)}
                    disabled={node.state !== 'connected'}
                    className="ml-auto flex items-center gap-1.5 rounded-xl border-2 border-blue-200 px-3 py-1.5 text-blue-700 hover:bg-blue-50 disabled:opacity-40"
                >
                    <Radio className="w-4 h-4" /> กะพริบไฟ
                </button>
            </div>

            {node.fault && (
                <p className="mt-3 flex items-center gap-2 text-sm font-bold text-red-700">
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
    const [boxUrl, setBoxUrl] = useState(() => summary.box?.url || 'stepd-box.local:8080');
    const [showBoxPanel, setShowBoxPanel] = useState(() => !support.ok || Boolean(summary.box?.connected));

    // In-app native CoreBluetooth scanner modal state (iPhone / iPad / Android Capacitor)
    const [scanOpen, setScanOpen] = useState(false);
    const [scanning, setScanning] = useState(false);
    const [scanStatus, setScanStatus] = useState('');
    const [scanError, setScanError] = useState('');
    const [showAllBle, setShowAllBle] = useState(false);
    const [foundDevices, setFoundDevices] = useState([]);

    const runNativeScan = async (allDevices = showAllBle) => {
        setScanError('');
        setFoundDevices([]);
        setScanning(true);
        setScanStatus('กำลังเตรียมสแกนบลูทูธ…');
        try {
            await hub.startNativeScan({
                allDevices,
                onStatus: (msg) => setScanStatus(msg),
                onDevice: (dev) => {
                    setFoundDevices((prev) => {
                        const idx = prev.findIndex((d) => d.id === dev.id);
                        if (idx >= 0) {
                            const next = [...prev];
                            next[idx] = dev;
                            return next;
                        }
                        return [...prev, dev].sort((a, b) => (b.isStepD ? 1 : 0) - (a.isStepD ? 1 : 0));
                    });
                },
            });
        } catch (scanErr) {
            setScanning(false);
            setScanError(String(scanErr?.message || scanErr || 'สแกนบลูทูธไม่สำเร็จ'));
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
            setError(String(err?.message || err || 'เชื่อมต่อเซนเซอร์ไม่สำเร็จ'));
        }
    };

    const pair = async () => {
        setError('');
        if (useNativeScanner) {
            setScanOpen(true);
            runNativeScan(showAllBle);
            return;
        }
        setPairing(true);
        try {
            await hub.pair();
        } catch (pairError) {
            // closing the browser's chooser is not an error
            const msg = String(pairError?.message || '');
            const cancelled = pairError?.name === 'NotFoundError' || /cancel/i.test(msg);
            if (!cancelled) setError(msg || 'เชื่อมต่อไม่สำเร็จ ลองอีกครั้ง');
        } finally {
            setPairing(false);
        }
    };

    const connectBox = (event) => {
        event.preventDefault();
        setError('');
        hub.connectBox(boxUrl);
    };

    const boxState = summary.box?.state || 'disconnected';
    const isBoxConnected = boxState === 'connected';
    const isBoxBusy = boxState === 'connecting' || boxState === 'reconnecting';

    return (
        <div className="min-h-screen bg-gradient-to-b from-blue-50 via-blue-100 to-blue-200">
            <header className="bg-white shadow-xl px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between">
                <button onClick={() => navigate(returnTo)} className="text-gray-600 hover:text-gray-800" aria-label="ย้อนกลับ">
                    <ArrowLeft className="w-5 h-5 sm:w-6 sm:h-6" />
                </button>
                <img src={stepdeeLogo} alt="StepDee" className="h-8 sm:h-10 md:h-12 object-contain" />
                <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">
                    <Cpu className="w-3.5 h-3.5 text-emerald-600" />
                    {summary.core === 'rust-wasm' ? 'Rust Core' : 'Core'}
                </span>
            </header>

            <main className="p-4 sm:p-6 lg:p-8 max-w-5xl mx-auto">
                <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
                    <div>
                        <h1 className="text-2xl sm:text-3xl md:text-4xl font-black text-gray-900 tracking-tight">เซนเซอร์ StepD</h1>
                        <p className="text-base sm:text-lg text-gray-600 font-medium mt-1">
                            เชื่อมต่อแล้ว {summary.connected} จาก {summary.nodes.length} ตัว
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                        <button
                            type="button"
                            onClick={() => setShowBoxPanel((v) => !v)}
                            className={`inline-flex items-center gap-2 rounded-full border-2 px-4 py-2.5 text-sm font-extrabold shadow-sm ${
                                isBoxConnected
                                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                    : 'border-blue-200 bg-white text-blue-700 hover:bg-blue-50'
                            }`}
                        >
                            {isBoxConnected ? <Wifi className="w-4 h-4" /> : <WifiOff className="w-4 h-4" />}
                            StepD Box (iPad/Wi-Fi)
                        </button>
                        {support.ok && (
                            <button
                                type="button"
                                onClick={pair}
                                disabled={pairing}
                                className="inline-flex items-center gap-2 rounded-full bg-blue-600 px-6 py-3 text-base font-extrabold text-white shadow-lg hover:bg-blue-700 disabled:opacity-50"
                            >
                                {pairing ? <Loader2 className="w-5 h-5 animate-spin" /> : <Plus className="w-5 h-5" />}
                                เพิ่มเซนเซอร์ BLE
                            </button>
                        )}
                    </div>
                </div>

                {!support.ok && (
                    <div className="mb-5 flex items-start gap-3 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-amber-900 font-semibold">
                        <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
                        <div>
                            <p>{support.reason}</p>
                        </div>
                    </div>
                )}

                {showBoxPanel && (
                    <form
                        onSubmit={connectBox}
                        className="mb-6 rounded-3xl border-2 border-emerald-200 bg-white p-5 shadow-lg"
                    >
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                            <div>
                                <h2 className="text-lg font-extrabold text-gray-900 flex items-center gap-2">
                                    <Wifi className="w-5 h-5 text-emerald-600" />
                                    เชื่อมต่อผ่าน StepD Box (แนะนำสำหรับ iPad / iPhone Safari)
                                </h2>
                                <p className="text-sm text-gray-600">
                                    ให้กล่อง StepD Box (Rust BLE) จับคู่เซนเซอร์แทนเบราว์เซอร์ ทำให้เชื่อมหลายตัวได้เสถียรไม่หลุด
                                </p>
                            </div>
                            <span className={`px-3 py-1 rounded-full text-xs font-extrabold ${
                                isBoxConnected
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : isBoxBusy
                                        ? 'bg-amber-100 text-amber-800'
                                        : 'bg-gray-100 text-gray-600'
                            }`}>
                                {isBoxConnected ? 'เชื่อมต่อ StepD Box แล้ว' : isBoxBusy ? 'กำลังเชื่อมต่อ…' : 'ยังไม่เชื่อมต่อ'}
                            </span>
                        </div>
                        <div className="flex flex-wrap gap-3">
                            <input
                                type="text"
                                value={boxUrl}
                                onChange={(e) => setBoxUrl(e.target.value)}
                                placeholder="stepd-box.local:8080 หรือ 192.168.1.50:8080"
                                className="flex-1 min-w-[220px] rounded-xl border-2 border-gray-200 bg-gray-50 px-4 py-2.5 text-base font-semibold text-gray-900 focus:border-emerald-500 focus:outline-none"
                            />
                            {isBoxConnected || isBoxBusy ? (
                                <button
                                    type="button"
                                    onClick={() => hub.disconnectBox()}
                                    className="rounded-xl bg-gray-200 px-5 py-2.5 text-sm font-extrabold text-gray-800 hover:bg-gray-300"
                                >
                                    ตัดการเชื่อมต่อ
                                </button>
                            ) : (
                                <button
                                    type="submit"
                                    className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-extrabold text-white shadow hover:bg-emerald-700"
                                >
                                    เชื่อมต่อ Box
                                </button>
                            )}
                        </div>
                        {summary.box?.error && (
                            <p className="mt-2 text-sm font-semibold text-amber-700">{summary.box.error}</p>
                        )}
                    </form>
                )}

                {error && (
                    <div className="mb-6 flex items-start gap-3 rounded-2xl border-2 border-red-300 bg-red-50 p-4 text-red-700 font-semibold">
                        <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" /> {error}
                    </div>
                )}

                {summary.nodes.length === 0 ? (
                    <div className="rounded-3xl border-2 border-dashed border-blue-300 bg-white/70 p-10 text-center">
                        <Bluetooth className="w-12 h-12 mx-auto text-blue-400 mb-3" />
                        <p className="text-lg font-bold text-gray-800">ยังไม่มีเซนเซอร์</p>
                        <p className="text-gray-600 mt-1">
                            {support.ok
                                ? 'เปิดเซนเซอร์ แล้วกด “เพิ่มเซนเซอร์ BLE” เพื่อเลือกจากรายการ'
                                : 'กรอกที่อยู่ StepD Box ด้านบนเพื่อใช้งานผ่าน iPad / iPhone ได้ทันที'}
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
                    <div className="mt-6 flex justify-end">
                        <button
                            type="button"
                            onClick={() => navigate(returnTo === '/home' ? '/therapy' : returnTo)}
                            className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-green-500 to-emerald-600 px-6 py-3 text-base font-extrabold text-white shadow-lg"
                        >
                            ไปฝึกต่อ <ArrowRight className="w-5 h-5" />
                        </button>
                    </div>
                )}
            </main>

            {/* Native CoreBluetooth Scanner Sheet Modal (iPhone / iPad / Android Capacitor) */}
            {scanOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-4">
                    <div className="w-full max-w-lg rounded-3xl bg-white shadow-2xl border-2 border-blue-100 p-5 sm:p-6 max-h-[82vh] flex flex-col">
                        <div className="flex items-center justify-between gap-3 pb-3 border-b border-gray-100">
                            <div className="flex items-center gap-2.5">
                                <Bluetooth className="w-6 h-6 text-blue-600" />
                                <h2 className="text-xl font-black text-gray-900">ค้นหาเซนเซอร์ StepD</h2>
                            </div>
                            <button
                                type="button"
                                onClick={closeNativeScan}
                                className="p-2 rounded-full bg-gray-100 text-gray-600 hover:bg-gray-200"
                                aria-label="ปิด"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <div className="mt-3 flex items-center justify-between gap-2 text-sm">
                            <div className="flex items-center gap-2 font-semibold text-blue-700">
                                {scanning && <Loader2 className="w-4 h-4 animate-spin flex-shrink-0" />}
                                <span>{scanStatus || 'พร้อมสแกน'}</span>
                            </div>
                            <button
                                type="button"
                                onClick={() => runNativeScan(showAllBle)}
                                className="inline-flex items-center gap-1 rounded-xl bg-blue-50 px-3 py-1.5 text-xs font-extrabold text-blue-700"
                            >
                                <RefreshCw className="w-3.5 h-3.5" /> สแกนใหม่
                            </button>
                        </div>

                        <label className="mt-3 inline-flex items-center gap-2 text-xs font-bold text-gray-600 select-none">
                            <input
                                type="checkbox"
                                checked={showAllBle}
                                onChange={(e) => {
                                    const next = e.target.checked;
                                    setShowAllBle(next);
                                    runNativeScan(next);
                                }}
                                className="rounded border-gray-300"
                            />
                            แสดงอุปกรณ์ BLE ทั้งหมดรอบตัว (ใช้ทดสอบว่า CoreBluetooth ทำงาน)
                        </label>

                        {scanError && (
                            <div className="mt-3 rounded-2xl border-2 border-red-200 bg-red-50 p-3.5 text-sm font-bold text-red-700">
                                <p className="flex items-start gap-2">
                                    <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                                    <span>{scanError}</span>
                                </p>
                                <button
                                    type="button"
                                    onClick={() => hub.openNativeSettings()}
                                    className="mt-2.5 inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-extrabold text-white"
                                >
                                    <Settings className="w-3.5 h-3.5" /> เปิดการตั้งค่าสิทธิ์ Bluetooth
                                </button>
                            </div>
                        )}

                        <div className="mt-4 flex-1 overflow-y-auto space-y-2.5 min-h-[160px]">
                            {foundDevices.length === 0 ? (
                                <div className="rounded-2xl border-2 border-dashed border-gray-200 p-6 text-center text-sm text-gray-500">
                                    {scanning
                                        ? 'กำลังค้นหา… กรุณาเปิดสวิตช์เซนเซอร์ StepD MG24 ใกล้ๆ เครื่อง'
                                        : 'ยังไม่พบเซนเซอร์ ลองกด “สแกนใหม่” หรือติ๊ก “แสดงอุปกรณ์ BLE ทั้งหมด”'}
                                </div>
                            ) : (
                                foundDevices.map((dev) => (
                                    <button
                                        key={dev.id}
                                        type="button"
                                        onClick={() => handleSelectScannedDevice(dev)}
                                        className="w-full rounded-2xl border-2 border-blue-100 bg-blue-50/50 hover:bg-blue-100/70 px-4 py-3.5 flex items-center justify-between gap-3 text-left"
                                    >
                                        <div className="min-w-0">
                                            <p className="text-base font-extrabold text-gray-900 truncate">{dev.name}</p>
                                            <p className="text-xs font-semibold text-gray-500">
                                                {dev.isStepD ? 'เซนเซอร์ StepD MG24' : 'อุปกรณ์ BLE อื่น'}
                                                {dev.rssi != null ? ` · สัญญาณ ${dev.rssi} dBm` : ''}
                                            </p>
                                        </div>
                                        <span className="shrink-0 rounded-xl bg-blue-600 px-4 py-2 text-xs font-extrabold text-white">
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
