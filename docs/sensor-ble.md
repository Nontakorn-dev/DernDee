# StepD sensors in the web app (Web Bluetooth)

อัปเดตตามโค้ดใน repository นี้ ณ 2026-11-25

เอกสารนี้อธิบายว่าแอปใช้เซนเซอร์ XIAO MG24 อย่างไร ส่วนรูปแบบ byte ของ packet และคำสั่งอยู่ใน `stepd-sensor-protocol.md`

## 1. โครงสร้าง

```text
shared/sensor/
├── protocol.js       รูปแบบ packet / STATUS / คำสั่ง (เหมือน firmware ทุก byte)
├── crc16.js
├── reassembler.js    เรียงข้อมูลตาม seq, ขอส่งซ้ำ (RESEND/RESUME), รายงานช่วงที่หายจริง
├── bleLink.js        GATT ของเซนเซอร์ 1 ตัว: คิวคำสั่ง, timeout, reconnect
├── orientation.js    tilt ต่อ segment (ใช้ในเกม)
├── roles.js          ตำแหน่งที่ติด + ชื่อภาษาไทย
├── sensorHub.js      เซนเซอร์ทั้งหมด, stream leases, watchdog, สรุปสถานะ
└── sensorService.js  hub ตัวเดียวของแอป (getSensorHub)
```

React อ่านสถานะผ่าน `shared/hooks/useSensorSummary.js`

## 2. API ของ hub

```js
const hub = getSensorHub()
await hub.pair()                      // browser chooser (ต้องเรียกจาก user gesture)
hub.setRole(id, 'shankL')             // ตำแหน่งที่ติด (เก็บในเซนเซอร์และ localStorage)
const release = hub.stream({ odr: ODR_CODE.HZ_104, captureNeutral: false })
const off = hub.onSamples((s) => {})  // ทุก sample ครั้งเดียว ตามลำดับ: { role, seq, tMs, backlog, ax..gz } (g, deg/s)
hub.onFrame((f) => {})                // tilt สด ต่อ segment (เกม)
hub.onChange((summary) => {})         // connected, battery, live, lost, fault
release(); off()
```

**Stream leases**: แต่ละหน้าขอ stream แล้วคืนเมื่อออก; ใช้ ODR สูงสุดที่ยังมีคนขออยู่ (เกม 52 Hz, Free Walk 104 Hz) และสั่ง STOP เมื่อไม่มีใครขอแล้ว เซนเซอร์ที่หลุดไประหว่างเปลี่ยน ODR จะเริ่ม stream ใหม่ที่อัตราปัจจุบันเมื่อกลับมา

## 3. กติกาความเสถียรของการเชื่อมต่อ

| ปัญหา | การจัดการ |
| --- | --- |
| Chrome ไม่ยอมให้ GATT operation ซ้อนกัน | ทุก operation ของเซนเซอร์หนึ่งตัวเข้าคิวเดียว และมี timeout 10 วินาที |
| connect หลายตัวพร้อมกันแล้ว GATT error 133 (Android) | ขั้นตอน connect + discovery ของทุกเซนเซอร์เข้าคิวเดียวกันทีละตัว |
| ลิงก์หลุด | reconnect อัตโนมัติ backoff 0.5 / 1 / 2 / 4 / 5 วินาที จนกว่าจะลบเซนเซอร์ |
| ผลของการ connect รอบเก่ามาช้า | แต่ละรอบมี generation และ scope ของตัวเอง ผลจากรอบเก่าถูกทิ้ง listener ของรอบเก่าถูกถอดก่อนเริ่มรอบใหม่ |
| GATT บอกว่ายังเชื่อมอยู่แต่ไม่มีข้อมูล (zombie link) | ระหว่าง stream ถ้าเงียบ 3 วินาที ขอ STATUS; เงียบ 8 วินาที ตัดแล้วเชื่อมใหม่ |
| เซนเซอร์รีบูต หรือหยุดเองหลังหลุดนาน | ดูจาก STATUS (bootId / state) แล้วสั่ง START ใหม่ (ไม่เกิน 1 ครั้งต่อ 2 วินาที) โดยใช้ท่าตั้งต้นเดิม |
| แบตต่ำ / IMU เสีย | ไม่สั่ง START ซ้ำเมื่อแบตต่ำ, IMU เสียลองใหม่ทุก 10 วินาที, แสดงข้อความในหน้าเชื่อมต่อ |
| ข้อมูลระหว่างหลุด | firmware เก็บใน ring (~39 วินาทีที่ 104 Hz); reassembler ขอส่งซ้ำ ข้อมูลที่เกิน ring รายงานเป็น gap จำนวนแน่นอน |

ข้อมูลย้อนหลัง (backlog) ที่ได้หลัง reconnect: Free Walk ใช้วิเคราะห์การเดิน (ไม่หาย) แต่ไม่ใช้เป็นท่ายืนนิ่งหรือการเลี้ยวสด; เกมใช้ต่อ tilt filter แต่ไม่ขับเกม

## 4. Free Walk กับแกนของเซนเซอร์

`shared/gait/walkSample.js` แปลง sample ของ hub เป็น frame ของ gait pipeline (X ขวา, Y ลงตามหน้าแข้ง, Z ไปข้างหน้า; g และ deg/s) ค่าเริ่มต้นเป็น identity — **ต้องตรวจบนอุปกรณ์จริง**: ติดเซนเซอร์ที่หน้าแข้ง ยืนนิ่งแล้ว `ay ≈ −1 g`, เหวี่ยงขาไปข้างหน้าแล้ว `gx` เป็นบวก ถ้าไม่ตรงให้แก้ `SENSOR_TO_GAIT_AXES` ที่เดียว

## 5. การทดสอบ

- `tests/stepd-sensor-protocol.test.mjs` — golden vectors ร่วมกับ firmware
- `tests/stepd-sensor-reassembler.test.mjs` — drop / duplicate / reorder / outage กับ firmware port (`tests/support/mockDevice.mjs`)
- `tests/stepd-sensor-hub.test.mjs` — reboot, หลุดนาน, ท่าตั้งต้นหลัง restart, stream leases, ลำดับ sample, zombie link watchdog
- `tests/free-walk-sensor.test.mjs` — sample ของ hub → calibration → gait processor

การทดสอบเหล่านี้ใช้อุปกรณ์จำลอง ไม่แทนการทดสอบกับ Bluetooth จริง
