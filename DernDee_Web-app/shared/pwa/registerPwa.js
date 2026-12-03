import { registerSW } from 'virtual:pwa-register'

export function registerStepDPwa() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return () => {}
  }

  const updateSW = registerSW({
    immediate: true,
    onOfflineReady() {
      console.info('StepD is ready for offline use.')
    },
    onNeedRefresh() {
      void updateSW(true)
    },
  })

  return updateSW
}