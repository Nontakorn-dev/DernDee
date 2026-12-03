import { useEffect, useState } from 'react'
import { useUserAuth } from '../context/UserAuthContext.jsx'
import { getStoredLanguage, normalizeUserPreferences } from '../services/userPreferences.js'

export function useAppLanguage() {
  const auth = useUserAuth?.()
  const profileLang = auth?.profile?.preferences?.language
  const [lang, setLang] = useState(() => (
    profileLang === 'th' || profileLang === 'en' ? profileLang : getStoredLanguage()
  ))

  useEffect(() => {
    if (profileLang === 'th' || profileLang === 'en') {
      setLang(profileLang)
    } else if (auth?.profile) {
      setLang(normalizeUserPreferences(auth.profile.preferences).language)
    }
  }, [auth?.profile, profileLang])

  useEffect(() => {
    const onChange = (event) => {
      const next = event?.detail?.language
      if (next === 'th' || next === 'en') {
        setLang(next)
      }
    }
    window.addEventListener('stepd:language-change', onChange)
    return () => window.removeEventListener('stepd:language-change', onChange)
  }, [])

  return lang
}

export default useAppLanguage
