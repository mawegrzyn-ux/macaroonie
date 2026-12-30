// A drawing somebody brings to the store designer, whatever it is saved as
// (docs/RESTAURANT_SCENE.md 22): a photo or a picture, a page of a PDF, or a DXF
// file. All of it happens in this browser. A source draws itself as large as asked, a part
// of it too, so what was marked is sharp:
//
//   openDrawing(file) -> { kind: 'picture' | 'pdf' | 'dxf', pages, size: [w, h] (its own units),
//                          unit (millimetres one of them is, or null), layers, draw(long, box, { page, off }) }
//     box is [x, y, w, h] in shares of the whole. Throws in words for a file it can't open.
//   gridOn(canvas)   the same with numbered lines, for Pepper to read places off
//   planOn(canvas, plan, mm)   what was read, in colour over it

import { footprintOf, tableOf } from '@shared/scene/frame.js'
import { CUTS, onLevel, wallPieces } from '@shared/scene/floor.js'
import { readDxf } from '@shared/scene/dxf.js'
import { along, far } from '@shared/scene/shape.js'
import { readPhoto } from './photoFile'

const MOST = 40 * 1024 * 1024
const SEEN = 3200 // a picture's long side as it is kept while the window is open
const POINT = 25.4 / 72 // millimetres of paper

function blank(width, height) {
  const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) })
  const g = c.getContext('2d', { willReadFrequently: true })
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, c.width, c.height)
  return [c, g]
}
/** How large a part comes out with its long side `long`. */
const scaled = ([w, h], [, , bw, bh], long) => { const k = long / Math.max(w * bw, h * bh); return { k, width: w * bw * k, height: h * bh * k } }
const WHOLE = [0, 0, 1, 1]

async function openPicture(file) {
  const { canvas } = await readPhoto(file, SEEN)
  const size = [canvas.width, canvas.height]
  return {
    kind: 'picture', pages: 1, size, unit: null, layers: [], canvas,
    draw(long, box = WHOLE) {
      const { width, height } = scaled(size, box, long)
      const [c, g] = blank(width, height)
      g.imageSmoothingQuality = 'high'
      g.drawImage(canvas, box[0] * size[0], box[1] * size[1], box[2] * size[0], box[3] * size[1], 0, 0, c.width, c.height)
      return c
    },
  }
}

let pdf = null
/** The PDF reader, fetched the first time one is opened. */
async function pdfReader() {
  pdf ||= Promise.all([import('pdfjs-dist/legacy/build/pdf.min.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker')]).then(([lib, { default: Reader }]) => {
    lib.GlobalWorkerOptions.workerPort = new Reader()
    return lib
  }).catch(e => { pdf = null; throw e })
  return pdf
}
async function openPdf(file) {
  const lib = await pdfReader()
  let doc
  try { doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, enableXfa: false }).promise } catch (e) {
    throw new Error(e?.name === 'PasswordException' ? 'That PDF has a password. Save it without one and try again.' : 'That PDF can\'t be opened. Save it again, or take a picture of it.')
  }
  const page = await doc.getPage(1)
  const { width, height } = page.getViewport({ scale: 1 })
  const source = {
    kind: 'pdf', pages: doc.numPages, size: [width, height], unit: null, paper: POINT, layers: [],
    /** Another page, whose size may be another. */
    async turnTo(n) { const v = (await doc.getPage(n)).getViewport({ scale: 1 }); return { ...source, size: [v.width, v.height], page: n } },
    async draw(long, box = WHOLE) {
      const p = await doc.getPage(this.page || 1)
      const { k, width: w, height: h } = scaled(this.size, box, long)
      const [c, g] = blank(w, h)
      const viewport = p.getViewport({ scale: k, offsetX: -box[0] * this.size[0] * k, offsetY: -box[1] * this.size[1] * k })
      await p.render({ canvasContext: g, viewport }).promise
      return c
    },
    /** The words a page holds as text: none on one that was scanned. */
    async words(n) { return (await (await doc.getPage(n)).getTextContent()).items.map(i => i.str + (i.hasEOL ? '\n' : ' ')).join('').replace(/[ \t]+/g, ' ').trim() },
    close: () => doc.destroy(),
  }
  return source
}

async function openDxf(file) {
  const d = readDxf(await file.text())
  const [x1, y1, x2, y2] = d.box
  const [mx, my] = [(x2 - x1) * 0.02, (y2 - y1) * 0.02]
  const size = [x2 - x1 + mx * 2, y2 - y1 + my * 2]
  return {
    kind: 'dxf', pages: 1, size, unit: d.unit, said: d.said, layers: d.layers,
    draw(long, box = WHOLE, { off = null } = {}) {
      const { k, width, height } = scaled(size, box, long)
      const [c, g] = blank(width, height)
      const at = ([x, y]) => [(x - x1 + mx - box[0] * size[0]) * k, (y - y1 + my - box[1] * size[1]) * k]
      g.strokeStyle = '#16181b'
      g.lineWidth = Math.max(1, long / 1400)
      g.lineJoin = 'round'
      g.beginPath()
      for (const p of d.paths) {
        if (off?.has(p.layer)) continue
        p.points.forEach((q, i) => (i ? g.lineTo(...at(q)) : g.moveTo(...at(q))))
      }
      g.stroke()
      g.fillStyle = '#16181b'
      for (const t of d.texts) {
        const high = t.high * k
        if (off?.has(t.layer) || high < 5) continue
        const [x, y] = at(t.at)
        if (x < -width || y < -height || x > width * 2 || y > height * 2) continue
        g.save()
        g.translate(x, y)
        g.rotate(-t.turn * Math.PI / 180)
        g.font = Math.min(200, high * 1.35) + 'px sans-serif'
        g.textBaseline = t.low ? 'alphabetic' : 'top'
        g.fillText(t.words, 0, 0)
        g.restore()
      }
      return c
    },
  }
}

