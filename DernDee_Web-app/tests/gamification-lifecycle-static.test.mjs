import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const dir = path.join(root, 'shared/gamification')
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.js') ? [path.join(d, e.name)] : []))

// every timer belongs to a lifecycle scope (core/scope.js), so nothing fires after exit or replay
test('no bare timers or animation frames outside core/scope.js', () => {
  const bad = []
  for (const f of walk(dir)) {
    if (f.endsWith(path.join('core', 'scope.js'))) continue
    const src = fs.readFileSync(f, 'utf8')
    src.split('\n').forEach((line, i) => {
      if (/\b(setTimeout|setInterval|requestAnimationFrame)\s*\(/.test(line)) bad.push(`${path.relative(dir, f)}:${i + 1}: ${line.trim()}`)
    })
  }
  assert.deepEqual(bad, [])
})

test('no global sensor hook or raw localStorage inside the module', () => {
  for (const f of walk(dir)) {
    const rel = path.relative(dir, f)
    const src = fs.readFileSync(f, 'utf8')
    if (rel !== 'main.js') assert.ok(!src.includes('window.rehabSensors'), `${rel} uses window.rehabSensors`)
    if (rel !== path.join('core', 'store.js')) assert.ok(!/\blocalStorage\b/.test(src), `${rel} touches localStorage directly`)
  }
})

test('no viewport-based positioning in the HUD and runner (embedded hosts)', () => {
  for (const rel of ['ui/hud.js', 'core/runner.js', 'core/sensor.js']) {
    const src = fs.readFileSync(path.join(dir, rel), 'utf8')
    assert.ok(!/\binner(Width|Height)\b/.test(src), `${rel} uses innerWidth/innerHeight`)
  }
})

test('no <header> elements (host CSS styles header globally)', () => {
  for (const f of walk(path.join(dir, 'ui'))) assert.ok(!/<header|createElement\('header'|h\('header'/.test(fs.readFileSync(f, 'utf8')), path.basename(f))
})
