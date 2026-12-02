import React, { lazy, Suspense } from 'react'
import ReactDOM from 'react-dom/client'
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom'
import Login from '@patient/components/Login.jsx'
import Register from '@patient/components/Register.jsx'
import ResetPassword from '@patient/components/ResetPassword.jsx'
import Home from '@patient/components/Home.jsx'
import Profile from '@patient/components/Profile.jsx'
import Settings from '@patient/components/Settings.jsx'
import DeviceConnection from '@patient/components/DeviceConnection.jsx'
import ProtectedRoute from '@shared/auth/ProtectedRoute.jsx'
import { UserAuthContextProvider } from '@shared/context/UserAuthContext.jsx'
import { registerDernDeePwa } from '@shared/pwa/registerPwa.js'
import { initCapacitorRuntime, isNativeCapacitor } from '@patient/native/capacitorRuntime.js'
import '@shared/index.css'

const FreeWalkSession = lazy(() => import('@patient/components/walk/FreeWalkSession.jsx'))
const WalkSummary = lazy(() => import('@patient/components/WalkSummary.jsx'))
const GamificationPage = lazy(() => import('@patient/components/gamification/GamificationPage.jsx'))
const Telemedicine = lazy(() => import('@patient/components/Telemedicine.jsx'))
const History = lazy(() => import('@patient/components/History.jsx'))

function PageFallback() {
  return <div className="min-h-screen bg-[#D7E6F2]" />
}

const protectedPage = (path, element) => ({ path, element: <ProtectedRoute>{element}</ProtectedRoute> })

const router = createBrowserRouter([
  { path: '/', element: <Login /> },
  { path: '/login', element: <Login /> },
  { path: '/register', element: <Register /> },
  { path: '/reset-password', element: <ResetPassword /> },
  protectedPage('/home', <Home />),
  protectedPage('/profile', <Profile />),
  protectedPage('/settings', <Settings />),
  protectedPage('/device-connection', <DeviceConnection />),
  protectedPage('/therapy', <GamificationPage />),
  protectedPage('/walk-session', <FreeWalkSession />),
  protectedPage('/walk-summary', <WalkSummary />),
  protectedPage('/telemedicine', <Telemedicine />),
  protectedPage('/history', <History />),
  { path: '/exercise', element: <Navigate to="/therapy" replace /> },
  { path: '/free-walk', element: <Navigate to="/walk-session" replace /> },
  { path: '*', element: <Navigate to="/home" replace /> },
])

initCapacitorRuntime()

// Never register a PWA service worker inside native iOS/iPadOS WKWebView (prevents stale cache issues).
if (!isNativeCapacitor()) {
  registerDernDeePwa()
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <UserAuthContextProvider>
      <Suspense fallback={<PageFallback />}>
        <RouterProvider router={router} />
      </Suspense>
    </UserAuthContextProvider>
  </React.StrictMode>,
)
