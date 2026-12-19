// A ready-made browser check: the Store status block (and the Order status
// block's example) everywhere it is drawn, against Store tech > Tech board for
// the same venue: Board designer's cards, a playlist's and a wall's preview,
// the designer (owner and Screens-only), the save that stamps a block, and the
// menu screen player, a board coming on in a playlist included.
//
//   HARNESS_DIR=<scratchpad>/h HARNESS_DB=<name> start.sh seed-screen-previews.mjs
//   HARNESS_DIR=<scratchpad>/h [HARNESS_SHOTS=<folder>] node check-screen-previews.mjs [part]
//
// parts: boards screensonly-boards playlist wall designer screensonly stamp player prepared narrow
// (default: all, in that order). stamp saves a board and prepared changes a
// till's last call: start.sh again (it reseeds) before running either a second time.
// Screenshots go to HARNESS_SHOTS (default $HARNESS_DIR/shots): look at them.
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'

const require = createRequire(import.meta.url)
let playwright
try { playwright = require('playwright') } catch { playwright = require('/opt/node-tools/node_modules/playwright') }
const { chromium } = playwright

const H = process.env.HARNESS_DIR
if (!H || !fs.existsSync(H + '/seed.json')) {
  console.error('Set HARNESS_DIR to the folder start.sh used, seeded with seed-screen-previews.mjs')
  process.exit(1)
}
const SHOTS = process.env.HARNESS_SHOTS || H + '/shots'
fs.mkdirSync(SHOTS, { recursive: true })
const ports = Object.fromEntries(fs.readFileSync(H + '/ports.env', 'utf8').split('\n').filter(Boolean).map(l => l.split('=')))
const BASE = 'http://localhost:' + ports.ADMIN_PORT
const API = 'http://127.0.0.1:' + ports.API_PORT   // the API listens on 127.0.0.1 only (start.sh)
const PLAYER = 'http://screens.macaroonie.com:' + ports.API_PORT + '/'
const seed = JSON.parse(fs.readFileSync(H + '/seed.json', 'utf8'))
if (!seed.plain) { console.error('seed.json is not from seed-screen-previews.mjs'); process.exit(1) }
const DB = /DATABASE_URL=(\S+)/.exec(fs.readFileSync(H + '/env.sh', 'utf8'))[1].replace(/^['"]|['"]$/g, '')
const only = process.argv[2] || 'all'
const want = p => only === 'all' || only === p

const results = []
const errors = []
const ok = (what, pass, extra = '') => {
  results.push((pass ? 'PASS ' : 'FAIL ') + what + (extra && !pass ? ' :: ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 600) : ''))
  if (!pass) process.exitCode = 1
}
const log = (...a) => console.log(...a)
// System mode, as a server script must (CLAUDE.md rule 2).
const sql = q => execFileSync('psql', [DB, '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-c', "SET app.bypass_rls = 'on'; " + q]).toString().trim()
const d = seed.devices, V = seed.venue

// The kit at Zqx Front calling in, and the screens' heartbeats.
function callIn() {
  sql(`UPDATE pos_devices SET last_seen_at = now() WHERE id IN ('${d.till}', '${d.side}', '${d.hub}');
       UPDATE pos_printers SET status = '{"online": true}', status_at = now() WHERE id = '${seed.printer}';
       UPDATE screens SET last_seen_at = now() WHERE venue_id IN ('${seed.venue}', '${seed.venue2}')`)
}

// The player needs the screens host and a straight connection for its WebSocket (SKILL.md, Other apps).
const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP screens.macaroonie.com 127.0.0.1', '--proxy-server=direct://', '--proxy-bypass-list=*'] })
let ip = 10
async function page(width, { height = 900, sub = 'a-owner', scale = 1, storage = {} } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale })
  await ctx.route('**/api/**', r => r.continue({ headers: { ...r.request().headers(), 'x-forwarded-for': '10.0.9.' + (ip++ % 250) } }))
  await ctx.addInitScript(([s, st]) => {
    localStorage.setItem('harness_sub', s)
    for (const [k, v] of Object.entries(st)) localStorage.setItem(k, v)
  }, [sub, storage])
  const p = await ctx.newPage()
  p.on('pageerror', e => errors.push(width + ' PAGEERROR ' + e.message))
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ResizeObserver/.test(m.text())) errors.push(width + ' CONSOLE ' + m.text()) })
  p.on('response', r => { if (r.status() >= 400 && !/fonts\.(googleapis|gstatic)\.com|favicon/.test(r.url())) errors.push(width + ' HTTP ' + r.status() + ' ' + r.request().method() + ' ' + r.url().replace(BASE, '')) })
  return p
}
async function playerPage(key, width = 1920, height = 1080) {
  const s = seed.screens[key]
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 })
  await ctx.addInitScript(([id, secret]) => { localStorage.setItem('mcrn_screen_device', JSON.stringify({ id, secret })) }, [s.id, s.secret])
  const p = await ctx.newPage()
  p.on('pageerror', e => errors.push(key + ' PAGEERROR ' + e.message))
  // The plain-http harness: Chrome ignores the COOP header (production is https).
  p.on('console', m => { if (m.type() === 'error' && !/Cross-Origin-Opener-Policy|Failed to load resource/.test(m.text())) errors.push(key + ' CONSOLE ' + m.text()) })
  p.on('response', r => { if (r.status() >= 400 && !/fonts\.(googleapis|gstatic)|favicon/.test(r.url())) errors.push(key + ' HTTP ' + r.status() + ' ' + r.url()) })
  await p.goto(PLAYER)
  await p.waitForSelector('.sl-tech .hx-tile[data-kind]', { timeout: 30000 })
  await p.waitForTimeout(800)
  return p
}
const shot = (t, name, opts = {}) => t.screenshot({ path: SHOTS + '/' + name + '.png', ...opts })
const settle = (p, ms = 1200) => p.waitForTimeout(ms)
const text = async l => (await l.textContent()) || ''
const noSideScroll = p => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1
  && [...document.querySelectorAll('main')].every(e => e.scrollWidth <= e.clientWidth + 1))
