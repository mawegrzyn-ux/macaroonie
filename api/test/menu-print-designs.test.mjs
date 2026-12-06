// Menu print designs (menu_print_designs, migrations 121 and 135): the
// grid a design is saved on and the page it prints. The save refuses a
// block outside the page, on a flat or folded sheet, by the same geometry
// the designer clamps to (layoutGeometry() on shared/printGrid.js since
// 30 Nov 2026); the designed print page draws each block where the grid
// puts it, in mm, at the paper's size. The printed header names the group
// by the names rule (docs/BUSINESS_NAMES.md decision 11): the Brand name,
// else the Account name, never a location's own Site name.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'

let ids, owner, other, menu, section, dish

const flat = blocks => ({ paper_size: 'A4', orientation: 'landscape', margin_mm: 10, cols: 12, row_mm: 5, pages: [{ id: 'p1', blocks }] })
const text = (id, x, y, w, h) => ({ id, type: 'text', x, y, w, h, opts: { text: 'Zqp ' + id } })

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  other = as(B.owner, ids.b)
  menu = await ok(owner.post('/api/menus', { name: 'Zqp Lunch', slug: 'zqp-lunch' }))
  const full = await ok(owner.get(`/api/menus/${menu.id}`))
  await ok(owner.patch(`/api/menus/${menu.id}`, {
    ...full,
    sections: [{ title: 'Zqp Noodles', items: [{ name: 'Zqp Pad Thai', price_pence: 1250, is_orderable: true }] }],
  }), 'menu tree')
  await ok(owner.post(`/api/menus/${menu.id}/publish`, {}), 'publish')
  const tree = await ok(owner.get(`/api/menus/${menu.id}`))
  section = tree.sections[0]
  dish = section.items[0]
})
after(closeApp)

test('a flat A4 sheet: 12 x 38 cells; a block on the last row saves, one past the edge is refused', async () => {
  const edge = await owner.post(`/api/menus/${menu.id}/designs`, { name: 'Zqp edge', layout: flat([text('a', 0, 37, 12, 1)]) })
  assert.equal(edge.status, 201, edge.body)
  for (const [what, b] of [['below the page', text('b', 0, 38, 12, 1)], ['right of the page', text('c', 11, 0, 2, 1)], ['taller than the page', text('d', 0, 0, 1, 39)]]) {
    const res = await owner.post(`/api/menus/${menu.id}/designs`, { name: 'Zqp out', layout: flat([b]) })
    assert.equal(res.status, 400, what + ': ' + res.body)
  }
  // Saving over a design checks it the same way, and leaves it as it was.
  const out = await owner.put(`/api/menus/${menu.id}/designs/${edge.json.id}`, { layout: flat([text('e', 0, 38, 1, 1)]) })
  assert.equal(out.status, 400, out.body)
  const { designs } = await ok(owner.get(`/api/menus/${menu.id}/design`))
  assert.equal(designs.find(d => d.id === edge.json.id).layout.pages[0].blocks[0].y, 37)
})

test('a block that is not whole cells gets the schema\'s message alone; one past the edge as well gets both', async () => {
  // The schema holds each block to whole cells (int, x and y >= 0, w and h
  // >= 1); those failures don't stop the parse, so the bounds check runs
  // after them and checks only the right and bottom edges, as it always did.
  const issues = async b => {
    const res = await owner.post(`/api/menus/${menu.id}/designs`, { name: 'Zqp bad', layout: flat([b]) })
    assert.equal(res.status, 400, res.body)
    return res.json.issues.layout
  }
  assert.deepEqual(await issues(text('a', 1.5, 0, 2, 1)), ['Expected integer, received float'])
  assert.deepEqual(await issues(text('a', -1, 0, 2, 1)), ['Number must be greater than or equal to 0'])
  assert.deepEqual(await issues(text('a', 0, 0, 0, 1)), ['Number must be greater than or equal to 1'])
  assert.deepEqual(await issues(text('a', 1.5, 0, 11, 1)), ['Expected integer, received float', 'Block a is outside the page'])
  assert.deepEqual(await issues(text('a', 11, 0, 2, 1)), ['Block a is outside the page'])
})

test('a sheet folded top and bottom has an even number of rows; a section or dish block needs its ref', async () => {
  const folded = rows => ({ ...flat(rows), fold: 'horizontal', fold_gap_mm: 10 })
  // (210 - 20 - 10) / 5 = 36 rows, even.
  assert.equal((await owner.post(`/api/menus/${menu.id}/designs`, { name: 'Zqp fold', layout: folded([text('f', 0, 35, 1, 1)]) })).status, 201)
  assert.equal((await owner.post(`/api/menus/${menu.id}/designs`, { name: 'Zqp fold out', layout: folded([text('g', 0, 36, 1, 1)]) })).status, 400)
  const noRef = await owner.post(`/api/menus/${menu.id}/designs`, { name: 'Zqp no ref', layout: flat([{ id: 'h', type: 'item', x: 0, y: 0, w: 2, h: 2 }]) })
  assert.equal(noRef.status, 400)
})

