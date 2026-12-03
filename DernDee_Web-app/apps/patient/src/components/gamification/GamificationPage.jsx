import React, { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUserAuth } from '@shared/context/UserAuthContext.jsx'
import { useAppLanguage } from '@shared/hooks/useAppLanguage.js'
import { useDeveloperMode } from '@shared/hooks/useDeveloperMode.js'
import { createGamificationApp } from '@shared/gamification/index.js'
import { getGameCopy } from '@shared/gamification/i18n.js'
import { getSensorHub } from '@shared/sensor/sensorService.js'
import stylesheetUrl from '@shared/gamification/styles.css?url'
import SensorPlacementSheet from '../SensorPlacementSheet.jsx'
import { saveExerciseSession } from './saveExerciseSession.js'

function isAppleMobile() {
  if (typeof navigator === 'undefined') return false
  const ua = String(navigator.userAgent || '')
  const touchMac = navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1
  return /iPhone|iPad|iPod/i.test(ua) || touchMac || globalThis.__STEPD_NATIVE__?.platform === 'ios'
}

const ASSET_BASE = `${import.meta.env.BASE_URL || '/'}gamification/`

const freeWalkCard = (open, language) => (
  language === 'th'
    ? {
        id: 'walk',
        name: 'เดินอิสระ',
        action: 'เดินฝึกพร้อมโค้ช AI',
        placement: 'ติดเซนเซอร์: หน้าแข้ง (ซ้ายหรือขวา)',
        summary: 'เดินไป–กลับตามจังหวะ พร้อมโค้ช AI แนะนำระหว่างเดิน',
        cta: 'เริ่มเดิน',
        hue: [148, 48],
        onOpen: open,
      }
    : {
        id: 'walk',
        name: 'Free Walk',
        action: 'Walk with AI Coach',
        placement: 'Sensor: Shank (Left or Right)',
        summary: 'Walk naturally at your pace with live AI coaching',
        cta: 'Start',
        hue: [148, 48],
        onOpen: open,
      }
)

const PLACEMENT_GUIDE_BY_GAME = {
  watering: { zone: 'trunk', thNote: 'รัดเซนเซอร์บริเวณหน้าอกหรือลำตัวส่วนบนให้กระชับ แล้วเลือกตำแหน่ง “ลำตัว” ในหน้าเชื่อมต่ออุปกรณ์', enNote: 'Strap the sensor snugly on your chest/upper trunk, then select “Trunk” on the Connect Sensor screen.' },
  marble: { zone: 'trunk', thNote: 'รัดเซนเซอร์บริเวณหน้าอกหรือลำตัวส่วนบนให้กระชับ แล้วเลือกตำแหน่ง “ลำตัว” ในหน้าเชื่อมต่ออุปกรณ์', enNote: 'Strap the sensor snugly on your chest/upper trunk, then select “Trunk” on the Connect Sensor screen.' },
  sunrise: { zone: 'thigh_r', thNote: 'รัดเซนเซอร์ที่หน้าต้นขาขวา (เหนือเข่าเล็กน้อย) แล้วเลือกตำแหน่ง “ต้นขาขวา” ในหน้าเชื่อมต่ออุปกรณ์', enNote: 'Strap the sensor on the front of your right thigh, then select “Right Thigh” on the Connect Sensor screen.' },
  lantern: { zone: 'shank_r', usePhoto: '/Position_Sensor/Free_Walk.png', thNote: 'รัดเซนเซอร์ที่หน้าแข้งขวาเหนือข้อเท้าให้กระชับ แล้วเลือกตำแหน่ง “หน้าแข้งขวา” ในหน้าเชื่อมต่ออุปกรณ์', enNote: 'Strap the sensor on your right shank above the ankle, then select “Right Shank” on the Connect Sensor screen.' },
  march: { zone: 'thigh_both', thNote: 'รัดเซนเซอร์ที่ต้นขาทั้งซ้ายและขวา แล้วเลือกตำแหน่ง “ต้นขาซ้าย” และ “ต้นขาขวา” ในหน้าเชื่อมต่ออุปกรณ์', enNote: 'Strap sensors on both left and right thighs, then assign “Left Thigh” and “Right Thigh” on the Connect Sensor screen.' },
  bell: { zone: 'shank_r', usePhoto: '/Position_Sensor/Free_Walk.png', thNote: 'รัดเซนเซอร์ที่หน้าแข้งขวาเหนือข้อเท้าให้กระชับ แล้วเลือกตำแหน่ง “หน้าแข้งขวา” ในหน้าเชื่อมต่ออุปกรณ์', enNote: 'Strap the sensor on your right shank above the ankle, then select “Right Shank” on the Connect Sensor screen.' },
  mango: { zone: 'foot_any', thNote: 'ติดเซนเซอร์บนหลังเท้า (ซ้ายหรือขวา) แล้วเลือกตำแหน่ง “หลังเท้าซ้าย” หรือ “หลังเท้าขวา” ในหน้าเชื่อมต่ออุปกรณ์', enNote: 'Attach the sensor on top of your foot (left or right), then select “Left Foot” or “Right Foot” on the Connect Sensor screen.' },
  bridge: { zone: 'foot_r', thNote: 'ติดเซนเซอร์บนหลังเท้าขวา แล้วเลือกตำแหน่ง “หลังเท้าขวา” ในหน้าเชื่อมต่ออุปกรณ์', enNote: 'Attach the sensor on top of your right foot, then select “Right Foot” on the Connect Sensor screen.' },
  scale: { zone: 'plate', thNote: 'เชื่อมต่อแผ่นวัดแรงเท้า StepD และวางบนพื้นเรียบก่อนเริ่มฝึก', enNote: 'Connect your StepD Force Plate on a flat floor before starting this exercise.' },
}