// The hexagons in an element: { kind, name, tone, word }.
const hexes = (p, scope) => p.evaluate(sc => [...document.querySelectorAll(sc + ' [data-tile][data-kind]')].map(e => ({
  kind: e.dataset.kind, tone: e.dataset.tone, name: e.querySelector('.hx-name')?.textContent ?? null, word: e.querySelector('.hx-word > span')?.textContent ?? null,
})), scope)
// Each Store status / Order status block in an element: marked as an example?
const blocks = (p, scope) => p.evaluate(sc => [...document.querySelectorAll(sc + ' .sl-tech, ' + sc + ' .sl-orders')].map(el => {
  const box = el.closest('.sl-osample') || el
  return {
    kind: el.classList.contains('sl-tech') ? 'tech' : 'orders',
    sample: el.classList.contains('is-sample'),
    tag: box.querySelector('[data-sample="tag"]')?.textContent || null,
    mark: !!box.querySelector('[data-sample="mark"]'),
    kinds: [...new Set([...el.querySelectorAll('[data-tile][data-kind]')].map(n => n.dataset.kind))],
    names: [...el.querySelectorAll('.hx-name')].map(n => n.textContent),
    scope: el.querySelector('.hx-label[data-group="health"]')?.textContent || null,
    note: el.querySelector('.sl-tech-note')?.textContent || null,
  }
}), scope)
// The Order status block's titles: nothing over them (its Example tag sat on them once).
const titlesClear = (p, scope) => p.evaluate(sc => [...document.querySelectorAll(sc + ' .sl-otitle')].map(t => {
  const tag = (t.closest('.sl-osample') || t.closest('.sl-orders'))?.querySelector('.sl-sample-tag')
  const r = t.getBoundingClientRect()
  // Previews turn pointer events off on the board's wrapper: on for the look-up.
  const off = []
  for (let e = t; e; e = e.parentElement) if (e.style && e.style.pointerEvents === 'none') { off.push(e); e.style.pointerEvents = 'auto' }
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
  for (const e of off) e.style.pointerEvents = 'none'
  const q = tag?.getBoundingClientRect()
  const overlap = !!q && !(q.right <= r.left || q.left >= r.right || q.bottom <= r.top || q.top >= r.bottom)
  return { title: t.textContent, hit: !!hit && t.contains(hit), overlap, size: Math.round(r.width) + 'x' + Math.round(r.height) }
}), scope)
const SAMPLE_NAMES = ['Counter 1', 'Drive thru', 'Kiosk 2', 'Kitchen printer', 'Back office hub']
const key = t => t.kind + '|' + t.name
function diff(a, b) {
  const A = new Map(a.map(t => [key(t), t])), B = new Map(b.map(t => [key(t), t]))
  const out = []
  for (const [k, t] of A) { const u = B.get(k); if (!u) out.push(k + ' page ' + t.tone + '/' + t.word + ' other MISSING'); else if (u.tone !== t.tone || u.word !== t.word) out.push(k + ' page ' + t.tone + '/' + t.word + ' other ' + u.tone + '/' + u.word) }
  for (const [k, u] of B) if (!A.has(k)) out.push(k + ' page MISSING other ' + u.tone + '/' + u.word)
  return out
}
async function techBoardPage(width = 1280, sub = 'a-owner') {
  const p = await page(width, { height: 1000, sub, storage: { maca_pos_venue: V, mcrn_tech_board_view: 'hex' } })
  await p.goto(BASE + '/pos/board')
  await p.waitForSelector('[data-testid="tech-board"] [data-tile][data-kind]', { timeout: 30000 })
  await settle(p, 600)
  return p
}
const screenTech = async key => (await fetch(API + '/screen-api/tech', { headers: { authorization: seed.screens[key].auth } })).json()
const waitUntil = async (p, ms) => p.waitForTimeout(Math.max(0, ms - Date.now()))

