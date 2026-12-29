// Makes the surfaces that come from pictures (../surfaces/*.webp, ../surfaces.json)
// from free ones of Poly Haven and ambientCG: see README.md beside this. Run by hand,
// never by the page or the build.
//
//   node surfaces.mjs <Poly Haven downloads> <ambientCG downloads> <tools>

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { STUFFS } from '../../../../../../shared/scene/stuffs.js'

const [ph, acg, tools] = process.argv.slice(2)
if (!tools) { console.log('node surfaces.mjs <Poly Haven downloads> <ambientCG downloads> <tools>'); process.exit(1) }
const sharp = createRequire(path.resolve(tools, 'x.js'))('sharp')
const HERE = path.dirname(fileURLToPath(import.meta.url))
const OUT = path.join(HERE, '../surfaces')

// `turn`: its grain goes up, and is laid along. `grey`: its own colour is taken out (dyed by the page). `times`: made darker or warmer. `calm`: less between its light and dark.
const FROM = {
  oak: { ph: 'oak_veneer_01', turn: true },
  walnut: { ph: 'black_walnut_veneer_01', times: [0.6, 0.49, 0.41] },
  marble: { acg: 'Marble012', soft: true, quality: 66 },
  blackMarble: { acg: 'Marble006' },
  terrazzo: { acg: 'Terrazzo013' },
  fineTerrazzo: { acg: 'Terrazzo005', quality: 58 },
  concrete: { acg: 'Concrete034', grey: true },
  carpet: { acg: 'Carpet012', grey: true, side: 512, calm: 0.4 },
  leather: { ph: 'leather_white', grey: true, side: 512 },
  quilted: { acg: 'Leather035A', grey: true },
  linen: { ph: 'rough_linen', grey: true, side: 512 },
  velvet: { ph: 'velour_velvet', grey: true, side: 512 },
}
const hash = b => createHash('sha256').update(b).digest('hex')

fs.mkdirSync(OUT, { recursive: true })
const register = []
const small = []
for (const [name, from] of Object.entries(FROM)) {
  const folder = from.ph ? path.join(ph, from.ph) : path.join(acg, from.acg)
  const [colour, normal, rough] = (from.ph ? ['colour.jpg', 'normal.jpg', 'rough.jpg'] : ['Color.jpg', 'NormalGL.jpg', 'Roughness.jpg']).map(f => fs.readFileSync(path.join(folder, f)))
  const [wide, tall] = STUFFS[name].across
  const shape = side => (wide >= tall ? [side, Math.round(side * tall / wide)] : [Math.round(side * wide / tall), side])
  let c = sharp(colour)
  if (from.turn) c = c.rotate(90)
  c = sharp(await c.resize(...shape(from.side || 1024), { fit: 'fill' }).toBuffer())
  if (from.soft) c = c.modulate({ saturation: 0.15, brightness: 1.16 })
  if (from.times) c = c.linear(from.times, [0, 0, 0])
  if (from.grey) {
    // Light and dark kept, its middle as light as white paper in shade: a colour laid over it shows as itself.
    const plain = sharp(await c.greyscale().toColourspace('srgb').toBuffer())
    const { channels: [{ mean }] } = await plain.stats()
    const by = (from.calm || 1) * 222 / mean
    c = plain.linear(by, 222 - by * mean)
  }
  // Turned, what leans along leans up, and what leans up leans the other way along.
  let n = sharp(normal)
  if (from.turn) { const { data, info } = await n.rotate(90).removeAlpha().raw().toBuffer({ resolveWithObject: true }); for (let i = 0; i < data.length; i += 3) { const [x, y] = [data[i], data[i + 1]]; data[i] = y; data[i + 1] = 255 - x } n = sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }) }
  let r = sharp(rough)
  if (from.turn) r = r.rotate(90)
  const files = {
    colour: await c.webp({ quality: from.quality || 74 }).toBuffer(),
    normal: await n.resize(...shape(from.quality ? 256 : 512), { fit: 'fill' }).webp({ quality: 72 }).toBuffer(),
    rough: await sharp(await r.resize(...shape(from.quality ? 256 : 512), { fit: 'fill' }).toBuffer()).greyscale().webp({ quality: 66 }).toBuffer(),
  }
  for (const [k, b] of Object.entries(files)) fs.writeFileSync(path.join(OUT, `${name}-${k}.webp`), b)
  small.push(await sharp(files.colour).resize(96, 96, { fit: 'cover' }).toBuffer())
  const bytes = Object.values(files).reduce((t, b) => t + b.length, 0)
  console.log(name, Math.round(bytes / 1024) + ' KB')
  register.push({
    name, files: Object.fromEntries(Object.entries(files).map(([k, b]) => [k, hash(b)])), bytes,
    from: from.ph ? 'Poly Haven, ' + from.ph : 'ambientCG, ' + from.acg, address: from.ph ? 'https://polyhaven.com/a/' + from.ph : 'https://ambientcg.com/view?id=' + from.acg,
    licence: 'CC0 1.0', licence_read: from.ph ? 'https://polyhaven.com/license' : 'https://docs.ambientcg.com/license/', read_on: '2026-12-28',
    source_sha256: hash(Buffer.concat([colour, normal, rough])), changed: 'Smaller' + (from.grey ? ', its colour taken out' : from.times || from.soft ? ', its colour changed' : ''),
  })
}
const names = Object.keys(FROM)
await sharp({ create: { width: 96 * names.length, height: 96, channels: 3, background: '#fff' } }).composite(small.map((input, i) => ({ input, left: i * 96, top: 0 }))).webp({ quality: 80 }).toFile(path.join(HERE, '../surfaces.webp'))
fs.writeFileSync(path.join(HERE, '../surfaces.json'), JSON.stringify(register, null, 1) + '\n')
