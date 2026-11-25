# Frontend Apps

อัปเดตตามโค้ดใน repository นี้ ณ 2026-11-25

## 1. โครงสร้าง frontend ปัจจุบัน

frontend ทั้งหมดอยู่ใน `DernDee_Web-app/` และใช้ Vite workspace เดียว

HTML entries ที่ build จริงมี 2 ตัว

- `apps/patient/index.html`
- `apps/clinic/index.html`

shared code อยู่ที่ `DernDee_Web-app/shared/`

## 2. Vite และ route handling

ไฟล์หลักคือ `DernDee_Web-app/vite.config.js`

- alias `@shared` → `shared/`, `@patient` → `apps/patient/src/`, `@clinic` → `apps/clinic/src/`
- serve patient app ที่ `/` และ clinic app ที่ `/clinic`
- copy build output ไปที่ `dist/index.html` และ `dist/clinic/index.html`
- register PWA ผ่าน `vite-plugin-pwa`
- dev middleware สำหรับโค้ช AI และ local signup helper (เฉพาะ loopback และเมื่อเปิด env)

dev server รันที่ `http://localhost:5174`

## 3. Shared layer

| Folder | หน้าที่ |
| --- | --- |
| `shared/sensor/` | MG24 BLE stack: `bleLink.js` (GATT), `reassembler.js` (รับข้อมูลไม่หาย), `sensorHub.js` (เซนเซอร์ทั้งหมด), `sensorService.js` (hub ตัวเดียวของแอป), `roles.js` (ตำแหน่งที่ติด) — ดู `sensor-ble.md` |
| `shared/lib/scope.js` | lifecycle scope: ทุก timer/listener เป็นของ scope และถูกยกเลิกพร้อมกันเมื่อ dispose |
| `shared/gamification/` | StepD Muscle Games — ดู `gamification.md` |
| `shared/gait/` | gait pipeline ของ Free Walk (calibration, event detection, worker processor, walkway) |
| `shared/coach/` | โค้ช AI ของ Free Walk (Gemini Live, phrases, orchestrator) |
| `shared/services/` | Supabase: `sessionService.js`, `sessionOutbox.js` (IndexedDB), `profileService.js`, `chatService.js` |
| `shared/hooks/` | `useSensorSummary` (สถานะเซนเซอร์สำหรับ React), `useOfflineSessionSync` |
| `shared/context/`, `shared/auth/`, `shared/supabase/` | auth session, `user`/`profile`, route guard |

ขอบเขตการ import ของ `shared/lib`, `shared/sensor`, `shared/gamification` ถูกตรวจโดย `tests/gamification-isolation.test.mjs`

## 4. Patient app

entry file คือ `apps/patient/src/main.jsx`

| Route | Screen | Purpose |
| --- | --- | --- |
| `/`, `/login` | `Login.jsx` | login |
| `/register` | `Register.jsx` | patient sign up |
| `/reset-password` | `ResetPassword.jsx` | ตั้งรหัสผ่านใหม่ |
| `/home` | `Home.jsx` | patient dashboard |
| `/profile` | `Profile.jsx` | profile และ patient ID (ส่วนสูงใช้ประมาณความยาวหน้าแข้งใน Free Walk) |
| `/settings` | `Settings.jsx` | theme, language, step goal, privacy, export, ลบบัญชี |
| `/therapy` | `TherapySelect.jsx` | เลือก StepD Muscle Games หรือ Free Walk |
| `/device-connection` | `DeviceConnection.jsx` | pair เซนเซอร์ MG24 และเลือกตำแหน่งที่ติด |
| `/exercise` | `gamification/GamificationPage.jsx` | StepD Muscle Games |
| `/walk-session` | `walk/FreeWalkSession.jsx` | Free Walk |
| `/walk-summary` | `WalkSummary.jsx` | สรุปผลหลังเดิน หรือจากประวัติ |
| `/history` | `History.jsx` | ประวัติ sessions |
| `/telemedicine` | `Telemedicine.jsx` | แชทกับแพทย์ |

route ที่ไม่รู้จักจะ redirect ไป `/home`; `/free-walk` redirect ไป `/walk-session`

## 5. Clinic app

entry file คือ `apps/clinic/src/main.jsx` ใช้ `basename = '/clinic'` และยอมเฉพาะ user ที่เป็น doctor

| Route | Screen | Purpose |
| --- | --- | --- |
| `/clinic` | `DoctorDashboard.jsx` | dashboard หลักของ doctor |
| `/clinic/chat` | `DoctorChat.jsx` | แชทกับผู้ป่วย |
| `/clinic/patients/:patientId` | `DoctorPatientDetail.jsx` | patient detail และรายการ sessions |
| `/clinic/patients/:patientId/analysis/:sessionId` | `DoctorAnalysisReview.jsx` | review ราย session |

## 6. Frontend data model ที่ผู้ใช้เห็น

`sessionService.js` ทำหน้าที่เป็น model adapter ระหว่างตาราง Supabase กับ UI cards ทั้ง patient และ clinic

สิ่งที่ service นี้ทำ

- map `session_type` ไปเป็น label และ tone ที่อ่านง่าย
- map `sessions.details` ของ `muscle_game` ไปเป็น card metrics (ท่า, reps, ดาว, เวลา)
- session ของเกมที่ถอดออกแล้วยังแสดงชื่อเดิมด้วย card แบบทั่วไป
- query doctor dashboard, patient detail, analysis review, และ history จาก schema เดียวกัน
- fallback ถ้าบาง environment ยังไม่มี `sessions.details`

## 7. Environment variables ฝั่ง frontend

จำเป็น

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

ใช้ในบาง flow

- `VITE_SUPABASE_PROFILE_BUCKET`
- `VITE_SUPABASE_AUTH_REDIRECT_URL`
- `VITE_SUPABASE_SKIP_EMAIL_CONFIRMATION`
- `SUPABASE_SERVICE_ROLE_KEY` สำหรับ local signup helper ใน dev server เท่านั้น

## 8. Known caveats ฝั่ง frontend

- sensor ต้องใช้ browser ที่รองรับ Web Bluetooth จริง (Chrome/Edge บน Android หรือ desktop)
- PWA cache อาจทำให้เห็น build เก่าหลัง deploy จนกว่าจะ refresh service worker
