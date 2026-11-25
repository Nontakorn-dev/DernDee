// Host tests for the pure firmware core. Build & run (see ../README.md):
//   g++ -std=c++17 -Wall -Wextra -Werror -O1 -fsanitize=address,undefined -I ../src test_protocol.cpp -o test_protocol && ./test_protocol
// The golden vectors are byte-identical to tests/stepd-sensor-protocol.test.mjs in the web app.
#include <cstdio>
#include <cstring>
#include <string>

#include "stepd_protocol.h"
#include "sample_ring.h"
#include "tx_scheduler.h"

using namespace stepd;

static int failures = 0;
#define CHECK(cond) do { if (!(cond)) { std::printf("FAIL %s:%d  %s\n", __FILE__, __LINE__, #cond); ++failures; } } while (0)

static std::string hex(const uint8_t* p, size_t n) {
  static const char* d = "0123456789abcdef";
  std::string s;
  for (size_t i = 0; i < n; ++i) { s += d[p[i] >> 4]; s += d[p[i] & 15]; }
  return s;
}

static const char* kGoldenData = "d1020302e803000040e201000100feff0300fcff0500faffff7f0080000064009cff00104b39";
static const char* kGoldenStatus = "51010301efbe0301d0070000e803000005000000480f4e0123019642";

static void testCrc() {
  const char* s = "123456789";
  CHECK(crc16(reinterpret_cast<const uint8_t*>(s), 9) == 0x29B1);
}

static void testDataPacket() {
  Sample s[2] = {{{1, -2, 3, -4, 5, -6}, 123456}, {{32767, -32768, 0, 100, -100, 4096}, 123475}};
  uint8_t out[kMaxPacketBytes];
  const size_t n = buildDataPacket(out, sizeof out, data_flag::kEpochStart, 3, 1000, s, 2);
  CHECK(n == packetBytes(2));
  CHECK(hex(out, n) == kGoldenData);
  CHECK(buildDataPacket(out, sizeof out, 0, 0, 0, s, 0) == 0);
  CHECK(buildDataPacket(out, 20, 0, 0, 0, s, 2) == 0);
  CHECK(packetBytes(kMaxSamples) == 242);
}

static void testStatus() {
  StatusFields f{State::Streaming, 3, 0x01, 0xBEEF, 3, 1, 2000, 1000, 5, 3912, 78, 1, 0x23, 1};
  uint8_t out[kStatusBytes];
  CHECK(buildStatus(out, sizeof out, f) == kStatusBytes);
  CHECK(hex(out, kStatusBytes) == kGoldenStatus);
}

static void testCommands() {
  const uint8_t start[] = {0x01, 0x03, 0x01};
  Command c = parseCommand(start, sizeof start);
  CHECK(c.ok && c.op == Op::Start && c.a == 3 && c.b == 1);
  const uint8_t ack[] = {0x03, 0x03, 0xdc, 0x05, 0x00, 0x00};
  c = parseCommand(ack, sizeof ack);
  CHECK(c.ok && c.op == Op::Ack && c.a == 3 && c.seq == 1500);
  const uint8_t resend[] = {0x04, 0x03, 0xe8, 0x03, 0x00, 0x00, 0x26, 0x00};
  c = parseCommand(resend, sizeof resend);
  CHECK(c.ok && c.op == Op::Resend && c.seq == 1000 && c.count == 38);
  const uint8_t resume[] = {0x05, 0x03, 0xd2, 0x04, 0x00, 0x00};
  c = parseCommand(resume, sizeof resume);
  CHECK(c.ok && c.op == Op::Resume && c.seq == 1234);
  const uint8_t badOdr[] = {0x01, 0x09, 0x00};
  CHECK(!parseCommand(badOdr, sizeof badOdr).ok);
  const uint8_t shortAck[] = {0x03, 0x01};
  CHECK(!parseCommand(shortAck, sizeof shortAck).ok);
  const uint8_t unknown[] = {0x7f};
  CHECK(!parseCommand(unknown, sizeof unknown).ok);
  CHECK(!parseCommand(unknown, 0).ok);
}

