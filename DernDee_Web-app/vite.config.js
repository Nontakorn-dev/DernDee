import path from 'node:path'
import fs from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { GoogleGenAI } from '@google/genai'
import { buildCoachLiveSessionConfig } from './shared/coach/coachSystemInstruction.js'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

function isLoopbackAddress(remoteAddress = '') {
  return remoteAddress === '127.0.0.1'
    || remoteAddress === '::1'
    || remoteAddress === '::ffff:127.0.0.1'
}

function isPrivateLanAddress(remoteAddress = '') {
  const ipv4 = String(remoteAddress).replace('::ffff:', '')
  return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(ipv4)
}

function isTrustedDevAddress(remoteAddress = '') {
  return isLoopbackAddress(remoteAddress) || isPrivateLanAddress(remoteAddress)
}

async function readJsonBody(req) {
  const chunks = []

  for await (const chunk of req) {
    chunks.push(chunk)
  }

  const rawBody = Buffer.concat(chunks).toString('utf8')
  return rawBody ? JSON.parse(rawBody) : {}
}

async function findUserByEmail(adminClient, email) {
  let page = 1
  let hasMoreUsers = true

  while (hasMoreUsers) {
    const { data, error } = await adminClient.auth.admin.listUsers({
      page,
      perPage: 200,
    })

    if (error) {
      throw error
    }

    const users = data?.users || []
    const matchedUser = users.find((user) => user.email?.toLowerCase() === email)

    if (matchedUser) {
      return matchedUser
    }

    if (users.length < 200) {
      hasMoreUsers = false
      break
    }

    page += 1
  }

  return null
}

function localDevSupabaseAuth(env) {
  const bypassEnabled = env.VITE_SUPABASE_SKIP_EMAIL_CONFIRMATION === 'true'
  const supabaseUrl = env.VITE_SUPABASE_URL
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY

  if (!bypassEnabled || !supabaseUrl || !serviceRoleKey) {
    return {
      name: 'local-dev-supabase-auth-disabled',
    }
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  })

  return {
    name: 'local-dev-supabase-auth',
    configureServer(server) {
      server.middlewares.use('/__dev/supabase/local-signup', async (req, res, next) => {
        if (req.method !== 'POST') {
          next()
          return
        }

        if (!isLoopbackAddress(req.socket.remoteAddress)) {
          res.statusCode = 403
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: 'Local signup helper is restricted to loopback requests.' }))
          return
        }

        try {
          const { email, password, metadata = {} } = await readJsonBody(req)
          const normalizedEmail = String(email || '').trim().toLowerCase()
          const normalizedPassword = String(password || '')

          if (!normalizedEmail || !normalizedPassword) {
            res.statusCode = 400
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ error: 'email and password are required' }))
            return
          }

          const existingUser = await findUserByEmail(adminClient, normalizedEmail)
          let authUser = null
          let mode = 'created'

          if (existingUser && existingUser.email_confirmed_at) {
            res.statusCode = 409
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ error: 'Account already exists. Use login instead.' }))
            return
          }

          if (existingUser) {
            const { data, error } = await adminClient.auth.admin.updateUserById(existingUser.id, {
              email_confirm: true,
              password: normalizedPassword,
              user_metadata: {
                ...(existingUser.user_metadata || {}),
                ...metadata,
              },
            })

            if (error) {
              throw error
            }

            authUser = data.user
            mode = 'activated'
          } else {
            const { data, error } = await adminClient.auth.admin.createUser({
              email: normalizedEmail,
              password: normalizedPassword,
              email_confirm: true,
              user_metadata: metadata,
            })

            if (error) {
              throw error
            }

            authUser = data.user
          }

          res.statusCode = 200
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({
            mode,
            user: authUser
              ? {
                  id: authUser.id,
                  email: authUser.email,
                }
              : null,
          }))
        } catch (error) {
          res.statusCode = 500
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: error.message || 'Local signup helper failed' }))
        }
      })
    },
  }
}

const GEMINI_LIVE_MODEL = 'gemini-3.1-flash-live-preview'
const GEMINI_SUMMARY_MODEL = 'gemini-2.0-flash'
const GEMINI_TTS_MODEL = 'gemini-3.1-flash-tts-preview'
const GEMINI_TTS_VOICE = 'Zubenelgenubi'
const GEMINI_COACH_LIVE_CONFIG = buildCoachLiveSessionConfig({
  responseModalities: ['AUDIO'],
})