callIn()

// The Tech board: what everything else must agree with.
const tp = await techBoardPage(1280)
const truth = await hexes(tp, '[data-testid="tech-board"]')
log('Tech board (Zqx Front):', truth.map(t => t.name + '=' + t.word).join(', '))
ok('Tech board shows the venue\'s kit', ['Front till', 'Side till', 'Front hub', 'Front printer'].every(n => truth.some(t => t.name === n)), truth.map(t => t.name))
await shot(tp, '01-tech-board-zqx-front')
await tp.context().close()

// Board designer's cards.
if (want('boards')) {
  const p = await page(1280, { height: 1300, storage: { maca_screens_venue: V } })
  await p.goto(BASE + '/screens/boards')
  await p.waitForSelector('[data-testid="board-card"] .sl-board', { timeout: 30000 })
  await p.waitForFunction(() => [...document.querySelectorAll('[data-testid="board-card"] .sl-tech')].every(e => !e.classList.contains('is-wait')), null, { timeout: 20000 }).catch(() => {})
  await settle(p)
  const b = await blocks(p, '[data-testid="board-card"]')
  const tech = b.filter(x => x.kind === 'tech')
  const owners = tech.filter(x => x.names.includes('Front till'))
  ok('cards as at Zqx Front: the owner\'s three boards show its kit, unmarked', owners.length === 3 && owners.every(x => !x.sample && !x.tag), tech)
  ok('cards: no example kit names', tech.every(x => !x.names.some(n => SAMPLE_NAMES.includes(n))), tech)
  const plain = tech.find(x => !x.names.includes('Front till'))
  ok('cards: the Screens-only board shows Zqx Front\'s menu screens, unmarked, and says the rest is hidden', !!plain && !plain.sample && plain.kinds.join() === 'screen' && /hidden/.test(plain.note || ''), plain)
  ok('cards: the tills and printers board names what its health sums up', tech.some(x => x.scope === 'Tills and printers only'))
  const orders = b.find(x => x.kind === 'orders')
  ok('cards: the Order status block\'s example numbers are marked', orders?.sample && /Example numbers/.test(orders.tag) && orders.mark, orders)
  const dark = p.locator('[data-testid="board-card"]', { hasText: 'Zqx Kitchen (dark)' })
  await dark.scrollIntoViewIfNeeded()
  const titles = await titlesClear(p, '[data-testid="board-card"]')
  ok('cards: the Example tag covers neither column title (Preparing, Ready)', titles.length === 2 && titles.every(t => t.hit && !t.overlap), titles)
  const line = await text(p.locator('[data-testid="boards-as-at"]'))
  ok('cards: the line says as at Zqx Front, its kit as the Tech board shows it', /as at Zqx Front/.test(line) && /its kit as Store tech > Tech board shows it/.test(line), line)
  await shot(p, '02-boards-as-at-zqx-front')
  await shot(dark, '02a-boards-card-dark-order-tag', { scale: 'device' })
  await p.context().close()
  // No location chosen (several venues): example kit, marked.
  const q = await page(1280, { height: 1300, storage: { maca_screens_venue: '' } })
  await q.goto(BASE + '/screens/boards')
  await q.waitForSelector('[data-testid="board-card"] .sl-tech', { timeout: 30000 })
  await settle(q)
  const e = (await blocks(q, '[data-testid="board-card"]')).filter(x => x.kind === 'tech')
  ok('cards with no venue: example kit, marked Example on each', e.length === 4 && e.every(x => x.sample && x.mark && /Example kit/.test(x.tag)), e)
  ok('cards with no venue: the line says the kit is an example', /example kit/.test(await text(q.locator('[data-testid="boards-as-at"]'))))
  await shot(q, '02b-boards-no-venue')
  await q.context().close()
}

