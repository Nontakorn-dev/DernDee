// Practice history kept on this device: stars per game and level, points, the level each game is set
// to, and which days were practised.
import { store } from './store.js';

const KEY = 'progress.v1';
const day = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function load() {
  let p = store.getJSON(KEY, null);
  if (!p || typeof p !== 'object') p = {};
  p.games ||= {}; p.days ||= {}; p.points ||= {};
  return p;
}
function save(p) { store.setJSON(KEY, p); }

export const DAILY_GOAL = 3;
export const LEVELS = 3;

export const progress = {
  // a finished set: best stars for that level, points earned, and the next level suggested once
  // the patient does well (2★ or better)
  record(id, stars, { level = 0, points = 0 } = {}) {
    const p = load(), today = day();
    const g = (p.games[id] ||= { best: 0, plays: 0 });
    g.best = Math.max(g.best, stars);
    (g.levels ||= [])[level] = Math.max(g.levels[level] || 0, stars);
    g.plays++;
    g.last = today;
    p.lastGame = id;
    if (stars >= 2 && level < LEVELS - 1 && (g.level ?? 0) === level) g.level = level + 1;
    p.points.total = (p.points.total || 0) + points;
    p.points[today] = (p.points[today] || 0) + points;
    const list = (p.days[today] ||= []);
    if (!list.includes(id)) list.push(id);
    save(p);
  },
  level(id) { return load().games[id]?.level ?? 0; },
  setLevel(id, level) { const p = load(); (p.games[id] ||= { best: 0, plays: 0 }).level = level; save(p); },
  levelStars(id, level) { return load().games[id]?.levels?.[level] || 0; },
  points() { const p = load(); return { total: p.points.total || 0, today: p.points[day()] || 0 }; },
  lastGame() { return load().lastGame; },
  best(id) { return load().games[id]?.best || 0; },
  doneToday(id) { return (load().days[day()] || []).includes(id); },
  today() { return (load().days[day()] || []).length; },
  stars() { return Object.values(load().games).reduce((s, g) => s + g.best, 0); },
  // consecutive days with practice, counting today or yesterday as the latest
  streak() {
    const p = load();
    let n = 0;
    const d = new Date();
    if (!p.days[day(d)]) d.setDate(d.getDate() - 1);
    while (p.days[day(d)]) { n++; d.setDate(d.getDate() - 1); }
    return n;
  },
};
