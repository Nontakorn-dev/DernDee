// Fixed ring of the newest N samples with lossless-delivery bookkeeping. Pure C++17.
//   head: next sequence number to produce   tail: oldest retained   ack: client has all < ack
// Overwriting a sample the client has not ACKed counts it as lost (reported in STATUS).
// Indices are free-running uint32 and compared wrap-safely; N must be a power of two.
#pragma once
#include "stepd_protocol.h"

namespace stepd {

template <uint32_t N>
class SampleRing {
  static_assert(N >= 64 && (N & (N - 1)) == 0, "ring size must be a power of two");

 public:
  void reset() { head_ = tail_ = ack_ = lost_ = 0; overflow_ = false; }

  void push(const Sample& s) {
    if (head_ - tail_ == N) {
      if (!seqLess(tail_, ack_)) { ++lost_; overflow_ = true; }
      ++tail_;
    }
    buf_[head_ & (N - 1)] = s;
    ++head_;
  }

  bool has(uint32_t seq) const { return static_cast<uint32_t>(seq - tail_) < static_cast<uint32_t>(head_ - tail_); }
  const Sample* get(uint32_t seq) const { return has(seq) ? &buf_[seq & (N - 1)] : nullptr; }
  // copy n consecutive samples starting at seq; false if any is missing
  bool copy(uint32_t seq, uint8_t n, Sample* out) const {
    for (uint8_t i = 0; i < n; ++i) { const Sample* s = get(seq + i); if (!s) return false; out[i] = *s; }
    return true;
  }

  void acknowledge(uint32_t seq) {
    if (seqLess(head_, seq)) seq = head_;
    if (seqLess(ack_, seq)) ack_ = seq;
  }

  bool takeOverflow() { const bool o = overflow_; overflow_ = false; return o; }

  uint32_t head() const { return head_; }
  uint32_t tail() const { return tail_; }
  uint32_t ack() const { return ack_; }
  uint32_t lost() const { return lost_; }
  uint32_t size() const { return head_ - tail_; }
  static constexpr uint32_t capacity() { return N; }

 private:
  Sample buf_[N];
  uint32_t head_ = 0, tail_ = 0, ack_ = 0, lost_ = 0;
  bool overflow_ = false;
};

}  // namespace stepd