// Board designer's cards for a role with Screens only.
if (want('screensonly-boards')) {
  const p = await page(1280, { height: 1300, sub: 'a-screens', storage: { maca_screens_venue: V } })
  await p.goto(BASE + '/screens/boards')
  await p.waitForSelector('[data-testid="board-card"] .sl-tech', { timeout: 30000 })
  await p.waitForFunction(() => [...document.querySelectorAll('[data-testid="board-card"] .sl-tech')].every(e => !e.classList.contains('is-wait')), null, { timeout: 20000 }).catch(() => {})
  await settle(p)
  const tech = (await blocks(p, '[data-testid="board-card"]')).filter(x => x.kind === 'tech')
  const examples = tech.filter(x => x.sample)
  ok('Screens-only cards: the owner\'s blocks draw marked example kit, never a part of the real kit', examples.length === 3 && examples.every(x => x.tag === 'Example kit: Store tech access shows the real kit' && !x.names.includes('Front till')), tech)
  const real = tech.filter(x => !x.sample)
  ok('Screens-only cards: the block placed by Screens only shows the real menu screens', real.length === 1 && real[0].kinds.join() === 'screen', real)
  const line = await text(p.locator('[data-testid="boards-as-at"]'))
  ok('Screens-only cards: the line says what they draw (menu screens; example kit where a block shows the tills)', /its menu screens/.test(line) && /draws example kit/.test(line) && !/its kit as Store tech/.test(line), line)
  await shot(p, '03-boards-screens-only')
  await p.context().close()
}

