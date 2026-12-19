// shared/diagram.js
//
// Diagrams Pepper shows in the chat (5 Dec 2026, the show_diagram tool in
// api/src/ai/tools/artifacts.js): boxes joined by arrows, laid out in layers
// (a flowchart, a process, who reports to whom, how a system fits together),
// drawn as an SVG string. Nothing here touches the DOM, and every word that
// reaches the SVG is escaped.
//
//   normaliseDiagram(input)       -> { title, direction, nodes, edges, note, cut }
//                                    (throws DiagramError: a sentence for the model)
//   layoutDiagram(diagram)        -> { width, height, nodes: [{ id, x, y, w, h, lines, shape, tone }],
//                                      edges: [{ from, to, label, points, back }] }
//   diagramSvg(diagram, { title, arrowId })  the drawing; title: true writes the title above it (a download); arrowId names its arrowhead marker (default dg-arrow)
//
// The layout: arrows that go back up (a loop) are turned round while laying
// out, each box goes one layer below the lowest box that points to it, an
// arrow that skips layers bends round the boxes between, and each layer's
// order is swept by the average place of its neighbours to cut crossings.

import { textWidth, fitText } from './reports/chart.js'

export const MAX_NODES = 40
export const MAX_EDGES = 60
export const SHAPES = ['box', 'round', 'diamond', 'circle']
export const TONES = ['plain', 'blue', 'green', 'amber', 'red', 'grey']
export const DIRECTIONS = ['down', 'right']

export class DiagramError extends Error {}

const INK = '#0b0b0b'
const INK_2 = '#52514e'
const FONT = 'system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif'
const TONE_COLOURS = {
  plain: { fill: '#ffffff', stroke: '#52514e' },
  blue:  { fill: '#e8f1fc', stroke: '#2a78d6' },
  green: { fill: '#e6f6ef', stroke: '#1b8a5f' },
  amber: { fill: '#fdf3dc', stroke: '#b97c00' },
  red:   { fill: '#fdeaea', stroke: '#c43c3c' },
  grey:  { fill: '#f4f4f1', stroke: '#898781' },
}
/** The size of the words in a box, in the drawing's own units. */
export const DIAGRAM_TEXT_SIZE = 13
const SIZE = DIAGRAM_TEXT_SIZE   // the words in a box
const LINE = 17             // a line of words
const PAD_X = 14, PAD_Y = 10
const WRAP = 160            // the widest line in a box
const MAX_LINES = 4
const GAP = 28              // between boxes in a layer
const LAYER_GAP = 64        // between layers
const MARGIN = 16
const EDGE_SIZE = 11

const squash = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
const r1 = v => Math.round(v * 10) / 10

/** A diagram from what the model sent: nodes ({ id, label, shape, tone }) and edges ({ from, to, label }). */
export function normaliseDiagram(input) {
  const rawNodes = Array.isArray(input?.nodes) ? input.nodes : []
  if (!rawNodes.length) throw new DiagramError('A diagram needs at least one box (nodes).')
  if (rawNodes.length > MAX_NODES) throw new DiagramError('A diagram can have ' + MAX_NODES + ' boxes at most: split it into two.')
  const nodes = []
  const seen = new Set()
  for (const [i, n] of rawNodes.entries()) {
    const id = squash(n?.id ?? n?.label ?? i + 1, 60)
    if (!id) continue
    if (seen.has(id)) throw new DiagramError('Two boxes have the id "' + id + '": give each its own.')
    seen.add(id)
    nodes.push({
      id,
      label: squash(n?.label ?? id, 120) || id,
      shape: SHAPES.includes(n?.shape) ? n.shape : 'box',
      tone: TONES.includes(n?.tone) ? n.tone : 'plain',
    })
  }
  const rawEdges = Array.isArray(input?.edges) ? input.edges : []
  if (rawEdges.length > MAX_EDGES) throw new DiagramError('A diagram can have ' + MAX_EDGES + ' arrows at most.')
  const edges = []
  const pairs = new Set()
  for (const e of rawEdges) {
    const from = squash(e?.from, 60), to = squash(e?.to, 60)
    if (!seen.has(from)) throw new DiagramError('An arrow starts at "' + from + '", which isn\'t a box\'s id.')
    if (!seen.has(to)) throw new DiagramError('An arrow goes to "' + to + '", which isn\'t a box\'s id.')
    if (from === to || pairs.has(from + '\u0000' + to)) continue
    pairs.add(from + '\u0000' + to)
    edges.push({ from, to, label: squash(e?.label, 40) || null })
  }
  return {
    title: squash(input?.title, 120) || null,
    direction: DIRECTIONS.includes(input?.direction) ? input.direction : 'down',
    nodes, edges,
    note: squash(input?.note, 300) || null,
  }
}

