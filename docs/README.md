# DernDee Documentation

อัปเดตตามโค้ดใน repository นี้ ณ 2026-11-25

เอกสารชุดนี้ตั้งใจให้อธิบายระบบตาม repo ปัจจุบัน แต่ถ้าเอกสารกับ implementation ขัดกัน ให้ยึดโค้ดเป็นหลัก

## แนะนำลำดับการอ่าน

1. `system-overview.md` — ภาพรวมระบบ, runtime flows, สิ่งที่ persist
2. `frontend-apps.md` — route map ของ patient และ clinic apps และ shared layer
3. `sensor-ble.md` — เซนเซอร์ MG24 ในแอป: sensor hub, stream leases, กติกาความเสถียร BLE
4. `stepd-sensor-protocol.md` — BLE protocol v1 ระหว่าง XIAO MG24 กับ web client (byte layout, คำสั่ง, กติกาไม่ให้ข้อมูลหาย)
5. `gamification.md` — StepD Muscle Games (`/exercise`), host API, session record `stepd.exercise.v1`
6. `free-walk-ai-coach.md`, `current-gait-detection-and-integration.md` — Free Walk: โค้ช AI และ algorithm วิเคราะห์การเดิน
7. `supabase-cloud-data-layer.md` — schema, migrations, RLS, environment variables

เอกสารประวัติ (บันทึกตามวันที่ ไม่ได้อัปเดตตามโค้ด): `project-study-2026-09-08.md`, `session-reliability-fixes.md`, `sota-stroke-gait-analysis-prd.md`

## สรุปสถาปัตย์ปัจจุบัน

- `DernDee_Web-app/` เป็น React + Vite workspace เดียว build เป็น 2 HTML entries คือ patient และ clinic
- กิจกรรมฝึกมี 2 อย่าง: StepD Muscle Games (`/exercise`) และ Free Walk (`/walk-session`)
- เซนเซอร์มีชนิดเดียวคือ XIAO MG24 Sense (`Hardware/xiao_mg24_imu/`) ผ่าน `shared/sensor/` — hub ตัวเดียวทั้งแอป
- ถ้าเอกสารกับโค้ดขัดกัน ให้ยึดโค้ด: `apps/patient/src/main.jsx`, `apps/clinic/src/main.jsx`, `shared/sensor/sensorHub.js`, `shared/services/sessionService.js`
- เมื่อแก้ route, Supabase schema หรือ packet format ให้ปรับ docs ชุดนี้พร้อมกัน
