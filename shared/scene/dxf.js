// A DXF file read as lines to look at (docs/RESTAURANT_SCENE.md 22): what a
// drawing program saves for others, as text, with real measurements in it. No
// knowledge of what a line means: walls are whoever's reads the picture. Pure.
//
//   readDxf(text) -> { paths, texts, layers, unit, box }
//     paths  [{ layer, points: [[x, y], ...] }] in the file's own units, y down the sheet
//     texts  [{ layer, at: [x, y], high, turn (degrees, against the clock), words }]
//     layers [{ name, paths }], those that are switched off left out with what is on them
//     unit   millimetres one of its units is, or null when the file doesn't say and can't be guessed
//     box    [x1, y1, x2, y2] round it, without what lies far off on its own
//   Throws in words when it isn't one.

const UNITS = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000, 14: 100 }
const MAX_POINTS = 600_000
const DEEP = 8 // blocks in blocks
const TURN = Math.PI * 2

/** Entities as [{ type, g: [[code, value], ...] }] of a list of pairs. */
function entitiesOf(pairs, from, to) {
  const out = []
  for (let i = from; i < to; i += 1) {
    const [code, value] = pairs[i]
    if (code === 0) out.push({ type: value.trim().toUpperCase(), g: [] })
    else out.at(-1)?.g.push(pairs[i])
  }
  return out
}
const one = (g, code) => g.find(p => p[0] === code)?.[1]
const num = (g, code, other = 0) => { const v = Number(one(g, code)); return one(g, code) !== undefined && Number.isFinite(v) ? v : other }
const all = (g, code) => g.filter(p => p[0] === code).map(p => Number(p[1]) || 0)
const pairsOf = (g, x, y) => { const ys = all(g, y); return all(g, x).map((v, i) => [v, ys[i] ?? 0]) }

// A place in a drawing: [a, b, c, d, e, f], x' = ax + cy + e.
const SAME = [1, 0, 0, 1, 0, 0]
const by = (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
const then = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]]

