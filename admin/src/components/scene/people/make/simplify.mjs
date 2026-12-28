// Fewer points where a shape is plain (make.py): each piece in turn, by meshoptimizer.
// Its edge stays as it is, or two pieces that meet (a face and its neck) come apart.
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const [node, dir] = process.argv.slice(2)
const { MeshoptSimplifier } = await import(pathToFileURL(node + '/node_modules/meshoptimizer/index.js'))
await MeshoptSimplifier.ready
const head = JSON.parse(readFileSync(dir + '/head', 'utf8'))
const raw = readFileSync(dir + '/in')
const buffer = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)
const out = []
let at = 0
for (const [points, faces, keep, slack] of head) {
  const v = new Float32Array(buffer, at, points * 8)
  const index = new Uint32Array(buffer, at + points * 32, faces * 3)
  at += points * 32 + faces * 12
  let done = index
  if (keep && keep < points) {
    const pos = new Float32Array(points * 3)
    const more = new Float32Array(points * 5)
    for (let i = 0; i < points; i += 1) { pos.set(v.subarray(i * 8, i * 8 + 3), i * 3); more.set(v.subarray(i * 8 + 3, i * 8 + 8), i * 5) }
    done = MeshoptSimplifier.simplifyWithAttributes(index, pos, 3, more, 5, [0.25, 0.25, 0.25, 0.6, 0.6], null, Math.floor(faces * keep / points) * 3, slack, ['LockBorder'])[0]
  }
  out.push(done.length, ...done)
}
writeFileSync(dir + '/out', Buffer.from(new Uint32Array(out).buffer))
