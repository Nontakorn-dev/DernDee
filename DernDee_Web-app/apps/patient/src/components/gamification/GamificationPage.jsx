import React, { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUserAuth } from '@shared/context/UserAuthContext.jsx'
import { createGamificationApp } from '@shared/gamification/index.js'
import { getSensorHub } from '@shared/sensor/sensorService.js'
import stylesheetUrl from '@shared/gamification/styles.css?url'
import { saveExerciseSession } from './saveExerciseSession.js'

function isAppleMobile() {
  if (typeof navigator === 'undefined') return false
  const ua = String(navigator.userAgent || '')
  const touchMac = navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1
  return /iPhone|iPad|iPod/i.test(ua) || touchMac || globalThis.__STEPD_NATIVE__?.platform === 'ios'
}

// /therapy — choose a therapy: Free Walk and the StepD muscle games on one page. The game module is
// self-contained (own engine and styles in a shadow root); this page gives it the app's sensor hub,
// the signed-in patient, the Free Walk card, a way back and the session save. StrictMode mounts
// twice in development: dispose() is safe during start-up.
const ASSET_BASE = `${import.meta.env.BASE_URL || '/'}gamification/`

// Free Walk opens its own page, which asks for a shank sensor if none is connected
const freeWalkCard = (open) => ({
  id: 'walk',
  name: 'เดินอิสระ',
  action: 'เดินฝึกพร้อมโค้ช AI',
  blurb: 'เดินไป–กลับบนทางเดินตามจังหวะของคุณ ระบบนับก้าว วัดความยาวก้าว ความเร็ว และจังหวะการเดิน โค้ชพูดแนะนำระหว่างเดิน',
  chips: ['การเดิน', 'ยืน · เดินบนทางเดิน'],
  kit: 'เซนเซอร์หน้าแข้ง',
  cta: 'เริ่มเดิน',
  hue: [148, 48],
  onOpen: open,
})

export default function GamificationPage() {
  const hostRef = useRef(null)
  const navigate = useNavigate()
  const { user, profile } = useUserAuth() || {}
  const patientId = user?.uid || user?.id || null
  const patientName = String(profile?.full_name || '').trim().split(/\s+/)[0] || ''
  const navigateRef = useRef(navigate)
  navigateRef.current = navigate
  const nameRef = useRef(patientName)
  nameRef.current = patientName
  const appRef = useRef(null)

  useEffect(() => {
    const el = hostRef.current
    if (!el) return undefined
    // patientId is captured here: a record is always saved for the patient whose game it was
    const app = createGamificationApp(el, {
      sensors: getSensorHub(),
      activities: [freeWalkCard(() => navigateRef.current('/walk-session'))],
      assetBase: ASSET_BASE,
      stylesheetUrl,
      storagePrefix: `stepd.g.${patientId || 'guest'}.`,
      patient: { id: patientId, name: nameRef.current },
      deepLink: 'hash',
      forceWebGL: isAppleMobile(),
      onExit: () => navigateRef.current('/home'),
      onSessionComplete: (record) => saveExerciseSession(record, { patientId }),
    })
    appRef.current = app
    app.ready.catch((error) => console.error('Exercise games failed to start', error))
    return () => {
      app.dispose()
      if (appRef.current === app) appRef.current = null
    }
  }, [patientId])   // only a different patient remounts; a name change must not restart an open game

  useEffect(() => {
    appRef.current?.setPatientName(patientName)
  }, [patientName])

  return (
    <div
      ref={hostRef}
      style={{ position: 'fixed', inset: 0, background: '#eef5f6', overflow: 'hidden' }}
      aria-label="เลือกการฝึก"
    />
  )
}
