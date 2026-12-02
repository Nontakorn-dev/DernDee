//! Zero-dependency pure-Rust WebAssembly ABI exposing the canonical StepD MG24 core
//! (`stepd-core` + `stepd-imu`: CRC-16, packet codecs, lossless ARQ `Mg24Reassembler`,
//! and gravity-vector `TiltTracker`) to mobile/iPad/web clients and Node.js tests.

use serde::Serialize;
use std::cell::RefCell;
use std::collections::HashMap;
use stepd_core::Vec3;
use stepd_imu::{
    crc16_ccitt_false, decode_mg24_data, decode_mg24_status, Mg24OdrCode, Mg24Reassembler,
    Mg24StatusPacket, ReassembledSample, ReassemblerOutput, TiltTracker,
};

struct WasmState {
    next_id: u32,
    tilts: HashMap<u32, TiltTracker>,
    reassemblers: HashMap<u32, Mg24Reassembler>,
    scratch: Vec<u8>,
    result: Vec<u8>,
}

impl WasmState {
    fn new() -> Self {
        Self {
            next_id: 1,
            tilts: HashMap::new(),
            reassemblers: HashMap::new(),
            scratch: Vec::with_capacity(512),
            result: Vec::new(),
        }
    }

    fn alloc_id(&mut self) -> u32 {
        let id = self.next_id;
        self.next_id = self.next_id.wrapping_add(1).max(1);
        id
    }

    fn set_json<T: Serialize>(&mut self, val: &T) -> u32 {
        self.result = serde_json::to_vec(val).unwrap_or_default();
        self.result.len() as u32
    }
}

thread_local! {
    static STATE: RefCell<WasmState> = RefCell::new(WasmState::new());
}

#[derive(Serialize)]
struct JsSample {
    epoch: u8,
    seq: u32,
    #[serde(rename = "tMs")]
    t_ms: u32,
    flags: u8,
    s: [i16; 6],
}

impl From<&ReassembledSample> for JsSample {
    fn from(v: &ReassembledSample) -> Self {
        Self {
            epoch: v.epoch,
            seq: v.seq,
            t_ms: v.t_ms,
            flags: v.flags,
            s: [v.raw.ax, v.raw.ay, v.raw.az, v.raw.gx, v.raw.gy, v.raw.gz],
        }
    }
}

#[derive(Serialize)]
struct JsStatus {
    ok: bool,
    fw: u8,
    role: u8,
    state: u8,
    odr: u8,
    profile: u8,
    fs: u8,
    epoch: u8,
    #[serde(rename = "bootId")]
    boot_id: u16,
    #[serde(rename = "headSeq")]
    head_seq: u32,
    #[serde(rename = "tailSeq")]
    tail_seq: u32,
    #[serde(rename = "lostSamples")]
    lost_samples: u32,
    #[serde(rename = "batteryMv")]
    battery_mv: u16,
    #[serde(rename = "batteryPct")]
    battery_pct: u8,
    flags: u8,
}

impl From<Mg24StatusPacket> for JsStatus {
    fn from(st: Mg24StatusPacket) -> Self {
        Self {
            ok: true,
            fw: st.fw_version,
            role: st.role,
            state: st.state as u8,
            odr: st.odr,
            profile: st.profile,
            fs: st.full_scale,
            epoch: st.epoch,
            boot_id: st.boot_id,
            head_seq: st.head_seq,
            tail_seq: st.tail_seq,
            lost_samples: st.lost_samples,
            battery_mv: st.battery_mv,
            battery_pct: st.battery_pct,
            flags: st.flags,
        }
    }
}

#[derive(Serialize)]
struct JsGap {
    epoch: u8,
    #[serde(rename = "fromSeq")]
    from_seq: u32,
    count: u32,
    reason: &'static str,
}

#[derive(Serialize)]
struct JsStats {
    packets: u64,
    bad: u64,
    duplicates: u64,
    retransmitted: u64,
    delivered: u64,
    lost: u64,
    gaps: u64,
    resends: u64,
    resumes: u64,
}

#[derive(Serialize)]
struct JsRxEventBatch {
    ok: bool,
    epoch: Option<u8>,
    next: u32,
    stats: JsStats,
    live: Vec<JsSample>,
    ordered: Vec<JsSample>,
    gaps: Vec<JsGap>,
    ctrl: Vec<Vec<u8>>,
    status: Option<JsStatus>,
}