/** A label in lines of at most WRAP wide, MAX_LINES lines (the last cut short with an ellipsis). */
function wrap(label) {
  const words = String(label).split(' ')
  const lines = []
  let line = ''
  for (const w of words) {
    const next = line ? line + ' ' + w : w
    if (textWidth(next, SIZE) <= WRAP || !line) line = next
    else { lines.push(line); line = w }
  }
  if (line) lines.push(line)
  const out = lines.slice(0, MAX_LINES).map(l => fitText(l, WRAP, SIZE))
  if (lines.length > MAX_LINES) out[MAX_LINES - 1] = fitText(out[MAX_LINES - 1] + ' ' + lines.slice(MAX_LINES).join(' '), WRAP, SIZE)
  return out
}

function boxSize(node, lines) {
  const textW = Math.max(...lines.map(l => textWidth(l, SIZE)), 20)
  const textH = lines.length * LINE
  let w = textW + PAD_X * 2, h = textH + PAD_Y * 2
  if (node.shape === 'diamond') { w = w * 1.5 + 8; h = h * 1.5 + 8 }
  if (node.shape === 'circle') { const d = Math.max(w, h) * 1.1; w = d; h = d }
  if (node.shape === 'round') w += 8
  return { w: Math.max(56, Math.round(w)), h: Math.max(36, Math.round(h)) }
}

