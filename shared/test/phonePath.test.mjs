// shared/phonePath.js: where an office address opens on the phone.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { phonePath } from '../phonePath.js'
import { ROUTE_CATALOG } from '../nav/index.js'
import { pageAccepts } from '../nav/links.js'

const V = '0b7c1d2e-1111-4222-8333-444455556666'

test('a page the phone has opens there, its venue and day kept', () => {
  assert.equal(phonePath('/rota?venue=' + V + '&week=2026-11-23'), '/mobile/rota?venue=' + V + '&week=2026-11-23')
  assert.equal(phonePath('/bookings?date=2026-11-23'), '/mobile/guest-list?date=2026-11-23')
  assert.equal(phonePath('/orders?order=x'), '/mobile/orders?order=x')
  assert.equal(phonePath('/cash-recon?tab=wages&venue=' + V), '/mobile/wages?tab=wages&venue=' + V)
  assert.equal(phonePath('/cash-recon?tab=week'), '/mobile/cash-up?tab=week')
  assert.equal(phonePath('/stock?tab=waste'), '/mobile/stock-waste?tab=waste')
  assert.equal(phonePath('/mobile/notices'), '/mobile/notices', 'the phone\'s own stays')
})

test('a report opens on the phone; the builder, Past runs and Schedules are the office\'s', () => {
  assert.equal(phonePath('/reports/' + V), '/mobile/reports/' + V)
  assert.equal(phonePath('/reports/starter:till_sales_by_day?from=2026-11-01'), '/mobile/reports/starter:till_sales_by_day?from=2026-11-01')
  assert.equal(phonePath('/reports/starter%3Atill_sales_by_day'), '/mobile/reports/starter%3Atill_sales_by_day')
  for (const p of ['/reports/runs', '/reports/schedules', '/reports/new', '/reports/' + V + '/edit']) assert.equal(phonePath(p), null, p)
})

test('what the phone has no page for is null: Help, Menus, a stock variance', () => {
  for (const p of ['/help#tip-pots', '/menus', '/', '', '/stock?tab=variance', '/settings?tab=devices']) assert.equal(phonePath(p), null, p)
})

test('every tab of a page the phone has is decided: its own phone page, or the office', () => {
  for (const p of ['/orders?tab=report', '/orders?tab=transactions&venue=' + V, '/stock?tab=adjustments', '/stock?tab=settings', '/food-safety?tab=deliveries']) assert.equal(phonePath(p), null, p)
  assert.equal(phonePath('/purchasing?tab=returns'), '/mobile/purchasing?tab=returns')
  const src = fs.readFileSync(new URL('../phonePath.js', import.meta.url), 'utf8')
  const tabsIn = src.slice(src.indexOf('const TABS'))
  const pages = ROUTE_CATALOG.map(r => ({ route: r.route, tabs: pageAccepts(r.route).tabs })).filter(r => r.tabs.length && phonePath(r.route))
  assert.ok(pages.length >= 5, 'the pages with tabs are read')
  for (const page of pages) {
    const from = tabsIn.indexOf("'" + page.route + "': {")
    assert.ok(from > 0, page.route + ' has tabs: say where each opens in TABS')
    const mine = tabsIn.slice(from, tabsIn.indexOf('}', from))
    for (const t of page.tabs) assert.match(mine, new RegExp("(^|[\\s,{'])" + t + "'?:"), page.route + ' tab ' + t)
  }
})

test('every address in the map is an office page, and where it goes is a phone page', () => {
  const src = fs.readFileSync(new URL('../phonePath.js', import.meta.url), 'utf8')
  const dir = new URL('../../admin/src/routes/', import.meta.url)
  const phone = new Set(fs.readdirSync(dir).filter(f => f.endsWith('.jsx')).flatMap(f => [...fs.readFileSync(new URL(f, dir), 'utf8').matchAll(/path: '([^']+)',\s*shell: 'mobile'/g)].map(m => '/mobile/' + m[1])))
  const office = new Set(ROUTE_CATALOG.map(r => r.route))
  const pairs = [...src.matchAll(/^ {2}'(\/[^']+)': '(\/mobile[^']*)'/gm)]
  assert.ok(pairs.length >= 13, 'the map is read')
  for (const [, from, to] of pairs) {
    assert.ok(office.has(from), from + ' is an office page')
    assert.ok(phone.has(to), to + ' is a phone page')
  }
  for (const [, to] of src.matchAll(/(?:[\w-]+)'?: '(\/mobile[^']*)'/g)) assert.ok(phone.has(to), to + ' is a phone page')
})
