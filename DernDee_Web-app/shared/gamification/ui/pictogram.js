import { SEG } from '../core/body.js';

// 2D exercise pictograms for the hub cards and intro card, drawn from the body model
// in body.js: ink figure, coral working muscle, marigold end pose.
const D = Math.PI / 180;
const rot = (v, a) => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a)];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const INK = '#15313b', FAR = '#a7b8bc', CORAL = '#e2665a', GHOST = 'rgba(244,165,60,.45)', PROP = '#c9b28f';

function fk(p) {
  const aS = -p.trunk * D;
  const sp = [0, SEG.spineY];
  const sh = add(sp, rot([0, SEG.shoulderY], aS));
  const neck = add(sp, rot([0, SEG.neckY], aS));
  const head = add(neck, rot([0, SEG.headY], aS + (p.neck || 0) * D));
  const tTop = add(sp, rot([0, 0.47], aS)), tBot = add(sp, rot([0, 0.02], aS));
  const arm = (s) => {
    const aU = aS + p['sh' + s] * D, el = add(sh, rot([0, -SEG.upperArm], aU));
    const hand = add(el, rot([0, -SEG.forearm], aU + p['el' + s] * D));
    return { sh, el, hand };
  };
  const hip = [0, SEG.hipY];
  const leg = (s) => {
    const aT = p['hip' + s] * D, knee = add(hip, rot([0, -SEG.thigh], aT));
    const aK = aT - p['knee' + s] * D, ankle = add(knee, rot([0, -SEG.shank], aK));
    const aA = aK + p['ankle' + s] * D;
    return { hip, knee, ankle, heel: add(ankle, rot([SEG.heel, -SEG.sole], aA)), toe: add(ankle, rot([SEG.toe, -SEG.sole], aA)) };
  };
  const f = { head, tTop, tBot, hip, L: { ...arm('L'), ...leg('L') }, R: { ...arm('R'), ...leg('R') } };
  // stand on the lowest foot point
  const minY = Math.min(f.L.heel[1], f.L.toe[1], f.R.heel[1], f.R.toe[1]);
  const shift = (o) => { for (const k in o) { if (Array.isArray(o[k])) o[k] = [o[k][0], o[k][1] - minY]; else if (o[k] && typeof o[k] === 'object') shift(o[k]); } };
  shift(f);
  return f;
}