static void testMtu() {
  CHECK(maxSamplesForMtu(247) == 19);
  CHECK(maxSamplesForMtu(23) == 0);
  for (uint16_t mtu = 29; mtu <= 517; ++mtu) CHECK(packetBytes(maxSamplesForMtu(mtu)) + 3 <= mtu);
}

static Sample mk(uint32_t i) { Sample s{}; s.v[0] = static_cast<int16_t>(i & 0x7fff); s.t_ms = i * 10; return s; }

static void testRing() {
  static SampleRing<64> r;
  r.reset();
  for (uint32_t i = 0; i < 70; ++i) r.push(mk(i));
  CHECK(r.head() == 70 && r.tail() == 6 && r.lost() == 6);
  CHECK(r.takeOverflow() && !r.takeOverflow());
  CHECK(!r.has(5) && r.has(6) && r.has(69) && !r.has(70));
  CHECK(r.get(69)->v[0] == 69);
  r.acknowledge(80);
  CHECK(r.ack() == 70);
  r.push(mk(70));
  CHECK(r.lost() == 6);
  Sample tmp[3];
  CHECK(r.copy(68, 3, tmp) && tmp[2].v[0] == 70);
  CHECK(!r.copy(69, 3, tmp));
}

static void testRingWrap() {
  // sequence numbers wrapping past 2^32 stay consistent
  static SampleRing<64> r;
  r.reset();
  for (uint32_t i = 0; i < 64; ++i) r.push(mk(i));
  CHECK(seqLess(0xFFFFFFF0u, 5u));
  CHECK(!seqLess(5u, 0xFFFFFFF0u));
}

static void testScheduler() {
  static SampleRing<64> r;
  r.reset();
  TxScheduler tx;
  tx.reset(0);
  PacketPlan p{};
  for (uint32_t i = 0; i < 5; ++i) r.push(mk(i));
  CHECK(!tx.plan(r, 19, 19, false, p));          // efficient batching waits for a full packet
  CHECK(tx.plan(r, 19, 19, true, p) && p.seq == 0 && p.n == 5 && (p.flags & data_flag::kEpochStart));
  // not committed (stack refused): the same plan comes back
  PacketPlan again{};
  CHECK(tx.plan(r, 19, 19, true, again) && again.seq == 0);
  tx.commit(p);
  CHECK(tx.txSeq() == 5);
  for (uint32_t i = 5; i < 50; ++i) r.push(mk(i));
  CHECK(tx.plan(r, 19, 2, false, p) && p.seq == 5 && p.n == 19 && (p.flags & data_flag::kBacklog));
  tx.commit(p);
  // resend ranges go first, merged
  CHECK(tx.addResend(10, 4, r));
  CHECK(tx.addResend(12, 6, r));
  CHECK(tx.pendingRanges() == 1);
  CHECK(tx.plan(r, 19, 2, false, p) && p.seq == 10 && p.n == 8 && (p.flags & data_flag::kRetx));
  tx.commit(p);
  CHECK(tx.pendingRanges() == 0);
  CHECK(tx.plan(r, 19, 2, false, p) && p.seq == 24 && !(p.flags & data_flag::kRetx));
  // a range beyond txSeq is ignored, one below tail is refused
  CHECK(tx.addResend(40, 5, r));
  CHECK(tx.pendingRanges() == 0);
  for (uint32_t i = 50; i < 200; ++i) r.push(mk(i));
  CHECK(!tx.addResend(20, 5, r));
  // txSeq below tail jumps to the tail (data already overwritten)
  CHECK(tx.plan(r, 19, 2, false, p) && p.seq == r.tail());
  // at most 8 ranges are kept
  tx.reset(r.head());
  for (uint32_t k = 0; k < 12; ++k) CHECK(tx.addResend(r.tail() + k * 3, 1, r));
  CHECK(tx.pendingRanges() <= TxScheduler::kMaxRanges);
  CHECK(!tx.plan(r, 0, 1, true, p));
}

int main() {
  testCrc();
  testDataPacket();
  testStatus();
  testCommands();
  testMtu();
  testRing();
  testRingWrap();
  testScheduler();
  if (failures) { std::printf("%d check(s) failed\n", failures); return 1; }
  std::printf("all firmware host tests passed\n");
  return 0;
}
