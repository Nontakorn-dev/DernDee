import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const dir = path.join(root, 'shared/gamification')
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.(m?js|jsx)$/.test(e.name) ? [path.join(d, e.name)] : []))
const IMPORT = /(?:^|[\s;])(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|^\s*import\s*['"]([^'"]+)['"]/gm

test('the gamification module only imports itself and three.js', () => {
  const files = walk(dir)
  assert.ok(files.length > 30)
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8')
    for (const m of src.matchAll(IMPORT)) {
      const spec = m[1] || m[2] || m[3]
      const ok = spec.startsWith('./') || spec.startsWith('../') || spec === 'three' || spec.startsWith('three/')
      assert.ok(ok, `${path.relative(root, f)} imports ${spec}`)
      if (spec.startsWith('.')) {
        const target = path.resolve(path.dirname(f), spec)
        assert.ok(target.startsWith(dir + path.sep), `${path.relative(root, f)} reaches outside: ${spec}`)
        assert.ok(fs.existsSync(target), `${path.relative(root, f)} → missing ${spec}`)
      }
      assert.ok(!/gateway|gait|trail|react/i.test(spec), `${path.relative(root, f)} imports old system: ${spec}`)
    }
  }
})

test('the standalone copy and the app copy are the same source', () => {
  const gv2 = path.resolve(root, '../../gamificationV2')
  if (!fs.existsSync(gv2)) return
  for (const f of walk(dir)) {
    const rel = path.relative(dir, f)
    const other = path.join(gv2, 'src', rel)
    assert.ok(fs.existsSync(other), `missing in gamificationV2/src: ${rel}`)
    assert.equal(fs.readFileSync(other, 'utf8'), fs.readFileSync(f, 'utf8'), `differs: ${rel}`)
  }
  assert.equal(fs.readFileSync(path.join(gv2, 'styles.css'), 'utf8'), fs.readFileSync(path.join(dir, 'styles.css'), 'utf8'), 'styles.css differs')
})
