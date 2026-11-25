import React, { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUserAuth } from '@shared/context/UserAuthContext.jsx'
import { createGamificationApp } from '@shared/gamification/index.js'
import { getSensorHub } from '@shared/sensor/sensorService.js'
import stylesheetUrl from '@shared/gamification/styles.css?url'
import { saveExerciseSession } from './saveExerciseSession.js'

// /exercise — the StepD muscle games. The game module is self-contained (own engine and styles in
// a shadow root); this page gives it the app's sensor hub, the signed-in patient, a way back and the
// session save. StrictMode mounts twice in development: dispose() is safe during start-up.
const ASSET_BASE = `${import.meta.env.BASE_URL || '/'}gamification/`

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
      assetBase: ASSET_BASE,
      stylesheetUrl,
      storagePrefix: `stepd.g.${patientId || 'guest'}.`,
      patient: { id: patientId, name: nameRef.current },
      deepLink: 'hash',
      onExit: () => navigateRef.current('/therapy'),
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
      aria-label="StepD exercise games"
    />
  )
}