// opts.s: draw this pose value instead of the demo loop (live sensor);
// opts.ghost: pose value for the marigold target figure; opts.bare: no ground line (small icons)
export function drawPicto(cv, spec, t, opts = {}) {
  const w = cv.clientWidth, h = cv.clientHeight;
  if (!w) return;
  const dpr = Math.min(2, devicePixelRatio || 1);
  if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const P = spec.picto;
  const S = (h / 2.35) * (P.zoomFeet ? 1.05 : 1);
  const gy = h * 0.86, cx = w * (P.view === 'front' ? 0.5 : 0.42);
  const X = (p) => cx + p[0] * S, Y = (p) => gy - p[1] * S;
  const line = (a, b, wd, col) => { g.strokeStyle = col; g.lineWidth = wd * S; g.lineCap = 'round'; g.beginPath(); g.moveTo(X(a), Y(a)); g.lineTo(X(b), Y(b)); g.stroke(); };
  const dot = (p, r, col) => { g.fillStyle = col; g.beginPath(); g.arc(X(p), Y(p), r * S, 0, Math.PI * 2); g.fill(); };

  // ground + soft shadow
  g.fillStyle = 'rgba(21,49,59,.08)';
  g.beginPath(); g.ellipse(cx + 0.05 * S, gy + 2, 0.55 * S, 0.06 * S, 0, 0, Math.PI * 2); g.fill();
  if (!opts.bare) {
    g.strokeStyle = 'rgba(21,49,59,.12)'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(w * 0.08, gy); g.lineTo(w * 0.92, gy); g.stroke();
  }

  // 4 s cycle: rise, hold, lower, rest
  const c = (t % 4.2) / 4.2;
  const sm = (x) => x * x * (3 - 2 * x);
  const live = opts.s !== undefined;
  const s = live ? opts.s : P.loop ? 1 : c < 0.3 ? sm(c / 0.3) : c < 0.5 ? 1 : c < 0.82 ? 1 - sm((c - 0.5) / 0.32) : 0;

  if (P.view === 'front') return drawFront(g, P, s, t, X, Y, S, line, dot, live, opts.ghost);

  const f = fk(P.pose(s, t, live));
  const ghostS = live ? opts.ghost : 1;
  const end = ghostS !== undefined && ghostS !== null && !(P.loop && !live) ? fk(P.pose(ghostS, t, true)) : null;

  // props
  if (P.seat) {
    const sy = P.seat, sx = f.hip[0];
    line([sx - 0.24, sy], [sx + 0.16, sy], 0.05, PROP);
    line([sx - 0.2, sy], [sx - 0.2, 0], 0.035, PROP);
    line([sx + 0.12, sy], [sx + 0.12, 0], 0.035, PROP);
    if (P.chairBack) line([sx - 0.24, sy], [sx - 0.24, sy + 0.5], 0.04, PROP);
  }
  if (P.chairFront || P.walker) {
    const hx = f.R.hand[0] + (P.walker ? 0.02 : 0), hy = f.R.hand[1];
    if (P.walker) {
      line([hx - 0.12, hy], [hx + 0.12, hy], 0.04, PROP);
      line([hx - 0.1, hy], [hx - 0.1, 0], 0.025, PROP);
      line([hx + 0.12, hy], [hx + 0.12, 0], 0.025, PROP);
    } else {
      const bx = Math.max(hx, f.R.toe[0] + 0.2);
      line([bx, 0], [bx, Math.max(0.9, hy)], 0.04, PROP);
      line([bx, 0.45], [bx + 0.4, 0.45], 0.05, PROP);
      line([bx + 0.4, 0.45], [bx + 0.4, 0], 0.035, PROP);
    }
  }

  const body = (f, col, farCol, wMul = 1) => {
    const limb = (L, c) => {
      line(L.hip, L.knee, 0.13 * wMul, c); line(L.knee, L.ankle, 0.11 * wMul, c); line(L.heel, L.toe, 0.075 * wMul, c);
    };
    const arm = (A, c) => { line(A.sh, A.el, 0.09 * wMul, c); line(A.el, A.hand, 0.08 * wMul, c); };
    arm(f.L, farCol); limb(f.L, farCol);
    line(f.tBot, f.tTop, 0.26 * wMul, col);
    dot(f.head, SEG.headR * wMul, col);
    limb(f.R, col); arm(f.R, col);
  };
  if (end) body(end, GHOST, GHOST);
  body(f, INK, FAR);

  // working muscle
  const [m, side] = P.muscle;
  const off = (a, b, k, front, len = [0.15, 0.85]) => {
    const d = [b[0] - a[0], b[1] - a[1]], n = Math.hypot(d[0], d[1]) || 1;
    const u = [d[0] / n, d[1] / n];
    const nrm = front ? [-u[1], u[0]] : [u[1], -u[0]];
    const p0 = [a[0] + d[0] * len[0] + nrm[0] * k, a[1] + d[1] * len[0] + nrm[1] * k];
    const p1 = [a[0] + d[0] * len[1] + nrm[0] * k, a[1] + d[1] * len[1] + nrm[1] * k];
    return [p0, p1];
  };
  const pulse = 0.75 + Math.sin(t * 4) * 0.25;
  g.globalAlpha = pulse;
  if (m === 'trunk') { const [a, b] = off(f.tBot, f.tTop, 0.1, side < 0, [0.15, 0.8]); line(a, b, 0.08, CORAL); }
  if (m === 'thighR') { const [a, b] = off(f.R.hip, f.R.knee, 0.055, side < 0 ? false : true); line(a, b, 0.065, CORAL); }
  if (m === 'shankR') { const [a, b] = off(f.R.knee, f.R.ankle, 0.045, side < 0 ? false : true, [0.12, 0.7]); line(a, b, 0.055, CORAL); }
  if (m === 'glutes') dot(add(f.hip, [-0.1, 0.0]), 0.085, CORAL);
  if (m === 'hipflex') { const [a, b] = off(f.R.hip, f.R.knee, 0.05, true, [0.0, 0.35]); line(a, b, 0.07, CORAL); }
  g.globalAlpha = 1;
}

function drawFront(g, P, s, t, X, Y, S, line, dot, live, ghost) {
  const r = live ? s : P.pose(s, t);           // right-foot share 0..1 (mirror view: right = screen right)
  // force plates glow with each foot's load
  for (const [sx, load] of [[-1, 1 - r], [1, r]]) {
    g.fillStyle = `rgba(18,165,151,${0.12 + load * 0.55})`;
    const x0 = X([sx * 0.13 - 0.11, 0]), x1 = X([sx * 0.13 + 0.11, 0]);
    g.beginPath(); g.roundRect(x0, Y([0, 0.05]), x1 - x0, 0.05 * S, 4); g.fill();
  }
  const figure = (share, col) => {
    const d = (share - 0.5) * 2 * 0.13;
    const pel = [d, 0.92], lean = d * 0.6;
    const top = [d + lean, 1.42], head = [d + lean * 1.4, 1.66];
    const feet = [[-0.13, 0.06], [0.13, 0.06]];
    for (let i = 0; i < 2; i++) {
      const hip = [pel[0] + (i ? 0.1 : -0.1), 0.88];
      const knee = [(hip[0] + feet[i][0]) / 2, 0.47];
      line(hip, knee, 0.13, col); line(knee, feet[i], 0.11, col);
      line([feet[i][0] - 0.04, 0.05], [feet[i][0] + 0.04, 0.05], 0.08, col);
    }
    line(pel, top, 0.3, col);
    for (const sx of [-1, 1]) {
      const sh = [top[0] + sx * 0.2, top[1] - 0.02];
      const el = [sh[0] + sx * 0.06, sh[1] - 0.29];
      const hand = [el[0] + sx * 0.02, el[1] - 0.27];
      line(sh, el, 0.09, col); line(el, hand, 0.08, col);
    }
    dot(head, 0.125, col);
    return pel;
  };
  if (live && ghost != null) figure(ghost, GHOST);
  const pel = figure(r, INK);
  g.globalAlpha = 0.75 + Math.sin(t * 4) * 0.25;
  for (const sx of [-1, 1]) dot([pel[0] + sx * 0.19, 0.84], 0.06, CORAL);
  g.globalAlpha = 1;
}
