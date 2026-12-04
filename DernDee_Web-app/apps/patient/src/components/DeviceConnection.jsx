import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
    AlertCircle,
    ArrowLeft,
    ArrowRight,
    Battery,
    Bluetooth,
    Check,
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
import { ASSIGNABLE_ROLES, getRoleLabel } from '@shared/sensor/roles.js';
import { useSensorSummary } from '@shared/hooks/useSensorSummary.js';
import { useAppLanguage } from '@shared/hooks/useAppLanguage.js';

function getStateMeta(state, isTh) {
    const styles = {
        connected: { text: isTh ? 'เชื่อมต่อแล้ว' : 'Connected', className: 'bg-emerald-50 text-emerald-700' },
        connecting: { text: isTh ? 'กำลังเชื่อมต่อ…' : 'Connecting…', className: 'bg-sky-50 text-sky-700' },
        reconnecting: { text: isTh ? 'เชื่อมต่อใหม่…' : 'Reconnecting…', className: 'bg-amber-50 text-amber-700' },
        idle: { text: isTh ? 'รอเชื่อมต่อ' : 'Standby', className: 'bg-slate-100 text-slate-600' },
    };
    return styles[state] || styles.idle;
}

function getFaultText(fault, isTh) {
    if (fault === 'battery') {
        return isTh ? 'แบตเตอรี่ต่ำ กรุณาชาร์จเซนเซอร์' : 'Low battery — please charge the sensor';
    }
    if (fault === 'imu') {
        return isTh ? 'เซนเซอร์ขัดข้อง ลองปิดแล้วเปิดใหม่' : 'Sensor error — try turning it off and on again';
    }
    return '';
}