// A playlist's preview: on screens at both venues, so an As at pick.
if (want('playlist')) {
  const p = await page(1280, { height: 1300, storage: { maca_screens_venue: V } })
  await p.goto(BASE + '/screens/playlists')
  await p.locator('[data-testid="playlist-pick"]', { hasText: 'Zqx Office loop' }).click()
  await p.waitForSelector('[data-testid="playlist-preview"] .sl-tech .hx-tile[data-kind]', { timeout: 30000 })
  await settle(p)
  const sel = p.locator('[data-testid="playlist-preview-venue"]')
  ok('playlist preview: an As at pick of the two venues showing it', (await sel.count()) === 1 && (await sel.locator('option').allTextContents()).join() === 'Zqx Front,Zqx Other')
  ok('playlist preview: as at the location picked on Menu screens', (await sel.inputValue()) === V)
  let b = await blocks(p, '[data-testid="playlist-preview"]')
  ok('playlist preview board 1: Zqx Front\'s kit, unmarked', b[0]?.names.includes('Front till') && !b[0].sample, b)
  ok('playlist preview: the line says its kit as the Tech board shows it', /its kit as Store tech > Tech board shows it/.test(await text(p.locator('[data-testid="playlist-preview-venue-note"]'))))
  await shot(p.locator('[data-testid="playlist-preview"]'), '04a-playlist-zqx-front')
  await sel.selectOption(seed.venue2)
  await p.waitForFunction(() => /Back till/.test(document.querySelector('[data-testid="playlist-preview"] .sl-tech')?.textContent || ''), null, { timeout: 20000 }).catch(() => {})
  await settle(p)
  const other = await hexes(p, '[data-testid="playlist-preview"] .sl-tech')
  ok('playlist preview as at Zqx Other: its own kit, Back till Offline', other.some(t => t.name === 'Back till' && t.tone === 'bad' && t.word === 'Offline') && !other.some(t => t.name === 'Front till'), other)
  await p.getByRole('button', { name: /Next/ }).click()
  await settle(p, 1800)
  b = await blocks(p, '[data-testid="playlist-preview"]')
  const ord = b.find(x => x.kind === 'orders')
  ok('playlist preview board 2: kit as at the venue, example numbers marked', b.some(x => x.kind === 'tech' && x.names.includes('Back till')) && ord?.sample && ord.mark, b)
  const titles = await titlesClear(p, '[data-testid="playlist-preview"]')
  ok('playlist preview board 2: the Example tag covers neither column title', titles.length === 2 && titles.every(t => t.hit && !t.overlap), titles)
  await shot(p.locator('[data-testid="playlist-preview"]'), '04b-playlist-board2-zqx-other', { scale: 'device' })
  ok('playlist page: no sideways scroll at 1280', await noSideScroll(p))
  await p.context().close()
  const q = await page(1015, { height: 1300, storage: { maca_screens_venue: V } })
  await q.goto(BASE + '/screens/playlists')
  await q.locator('[data-testid="playlist-pick"]', { hasText: 'Zqx Office loop' }).click()
  await q.waitForSelector('[data-testid="playlist-preview"] .sl-tech .hx-tile[data-kind]', { timeout: 30000 })
  await settle(q)
  ok('playlist page: no sideways scroll at 1015', await noSideScroll(q))
  await q.context().close()
}

// A wall's preview: the wall's own venue.
if (want('wall')) {
  const p = await page(1280, { height: 1400, storage: { maca_screens_venue: V } })
  await p.goto(BASE + '/screens/walls')
  await p.waitForSelector('[data-testid="wall-preview"] .sl-tech .hx-tile[data-kind]', { timeout: 30000 })
  await settle(p)
  const b = (await blocks(p, '[data-testid="wall-preview"]')).find(x => x.kind === 'tech')
  const w = await hexes(p, '[data-testid="wall-preview"] .sl-tech')
  ok('wall preview: Zqx Front\'s kit, the same as the Tech board, unmarked', !b.sample && !diff(truth, w).length, diff(truth, w))
  await shot(p.locator('[data-testid="wall-preview"]'), '05-wall-preview')
  await p.context().close()
}

