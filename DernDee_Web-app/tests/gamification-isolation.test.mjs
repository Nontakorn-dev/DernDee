import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const shared = path.join(root, 'shared')
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.(m?js|jsx)$/.test(e.name) ? [path.join(d, e.name)] : []))
const IMPORT = /(?:^|[\s;])(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|^\s*import\s*['"]([^'"]+)['"]/gm

// Each framework-free module may only reach the folders listed for it (plus npm packages listed).
const BOUNDARIES = {
  'gamification': { dirs: ['gamification', 'lib', 'sensor'], packages: ['three'] },
  'sensor': { dirs: ['sensor', 'lib'], packages: [] },
  'lib': { dirs: ['lib'], packages: [] },
}

for (const [name, rule] of Object.entries(BOUNDARIES)) {
  test(`shared/${name} only imports ${[...rule.dirs.map((d) => `shared/${d}`), ...rule.packages].join(', ')}`, () => {
    const dir = path.join(shared, name)
    const allowed = rule.dirs.map((d) => path.join(shared, d) + path.sep)
    for (const f of walk(dir)) {
      const src = fs.readFileSync(f, 'utf8')
      for (const m of src.matchAll(IMPORT)) {
        const spec = m[1] || m[2] || m[3]
        const rel = path.relative(root, f)
        if (!spec.startsWith('.')) {
          assert.ok(rule.packages.some((p) => spec === p || spec.startsWith(p + '/')), `${rel} imports ${spec}`)
          continue
        }
        const target = path.resolve(path.dirname(f), spec)
        assert.ok(allowed.some((a) => target.startsWith(a)), `${rel} reaches outside its boundary: ${spec}`)
        assert.ok(fs.existsSync(target), `${rel} → missing ${spec}`)
      }
    }
  })
}