function arc([cx, cy], r, from, to) {
  const turn = to > from ? to - from : to - from + TURN
  const n = Math.max(3, Math.ceil(turn / (Math.PI / 18)))
  return Array.from({ length: n + 1 }, (_, i) => { const a = from + turn * i / n; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r] })
}
/** Corners with the bows between them: a bow is the tan of a quarter of the angle it goes round. */
function bowed(points, bows, closed) {
  const out = []
  points.forEach((p, i) => {
    out.push(p)
    const q = points[i + 1] || (closed ? points[0] : null)
    const bow = bows[i]
    if (!q || !bow) return
    const [dx, dy] = [q[0] - p[0], q[1] - p[1]]
    const long = Math.hypot(dx, dy)
    if (!long) return
    const k = (1 - bow * bow) / (4 * bow)
    const c = [(p[0] + q[0]) / 2 - dy * k, (p[1] + q[1]) / 2 + dx * k]
    const [a, b] = [Math.atan2(p[1] - c[1], p[0] - c[0]), Math.atan2(q[1] - c[1], q[0] - c[0])]
    const round = bow > 0 ? arc(c, Math.hypot(p[0] - c[0], p[1] - c[1]), a, b) : arc(c, Math.hypot(p[0] - c[0], p[1] - c[1]), b, a).reverse()
    out.push(...round.slice(1, -1))
  })
  if (closed && points.length) out.push(points[0])
  return out
}
/** What MTEXT says without its codes for how it looks. */
const bare = s => s.replace(/\\P/g, ' ').replace(/\\[ACHQTWfFpc][^;]*;/g, '').replace(/\\S([^;^/#]*)[\^/#]?([^;]*);/g, '$1 $2').replace(/\\[LlOoKk~]/g, '').replace(/[{}]/g, '')
  .replace(/%%[cC]/g, 'dia ').replace(/%%[dD]/g, ' deg').replace(/%%[pP]/g, '+/-').replace(/%%[uUoO]/g, '').trim()

export function readDxf(text) {
  if (text.startsWith('AutoCAD Binary DXF')) throw new Error('This is a binary DXF. Save it as an ASCII DXF, or as a PDF.')
  const rows = text.split(/\r\n|\n|\r/)
  const pairs = []
  for (let i = 0; i + 1 < rows.length; i += 2) {
    const code = Number(rows[i])
    if (!Number.isInteger(code) || rows[i].trim() === '') { if (pairs.length < 4) throw new Error('That isn\'t a DXF file.'); break }
    pairs.push([code, rows[i + 1]])
  }
  // Its sections, each from where to where.
  const sections = new Map()
  let open = null
  pairs.forEach(([code, value], i) => {
    const v = code === 0 ? value.trim() : ''
    if (v === 'SECTION') open = { name: pairs[i + 1]?.[1]?.trim(), from: i + 2 }
    else if (v === 'ENDSEC' && open) { sections.set(open.name, [open.from, i]); open = null }
  })
  if (!sections.has('ENTITIES')) throw new Error('That isn\'t a DXF file, or it isn\'t whole.')
  const partOf = name => (sections.has(name) ? pairs.slice(...sections.get(name)) : [])

  const head = partOf('HEADER')
  const unitAt = head.findIndex(([c, v]) => c === 9 && v.trim() === '$INSUNITS')
  const says = unitAt >= 0 ? UNITS[Number(head[unitAt + 1]?.[1])] : null

  const off = new Set()
  const tables = partOf('TABLES')
  for (const e of entitiesOf(tables, 0, tables.length)) if (e.type === 'LAYER' && (num(e.g, 62, 7) < 0 || num(e.g, 70) & 1)) off.add(one(e.g, 2))

  const blocks = new Map()
  const inBlocks = partOf('BLOCKS')
  let now = null
  for (const e of entitiesOf(inBlocks, 0, inBlocks.length)) {
    if (e.type === 'BLOCK') { now = { base: [num(e.g, 10), num(e.g, 20)], list: [] }; blocks.set(one(e.g, 2), now) } else if (e.type === 'ENDBLK') now = null
    else now?.list.push(e)
  }

  const paths = []
  const texts = []
  let count = 0
  const put = (layer, points, m) => {
    if (points.length < 2 || count > MAX_POINTS) return
    const at = points.map(p => by(m, p)).filter(p => p.every(Number.isFinite))
    if (at.length < 2) return
    count += at.length
    paths.push({ layer, points: at })
  }
  function draw(list, m, deep, under) {
    for (let i = 0; i < list.length; i += 1) {
      const { type, g } = list[i]
      const own = one(g, 8) ?? '0'
      // On layer 0 in a block: on the layer the block is on.
      const layer = own === '0' && under ? under : own
      const line = type === 'POLYLINE'
      const corners = []
      const bows = []
      if (line) while (list[i + 1] && list[i + 1].type !== 'SEQEND' && list[i + 1].type === 'VERTEX') { i += 1; corners.push([num(list[i].g, 10), num(list[i].g, 20)]); bows.push(num(list[i].g, 42)) }
      if (num(g, 67) === 1 || num(g, 60) === 1 || off.has(layer)) continue
      // Drawn from behind: left for right.
      const t = num(g, 230, 1) < 0 && type !== 'LINE' ? then(m, [-1, 0, 0, 1, 0, 0]) : m
      if (type === 'LINE') put(layer, [[num(g, 10), num(g, 20)], [num(g, 11), num(g, 21)]], t)
      else if (line) put(layer, bowed(corners, bows, (num(g, 70) & 1) === 1), t)
      else if (type === 'LWPOLYLINE') {
        const [pts, turns] = [[], []]
        for (const [code, value] of g) { if (code === 10) { pts.push([Number(value) || 0, 0]); turns.push(0) } else if (code === 20 && pts.length) pts.at(-1)[1] = Number(value) || 0; else if (code === 42 && pts.length) turns[pts.length - 1] = Number(value) || 0 }
        put(layer, bowed(pts, turns, (num(g, 70) & 1) === 1), t)
      } else if (type === 'CIRCLE') put(layer, arc([num(g, 10), num(g, 20)], num(g, 40), 0, TURN), t)
      else if (type === 'ARC') put(layer, arc([num(g, 10), num(g, 20)], num(g, 40), num(g, 50) * Math.PI / 180, num(g, 51) * Math.PI / 180), t)
      else if (type === 'ELLIPSE') {
        const [c, a, k] = [[num(g, 10), num(g, 20)], [num(g, 11), num(g, 21)], num(g, 40, 1)]
        put(layer, arc([0, 0], 1, num(g, 41), num(g, 42, TURN)).map(([x, y]) => [c[0] + a[0] * x - a[1] * k * y, c[1] + a[1] * x + a[0] * k * y]), t)
      } else if (type === 'SPLINE') { const through = pairsOf(g, 11, 21); put(layer, through.length > 1 ? through : pairsOf(g, 10, 20), t) } else if (type === 'SOLID' || type === 'TRACE' || type === '3DFACE') {
        const c = [10, 11, 12, 13].map(k => [num(g, k), num(g, k + 10)])
        put(layer, type === '3DFACE' ? [...c, c[0]] : [c[0], c[1], c[3], c[2], c[0]], t)
      } else if ((type === 'TEXT' || type === 'MTEXT') && texts.length < 5000) {
        const words = bare((type === 'MTEXT' ? g.filter(p => p[0] === 3).map(p => p[1]).join('') : '') + (one(g, 1) ?? ''))
        const a = type === 'MTEXT' && one(g, 11) !== undefined ? Math.atan2(num(g, 21), num(g, 11)) : num(g, 50) * Math.PI / 180
        const [at, to] = [by(t, [num(g, 10), num(g, 20)]), by(t, [num(g, 10) + Math.cos(a), num(g, 20) + Math.sin(a)])]
        const size = Math.hypot(to[0] - at[0], to[1] - at[1])
        if (words && at.every(Number.isFinite)) texts.push({ layer, at, high: num(g, 40, 1) * size, turn: Math.atan2(to[1] - at[1], to[0] - at[0]) * 180 / Math.PI, words: words.slice(0, 120), low: type === 'TEXT' })
      } else if ((type === 'INSERT' || type === 'DIMENSION') && deep < DEEP) {
        const block = blocks.get(one(g, 2))
        if (!block) continue
        if (type === 'DIMENSION') { draw(block.list, m, deep + 1, layer); continue }
        const [sx, sy, a] = [num(g, 41, 1), num(g, 42, 1), num(g, 50) * Math.PI / 180]
        const [cos, sin] = [Math.cos(a), Math.sin(a)]
        for (let r = 0; r < Math.min(100, Math.max(1, num(g, 71, 1))); r += 1) for (let c = 0; c < Math.min(100, Math.max(1, num(g, 70, 1))); c += 1) {
          count += 1
          if (count > MAX_POINTS) return
          const [ox, oy] = [c * num(g, 44), r * num(g, 45)]
          const place = [cos, sin, -sin, cos, num(g, 10) + cos * ox - sin * oy, num(g, 20) + sin * ox + cos * oy]
          draw(block.list, then(t, then(place, [sx, 0, 0, sy, -block.base[0] * sx, -block.base[1] * sy])), deep + 1, layer)
        }
      }
    }
  }
  const things = partOf('ENTITIES')
  draw(entitiesOf(things, 0, things.length), SAME, 0, null)
  if (!paths.length) throw new Error('There is nothing to see in that file.')

  // y goes up in a drawing and down here.
  for (const p of paths) for (const q of p.points) q[1] = 0 - q[1]
  for (const t of texts) t.at[1] = 0 - t.at[1]

  // Round all of it, unless a few things lie far away from the rest.
  const box = [0, 1].map(k => {
    const v = paths.flatMap(p => p.points.map(q => q[k])).sort((a, b) => a - b)
    const [lo, hi] = [v[Math.floor(v.length * 0.01)], v[Math.ceil(v.length * 0.99) - 1]]
    const room = (hi - lo) * 0.25
    const near = v.filter(x => x >= lo - room && x <= hi + room)
    return [near[0], near.at(-1)]
  })
  const wide = Math.max(box[0][1] - box[0][0], box[1][1] - box[1][0])
  if (!(wide > 0)) throw new Error('There is nothing to see in that file.')
  // A file that doesn't say: a building is some metres wide, and most are drawn in millimetres.
  const guess = wide >= 2500 && wide < 400_000 ? 1 : wide >= 2.5 && wide < 200 ? 1000 : wide >= 250 && wide < 2500 ? 10 : null
  const names = new Map()
  for (const p of paths) names.set(p.layer, (names.get(p.layer) || 0) + 1)
  return { paths, texts, layers: [...names].map(([name, n]) => ({ name, paths: n })).sort((a, b) => b.paths - a.paths), unit: says || guess, said: !!says, box: [box[0][0], box[1][0], box[0][1], box[1][1]] }
}
