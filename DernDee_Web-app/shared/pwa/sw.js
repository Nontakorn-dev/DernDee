import { clientsClaim } from 'workbox-core'
import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { CacheFirst, StaleWhileRevalidate } from 'workbox-strategies'
import { ExpirationPlugin } from 'workbox-expiration'

self.skipWaiting()
clientsClaim()
precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()

const PATIENT_SHELL_NETWORK_FIRST = true

async function resolveShell(shellPath) {
  if (PATIENT_SHELL_NETWORK_FIRST) {
    try {
      const fresh = await fetch(shellPath, {
        credentials: 'same-origin',
        cache: 'no-store',
      })
      if (fresh.ok) {
        return fresh
      }
    } catch {
      // fall through to the precached shell
    }
  }

  const cachedShell = await matchPrecache(shellPath)
  if (cachedShell) {
    return cachedShell
  }

  return fetch(shellPath, { credentials: 'same-origin' })
}

registerRoute(new NavigationRoute(() => resolveShell('/apps/clinic/index.html'), {
  allowlist: [/^\/clinic(?:\/.*)?$/],
}))

registerRoute(new NavigationRoute(() => resolveShell('/apps/patient/index.html'), {
  denylist: [/^\/clinic(?:\/.*)?$/, /^\/api(?:\/.*)?$/],
}))
// StepD exercise games: the 3D model, the recorded Thai voice lines and the logo rarely change and
// are needed at home on a weak connection, so they are cached on first use.
// The voice manifest lists which lines have recordings: serve the cached copy at once but refresh it,
// so newly recorded lines are picked up on the next visit.
registerRoute(
  ({ url, request }) => url.origin === self.location.origin && url.pathname === '/gamification/assets/voice/manifest.json' && request.method === 'GET',
  new StaleWhileRevalidate({ cacheName: 'stepd-gamification-manifest-v1' }),
)

registerRoute(
  ({ url, request }) => url.origin === self.location.origin && url.pathname.startsWith('/gamification/') && !url.pathname.endsWith('/manifest.json') && request.method === 'GET',
  new CacheFirst({
    cacheName: 'stepd-gamification-v1',
    plugins: [new ExpirationPlugin({ maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 60 })],
  }),
)
