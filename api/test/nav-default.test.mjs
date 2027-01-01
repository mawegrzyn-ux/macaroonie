// The default main menu (migrations 196 + 202 + 208 + 211 + 216 + 219 + 221 + 225 + 227 + 228 + 230 + 231 + 235 + 240 + 241 + 243 + 258 + 263 + 273 + 277 + 279 + 291 + 301 + 303 + 307 + 327 + 239 + 352 + 403 + 406 + 409 + 412 + 426 + 434 + 440 + 441 + 444): the migrations' tree is the
// same as DEFAULT_NAV_TREE, every page in the route catalogue is in it once,
// and a new tenant gets it through /api/me. Migration 241 gave the designers
// their own links and every entry a description: its SQL is run here on
// menus without the links, and the descriptions are saved, cut and refused.
// Migration 243 put Reports after Dashboards: its SQL is run here too.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { getApp, as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { DEFAULT_NAV_TREE } from '../src/config/defaultNav.js'
import { ROUTE_CATALOG } from '../src/routes/nav.js'
import {
  NAV_KEYWORDS, NAV_DESCRIPTIONS, DESCRIPTION_MAX, EXTRA_SEARCH_ROUTES, searchWords, searchNavTree, navDescription,
} from '../../shared/navSearch.js'

after(closeApp)

const strip = nodes => nodes.map(n => ({
  label: n.label,
  ...(n.icon ? { icon: n.icon } : {}),
  ...(n.route ? { route: n.route } : {}),
  ...(n.module ? { module: n.module } : {}),
  ...(n.children?.length ? { children: strip(n.children) } : {}),
}))
const routes = nodes => nodes.flatMap(n => [...(n.route ? [n.route] : []), ...routes(n.children || [])])

// Migration 241: its link rows as written in the SQL, and its DO block.
const SQL_241 = fs.readFileSync(new URL('../../migrations/241_nav_descriptions_designers.sql', import.meta.url), 'utf8')
const LINKS_241 = [...SQL_241.matchAll(/\(\s*(\d+),\s*'([^']+)',\s*'([^']+)',\s*'([^']+)',\s*'([^']+)',\s*'([^']+)',\s*'([^']+)'\s*\)/g)]
  .map(m => ({ ord: Number(m[1]), route: m[2], label: m[3], icon: m[4], module: m[5], anchor: m[6], fallback: m[7] }))
  .sort((a, b) => a.ord - b.ord)
// Migration 274 dropped nav_items.show_in_launcher, which 241 and 243 still
// write (always false): replayed here without it.
const noLauncher = text => text.replace(/, show_in_launcher\)/g, ')').replace(/, false(\s+FROM)/g, '$1')
const BLOCK_241 = noLauncher(SQL_241.match(/DO \$\$[\s\S]*?END \$\$;/)[0])
// Migration 243: the statement that puts the Reports link into a menu.
const SQL_243 = fs.readFileSync(new URL('../../migrations/243_reports.sql', import.meta.url), 'utf8')
const MENU_243 = noLauncher(SQL_243.match(/WITH anchors AS \([\s\S]*?route = '\/reports'\);/)[0])
// Migrations 403 and 409: the plainer names, [route, the name it had, the name now].
const SQL_403 = ['403_shell_plain_names', '409_shell_supplier_orders_names']
  .map(f => fs.readFileSync(new URL('../../migrations/' + f + '.sql', import.meta.url), 'utf8')).join('\n')