/** A file as a drawing, or an error that says what to do. */
export async function openDrawing(file) {
  const name = file.name || ''
  if (file.size > MOST) throw new Error('That file is over 40 MB. Save the page you need by itself and try again.')
  if (/\.dwg$/i.test(name)) throw new Error('A DWG file opens only in the program it was made with. Ask whoever drew it to save it as a DXF or a PDF, and add that.')
  if (/\.(rvt|skp|ifc|pln|dwf|dwfx)$/i.test(name)) throw new Error('That file opens only in the program it was made with. Ask for a DXF or a PDF of the floor plan, and add that.')
  if (/\.dxf$/i.test(name)) return openDxf(file)
  if (/\.pdf$/i.test(name) || file.type === 'application/pdf') return openPdf(file)
  try { return await openPicture(file) } catch { throw new Error('This browser can\'t open that file. Add a JPG, a PNG, a PDF or a DXF.') }
}

const copyOf = canvas => { const [c, g] = blank(canvas.width, canvas.height); g.drawImage(canvas, 0, 0); return [c, g] }

/** Lines every 100 points, a number at both ends of each and along the way. */
export function gridOn(canvas) {
  const [c, g] = copyOf(canvas)
  const { width: w, height: h } = c
  g.font = '600 15px sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  for (const axis of [0, 1]) for (let v = 0; v < (axis ? h : w); v += 50) {
    const large = v % 100 === 0
    g.strokeStyle = large ? 'rgba(210,30,60,0.55)' : 'rgba(210,30,60,0.22)'
    g.lineWidth = 1
    g.beginPath()
    if (axis) { g.moveTo(0, v + 0.5); g.lineTo(w, v + 0.5) } else { g.moveTo(v + 0.5, 0); g.lineTo(v + 0.5, h) }
    g.stroke()
    if (!large) continue
    for (let along = 25; along < (axis ? w : h); along += 400) {
      const [x, y] = axis ? [along, v] : [v, along]
      const wide = g.measureText(String(v)).width + 6
      const [bx, by] = [Math.min(w - wide / 2, Math.max(wide / 2, x)), Math.min(h - 9, Math.max(9, y))]
      g.fillStyle = 'rgba(255,255,255,0.85)'
      g.fillRect(bx - wide / 2, by - 9, wide, 18)
      g.fillStyle = axis ? '#0a4f96' : '#b3122e'
      g.fillText(String(v), bx, by)
    }
  }
  return c
}

/** A plan's level over the drawing it came from, `mm` millimetres a point with its left top `at` on the plan: rooms blue, what is in walls red, things green. */
export function planOn(canvas, plan, level, mm, { faint = 0.35, at: [ox, oy] = [0, 0] } = {}) {
  const [c, g] = blank(canvas.width, canvas.height)
  g.globalAlpha = faint
  g.drawImage(canvas, 0, 0)
  g.globalAlpha = 1
  const here = onLevel(plan, level)
  const shape = pts => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo((x - ox) / mm, (y - oy) / mm) : g.moveTo((x - ox) / mm, (y - oy) / mm))); g.closePath() }
  const middle = pts => [0, 1].map(k => (pts.reduce((n, p) => n + p[k], 0) / pts.length - (k ? oy : ox)) / mm)
  const size = Math.max(12, Math.round(Math.max(c.width, c.height) / 95))
  const says = (words, x, y, colour) => { g.font = '600 ' + size + 'px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 4; g.strokeStyle = 'rgba(255,255,255,0.9)'; g.strokeText(words, x, y); g.fillStyle = colour; g.fillText(words, x, y) }
  for (const r of here.rooms) { shape(r.outline); g.fillStyle = 'rgba(11,107,203,0.07)'; g.fill() }
  g.strokeStyle = '#0b6bcb'
  g.lineWidth = Math.max(2, size / 5)
  for (const w of here.walls) {
    const long = far(...w.line) || 1
    for (const p of wallPieces(w, here.items)) { const [a, b] = [p.from, p.to].map(v => along(...w.line, v / long)); g.beginPath(); g.moveTo((a[0] - ox) / mm, (a[1] - oy) / mm); g.lineTo((b[0] - ox) / mm, (b[1] - oy) / mm); g.stroke() }
  }
  const spots = []
  for (const i of here.items) {
    const pts = footprintOf(i).map(p => p.map(v => v * 1000))
    const cut = CUTS.has(i.kind)
    shape(tableOf(i) ? tableOf(i).table.map(p => p.map(v => v * 1000)) : pts)
    g.strokeStyle = cut ? '#c0262d' : '#17653a'
    g.fillStyle = cut ? 'rgba(192,38,45,0.25)' : 'rgba(23,101,58,0.14)'
    g.lineWidth = Math.max(1.5, size / 8)
    g.fill()
    g.stroke()
    spots.push([(i.name || '').replace(/ \d+$/, ''), ...middle(pts), cut ? '#8f1d22' : '#0f4a2a', i.id])
  }
  for (const [words, x, y, colour] of spots) says(words, x, y, colour)
  for (const r of here.rooms) if (r.name) { const [x, y] = middle(r.outline); says(r.name, x, y + size * 1.4, '#0a4f96') }
  return c
}
