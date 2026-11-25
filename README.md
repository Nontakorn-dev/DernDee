# StepDee

![StepDee logo](DernDee_Web-app/shared/assets/images/stepdee-logo.png)

อัปเดตตามโค้ดใน repository นี้ ณ 2026-11-25

ระบบฟื้นฟูผู้ป่วยหลอดเลือดสมองที่บ้าน: เซนเซอร์ IMU (XIAO MG24 Sense) เชื่อมกับ web app ผ่าน Web Bluetooth ผู้ป่วยฝึกด้วย **StepD Muscle Games** และ **Free Walk** แพทย์ดูผลและคุยกับผู้ป่วยผ่าน clinic app ข้อมูลเก็บบน Supabase

ถ้าเอกสารกับโค้ดขัดกัน ให้ยึดโค้ดเป็นหลัก

## ภาพรวม

```mermaid
flowchart LR
    A[XIAO MG24 IMU firmware] -->|BLE StepD protocol v1| B[shared/sensor: sensor hub]
    B --> C[StepD Muscle Games /therapy]
    B --> D[Free Walk /walk-session + AI coach]
    C --> E[Session outbox IndexedDB]
    D --> E
    E --> F[(Supabase)]
    F --> G[Clinic app /clinic]
```

- เซนเซอร์ชนิดเดียว: `Hardware/xiao_mg24_imu/` — protocol อยู่ที่ `docs/stepd-sensor-protocol.md`
- sensor hub ตัวเดียวทั้งแอป (`DernDee_Web-app/shared/sensor/`): pair ครั้งเดียว ใช้ได้ทั้งเกมและ Free Walk, reconnect อัตโนมัติ, ข้อมูลไม่หายในช่วงหลุดสั้น ๆ — ดู `docs/sensor-ble.md`
- session บันทึกแบบ offline-first: เข้าคิว IndexedDB ก่อน แล้ว sync ไป Supabase

## โครงสร้าง repo

```text
DernDee_Robustness/
├── DernDee_Web-app/        React 18 + Vite 4 (patient app + clinic app)
│   ├── apps/patient/       หน้าจอผู้ป่วย
│   ├── apps/clinic/        หน้าจอแพทย์
│   ├── shared/             sensor, gamification, gait, coach, services, auth
│   ├── api/                Vercel functions ของโค้ช AI
│   └── tests/              node:test
├── Hardware/xiao_mg24_imu/ firmware ของเซนเซอร์ (+ host tests ของ protocol)
├── supabase/migrations/    schema และ RLS
└── docs/                   เอกสารระบบ (เริ่มที่ docs/README.md)
```

## Quick start

ต้องมี Node.js 22, Supabase project ที่ apply migrations แล้ว และ Chrome/Edge ที่รองรับ Web Bluetooth (Android tablet หรือ desktop, ผ่าน https หรือ localhost)

```bash
cd DernDee_Web-app
npm install
cp .env.example .env   # แล้วใส่อย่างน้อย VITE_SUPABASE_URL และ VITE_SUPABASE_ANON_KEY
npm run dev            # http://localhost:5174 (patient) และ http://localhost:5174/clinic
```

| Command (ใน `DernDee_Web-app/`) | Purpose |
| --- | --- |
| `npm run dev` | Vite dev server |
| `npm run build` | production build (`dist/`) |
| `npm run lint` | ESLint (`shared`, `apps`) |
| `npm test` | unit + integration tests (sensor protocol, BLE hub, gait, games, session sync) |
| `npm run preview` | preview build |

### Environment variables

| Variable | ใช้ที่ |
| --- | --- |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | จำเป็น: auth และข้อมูลทั้งหมด |
| `VITE_SUPABASE_PROFILE_BUCKET`, `VITE_SUPABASE_AUTH_REDIRECT_URL` | รูปโปรไฟล์, redirect หลังยืนยันอีเมล |
| `GEMINI_API_KEY` (+ `GEMINI_*_MODEL`, `GEMINI_TTS_VOICE`) | โค้ช AI ของ Free Walk (`api/`, dev middleware) |
| `VITE_SUPABASE_SKIP_EMAIL_CONFIRMATION`, `SUPABASE_SERVICE_ROLE_KEY` | local signup helper ใน dev server เท่านั้น |

### Supabase migrations

apply ตามลำดับชื่อไฟล์ใน `supabase/migrations/` (ตั้งแต่ `20260430000100` ถึง `20260901000100`) — รายละเอียดใน `docs/supabase-cloud-data-layer.md`

ตาราง `trail_quest_daily_progress` จาก migration `20260901000100` ไม่ได้ใช้แล้ว (Trail Quest ถูกถอดออก) แต่ยังไม่ได้ลบออกจากฐานข้อมูล

## Patient flow

1. `/device-connection` — เพิ่มเซนเซอร์และเลือกตำแหน่งที่ติด
2. `/therapy` — หน้าเลือกการฝึก: การ์ด **เดินอิสระ (Free Walk)** และเกม StepD 9 ท่าอยู่ในหน้าเดียวกัน (Free Walk ต้องมีเซนเซอร์หน้าแข้ง)
3. จบการฝึก → บันทึก session → ดูใน `/history`, แพทย์ดูใน clinic app

## Deploy (Vercel)

- Root Directory: `DernDee_Web-app`, Framework: Vite, Build: `npm run build`, Output: `dist`
- ตั้ง environment variables ตามตารางด้านบน
- แอปเป็น PWA: หลัง deploy ถ้ายังเห็นเวอร์ชันเก่าให้ hard refresh หรือ unregister service worker

## ข้อจำกัดที่ควรรู้

- iOS ไม่มี Web Bluetooth: เกมเล่นได้แบบสาธิต (ไม่บันทึก), Free Walk ใช้ไม่ได้
- แกนของเซนเซอร์บนหน้าแข้งสำหรับ Free Walk ต้องตรวจบนอุปกรณ์จริงก่อนใช้กับผู้ป่วย (`DernDee_Web-app/shared/gait/walkSample.js`)
- v1 ของ BLE protocol ยังไม่เข้ารหัส/ไม่ bond — เหมาะกับ pilot ถ้าจะใช้จริงตาม PDPA ให้เพิ่ม LE Secure Connections
- force plate ยังไม่ได้รวมเข้าระบบ (ไฟล์ออกแบบเก็บไว้นอก repo)