const NAMES_403 = [...SQL_403.matchAll(/\('(\/[^']+)', '([^']+)', '([^']+)'\)/g)].map(m => m.slice(1, 4))
// 441: the screens become digital signage. Only its names: the rest of it makes tables.
const SQL_441 = fs.readFileSync(new URL('../../migrations/441_screens_signage.sql', import.meta.url), 'utf8').match(/^UPDATE nav_items n$[\s\S]*?;$/m)[0]
const NAMES_441 = [...SQL_441.matchAll(/\('(\/[^']+)', '([^']+)', '([^']+)'\)/g)].map(m => m.slice(1, 4))
const renamed = (names, route, label) => names.find(([r, was]) => r === route && was === label)?.[2] || label
const named = (route, label) => renamed(NAMES_441, route, renamed(NAMES_403, route, label))
// Migration 406: Translations is Menu translations, as its page says.
const SQL_406 = fs.readFileSync(new URL('../../migrations/407_menus_translations_name.sql', import.meta.url), 'utf8')
// The list (and so the parent) a route's link sits in.
const siblingsOf = (nodes, r) => {
  for (const n of nodes) {
    if (n.route === r) return nodes
    const hit = siblingsOf(n.children || [], r)
    if (hit) return hit
  }
  return null
}
// A tenant's menu as stored: [{ label, icon, route, module, children }] in order.
async function storedTree(tenantId) {
  const rows = await sql`SELECT id, parent_id, label, icon, route, module, hidden_role_ids, description FROM nav_items WHERE tenant_id = ${tenantId} ORDER BY sort_order, created_at`
  const kids = p => rows.filter(r => r.parent_id === p).map(r => ({ label: r.label, icon: r.icon, route: r.route, module: r.module, children: kids(r.id) }))
  return { tree: kids(null), rows }
}

// Migration 196's tree with 202's change applied: Till setup (and its Floor
// plan) and Menu screens out, the Store tech section in after Venues.
test('migrations 196 + 202 + 208 + 211 + 216 + 219 + 221 + 225 + 227 + 228 + 230 + 231 + 235 + 240 + 241 + 243 + 258 + 263 + 273 + 277 + 279 + 291 + 301 + 303 + 307 + 327 + 239 + 352 + 403 + 406 + 409 + 412 + 426 + 434 + 440 + 441 + 444 hold the same tree as DEFAULT_NAV_TREE', () => {
  const read = f => fs.readFileSync(new URL('../../migrations/' + f, import.meta.url), 'utf8').match(/\$nav\$([\s\S]*?)\$nav\$/)[1]
  const drop = nodes => nodes.filter(n => !['/pos', '/pos/floor', '/screens'].includes(n.route))
    .map(n => (n.children ? { ...n, children: drop(n.children) } : n))
  const tree = drop(JSON.parse(read('196_main_menu.sql')))
  const at = tree.findIndex(s => routes(s.children || []).includes('/venues'))
  tree.splice(at + 1, 0, { label: 'Store tech', children: JSON.parse(read('202_store_tech_menu.sql')) })
  // 208: Kiosk analytics after Till reports.
  const money = tree.find(s => routes(s.children || []).includes('/pos/reports'))
  money.children.splice(money.children.findIndex(n => n.route === '/pos/reports') + 1, 0,
    { label: 'Kiosk analytics', icon: 'Activity', route: '/pos/kiosk-analytics', module: 'pos_reports' })
  // 211: Loyalty after Customers.
  const service = tree.find(s => routes(s.children || []).includes('/customers'))
  service.children.splice(service.children.findIndex(n => n.route === '/customers') + 1, 0,
    { label: 'Loyalty', icon: 'Gift', route: '/loyalty', module: 'loyalty' })
  // 216: Device updates after Card machines.
  const tech = tree.find(s => s.label === 'Store tech')
  tech.children.splice(tech.children.findIndex(n => n.route === '/pos/cards') + 1, 0,
    { label: 'Device updates', icon: 'RefreshCw', route: '/pos/updates', module: 'pos_setup' })
  // 219: Venue hub just before Printers.
  tech.children.splice(tech.children.findIndex(n => n.route === '/pos/printers'), 0,
    { label: 'Venue hub', icon: 'Server', route: '/pos/hub', module: 'pos_setup' })
  // 225: Discounts after Order types.
  tech.children.splice(tech.children.findIndex(n => n.route === '/pos/types') + 1, 0,
    { label: 'Discounts', icon: 'BadgePercent', route: '/pos/discounts', module: 'pos_setup' })
  // 231: Charges after Discounts.
  tech.children.splice(tech.children.findIndex(n => n.route === '/pos/discounts') + 1, 0,
    { label: 'Charges', icon: 'HandCoins', route: '/pos/charges', module: 'pos_setup' })
  // 235: Order flows after Charges.
  tech.children.splice(tech.children.findIndex(n => n.route === '/pos/charges') + 1, 0,
    { label: 'Order flows', icon: 'Workflow', route: '/pos/flows', module: 'pos_setup' })
  // 228: Till layouts after Tills.
  tech.children.splice(tech.children.findIndex(n => n.route === '/pos/tills') + 1, 0,
    { label: 'Till layouts', icon: 'PanelsTopLeft', route: '/pos/layouts', module: 'pos_setup' })
  // 221: Today at the top of Home, before Overview.
  const home = tree.find(s => routes(s.children || []).includes('/'))
  home.children.splice(home.children.findIndex(n => n.route === '/'), 0,
    { label: 'Today', icon: 'Sun', route: '/today', module: 'dashboard' })
  // 227: Today for everyone, its module gone.
  delete home.children.find(n => n.route === '/today').module
  // 240: Local info after Today.
  home.children.splice(home.children.findIndex(n => n.route === '/today') + 1, 0,
    { label: 'Local info', icon: 'CloudSun', route: '/local-info', module: 'local_info' })
  // 230: Menu times first under the Menus link.
  const findRoute = (nodes, r) => {
    for (const n of nodes) {
      if (n.route === r) return n
      const hit = findRoute(n.children || [], r)
      if (hit) return hit
    }
    return null
  }
  const menusLink = findRoute(tree, '/menus')
  menusLink.children.unshift({ label: 'Menu times', icon: 'Clock', route: '/menus/times', module: 'menus' })
  // 241: the designers' own links, each straight after its anchor (read
  // from the migration, in its order: a later link may go after an earlier one).
  assert.equal(LINKS_241.length, 9, 'the nine links of migration 241')
  for (const l of LINKS_241) {
    const list = siblingsOf(tree, l.anchor) || siblingsOf(tree, l.fallback)
    const anchor = list.find(n => n.route === l.anchor) || list.find(n => n.route === l.fallback)
    list.splice(list.indexOf(anchor) + 1, 0, { label: l.label, icon: l.icon, route: l.route, module: l.module })
  }
  // 243: Reports after Dashboards.
  home.children.splice(home.children.findIndex(n => n.route === '/dashboards') + 1, 0,
    { label: 'Reports', icon: 'FileBarChart', route: '/reports', module: 'reports' })
  // 258: Allergens after Online orders.
  service.children.splice(service.children.findIndex(n => n.route === '/orders') + 1, 0,
    { label: 'Allergens', icon: 'Wheat', route: '/allergens', module: 'allergens' })
  // 263: Tech board first in Store tech, before Tills.
  tech.children.splice(tech.children.findIndex(n => n.route === '/pos/tills'), 0,
    { label: 'Tech board', icon: 'Activity', route: '/pos/board', module: 'pos_setup' })
  // 273: the Overview moves to /overview; Today becomes Home at /, first in Home.
  home.children.find(n => n.route === '/').route = '/overview'
  Object.assign(home.children.find(n => n.route === '/today'), { label: 'Home', icon: 'Home', route: '/' })
  // 277: Done by Pepper straight after Pepper.
  home.children.splice(home.children.findIndex(n => n.route === '/ai') + 1, 0,
    { label: 'Done by Pepper', icon: 'ListChecks', route: '/pepper/done', module: 'ai_assistant' })
  // 279: For review straight after Pepper (before Done by Pepper).
  home.children.splice(home.children.findIndex(n => n.route === '/ai') + 1, 0,
    { label: 'For review', icon: 'Inbox', route: '/review', module: 'ai_assistant' })
  // 291: Integrations straight after Cash recon.
  const cash = tree.find(s => routes(s.children || []).includes('/cash-recon'))
  cash.children.splice(cash.children.findIndex(n => n.route === '/cash-recon') + 1, 0,
    { label: 'Integrations', icon: 'Plug', route: '/integrations', module: 'cash_recon' })
  // 301: Recipes straight after Purchasing.
  const stock = tree.find(s => (s.children || []).some(n => n.route === '/purchasing'))
  stock.children.splice(stock.children.findIndex(n => n.route === '/purchasing') + 1, 0,
    { label: 'Recipes', icon: 'ChefHat', route: '/recipes', module: 'recipes' })
  // 303: Menu margins straight after Recipes.
  stock.children.splice(stock.children.findIndex(n => n.route === '/recipes') + 1, 0,
    { label: 'Menu margins', icon: 'BadgePercent', route: '/menu-margins', module: 'costing' })
  // 307: Stock straight after Recipes (inventory phase 4a).
  stock.children.splice(stock.children.findIndex(n => n.route === '/recipes') + 1, 0,
    { label: 'Stock', icon: 'Boxes', route: '/stock', module: 'stock' })
  // 327: Gift vouchers straight after Loyalty (gift vouchers step V1).
  service.children.splice(service.children.findIndex(n => n.route === '/loyalty') + 1, 0,
    { label: 'Gift vouchers', icon: 'Ticket', route: '/vouchers', module: 'vouchers' })
  // 239 (remote access, merged after 327): Remote access after Device updates.
  tech.children.splice(tech.children.findIndex(n => n.route === '/pos/updates') + 1, 0,
    { label: 'Remote access', icon: 'ScreenShare', route: '/pos/remote', module: 'remote_access' })
  // 352: Forecast straight after Till reports (the sales forecast, step F2).
  money.children.splice(money.children.findIndex(n => n.route === '/pos/reports') + 1, 0,
    { label: 'Forecast', icon: 'TrendingUp', route: '/forecast', module: 'forecast' })
  // 412: Live restaurant straight after Device status.
  tech.children.splice(tech.children.findIndex(n => n.route === '/pos/board') + 1, 0,
    { label: 'Live restaurant', icon: 'Store', route: '/live-restaurant', module: 'pos_setup' })
  // 440: Customer displays and their designer straight after the Kiosk designer.
  tech.children.splice(tech.children.findIndex(n => n.route === '/pos/kiosk-designs') + 1, 0,
    { label: 'Customer displays', icon: 'MonitorCheck', route: '/pos/displays', module: 'pos_setup' },
    { label: 'Customer display designer', icon: 'PanelTop', route: '/pos/display-designs', module: 'pos_setup' })
  // 426: Petty cash receipts straight after Cash-up.
  money.children.splice(money.children.findIndex(n => n.route === '/cash-recon') + 1, 0,
    { label: 'Petty cash receipts', icon: 'Receipt', route: '/cash-recon/receipts', module: 'cash_recon' })
  // 434: Guest chats straight after Customers.
  const guests = tree.find(x => (x.children || []).some(n => n.route === '/customers'))
  guests.children.splice(guests.children.findIndex(n => n.route === '/customers') + 1, 0,
    { label: 'Guest chats', icon: 'MessagesSquare', route: '/guest-chats', module: 'guest_chats' })
  // 444: How we work straight after Recipes.
  stock.children.splice(stock.children.findIndex(n => n.route === '/recipes') + 1, 0,
    { label: 'How we work', icon: 'ListOrdered', route: '/how-we-work', module: 'recipes' })
  // 444: Texts straight after Emails.
  const web = tree.find(x => (x.children || []).some(n => n.route === '/email-templates'))
  web.children.splice(web.children.findIndex(n => n.route === '/email-templates') + 1, 0,
    { label: 'Texts', icon: 'MessageSquareText', route: '/texts', module: 'texts' })
  // 403 and 409: plainer names.
  assert.ok(NAMES_403.length >= 25, 'read ' + NAMES_403.length + ' names')
  const rename = list => list.forEach(n => { if (n.route) n.label = named(n.route, n.label); rename(n.children || []) })
  rename(tree)
  // 406: Menu translations.
  const book = siblingsOf(tree, '/menus/translations').find(n => n.route === '/menus/translations')
  assert.equal(book.label, 'Translations')
  book.label = 'Menu translations'
  assert.deepEqual(strip(tree), strip(DEFAULT_NAV_TREE))
})

// People go on typing the names they know.
test('a page with a new name is still found first by its old one', () => {
  for (const [route, was, now] of NAMES_403) {
    if (['Roles', 'Monitor'].includes(was)) continue          // under Staff and Emails: too short to mean one page
    const found = searchNavTree(DEFAULT_NAV_TREE, was)
    assert.equal(found[0]?.route, route, was + ' (now ' + now + ') finds ' + found.slice(0, 3).map(f => f.label).join(', '))
  }
})

test('every catalogue page is in the default menu once, and nothing else', () => {
  const inTree = routes(DEFAULT_NAV_TREE)
  assert.equal(new Set(inTree).size, inTree.length, 'a page is in the menu twice')
  assert.deepEqual([...inTree].sort(), ROUTE_CATALOG.map(r => r.route).sort())
  for (const section of DEFAULT_NAV_TREE) assert.ok(!section.route && section.children.length, section.label + ' is a section with links')
  // A page is gated by the same module in the menu and in the catalogue (the
  // Navigation designer and Pepper's open_page read the catalogue's). Only
  // Today has none: it is for everyone signed in.
  const links = []
  const walk = list => { for (const n of list || []) { if (n.route) links.push(n); walk(n.children) } }
  walk(DEFAULT_NAV_TREE)
  for (const c of ROUTE_CATALOG) {
    assert.equal(c.module ?? null, links.find(n => n.route === c.route).module ?? null, c.route + ': the catalogue and the menu name the same module')
  }
  assert.deepEqual(ROUTE_CATALOG.filter(c => !c.module).map(c => c.route), ['/'])
})

// The menu search (8 Nov 2026): every page can be found by words beyond its
// label, and a renamed or removed route can't leave stale keywords behind.
test('every catalogue page has menu-search keywords, and none point at a page that is gone', () => {
  const catalog = new Set(ROUTE_CATALOG.map(r => r.route))
  for (const r of catalog) {
    assert.ok(searchWords(NAV_KEYWORDS[r] || '').length, r + ' needs search keywords (its record in shared/nav/<area>.js)')
  }
  for (const key of Object.keys(NAV_KEYWORDS)) {
    assert.ok(catalog.has(key) || EXTRA_SEARCH_ROUTES.includes(key),
      key + ' is not a page — remove or rename its NAV_KEYWORDS entry')
  }
})

// Every entry has a description (migration 241): a page's standard one comes
// from its record in shared/nav/<area>.js, at most 260 characters, and the link's label and
// icon in the catalogue are the ones migration 241 gave existing menus.
test('every catalogue page has a description of at most 260 characters', () => {
  const catalog = new Map(ROUTE_CATALOG.map(r => [r.route, r]))
  for (const r of catalog.keys()) {
    const d = NAV_DESCRIPTIONS[r] || ''
    assert.ok(d.length >= 20, r + ' needs a description (its record in shared/nav/<area>.js)')
    assert.ok(d.length <= DESCRIPTION_MAX, r + ': ' + d.length + ' characters')
  }
  for (const key of Object.keys(NAV_DESCRIPTIONS)) {
    assert.ok(catalog.has(key) || EXTRA_SEARCH_ROUTES.includes(key), key + ' is not a page')
  }
  for (const l of LINKS_241) {
    const c = catalog.get(l.route)
    assert.ok(c, l.route + ' is in the catalogue')
    assert.deepEqual({ label: c.label, icon: c.icon, module: c.module }, { label: named(l.route, l.label), icon: l.icon, module: l.module })
  }
})

// A page's address must load from a typed address or a reload. On the admin's
// hosts nginx hands some paths to the API before the app sees them (the
// guests' /reservations widget, /manage links, /api/, /ws...), and it matches
// them as plain prefixes: /reservations-widget was caught by /reservations and
// showed the API's 404. The dev server's proxy list is checked the same way.
test('no page address starts with a path the admin\'s hosts send to the API', () => {
  const nginx = fs.readFileSync(new URL('../../scripts/nginx-office-ops.sh', import.meta.url), 'utf8')
  const looped = (nginx.match(/for p in ([^;]+);\s*do/) || [])[1]
  assert.ok(looped, 'the list of guest paths is still a for loop in nginx-office-ops.sh')
  const prefixes = new Set(looped.trim().split(/\s+/))
  for (const m of nginx.matchAll(/^\s*location\s+(?:\^~\s+)?(\/[^\s{$]+)\s*\{/gm)) prefixes.add(m[1])
  const vite = fs.readFileSync(new URL('../../admin/vite.config.js', import.meta.url), 'utf8')
  const proxy = vite.slice(vite.indexOf('proxy:'))
  for (const m of proxy.matchAll(/'(\/[a-z-]+)'\s*:\s*'http/g)) prefixes.add(m[1])
  prefixes.delete('/')
  prefixes.delete('/.well-known/acme-challenge/')
  for (const p of ['/reservations', '/manage', '/widget-api', '/api/', '/ws']) assert.ok(prefixes.has(p), p + ' was read from the configs')
  for (const r of [...ROUTE_CATALOG.map(c => c.route), ...EXTRA_SEARCH_ROUTES]) {
    const hit = [...prefixes].find(p => r.startsWith(p))
    assert.ok(!hit, `${r} starts with ${hit}, which nginx sends to the API: a reload of that page would be a 404`)
  }
})

let ids
test('a new tenant gets the default menu', async () => {
  await getApp()
  ids = await resetAndSeed()
  const me = await ok(as(A.owner, ids.a).get('/api/me'))
  assert.deepEqual(me.nav_tree.map(n => n.label), DEFAULT_NAV_TREE.map(n => n.label))
  const brand = me.nav_tree.find(n => n.label === 'Brand & web').children[0]
  assert.equal(brand.route, '/brand')
  // The designers are links of their own, found by the menu search by name.
  const all = routes(me.nav_tree)
  for (const l of LINKS_241) assert.ok(all.includes(l.route), l.route + ' is in the owner\'s menu')
  assert.equal(searchNavTree(me.nav_tree, 'kiosk designer')[0].route, '/pos/kiosk-designs')
  assert.equal(searchNavTree(me.nav_tree, 'page builder')[0].route, '/website/builder')
  assert.deepEqual(searchNavTree(me.nav_tree, 'designer').slice(0, 5).map(r => r.label).sort(),
    ['Customer display designer', 'Kiosk designer', 'Kitchen flow designer', 'Menu print designer', 'Receipt & ticket designer'],
    'the pages called designer come first')
  assert.ok(searchNavTree(me.nav_tree, 'board designer').some(r => r.route === '/screens/boards'), 'the signage boards are found by the old name')
})

// Migration 241's SQL on real rows: on a menu without the links it puts each
// one straight after its anchor with the anchor's hidden roles, and a second
// run adds nothing. (The test database already had 241 applied, so the
// links are taken out first.)
test('migration 241 puts the designers\' links into existing menus, once', async () => {
  const news = LINKS_241.map(l => l.route)
  const before = await storedTree(ids.a)
  assert.deepEqual(strip(before.tree), strip(DEFAULT_NAV_TREE), 'the seeded menu is the default')

  // Tenant A: the menu as it was before 241, Kiosks hidden from one role.
  const [role] = await sql`SELECT id FROM tenant_roles WHERE tenant_id = ${ids.a} AND key = 'viewer'`
  await sql`DELETE FROM nav_items WHERE tenant_id = ${ids.a} AND route = ANY(${news})`
  await sql`UPDATE nav_items SET hidden_role_ids = ${[role.id]} WHERE tenant_id = ${ids.a} AND route = '/pos/kiosks'`
  // Tenant B: no Website link (the page builder and the widget have no
  // anchor), no Printing link, and it already has the kitchen flow designer
  // under another name, somewhere else.
  await sql`DELETE FROM nav_items WHERE tenant_id = ${ids.b} AND route = ANY(${news.filter(r => r !== '/pos/kitchen-flow')})`
  await sql`DELETE FROM nav_items WHERE tenant_id = ${ids.b} AND route IN ('/website', '/pos/printing')`
  await sql`UPDATE nav_items SET label = 'Our flows', sort_order = 999 WHERE tenant_id = ${ids.b} AND route = '/pos/kitchen-flow'`
  // The screen playlists' own anchor (the board designer) is put in by the
  // same run; with Menu times gone the menu print designer uses its fallback.
  await sql`DELETE FROM nav_items WHERE tenant_id = ${ids.b} AND route = '/menus/times'`

  await sql.unsafe(BLOCK_241)
  await sql.unsafe(SQL_403)          // the names 241 gave its links have changed since
  await sql.unsafe(SQL_441)
  await sql.unsafe(SQL_406)

  const a = await storedTree(ids.a)
  assert.deepEqual(strip(a.tree), strip(DEFAULT_NAV_TREE), 'tenant A is back on the default menu')
  const kiosk = a.rows.find(r => r.route === '/pos/kiosk-designs')
  assert.deepEqual(kiosk.hidden_role_ids, [role.id], 'hidden from the roles its anchor is hidden from')
  assert.deepEqual(a.rows.find(r => r.route === '/screens/boards').hidden_role_ids, [])
  assert.ok(a.rows.every(r => r.description === null), 'descriptions start empty: the standard words show')
  const ties = await sql`SELECT parent_id, sort_order FROM nav_items WHERE tenant_id = ${ids.a} GROUP BY 1, 2 HAVING count(*) > 1`
  assert.equal(ties.length, 0, 'no two links share a place')

  const b = await storedTree(ids.b)
  const bRoutes = routes(b.tree)
  assert.ok(!bRoutes.includes('/website/builder') && !bRoutes.includes('/website/reservations-widget'), 'no anchor, no link')
  assert.ok(!bRoutes.includes('/pos/print-designs'))
  assert.equal(bRoutes.filter(r => r === '/pos/kitchen-flow').length, 1, 'a page already in the menu is left alone')
  assert.equal(b.rows.find(r => r.route === '/pos/kitchen-flow').label, 'Our flows')
  const screens = siblingsOf(b.tree, '/screens').map(n => n.route)
  const at = screens.indexOf('/screens')
  assert.deepEqual(screens.slice(at, at + 4), ['/screens', '/screens/boards', '/screens/playlists', '/screens/walls'])
  const menuKids = b.tree.flatMap(s => s.children).find(n => n.route === '/menus')
  const menus = siblingsOf(b.tree, '/menus').map(n => n.route)
  assert.equal(menus[menus.indexOf('/menus') + 1], '/menus/print-designs', 'the fallback anchor: straight after Menus')
  assert.ok(!routes(menuKids.children).includes('/menus/print-designs'))

  // A second run changes nothing.
  const count = async t => (await sql`SELECT count(*)::int AS n FROM nav_items WHERE tenant_id = ${t}`)[0].n
  const [na, nb] = [await count(ids.a), await count(ids.b)]
  await sql.unsafe(BLOCK_241)
  assert.deepEqual([await count(ids.a), await count(ids.b)], [na, nb])
  assert.deepEqual(strip((await storedTree(ids.a)).tree), strip(DEFAULT_NAV_TREE))
})

// Migration 243's menu statement on real rows: Reports goes straight after
// Dashboards (after Overview where Dashboards was taken out), hidden from
// nobody, once; a menu with neither gets no link. (The test database already
// had 243 applied, so the link is taken out first.)
test('migration 243 puts Reports into existing menus, once', async () => {
  ids = await resetAndSeed()
  const place = async t => {
    const { tree, rows } = await storedTree(t)
    const list = siblingsOf(tree, '/reports')
    return { list: list ? list.map(n => n.route) : null, row: rows.find(r => r.route === '/reports') }
  }
  const seeded = await place(ids.a)
  assert.equal(seeded.list[seeded.list.indexOf('/dashboards') + 1], '/reports', 'a new group has it after Dashboards')
  assert.deepEqual([seeded.row.label, seeded.row.icon, seeded.row.module], ['Reports', 'FileBarChart', 'reports'])

  // Tenant A: the menu as it was before 243, Dashboards hidden from one role.
  const [role] = await sql`SELECT id FROM tenant_roles WHERE tenant_id = ${ids.a} AND key = 'viewer'`
  await sql`DELETE FROM nav_items WHERE route = '/reports'`
  await sql`UPDATE nav_items SET hidden_role_ids = ${[role.id]} WHERE tenant_id = ${ids.a} AND route = '/dashboards'`
  // Tenant B: Dashboards was taken out of its menu.
  await sql`DELETE FROM nav_items WHERE tenant_id = ${ids.b} AND route = '/dashboards'`

  await sql.unsafe(MENU_243)

  const a = await place(ids.a)
  assert.deepEqual(strip((await storedTree(ids.a)).tree), strip(DEFAULT_NAV_TREE), 'tenant A is back on the default menu')
  assert.deepEqual(a.row.hidden_role_ids, [], 'the module decides who sees it, not the roles Dashboards is hidden from')
  assert.equal(a.row.description, null)
  const b = await place(ids.b)
  assert.equal(b.list[b.list.indexOf('/') + 1], '/reports', 'no Dashboards link: straight after the / link (Home since 273)')
  for (const t of [ids.a, ids.b]) {
    const ties = await sql`SELECT parent_id, sort_order FROM nav_items WHERE tenant_id = ${t} GROUP BY 1, 2 HAVING count(*) > 1`
    assert.equal(ties.length, 0, 'no two links share a place')
  }

  // A second run changes nothing; a menu with neither anchor gets no link.
  const snapshot = async t => sql`SELECT id, parent_id, route, sort_order FROM nav_items WHERE tenant_id = ${t} ORDER BY id`
  const [sa, sb] = [await snapshot(ids.a), await snapshot(ids.b)]
  await sql.unsafe(MENU_243)
  assert.deepEqual([[...await snapshot(ids.a)], [...await snapshot(ids.b)]], [[...sa], [...sb]])
  await sql`DELETE FROM nav_items WHERE tenant_id = ${ids.b} AND route IN ('/reports', '/')`
  await sql.unsafe(MENU_243)
  assert.equal((await place(ids.b)).row, undefined)

  // Found by the menu search by what people call it.
  const me = await ok(as(A.owner, ids.a).get('/api/me'))
  assert.equal(searchNavTree(me.nav_tree, 'reports')[0].route, '/reports')
  assert.ok(searchNavTree(me.nav_tree, 'export to excel').some(r => r.route === '/reports'))
  // Someone without the Reports module doesn't get the link.
  const viewer = await ok(as(A.viewer, ids.a).get('/api/me'))
  assert.ok(!routes(viewer.nav_tree).includes('/reports'))
})

// Migration 273's SQL on real rows: the Overview link moves to /overview and
// Today becomes Home at /, first in its list, with no module or hidden roles
// (a name the group gave it is kept); a menu without Today gets a Home link.
// The test database has 273 applied, so the menus are put back first.
const SQL_273 = fs.readFileSync(new URL('../../migrations/273_shell_home_menu.sql', import.meta.url), 'utf8')
test('migration 273 makes Home the first link at / and moves the Overview to /overview, once', async () => {
  ids = await resetAndSeed()
  for (const t of [ids.a, ids.b]) {
    await sql`UPDATE nav_items SET route = '/today', label = 'Today', icon = 'Sun' WHERE tenant_id = ${t} AND route = '/'`
    await sql`UPDATE nav_items SET route = '/' WHERE tenant_id = ${t} AND route = '/overview'`
  }
  // Tenant B: Today renamed, moved below the Overview and hidden from a role.
  const [role] = await sql`SELECT id FROM tenant_roles WHERE tenant_id = ${ids.b} AND key = 'viewer'`
  const [ov] = await sql`SELECT sort_order FROM nav_items WHERE tenant_id = ${ids.b} AND route = '/'`
  await sql`UPDATE nav_items SET label = 'Start here', sort_order = ${ov.sort_order + 1}, hidden_role_ids = ${[role.id]}
             WHERE tenant_id = ${ids.b} AND route = '/today'`

  await sql.unsafe(SQL_273)

  assert.deepEqual(strip((await storedTree(ids.a)).tree), strip(DEFAULT_NAV_TREE), 'tenant A is on the default menu')
  const b = await storedTree(ids.b)
  const list = siblingsOf(b.tree, '/')
  assert.equal(list[0].route, '/', 'Home first in its list')
  assert.equal(list[0].label, 'Start here', 'the group\'s own name is kept')
  assert.ok(list.some(n => n.route === '/overview'), 'the Overview beside it, at its new address')
  const home = b.rows.find(r => r.route === '/')
  assert.deepEqual([home.module, home.hidden_role_ids], [null, []], 'Home is for everyone')
  assert.equal(b.rows.filter(r => r.route === '/today').length, 0)

  // A second run changes nothing.
  const snapshot = async t => sql`SELECT id, parent_id, route, label, sort_order FROM nav_items WHERE tenant_id = ${t} ORDER BY id`
  const [sa, sb] = [await snapshot(ids.a), await snapshot(ids.b)]
  await sql.unsafe(SQL_273)
  assert.deepEqual([[...await snapshot(ids.a)], [...await snapshot(ids.b)]], [[...sa], [...sb]])

  // A menu whose Today link was taken out gets Home, first in the Overview's section.
  await sql`DELETE FROM nav_items WHERE tenant_id = ${ids.b} AND route = '/'`
  await sql.unsafe(SQL_273)
  const again = await storedTree(ids.b)
  const placed = siblingsOf(again.tree, '/')
  assert.deepEqual([placed[0].route, placed[0].label, placed[0].icon], ['/', 'Home', 'Home'])
  assert.ok(placed.some(n => n.route === '/overview'))
  const ties = await sql`SELECT parent_id, sort_order FROM nav_items WHERE tenant_id = ${ids.b} GROUP BY 1, 2 HAVING count(*) > 1`
  assert.equal(ties.length, 0, 'no two links share a place')

  // Everyone has Home in their menu; the Overview keeps its module.
  const viewer = await ok(as(A.viewer, ids.a).get('/api/me'))
  assert.ok(routes(viewer.nav_tree).includes('/'))
  assert.equal(searchNavTree(viewer.nav_tree, 'home')[0].route, '/')
})

test('a menu entry\'s own description is saved, shown and searched; over 260 characters is refused', async () => {
  ids = await resetAndSeed()
  const owner = as(A.owner, ids.a)

  // The route catalogue hands the Navigation designer each page's standard words.
  const catalog = await ok(owner.get('/api/nav/route-catalog'))
  assert.equal(catalog.find(r => r.route === '/rota').description, NAV_DESCRIPTIONS['/rota'])
  assert.ok(catalog.every(r => r.description && r.description.length <= DESCRIPTION_MAX))

  const flat = n => n.flatMap(x => [x, ...flat(x.children || [])])
  const rota = (await ok(owner.get('/api/nav/items'))).find(n => n.route === '/rota')
  assert.equal(rota.description, null, 'nothing of its own yet')

  // Its own words: trimmed, kept, sent to the person's menu.
  const own = '  Who is on this week, and the zebra shift.  '
  const saved = await ok(owner.patch('/api/nav/items/' + rota.id, { description: own }))
  assert.equal(saved.description, own.trim())
  let me = await ok(owner.get('/api/me'))
  const mine = flat(me.nav_tree).find(n => n.route === '/rota')
  assert.equal(mine.description, own.trim())
  assert.equal(navDescription(mine), own.trim())
  assert.deepEqual(searchNavTree(me.nav_tree, 'zebra').map(r => r.route), ['/rota'], 'found by a word only its description has')
  assert.equal(searchNavTree(me.nav_tree, 'zebra')[0].description, own.trim(), 'and the result shows it')
  // The name still beats the description: Staff's standard words don't mention rota.
  assert.equal(searchNavTree(me.nav_tree, 'rota')[0].route, '/rota')

  // 260 characters fit, 261 don't.
  const max = 'a'.repeat(DESCRIPTION_MAX)
  assert.equal((await ok(owner.patch('/api/nav/items/' + rota.id, { description: max }))).description, max)
  const tooLong = await owner.patch('/api/nav/items/' + rota.id, { description: max + 'b' })
  assert.equal(tooLong.status, 400)
  assert.match(tooLong.body, /260/)
  await assert.rejects(sql`UPDATE nav_items SET description = ${max + 'b'} WHERE id = ${rota.id}`, /nav_items_description_len/,
    'the table refuses it too')

  // Emptied: back to the standard words.
  assert.equal((await ok(owner.patch('/api/nav/items/' + rota.id, { description: '   ' }))).description, null)
  me = await ok(owner.get('/api/me'))
  assert.equal(navDescription(flat(me.nav_tree).find(n => n.route === '/rota')), NAV_DESCRIPTIONS['/rota'])
  // A change that leaves the description out keeps it.
  await ok(owner.patch('/api/nav/items/' + rota.id, { description: 'Kept.' }))
  assert.equal((await ok(owner.patch('/api/nav/items/' + rota.id, { label: 'Rota' }))).description, 'Kept.')

  // A new link and a new section take one too.
  const made = await ok(owner.post('/api/nav/items', { kind: 'link', label: 'Zq link', route: '/rota', description: 'Zq words.' }))
  assert.equal(made.description, 'Zq words.')
  const section = await ok(owner.post('/api/nav/items', { kind: 'section', label: 'Zq section', description: 'Zq section words.' }))
  assert.equal(section.description, 'Zq section words.')
  const bad = await owner.post('/api/nav/items', { kind: 'link', label: 'Zq long', route: '/rota', description: 'x'.repeat(DESCRIPTION_MAX + 1) })
  assert.equal(bad.status, 400)

  // Who may: a viewer can't, and the other group's entries aren't there to change.
  assert.equal((await as(A.viewer, ids.a).patch('/api/nav/items/' + rota.id, { description: 'No.' })).status, 403)
  assert.equal((await as(B.owner, ids.b).patch('/api/nav/items/' + rota.id, { description: 'No.' })).status, 404)
  const other = await ok(as(B.owner, ids.b).get('/api/me'))
  assert.equal(flat(other.nav_tree).find(n => n.route === '/rota').description, null)

  // Reset to defaults clears every description.
  await ok(owner.post('/api/nav/reset', {}))
  me = await ok(owner.get('/api/me'))
  assert.ok(flat(me.nav_tree).every(n => !n.description))
})

test('a menu link is a page of the app: another site\'s address is refused, added or changed', async () => {
  // The sidebar follows a link's route as a page of the app; //host and
  // /\host are other sites to the browser, and the router leaves for them.
  ids = await resetAndSeed()
  const owner = as(A.owner, ids.a)
  const rota = (await ok(owner.get('/api/nav/items'))).find(n => n.route === '/rota')
  for (const route of ['//evil.example', '/\\evil.example', '/\t/evil.example', 'https://evil.example/', 'javascript:alert(1)', 'rota']) {
    const made = await owner.post('/api/nav/items', { kind: 'link', label: 'Zq away', route })
    assert.equal(made.status, 400, JSON.stringify(route))
    assert.match(made.body, /page of the app/, JSON.stringify(route))
    assert.equal((await owner.patch('/api/nav/items/' + rota.id, { route })).status, 400, JSON.stringify(route))
  }
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM nav_items WHERE tenant_id = ${ids.a} AND label = 'Zq away'`
  assert.equal(n, 0, 'nothing added')
  assert.equal((await ok(owner.get('/api/nav/items'))).find(x => x.id === rota.id).route, '/rota', 'nothing changed')
  // Pages of the app still save, with their venue or tab.
  assert.equal((await ok(owner.post('/api/nav/items', { kind: 'link', label: 'Zq rota', route: '/rota?tab=week' }))).route, '/rota?tab=week')
  assert.equal((await ok(owner.patch('/api/nav/items/' + rota.id, { route: '/bookings' }))).route, '/bookings')
  await ok(owner.post('/api/nav/reset', {}))
})

// The SQL on real rows: tenant A has every old name back, tenant B a name of its own.
test('migrations 403 and 409 give a saved menu the plainer names, and leave a name a group typed itself', async () => {
  const ids = await resetAndSeed()
  const label = async (t, route) => (await sql`SELECT label FROM nav_items WHERE tenant_id = ${t} AND route = ${route}`)[0].label
  for (const [route, was] of NAMES_403) await sql`UPDATE nav_items SET label = ${was} WHERE tenant_id = ${ids.a} AND route = ${route}`
  await sql`UPDATE nav_items SET label = 'End of night' WHERE tenant_id = ${ids.b} AND route = '/cash-recon'`
  await sql`UPDATE nav_items SET label = 'Schedule' WHERE tenant_id = ${ids.b} AND route = '/timeline'`
  for (let i = 0; i < 2; i++) await sql.unsafe(SQL_403)
  for (const [route, , now] of NAMES_403) {
    assert.equal(await label(ids.a, route), now, route)
    assert.equal(ROUTE_CATALOG.find(r => r.route === route).label, now, route + ' in the page list')
  }
  assert.equal(await label(ids.b, '/cash-recon'), 'End of night', 'a name of their own')
  assert.equal(await label(ids.b, '/timeline'), 'Schedule', 'another page that happens to have an old name')
})

test('migration 406 names the Menu translations link, and leaves a name a group typed itself', async () => {
  const ids = await resetAndSeed()
  const label = async t => (await sql`SELECT label FROM nav_items WHERE tenant_id = ${t} AND route = '/menus/translations'`)[0].label
  const name = (t, l) => sql`UPDATE nav_items SET label = ${l} WHERE tenant_id = ${t} AND route = '/menus/translations'`
  await name(ids.b, 'Our languages')
  for (const was of ['Translations', 'Menu translations (kiosks)', 'Menu translations']) {
    await name(ids.a, was)
    await sql.unsafe(SQL_406)
    assert.equal(await label(ids.a), 'Menu translations', was)
  }
  assert.equal(await label(ids.b), 'Our languages')
})