/** Where every box and arrow goes. */
export function layoutDiagram(diagram) {
  const across = diagram.direction === 'right'   // layers run left to right
  const byId = new Map()
  for (const n of diagram.nodes) {
    const lines = wrap(n.label)
    const { w, h } = boxSize(n, lines)
    byId.set(n.id, { ...n, lines, w, h, layer: 0, order: 0, dummy: false })
  }

  // 1. Loops: an arrow back to a box already on the path is turned round.
  const out = new Map(diagram.nodes.map(n => [n.id, []]))
  diagram.edges.forEach((e, i) => out.get(e.from).push({ ...e, i }))
  const state = new Map()
  const back = new Set()
  const visit = id => {
    state.set(id, 1)
    for (const e of out.get(id)) {
      const s = state.get(e.to)
      if (s === 1) back.add(e.i)
      else if (!s) visit(e.to)
    }
    state.set(id, 2)
  }
  for (const n of diagram.nodes) if (!state.get(n.id)) visit(n.id)
  const dag = diagram.edges.map((e, i) => (back.has(i) ? { from: e.to, to: e.from, i } : { from: e.from, to: e.to, i }))

  // 2. Layers: one below the lowest box that points here.
  const preds = new Map(diagram.nodes.map(n => [n.id, []]))
  for (const e of dag) preds.get(e.to).push(e.from)
  // The arrows are a DAG now (each loop's back arrow turned round), so a
  // box's layer only needs remembering, not a guard against going round:
  // a guard that skipped boxes already worked out put a box beside the one
  // it points to.
  const layerOf = new Map()
  const depth = id => {
    if (layerOf.has(id)) return layerOf.get(id)
    let l = 0
    for (const p of preds.get(id)) if (p !== id) l = Math.max(l, depth(p) + 1)
    layerOf.set(id, l)
    return l
  }
  for (const n of diagram.nodes) byId.get(n.id).layer = depth(n.id)

  // 3. An arrow that skips layers goes through a point in each layer between.
  const chains = []   // per edge: the ids along it, top to bottom
  let dummies = 0
  for (const e of dag) {
    const a = byId.get(e.from), b = byId.get(e.to)
    const chain = [e.from]
    for (let l = a.layer + 1; l < b.layer; l++) {
      const id = '\u0000d' + dummies++
      byId.set(id, { id, dummy: true, layer: l, w: 8, h: 8, order: 0 })
      chain.push(id)
    }
    chain.push(e.to)
    chains[e.i] = chain
  }
  const layers = []
  for (const n of byId.values()) (layers[n.layer] ||= []).push(n.id)
  for (const l of layers) l.forEach((id, i) => { byId.get(id).order = i })
  const up = new Map([...byId.keys()].map(id => [id, []]))
  const down = new Map([...byId.keys()].map(id => [id, []]))
  for (const c of chains) {
    for (let k = 0; k + 1 < c.length; k++) { down.get(c[k]).push(c[k + 1]); up.get(c[k + 1]).push(c[k]) }
  }

  // 4. Order: sweep down and up by the average place of each box's neighbours,
  //    keeping the order with the fewest crossings.
  const crossings = () => {
    let n = 0
    for (let l = 0; l + 1 < layers.length; l++) {
      const segs = []
      for (const id of layers[l]) for (const t of down.get(id)) segs.push([byId.get(id).order, byId.get(t).order])
      for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
        if ((segs[i][0] - segs[j][0]) * (segs[i][1] - segs[j][1]) < 0) n++
      }
    }
    return n
  }
  const sortBy = (l, nbrs) => {
    const ids = layers[l]
    const key = new Map(ids.map(id => {
      const ns = nbrs.get(id)
      return [id, ns.length ? ns.reduce((s, x) => s + byId.get(x).order, 0) / ns.length : byId.get(id).order]
    }))
    ids.sort((a, b) => key.get(a) - key.get(b) || byId.get(a).order - byId.get(b).order)
    ids.forEach((id, i) => { byId.get(id).order = i })
  }
  let best = crossings(), bestOrder = layers.map(l => [...l])
  for (let pass = 0; pass < 8 && best > 0; pass++) {
    if (pass % 2 === 0) for (let l = 1; l < layers.length; l++) sortBy(l, up)
    else for (let l = layers.length - 2; l >= 0; l--) sortBy(l, down)
    const c = crossings()
    if (c < best) { best = c; bestOrder = layers.map(l => [...l]) }
  }
  bestOrder.forEach((ids, l) => { layers[l] = ids; ids.forEach((id, i) => { byId.get(id).order = i }) })

  // 5. Places. "Along" is across a layer (x going down), "deep" from layer to layer.
  const along = n => (across ? n.h : n.w)
  const deepSize = n => (across ? n.w : n.h)
  const pos = new Map()
  for (const ids of layers) {
    let x = 0
    for (const id of ids) { const n = byId.get(id); pos.set(id, x + along(n) / 2); x += along(n) + GAP }
  }
  const settle = (ids, want) => {
    // Each box as near its wanted place as the boxes beside it allow, in order.
    const xs = ids.map(id => want.get(id))
    for (let i = 1; i < ids.length; i++) {
      const min = xs[i - 1] + (along(byId.get(ids[i - 1])) + along(byId.get(ids[i]))) / 2 + GAP
      if (xs[i] < min) xs[i] = min
    }
    for (let i = ids.length - 2; i >= 0; i--) {
      const max = xs[i + 1] - (along(byId.get(ids[i + 1])) + along(byId.get(ids[i]))) / 2 - GAP
      if (xs[i] > max) xs[i] = max
    }
    ids.forEach((id, i) => pos.set(id, xs[i]))
  }
  for (let pass = 0; pass < 6; pass++) {
    const order = pass % 2 === 0 ? layers.map((_, l) => l).slice(1) : layers.map((_, l) => l).reverse().slice(1)
    const nbrs = pass % 2 === 0 ? up : down
    for (const l of order) {
      const want = new Map(layers[l].map(id => {
        const ns = nbrs.get(id)
        return [id, ns.length ? ns.reduce((s, x) => s + pos.get(x), 0) / ns.length : pos.get(id)]
      }))
      settle(layers[l], want)
    }
  }
  let minAlong = Infinity, maxAlong = -Infinity
  for (const [id, x] of pos) { const n = byId.get(id); minAlong = Math.min(minAlong, x - along(n) / 2); maxAlong = Math.max(maxAlong, x + along(n) / 2) }
  const depthAt = []
  let d = 0
  for (const ids of layers) {
    const size = Math.max(...ids.map(id => deepSize(byId.get(id))))
    depthAt.push({ mid: d + size / 2 })
    d += size + LAYER_GAP
  }
  const total = d - LAYER_GAP
  const place = n => {
    const a = pos.get(n.id) - minAlong + MARGIN, b = depthAt[n.layer].mid + MARGIN
    return across ? { x: b, y: a } : { x: a, y: b }
  }
  const width = Math.ceil((across ? total : maxAlong - minAlong) + MARGIN * 2)
  const height = Math.ceil((across ? maxAlong - minAlong : total) + MARGIN * 2)

  const nodes = diagram.nodes.map(n => {
    const b = byId.get(n.id)
    const { x, y } = place(b)
    return { id: n.id, label: n.label, x, y, w: b.w, h: b.h, lines: b.lines, shape: n.shape, tone: n.tone }
  })
  const at = new Map(nodes.map(n => [n.id, n]))
  // Where an arrow leaves or reaches a box: on the side that faces the next
  // layer, the arrows on one side spread along it in the order of where they
  // go, so none start from the same point.
  const ports = new Map()   // node id + side -> [{ i, toward: along place of the next point }]
  diagram.edges.forEach((_, i) => {
    const c = chains[i]
    const add = (id, side, next) => {
      const key = id + '\u0000' + side
      if (!ports.has(key)) ports.set(key, [])
      ports.get(key).push({ i, next: pos.get(next) })
    }
    add(c[0], 1, c[1])
    add(c[c.length - 1], -1, c[c.length - 2])
  })
  const offset = new Map()  // edge index + side -> distance from the middle of the side
  for (const [key, list] of ports) {
    const [id, side] = key.split('\u0000')
    const n = byId.get(id)
    list.sort((a, b) => a.next - b.next)
    const room = along(n) * (n.shape === 'diamond' || n.shape === 'circle' ? 0.3 : 0.6)
    const step = list.length > 1 ? Math.min(18, room / (list.length - 1)) : 0
    list.forEach((p, k) => offset.set(p.i + ':' + side, (k - (list.length - 1) / 2) * step))
  }
  const edgeOf = (n, toward, o) => {
    const half = across ? n.w / 2 : n.h / 2
    const span = (across ? n.h : n.w) / 2
    const f = Math.min(1, Math.abs(o) / span)
    // A diamond's and a circle's edge comes in towards the side's ends.
    const reach = n.shape === 'diamond' ? half * (1 - f) : n.shape === 'circle' ? half * Math.sqrt(1 - f * f) : half
    return across ? { x: n.x + toward * reach, y: n.y + o } : { x: n.x + o, y: n.y + toward * reach }
  }
  const edges = diagram.edges.map((e, i) => {
    const chain = chains[i]
    const pts = chain.map((id, k) => {
      if (k === 0) return edgeOf(at.get(id), 1, offset.get(i + ':1') || 0)
      if (k === chain.length - 1) return edgeOf(at.get(id), -1, offset.get(i + ':-1') || 0)
      return place(byId.get(id))
    })
    const isBack = back.has(i)
    return { from: e.from, to: e.to, label: e.label, back: isBack, points: isBack ? pts.reverse() : pts }
  })
  return { width, height, nodes, edges }
}

