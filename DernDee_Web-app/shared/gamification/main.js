// Standalone demo (gamificationV2/index.html). The web app mounts the same module through
// createGamificationApp() instead; this file is only the browser-tab boot.
import { createGamificationApp } from './index.js';

const params = new URLSearchParams(location.search);
const app = createGamificationApp(document.getElementById('app'), {
  stylesheetUrl: new URL('../styles.css', import.meta.url).href,
  forceWebGL: params.has('webgl'),
  fontUrl: null,   // index.html already links the font
});

// for bench tests: window.rehabSensors.push({ segments: { trunk: { tilt: 12 } } }) or a game's
// named channels, e.g. { trunkPitch: 12 }
window.rehabSensors = { push: (frame) => app.pushSensorFrame(frame) };
