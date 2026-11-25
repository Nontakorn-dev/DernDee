# StepD sensor protocol v1 (BLE)

Canonical description of the link between a StepD IMU node (XIAO MG24 Sense,
`Hardware/xiao_mg24_imu`) and the web client (`DernDee_Web-app/shared/sensor/`).
Both sides encode the same bytes; golden vectors are shared by
`tests/stepd-sensor-protocol.test.mjs` and `host_tests/test_protocol.cpp`. Everything is little-endian.

## GATT

| Item | UUID | Properties |
| --- | --- | --- |
| StepD service (advertised) | `5d3a0001-7b1e-4c2f-9a53-8e6f2b9c41d0` | |
| DATA | `5d3a0002-…` | notify |
| CTRL | `5d3a0003-…` | write, write without response |
| STATUS | `5d3a0004-…` | read, notify |
| Battery Service / Level | `0x180F` / `0x2A19` | read, notify |

Name `StepD-XXXX` (last two bytes of the identity address) in the scan response. Max MTU 247, TX 0 dBm,
2M PHY requested after connection.

## DATA packet — `12 + 12·n + 2` bytes, n = min(19, ⌊(MTU − 17)/12⌋) (242 B at MTU 247)

| Offset | Type | Field |
| --- | --- | --- |
| 0 | u8 | type `0xD1` |
| 1 | u8 | flags: b0 RETX, b1 EPOCH_START, b2 SENSOR_OVERRUN, b3 BACKLOG |
| 2 | u8 | epoch (incremented on every START) |
| 3 | u8 | n (1..19) |
| 4 | u32 | seq of the first sample in this epoch |
| 8 | u32 | t_ms (device clock) of the first sample |
| 12 | n × 6 × i16 | ax ay az gx gy gz — ±8 g at 0.244 mg/LSB, ±2000 dps at 70 mdps/LSB |
| 12 + 12n | u16 | CRC-16/CCITT-FALSE over all previous bytes (poly 0x1021, init 0xFFFF; "123456789" → 0x29B1) |

## STATUS — 28 bytes

| Offset | Type | Field |
| --- | --- | --- |
| 0 | u8 | type `0x51` |
| 1 | u8 | state: 0 idle, 1 streaming, 2 stopped-with-data, 3 IMU error |
| 2 | u8 | epoch |
| 3 | u8 | flags: b0 IMU_OK, b1 LOW_BATT, b2 SENSOR_OVERRUN, b3 RING_OVERFLOW, b4 BAD_CMD, b5 MTU_TOO_SMALL (b2–b4 latched until sent) |
| 4 | u16 | bootId (changes on every reset) |
| 6 | u8 | ODR code: 1 = 26, 2 = 52, 3 = 104, 4 = 208 Hz |
| 7 | u8 | profile: 0 efficient, 1 realtime |
| 8 | u32 | headSeq (next sequence number to be produced) |
| 12 | u32 | tailSeq (oldest sample still in the ring) |
| 16 | u32 | lostSamples (overwritten before they were ACKed) |
| 20 | u16 | battery mV |
| 22 | u8 | battery % |
| 23 | u8 | role (see SET_ROLE) |
| 24 | u8 | full scale: high nibble accel (0 ±2, 1 ±4, 2 ±8, 3 ±16 g), low nibble gyro (0 250 … 3 2000 dps) |
| 25 | u8 | firmware version |
| 26 | u16 | CRC-16 as above |

## CTRL commands — `[opcode][payload]`

| Op | Name | Payload |
| --- | --- | --- |
| 0x01 | START | odr (1..4), profile (0/1). New epoch, ring cleared, seq restarts at 0 |
| 0x02 | STOP | — (ring kept: state stopped-with-data) |
| 0x03 | ACK | epoch, u32 ackSeq — the client has every seq < ackSeq, in order |
| 0x04 | RESEND | epoch, u32 from, u16 count |
| 0x05 | RESUME | epoch, u32 nextSeq — continue sending from here |
| 0x06 | GET_STATUS | — |
| 0x07 | SET_ROLE | role: 0 none, 1 trunk, 2/3 thigh L/R, 4/5 shank L/R, 6/7 foot L/R (stored in NVM) |
| 0x08 | IDENTIFY | seconds (LED blinks) |
| 0x09 | PARK | — stop, disconnect, slow advertising, IMU off |

A malformed command sets BAD_CMD and sends STATUS.

## Delivery rules (why nothing is lost silently)

Device:
1. Every sample is stored in the ring (4096 samples ≈ 39 s at 104 Hz, 79 s at 52 Hz) before it is sent.
2. Packets are sent in order from `txSeq`; `txSeq` advances only when the stack accepted the notification.
3. RESEND ranges (≤ 8, merged) are served before new data. A range that starts below `tailSeq` is
   answered with STATUS.
4. On disconnect `txSeq = ackSeq`, sampling continues (60 s grace), advertising goes fast (100 ms).
   After the grace the IMU stops and the ring is held for 5 min.
5. Profiles: EFFICIENT — batches of 19 samples, CI 60–90 ms, latency 2. REALTIME (games, 52 Hz) — batches
   of 2 (≈ 38 ms), CI 15–30 ms, latency 0.

Client (`shared/sensor/reassembler.js`, no timers; the host calls `tick(now)`):
1. Check type, length and CRC; a new epoch closes the old stream (reporting what it never got).
2. Per sample: seq below `next` or already pending → duplicate. Newer than anything seen → `onLive`
   at once (the game). Contiguous samples from `next` → `onOrdered`, exactly once (the dataset).
3. A hole at `next` → RESEND [next, first pending), retried every 400 ms up to 5×. If STATUS shows
   `tailSeq > next` or retries run out → `onGap({ epoch, fromSeq, count, reason })` once, then move on.
4. STATUS `headSeq` ahead of the newest seen and no data for 600 ms → RESUME(next).
5. ACK every second when `next` moved. After a reconnect → RESUME(next).

Invariant checked by `tests/stepd-sensor-reassembler.test.mjs` against a JS port of the firmware
(`tests/support/mockDevice.mjs`) with random drops, duplicates, reordering and outages: within the ring's
retention every sample is delivered exactly once in order; beyond it,
`delivered + Σ gap.count = produced` and no gap sample is ever also delivered.

## Security note

v1 is unbonded and unencrypted (fine for bench and home pilots). For PDPA / IEC 62304 deployments add
LE Secure Connections bonding and mark DATA/CTRL as encrypted in the GATT database.