function localDevGeminiCoach(env) {
  const geminiApiKey = env.GEMINI_API_KEY

  if (!geminiApiKey) {
    return {
      name: 'local-dev-gemini-coach-disabled',
    }
  }

  return {
    name: 'local-dev-gemini-coach',
    configureServer(server) {
      server.middlewares.use('/__dev/gemini/live-token', async (req, res, next) => {
        if (req.method !== 'POST') {
          next()
          return
        }

        if (!isTrustedDevAddress(req.socket.remoteAddress)) {
          res.statusCode = 403
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: 'Gemini dev helper is restricted to local requests.' }))
          return
        }

        try {
          const expireTime = new Date(Date.now() + 30 * 60 * 1000).toISOString()
          const newSessionExpireTime = new Date(Date.now() + 2 * 60 * 1000).toISOString()
          const ai = new GoogleGenAI({
            apiKey: geminiApiKey,
            httpOptions: { apiVersion: 'v1alpha' },
          })
          const token = await ai.authTokens.create({
            uses: 1,
            expireTime,
            newSessionExpireTime,
            liveEphemeralParameters: {
              model: GEMINI_LIVE_MODEL,
              config: GEMINI_COACH_LIVE_CONFIG,
            },
          })

          res.statusCode = 200
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({
            token: token.name,
            model: GEMINI_LIVE_MODEL,
          }))
        } catch (error) {
          res.statusCode = 500
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: error.message || 'Failed to create live token' }))
        }
      })

      server.middlewares.use('/__dev/gemini/coach-summary', async (req, res, next) => {
        if (req.method !== 'POST') {
          next()
          return
        }

        if (!isTrustedDevAddress(req.socket.remoteAddress)) {
          res.statusCode = 403
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: 'Gemini dev helper is restricted to local requests.' }))
          return
        }

        try {
          const { summary = {}, duration = '' } = await readJsonBody(req)
          const ai = new GoogleGenAI({ apiKey: geminiApiKey })
          const response = await ai.models.generateContent({
            model: GEMINI_SUMMARY_MODEL,
            contents: [{
              role: 'user',
              parts: [{
                text: `สรุปการเดินฟื้นฟูเป็นภาษาไทยเท่านั้น ไม่เกิน 2 ประโยคสั้นๆ ให้กำลังใจ ไม่วินิจฉัยโรค ห้ามใช้ภาษาอังกฤษ
ระยะเวลา: ${duration}
ข้อมูล: ${JSON.stringify(summary)}`,
              }],
            }],
          })

          res.statusCode = 200
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ recapText: response.text?.trim() || '' }))
        } catch (error) {
          res.statusCode = 500
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: error.message || 'Failed to generate coach summary' }))
        }
      })

      server.middlewares.use('/__dev/gemini/coach-speech', async (req, res, next) => {
        if (req.method !== 'POST') {
          next()
          return
        }

        if (!isTrustedDevAddress(req.socket.remoteAddress)) {
          res.statusCode = 403
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: 'Gemini dev helper is restricted to local requests.' }))
          return
        }

        try {
          const { text = '', voiceName = GEMINI_TTS_VOICE } = await readJsonBody(req)
          const spoken = String(text || '').trim()
          if (!spoken) {
            res.statusCode = 400
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ error: 'Missing text' }))
            return
          }

          const ai = new GoogleGenAI({ apiKey: geminiApiKey })
          const response = await ai.models.generateContent({
            model: GEMINI_TTS_MODEL,
            contents: [{ role: 'user', parts: [{ text: spoken }] }],
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName,
                  },
                },
              },
            },
          })

          const part = response.candidates?.[0]?.content?.parts?.find((item) => item?.inlineData?.data)
          const audioBase64 = part?.inlineData?.data || ''
          if (!audioBase64) {
            res.statusCode = 502
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ error: 'Empty TTS audio' }))
            return
          }

          res.statusCode = 200
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({
            audioBase64,
            mimeType: part?.inlineData?.mimeType || 'audio/pcm',
            sampleRate: 24000,
            voiceName,
            model: GEMINI_TTS_MODEL,
          }))
        } catch (error) {
          res.statusCode = 500
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: error.message || 'Failed to synthesize speech' }))
        }
      })
    },
  }
}

