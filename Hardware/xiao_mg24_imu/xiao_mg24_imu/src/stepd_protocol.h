// StepD sensor protocol v1 — wire format shared with the web client
// (shared/gamification/sensor/protocol.js). Pure C++17, no Arduino dependencies, so it is
// compiled and tested on the host (host_tests/test_protocol.cpp). Little-endian throughout.
#pragma once
#include <stddef.h>
#include <stdint.h>

namespace stepd {

constexpr uint8_t kProtocolVersion = 1;
constexpr uint8_t kTypeData = 0xD1;
constexpr uint8_t kTypeStatus = 0x51;
constexpr size_t kHeaderBytes = 12;
constexpr size_t kSampleBytes = 12;
constexpr size_t kCrcBytes = 2;
constexpr uint8_t kMaxSamples = 19;
constexpr size_t kStatusBytes = 28;
constexpr size_t kMaxPacketBytes = kHeaderBytes + kSampleBytes * kMaxSamples + kCrcBytes;   // 242

namespace data_flag {
constexpr uint8_t kRetx = 0x01, kEpochStart = 0x02, kSensorOverrun = 0x04, kBacklog = 0x08;
}
namespace status_flag {
constexpr uint8_t kImuOk = 0x01, kLowBatt = 0x02, kSensorOverrun = 0x04, kRingOverflow = 0x08, kBadCmd = 0x10, kMtuTooSmall = 0x20;
constexpr uint8_t kLatchedMask = kSensorOverrun | kRingOverflow | kBadCmd;
}
enum class State : uint8_t { Idle = 0, Streaming = 1, StoppedWithData = 2, ImuError = 3 };
enum class Op : uint8_t { Start = 1, Stop = 2, Ack = 3, Resend = 4, Resume = 5, GetStatus = 6, SetRole = 7, Identify = 8, Park = 9 };
enum class Profile : uint8_t { Efficient = 0, Realtime = 1 };

// 128-bit UUIDs in BGAPI byte order (little-endian, i.e. the text form reversed)
// 5d3a000X-7b1e-4c2f-9a53-8e6f2b9c41d0
constexpr uint8_t kUuidService[16] = {0xd0, 0x41, 0x9c, 0x2b, 0x6f, 0x8e, 0x53, 0x9a, 0x2f, 0x4c, 0x1e, 0x7b, 0x01, 0x00, 0x3a, 0x5d};
constexpr uint8_t kUuidData[16] = {0xd0, 0x41, 0x9c, 0x2b, 0x6f, 0x8e, 0x53, 0x9a, 0x2f, 0x4c, 0x1e, 0x7b, 0x02, 0x00, 0x3a, 0x5d};
constexpr uint8_t kUuidCtrl[16] = {0xd0, 0x41, 0x9c, 0x2b, 0x6f, 0x8e, 0x53, 0x9a, 0x2f, 0x4c, 0x1e, 0x7b, 0x03, 0x00, 0x3a, 0x5d};
constexpr uint8_t kUuidStatus[16] = {0xd0, 0x41, 0x9c, 0x2b, 0x6f, 0x8e, 0x53, 0x9a, 0x2f, 0x4c, 0x1e, 0x7b, 0x04, 0x00, 0x3a, 0x5d};

// one IMU reading: ax ay az gx gy gz (int16, ±8 g / ±2000 dps) + device time in ms
struct Sample {
  int16_t v[6];
  uint32_t t_ms;
};
static_assert(sizeof(Sample) == 16, "Sample must stay 16 bytes (ring sizing)");

inline uint16_t crc16(const uint8_t* p, size_t n, uint16_t crc = 0xFFFF) {
  for (size_t i = 0; i < n; ++i) {
    crc ^= static_cast<uint16_t>(p[i]) << 8;
    for (int k = 0; k < 8; ++k) crc = (crc & 0x8000) ? static_cast<uint16_t>((crc << 1) ^ 0x1021) : static_cast<uint16_t>(crc << 1);
  }
  return crc;
}

inline void put16(uint8_t* p, uint16_t v) { p[0] = static_cast<uint8_t>(v); p[1] = static_cast<uint8_t>(v >> 8); }
inline void put32(uint8_t* p, uint32_t v) { for (int i = 0; i < 4; ++i) p[i] = static_cast<uint8_t>(v >> (8 * i)); }
inline uint16_t get16(const uint8_t* p) { return static_cast<uint16_t>(p[0] | (p[1] << 8)); }
inline uint32_t get32(const uint8_t* p) { return static_cast<uint32_t>(p[0]) | (static_cast<uint32_t>(p[1]) << 8) | (static_cast<uint32_t>(p[2]) << 16) | (static_cast<uint32_t>(p[3]) << 24); }

constexpr size_t packetBytes(uint8_t n) { return kHeaderBytes + kSampleBytes * n + kCrcBytes; }
// samples per notification for an ATT MTU (notification payload = MTU − 3)
constexpr uint8_t maxSamplesForMtu(uint16_t mtu) {
  return mtu < 17 + kSampleBytes ? 0 : ((mtu - 17) / kSampleBytes > kMaxSamples ? kMaxSamples : static_cast<uint8_t>((mtu - 17) / kSampleBytes));
}

// samples: n Samples, the first with sequence number seq. Returns bytes written (0 on bad n / small buffer).
inline size_t buildDataPacket(uint8_t* out, size_t cap, uint8_t flags, uint8_t epoch, uint32_t seq, const Sample* samples, uint8_t n) {
  if (n < 1 || n > kMaxSamples || cap < packetBytes(n)) return 0;
  out[0] = kTypeData; out[1] = flags; out[2] = epoch; out[3] = n;
  put32(out + 4, seq);
  put32(out + 8, samples[0].t_ms);
  uint8_t* p = out + kHeaderBytes;
  for (uint8_t i = 0; i < n; ++i)
    for (int k = 0; k < 6; ++k, p += 2) put16(p, static_cast<uint16_t>(samples[i].v[k]));
  const size_t end = kHeaderBytes + kSampleBytes * n;
  put16(out + end, crc16(out, end));
  return end + kCrcBytes;
}

struct StatusFields {
  State state;
  uint8_t epoch, flags;
  uint16_t boot_id;
  uint8_t odr, profile;
  uint32_t head_seq, tail_seq, lost_samples;
  uint16_t battery_mv;
  uint8_t battery_pct, role, full_scale, fw;
};

inline size_t buildStatus(uint8_t* out, size_t cap, const StatusFields& s) {
  if (cap < kStatusBytes) return 0;
  out[0] = kTypeStatus; out[1] = static_cast<uint8_t>(s.state); out[2] = s.epoch; out[3] = s.flags;
  put16(out + 4, s.boot_id);
  out[6] = s.odr; out[7] = s.profile;
  put32(out + 8, s.head_seq); put32(out + 12, s.tail_seq); put32(out + 16, s.lost_samples);
  put16(out + 20, s.battery_mv);
  out[22] = s.battery_pct; out[23] = s.role; out[24] = s.full_scale; out[25] = s.fw;
  put16(out + 26, crc16(out, 26));
  return kStatusBytes;
}

struct Command {
  bool ok;
  Op op;
  uint8_t a;       // START odr | ACK/RESEND/RESUME epoch | SET_ROLE role | IDENTIFY seconds
  uint8_t b;       // START profile
  uint32_t seq;    // ACK / RESEND / RESUME
  uint16_t count;  // RESEND
};

inline Command parseCommand(const uint8_t* p, size_t n) {
  Command c{false, Op::GetStatus, 0, 0, 0, 0};
  if (n < 1) return c;
  c.op = static_cast<Op>(p[0]);
  switch (c.op) {
    case Op::Start: if (n == 3) { c.a = p[1]; c.b = p[2]; c.ok = c.a >= 1 && c.a <= 4 && c.b <= 1; } break;
    case Op::Stop: case Op::GetStatus: case Op::Park: c.ok = n == 1; break;
    case Op::Ack: case Op::Resume: if (n == 6) { c.a = p[1]; c.seq = get32(p + 2); c.ok = true; } break;
    case Op::Resend: if (n == 8) { c.a = p[1]; c.seq = get32(p + 2); c.count = get16(p + 6); c.ok = true; } break;
    case Op::SetRole: if (n == 2) { c.a = p[1]; c.ok = c.a <= 7; } break;
    case Op::Identify: if (n == 2) { c.a = p[1]; c.ok = true; } break;
    default: break;
  }
  return c;
}

// wrap-safe "a < b" for 32-bit sequence numbers (valid while |a − b| < 2^31)
inline bool seqLess(uint32_t a, uint32_t b) { return static_cast<int32_t>(a - b) < 0; }

}  // namespace stepd
