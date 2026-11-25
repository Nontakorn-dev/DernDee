// One finished (or stopped-early) set as a plain JSON record, schema "stepd.exercise.v1".
// Pure: no DOM, no storage, no network. The host decides whether and where to save it.
export const SCHEMA = 'stepd.exercise.v1';

const num = (x, digits = 2) => (Number.isFinite(x) ? Number(x.toFixed(digits)) : null);
const bandOf = (t) => {
  if (!t) return null;
  if (Array.isArray(t)) { const b = t.find(Boolean); return b ? bandOf(b) : null; }
  if (t.lo != null && t.hi != null) return { lo: num(t.lo), hi: num(t.hi) };
  if (t.dist != null) return { lo: num(t.dist - t.r), hi: num(t.dist + t.r), x: num(t.x), y: num(t.y) };
  return null;
};

function perRep(r, i) {
  return {
    rep: i + 1,
    success: !!r.success,
    peak: num(r.peak),
    hold: num(r.holdTime ?? null),
    rise: num(r.rise ?? null),
    lower: num(r.lower ?? null),
    eased: !!r.eased,
    band: bandOf(r.tgt),
    ...(r.side != null ? { side: r.side === 0 ? 'L' : 'R' } : {}),
    ...(r.err != null ? { timing_ms: num(r.err * 1000, 0) } : {}),
  };
}

// metric tiles from the game summary: { k, v, u, n } → { label, value, unit, note }
const metric = (t) => ({ label: String(t.k), value: typeof t.v === 'number' ? num(t.v) : String(t.v), unit: t.u ? String(t.u).trim() : '', note: t.n ? String(t.n) : '' });

export function buildSessionRecord({
  spec, level = 0, completed = false, records = [], repsTarget = 0, stars = 0, points = 0, score = 0,
  activeSeconds = 0, inputSource = 'sim', summary = null, sensors = [], startedAt = null, endedAt = null,
}) {
  const success = records.filter((r) => r.success).length;
  return {
    schema: SCHEMA,
    game_id: spec.id,
    game_name: spec.name,
    action: spec.action,
    muscle: spec.muscle ? { th: spec.muscle.th, en: spec.muscle.en } : null,
    level: level + 1,
    completed: !!completed,
    reps_target: repsTarget,
    reps_done: records.length,
    reps_success: success,
    stars,
    points,
    score: num(score, 3),
    active_seconds: Math.round(activeSeconds),
    input_source: inputSource,
    started_at: startedAt,
    ended_at: endedAt,
    metrics: (summary?.tiles || []).map(metric),
    chart: summary?.chart ? { label: summary.chart.label, unit: summary.chart.unit || '', lo: num(summary.chart.lo), hi: num(summary.chart.hi), values: (summary.chart.values || []).map((v) => num(v)) } : null,
    per_rep: records.map(perRep),
    sensors: sensors.map((s) => ({
      role: s.role, name: s.name || '', firmware: s.firmware ?? null, battery: s.battery ?? null,
      lost: s.lost ?? 0, retransmitted: s.retransmitted ?? 0,
    })),
  };
}

// only real-sensor sessions are clinical data; simulated or hand-driven play is a demo
export const isClinical = (record) => record?.input_source === 'device' && record.reps_done > 0;

// arguments for persistSessionFromFrontend (DernDee sessionService)
export function toSessionPayload(record, { patientId, startedAt, endedAt }) {
  return {
    patientId,
    sessionType: 'muscle_game',
    startedAt,
    endedAt,
    summary: { duration_seconds: record.active_seconds, total_steps: record.reps_success },
    details: record,
    metadata: { game_label: record.game_name, game_id: record.game_id, schema: SCHEMA },
  };
}
