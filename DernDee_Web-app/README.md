# StepDee Web App

อัปเดตตามโค้ดในโฟลเดอร์นี้ ณ 2026-11-25

React 18 + Vite 4 workspace เดียว build เป็น 2 แอป: patient (`/`) และ clinic (`/clinic`)

ภาพรวม, การติดตั้ง, environment variables และการ deploy อยู่ใน [README หลัก](../README.md) — เอกสารระบบอยู่ใน [docs/](../docs/README.md)

## โครงสร้าง

```text
apps/patient/src/
├── main.jsx                      routes ของผู้ป่วย
└── components/
    ├── DeviceConnection.jsx      pair เซนเซอร์ + เลือกตำแหน่งที่ติด
    ├── TherapySelect.jsx         StepD Muscle Games / Free Walk
    ├── gamification/             host ของเกม (/exercise)
    └── walk/                     Free Walk (/walk-session)
apps/clinic/src/                  dashboard, patient detail, session review, chat
shared/
├── sensor/        MG24 BLE stack — hub ตัวเดียวของแอป (getSensorHub)
├── lib/           lifecycle scope
├── gamification/  StepD Muscle Games (shadow root + three.js)
├── gait/          gait pipeline ของ Free Walk
├── coach/         โค้ช AI ของ Free Walk
├── services/      Supabase sessions / outbox / profile / chat
└── hooks/ context/ auth/ supabase/ pwa/ assets/
api/               Vercel functions ของโค้ช AI
tests/             node:test (+ tests/support: firmware mock, ข้อมูลเดินสังเคราะห์)
```

กฎขอบเขต: `shared/lib` → ไม่ import ใคร, `shared/sensor` → `shared/lib`, `shared/gamification` → `shared/lib` + `shared/sensor` + `three` (ตรวจโดย `tests/gamification-isolation.test.mjs`)

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Vite dev server ที่ `http://localhost:5174` |
| `npm run build` | production build |
| `npm run lint` | ESLint (รวม `no-unused-vars`) |
| `npm test` | ทดสอบทั้งหมดด้วย Node.js 22 |
| `npm run preview` | preview build |
