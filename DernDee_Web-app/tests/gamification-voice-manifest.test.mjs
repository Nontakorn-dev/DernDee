import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const voiceDir = path.join(root, 'public/gamification/assets/voice')
const srcDir = path.join(root, 'shared/gamification')

// FNV-1a over UTF-16 code units, exactly as src/ui/voice.js lineId()
const lineId = (text) => {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  return h.toString(16).padStart(8, '0')
}

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []))

// Lines assembled at runtime from parts (marble: 'เอนไป' + direction) — present before this change.
const ASSEMBLED = new Set(['เอนไปข้างหน้า', 'เอนไปทางขวา', 'เอนไปทางซ้าย', 'เอนไปหน้า–ขวา', 'เอนไปหน้า–ซ้าย', 'เอนไปข้างหลัง'])

test('every recorded voice line still exists verbatim in the source and has its clip', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(voiceDir, 'manifest.json'), 'utf8'))
  const source = walk(srcDir).map((f) => fs.readFileSync(f, 'utf8')).join('\n')
  const lines = Object.entries(manifest.lines)
  assert.ok(lines.length >= 80)
  for (const [id, text] of lines) {
    assert.equal(lineId(text), id, `id of "${text}"`)
    assert.ok(fs.existsSync(path.join(voiceDir, `${id}.mp3`)), `clip ${id}.mp3`)
    if (!ASSEMBLED.has(text)) assert.ok(source.includes(text), `spoken line changed or removed: "${text}"`)
  }
})

test('assembled marble lines can still be built from their parts', () => {
  const marble = fs.readFileSync(path.join(srcDir, 'games/g2-marble.js'), 'utf8')
  assert.ok(marble.includes("'เอน' + s.tgt.th"))
  for (const part of ['ไปข้างหน้า', 'ไปทางขวา', 'ไปทางซ้าย', 'ไปหน้า–ขวา', 'ไปหน้า–ซ้าย', 'ไปข้างหลัง']) assert.ok(marble.includes(`'${part}'`), part)
})