// The designer, an owner: As at at the top from 1015 px, the panel's words.
if (want('designer')) {
  for (const width of [1280, 1015]) {
    const p = await page(width, { height: 900 })
    await p.goto(BASE + '/screens/boards/' + seed.light)
    await p.waitForSelector('[data-testid="board-canvas"] .sl-tech', { timeout: 30000 })
    await settle(p)
    let b = (await blocks(p, '[data-testid="board-canvas"]'))[0]
    ok(width + ' designer, a board on screens at two venues: no venue picked, example kit marked with where to pick one', b.sample && b.tag === 'Example kit: pick a venue in As at to see its own' && b.mark, b)
    ok(width + ' designer: the As at pick shows at the top', await p.locator('[data-testid="board-as-at"]').isVisible())
    ok(width + ' designer: nothing to save on opening', (await text(p.locator('[data-testid="board-save"]'))).trim() === 'Saved' && await p.locator('[data-testid="board-save"]').isDisabled())
    await shot(p, '06a-designer-' + width + '-no-venue')
    await p.locator('[data-testid="board-as-at"]').selectOption(V)
    await p.waitForFunction(() => /Front till/.test(document.querySelector('[data-testid="board-canvas"] .sl-tech')?.textContent || ''), null, { timeout: 20000 }).catch(() => {})
    await settle(p)
    b = (await blocks(p, '[data-testid="board-canvas"]'))[0]
    const h = await hexes(p, '[data-testid="board-canvas"] .sl-tech')
    ok(width + ' designer as at Zqx Front: the Tech board\'s kit, unmarked', !b.sample && !b.tag && !diff(truth, h).length, diff(truth, h))
    ok(width + ' designer: no sideways scroll', await noSideScroll(p))
    await p.locator('[data-testid="board-canvas"] .sl-t-tech_status').first().click({ position: { x: 40, y: 40 } })
    await settle(p, 500)
    const shown = await text(p.locator('[data-testid="tech-block-shown"]'))
    ok(width + ' designer: the panel says it is shown as at Zqx Front, as its screens show it', /^Shown here as at Zqx Front, as its screens show it\. Pick another venue in As at\.$/.test(shown), shown)
    ok(width + ' designer: no kit note for an owner\'s own block', (await p.locator('[data-testid="tech-block-kit"]').count()) === 0)
    await shot(p, '06b-designer-' + width + '-as-at-block-selected')
    await p.context().close()
  }
  // The dark board: the Order status block's titles are clear on the canvas.
  const p = await page(1280, { height: 900 })
  await p.goto(BASE + '/screens/boards/' + seed.dark)
  await p.waitForSelector('[data-testid="board-canvas"] .sl-orders', { timeout: 30000 })
  await settle(p)
  const titles = await titlesClear(p, '[data-testid="board-canvas"]')
  ok('designer: the Order status block\'s Example tag covers neither column title', titles.length === 2 && titles.every(t => t.hit && !t.overlap), titles)
  await shot(p.locator('[data-testid="board-frame"]'), '06c-designer-order-tag', { scale: 'device' })
  await p.context().close()
  // A board on one venue's screen only opens as at it.
  const g = await page(1280, { height: 900 })
  await g.goto(BASE + '/screens/boards/' + seed.groups)
  await g.waitForFunction(() => /Front till/.test(document.querySelector('[data-testid="board-canvas"] .sl-tech')?.textContent || ''), null, { timeout: 30000 }).catch(() => {})
  await settle(g)
  const gb = (await blocks(g, '[data-testid="board-canvas"]'))[0]
  ok('designer: a board shown at one venue opens as at it, tills and printers only', (await g.locator('[data-testid="board-as-at"]').inputValue()) === V && !gb.sample && gb.scope === 'Tills and printers only', gb)
  await g.context().close()
}