function SensorCard({ node, allNodes, isTh, language, identifying, onRole, onIdentify, onReconnect, onRemove }) {
    const state = getStateMeta(node.state, isTh);
    const connecting = node.state === 'connecting' || node.state === 'reconnecting';
    const isBoxNode = node.transport === 'stepd-box';
    const needsRole = node.state === 'connected' && !node.role;
    const canReconnect = !isBoxNode && (node.state === 'reconnecting' || node.state === 'idle');
    const roleOwnerByRole = useMemo(() => {
        const map = new Map();
        for (const other of allNodes || []) {
            if (other.id !== node.id && other.role) map.set(other.role, other.name);
        }
        return map;
    }, [allNodes, node.id]);

    return (
        <div className="bg-white/95 rounded-[22px] ring-1 ring-slate-900/[0.05] shadow-[0_2px_12px_rgba(15,41,66,0.05)] p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3 mb-3.5">
                <div className="min-w-0">
                    <p className="text-[17px] font-semibold text-slate-900 truncate">{node.name}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${state.className}`}>
                            {connecting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                            {node.live && !connecting && <span className="w-2 h-2 rounded-full bg-emerald-500" aria-label={isTh ? 'กำลังส่งข้อมูล' : 'Streaming'} />}
                            {state.text}
                        </span>
                        {node.role && (
                            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-50 text-blue-700">
                                {getRoleLabel(node.role, language)}
                            </span>
                        )}
                    </div>
                </div>
                {!isBoxNode && (
                    <button
                        type="button"
                        onClick={() => onRemove(node.id)}
                        className="w-9 h-9 rounded-full text-slate-400 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center shrink-0 transition-colors"
                        title={isTh ? 'ลบเซนเซอร์' : 'Remove sensor'}
                        aria-label={isTh ? 'ลบเซนเซอร์' : 'Remove sensor'}
                    >
                        <Trash2 className="w-[18px] h-[18px]" />
                    </button>
                )}
            </div>

            <label className="block text-xs font-medium text-slate-500 mb-1.5" htmlFor={`role-${node.id}`}>
                {isTh ? 'ตำแหน่งที่ติด' : 'Sensor Placement'}
            </label>
            <select
                id={`role-${node.id}`}
                value={node.role || ''}
                onChange={(event) => onRole(node.id, event.target.value || null)}
                className={`w-full h-11 rounded-xl border px-3.5 text-[15px] font-medium text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none ${
                    needsRole ? 'border-amber-300 bg-amber-50/60' : 'border-slate-200/90 bg-slate-50'
                }`}
            >
                <option value="">{isTh ? '— เลือกตำแหน่ง —' : '— Select placement —'}</option>
                {ASSIGNABLE_ROLES.map((role) => {
                    const owner = roleOwnerByRole.get(role);
                    const baseLabel = getRoleLabel(role, language);
                    const optionLabel = owner
                        ? (isTh ? `${baseLabel} (ใช้อยู่กับ ${owner})` : `${baseLabel} (in use by ${owner})`)
                        : baseLabel;
                    return <option key={role} value={role}>{optionLabel}</option>;
                })}
            </select>
            {needsRole && (
                <p className="mt-1.5 text-xs font-medium text-amber-700">
                    {isTh
                        ? 'แตะ “กะพริบไฟ” ด้านล่างเพื่อดูว่าเป็นตัวไหน แล้วเลือกตำแหน่งที่ติด'
                        : 'Tap “Blink LED” below to see which sensor this is, then pick a placement'}
                </p>
            )}

            <div className="flex flex-wrap items-center gap-2.5 mt-3.5 text-sm font-medium text-slate-600">
                {node.battery != null && (
                    <span className={`inline-flex items-center gap-1.5 ${node.lowBattery ? 'text-rose-600' : ''}`}>
                        <Battery className="w-4 h-4" /> {node.battery}%
                    </span>
                )}
                <div className="ml-auto flex items-center gap-2">
                    {canReconnect && (
                        <button
                            type="button"
                            onClick={() => onReconnect(node.id)}
                            className="h-9 inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 transition-colors"
                        >
                            <RefreshCw className="w-3.5 h-3.5" /> {isTh ? 'เชื่อมใหม่' : 'Reconnect'}
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => onIdentify(node.id)}
                        disabled={node.state !== 'connected'}
                        className={`h-9 inline-flex items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold disabled:opacity-40 transition-colors ${
                            identifying
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-sky-50 text-sky-700 hover:bg-sky-100'
                        }`}
                    >
                        <Radio className={`w-3.5 h-3.5 ${identifying ? 'animate-pulse' : ''}`} />
                        {identifying
                            ? (isTh ? 'กำลังกะพริบไฟ…' : 'Blinking LED…')
                            : (isTh ? 'กะพริบไฟ' : 'Blink LED')}
                    </button>
                </div>
            </div>

            {node.fault && (
                <p className="mt-3 flex items-center gap-2 rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                    <AlertCircle className="w-4 h-4 flex-shrink-0" /> {getFaultText(node.fault, isTh)}
                </p>
            )}
        </div>
    );
}

const DeviceConnection = () => {
    const navigate = useNavigate();
    const location = useLocation();
    const language = useAppLanguage();
    const isTh = language === 'th';
    const returnTo = location.state?.returnTo || '/home';
    const hub = getSensorHub();
    const summary = useSensorSummary();
    const isKiosk = typeof window !== 'undefined' && Boolean(window.__STEPD_BOX_KIOSK__);
    const support = isKiosk ? { ok: true, reason: '' } : hub.support();
    const useNativeScanner = !isKiosk && hub.canNativeScan();

    const [pairing, setPairing] = useState(false);
    const [error, setError] = useState('');

    const [scanOpen, setScanOpen] = useState(false);
    const [scanning, setScanning] = useState(false);
    const [scanError, setScanError] = useState('');
    const [foundDevices, setFoundDevices] = useState([]);
    const [connectingAll, setConnectingAll] = useState(false);
    const [identifyingIds, setIdentifyingIds] = useState({});
    const identifyTimersRef = useRef(new Map());

    const nodesById = useMemo(
        () => new Map(summary.nodes.map((node) => [node.id, node])),
        [summary.nodes],
    );

    const unconnectedDevices = useMemo(
        () => foundDevices.filter((dev) => !nodesById.has(dev.id)),
        [foundDevices, nodesById],
    );

    const closestUnconnectedId = useMemo(() => {
        if (unconnectedDevices.length < 2) return null;
        let best = null;
        for (const dev of unconnectedDevices) {
            if (typeof dev.rssi === 'number' && dev.rssi >= -65 && (!best || dev.rssi > best.rssi)) {
                best = dev;
            }
        }
        return best?.id || null;
    }, [unconnectedDevices]);

    const unassignedConnectedCount = useMemo(
        () => summary.nodes.filter((node) => node.state === 'connected' && !node.role).length,
        [summary.nodes],
    );

    const handleIdentify = async (id) => {
        setError('');
        setIdentifyingIds((prev) => ({ ...prev, [id]: true }));
        const prevTimer = identifyTimersRef.current.get(id);
        if (prevTimer) clearTimeout(prevTimer);
        const ok = await hub.identify(id, 5);
        if (!ok) {
            setIdentifyingIds((prev) => {
                if (!prev[id]) return prev;
                const next = { ...prev };
                delete next[id];
                return next;
            });
            setError(
                isTh
                    ? 'ส่งคำสั่งกะพริบไฟไม่สำเร็จ กำลังลองเชื่อมต่อเซนเซอร์ใหม่…'
                    : 'Could not send blink command. Reconnecting sensor…',
            );
            hub.reconnect(id);
            return;
        }
        const timer = setTimeout(() => {
            identifyTimersRef.current.delete(id);
            setIdentifyingIds((prev) => {
                if (!prev[id]) return prev;
                const next = { ...prev };
                delete next[id];
                return next;
            });
        }, 5000);
        identifyTimersRef.current.set(id, timer);
    };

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
                            const prevDev = prev[idx];
                            // Keep real StepD-XXXX name if a duplicate adv packet lacks scan-response localName
                            const bestName = /^StepD/i.test(dev.name)
                                ? dev.name
                                : (/^StepD/i.test(prevDev.name) ? prevDev.name : dev.name);
                            next[idx] = { ...prevDev, ...dev, name: bestName };
                            return next;
                        }
                        return [...prev, dev];
                    });
                },
            });
        } catch (scanErr) {
            setScanning(false);
            setScanError(String(scanErr?.message || scanErr || (isTh ? 'ค้นหาเซนเซอร์ไม่สำเร็จ ลองอีกครั้ง' : 'Could not scan for sensors. Try again.')));
        }
    };

    const closeNativeScan = async () => {
        setScanOpen(false);
        setScanning(false);
        setConnectingAll(false);
        await hub.stopNativeScan().catch(() => {});
    };

    useEffect(() => {
        const timers = identifyTimersRef.current;
        return () => {
            if (useNativeScanner) hub.stopNativeScan().catch(() => {});
            for (const timer of timers.values()) clearTimeout(timer);
            timers.clear();
        };
    }, [hub, useNativeScanner]);

    const handleSelectScannedDevice = async (dev) => {
        if (nodesById.has(dev.id) || connectingAll) return;
        setScanError('');
        try {
            // Stop CoreBluetooth scan before connecting to avoid iOS 2.4GHz scan/connect contention
            setScanning(false);
            await hub.connectNativeDevice(dev, { keepScanning: false, identify: true });
            await hub.waitConnected(dev.id, 6000);
        } catch (err) {
            setScanError(String(err?.message || err || (isTh ? 'เชื่อมต่อไม่สำเร็จ ลองอีกครั้ง' : 'Connection failed. Please try again.')));
        }
    };

    const handleConnectAllScanned = async () => {
        if (unconnectedDevices.length === 0 || connectingAll) return;
        const targets = [...unconnectedDevices];
        setScanError('');
        setConnectingAll(true);
        setScanning(false);
        try {
            // Pause BLE scanning first and connect strictly one sensor at a time for iOS stability
            await hub.stopNativeScan().catch(() => {});
            for (const dev of targets) {
                if (nodesById.has(dev.id)) continue;
                await hub.connectNativeDevice(dev, { keepScanning: false, identify: true });
                await hub.waitConnected(dev.id, 6000);
            }
        } catch (err) {
            setScanError(String(err?.message || err || (isTh ? 'เชื่อมต่อบางตัวไม่สำเร็จ ลองอีกครั้ง' : 'Some sensors failed to connect. Try again.')));
        } finally {
            setConnectingAll(false);
        }
    };

    const pair = async () => {
        setError('');
        if (isKiosk) {
            setPairing(true);
            try {
                await fetch('/api/sensors/scan', { method: 'POST' });
            } catch (scanErr) {
                setError(String(scanErr?.message || scanErr || (isTh ? 'ค้นหาเซนเซอร์ไม่สำเร็จ' : 'Sensor scan failed')));
            } finally {
                setPairing(false);
            }
            return;
        }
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
            if (!cancelled) setError(msg || (isTh ? 'เชื่อมต่อไม่สำเร็จ ลองอีกครั้ง' : 'Connection failed. Please try again.'));
        } finally {
            setPairing(false);
        }
    };

    return (
        <div className="stepd-page flex flex-col">
            <header className="stepd-topbar px-4 sm:px-6">
                <div className="mx-auto max-w-4xl md:portrait:max-w-[740px] flex items-center justify-between gap-3">
                    <button
                        type="button"
                        onClick={() => navigate(returnTo)}
                        className="w-10 h-10 -ml-1 rounded-full text-slate-700 hover:bg-slate-100 flex items-center justify-center transition-colors"
                        aria-label={isTh ? 'ย้อนกลับ' : 'Back'}
                    >
                        <ArrowLeft className="w-[22px] h-[22px]" />
                    </button>
                    <img src={stepdeeLogo} alt="StepD" className="h-8 sm:h-9 md:portrait:h-10 object-contain" />
                    <div className="w-10" />
                </div>
            </header>

            <main className="flex-1 w-full max-w-4xl md:portrait:max-w-[740px] mx-auto px-4 sm:px-6 md:portrait:px-7 pt-5 md:portrait:pt-6 pb-[max(2rem,env(safe-area-inset-bottom))] space-y-4 md:portrait:space-y-5">
                <div className="flex items-center justify-between gap-3">
                    <div>
                        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
                            {isTh ? 'เซนเซอร์ StepD' : 'StepD Sensors'}
                        </h1>
                        <p className="text-sm text-slate-500 mt-0.5">
                            {isTh
                                ? `เชื่อมต่อแล้ว ${summary.connected} จาก ${summary.nodes.length} ตัว`
                                : `${summary.connected} of ${summary.nodes.length} connected`}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={pair}
                        disabled={!support.ok || pairing}
                        className="h-11 inline-flex items-center justify-center gap-1.5 rounded-full bg-blue-600 px-5 text-[15px] font-semibold text-white shadow-sm hover:bg-blue-700 active:scale-[0.98] disabled:opacity-50 transition-all shrink-0"
                    >
                        {pairing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                        {isTh ? 'เพิ่มเซนเซอร์' : 'Add Sensor'}
                    </button>
                </div>

                {!support.ok && (
                    <div className="flex items-start gap-2.5 rounded-2xl bg-amber-50 ring-1 ring-amber-200/80 p-3.5 text-sm text-amber-900 font-medium">
                        <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5 text-amber-600" /> {support.reason}
                    </div>
                )}
                {error && (
                    <div className="flex items-start gap-2.5 rounded-2xl bg-rose-50 ring-1 ring-rose-200/80 p-3.5 text-sm text-rose-800 font-medium">
                        <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5 text-rose-600" /> {error}
                    </div>
                )}

                {unassignedConnectedCount > 0 && (
                    <div className="flex items-start gap-2.5 rounded-2xl bg-amber-50 ring-1 ring-amber-200/80 p-3.5 text-sm text-amber-900 font-medium">
                        <Radio className="w-5 h-5 flex-shrink-0 mt-0.5 text-amber-600" />
                        <span>
                            {isTh
                                ? `มีเซนเซอร์ ${unassignedConnectedCount} ตัวที่ยังไม่ได้เลือกตำแหน่ง — แตะ “กะพริบไฟ” เพื่อดูว่าเป็นตัวไหน แล้วเลือกตำแหน่งที่ติด`
                                : `${unassignedConnectedCount} connected sensor${unassignedConnectedCount > 1 ? 's need' : ' needs'} a placement — tap “Blink LED” to spot which one it is`}
                        </span>
                    </div>
                )}

                {summary.nodes.length === 0 ? (
                    <div className="rounded-[24px] bg-white/85 ring-1 ring-slate-900/[0.05] shadow-[0_2px_12px_rgba(15,41,66,0.04)] px-6 py-12 text-center">
                        <div className="w-12 h-12 mx-auto rounded-2xl bg-sky-50 text-blue-600 flex items-center justify-center mb-3">
                            <Bluetooth className="w-6 h-6" />
                        </div>
                        <p className="text-base font-semibold text-slate-900">
                            {isTh ? 'ยังไม่มีเซนเซอร์' : 'No sensors yet'}
                        </p>
                        <p className="text-sm text-slate-500 mt-1">
                            {isTh ? 'เปิดสวิตช์เซนเซอร์ แล้วแตะ “เพิ่มเซนเซอร์”' : 'Turn on your sensor and tap “Add Sensor”'}
                        </p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:landscape:grid-cols-2 gap-3.5 md:portrait:gap-4">
                        {summary.nodes.map((node) => (
                            <SensorCard
                                key={node.id}
                                node={node}
                                allNodes={summary.nodes}
                                isTh={isTh}
                                language={language}
                                identifying={Boolean(identifyingIds[node.id])}
                                onRole={hub.setRole}
                                onIdentify={handleIdentify}
                                onReconnect={hub.reconnect}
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
                            className="w-full sm:w-auto h-12 inline-flex items-center justify-center gap-2 rounded-full bg-emerald-600 px-6 text-[15px] font-semibold text-white shadow-sm hover:bg-emerald-700 active:scale-[0.98] transition-all"
                        >
                            {isTh ? 'ไปฝึกต่อ' : 'Continue to Therapy'} <ArrowRight className="w-4 h-4" />
                        </button>
                    </div>
                )}
            </main>

            {scanOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-end sm:items-center justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
                    <div className="w-full max-w-md rounded-[26px] bg-white shadow-2xl p-5 max-h-[80vh] flex flex-col">
                        <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
                            <div className="flex items-center gap-2">
                                <Bluetooth className="w-5 h-5 text-blue-600" />
                                <h2 className="text-[17px] font-bold text-slate-900">
                                    {isTh ? 'เลือกเซนเซอร์ StepD' : 'Select StepD Sensor'}
                                </h2>
                            </div>
                            <button
                                type="button"
                                onClick={closeNativeScan}
                                className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200 flex items-center justify-center"
                                aria-label={isTh ? 'ปิด' : 'Close'}
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="mt-3 flex items-center justify-between gap-2 text-sm">
                            <div className="flex items-center gap-2 font-medium text-blue-600">
                                {scanning && <Loader2 className="w-4 h-4 animate-spin flex-shrink-0" />}
                                <span>{scanning ? (isTh ? 'กำลังค้นหา…' : 'Scanning…') : (isTh ? 'พร้อมค้นหา' : 'Ready to scan')}</span>
                            </div>
                            <button
                                type="button"
                                onClick={runNativeScan}
                                className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200"
                            >
                                <RefreshCw className="w-3.5 h-3.5" /> {isTh ? 'ค้นหาใหม่' : 'Rescan'}
                            </button>
                        </div>

                        {scanError && (
                            <div className="mt-3 rounded-2xl bg-rose-50 p-3.5 text-sm font-medium text-rose-700">
                                <p className="flex items-start gap-2">
                                    <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                                    <span>{scanError}</span>
                                </p>
                                <button
                                    type="button"
                                    onClick={() => hub.openNativeSettings()}
                                    className="mt-2.5 h-9 inline-flex items-center gap-1.5 rounded-full bg-rose-600 px-4 text-xs font-semibold text-white"
                                >
                                    <Settings className="w-3.5 h-3.5" /> {isTh ? 'เปิดตั้งค่าบลูทูธ' : 'Open Bluetooth Settings'}
                                </button>
                            </div>
                        )}

                        <div className="mt-3.5 flex-1 overflow-y-auto space-y-2 min-h-[140px]">
                            {foundDevices.length === 0 ? (
                                <div className="rounded-2xl bg-slate-50 p-6 text-center text-sm text-slate-500">
                                    {isTh ? 'เปิดสวิตช์เซนเซอร์ใกล้ๆ เครื่อง แล้วรอสักครู่…' : 'Turn on your StepD sensor nearby and wait a moment…'}
                                </div>
                            ) : (
                                foundDevices.map((dev) => {
                                    const existing = nodesById.get(dev.id);
                                    const isConnected = existing?.state === 'connected';
                                    const isConnecting = existing && !isConnected;
                                    const isClosest = closestUnconnectedId === dev.id;
                                    return (
                                        <button
                                            key={dev.id}
                                            type="button"
                                            disabled={Boolean(existing)}
                                            onClick={() => handleSelectScannedDevice(dev)}
                                            className={`w-full rounded-2xl px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors ${
                                                isConnected
                                                    ? 'bg-emerald-50/80 ring-1 ring-emerald-200/80'
                                                    : isConnecting
                                                        ? 'bg-sky-50/80 ring-1 ring-sky-200/80'
                                                        : 'bg-slate-50 hover:bg-sky-50'
                                            }`}
                                        >
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-2">
                                                    <p className="text-[15px] font-semibold text-slate-900 truncate">{dev.name}</p>
                                                    {isClosest && (
                                                        <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                                                            {isTh ? 'ใกล้เครื่อง' : 'Closest'}
                                                        </span>
                                                    )}
                                                </div>
                                                {isConnected && (
                                                    <p className="text-xs font-medium text-emerald-700 mt-0.5 truncate">
                                                        {existing.role
                                                            ? (isTh ? `ตำแหน่ง: ${getRoleLabel(existing.role, language)}` : `Placement: ${getRoleLabel(existing.role, language)}`)
                                                            : (isTh ? 'ไฟบนตัวเซนเซอร์กะพริบแล้ว' : 'Sensor LED blinked')}
                                                    </p>
                                                )}
                                            </div>
                                            {isConnected ? (
                                                <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white">
                                                    <Check className="w-3.5 h-3.5" /> {isTh ? 'เชื่อมต่อแล้ว' : 'Connected'}
                                                </span>
                                            ) : isConnecting ? (
                                                <span className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-sky-100 px-3 py-1.5 text-xs font-semibold text-sky-700">
                                                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> {isTh ? 'กำลังเชื่อม…' : 'Connecting…'}
                                                </span>
                                            ) : (
                                                <span className="shrink-0 rounded-full bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white">
                                                    {isTh ? 'เชื่อมต่อ' : 'Connect'}
                                                </span>
                                            )}
                                        </button>
                                    );
                                })
                            )}
                        </div>

                        {(unconnectedDevices.length >= 2 || summary.nodes.length > 0) && (
                            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center gap-2.5">
                                {unconnectedDevices.length >= 2 && (
                                    <button
                                        type="button"
                                        disabled={connectingAll}
                                        onClick={handleConnectAllScanned}
                                        className="flex-1 h-11 inline-flex items-center justify-center gap-1.5 rounded-full bg-blue-600 px-4 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-60 transition-colors"
                                    >
                                        {connectingAll && <Loader2 className="w-4 h-4 animate-spin" />}
                                        {isTh
                                            ? `เชื่อมต่อทั้งหมด (${unconnectedDevices.length} ตัว)`
                                            : `Connect All (${unconnectedDevices.length})`}
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={closeNativeScan}
                                    className={`${unconnectedDevices.length >= 2 ? 'px-5' : 'w-full'} h-11 inline-flex items-center justify-center rounded-full text-sm font-semibold transition-colors ${
                                        summary.connected > 0 && unconnectedDevices.length < 2
                                            ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                    }`}
                                >
                                    {isTh ? 'เสร็จสิ้น' : 'Done'}
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

export default DeviceConnection;