function appRouteAliases() {
  const rewrite = (req, targetPath) => {
    const originalUrl = req.url || ''
    const queryIndex = originalUrl.indexOf('?')
    const query = queryIndex >= 0 ? originalUrl.slice(queryIndex) : ''
    req.url = `${targetPath}${query}`
  }

  const copyBuiltHtml = (from, to) => {
    const source = path.resolve(__dirname, 'dist', from)
    const target = path.resolve(__dirname, 'dist', to)

    if (!fs.existsSync(source)) {
      return
    }

    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.copyFileSync(source, target)
  }

  return {
    name: 'app-route-aliases',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const pathname = (req.url || '').split('?')[0]
        const isStaticRequest = /\.[a-zA-Z0-9_-]+$/.test(pathname)
        const isViteInternalRequest = pathname.startsWith('/@')
          || pathname.startsWith('/__vite')
          || pathname.startsWith('/__dev/')
          || pathname.startsWith('/node_modules/')

        if (isViteInternalRequest) {
          next()
          return
        }

        if (pathname === '/clinic' || pathname === '/clinic/') {
          rewrite(req, '/apps/clinic/index.html')
        } else if (pathname === '/clinic/gait-dashboard' || pathname === '/clinic/gait-dashboard/') {
          rewrite(req, '/apps/patient/index.html')
        } else if (pathname.startsWith('/clinic/')) {
          rewrite(req, '/apps/clinic/index.html')
        } else if (
          pathname === '/'
          || (!isStaticRequest
            && !pathname.startsWith('/apps/')
            && !pathname.startsWith('/shared/')
            && !pathname.startsWith('/assets/')
            && !pathname.startsWith('/audio/'))
        ) {
          rewrite(req, '/apps/patient/index.html')
        }

        next()
      })
    },
    closeBundle() {
      copyBuiltHtml('apps/patient/index.html', 'index.html')
      copyBuiltHtml('apps/clinic/index.html', 'clinic/index.html')
    },
  }
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, __dirname, '')

  return {
    plugins: [
      react(),
      localDevSupabaseAuth(env),
      localDevGeminiCoach(env),
      appRouteAliases(),
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'shared/pwa',
        filename: 'sw.js',
        injectRegister: false,
        registerType: 'autoUpdate',
        includeAssets: [
          'StepDee_logo.png',
          'audio/*.m4a',
        ],
        injectManifest: {
          globPatterns: ['**/*.{js,css,html,ico,webmanifest}'],
          globIgnores: ['**/node_modules/**', '**/game/**', '**/Avatar/**', '**/gamification/**'],
          maximumFileSizeToCacheInBytes: 2 * 1024 * 1024,
        },
        manifest: {
          name: 'StepDee',
          short_name: 'StepDee',
          description: 'Real-time gait rehabilitation platform with offline-first therapy sessions.',
          theme_color: '#2563eb',
          background_color: '#eff6ff',
          display: 'standalone',
          scope: '/',
          start_url: '/',
          icons: [
            {
              src: '/StepDee_logo.png',
              sizes: '192x192',
              type: 'image/png',
            },
            {
              src: '/StepDee_logo.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any maskable',
            },
          ],
        },
      }),
    ],
    resolve: {
      alias: [
        { find: '@shared', replacement: path.resolve(__dirname, 'shared') },
        { find: '@patient', replacement: path.resolve(__dirname, 'apps/patient/src') },
        { find: '@clinic', replacement: path.resolve(__dirname, 'apps/clinic/src') },
        { find: '@trail', replacement: path.resolve(__dirname, 'apps/patient/src/trail-quest') },
        // the exercise games (shared/gamification) use the WebGPU build of three.js; addons that
        // import plain 'three' must get the same build (standalone demo does this with an importmap)
        { find: /^three$/, replacement: 'three/webgpu' },
        // Live.connect() needs BrowserWebSocket.connect(). The Node build of
        // @google/genai returns a native WebSocket, which throws
        // "X is not a function" after minify (seen as "FI is not a function").
        {
          find: /^@google\/genai(\/web)?$/,
          replacement: path.resolve(__dirname, 'node_modules/@google/genai/dist/web/index.mjs'),
        },
      ],
    },
    optimizeDeps: {
      include: ['@google/genai', '@google/genai/web'],
    },
    build: {
      rollupOptions: {
        input: {
          patient: path.resolve(__dirname, 'apps/patient/index.html'),
          clinic: path.resolve(__dirname, 'apps/clinic/index.html'),
        },
      },
    },
    assetsInclude: ['**/*.m4a', '**/*.mp3', '**/*.mp4', '**/*.wav'],
    server: {
      host: '0.0.0.0',
      port: 5174,
      open: true,
      fs: {
        allow: [path.resolve(__dirname, '..')],
      },
    },
    worker: {
      format: 'es',
    },
  }
})
