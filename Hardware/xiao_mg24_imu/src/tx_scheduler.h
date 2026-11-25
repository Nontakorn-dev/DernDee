// What to notify next: RESEND ranges first (≤ 8, merged), then backlog / live data from txSeq.
// The caller builds the packet from plan(), hands it to the BLE stack, and calls commit() only
// when the stack accepted it — so nothing is skipped when the TX queue is full. Pure C++17.
#pragma once
#include "sample_ring.h"

namespace stepd {

struct PacketPlan {
  uint32_t seq;
  uint8_t n;
  uint8_t flags;
};

class TxScheduler {
 public:
  static constexpr uint8_t kMaxRanges = 8;

  void reset(uint32_t seq) { nq_ = 0; tx_ = seq; }
  uint32_t txSeq() const { return tx_; }
  uint8_t pendingRanges() const { return nq_; }

  // false → `from` is no longer in the ring (caller answers with STATUS so the client logs a gap)
  template <uint32_t N>
  bool addResend(uint32_t from, uint16_t count, const SampleRing<N>& ring) {
    if (seqLess(from, ring.tail())) return false;
    uint32_t to = from + count;
    if (seqLess(tx_, to)) to = tx_;            // not sent yet: it will go out anyway
    if (!seqLess(from, to)) return true;
    // insert sorted, then merge overlaps / neighbours
    uint8_t i = nq_;
    if (nq_ == kMaxRanges) { // full: widen the last range
      if (seqLess(q_[nq_ - 1].to, to)) q_[nq_ - 1].to = to;
      if (seqLess(from, q_[nq_ - 1].from)) q_[nq_ - 1].from = from;
      merge();
      return true;
    }
    while (i > 0 && seqLess(from, q_[i - 1].from)) { q_[i] = q_[i - 1]; --i; }
    q_[i] = {from, to};
    ++nq_;
    merge();
    return true;
  }

  template <uint32_t N>
  bool plan(const SampleRing<N>& ring, uint8_t maxN, uint8_t batch, bool flushAll, PacketPlan& out) {
    if (maxN == 0) return false;
    while (nq_) {
      Range& r = q_[0];
      if (seqLess(r.from, ring.tail())) r.from = ring.tail();
      if (!seqLess(r.from, r.to)) { pop(); continue; }
      const uint32_t left = r.to - r.from;
      out = {r.from, static_cast<uint8_t>(left < maxN ? left : maxN), data_flag::kRetx};
      return true;
    }
    if (seqLess(tx_, ring.tail())) tx_ = ring.tail();
    const uint32_t avail = ring.head() - tx_;
    if (avail == 0 || (avail < batch && !flushAll)) return false;
    uint8_t flags = avail > maxN ? data_flag::kBacklog : 0;
    if (tx_ == 0) flags |= data_flag::kEpochStart;
    out = {tx_, static_cast<uint8_t>(avail < maxN ? avail : maxN), flags};
    return true;
  }

  void commit(const PacketPlan& p) {
    if (p.flags & data_flag::kRetx) {
      if (!nq_) return;
      q_[0].from = p.seq + p.n;
      if (!seqLess(q_[0].from, q_[0].to)) pop();
    } else {
      tx_ = p.seq + p.n;
    }
  }

 private:
  struct Range { uint32_t from, to; };
  void pop() { for (uint8_t i = 1; i < nq_; ++i) q_[i - 1] = q_[i]; if (nq_) --nq_; }
  void merge() {
    uint8_t w = 0;
    for (uint8_t i = 0; i < nq_; ++i) {
      if (w && !seqLess(q_[w - 1].to, q_[i].from)) { if (seqLess(q_[w - 1].to, q_[i].to)) q_[w - 1].to = q_[i].to; }
      else q_[w++] = q_[i];
    }
    nq_ = w;
  }
  Range q_[kMaxRanges] = {};
  uint8_t nq_ = 0;
  uint32_t tx_ = 0;
};

}  // namespace stepd
