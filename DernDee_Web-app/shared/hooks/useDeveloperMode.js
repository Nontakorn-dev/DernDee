import { useEffect, useState } from 'react'
import { useUserAuth } from '../context/UserAuthContext.jsx'
import { getStoredDeveloperMode, normalizeUserPreferences } from '../services/userPreferences.js'

export function useDeveloperMode() {
  const auth = useUserAuth?.()
  const profileDev = auth?.profile?.preferences?.developerMode
  const [devMode, setDevMode] = useState(() => (
    typeof profileDev === 'boolean' ? profileDev : getStoredDeveloperMode()
  ))

  useEffect(() => {
    if (typeof profileDev === 'boolean') {
      setDevMode(profileDev)
    } else if (auth?.profile) {
      setDevMode(normalizeUserPreferences(auth.profile.preferences).developerMode)
    }
  }, [auth?.profile, profileDev])

  useEffect(() => {
    const onChange = (event) => {
      if (typeof event?.detail?.developerMode === 'boolean') {
        setDevMode(event.detail.developerMode)
      }
    }
    window.addEventListener('stepd:developer-mode-change', onChange)
    return () => window.removeEventListener('stepd:developer-mode-change', onChange)
  }, [])

  return devMode
}

export default useDeveloperMode