function BodyPlacementFigure({ zone, label }) {
  const markers = {
    trunk: [{ cx: 110, cy: 96 }],
    thigh_r: [{ cx: 94, cy: 162 }],
    thigh_both: [{ cx: 94, cy: 162 }, { cx: 126, cy: 162 }],
    shank_r: [{ cx: 94, cy: 214 }],
    foot_r: [{ cx: 92, cy: 254 }],
    foot_any: [{ cx: 92, cy: 254 }, { cx: 128, cy: 254 }],
    plate: [],
  }[zone] || [{ cx: 110, cy: 96 }]

  return (
    <div className="flex flex-col items-center justify-center py-2">
      <svg viewBox="0 0 220 284" className="w-full max-w-[230px] h-auto" aria-hidden="true">
        {/* Clean clinical human silhouette */}
        <circle cx="110" cy="34" r="18" fill="#cbdbe8" stroke="#6486a3" strokeWidth="2.5" />
        <path
          d="M82 64 C82 56 138 56 138 64 L144 128 C144 134 137 136 132 136 L132 246 C132 253 120 255 117 246 L112 162 L108 162 L103 246 C100 255 88 253 88 246 L88 136 C83 136 76 134 76 128 Z"
          fill="#d9e7f3"
          stroke="#6486a3"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        {/* Arms */}
        <path d="M80 68 L62 126" stroke="#6486a3" strokeWidth="12" strokeLinecap="round" opacity="0.35" />
        <path d="M140 68 L158 126" stroke="#6486a3" strokeWidth="12" strokeLinecap="round" opacity="0.35" />
        {/* Force plate highlight */}
        {zone === 'plate' ? (
          <g>
            <rect x="64" y="250" width="92" height="16" rx="8" fill="#0284c7" opacity="0.25" />
            <rect x="70" y="253" width="80" height="10" rx="5" fill="#0284c7" />
          </g>
        ) : null}
        {/* Glowing sensor strap markers */}
        {markers.map((m, idx) => (
          <g key={idx}>
            <circle cx={m.cx} cy={m.cy} r="20" fill="#0ea5e9" opacity="0.22" />
            <rect x={m.cx - 12} y={m.cy - 8} width="24" height="16" rx="6" fill="#0284c7" stroke="#ffffff" strokeWidth="2.5" />
            <circle cx={m.cx} cy={m.cy} r="3" fill="#7dd3fc" />
          </g>
        ))}
      </svg>
      <div className="mt-2 inline-flex items-center gap-2 rounded-full bg-white px-4 py-1.5 text-sm font-bold text-sky-700 shadow-sm ring-1 ring-sky-200/80">
        <span className="h-2.5 w-2.5 rounded-full bg-sky-500" />
        {label}
      </div>
    </div>
  )
}

