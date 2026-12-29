// A DXF file read as lines (shared/scene/dxf.js; docs/RESTAURANT_SCENE.md 22).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readDxf } from '../scene/dxf.js'

const near = (a, b, by, say) => assert.ok(Math.abs(a - b) <= by, `${say || ''} ${a} is not ${b} (within ${by})`)
const section = (name, ...groups) => ['0', 'SECTION', '2', name, ...groups.flat(Infinity).map(String), '0', 'ENDSEC']
const file = (entities, { head = [], tables = [], blocks = [] } = {}) => [...section('HEADER', head), ...section('TABLES', tables), ...section('BLOCKS', blocks), ...section('ENTITIES', entities), '0', 'EOF'].join('\r\n')
const line = (x1, y1, x2, y2, layer = 'WALL') => [0, 'LINE', 8, layer, 10, x1, 20, y1, 11, x2, 21, y2]
const box = [line(0, 0, 8000, 0), line(8000, 0, 8000, 6000), line(8000, 6000, 0, 6000), line(0, 6000, 0, 0)]
const ends = p => [Math.min(...p.points.map(q => q[0])), Math.min(...p.points.map(q => q[1])), Math.max(...p.points.map(q => q[0])), Math.max(...p.points.map(q => q[1]))].map(v => Math.round(v) || 0)

test('lines, with y down the sheet, their layers and the unit the file says', () => {
  const d = readDxf(file([box, line(1000, 1000, 2000, 1000, 'TABLE')], { head: [9, '$INSUNITS', 70, 4] }))
  assert.deepEqual([d.paths.length, d.unit, d.said, d.box], [5, 1, true, [0, -6000, 8000, 0]])
  assert.deepEqual(d.layers, [{ name: 'WALL', paths: 4 }, { name: 'TABLE', paths: 1 }])
  assert.deepEqual(d.paths[1].points, [[8000, 0], [8000, -6000]])
})

test('a file that doesn\'t say its unit is taken to be a building', () => {
  assert.deepEqual([readDxf(file(box)).unit, readDxf(file(box)).said], [1, false])
  assert.equal(readDxf(file([line(0, 0, 8, 0), line(8, 0, 8, 6)])).unit, 1000, 'metres')
  assert.equal(readDxf(file([line(0, 0, 0.5, 0), line(0.5, 0, 0.5, 0.5)])).unit, null, 'half of something')
  assert.equal(readDxf(file(box, { head: [9, '$INSUNITS', 70, 1] })).unit, 25.4)
})

test('lines of many corners, bows, circles and rounds', () => {
  const bow = readDxf(file([box, [0, 'LWPOLYLINE', 8, 'B', 90, 2, 70, 0, 10, 0, 20, 0, 42, 1, 10, 2000, 20, 0]])).paths.at(-1)
  assert.deepEqual(ends(bow), [0, 0, 2000, 1000], 'half a circle, on the right as one goes')
  const old = readDxf(file([box, [0, 'POLYLINE', 8, 'B', 70, 1], [0, 'VERTEX', 8, 'B', 10, 100, 20, 100], [0, 'VERTEX', 8, 'B', 10, 900, 20, 100], [0, 'VERTEX', 8, 'B', 10, 900, 20, 500], [0, 'SEQEND', 8, 'B'], line(1, 1, 2, 2, 'C')])).paths
  assert.deepEqual([old.at(-2).points.length, ends(old.at(-2)), old.at(-1).layer], [4, [100, -500, 900, -100], 'C'], 'closed, and what comes after it is read')
  assert.deepEqual(ends(readDxf(file([box, [0, 'CIRCLE', 8, 'B', 10, 3000, 20, 3000, 40, 500]])).paths.at(-1)), [2500, -3500, 3500, -2500])
  assert.deepEqual(ends(readDxf(file([box, [0, 'ARC', 8, 'B', 10, 0, 20, 0, 40, 900, 50, 270, 51, 0]])).paths.at(-1)), [0, 0, 900, 900], 'over the top of the circle')
  assert.deepEqual(ends(readDxf(file([box, [0, 'ELLIPSE', 8, 'B', 10, 0, 20, 0, 11, 1000, 21, 0, 40, 0.5]])).paths.at(-1)), [-1000, -500, 1000, 500])
})

test('a block is put where it goes, as large and turned as it says, on the layer it is on', () => {
  const blocks = [[0, 'BLOCK', 8, '0', 2, 'CHAIR', 10, 100, 20, 0], line(100, 0, 300, 0, '0'), [0, 'ENDBLK']]
  const put = (...more) => readDxf(file([box, [0, 'INSERT', 8, 'FURN', 2, 'CHAIR', 10, 1000, 20, 1000, ...more]], { blocks })).paths.slice(4)
  assert.deepEqual(put().map(p => [p.layer, ends(p)]), [['FURN', [1000, -1000, 1200, -1000]]])
  assert.deepEqual(put(41, 2, 42, 2, 50, 90).map(ends), [[1000, -1400, 1000, -1000]])
  assert.deepEqual(put(70, 3, 44, 500).map(p => ends(p)[0]), [1000, 1500, 2000], 'three in a row')
  // One that holds itself ends.
  assert.ok(readDxf(file([box, [0, 'INSERT', 8, 'F', 2, 'X']], { blocks: [[0, 'BLOCK', 2, 'X'], line(0, 0, 1, 1), [0, 'INSERT', 8, 'F', 2, 'X', 70, 100, 71, 100], [0, 'ENDBLK']] })).paths.length > 4)
})

test('words, without the codes for how they look', () => {
  const [a, b] = readDxf(file([box, [0, 'TEXT', 8, 'T', 10, 1000, 20, 2000, 40, 250, 50, 90, 1, 'KITCHEN %%c200'], [0, 'MTEXT', 8, 'T', 10, 0, 20, 0, 40, 200, 1, '{\\fArial|b1;Dining\\Proom}']])).texts
  assert.deepEqual([a.words, a.at, a.high, Math.round(a.turn)], ['KITCHEN dia 200', [1000, -2000], 250, 90])
  assert.equal(b.words, 'Dining room')
})

test('what is switched off, on a sheet of its own or far away is left out', () => {
  const d = readDxf(file([box, line(0, 0, 1000, 1000, 'OFF'), [...line(0, 0, 5000, 5000), 67, 1], ...Array.from({ length: 30 }, (_, i) => line(0, i * 100, 100, i * 100))], { tables: [[0, 'LAYER', 2, 'OFF', 62, -7]] }))
  assert.deepEqual(d.layers.map(l => l.name), ['WALL'])
  assert.equal(d.paths.length, 34)
  const far = readDxf(file([...Array.from({ length: 60 }, () => box).flat(), line(900000, 0, 900100, 0)]))
  assert.deepEqual(far.box, [0, -6000, 8000, 0])
})

test('what is no drawing says so in words', () => {
  for (const [text, say] of [['hello\nthere', /isn't a DXF/], ['AutoCAD Binary DXF\r\n', /binary/], ['', /isn't whole/], [file([]), /nothing to see/], [['0', 'SECTION', '2', 'HEADER', '0', 'ENDSEC'].join('\n'), /isn't whole/]]) assert.throws(() => readDxf(text), say)
})
