// Browser check template. Copy to the scratchpad (never into the repo), fill
// in the checks, and run with node while the harness from start.sh is up:
//
//   HARNESS_DIR=<scratchpad>/h1 node <scratchpad>/h1/check.mjs [part]
//
// HARNESS_DIR goes on the same line: each Bash call is a new shell. The
// admin's port comes from the ports.env start.sh wrote. It prints PASS/FAIL lines, any console error, page error or failed /api/
// call, and saves screenshots to $HARNESS_DIR/shots. Exit code 1 on a FAIL.
import fs from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
let playwright
try { playwright = require('playwright') } catch { playwright = require('/opt/node-tools/node_modules/playwright') }
const { chromium } = playwright

const H = process.env.HARNESS_DIR
if (!H || !fs.existsSync(H + '/seed.json')) {
  console.error('Set HARNESS_DIR to the folder start.sh used (no seed.json in ' + H + ')')
  process.exit(1)
}
const portsFile = H + '/ports.env'
const ports = fs.existsSync(portsFile) ? Object.fromEntries(fs.readFileSync(portsFile, 'utf8').split('\n').filter(Boolean).map(l => l.split('='))) : {}
const BASE = 'http://localhost:' + (ports.ADMIN_PORT || process.env.ADMIN_PORT || 5219)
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

// Chromium as the container provides it; HARNESS_CHROME to use another binary,
// HARNESS_CHROME_ARGS for more flags (the menu screen player needs
// '--host-resolver-rules=MAP screens.macaroonie.com 127.0.0.1', '--proxy-server=direct://' and
// '--proxy-bypass-list=*' (--no-proxy-server still sent its WebSocket through the session's proxy);
// separate flags with ' --').
const extraArgs = (process.env.HARNESS_CHROME_ARGS || '').split(/ (?=--)/).filter(Boolean)
const browser = await chromium.launch({
  ...(process.env.HARNESS_CHROME ? { executablePath: process.env.HARNESS_CHROME } : {}),
  args: [...(process.env.HARNESS_CHROME ? ['--no-sandbox'] : []), ...extraArgs],
})

// A page signed in as `sub` (the seed's users: a-owner, a-admin, a-operator,
// a-viewer, b-owner, or one the seed made). Each load gets its own
// x-forwarded-for on /api/ only, so the API's 200 a minute limit isn't hit
// (infra.md); Google Fonts refuses the header, so never on every request.
let ip = 10
// mobile: a phone (touch, the mobile viewport) for the /mobile pages at 390 px.
async function page(width, { height = 900, sub = 'a-owner', scale = 1, mobile = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, ...(mobile ? { isMobile: true, hasTouch: true } : {}) })
  await ctx.route('**/api/**', route => route.continue({ headers: { ...route.request().headers(), 'x-forwarded-for': '10.0.9.' + (ip++ % 250) } }))
  await ctx.addInitScript(s => { localStorage.setItem('harness_sub', s) }, sub)
  const p = await ctx.newPage()
  p.on('pageerror', e => errors.push(width + ' PAGEERROR ' + e.message))
  // A failed request is reported with its URL by the response handler, so the console's
  // own "Failed to load resource" line (which has no URL) is left out here.
  p.on('console', m => {
    if (m.type() === 'error' && !/Failed to load resource|ResizeObserver/.test(m.text())) errors.push(width + ' CONSOLE ' + m.text())
  })
  p.on('response', r => {
    if (r.status() >= 400 && !/fonts\.(googleapis|gstatic)\.com|favicon/.test(r.url())) errors.push(width + ' HTTP ' + r.status() + ' ' + r.request().method() + ' ' + r.url().replace(BASE, ''))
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

// The phone pages (/mobile) at 390 px with touch, through page() so errors are caught.
if (only === 'all' || only === 'phone') {
  const p = await page(390, { height: 844, mobile: true })
  await p.goto(BASE + '/mobile')   // the phone page under check
  const title = p.locator('header h1').first()
  await title.waitFor({ timeout: 30000 })
  await settle(p)
  ok('the phone page opens with a title', (await text(title)).trim().length > 0, await text(title))
  ok('no side scroll at 390', await noSideScroll(p))
  await shot(p, 'phone-390')
  await p.context().close()
}

void seed
await browser.close()
console.log(results.join('\n'))
if (errors.length) { console.log('\nERRORS\n' + [...new Set(errors)].join('\n')); process.exitCode = 1 }
