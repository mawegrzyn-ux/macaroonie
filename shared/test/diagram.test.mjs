import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DiagramError, normaliseDiagram, layoutDiagram, diagramSvg, MAX_NODES } from '../diagram.js'

const flow = {
  title: 'Closing <up>',
  nodes: [{ id: 'a', label: 'Cash up' }, { id: 'b', label: 'Till right?', shape: 'diamond' }, { id: 'c', label: 'Lock up', tone: 'green', shape: 'round' }, { id: 'd', label: 'Count again' }],
  edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c', label: 'Yes' }, { from: 'b', to: 'd', label: 'No' }, { from: 'd', to: 'a' }, { from: 'a', to: 'b' }, { from: 'c', to: 'c' }],
}

test('a diagram is checked: ids, arrows, limits', () => {
  const d = normaliseDiagram(flow)
  assert.equal(d.direction, 'down')
  assert.equal(d.edges.length, 4, 'a repeated arrow and an arrow to itself are left out')
  assert.equal(d.nodes[1].shape, 'diamond')
  assert.equal(normaliseDiagram({ ...flow, nodes: [...flow.nodes.slice(0, 3), { id: 'd', label: 'x', shape: 'star', tone: 'pink' }] }).nodes[3].shape, 'box')
  assert.throws(() => normaliseDiagram({ nodes: [] }), DiagramError)
  assert.throws(() => normaliseDiagram({ nodes: [{ id: 'a' }, { id: 'a' }] }), /Two boxes have the id "a"/)
  assert.throws(() => normaliseDiagram({ nodes: [{ id: 'a' }], edges: [{ from: 'a', to: 'z' }] }), /"z", which isn't a box/)
  assert.throws(() => normaliseDiagram({ nodes: Array.from({ length: MAX_NODES + 1 }, (_, i) => ({ id: 'n' + i })) }), /at most/)
})

test('the layout: each box below the boxes that point to it, none overlapping, a loop drawn back up', () => {
  const d = normaliseDiagram(flow)
  const lay = layoutDiagram(d)
  const at = Object.fromEntries(lay.nodes.map(n => [n.id, n]))
  assert.ok(at.a.y < at.b.y && at.b.y < at.c.y, 'down the page')
  assert.equal(at.c.y, at.d.y, 'the two answers share a layer')
  for (const n of lay.nodes) for (const m of lay.nodes) {
    if (n === m) continue
    const apart = Math.abs(n.x - m.x) >= (n.w + m.w) / 2 || Math.abs(n.y - m.y) >= (n.h + m.h) / 2
    assert.ok(apart, n.id + ' and ' + m.id + ' overlap')
  }
  for (const n of lay.nodes) assert.ok(n.x - n.w / 2 >= 0 && n.x + n.w / 2 <= lay.width && n.y + n.h / 2 <= lay.height, n.id + ' inside')
  const loop = lay.edges.find(e => e.from === 'd' && e.to === 'a')
  assert.equal(loop.back, true)
  assert.ok(loop.points[0].y > loop.points.at(-1).y, 'it starts at d, below, and ends at a')
  const across = layoutDiagram({ ...d, direction: 'right' })
  const ac = Object.fromEntries(across.nodes.map(n => [n.id, n]))
  assert.ok(ac.a.x < ac.b.x && ac.b.x < ac.c.x, 'across the page')
})

test('the drawing escapes every word', () => {
  const svg = diagramSvg(normaliseDiagram({ ...flow, nodes: [...flow.nodes.slice(0, 3), { id: 'd', label: '<script>alert(1)</script> & "x"' }] }), { title: true })
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
  assert.ok(!svg.includes('<script>'))
  assert.match(svg, /&lt;script&gt;/)
  assert.match(svg, /Closing &lt;up&gt;/, 'the title, escaped')
  assert.match(svg, /stroke-dasharray/, 'the loop is dashed')
  assert.ok(!diagramSvg(normaliseDiagram(flow)).includes('font-weight="600"'), 'no title unless asked')
})

test('a box listed before the boxes above it still sits below them', () => {
  // An org chart listed bottom up: R above P and Q, both above X.
  const d = normaliseDiagram({ nodes: [{ id: 'x', label: 'Team' }, { id: 'p', label: 'Kitchen' }, { id: 'q', label: 'Floor' }, { id: 'r', label: 'Manager' }],
    edges: [{ from: 'r', to: 'p' }, { from: 'r', to: 'q' }, { from: 'p', to: 'x' }, { from: 'q', to: 'x' }] })
  const at = Object.fromEntries(layoutDiagram(d).nodes.map(n => [n.id, n]))
  assert.ok(at.r.y < at.p.y && at.r.y < at.q.y, 'the manager above both')
  assert.equal(at.p.y, at.q.y, 'kitchen and floor on one layer')
  assert.ok(at.x.y > at.p.y, 'the team below')
  // A box that points to itself doesn't loop the layout.
  assert.equal(layoutDiagram(normaliseDiagram({ nodes: [{ id: 'a', label: 'A' }], edges: [{ from: 'a', to: 'a' }] })).nodes.length >= 1, true)
})

test('arrowId names the arrowhead marker and every arrow that points at it; the default is unchanged', () => {
  const d = normaliseDiagram(flow)
  const plain = diagramSvg(d)
  assert.match(plain, /<marker id="dg-arrow"/)
  assert.ok(!/url\(#(?!dg-arrow\))/.test(plain), 'every arrow points at dg-arrow')
  const own = diagramSvg(d, { arrowId: 'dg-arrow-7' })
  assert.match(own, /<marker id="dg-arrow-7"/)
  const refs = [...own.matchAll(/url\(#([^)]+)\)/g)].map(m => m[1])
  assert.ok(refs.length >= 3)
  assert.ok(refs.every(r => r === 'dg-arrow-7'), 'each arrow points at its own marker')
  assert.equal((own.match(/<marker /g) || []).length, 1)
  assert.match(diagramSvg(d, { arrowId: '"><script>' }), /<marker id="dg-arrow"/, 'an id that is not plain letters falls back')
})
