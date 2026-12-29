// Boards made ready (shared/screenBoards.js): what is on them, that nothing
// hangs over the edge or another block, and that what doesn't fit is said.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boardSizeFor, menuBoard, ordersBoard } from '../screenBoards.js'
import { boardContext, normalizeBoard, renderBoardHtml } from '../screenLayout.js'

const section = (id, n, more = {}) => ({ id, title: 'Part ' + id, items: Array.from({ length: n }, (_, i) => ({ id: id + i, name: 'Dish number ' + i, price_pence: 950, description: 'With rice and something green on the side' })), ...more })
const menu = (...sections) => ({ id: 'm', name: 'Lunch', sections })
const FULL = { width: 1920, height: 1080 }
const names = r => r.layout.blocks.map(b => b.opts.section_id)

test('a place taller than wide gets a tall board', () => {
  assert.deepEqual(boardSizeFor(1, 0.6), FULL)
  assert.deepEqual(boardSizeFor(0.6, 1), { width: 1080, height: 1920 })
})

test('every part of a menu, in order, inside the board and over nothing else', () => {
  for (const size of [FULL, { width: 1080, height: 1920 }, { width: 3840, height: 2160 }]) {
    const r = menuBoard(menu(section('a', 5), section('b', 8), section('c', 3), section('d', 6)), size)
    assert.deepEqual([names(r), r.left_out], [['a', 'b', 'c', 'd'], []])
    const { blocks } = normalizeBoard(r.layout, size.width, size.height)
    for (const [i, b] of blocks.entries()) {
      assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= size.width && b.y + b.h <= size.height, JSON.stringify([size, b]))
      for (const o of blocks.slice(i + 1)) assert.ok(b.x + b.w <= o.x || o.x + o.w <= b.x || b.y + b.h <= o.y || o.y + o.h <= b.y, 'apart')
    }
  }
})

test('a short menu is written larger than a long one', () => {
  const size = n => menuBoard(menu(section('a', n), section('b', n)), FULL).layout.blocks[0].opts.name_size
  assert.ok(size(3) > size(16), size(3) + ' > ' + size(16))
})

test('one part alone fills the board in columns of its own', () => {
  const r = menuBoard(menu(section('a', 4), section('b', 24)), { ...FULL, sectionId: 'b' })
  assert.deepEqual([names(r), r.left_out], [['b'], []])
  assert.ok(r.layout.blocks[0].opts.columns > 1)
})

test('what doesn\'t fit is left off from there on, and said', () => {
  const r = menuBoard(menu(...'abcdefgh'.split('').map(id => section(id, 25))), FULL)
  assert.ok(r.left_out.length > 0 && names(r).length > 0)
  assert.equal(names(r).length + r.left_out.length, 8)
  assert.deepEqual(names(r), 'abcdefgh'.split('').slice(0, names(r).length))
  assert.deepEqual(menuBoard(menu(section('a', 300)), FULL).left_out, ['Part a'])
  const long = menuBoard(menu(section('a', 300), section('b', 2)), FULL)
  assert.deepEqual([names(long), long.left_out], [['a'], ['Part a', 'Part b']])
})

test('hidden and empty parts are not on it; nothing to show is null', () => {
  assert.deepEqual(names(menuBoard(menu(section('a', 2, { visibility: 'hidden' }), section('b', 0), section('c', 2)), FULL)), ['c'])
  assert.equal(menuBoard(menu(section('b', 0)), FULL), null)
  assert.equal(menuBoard(menu(section('a', 2)), { ...FULL, sectionId: 'gone' }), null)
})

test('the screens draw it: dishes and prices, and the order numbers', () => {
  const m = menu(section('a', 2))
  const html = renderBoardHtml(boardContext(menuBoard(m, FULL).layout, { menus: [m], ...FULL }))
  assert.match(html, /Dish number 1/)
  assert.match(html, /£9\.50/)
  assert.match(renderBoardHtml(boardContext(ordersBoard(FULL).layout, { ...FULL, orders: { preparing: [{ id: '1', number: '41' }], ready: [] } })), /41/)
})