// The designer, a role with Screens only: the words follow what is drawn.
if (want('screensonly')) {
  const p = await page(1280, { height: 900, sub: 'a-screens' })
  await p.goto(BASE + '/screens/boards/' + seed.light)
  await p.waitForSelector('[data-testid="board-canvas"] .sl-tech', { timeout: 30000 })
  await p.locator('[data-testid="board-as-at"]').selectOption(V)
  await p.waitForFunction(() => /Store tech access/.test(document.querySelector('[data-testid="board-canvas"] .sl-tech')?.textContent || ''), null, { timeout: 20000 }).catch(() => {})
  await settle(p)
  let b = (await blocks(p, '[data-testid="board-canvas"]'))[0]
  ok('Screens-only, the owner\'s block: example kit, marked, never a part of the real kit', b.sample && b.tag === 'Example kit: Store tech access shows the real kit' && !b.names.includes('Front till'), b)
  await p.locator('[data-testid="board-canvas"] .sl-t-tech_status').first().click({ position: { x: 40, y: 40 } })
  await settle(p, 500)
  let shown = await text(p.locator('[data-testid="tech-block-shown"]'))
  ok('Screens-only, the owner\'s block: the panel says it draws example kit', /^Your role can't see the tills and other kit \(Store tech\), so the designer draws example kit here/.test(shown), shown)
  ok('Screens-only, the owner\'s block: it keeps all the kit when saved', /Someone with Store tech access placed this block/.test(await text(p.locator('[data-testid="tech-block-kit"]'))))
  await shot(p, '07a-screens-only-owners-block')
  await p.context().close()
  // Their own block: the venue's real menu screens, and the panel says so (not "example").
  const q = await page(1280, { height: 900, sub: 'a-screens' })
  await q.goto(BASE + '/screens/boards/' + seed.plain)
  await q.waitForFunction(() => /data-kind/.test(document.querySelector('[data-testid="board-canvas"] .sl-tech')?.innerHTML || '') && !document.querySelector('[data-testid="board-canvas"] .sl-tech.is-wait'), null, { timeout: 30000 }).catch(() => {})
  await settle(q)
  ok('Screens-only, own block: opens as at the one venue showing it', (await q.locator('[data-testid="board-as-at"]').inputValue()) === V)
  b = (await blocks(q, '[data-testid="board-canvas"]'))[0]
  const mine = await hexes(q, '[data-testid="board-canvas"] .sl-tech')
  ok('Screens-only, own block: Zqx Front\'s real menu screens, unmarked, the rest said hidden', !b.sample && !b.tag && b.kinds.join() === 'screen' && /hidden/.test(b.note || '') && !diff(truth.filter(t => t.kind === 'screen'), mine).length, [b, diff(truth.filter(t => t.kind === 'screen'), mine)])
  await q.locator('[data-testid="board-canvas"] .sl-t-tech_status').first().click({ position: { x: 40, y: 40 } })
  await settle(q, 500)
  shown = await text(q.locator('[data-testid="tech-block-shown"]'))
  ok('Screens-only, own block: the panel says as at Zqx Front, the menu screens only, no example', /^Shown here as at Zqx Front, as its screens show it: the menu screens only\./.test(shown) && !/example/i.test(shown), shown)
  ok('Screens-only, own block: the note says someone with Store tech access must save it', /This block shows the menu screens only/.test(await text(q.locator('[data-testid="tech-block-kit"]'))))
  ok('Screens-only, own block: nothing to save, no save note', (await q.locator('[data-testid="tech-kit-unsaved"]').count()) === 0 && await q.locator('[data-testid="board-save"]').isDisabled())
  await shot(q, '07b-screens-only-own-block')
  await q.context().close()
}

// An owner opens the board a Screens-only editor made: Save puts the kit on its screens.
if (want('stamp')) {
  const before = await screenTech('s6')
  ok('the Screens-only board\'s screen gets the menu screens only before', Array.isArray(before.tiles) && before.tiles.length > 0 && before.tiles.every(t => t.kind === 'screen'), before.tiles?.map(t => t.kind))
  const p = await page(1280, { height: 900 })
  await p.goto(BASE + '/screens/boards/' + seed.plain)
  await p.waitForFunction(() => /Front till/.test(document.querySelector('[data-testid="board-canvas"] .sl-tech')?.textContent || ''), null, { timeout: 30000 }).catch(() => {})
  await settle(p)
  const b = (await blocks(p, '[data-testid="board-canvas"]'))[0]
  ok('owner on it: the canvas draws the block as saving will make it (all the kit)', b.names.includes('Front till') && !b.sample, b)
  const save = p.locator('[data-testid="board-save"]')
  ok('owner on it: Save is on with nothing edited', (await text(save)).trim() === 'Save' && await save.isEnabled())
  const note = p.locator('[data-testid="tech-kit-unsaved"]')
  ok('owner on it: a note says its screens show the menu screens only until it is saved', (await note.count()) === 1 && /menu screens only until it is saved/.test(await text(note)))
  await p.locator('[data-testid="board-canvas"] .sl-t-tech_status').first().click({ position: { x: 40, y: 40 } })
  await settle(p, 500)
  const shown = await text(p.locator('[data-testid="tech-block-shown"]'))
  ok('owner on it: the panel says as its screens will show it once saved', /once this board is saved/.test(shown), shown)
  ok('owner on it: the block\'s note says the same', /until this board is saved/.test(await text(p.locator('[data-testid="tech-block-kit"]'))))
  await shot(p, '08a-stamp-owner-before-save')
  await save.click()
  await p.waitForFunction(() => document.querySelector('[data-testid="board-save"]')?.textContent?.trim() === 'Saved', null, { timeout: 15000 }).catch(() => {})
  await settle(p, 600)
  ok('owner saved: Saved, the note gone', (await text(save)).trim() === 'Saved' && (await note.count()) === 0)
  const after = await screenTech('s6')
  ok('after the save its screen gets the tills and the rest', after.tiles?.some(t => t.kind === 'till' && t.name === 'Front till'), after.tiles?.map(t => t.kind + ':' + t.name))
  await shot(p, '08b-stamp-owner-saved')
  await p.context().close()
}

// The real screen beside the Tech board, at the same moment.
if (want('player')) {
  callIn()
  const admin = await techBoardPage(1280)
  const player = await playerPage('s1')
  const a = await hexes(admin, '[data-testid="tech-board"]')
  const b = await hexes(player, '.sl-tech')
  ok('player and Tech board: the same tiles, tone and word', a.length > 0 && !diff(a, b).length, diff(a, b))
  ok('player: never marked an example', (await blocks(player, 'body')).every(x => !x.sample && !x.tag && !x.mark))
  await shot(admin, '09a-tech-board')
  await shot(player, '09b-player')
  await admin.context().close(); await player.context().close()
}

// A playlist screen: a till's 5 minutes run out in the last seconds before the
// next board comes on, after that board was drawn (PREP_MS early). It must come
// on showing the till Offline, as the Tech board does, not as it was drawn.
if (want('prepared')) {
  callIn()
  const SLOT = 15_000
  const T = Math.ceil((Date.now() + 24_000) / SLOT) * SLOT
  const until = T - 1500
  sql(`UPDATE pos_devices SET last_seen_at = to_timestamp(${(until - 5 * 60_000) / 1000}) WHERE id = '${d.till}'`)
  const admin = await techBoardPage(1280)
  const player = await playerPage('s2')
  const before = (await hexes(player, '.layer:not(.prep) .sl-tech')).find(t => t.name === 'Front till')
  ok('playlist screen: Front till Online before its time is up', before?.word === 'Online', before)
  log('  next board at', new Date(T).toISOString(), 'till runs out', ((until - Date.now()) / 1000).toFixed(1), 's from now')
  await waitUntil(player, T - 600)
  const prep = await player.evaluate(() => window.__screen.prepared)
  const inPrep = (await hexes(player, '.layer.prep .sl-tech')).find(t => t.name === 'Front till')
  ok('playlist screen: the next board, drawn early, is drawn again when the till runs out', !!prep && inPrep?.word === 'Offline' && inPrep.tone === 'bad', { prep, inPrep })
  await waitUntil(player, T + 800 + 1500)
  const cur = await player.evaluate(() => window.__screen.current)
  const shown = (await hexes(player, '.layer:not(.prep) .sl-tech')).find(t => t.name === 'Front till')
  ok('playlist screen: the board that came on shows Front till Offline', Math.abs(cur.startMs - T) < 1500 && shown?.word === 'Offline' && shown.tone === 'bad', { cur, shown })
  const a = await hexes(admin, '[data-testid="tech-board"]'), b = await hexes(player, '.layer:not(.prep) .sl-tech')
  ok('playlist screen and Tech board after the change: the same tiles, tone and word', !diff(a, b).length, diff(a, b))
  await shot(player, '10a-prepared-player')
  await shot(admin, '10b-prepared-tech-board')
  await admin.context().close(); await player.context().close()
  callIn()
}

if (want('narrow')) {
  for (const [path, sel, name] of [['/screens/boards', '[data-testid="board-card"] .sl-tech .hx-tile', '11a-boards-1015'], ['/screens/walls', '[data-testid="wall-preview"] .sl-tech .hx-tile', '11b-walls-1015']]) {
    const p = await page(1015, { height: 1000, storage: { maca_screens_venue: V } })
    await p.goto(BASE + path)
    await p.waitForSelector(sel, { timeout: 30000 })
    await settle(p)
    ok(path + ' at 1015: no sideways scroll', await noSideScroll(p))
    await shot(p, name)
    await p.context().close()
  }
}

console.log(results.join('\n'))
console.log(errors.length ? 'errors:\n  ' + [...new Set(errors)].join('\n  ') : 'no console errors or failed requests')
if (errors.length) process.exitCode = 1
await browser.close()
