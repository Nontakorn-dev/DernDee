use crate::mg24_protocol::{
    data_flag, decode_mg24_data, decode_mg24_status, encode_cmd_ack, encode_cmd_resend,
    encode_cmd_resume, Mg24OdrCode, Mg24RawSample, Mg24State, Mg24StatusPacket,
};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ReassembledSample {
    pub epoch: u8,
    pub seq: u32,
    pub t_ms: u32,
    pub flags: u8,
    pub raw: Mg24RawSample,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GapReport {
    pub epoch: u8,
    pub from_seq: u32,
    pub count: u32,
    pub reason: &'static str,
}

#[derive(Debug, Default, Clone)]
pub struct ReassemblerStats {
    pub packets: u64,
    pub bad_packets: u64,
    pub duplicates: u64,
    pub retransmitted: u64,
    pub delivered: u64,
    pub lost: u64,
    pub gaps: u64,
    pub resends: u64,
    pub resumes: u64,
}

#[derive(Debug, Default)]
pub struct ReassemblerOutput {
    /// Immediate live-edge samples (newer than anything seen) for low-latency game rendering.
    pub live: Vec<ReassembledSample>,
    /// Strictly sequential, exact-once in-order samples for gait analytics & lossless datasets.
    pub ordered: Vec<ReassembledSample>,
    /// Explicitly accounted unrecoverable gaps.
    pub gaps: Vec<GapReport>,
    /// CTRL wire commands to write back to the MG24 sensor (ACK / RESEND / RESUME).
    pub ctrl_commands: Vec<Vec<u8>>,
    /// Decoded status packet when `handle_status` was invoked.
    pub status: Option<Mg24StatusPacket>,
}

#[derive(Debug, Clone)]
struct HoleState {
    from: u32,
    to: u32,
    retries: u8,
    last_at_ms: i64,
}

/// Pure, timer-free Rust implementation of the MG24 lossless delivery contract
/// (`docs/stepd-sensor-protocol.md` §Delivery & `shared/sensor/reassembler.js`).
#[derive(Debug)]
pub struct Mg24Reassembler {
    retry_ms: i64,
    max_retries: u8,
    ack_ms: i64,
    stall_ms: i64,
    pending_cap: usize,

    pub stats: ReassemblerStats,
    pub connected: bool,
    pub status: Option<Mg24StatusPacket>,
    stale_epoch: Option<u8>,
    epoch: Option<u8>,
    next: u32,
    highest: Option<u32>,
    pending: BTreeMap<u32, ReassembledSample>,
    head: u32,
    hole: Option<HoleState>,
    last_ack_at_ms: i64,
    acked_next: Option<u32>,
    last_data_at_ms: i64,
    last_resume_at_ms: i64,
    period_ms: f64,
}

impl Default for Mg24Reassembler {
    fn default() -> Self {
        Self::new()
    }
}

impl Mg24Reassembler {
    pub fn new() -> Self {
        Self::with_config(400, 5, 1000, 600, 8192)
    }

    pub fn with_config(
        retry_ms: i64,
        max_retries: u8,
        ack_ms: i64,
        stall_ms: i64,
        pending_cap: usize,
    ) -> Self {
        Self {
            retry_ms,
            max_retries,
            ack_ms,
            stall_ms,
            pending_cap,
            stats: ReassemblerStats::default(),
            connected: true,
            status: None,
            stale_epoch: None,
            epoch: None,
            next: 0,
            highest: None,
            pending: BTreeMap::new(),
            head: 0,
            hole: None,
            last_ack_at_ms: i64::MIN / 4,
            acked_next: None,
            last_data_at_ms: i64::MIN / 4,
            last_resume_at_ms: i64::MIN / 4,
            period_ms: 1000.0 / 104.0,
        }
    }

    pub fn reset(&mut self) {
        self.reset_stream_state();
    }

    pub fn epoch(&self) -> Option<u8> {
        self.epoch
    }

    pub fn next_seq(&self) -> u32 {
        self.next
    }

    pub fn set_odr_code(&mut self, code: u8) {
        if let Some(odr) = Mg24OdrCode::from_u8(code) {
            self.period_ms = 1000.0 / odr.hz();
        }
    }

    pub fn begin_stream(&mut self, odr: Mg24OdrCode) -> ReassemblerOutput {
        let mut out = ReassemblerOutput::default();
        self.close_stream("restart", &mut out);
        self.stale_epoch = self.status.map(|s| s.epoch);
        self.reset_stream_state();
        self.period_ms = 1000.0 / odr.hz();
        out
    }

    pub fn handle_data(&mut self, bytes: &[u8], now_ms: u64) -> ReassemblerOutput {
        let mut out = ReassemblerOutput::default();
        let now = now_ms as i64;
        let pkt = match decode_mg24_data(bytes) {
            Ok(p) => p,
            Err(_) => {
                self.stats.bad_packets += 1;
                return out;
            }
        };
        if self.epoch.is_none() && self.stale_epoch == Some(pkt.epoch) {
            return out;
        }
        self.stats.packets += 1;
        if self.epoch != Some(pkt.epoch) {
            if self.epoch.is_some() {
                self.close_stream("epoch", &mut out);
            }
            self.reset_stream_state();
            self.epoch = Some(pkt.epoch);
            self.stale_epoch = None;
            self.next = 0;
        }
        if (pkt.flags & data_flag::RETX) != 0 {
            self.stats.retransmitted += pkt.samples.len() as u64;
        }
        self.last_data_at_ms = now;

        for (i, raw) in pkt.samples.into_iter().enumerate() {
            let seq = pkt.seq.wrapping_add(i as u32);
            if seq < self.next || self.pending.contains_key(&seq) {
                self.stats.duplicates += 1;
                continue;
            }
            let sample = ReassembledSample {
                epoch: pkt.epoch,
                seq,
                t_ms: pkt.t_ms.wrapping_add((i as f64 * self.period_ms).round() as u32),
                flags: pkt.flags,
                raw,
            };
            self.pending.insert(seq, sample);
            if self.highest.is_none_or(|h| seq > h) {
                self.highest = Some(seq);
                out.live.push(sample);
            }
        }

        self.flush(&mut out);
        if self.pending.len() > self.pending_cap {
            self.give_up_hole("overflow", &mut out);
        }
        self.check_hole(now, &mut out);
        out
    }

    pub fn handle_status(&mut self, bytes: &[u8], now_ms: u64) -> ReassemblerOutput {
        let mut out = ReassemblerOutput::default();
        let now = now_ms as i64;
        let st = match decode_mg24_status(bytes) {
            Ok(s) => s,
            Err(_) => {
                self.stats.bad_packets += 1;
                return out;
            }
        };
        let prev = self.status;
        self.status = Some(st);
        self.set_odr_code(st.odr);
        out.status = Some(st);

        if prev.is_some_and(|p| p.boot_id != st.boot_id) && self.epoch.is_some() {
            self.close_stream("reboot", &mut out);
            self.reset_stream_state();
            return out;
        }

        if self.epoch.is_none() {
            if self.stale_epoch == Some(st.epoch) {
                return out;
            }
            if matches!(st.state, Mg24State::Streaming | Mg24State::StoppedWithData) {
                self.epoch = Some(st.epoch);
                self.stale_epoch = None;
                self.next = 0;
            } else {
                return out;
            }
        }

        if self.epoch != Some(st.epoch) {
            if self.stale_epoch == Some(st.epoch) {
                return out;
            }
            self.close_stream("epoch", &mut out);
            self.reset_stream_state();
            return out;
        }

        self.head = self.head.max(st.head_seq);
        if st.tail_seq > self.next {
            self.expire_below(st.tail_seq, "expired", &mut out);
        }
        self.check_hole(now, &mut out);
        self.check_stall(now, &mut out);
        out
    }

    pub fn on_connected(&mut self, now_ms: u64) -> ReassemblerOutput {
        let mut out = ReassemblerOutput::default();
        self.connected = true;
        if self.epoch.is_some() {
            self.send_resume(now_ms as i64, &mut out);
        }
        if let Some(h) = self.hole.as_mut() {
            h.retries = 0;
            h.last_at_ms = i64::MIN / 4;
        }
        out
    }

    pub fn on_disconnected(&mut self) {
        self.connected = false;
    }

    pub fn tick(&mut self, now_ms: u64) -> ReassemblerOutput {
        let mut out = ReassemblerOutput::default();
        if !self.connected || self.epoch.is_none() {
            return out;
        }
        let now = now_ms as i64;
        self.check_hole(now, &mut out);
        self.check_stall(now, &mut out);
        if self.acked_next != Some(self.next) && now - self.last_ack_at_ms >= self.ack_ms {
            if let Some(ep) = self.epoch {
                out.ctrl_commands.push(encode_cmd_ack(ep, self.next));
                self.acked_next = Some(self.next);
                self.last_ack_at_ms = now;
            }
        }
        out
    }

    fn reset_stream_state(&mut self) {
        self.epoch = None;
        self.next = 0;
        self.highest = None;
        self.pending.clear();
        self.head = 0;
        self.hole = None;
        self.last_ack_at_ms = i64::MIN / 4;
        self.acked_next = None;
        self.last_data_at_ms = i64::MIN / 4;
        self.last_resume_at_ms = i64::MIN / 4;
    }

    fn send_resume(&mut self, now: i64, out: &mut ReassemblerOutput) {
        if let Some(ep) = self.epoch {
            out.ctrl_commands.push(encode_cmd_resume(ep, self.next));
            self.stats.resumes += 1;
            self.last_resume_at_ms = now;
        }
    }

    fn flush(&mut self, out: &mut ReassemblerOutput) {
        while let Some(s) = self.pending.remove(&self.next) {
            self.next = self.next.wrapping_add(1);
            self.stats.delivered += 1;
            out.ordered.push(s);
        }
        if self.hole.as_ref().is_some_and(|h| self.next >= h.to) {
            self.hole = None;
        }
    }

    fn emit_gap(&mut self, from_seq: u32, count: u32, reason: &'static str, out: &mut ReassemblerOutput) {
        if count == 0 {
            return;
        }
        if let Some(ep) = self.epoch {
            self.stats.gaps += 1;
            self.stats.lost += u64::from(count);
            out.gaps.push(GapReport {
                epoch: ep,
                from_seq,
                count,
                reason,
            });
        }
    }

    fn expire_below(&mut self, seq: u32, reason: &'static str, out: &mut ReassemblerOutput) {
        while self.next < seq {
            if self.pending.contains_key(&self.next) {
                self.flush(out);
                continue;
            }
            let mut end = self.next;
            while end < seq && !self.pending.contains_key(&end) {
                end += 1;
            }
            self.emit_gap(self.next, end - self.next, reason, out);
            self.next = end;
            self.flush(out);
        }
        self.hole = None;
    }

    fn give_up_hole(&mut self, reason: &'static str, out: &mut ReassemblerOutput) {
        let Some(&to) = self.pending.keys().next() else {
            return;
        };
        if to > self.next {
            self.emit_gap(self.next, to - self.next, reason, out);
            self.next = to;
        }
        self.hole = None;
        self.flush(out);
    }

    fn check_hole(&mut self, now: i64, out: &mut ReassemblerOutput) {
        let Some(&to) = self.pending.keys().next() else {
            self.hole = None;
            return;
        };
        if to <= self.next {
            self.flush(out);
            return;
        }
        match self.hole.as_mut() {
            Some(h) if self.next > h.from && self.next < h.to => {
                h.from = self.next;
                h.to = to;
                h.retries = 0;
                h.last_at_ms = now;
            }
            Some(h) if h.from == self.next => {
                h.to = to;
            }
            _ => {
                self.hole = Some(HoleState {
                    from: self.next,
                    to,
                    retries: 0,
                    last_at_ms: i64::MIN / 4,
                });
            }
        }
        if !self.connected {
            return;
        }
        let should_give_up = self
            .hole
            .as_ref()
            .is_some_and(|h| now - h.last_at_ms >= self.retry_ms && h.retries >= self.max_retries);
        if should_give_up {
            self.give_up_hole("timeout", out);
            return;
        }
        if let Some(h) = self.hole.as_mut() {
            if now - h.last_at_ms >= self.retry_ms {
                h.retries += 1;
                h.last_at_ms = now;
                self.stats.resends += 1;
                let count = (h.to - h.from).min(u32::from(u16::MAX)) as u16;
                if let Some(ep) = self.epoch {
                    out.ctrl_commands
                        .push(encode_cmd_resend(ep, h.from, count));
                }
            }
        }
    }

    fn check_stall(&mut self, now: i64, out: &mut ReassemblerOutput) {
        if !self.connected || !self.pending.is_empty() {
            return;
        }
        let seen = self.highest.map(|h| h + 1).unwrap_or(0);
        if self.head > seen
            && now - self.last_data_at_ms > self.stall_ms
            && now - self.last_resume_at_ms > self.stall_ms
        {
            self.send_resume(now, out);
        }
    }

    fn close_stream(&mut self, reason: &'static str, out: &mut ReassemblerOutput) {
        if self.epoch.is_none() {
            return;
        }
        let end = self.head.max(self.highest.map(|h| h + 1).unwrap_or(0));
        self.expire_below(end, reason, out);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mg24_protocol::{encode_mg24_data, Mg24DataPacket};

    fn make_pkt(epoch: u8, seq: u32, n: usize, flags: u8) -> Vec<u8> {
        let samples = (0..n)
            .map(|i| Mg24RawSample {
                ax: (seq + i as u32) as i16,
                ay: 0,
                az: 4096,
                gx: 0,
                gy: 0,
                gz: 0,
            })
            .collect();
        encode_mg24_data(&Mg24DataPacket {
            flags,
            epoch,
            seq,
            t_ms: seq * 10,
            samples,
        })
        .unwrap()
    }

    #[test]
    fn reassembler_recovers_missing_packet_via_resend_and_delivers_exact_once() {
        let mut rx = Mg24Reassembler::new();
        // Deliver seq 0..2
        let o1 = rx.handle_data(&make_pkt(1, 0, 2, 0), 100);
        assert_eq!(o1.ordered.len(), 2);
        assert_eq!(o1.live.len(), 2);

        // Drop seq 2..4; deliver seq 4..6 -> must trigger RESEND [2, count=2]
        let o2 = rx.handle_data(&make_pkt(1, 4, 2, 0), 150);
        assert_eq!(o2.live.len(), 2);
        assert!(o2.ordered.is_empty());
        assert_eq!(o2.ctrl_commands.len(), 1);
        assert_eq!(o2.ctrl_commands[0][0], 0x04); // RESEND

        // Retransmit seq 2..4 -> ordered stream flushes 2, 3, 4, 5 in exact order!
        let o3 = rx.handle_data(&make_pkt(1, 2, 2, data_flag::RETX), 200);
        let seqs: Vec<u32> = o3.ordered.iter().map(|s| s.seq).collect();
        assert_eq!(seqs, vec![2, 3, 4, 5]);
        assert!(o3.live.is_empty(), "retransmitted older samples must not re-fire live");
        assert_eq!(rx.stats.delivered, 6);
        assert_eq!(rx.stats.lost, 0);
    }
}
