import React, { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUserAuth } from '@shared/context/UserAuthContext.jsx'
import { useAppLanguage } from '@shared/hooks/useAppLanguage.js'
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

export default function GamificationPage() {
  const hostRef = useRef(null)
  const navigate = useNavigate()
  const { user, profile } = useUserAuth() || {}
  const language = useAppLanguage()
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
      onExit: () => navigateRef.current('/home'),
      onSessionComplete: (record) => saveExerciseSession(record, { patientId }),
    })
    appRef.current = app
    app.ready.catch((error) => console.error('Exercise games failed to start', error))
    return () => {
      app.dispose()
      if (appRef.current === app) appRef.current = null
    }
  }, [patientId, language])

  useEffect(() => {
    appRef.current?.setPatientName(patientName)
  }, [patientName])

  return (
    <div
      ref={hostRef}
      style={{ position: 'fixed', inset: 0, background: '#d7e6f2', overflow: 'hidden' }}
      aria-label={language === 'th' ? 'เลือกการฝึก' : 'Choose Therapy'}
    />
  )
}
