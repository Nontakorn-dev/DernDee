# System Overview

อัปเดตตามโค้ดใน repository นี้ ณ 2026-11-25

## 1. DernDee ตอนนี้คืออะไร

DernDee เป็นระบบฟื้นฟูผู้ป่วยหลอดเลือดสมองที่บ้าน มี 2 กิจกรรมฝึกสำหรับผู้ป่วย

1. **StepD Muscle Games** — เกมฝึกกล้ามเนื้อ 9 ท่าที่นักกายภาพออกแบบ
2. **Free Walk** (`/walk-session`) — เดินฝึกบนทางเดิน พร้อมวิเคราะห์การเดินและโค้ช AI

ทั้งสองใช้เซนเซอร์ตัวเดียวกันคือ **StepD IMU node (Seeed XIAO MG24 Sense)** ผ่าน Web Bluetooth

ระบบมี 4 ชั้น

1. firmware บน XIAO MG24 (`Hardware/xiao_mg24_imu/`)
2. sensor stack ใน browser (`DernDee_Web-app/shared/sensor/`) — BLE, รับข้อมูลไม่ให้หาย, สถานะเซนเซอร์
3. React web apps สำหรับ patient และ clinic
4. Supabase สำหรับ auth, profile, session history และ review workflow ของแพทย์

## 2. โครงสร้าง repo

```text
DernDee_Robustness/
├── docs/
├── DernDee_Web-app/
│   ├── apps/
│   │   ├── patient/src/          # หน้าจอผู้ป่วย (React)
│   │   └── clinic/src/           # หน้าจอแพทย์ (React)
│   ├── shared/
│   │   ├── sensor/               # MG24 BLE stack (ใช้ร่วมกันทั้งแอป)
│   │   ├── lib/scope.js          # lifecycle ของ timer/listener
│   │   ├── gamification/         # StepD Muscle Games (shadow root, three.js)
│   │   ├── gait/                 # วิเคราะห์การเดินของ Free Walk
│   │   ├── coach/                # โค้ช AI (Gemini Live) ของ Free Walk
│   │   ├── services/             # Supabase: sessions, profile, chat, outbox
│   │   └── hooks/ context/ auth/ supabase/ pwa/
│   ├── api/                      # Vercel functions ของโค้ช AI
│   └── tests/
├── Hardware/
│   └── xiao_mg24_imu/            # firmware ที่ใช้งานจริง
└── supabase/migrations/
```

## 3. Runtime flows หลัก

### 3.1 เชื่อมเซนเซอร์

1. ผู้ป่วยเปิด `/device-connection` แล้วกด “เพิ่มเซนเซอร์” (browser chooser กรองเฉพาะ StepD service)
2. เลือกตำแหน่งที่ติดเซนเซอร์ (ลำตัว, ต้นขา, หน้าแข้ง, หลังเท้า ซ้าย/ขวา) — บันทึกทั้งในเซนเซอร์ (SET_ROLE) และใน browser
3. sensor hub ตัวเดียวของแอป (`shared/sensor/sensorService.js`) ถือการเชื่อมต่อไว้ตลอดอายุหน้าเว็บ เปลี่ยนหน้าแล้วไม่ต้อง pair ใหม่
4. เปิดแอปครั้งถัดไป hub จะเชื่อมเซนเซอร์ที่เคยกำหนดตำแหน่งไว้ให้เอง (ถ้า browser รองรับ `getDevices()`)

### 3.2 StepD Muscle Games

1. `/therapy` คือหน้าเลือกการฝึก: mount เมนูเกมใน shadow root พร้อมการ์ด Free Walk และส่ง sensor hub ของแอปให้
2. เปิดเกม → ขอ stream 52 Hz พร้อมจับท่าตั้งต้น 2 วินาที; ปิดเกม → คืน stream
3. ทุก set ที่เล่นด้วยเซนเซอร์บันทึกเป็น `sessions` แถวเดียว (`session_type = 'muscle_game'`, details schema `stepd.exercise.v1`)

### 3.3 Free Walk

1. ต้องมีเซนเซอร์ตำแหน่ง “หน้าแข้งซ้าย” หรือ “หน้าแข้งขวา”
2. หน้าเดินขอ stream 104 Hz และรับทุก sample ตามลำดับแบบไม่ซ้ำ (`hub.onSamples`)
3. `shared/gait/walkSample.js` แปลง sample เป็น frame/หน่วยของ gait pipeline (g, deg/s)
4. ยืนนิ่ง 3 วินาทีเพื่อ calibrate (gyro bias) แล้ว gait processor ใน worker คำนวณ step, cadence, speed
5. จบการเดิน → บันทึก `sessions` + `gait_metrics` และสรุปผลจากโค้ช AI

### 3.4 Clinic review

1. clinic app ตรวจ role `doctor` จาก `profile.role`
2. dashboard อ่านผู้ป่วยที่ assign ผ่าน `doctor_patient_assignments`
3. แพทย์ดูประวัติ session รายคน เปิด review ราย session และแชทกับผู้ป่วย

## 4. สิ่งที่ persist และสิ่งที่ไม่ persist

Persist ลง Supabase: `profiles`, `doctor_patient_assignments`, `patient_presence`, `sessions`, `gait_metrics` (เฉพาะ `free_walk`), `sessions.details` (สรุปของเกม)

ไม่ persist: raw IMU stream, สถานะการเชื่อมต่อ BLE — session ที่บันทึกตอน offline รอใน IndexedDB outbox แล้ว sync เมื่อกลับมา online

## 5. ข้อจำกัดที่ควรรู้

- ต้องใช้ Chrome หรือ Edge (Android tablet / desktop) ผ่าน https — iOS ไม่มี Web Bluetooth (เกมใช้โหมดสาธิตได้)
- แกนของเซนเซอร์บนหน้าแข้งสำหรับ Free Walk ต้องตรวจบนอุปกรณ์จริงก่อนใช้กับผู้ป่วย (ดู `shared/gait/walkSample.js`)
- session ของเกมเก่าที่ถูกถอดออก (High Stepper, Magic Plate, Rhythm Drummer, Stepping Stones) ยังแสดงในประวัติ แต่ไม่มีหน้าเล่นแล้ว
