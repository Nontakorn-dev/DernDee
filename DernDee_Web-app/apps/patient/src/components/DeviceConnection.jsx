import React, { useState } from 'react';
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
    Trash2,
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
    return (
        <div className="bg-white rounded-3xl shadow-xl p-5 sm:p-6 border-2 border-blue-100">
            <div className="flex items-start justify-between gap-3 mb-4">
                <div className="min-w-0">
                    <p className="text-lg sm:text-xl font-extrabold text-gray-900 truncate">{node.name}</p>
                    <span className={`mt-2 inline-flex items-center gap-2 px-3 py-1 rounded-lg border-2 text-xs sm:text-sm font-bold ${state.className}`}>
                        {connecting && <Loader2 className="w-4 h-4 animate-spin" />}
                        {state.text}
                        {node.live && <span className="w-2 h-2 rounded-full bg-green-500" aria-label="กำลังส่งข้อมูล" />}
                    </span>
                </div>
                <button
                    type="button"
                    onClick={() => onRemove(node.id)}
                    className="p-2.5 rounded-xl text-red-600 hover:bg-red-50"
                    title="ลบเซนเซอร์"
                >
                    <Trash2 className="w-5 h-5" />
                </button>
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

            <div className="flex flex-wrap items-center gap-4 mt-4 text-sm font-semibold text-gray-700">
                {node.battery != null && (
                    <span className={`flex items-center gap-1.5 ${node.lowBattery ? 'text-red-600' : ''}`}>
                        <Battery className="w-4 h-4" /> {node.battery}%
                    </span>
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
    const [pairing, setPairing] = useState(false);
    const [error, setError] = useState('');

    const pair = async () => {
        setError('');
        setPairing(true);
        try {
            await hub.pair();
        } catch (pairError) {
            // closing the browser's chooser is not an error
            if (pairError?.name !== 'NotFoundError') setError(pairError?.message || 'เชื่อมต่อไม่สำเร็จ ลองอีกครั้ง');
        } finally {
            setPairing(false);
        }
    };

    return (
        <div className="min-h-screen bg-gradient-to-b from-blue-50 via-blue-100 to-blue-200">
            <header className="bg-white shadow-xl px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between">
                <button onClick={() => navigate(returnTo)} className="text-gray-600 hover:text-gray-800" aria-label="ย้อนกลับ">
                    <ArrowLeft className="w-5 h-5 sm:w-6 sm:h-6" />
                </button>
                <img src={stepdeeLogo} alt="StepDee" className="h-8 sm:h-10 md:h-12 object-contain" />
                <div className="w-6" />
            </header>

            <main className="p-4 sm:p-6 lg:p-8 max-w-5xl mx-auto">
                <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
                    <div>
                        <h1 className="text-2xl sm:text-3xl md:text-4xl font-black text-gray-900 tracking-tight">เซนเซอร์ StepD</h1>
                        <p className="text-base sm:text-lg text-gray-600 font-medium mt-1">
                            เชื่อมต่อแล้ว {summary.connected} จาก {summary.nodes.length} ตัว
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={pair}
                        disabled={!support.ok || pairing}
                        className="inline-flex items-center gap-2 rounded-full bg-blue-600 px-6 py-3 text-base font-extrabold text-white shadow-lg hover:bg-blue-700 disabled:opacity-50"
                    >
                        {pairing ? <Loader2 className="w-5 h-5 animate-spin" /> : <Plus className="w-5 h-5" />}
                        เพิ่มเซนเซอร์
                    </button>
                </div>

                {!support.ok && (
                    <div className="mb-6 flex items-start gap-3 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-amber-800 font-semibold">
                        <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" /> {support.reason}
                    </div>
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
                        <p className="text-gray-600 mt-1">เปิดเซนเซอร์ แล้วกด “เพิ่มเซนเซอร์” เพื่อเลือกจากรายการ</p>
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
        </div>
    );
};

export default DeviceConnection;
