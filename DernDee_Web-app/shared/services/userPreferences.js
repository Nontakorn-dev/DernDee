export const DEFAULT_USER_PREFERENCES = {
  theme: 'light',
  language: 'th',
  notifications: true,
  dailyStepGoal: 500,
  dataSharing: true,
  analytics: true,
  developerMode: false,
}

const THEME_STORAGE_KEY = 'stepd.theme'
const LANG_STORAGE_KEY = 'stepd.language'
const DEV_MODE_STORAGE_KEY = 'stepd.developerMode'
const LEGACY_THEME_STORAGE_KEY = 'derndee.theme'
const LEGACY_LANG_STORAGE_KEY = 'derndee.language'

export function getStoredLanguage() {
  if (typeof window === 'undefined') {
    return 'th'
  }
  try {
    const val = window.localStorage.getItem(LANG_STORAGE_KEY)
      ?? window.localStorage.getItem(LEGACY_LANG_STORAGE_KEY)
    return val === 'en' ? 'en' : 'th'
  } catch {
    return 'th'
  }
}

export function getStoredDeveloperMode() {
  if (typeof window === 'undefined') {
    return false
  }
  try {
    return window.localStorage.getItem(DEV_MODE_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

export function normalizeUserPreferences(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const dailyStepGoal = Number(source.dailyStepGoal)
  const language = source.language === 'th'
    ? 'th'
    : source.language === 'en'
      ? 'en'
      : getStoredLanguage()
  const developerMode = typeof source.developerMode === 'boolean'
    ? source.developerMode
    : getStoredDeveloperMode()

  return {
    theme: source.theme === 'dark' ? 'dark' : 'light',
    language,
    notifications: source.notifications !== false,
    dailyStepGoal: Number.isFinite(dailyStepGoal) && dailyStepGoal > 0 ? Math.round(dailyStepGoal) : 500,
    dataSharing: source.dataSharing !== false,
    analytics: source.analytics !== false,
    developerMode,
  }
}

export function getDateLocale(language) {
  return language === 'th' ? 'th-TH' : 'en-US'
}

export function formatAppDate(value, language = 'th', options = {}) {
  if (!value) {
    return ''
  }

  const date = value instanceof Date
    ? value
    : value?.toDate
      ? value.toDate()
      : new Date(value)

  if (Number.isNaN(date.getTime())) {
    return ''
  }

  return date.toLocaleDateString(getDateLocale(language), {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...options,
  })
}

export function applyUserPreferences(rawPreferences) {
  const preferences = normalizeUserPreferences(rawPreferences)

  if (typeof document === 'undefined') {
    return preferences
  }

  document.documentElement.classList.toggle('dark', preferences.theme === 'dark')
  document.documentElement.lang = preferences.language

  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, preferences.theme)
    window.localStorage.setItem(LANG_STORAGE_KEY, preferences.language)
    window.localStorage.setItem(DEV_MODE_STORAGE_KEY, String(Boolean(preferences.developerMode)))
  } catch {
    // Ignore private-mode storage failures.
  }

  try {
    window.dispatchEvent(new CustomEvent('stepd:language-change', { detail: { language: preferences.language } }))
    window.dispatchEvent(new CustomEvent('stepd:developer-mode-change', { detail: { developerMode: Boolean(preferences.developerMode) } }))
  } catch {
    // Ignore SSR/non-browser environments.
  }

  return preferences
}

export function restoreStoredTheme() {
  if (typeof document === 'undefined') {
    return
  }

  try {
    const storedTheme = window.localStorage.getItem(THEME_STORAGE_KEY)
      ?? window.localStorage.getItem(LEGACY_THEME_STORAGE_KEY)
    document.documentElement.classList.toggle('dark', storedTheme === 'dark')
    document.documentElement.lang = getStoredLanguage()
  } catch {
    // Ignore private-mode storage failures.
  }
}

restoreStoredTheme()
