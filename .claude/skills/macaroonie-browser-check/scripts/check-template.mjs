// Browser check template. Copy to the scratchpad (never into the repo), fill
// in the checks, and run with node while the harness from start.sh is up:
//
//   HARNESS_DIR=$SCRATCH/h1 node $SCRATCH/h1/check.mjs [part]
//
// It prints PASS/FAIL lines, any console error, page error or failed /api/
// call, and saves screenshots to $HARNESS_DIR/shots. Exit code 1 on a FAIL.
import fs from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
let playwright
try { playwright = require('playwright') } catch { playwright = require('/opt/node-tools/node_modules/playwright') }
const { chromium } = playwright

const H = process.env.HARNESS_DIR
const BASE = 'http://localhost:' + (process.env.ADMIN_PORT || 5219)
const SHOTS = H + '/shots'
fs.mkdirSync(SHOTS, { recursive: true })
const seed = JSON.parse(fs.readFileSync(H + '/seed.json', 'utf8'))
const only = process.argv[2] || 'all'

const results = []
const errors = []
const ok = (what, pass, extra = '') => {
  results.push((pass ? 'PASS ' : 'FAIL ') + what + (extra ? ' :: ' + String(extra).slice(0, 400) : ''))
  if (!pass) process.exitCode = 1
}

// Chromium as the container provides it; HARNESS_CHROME to use another binary.
const browser = await chromium.launch(process.env.HARNESS_CHROME ? { executablePath: process.env.HARNESS_CHROME, args: ['--no-sandbox'] } : {})

// A page signed in as `sub` (the seed's users: a-owner, a-admin, a-operator,
// a-viewer, b-owner, or one the seed made). Each load gets its own
// x-forwarded-for on /api/ only, so the API's 200 a minute limit isn't hit
// (infra.md); Google Fonts refuses the header, so never on every request.
let ip = 10
async function page(width, { height = 900, sub = 'a-owner', scale = 1 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale })
  await ctx.route('**/api/**', route => route.continue({ headers: { ...route.request().headers(), 'x-forwarded-for': '10.0.9.' + (ip++ % 250) } }))
  await ctx.addInitScript(s => { localStorage.setItem('harness_sub', s) }, sub)
  const p = await ctx.newPage()
  p.on('pageerror', e => errors.push(width + ' PAGEERROR ' + e.message))
  p.on('console', m => {
    if (m.type() === 'error' && !/favicon|Failed to load resource.*(fonts|404)|ResizeObserver/.test(m.text())) errors.push(width + ' CONSOLE ' + m.text())
  })
  p.on('response', r => {
    if (r.status() >= 400 && r.url().includes('/api/')) errors.push(width + ' HTTP ' + r.status() + ' ' + r.request().method() + ' ' + r.url().replace(BASE, ''))
  })
  return p
}

// Design rule 8: no sideways scroll at 1015 px, the page or any <main>.
const noSideScroll = p => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1
  && [...document.querySelectorAll('main')].every(e => e.scrollWidth <= e.clientWidth + 1))
// Design rule 1: every visible button or link at least 48 x 48 (lists the small ones).
const smallTargets = p => p.evaluate(() => [...document.querySelectorAll('main button, main a[href], main [role=button]')]
  .filter(e => e.getClientRects().length)
  .map(e => ({ e, r: e.getBoundingClientRect() }))
  .filter(({ r }) => r.width < 47.5 || r.height < 47.5)
  .map(({ e, r }) => (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 30) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)))
const shot = (p, name, full = false) => p.screenshot({ path: SHOTS + '/' + name + '.png', fullPage: full })
// textContent, not innerText: innerText follows text-transform. Sibling blocks join with no space.
const text = async l => (await l.textContent()) || ''
// Wait for what would change before asserting that something stays the same.
const settle = p => p.waitForTimeout(900)

for (const width of [1280, 1015]) {
  if (only === 'all' || only === 'page') {
    const p = await page(width)
    await p.goto(BASE + '/')   // the page under check
    await p.getByRole('heading').first().waitFor({ timeout: 30000 })
    await settle(p)
    ok('the page opens at ' + width, true)
    ok('no side scroll at ' + width, await noSideScroll(p))
    // A list to review, not a failure: a link inside a sentence may rightly be smaller.
    const small = await smallTargets(p)
    if (small.length) results.push('NOTE under 48 px at ' + width + ' :: ' + small.join(', '))
    if (width === 1280) await shot(p, 'page-1280')
    await p.context().close()
  }
}

// The phone pages (/mobile) at 390 px with touch.
if (only === 'all' || only === 'phone') {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  await ctx.addInitScript(() => { localStorage.setItem('harness_sub', 'a-owner') })
  const p = await ctx.newPage()
  await p.goto(BASE + '/mobile')
  await settle(p)
  ok('the phone hub opens', await p.locator('body').isVisible())
  await ctx.close()
}

void seed
await browser.close()
console.log(results.join('\n'))
if (errors.length) { console.log('\nERRORS\n' + [...new Set(errors)].join('\n')); process.exitCode = 1 }