test('the designed print draws every block at its grid place in mm, on a flat and a folded sheet', async () => {
  const design = await ok(owner.post(`/api/menus/${menu.id}/designs`, { name: 'Zqp print', layout: {
    paper_size: 'A4', orientation: 'portrait', margin_mm: 10, cols: 12, row_mm: 5, fold: 'vertical', fold_gap_mm: 10, fold_line: true,
    pages: [{ id: 'p1', blocks: [
      { id: 's', type: 'section', ref: section.id, x: 0, y: 0, w: 6, h: 4, opts: { mode: 'full' } },
      { id: 'i', type: 'item', ref: dish.id, x: 6, y: 2, w: 6, h: 4 },
      text('t', 5, 10, 2, 2),
    ] }],
  } }))
  const page = await as(null, null).get(`/api/menus/${menu.id}/print?design=${design.id}`)
  assert.equal(page.status, 200)
  assert.match(page.body, /data-w="210" data-h="297"/)
  assert.match(page.body, /@page \{ size: A4 portrait; margin: 0; \}/)
  // 12 columns of 15 mm, split 6 and 6 by the 10 mm fold gap.
  const style = id => {
    const at = page.body.indexOf(id === 't' ? 'Zqp t' : id === 'i' ? 'Zqp Pad Thai</span>' : 'Zqp Noodles')
    const open = page.body.lastIndexOf('<div class="ml-block', at)
    return page.body.slice(open, page.body.indexOf('>', open))
  }
  assert.match(style('s'), /left:0mm;top:0mm;width:90mm;height:20mm/)
  assert.match(style('i'), /left:100mm;top:10mm;width:90mm;height:20mm/, 'right of the fold, after the gap')
  assert.match(style('t'), /left:75mm;top:50mm;width:40mm;height:10mm/, 'across the fold: two columns and the gap')
  assert.match(page.body, /class="ml-fold-line ml-fold-v" style="left:90mm;top:0mm;width:10mm;height:275mm"/)
  assert.match(page.body, /class="ml-content" style="left:10mm;top:10mm;width:190mm;height:275mm"/)
})

test('another tenant can neither save to nor see the menu\'s designs', async () => {
  const { designs } = await ok(owner.get(`/api/menus/${menu.id}/design`))
  assert.equal((await other.put(`/api/menus/${menu.id}/designs/${designs[0].id}`, { layout: flat([]) })).status, 404)
  assert.equal((await other.post(`/api/menus/${menu.id}/designs`, { name: 'Zqp theirs', layout: flat([]) })).status, 404)
})

test('the printed header names the group by its Brand name, else its Account name, escaped; never a location\'s own name', async () => {
  const guest = as(null, null)
  const named = async m => {
    const d = await ok(owner.get(`/api/menus/${m}/design`))
    return [d.tenant_name, d.tenant_name_source]
  }
  // The automatic layout prints (the first design saved above was printing).
  await ok(owner.put(`/api/menus/${menu.id}/print-design`, { design_id: null }))
  // No Brand name yet: the Account name (Platform), and the designer says so.
  assert.deepEqual(await named(menu.id), ['Thai House', 'account'])
  const plain = await guest.get(`/api/menus/${menu.id}/print`)
  assert.equal(plain.status, 200)
  assert.match(plain.body, /<strong>Thai House<\/strong>/)

  try {
    await ok(owner.patch('/api/website/tenant-site', { brand_name: 'Zqp <One> & Thai' }))
    assert.deepEqual(await named(menu.id), ['Zqp <One> & Thai', 'brand'])
    const shown = 'Zqp &lt;One&gt; &amp; Thai'
    // The automatic layout (live version: the name isn't menu content, so no
    // publish is needed), the dietary list and a designed header block.
    const auto = await guest.get(`/api/menus/${menu.id}/print`)
    assert.ok(auto.body.includes('<strong>' + shown + '</strong>'), 'automatic print header')
    assert.ok(!auto.body.includes('Thai House'), 'the Account name is gone')
    assert.ok(!auto.body.includes('<One>'), 'escaped')
    const dietary = await guest.get(`/api/menus/${menu.id}/print?view=dietary`)
    assert.ok(dietary.body.includes('<strong>' + shown + '</strong>'), 'dietary list')
    const design = await ok(owner.post(`/api/menus/${menu.id}/designs`, { name: 'Zqp header', layout: flat([
      { id: 'h', type: 'header', x: 0, y: 0, w: 12, h: 6 },
      { id: 'c', type: 'header', x: 0, y: 6, w: 12, h: 2, opts: { variant: 'compact' } },
    ]) }))
    const designed = await guest.get(`/api/menus/${menu.id}/print?design=${design.id}`)
    assert.ok(designed.body.includes('<div class="ml-head-right"><strong>' + shown + '</strong>'), 'designed header')
    assert.ok(designed.body.includes('<span class="ml-compact-right">' + shown + '</span>'), 'one-line header')
    assert.ok(!designed.body.includes('Thai House'))

    // A menu for one location prints the group's Brand name even when the
    // location has its own look and its own Site name (decision 15).
    const venue = await ok(owner.post('/api/venues', { name: 'Zqp Soho', slug: 'zqp-soho', timezone: 'Europe/London' }))
    await ok(owner.post('/api/website/config', { venue_id: venue.id }))
    await ok(owner.patch('/api/website/config?venue_id=' + venue.id, { site_name: 'Zqp Thai Soho', use_brand_override: true, phone: '020 7946 0000' }))
    const local = await ok(owner.post('/api/menus', { name: 'Zqp Soho lunch', slug: 'zqp-soho-lunch', venue_id: venue.id }))
    assert.deepEqual(await named(local.id), ['Zqp <One> & Thai', 'brand'])
    assert.equal((await ok(owner.get(`/api/menus/${local.id}/design`))).phone, '020 7946 0000', 'the location still gives its phone')

    // A Brand name of spaces is no name: the Account name again.
    await ok(owner.patch('/api/website/tenant-site', { brand_name: '   ' }))
    assert.deepEqual(await named(menu.id), ['Thai House', 'account'])
  } finally {
    await ok(owner.patch('/api/website/tenant-site', { brand_name: null }))
  }
})