fn build_batch(rx: &Mg24Reassembler, out: ReassemblerOutput, ok: bool) -> JsRxEventBatch {
    JsRxEventBatch {
        ok,
        epoch: rx.epoch(),
        next: rx.next_seq(),
        stats: JsStats {
            packets: rx.stats.packets,
            bad: rx.stats.bad_packets,
            duplicates: rx.stats.duplicates,
            retransmitted: rx.stats.retransmitted,
            delivered: rx.stats.delivered,
            lost: rx.stats.lost,
            gaps: rx.stats.gaps,
            resends: rx.stats.resends,
            resumes: rx.stats.resumes,
        },
        live: out.live.iter().map(JsSample::from).collect(),
        ordered: out.ordered.iter().map(JsSample::from).collect(),
        gaps: out
            .gaps
            .into_iter()
            .map(|g| JsGap {
                epoch: g.epoch,
                from_seq: g.from_seq,
                count: g.count,
                reason: g.reason,
            })
            .collect(),
        ctrl: out.ctrl_commands,
        status: out.status.map(JsStatus::from),
    }
}

/* ---------- Linear Memory Scratch & Result Buffer ---------- */

#[no_mangle]
pub extern "C" fn stepd_input_ptr(len: u32) -> *mut u8 {
    STATE.with(|s| {
        let mut st = s.borrow_mut();
        st.scratch.resize(len as usize, 0);
        st.scratch.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn stepd_result_ptr() -> *const u8 {
    STATE.with(|s| s.borrow().result.as_ptr())
}

#[no_mangle]
pub extern "C" fn stepd_result_len() -> u32 {
    STATE.with(|s| s.borrow().result.len() as u32)
}

/* ---------- CRC-16 & Packet Codecs ---------- */

#[no_mangle]
pub extern "C" fn stepd_crc16(len: u32) -> u32 {
    STATE.with(|s| {
        let st = s.borrow();
        let n = (len as usize).min(st.scratch.len());
        u32::from(crc16_ccitt_false(&st.scratch[..n]))
    })
}

#[derive(Serialize)]
struct JsDataDecode {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    reason: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    epoch: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    flags: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    n: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    seq: Option<u32>,
    #[serde(rename = "tMs", skip_serializing_if = "Option::is_none")]
    t_ms: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    samples: Option<Vec<i16>>,
}

#[no_mangle]
pub extern "C" fn stepd_decode_data(len: u32) -> u32 {
    STATE.with(|s| {
        let mut st = s.borrow_mut();
        let n = (len as usize).min(st.scratch.len());
        let resp = match decode_mg24_data(&st.scratch[..n]) {
            Ok(pkt) => {
                let mut flat = Vec::with_capacity(pkt.samples.len() * 6);
                for smp in &pkt.samples {
                    flat.extend_from_slice(&[smp.ax, smp.ay, smp.az, smp.gx, smp.gy, smp.gz]);
                }
                JsDataDecode {
                    ok: true,
                    reason: None,
                    epoch: Some(pkt.epoch),
                    flags: Some(pkt.flags),
                    n: Some(pkt.samples.len()),
                    seq: Some(pkt.seq),
                    t_ms: Some(pkt.t_ms),
                    samples: Some(flat),
                }
            }
            Err(err) => JsDataDecode {
                ok: false,
                reason: Some(err.to_string()),
                epoch: None,
                flags: None,
                n: None,
                seq: None,
                t_ms: None,
                samples: None,
            },
        };
        st.set_json(&resp)
    })
}

#[derive(Serialize)]
struct JsStatusErr {
    ok: bool,
    reason: String,
}

#[no_mangle]
pub extern "C" fn stepd_decode_status(len: u32) -> u32 {
    STATE.with(|s| {
        let mut st = s.borrow_mut();
        let n = (len as usize).min(st.scratch.len());
        match decode_mg24_status(&st.scratch[..n]) {
            Ok(pkt) => st.set_json(&JsStatus::from(pkt)),
            Err(err) => st.set_json(&JsStatusErr {
                ok: false,
                reason: err.to_string(),
            }),
        }
    })
}

/* ---------- TiltTracker Handle API ---------- */

#[no_mangle]
pub extern "C" fn stepd_tilt_create(tau_s: f64, learn_deg: f64) -> u32 {
    STATE.with(|s| {
        let mut st = s.borrow_mut();
        let id = st.alloc_id();
        st.tilts
            .insert(id, TiltTracker::with_params(tau_s, learn_deg, false));
        id
    })
}

#[no_mangle]
pub extern "C" fn stepd_tilt_destroy(id: u32) {
    STATE.with(|s| {
        s.borrow_mut().tilts.remove(&id);
    });
}

#[no_mangle]
pub extern "C" fn stepd_tilt_update(
    id: u32,
    ax: f64,
    ay: f64,
    az: f64,
    gx: f64,
    gy: f64,
    gz: f64,
    dt_s: f64,
) -> f64 {
    STATE.with(|s| {
        let mut st = s.borrow_mut();
        if let Some(tt) = st.tilts.get_mut(&id) {
            let (tilt, _) = tt.update(Vec3::new(ax, ay, az), Vec3::new(gx, gy, gz), dt_s);
            tilt
        } else {
            0.0
        }
    })
}

#[no_mangle]
pub extern "C" fn stepd_tilt_last_capture_done(id: u32) -> u32 {
    STATE.with(|s| {
        s.borrow()
            .tilts
            .get(&id)
            .map(|tt| u32::from(tt.last_capture_completed()))
            .unwrap_or(0)
    })
}

#[no_mangle]
pub extern "C" fn stepd_tilt_capture_neutral(id: u32, seconds: f64) {
    STATE.with(|s| {
        if let Some(tt) = s.borrow_mut().tilts.get_mut(&id) {
            tt.start_neutral_capture(seconds);
        }
    });
}

#[no_mangle]
pub extern "C" fn stepd_tilt_set_neutral(id: u32, x: f64, y: f64, z: f64) {
    STATE.with(|s| {
        if let Some(tt) = s.borrow_mut().tilts.get_mut(&id) {
            tt.set_neutral(Vec3::new(x, y, z));
        }
    });
}

#[no_mangle]
pub extern "C" fn stepd_tilt_set_axis(id: u32, has_axis: u32, x: f64, y: f64, z: f64) {
    STATE.with(|s| {
        if let Some(tt) = s.borrow_mut().tilts.get_mut(&id) {
            tt.set_axis(if has_axis != 0 {
                Some(Vec3::new(x, y, z))
            } else {
                None
            });
        }
    });
}

#[no_mangle]
pub extern "C" fn stepd_tilt_resync(id: u32) {
    STATE.with(|s| {
        if let Some(tt) = s.borrow_mut().tilts.get_mut(&id) {
            tt.resync();
        }
    });
}

#[no_mangle]
pub extern "C" fn stepd_tilt_calibrated(id: u32) -> u32 {
    STATE.with(|s| {
        s.borrow()
            .tilts
            .get(&id)
            .map(|tt| u32::from(tt.is_calibrated()))
            .unwrap_or(0)
    })
}

#[no_mangle]
pub extern "C" fn stepd_tilt_value(id: u32) -> f64 {
    STATE.with(|s| s.borrow().tilts.get(&id).map(|tt| tt.tilt_deg()).unwrap_or(0.0))
}

#[no_mangle]
pub extern "C" fn stepd_tilt_lean_x(id: u32) -> f64 {
    STATE.with(|s| {
        s.borrow()
            .tilts
            .get(&id)
            .map(|tt| tt.lean_deg()[0])
            .unwrap_or(0.0)
    })
}

#[no_mangle]
pub extern "C" fn stepd_tilt_lean_y(id: u32) -> f64 {
    STATE.with(|s| {
        s.borrow()
            .tilts
            .get(&id)
            .map(|tt| tt.lean_deg()[1])
            .unwrap_or(0.0)
    })
}

/* ---------- Lossless Mg24Reassembler Handle API ---------- */

#[no_mangle]
pub extern "C" fn stepd_rx_create(
    retry_ms: i64,
    max_retries: u32,
    ack_ms: i64,
    stall_ms: i64,
    pending_cap: u32,
) -> u32 {
    STATE.with(|s| {
        let mut st = s.borrow_mut();
        let id = st.alloc_id();
        st.reassemblers.insert(
            id,
            Mg24Reassembler::with_config(
                retry_ms,
                max_retries.min(255) as u8,
                ack_ms,
                stall_ms,
                pending_cap as usize,
            ),
        );
        id
    })
}

#[no_mangle]
pub extern "C" fn stepd_rx_destroy(id: u32) {
    STATE.with(|s| {
        s.borrow_mut().reassemblers.remove(&id);
    });
}

#[no_mangle]
pub extern "C" fn stepd_rx_reset(id: u32) {
    STATE.with(|s| {
        if let Some(rx) = s.borrow_mut().reassemblers.get_mut(&id) {
            rx.reset();
        }
    });
}

#[no_mangle]
pub extern "C" fn stepd_rx_set_odr(id: u32, odr_code: u32) {
    STATE.with(|s| {
        if let Some(rx) = s.borrow_mut().reassemblers.get_mut(&id) {
            rx.set_odr_code(odr_code as u8);
        }
    });
}

#[no_mangle]
pub extern "C" fn stepd_rx_begin_stream(id: u32, odr_code: u32) -> u32 {
    STATE.with(|s| {
        let mut st = s.borrow_mut();
        let batch = st.reassemblers.get_mut(&id).map(|rx| {
            let odr = Mg24OdrCode::from_u8(odr_code as u8).unwrap_or(Mg24OdrCode::Hz104);
            let out = rx.begin_stream(odr);
            build_batch(rx, out, true)
        });
        match batch {
            Some(b) => st.set_json(&b),
            None => 0,
        }
    })
}

#[no_mangle]
pub extern "C" fn stepd_rx_handle_data(id: u32, len: u32, now_ms: f64) -> u32 {
    STATE.with(|s| {
        let mut st = s.borrow_mut();
        let n = (len as usize).min(st.scratch.len());
        let bytes = st.scratch[..n].to_vec();
        let batch = st.reassemblers.get_mut(&id).map(|rx| {
            let prev_bad = rx.stats.bad_packets;
            let prev_pkts = rx.stats.packets;
            let out = rx.handle_data(&bytes, now_ms.max(0.0) as u64);
            let ok = rx.stats.bad_packets == prev_bad && rx.stats.packets > prev_pkts;
            build_batch(rx, out, ok)
        });
        match batch {
            Some(b) => st.set_json(&b),
            None => 0,
        }
    })
}

#[no_mangle]
pub extern "C" fn stepd_rx_handle_status(id: u32, len: u32, now_ms: f64) -> u32 {
    STATE.with(|s| {
        let mut st = s.borrow_mut();
        let n = (len as usize).min(st.scratch.len());
        let bytes = st.scratch[..n].to_vec();
        let batch = st.reassemblers.get_mut(&id).map(|rx| {
            let out = rx.handle_status(&bytes, now_ms.max(0.0) as u64);
            let ok = out.status.is_some();
            build_batch(rx, out, ok)
        });
        match batch {
            Some(b) => st.set_json(&b),
            None => 0,
        }
    })
}

#[no_mangle]
pub extern "C" fn stepd_rx_on_connected(id: u32, now_ms: f64) -> u32 {
    STATE.with(|s| {
        let mut st = s.borrow_mut();
        let batch = st.reassemblers.get_mut(&id).map(|rx| {
            let out = rx.on_connected(now_ms.max(0.0) as u64);
            build_batch(rx, out, true)
        });
        match batch {
            Some(b) => st.set_json(&b),
            None => 0,
        }
    })
}

#[no_mangle]
pub extern "C" fn stepd_rx_on_disconnected(id: u32) {
    STATE.with(|s| {
        if let Some(rx) = s.borrow_mut().reassemblers.get_mut(&id) {
            rx.on_disconnected();
        }
    });
}

#[no_mangle]
pub extern "C" fn stepd_rx_tick(id: u32, now_ms: f64) -> u32 {
    STATE.with(|s| {
        let mut st = s.borrow_mut();
        let batch = st.reassemblers.get_mut(&id).map(|rx| {
            let out = rx.tick(now_ms.max(0.0) as u64);
            build_batch(rx, out, true)
        });
        match batch {
            Some(b) => st.set_json(&b),
            None => 0,
        }
    })
}

#[no_mangle]
pub extern "C" fn stepd_rx_close_stream(id: u32) -> u32 {
    STATE.with(|s| {
        let mut st = s.borrow_mut();
        let batch = st.reassemblers.get_mut(&id).map(|rx| {
            let out = rx.begin_stream(Mg24OdrCode::Hz104);
            build_batch(rx, out, true)
        });
        match batch {
            Some(b) => st.set_json(&b),
            None => 0,
        }
    })
}
