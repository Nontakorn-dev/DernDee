const s = (d, { w = 2.4, fill = 'none', color = 'currentColor' } = {}) =>
  `<svg viewBox="0 0 24 24" fill="${fill}" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

export const I = {
  back: s('<path d="M15 5l-7 7 7 7"/>'),
  play: s('<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>', { w: 1.6 }),
  replay: s('<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4.5v4h4"/>'),
  home: s('<path d="M4 11l8-6.5 8 6.5"/><path d="M6.5 9.5V19h11V9.5"/>'),
  sound: s('<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z" fill="currentColor"/><path d="M15.5 9a4 4 0 0 1 0 6"/><path d="M18 6.5a7.5 7.5 0 0 1 0 11"/>', { w: 2 }),
  mute: s('<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z" fill="currentColor"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>', { w: 2 }),
  gear: s('<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/><circle cx="12" cy="12" r="6.6"/>', { w: 2 }),
  pause: s('<path d="M8.5 5.5v13M15.5 5.5v13"/>', { w: 3 }),
  stopSq: s('<rect x="6" y="6" width="12" height="12" rx="2.5"/>', { w: 2.6 }),
  up: s('<path d="M12 19V6"/><path d="M6.5 11.5L12 6l5.5 5.5"/>', { w: 2.6 }),
  scoreStar: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6l2.85 5.95 6.5.8-4.8 4.5 1.25 6.45L12 17.15 6.2 20.3l1.25-6.45-4.8-4.5 6.5-.8z" fill="#f6b51e" stroke="#e9a10b" stroke-width="1" stroke-linejoin="round"/></svg>',
  arrow: s('<path d="M12 19V5"/><path d="M6 11l6-6 6 6"/>', { w: 3, color: '#fff' }),
  hold: s('<circle cx="12" cy="13" r="7.5"/><path d="M12 9.5V13l2.5 1.5"/><path d="M9.5 2.8h5"/>', { w: 2.6, color: '#fff' }),
  check: s('<path d="M5 12.5l4.5 4.5L19 7.5"/>', { w: 3.2, color: '#fff' }),
  seat: s('<path d="M6 21v-7h12"/><path d="M7 14V4"/><path d="M17 14v7"/>', { w: 2.2 }),
  stand: s('<circle cx="12" cy="4.5" r="2"/><path d="M12 7.5v7M12 14.5l-3 6.5M12 14.5l3 6.5M8 10.5h8"/>', { w: 2.2 }),
  sensor: s('<rect x="7" y="7" width="10" height="10" rx="2.5"/><path d="M3 9.5v5M21 9.5v5"/>', { w: 2 }),
  foot: s('<ellipse cx="11" cy="14.5" rx="4.2" ry="6.5" fill="#fff" stroke="none" transform="rotate(-8 11 14.5)"/><circle cx="8.6" cy="5.6" r="1.9" fill="#fff" stroke="none"/><circle cx="12.2" cy="4.6" r="1.5" fill="#fff" stroke="none"/><circle cx="15" cy="5.6" r="1.25" fill="#fff" stroke="none"/><circle cx="17" cy="7.6" r="1.05" fill="#fff" stroke="none"/>'),
  leaf: s('<path d="M5 19c0-8 5-13 14-14 0 9-5 14-13 14"/><path d="M5 19l7-7"/>', { w: 2.4, color: '#fff' }),
  star: (on) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.3L12 17.1l-5.7 3.1 1.2-6.3-4.7-4.4 6.4-.8z" fill="${on ? '#ee9f37' : '#e2eae7'}" stroke="${on ? '#d88a22' : '#d3dfdc'}" stroke-width="1.2" stroke-linejoin="round"/></svg>`,
};