export default function GamificationPage() {
  const hostRef = useRef(null)
  const navigate = useNavigate()
  const { user, profile } = useUserAuth() || {}
  const language = useAppLanguage()
  const developerMode = useDeveloperMode()
  const isTh = language === 'th'
  const patientId = user?.uid || user?.id || null
  const patientName = String(profile?.full_name || '').trim().split(/\s+/)[0] || ''
  const navigateRef = useRef(navigate)
  navigateRef.current = navigate
  const nameRef = useRef(patientName)
  nameRef.current = patientName
  const appRef = useRef(null)
  const [sensorPromptSpec, setSensorPromptSpec] = useState(null)

  useEffect(() => {
    const el = hostRef.current
    if (!el) return undefined
    const app = createGamificationApp(el, {
      sensors: getSensorHub(),
      activities: [freeWalkCard(() => navigateRef.current('/walk-session'), language)],
      assetBase: ASSET_BASE,
      stylesheetUrl,
      storagePrefix: `stepd.g.${patientId || 'guest'}.`,
      patient: { id: patientId, name: nameRef.current },
      deepLink: 'hash',
      forceWebGL: isAppleMobile(),
      language,
      developerMode,
      onExit: () => navigateRef.current('/home'),
      onSensorRequired: (spec) => setSensorPromptSpec(spec),
      onSessionComplete: (record) => saveExerciseSession(record, { patientId }),
    })
    appRef.current = app
    app.ready.catch((error) => console.error('Exercise games failed to start', error))
    return () => {
      app.dispose()
      if (appRef.current === app) appRef.current = null
    }
  }, [patientId, language, developerMode])

  useEffect(() => {
    appRef.current?.setPatientName(patientName)
  }, [patientName])

  const promptCopy = sensorPromptSpec ? getGameCopy(sensorPromptSpec, language) : null
  const promptGuide = sensorPromptSpec ? (PLACEMENT_GUIDE_BY_GAME[sensorPromptSpec.id] || PLACEMENT_GUIDE_BY_GAME.watering) : null

  return (
    <>
      <div
        ref={hostRef}
        style={{ position: 'fixed', inset: 0, width: '100%', height: '100%', background: '#d7e6f2', overflow: 'hidden' }}
        aria-label={isTh ? 'เลือกการฝึก' : 'Choose Therapy'}
      />

      <SensorPlacementSheet
        open={Boolean(sensorPromptSpec)}
        title={promptCopy?.placement || (isTh ? 'กรุณาเชื่อมต่อเซนเซอร์' : 'Connect Sensor First')}
        note={isTh ? promptGuide?.thNote : promptGuide?.enNote}
        images={promptGuide?.usePhoto ? [{ src: promptGuide.usePhoto, label: promptCopy?.placement }] : []}
        figure={promptGuide && !promptGuide.usePhoto ? <BodyPlacementFigure zone={promptGuide.zone} label={promptCopy?.placement} /> : null}
        connectLabel={isTh ? 'ไปเชื่อมเซนเซอร์' : 'Connect Sensor'}
        onConnect={() => {
          const id = sensorPromptSpec?.id
          setSensorPromptSpec(null)
          navigate('/device-connection', { state: { returnTo: id ? `/therapy#${id}` : '/therapy' } })
        }}
        onClose={() => setSensorPromptSpec(null)}
      />
    </>
  )
}
