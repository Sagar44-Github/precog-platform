import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { flipBit, newKey, open, seal } from './seal.js'
import { hide, read, room } from './lsb.js'

const bytes = (s) => new TextEncoder().encode(s)
const picture = (w, h) => Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) => (i % 4 === 3 ? 255 : (i * 73 + (i >> 5) * 31) & 255))

test('a sealed message opens again; one changed bit makes it refuse', async () => {
  const { key, print } = await newKey()
  assert.match(print, /^[0-9a-f]{16}$/)
  assert.equal(key.extractable, false)
  const frame = await seal(key, 'Meet at nine. ✓')
  assert.equal(frame.nonce.length, 12)
  assert.equal(frame.tag.length, 16)
  assert.equal(frame.body.length, bytes('Meet at nine. ✓').length)
  assert.equal(await open(key, frame), 'Meet at nine. ✓')
  assert.equal(await open(key, flipBit(frame, 3)), null)
  assert.equal(await open((await newKey()).key, frame), null)
  const again = await seal(key, 'Meet at nine. ✓')
  assert.notDeepEqual(again.body, frame.body)
})

test('a hidden message comes back; every colour value moves by one at most; alpha stays', () => {
  const before = picture(40, 30)
  const { rgba, changed, used } = hide(before, bytes('hello'))
  assert.deepEqual(read(rgba), bytes('hello'))
  assert.equal(used, (8 + 5) * 8)
  let seen = 0
  rgba.forEach((v, i) => { const d = Math.abs(v - before[i]); assert.ok(d <= 1); if (d) { seen += 1; assert.notEqual(i % 4, 3) } })
  assert.equal(seen, changed)
  assert.equal(read(before), null)
  assert.throws(() => hide(before, new Uint8Array(room(1200) + 1)), RangeError)
  assert.deepEqual(read(hide(before, new Uint8Array(room(1200)).fill(7)).rgba).length, room(1200))
})

test('the platform’s own Python code reads a picture made here', (t) => {
  const root = fileURLToPath(new URL('../../..', import.meta.url))
  const python = [`${root}.venv/Scripts/python.exe`, `${root}.venv/bin/python`].find(existsSync)
  if (!python) return t.skip('no Python environment here')
  const { rgba } = hide(picture(40, 30), bytes('from the browser'))
  const rgb = Buffer.from(rgba.filter((_, i) => i % 4 !== 3))
  const code = `import base64, io, sys
sys.path[:0] = ["graph", "lead-core/backend"]
from graph_channel import lsb
from PIL import Image
out = io.BytesIO()
Image.frombytes("RGB", (40, 30), base64.b64decode(sys.stdin.read())).save(out, "PNG")
sys.stdout.write(lsb.extract(out.getvalue()).decode())`
  assert.equal(execFileSync(python, ['-c', code], { cwd: root, input: rgb.toString('base64'), encoding: 'utf8' }), 'from the browser')
})