// Collectible badges shown in the rep counter and flown there on each success.
const b = (inner) => `<svg viewBox="0 0 32 32" aria-hidden="true">${inner}</svg>`;
export const COLLECT = {
  flower: b('<g fill="#f4a53c">' + [0, 72, 144, 216, 288].map((a) => `<ellipse cx="16" cy="8.5" rx="5" ry="7" transform="rotate(${a} 16 16)"/>`).join('') + '</g><circle cx="16" cy="16" r="4.6" fill="#e0841e"/>'),
  lotus: b('<path d="M16 5c3.5 4 4.5 9 0 17-4.5-8-3.5-13 0-17z" fill="#f39ab4"/><path d="M5 13c5 0 9 3 11 9-6 1-10-3-11-9zM27 13c-5 0-9 3-11 9 6 1 10-3 11-9z" fill="#f7b8ca"/><path d="M6 24h20" stroke="#6fc07f" stroke-width="2.5" stroke-linecap="round"/>'),
  sun: b('<g stroke="#f4a53c" stroke-width="2.6" stroke-linecap="round">' + [0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<path d="M16 2.8v3.4" transform="rotate(${a} 16 16)"/>`).join('') + '</g><circle cx="16" cy="16" r="7.2" fill="#f8c24b"/>'),
  drop: b('<path d="M16 4c5 7 8 11 8 15a8 8 0 0 1-16 0c0-4 3-8 8-15z" fill="#5fc3d3"/><path d="M12.5 19.5a4 4 0 0 0 3 3.6" stroke="#fff" stroke-width="2" stroke-linecap="round" fill="none"/>'),
  step: b('<ellipse cx="15" cy="19" rx="5.5" ry="8.5" fill="#12a597" transform="rotate(-8 15 19)"/><circle cx="12" cy="6.6" r="2.4" fill="#12a597"/><circle cx="16.4" cy="5.4" r="1.9" fill="#12a597"/><circle cx="20" cy="6.8" r="1.6" fill="#12a597"/>'),
  bell: b('<path d="M16 4.5c-4.5 0-7 3.5-7 8v5.5L6.5 22h19L23 18v-5.5c0-4.5-2.5-8-7-8z" fill="#e9b949"/><circle cx="16" cy="25" r="2.6" fill="#b8892a"/><rect x="14.5" y="2" width="3" height="3.5" rx="1" fill="#b8892a"/>'),
  mango: b('<path d="M20 6c6 3 7 12 1 18s-15 4-14-3c1-6 6-6 8-10 1-3 2-6 5-5z" fill="#f8c24b"/><path d="M19 6c1-2 4-3 6-2-1 2-3 3-6 2z" fill="#3f9b63"/>'),
  boat: b('<path d="M3 18h26l-4 7H7z" fill="#9a6e47"/><rect x="10" y="9" width="12" height="3" rx="1.5" fill="#12a597"/><path d="M11.5 12v6M20.5 12v6" stroke="#5a3b28" stroke-width="1.6"/><circle cx="14" cy="16" r="2" fill="#f4a53c"/><circle cx="18" cy="16" r="2" fill="#ec6f5f"/>'),
  lantern: b('<rect x="13" y="3" width="6" height="3" rx="1" fill="#e9b949"/><ellipse cx="16" cy="15.5" rx="9" ry="9.5" fill="#f26b4f"/><path d="M10 15.5h12M11 11h10M11 20h10" stroke="#ffb46b" stroke-width="1.4"/><rect x="13" y="25" width="6" height="2.6" rx="1" fill="#e9b949"/><path d="M16 27.6v3" stroke="#c4473d" stroke-width="2" stroke-linecap="round"/>'),
  drum: b('<ellipse cx="16" cy="9" rx="10" ry="4" fill="#fdf6e8" stroke="#c4473d" stroke-width="1.6"/><path d="M6 9v12c0 2.2 4.5 4 10 4s10-1.8 10-4V9c0 2.2-4.5 4-10 4S6 11.2 6 9z" fill="#c4473d"/><path d="M6 15c0 2.2 4.5 4 10 4s10-1.8 10-4" stroke="#e9b949" stroke-width="1.8" fill="none"/>'),
  orange: b('<circle cx="16" cy="18" r="10" fill="#f08a2c"/><path d="M16 8c1-3 4-4 7-3-1 3-4 4-7 3z" fill="#3f9b63"/><circle cx="12.5" cy="15" r="1.6" fill="#fff" opacity=".5"/>'),
};


// Home-card illustrations: one small duotone drawing per game (ink outline, soft fills).
const art = (inner) => `<svg viewBox="0 0 64 64" aria-hidden="true"><g fill="none" stroke="#2c4a50" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</g></svg>`;
export const GAME_ART = {
  watering: art(`
    <path d="M16 23v-3a6 6 0 0 1 12 0v3"/>
    <rect x="11" y="23" width="23" height="16" rx="3.5" fill="#a8dcc8"/>
    <path d="M34 34l10-9"/><path d="M43 21.5l5 5.5-3.4 1.6-3.6-4.4z" fill="#a8dcc8"/>
    <path d="M50 31l1 2.5M47 34.5l.8 2.4M52.5 37l.8 2.2" stroke="#5fb7d4"/>
    <path d="M44 55v-9" stroke="#5a9b62"/><path d="M44 50c-3-1-5 0-6 2" stroke="#5a9b62"/>
    ${[0, 72, 144, 216, 288].map((a) => `<circle cx="${(44 + Math.cos((a - 90) * Math.PI / 180) * 3.6).toFixed(1)}" cy="${(43 + Math.sin((a - 90) * Math.PI / 180) * 3.6).toFixed(1)}" r="2.6" fill="#f4b13d" stroke="none"/>`).join('')}
    <circle cx="44" cy="43" r="2" fill="#e07b2a" stroke="none"/><path d="M36 55h16" stroke="#9cc9a8"/>`),
  marble: art(`
    <ellipse cx="34" cy="42" rx="17" ry="4.5" fill="#bfe3d6"/>
    <path d="M34 39c-8 0-13-5-14-11 7 0 12 4 14 11zM34 39c8 0 13-5 14-11-7 0-12 4-14 11z" fill="#f7c3d2"/>
    <path d="M34 17c5 6 5 14 0 21-5-7-5-15 0-21z" fill="#f09ab5"/>
    <circle cx="13" cy="36" r="5.5" fill="#fff"/><path d="M11 34a2.5 2.5 0 0 1 2.5-1.6" stroke="#9ab3b8"/>
    <path d="M12 51h40M20 56h24" stroke="#7fc3c9"/>`),
  sunrise: art(`
    <path d="M17 41a15 15 0 0 1 30 0z" fill="#f6c453"/>
    <path d="M32 15v5M15 23l3.5 3.5M49 23l-3.5 3.5M8 34h4.5M51.5 34H56" stroke="#e0a23a"/>
    <path d="M32 39v-11M28 31.5l4-4 4 4" stroke="#b9772a"/>
    <path d="M7 41h50"/><path d="M14 47h36M21 52h22" stroke="#7fc3c9"/>`),
  lantern: art(`
    <path d="M32 7v5"/><rect x="26.5" y="12" width="11" height="4.5" rx="1.6" fill="#e0b04a"/>
    <ellipse cx="32" cy="30" rx="12.5" ry="14" fill="#f2a08c"/>
    <path d="M32 16.5v27M25.5 18c-3 8-3 16 0 24M38.5 18c3 8 3 16 0 24" stroke="#c4604a"/>
    <rect x="26.5" y="43" width="11" height="4" rx="1.6" fill="#e0b04a"/>
    <path d="M29.5 47v7M32 47v8.5M34.5 47v7" stroke="#d39a3a"/>
    <path d="M13 21v7M9.5 24.5h7M51 37v6M48 40h6" stroke="#e0b04a"/>`),
  march: art(`
    <path d="M9 31h17l-2 19H11z" fill="#f2a08c"/><ellipse cx="17.5" cy="31" rx="8.5" ry="2.6" fill="#fde5dc"/>
    <path d="M11.5 34.5l11 13M23.5 34.5l-11 13" stroke="#c4604a" stroke-width="1.5"/>
    <path d="M38 31h17l-2 19H40z" fill="#9fd3d8"/><ellipse cx="46.5" cy="31" rx="8.5" ry="2.6" fill="#e2f4f5"/>
    <path d="M40.5 34.5l11 13M52.5 34.5l-11 13" stroke="#3d8f96" stroke-width="1.5"/>
    <path d="M11 18l8 9M54 16l-7 10"/><circle cx="11" cy="18" r="1.8" fill="#2c4a50"/><circle cx="54" cy="16" r="1.8" fill="#2c4a50"/>
    <path d="M32 13v6M29 16h6" stroke="#e0b04a"/>`),
  bell: art(`
    <path d="M29 12.5a3 3 0 0 1 6 0"/>
    <path d="M32 12.5c-8.5 0-12.5 6-12.5 13.5v8.5L15 41h34l-4.5-6.5V26c0-7.5-4-13.5-12.5-13.5z" fill="#f2d27e"/>
    <path d="M25 22c1-3 3-4.6 5.5-5" stroke="#fff6dc"/>
    <path d="M28 41a4 4 0 0 0 8 0" fill="#fff"/>
    <path d="M10 22c-2.5 4-2.5 10 0 14M54 22c2.5 4 2.5 10 0 14" stroke="#7fc3c9"/>`),
  mango: art(`
    <path d="M9 14c9-3 24-3 40 2" stroke="#8a6440"/>
    <path d="M24 14.5c3-5.5 9-6.5 12.5-4.5-2 4.5-7.5 6.5-12.5 4.5z" fill="#8fcf9a"/>
    <path d="M38 16v3"/>
    <path d="M38.5 19c5 0 8.5 4.5 7.8 10.2-.7 5-5.8 7-9.6 5-3.6-1.9-4.5-6.6-2.8-10.5 1-2.6 2.6-4.7 4.6-4.7z" fill="#f6c453"/>
    <path d="M14 56l12-24" stroke="#a07850"/><path d="M21 34.5h10l-1.6 5.5h-6.8z" fill="#e2a37c"/>
    <path d="M17 44.5l-1 4.5 4-2" stroke="#3a8f86"/><path d="M8 56h16" stroke="#9cc9a8"/>`),
  bridge: art(`
    <path d="M9 36c9-11 37-11 46 0v3.5c-9-10-37-10-46 0z" fill="#e6c49a"/>
    <path d="M15 31.5v-6M23.5 27v-6M32 25.6v-6M40.5 27v-6M49 31.5v-6" stroke="#a7784e"/>
    <path d="M15 25.5c6-6.5 28-6.5 34 0" stroke="#a7784e"/>
    <path d="M23 47h18l-3 5h-12z" fill="#7fc3c9"/><path d="M27.5 47v-4.5h9V47" fill="#f1d9a6"/>
    <path d="M8 56h48" stroke="#7fc3c9"/><path d="M9 21v-8M6 16l3-3 3 3" stroke="#3a8f86"/>`),
  scale: art(`
    <path d="M32 20v31M23 53h18"/><path d="M12 25l40-5" stroke-width="2.4"/>
    <circle cx="32" cy="22.5" r="2.6" fill="#f6c453"/>
    <path d="M13 25l-5 12M13 25l5 12M51 20l-5 12M51 20l5 12" stroke-width="1.5"/>
    <path d="M6.5 37h13a6.5 4 0 0 1-13 0z" fill="#9fd3d8"/><path d="M44.5 32h13a6.5 4 0 0 1-13 0z" fill="#9fd3d8"/>
    <circle cx="13" cy="34" r="3.3" fill="#f4a261"/><circle cx="51" cy="29" r="3.3" fill="#ef8fa6"/>`),
  walk: art(`
    <path d="M9 57h46" stroke="#9cc9a8"/>
    <ellipse cx="22" cy="43" rx="6.5" ry="10" transform="rotate(-8 22 43)" fill="#a8dcc8"/>
    <circle cx="27.6" cy="29.6" r="2.4" fill="#a8dcc8"/><circle cx="23.8" cy="28" r="2" fill="#a8dcc8"/>
    <circle cx="20.3" cy="28.4" r="1.7" fill="#a8dcc8"/><circle cx="17.3" cy="30.1" r="1.5" fill="#a8dcc8"/>
    <ellipse cx="43" cy="27" rx="6.5" ry="10" transform="rotate(8 43 27)" fill="#a8dcc8"/>
    <circle cx="38.2" cy="13.4" r="2.4" fill="#a8dcc8"/><circle cx="42" cy="11.9" r="2" fill="#a8dcc8"/>
    <circle cx="45.5" cy="12.3" r="1.7" fill="#a8dcc8"/><circle cx="48.4" cy="14.1" r="1.5" fill="#a8dcc8"/>`),
};

export const COIN = `<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="19" fill="#f6c453" stroke="#d99a1e" stroke-width="2.5"/><circle cx="24" cy="24" r="13.5" fill="none" stroke="#fff3cf" stroke-width="2"/><path d="M24 14.5l7 9.5-7 9.5-7-9.5z" fill="#fff6dc" stroke="#d99a1e" stroke-width="2.2" stroke-linejoin="round"/></svg>`;