// A smooth path through the points: straight out of a box, curving between layers.
function pathOf(points, across) {
  let d = 'M' + r1(points[0].x) + ',' + r1(points[0].y)
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i]
    const m = across ? (b.x - a.x) / 2 : (b.y - a.y) / 2
    const c1 = across ? [a.x + m, a.y] : [a.x, a.y + m]
    const c2 = across ? [b.x - m, b.y] : [b.x, b.y - m]
    d += 'C' + r1(c1[0]) + ',' + r1(c1[1]) + ' ' + r1(c2[0]) + ',' + r1(c2[1]) + ' ' + r1(b.x) + ',' + r1(b.y)
  }
  return d
}

function shapeSvg(n) {
  const c = TONE_COLOURS[n.tone] || TONE_COLOURS.plain
  const paint = ' fill="' + c.fill + '" stroke="' + c.stroke + '" stroke-width="1.5"'
  const x = n.x - n.w / 2, y = n.y - n.h / 2
  if (n.shape === 'diamond') {
    return '<polygon points="' + [[n.x, y], [x + n.w, n.y], [n.x, y + n.h], [x, n.y]].map(p => r1(p[0]) + ',' + r1(p[1])).join(' ') + '"' + paint + '/>'
  }
  if (n.shape === 'circle') return '<ellipse cx="' + r1(n.x) + '" cy="' + r1(n.y) + '" rx="' + r1(n.w / 2) + '" ry="' + r1(n.h / 2) + '"' + paint + '/>'
  const rx = n.shape === 'round' ? n.h / 2 : 6
  return '<rect x="' + r1(x) + '" y="' + r1(y) + '" width="' + r1(n.w) + '" height="' + r1(n.h) + '" rx="' + r1(rx) + '"' + paint + '/>'
}

