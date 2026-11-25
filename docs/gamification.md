# StepD exercise games (gamification)

Nine physiotherapist-designed muscle exercises for stroke rehabilitation at home (TedFund objectives:
clear visual + spoken targets, per-rep data the physio can review remotely, safe level adjustment,
weak-internet home use, and a lossless raw 6-axis link as the basis for the TCN dataset).

## Where the code lives

| Path | What |
| --- | --- |
| `DernDee_Web-app/shared/gamification/` | the game module (engine, games, HUD, voice) |
| `DernDee_Web-app/shared/sensor/` | the app's MG24 sensor stack; the games use the hub the host passes in (see `sensor-ble.md`) |
| `DernDee_Web-app/public/gamification/` | 3D model, recorded Thai voice clips, logo |
| `apps/patient/src/components/gamification/GamificationPage.jsx` | route `/therapy` (lazy chunk): the therapy menu — Free Walk card + the games |
| `apps/patient/src/components/gamification/saveExerciseSession.js` | the only link to `persistSessionFromFrontend` |

The module imports only itself, `shared/lib`, `shared/sensor` and `three` (enforced by
`tests/gamification-isolation.test.mjs`). It no longer matches the standalone `gamificationV2/` demo byte for byte.

## Host API

```js
const app = createGamificationApp(el, {
  sensors: getSensorHub(),   // required: the app-wide hub (shared/sensor/sensorService.js)
  activities: [{ id, name, action, blurb, chips, kit, cta, hue, onOpen }],   // host cards shown before the games (Free Walk)
  assetBase: '/gamification/', stylesheetUrl, storagePrefix: `stepd.g.${userId}.`,
  patient: { id, name }, onExit, onSessionComplete: (record) => ({ status }), deepLink: 'hash', forceWebGL: false,
})
await app.ready; app.dispose()   // dispose releases the game's sensor stream, the hub stays connected
```

The app renders inside an open shadow root with its own stylesheet (no Tailwind / global CSS crossover).
`dispose()` is safe during start-up (React StrictMode mounts twice).

## Data saved

Only **device-driven** sets are clinical data: one `sessions` row with `session_type = 'muscle_game'`
and `details` = schema `stepd.exercise.v1` (game, level, completed, reps target/done/success, stars,
points, score, active seconds, metric tiles, chart, per-rep peak/hold/rise/lower/success/eased/band,
sensors with battery / lost / retransmitted). Simulated or manual play is a demo and is never saved
(summary chip: "โหมดสาธิต ไม่บันทึก"). Stopping after ≥ 1 finished rep saves an incomplete set
(`completed: false`). Offline saves queue in the existing session outbox.

## Sensors

Web Bluetooth (Chrome / Edge on Android tablets and desktops; iOS has no Web Bluetooth → demo mode).
Pair on the device page (`/device-connection`) or from the game hub's sensor pill; choose where each sensor is worn. Sensors stay connected between pages. Per game:

| Game | Segment(s) | Signal |
| --- | --- | --- |
| watering | trunk | forward tilt |
| marble | trunk | lean vector / 18° (centre-of-pressure proxy) |
| sunrise | thigh R | tilt |
| lantern, bell | shank R | tilt |
| march | thigh L + thigh R | tilt pair |
| mango | foot L and/or R | mean tilt |
| bridge | foot R | tilt |
| scale | force plate | demo only in v1 |

Tilt = angle of the gravity vector from the 2 s neutral pose taken during the countdown, signed by the
first clear movement. Mounting for trunk lean: sensor +X forward. Single-segment tilt cannot separate
compensation strategies — document observations in the session review.

If a sensor goes quiet during a set the game pauses with a reconnect card and continues on its own when
data returns. A sensor that rebooted, or that stopped after its 60 s retention grace, is restarted
automatically (at most once per 2 s). Backlog replayed after a reconnect keeps the tilt filter continuous
but does not drive the game.

Raw data: the BLE link delivers every 6-axis sample exactly once and in order (`hub.onSamples` in
`shared/sensor/sensorHub.js`), with exact gap reports. **v1 does not record or upload that raw stream**: only the
per-rep session record is saved. A dataset recorder (e.g. IndexedDB + upload) plugs into `hub.onSamples`.

Sunrise (sit-to-stand) shows and scores left/right loading only when force channels are present (or in
the demo modes). With a thigh IMU alone the weight tile is omitted from the summary and the saved record.

Tilt sign is learned from the first excursion of 8° or more after the neutral pose, so a first movement in
the wrong direction would be counted as positive. A per-game expected axis is a planned improvement.

## Reliability rules in the code

Every timer, frame callback, listener and Web Animation belongs to a lifecycle scope
(`core/scope.js`); gameplay delays run on game time (`ctx.after`), so they pause with the game and
disappear on exit / replay. A replay rebuilds the world. The countdown is driven by the game clock.
Spoken Thai lines are frozen: their recordings are keyed by a hash of the exact text
(`tests/gamification-voice-manifest.test.mjs`).