function wordsSvg(n) {
  const top = n.y - ((n.lines.length - 1) * LINE) / 2
  return n.lines.map((l, i) => '<text x="' + r1(n.x) + '" y="' + r1(top + i * LINE) + '" text-anchor="middle" dominant-baseline="central" font-size="' + SIZE + '" fill="' + INK + '">' + esc(l) + '</text>').join('')
}

/** The diagram as an SVG string. */
export function diagramSvg(diagram, { title = false, arrowId = 'dg-arrow' } = {}) {
  // Two diagrams in one document (a slide deck) each need their own marker
  // id: an arrow points at the first marker with its id in the document.
  const arrow = /^[a-z][a-z0-9-]*$/i.test(String(arrowId)) ? String(arrowId) : 'dg-arrow'
  const lay = layoutDiagram(diagram)
  const across = diagram.direction === 'right'
  const head = title && diagram.title ? 32 : 0
  const W = Math.max(lay.width, head ? Math.ceil(textWidth(diagram.title, 15)) + MARGIN * 2 : 0)
  const H = lay.height + head
  const label = diagram.title || 'Diagram'
  let inner = '<defs><marker id="' + arrow + '" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">'
    + '<path d="M0,0L10,5L0,10z" fill="' + INK_2 + '"/></marker></defs>'
    + '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="#ffffff"/>'
  if (head) inner += '<text x="' + MARGIN + '" y="22" font-size="15" font-weight="600" fill="' + INK + '">' + esc(diagram.title) + '</text>'
  inner += '<g transform="translate(' + Math.round((W - lay.width) / 2) + ',' + head + ')">'
  for (const e of lay.edges) {
    inner += '<path d="' + pathOf(e.points, across) + '" fill="none" stroke="' + INK_2 + '" stroke-width="1.5"'
      + (e.back ? ' stroke-dasharray="5 4"' : '') + ' marker-end="url(#' + arrow + ')"/>'
  }
  for (const n of lay.nodes) inner += shapeSvg(n) + wordsSvg(n)
  for (const e of lay.edges) {
    if (!e.label) continue
    const pts = e.points
    const k = Math.floor((pts.length - 1) / 2)
    const a = pts[k], b = pts[k + 1] || pts[k]
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2
    const text = fitText(e.label, 140, EDGE_SIZE)
    const tw = textWidth(text, EDGE_SIZE) + 10
    inner += '<rect x="' + r1(mx - tw / 2) + '" y="' + r1(my - 9) + '" width="' + r1(tw) + '" height="18" rx="4" fill="#ffffff" stroke="#e1e0d9"/>'
      + '<text x="' + r1(mx) + '" y="' + r1(my) + '" text-anchor="middle" dominant-baseline="central" font-size="' + EDGE_SIZE + '" fill="' + INK_2 + '">' + esc(text) + '</text>'
  }
  inner += '</g>'
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img"'
    + ' aria-label="' + esc(label) + '" font-family="' + esc(FONT) + '">'
    + '<title>' + esc(label) + '</title>' + inner + '</svg>'
}
