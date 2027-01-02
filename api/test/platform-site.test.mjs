// The platform site on the apex (routes/platformSite.js, services/platformSite/):
// every page answers on macaroonie.com with its own title, the files it links
// to load with cache headers, the placeholders stay out of the sitemap, other
// GETs still go to office, the register-interest form still works, and tenant
// and office addresses are left alone. The legal pages (Terms and
// conditions, Privacy policy) are dated, their contents lists and clause
// numbers hold together, every page's footer carries them and the
// company's details, and what they say about the code holds: the browser
// storage the demo and the till keep, the venue hub's plain connection, the
// shared feature request board, the providers that work for us, the
// regulator's name. The delete-account page (the address Google Play asks
// for) names the app and the company, shows the two ways to ask with the
// company's email, links the Privacy policy's sections, is in every footer
// and the sitemap, and quotes the office's and the loyalty card's own words.
// The For CTOs page (/evaluate) has the owner's five steps in order, a
// summary of their verdicts at the top, every point, part and Not yet block
// with its own id, links that land on real pages and anchors, figures that
// match the code, and none of the statements the fact check struck out.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { getApp, closeApp, sql } from './support/app.mjs'
import { PAGES, LEGAL_LINKS } from '../src/services/platformSite/pages.js'
import { COMPANY } from '../src/services/platformSite/company.js'
import { FEATURE_GROUPS } from '../src/services/platformSite/features.js'
import { ARCH_LAYERS } from '../src/services/platformSite/architecture.js'
import { SHOTS, GALLERY } from '../src/services/platformSite/screenshots.js'
import { sharedFiles, sharedBase, ENTRIES } from '../src/services/platformSite/sharedModules.js'
import { setDemoRoots, DEMO_PAGES } from '../src/services/platformSite/demoBuilds.js'
import { EVALUATE } from '../src/services/platformSite/evaluate.js'
import { MODULE_GROUPS, MODULES, BUILTIN_ROLES } from '../src/config/modules.js'
import { POS_PERMISSIONS, MANAGER_ACTIONS, PERMISSION_KEYS } from '../../shared/pos/permissions.js'
import { PIN_ITERATIONS } from '../../shared/pos/pin.js'
import { ACT_IDLE_SECONDS, ACT_MAX_MINUTES, PIN_TRIES, PIN_LOCK_MINUTES, DEVICE_TRIES } from '../src/middleware/sharedDevice.js'
import { DEFAULTS as AI_DEFAULTS } from '../src/ai/settings.js'
import { KIOSK_LANGUAGES } from '../../shared/kiosk.js'
import { SITE_LANGUAGES } from '../../shared/siteConfig.js'
import { CUSTOM_OBJECTS, MAX_FIELDS } from '../../shared/customFields.js'
import { SYSTEMS, CATCH_UP_MINUTES, HISTORY_MONTHS } from '../../shared/externalSales.js'
import fs from 'node:fs'
import os from 'node:os'
import nodePath from 'node:path'

// The kiosk designer demo's two builds (admin/ and pos/ dist-demo, made by
// npm run build): stand-ins in a folder of the test's own, so the test
// doesn't depend on a build having run.
const DEMO = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kiosk-demo-'))
const demoFile = (rel, body) => {
  fs.mkdirSync(nodePath.dirname(nodePath.join(DEMO, rel)), { recursive: true })
  fs.writeFileSync(nodePath.join(DEMO, rel), body)
}
demoFile('designer/demo-kiosk.html', '<!DOCTYPE html><title>Kiosk designer demo</title><script type="module" src="/site/demo/kiosk-designer/assets/demo-kiosk-abc123.js"></script>')
demoFile('designer/assets/demo-kiosk-abc123.js', 'console.log("designer");'.repeat(40))
demoFile('designer/assets/burger-abc123.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>')
demoFile('designer/notes.txt', 'not a type the demo serves')
demoFile('kiosk/demo-kiosk.html', '<!DOCTYPE html><title>Kiosk demo</title>')
demoFile('kiosk/assets/demo-kiosk-def456.css', '.k-root{color:red}')
fs.writeFileSync(nodePath.join(DEMO, 'secret.json'), '{"dependencies":{}}')
setDemoRoots({ 'kiosk-designer': nodePath.join(DEMO, 'designer'), 'kiosk-app': nodePath.join(DEMO, 'kiosk') })

after(async () => {
  setDemoRoots(null)
  fs.rmSync(DEMO, { recursive: true, force: true })
  await closeApp()
})

const APEX = 'macaroonie.com'
async function get(url, host = APEX, method = 'GET') {
  const app = await getApp()
  return app.inject({ method, url, headers: { host } })
}
async function getWith(url, headers) {
  const app = await getApp()
  return app.inject({ method: 'GET', url, headers: { host: APEX, ...headers } })
}
const unescape = s => s.replace(/&amp;/g, '&').replace(/&#39;/g, '\'').replace(/&quot;/g, '"')

test('every page answers on the apex with its title, description and canonical address', async () => {
  for (const p of PAGES) {
    const r = await get(p.path)
    assert.equal(r.statusCode, 200, p.path)
    assert.match(r.headers['content-type'], /text\/html/, p.path)
    const html = unescape(r.body)
    assert.ok(html.includes('<title>' + p.title + '</title>'), p.path + ' title')
    assert.ok(html.includes('content="' + p.description + '"'), p.path + ' description')
    assert.ok(html.includes('<link rel="canonical" href="https://macaroonie.com' + p.path + '">'), p.path + ' canonical')
    assert.equal(html.includes('name="robots" content="noindex"'), !!p.soon, p.path + ' noindex only on placeholders')
    if (p.shot) assert.ok(html.includes('og:image" content="https://macaroonie.com/site/img/' + SHOTS[p.shot].name + '-1200.jpg"'), p.path + ' og:image')
  }
  const slash = await get('/features/')
  assert.equal(slash.statusCode, 200, 'a trailing slash is the same page')
  const head = await get('/architecture', APEX, 'HEAD')
  assert.equal(head.statusCode, 200)
})

test('the content: six tiles, every part and every screenshot', async () => {
  assert.equal(FEATURE_GROUPS.length, 6)
  const home = (await get('/')).body
  for (const g of FEATURE_GROUPS) {
    assert.ok(home.includes('aria-controls="drill-' + g.slug + '"'), g.slug + ' tile is a button for its drill-down')
    assert.ok(g.points.length >= 3 && g.points.length <= 5, g.slug + ' has three to five points')
    assert.ok(SHOTS[g.shot], g.slug + ' screenshot exists')
    assert.ok(ARCH_LAYERS.some(l => l.parts.some(p => p.id === g.arch)), g.slug + ' fits a part of the picture')
    const page = (await get('/features/' + g.slug)).body
    for (const part of g.parts) assert.ok(page.includes('id="part-' + part.id + '"'), g.slug + ' ' + part.id)
  }
  assert.ok(home.includes('id="interest-form"'), 'the home page keeps the form')
  const arch = (await get('/architecture')).body
  const ids = ARCH_LAYERS.flatMap(l => l.parts.map(p => p.id))
  assert.equal(new Set(ids).size, ids.length, 'part ids are unique anchors')
  for (const id of ids) {
    assert.ok(arch.includes('id="btn-' + id + '"') && arch.includes('aria-controls="detail-' + id + '"'), id + ' button')
    assert.ok(arch.includes('id="detail-' + id + '"'), id + ' detail')
  }
  const shots = (await get('/screenshots')).body
  for (const key of GALLERY) assert.ok(shots.includes('/site/img/' + SHOTS[key].name + '-1200.jpg'), key)
  const all = PAGES.map(p => p.path).concat(['/'])
  for (const p of all) {
    const html = (await get(p)).body
    assert.ok(!/[\u2018\u2019\u201c\u201d\u00a0\ufeff]/.test(html), p + ' has no typographic quotes or invisible characters')
    for (const m of html.matchAll(/<img [^>]*>/g)) if (!m[0].includes('lightbox-img')) assert.match(m[0], / alt="[^"]+"/, p + ' every picture has alt text')
  }
})

test('the files the pages link to load, with cache headers', async () => {
  const seen = new Set()
  for (const p of PAGES) {
    for (const m of (await get(p.path)).body.matchAll(/(?:href|src|srcset)="([^"]+)"/g)) {
      for (const part of m[1].split(',')) {
        const url = part.trim().split(' ')[0]
        if (url.startsWith('/site/')) seen.add(url)
      }
    }
  }
  assert.ok(seen.size > 20, 'the pages link their CSS, JS and screenshots')
  for (const url of seen) {
    const r = await get(url)
    assert.equal(r.statusCode, 200, url)
    assert.ok(r.rawPayload.length > 0, url)
    if (url.endsWith('.webp') || url.endsWith('.jpg')) assert.ok(r.rawPayload.length < 260 * 1024, url + ' stays small')
    const cache = url.startsWith('/site/demo/') ? /max-age=0, must-revalidate/ : url.includes('?v=') || url.startsWith('/site/shared/') ? /max-age=31536000, immutable/ : /max-age=3600/
    assert.match(r.headers['cache-control'], cache, url)
  }
  const css = await get('/site/site.css')
  assert.match(css.headers['content-type'], /text\/css/)
  assert.equal(css.headers['cache-control'], 'public, max-age=3600', 'no version: an hour')
  for (const bad of ['/site/nope.css', '/site/..%2fpackage.json', '/site/', '/site/site.exe', '/site/img/x/y/z.png']) {
    assert.equal((await get(bad)).statusCode, 404, bad)
  }
  // A path with dot segments is resolved before it reaches the hook: never a file outside the folder.
  for (const up of ['/site/../package.json', '/site/img/%2e%2e/%2e%2e/package.json']) {
    const r = await get(up)
    assert.notEqual(r.statusCode, 200, up)
    assert.ok(!r.body.includes('"dependencies"'), up)
  }
})

test('the sandboxes: live pages that load the shared rules they run', async () => {
  for (const [path, script, entry] of [['/try/kitchen-flow', 'try-kitchen.js', 'pos/kitchenBench.js']]) {
    const r = await get(path)
    assert.equal(r.statusCode, 200, path)
    assert.ok(r.body.includes('data-shared="' + sharedBase() + '"'), path + ' tells its script where the shared rules are')
    assert.match(r.body, new RegExp('<script type="module" src="/site/' + script.replace('.', '\\.') + '\\?v=[0-9a-f]+"'), path + ' script')
    assert.ok(r.body.includes('<link rel="modulepreload" href="' + sharedBase() + entry + '">'), path + ' preloads ' + entry)
    assert.ok(r.body.includes('Like what you see?'), path + ' ends with the register-interest band')
    assert.ok(!r.body.includes('Coming next'), path + ' is no longer a placeholder')
  }
  // The kitchen walkthrough: its story file loads (versioned), the rules it
  // replays on are preloaded, and the old designer sandbox is gone.
  const walk = (await get('/try/kitchen-flow')).body
  const story = /data-story="(\/site\/kitchen-story\.js\?v=[0-9a-f]+)"/.exec(walk)
  assert.ok(story, 'the walkthrough tells its script where the story is')
  const storyFile = await get(story[1])
  assert.equal(storyFile.statusCode, 200)
  assert.match(storyFile.headers['cache-control'], /max-age=31536000, immutable/)
  assert.ok(storyFile.body.includes('export function kitchenStory'), 'the story module')
  for (const f of ['pos/kitchenTimers.js', 'pos/kitchenColours.js']) {
    assert.ok(walk.includes('<link rel="modulepreload" href="' + sharedBase() + f + '">'), 'preloads ' + f)
  }
  assert.ok(walk.includes('/site/try-kitchen.css?v='), 'its own stylesheet')
  assert.ok(!walk.includes('kf-canvas') && !walk.includes('Send a test order'), 'no designer left')
  const tryPage = (await get('/try')).body
  assert.ok(tryPage.includes('href="/try/kitchen-flow"') && tryPage.includes('href="/try/kiosk"'), '/try links both')
  assert.ok(tryPage.includes('Start the walkthrough'), '/try names the walkthrough\'s button')
  const home = (await get('/')).body
  assert.ok(home.includes('href="/try/kitchen-flow"') && !home.includes('coming next'), 'the home teaser links them')
})

test('the kiosk designer demo: the page frames the demo build, which is served from an allowlist only', async () => {
  const r = await get('/try/kiosk')
  assert.equal(r.statusCode, 200)
  assert.ok(r.body.includes('<iframe class="kd-demo-frame" src="' + DEMO_PAGES.designer + '"'), 'frames the designer demo')
  assert.ok(r.body.includes('Like what you see?') && r.body.includes('href="/#interest"'), 'ends with the register-interest band')
  assert.ok(!r.body.includes('<script type="module"') && !r.body.includes('data-shared='), 'no sandbox script of its own any more')
  assert.ok(!r.body.includes('/api/') && !r.body.includes('/pos-api'), 'no API address in the page')
  const tryPage = (await get('/try')).body
  assert.ok(tryPage.includes('Open the designer'), '/try says what it opens')

  const page = await getWith(DEMO_PAGES.designer, {})
  assert.equal(page.statusCode, 200)
  assert.match(page.headers['content-type'], /^text\/html/)
  assert.equal(page.headers['cache-control'], 'public, max-age=0, must-revalidate', 'the page is checked every time')
  const js = await getWith('/site/demo/kiosk-designer/assets/demo-kiosk-abc123.js', { 'accept-encoding': 'gzip' })
  assert.equal(js.statusCode, 200)
  assert.match(js.headers['content-type'], /^application\/javascript/)
  assert.equal(js.headers['cache-control'], 'public, max-age=31536000, immutable', 'hashed files for a year')
  assert.equal(js.headers['content-encoding'], 'gzip')
  const svg = await getWith('/site/demo/kiosk-designer/assets/burger-abc123.svg', {})
  assert.equal(svg.headers['content-type'], 'image/svg+xml')
  assert.equal(svg.headers['x-content-type-options'], 'nosniff')
  assert.equal((await getWith(DEMO_PAGES.kiosk, {})).statusCode, 200, 'the kiosk app build')
  assert.equal((await getWith('/site/demo/kiosk-app/assets/demo-kiosk-def456.css', {})).headers['content-type'], 'text/css; charset=utf-8')

  for (const bad of [
    '/site/demo/', '/site/demo/kiosk-designer/', '/site/demo/kiosk-designer', '/site/demo/kiosk-designer/notes.txt',
    '/site/demo/kiosk-designer/../secret.json', '/site/demo/kiosk-designer/%2e%2e/secret.json', '/site/demo/kiosk-designer/..%2fsecret.json',
    '/site/demo/kiosk-designer/assets/../../secret.json', '/site/demo/secret.json', '/site/demo/other/demo-kiosk.html',
    '/site/demo/kiosk-designer/assets/nope.js',
    '/site/demo/kiosk-designer/ASSETS/demo-kiosk-abc123.js',
  ]) {
    const res = await get(bad)
    assert.notEqual(res.statusCode, 200, bad)
    assert.ok(!res.body.includes('"dependencies"') && !res.body.includes('not a type'), bad + ' serves nothing')
  }
  // Off the apex the demo isn't served (an office or tenant host).
  assert.notEqual((await get(DEMO_PAGES.designer, 'office.macaroonie.com')).body.includes('Kiosk designer demo'), true)
})

test('the shared rules are served from an allowlist only', async () => {
  const files = sharedFiles()
  for (const e of ENTRIES) assert.ok(files.includes(e), e)
  for (const f of ['pos/kitchenTimers.js', 'pos/kitchenColours.js', 'pos/kitchen.js']) assert.ok(files.includes(f), 'the walkthrough needs ' + f)
  assert.ok(files.every(f => /^[a-zA-Z0-9/]+\.js$/.test(f) && !f.startsWith('test/')), 'plain module files under shared/')
  for (const f of files) {
    const plain = await getWith(sharedBase() + f, {})
    assert.equal(plain.statusCode, 200, f)
    assert.match(plain.headers['content-type'], /^application\/javascript/, f)
    assert.equal(plain.headers['cache-control'], 'public, max-age=31536000, immutable', f)
    assert.ok(!/\bfrom\s+['"](node:|[a-z@])/.test(plain.body), f + ' imports no packages or Node modules')
    const gz = await getWith(sharedBase() + f, { 'accept-encoding': 'gzip, br' })
    assert.equal(gz.headers['content-encoding'], 'gzip', f + ' gzipped')
    assert.ok(gz.rawPayload.length < plain.rawPayload.length, f + ' smaller gzipped')
  }
  const v = sharedBase()
  assert.ok(!files.includes('pos/sequencer.js'), 'a shared file the sandboxes do not import')
  for (const bad of [
    v + 'pos/sequencer.js', v + 'test/kiosk.test.mjs', v + '../package.json', v + 'pos/../../../api/package.json',
    v + '%2e%2e/api/package.json', v + 'pos%2fkitchen.js', '/site/shared/000000000000/kiosk.js', '/site/shared/kiosk.js',
    '/site/shared/', v,
  ]) {
    const r = await get(bad)
    assert.notEqual(r.statusCode, 200, bad)
    assert.ok(!r.body.includes('"dependencies"') && !r.body.includes('export '), bad + ' serves nothing')
  }
})

test('the legal pages: dated, a contents list that matches their headings, clauses numbered in order', async () => {
  const legal = PAGES.filter(p => p.legal)
  assert.deepEqual(legal.map(p => p.path).sort(), ['/privacy', '/terms'], 'both legal pages are page records')
  assert.deepEqual(PAGES.filter(p => p.foot).map(p => p.path).sort(), ['/delete-account', '/privacy', '/terms'], 'the footer\'s legal links: the two documents and Delete your account')
  assert.ok(legal.every(p => p.foot), 'a legal document is in the footer')
  const idsOf = {}
  for (const p of legal) {
    assert.ok(!p.nav && !p.soon, p.path + ' is a real page, not in the header')
    assert.match(p.updated, /^\d{1,2} [A-Z][a-z]+ \d{4}$/, p.path + ' has a date')
    const html = (await get(p.path)).body
    assert.ok(html.includes('<p class="updated">Last updated ' + p.updated + '</p>'), p.path + ' shows its date')
    assert.ok(!html.includes('class="cta-band"'), p.path + ' has no register-interest band')
    const toc = /<nav class="legal-toc"[\s\S]*?<\/nav>/.exec(html)
    assert.ok(toc, p.path + ' has a contents list')
    const article = html.slice(html.indexOf('<article class="legal-doc">'), html.indexOf('</article>'))
    const links = [...toc[0].matchAll(/href="#([^"]+)"/g)].map(m => m[1])
    const heads = [...article.matchAll(/<h2 id="([^"]+)"/g)].map(m => m[1])
    assert.ok(heads.length >= 10, p.path + ' has its sections')
    assert.deepEqual(links, heads, p.path + ' contents list = its headings, in order')
    const all = [...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1])
    const ids = new Set(all)
    assert.equal(ids.size, all.length, p.path + ' ids are unique')
    for (const m of html.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.has(m[1]), p.path + ' #' + m[1] + ' has a target')
    idsOf[p.path] = ids
    const text = unescape(article)
    for (const bit of [COMPANY.name, COMPANY.tradingName, 'registered in ' + COMPANY.registeredIn, 'company number ' + COMPANY.number, COMPANY.office, 'href="mailto:' + COMPANY.email + '"']) {
      assert.ok(text.includes(bit), p.path + ' names ' + bit)
    }
    // Sections 1, 2, 3 ... and within section n its parts n.1, n.2 ...; the
    // schedule's paragraphs the same way, on numbers of their own.
    for (const [sec, part] of [['sn', 'cn'], ['sp', 'pn']]) {
      const chunks = article.split('<span class="' + sec + '">').slice(1)
      chunks.forEach((chunk, i) => {
        assert.ok(chunk.startsWith((i + 1) + '.</span>'), p.path + ' ' + sec + ' ' + (i + 1) + ' in order')
        const parts = [...chunk.matchAll(new RegExp('<span class="' + part + '">([0-9.]+)</span>', 'g'))].map(m => m[1])
        assert.deepEqual(parts, parts.map((_, k) => (i + 1) + '.' + (k + 1)), p.path + ' ' + sec + ' ' + (i + 1) + ' parts in order')
      })
    }
  }
  const terms = unescape((await get('/terms')).body)
  assert.equal((terms.match(/<span class="sn">/g) || []).length, 27, 'the terms have 27 clauses')
  assert.ok(terms.includes('<h2 id="dps">') && (terms.match(/<span class="sp">/g) || []).length === 6, 'and the data processing schedule')
  for (const words of ['Article 28(3)', 'Contracts (Rights of Third Parties) Act 1999', 'Unfair Contract Terms Act 1977', 'law of England and Wales', 'death or personal injury caused by its negligence']) {
    assert.ok(terms.includes(words), 'the terms say ' + words)
  }
  const privacy = unescape((await get('/privacy')).body)
  for (const words of ['ico.org.uk/make-a-complaint', '0303 123 1113', 'within one month', 'legitimate interests', 'id="cookies"', 'id="register-interest"']) {
    assert.ok(privacy.includes(words), 'the privacy policy has ' + words)
  }
  // A link into a legal page, from any page, lands on a heading that is there.
  for (const path of PAGES.map(p => p.path)) {
    for (const m of (await get(path)).body.matchAll(/href="(\/terms|\/privacy)#([^"]+)"/g)) {
      assert.ok(idsOf[m[1]].has(m[2]), path + ' links ' + m[1] + '#' + m[2])
    }
  }
})

test('the legal pages say what the code does', async () => {
  const terms = unescape((await get('/terms')).body)
  const privacy = unescape((await get('/privacy')).body)
  const section = (html, id) => {
    const at = html.indexOf('<h2 id="' + id + '">')
    assert.ok(at > 0, id)
    const end = html.indexOf('<h2 ', at + 1)
    return html.slice(at, end > 0 ? end : undefined)
  }
  const repo = new URL('../../', import.meta.url)
  const read = rel => fs.readFileSync(new URL(rel, repo), 'utf8')

  // Website use: death and personal injury by negligence, and fraud, stay with
  // every user (UCTA s.2(1)), not only consumers.
  const carve = section(terms, 'website').split(/(?<=\.)\s+/).filter(t => t.includes('death or personal injury'))
  assert.equal(carve.length, 1, 'clause 3.7 has one sentence on death and personal injury')
  assert.ok(carve[0].startsWith('Nothing in these terms limits or excludes our liability for death or personal injury') && carve[0].includes('fraud') && !carve[0].includes('consumer'),
    'clause 3.7 keeps it for every user: ' + carve[0])

  // The regulator has been the Information Commission (still "the ICO")
  // since 30 September 2026; the office of the Information Commissioner is gone.
  for (const [path, html] of [['/terms', terms], ['/privacy', privacy]]) {
    assert.ok(!html.includes('Information Commissioner'), path + ' names the Information Commission')
  }
  assert.ok(privacy.includes('the Information Commission') && !privacy.includes('Wycliffe House'), 'the privacy policy: the Information Commission, its address from its own site')

  // The venue hub serves the venue's devices over plain http (hub/src/lan.js):
  // neither page may promise HTTPS everywhere.
  if (/\bhttp\.createServer\(/.test(read('hub/src/lan.js'))) {
    for (const [path, html, where] of [['/terms', terms, 'dps'], ['/privacy', privacy, 'security']]) {
      const part = section(html, where)
      assert.ok(part.includes('on the internet') && part.includes('without encryption'), path + ' says the hub talks to the venue\'s devices without encryption')
    }
  }

  // Browser storage: every key the kiosk designer demo (its own files, the
  // designer, the theme maker) and the till's tap counter keep is in the
  // cookies part. A new key in one of these files is a new row there.
  const cookies = section(privacy, 'cookies')
  const stores = ['admin/src/pages/KioskDesigner.jsx', 'admin/src/components/themes/ThemeMaker.jsx', 'pos/src/lib/taps.js',
    ...fs.readdirSync(new URL('admin/src/demo/kiosk/', repo)).filter(f => /\.jsx?$/.test(f)).map(f => 'admin/src/demo/kiosk/' + f)]
  let keys = 0
  for (const file of stores) {
    for (const m of read(file).matchAll(/['"`](maca_[a-z0-9_]+|kiosk-demo-[a-z-]+)['"`]/g)) {
      keys++
      assert.ok(cookies.includes('<code>' + m[1] + '</code>'), file + ' keeps ' + m[1] + ': the cookies part lists it')
    }
  }
  assert.ok(keys >= 7, 'the keys were found')
  assert.ok(!cookies.includes('Until you sign out or clear them'), 'signing out of the office leaves the choices in the browser')

  // The tables every customer can read (a SELECT policy USING (true)): the
  // feature request board, which both pages say is shared. A new one needs
  // the same words in both pages, then its name here.
  const open = new Set()
  for (const f of fs.readdirSync(new URL('migrations/', repo)).filter(f => f.endsWith('.sql'))) {
    for (const m of read('migrations/' + f).matchAll(/CREATE POLICY \w+ ON (\w+) FOR SELECT USING \(true\)/g)) open.add(m[1])
  }
  assert.deepEqual([...open].sort(), ['feature_request_upvotes', 'feature_requests'], 'the tables every customer can read')
  assert.ok(section(privacy, 'sharing').includes('feature request board') && section(terms, 'feedback').includes('feature request board'), 'both pages say the board is shared')
  assert.ok(section(terms, 'dps').includes('feature request board'), 'and the security measures make it the exception')

  // The tables outside every customer's data that a customer's rows point to,
  // or that point to them. A customer's table has a tenant_id, or a policy a
  // tenant's transaction sees rows through (one that reads app.tenant_id, or
  // one that goes through another customer table without system mode, as
  // table_combination_members' does). A table with no tenant_id and no policy,
  // or only a system-mode one (app.bypass_rls), is outside. Each is named
  // here with why; a new one is a decision, and one that would link
  // customers' data across groups needs Privacy 6 ("or combine them across
  // restaurants"), Terms schedule 3.12 and For CTOs (s4-15) changed first.
  //   ai_oauth_clients    the AI apps registered with the MCP connector
  //                       (their names and return addresses), no customer data
  //   backlog_items       Macaroonie's own development backlog (platform admins
  //                       only); a feature request or issue points to its item
  //   loyalty_identities  scaffolding for loyalty across groups, a future
  //                       feature switched off (migration 369, loyalty
  //                       outstanding 439): empty while it is off, system mode
  //                       only, and loyalty_members.identity_id always NULL
  const crossing = (await sql`
    WITH t AS (SELECT c.oid, c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'public' AND c.relkind = 'r'),
         tenant AS (SELECT t.oid FROM t
                     WHERE EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped)
                        OR EXISTS (SELECT 1 FROM pg_policy p, concat(pg_get_expr(p.polqual, p.polrelid), ' ', pg_get_expr(p.polwithcheck, p.polrelid)) e(x)
                                    WHERE p.polrelid = t.oid AND (e.x LIKE '%app.tenant_id%' OR e.x NOT LIKE '%app.bypass_rls%')))
    SELECT DISTINCT g.relname
      FROM pg_constraint k
      JOIN t g ON g.oid IN (k.conrelid, k.confrelid)
     WHERE k.contype = 'f' AND g.relname <> 'tenants' AND g.oid NOT IN (SELECT oid FROM tenant)
       AND (CASE WHEN g.oid = k.conrelid THEN k.confrelid ELSE k.conrelid END) IN (SELECT oid FROM tenant)
     ORDER BY 1`).map(r => r.relname)
  assert.deepEqual(crossing, ['ai_oauth_clients', 'backlog_items', 'loyalty_identities'], 'the tables outside every customer\'s data that their rows link to')

  // A provider that works for us (Privacy section 7, not under its own terms
  // or agreement) is not a third-party service under its own terms (Terms 10).
  const clause10 = section(terms, 'third-party')
  let ours = 0
  for (const m of section(privacy, 'sharing').matchAll(/<td data-label="Provider">([^<]+)<\/td><td data-label="What they receive">([\s\S]*?)<\/td>/g)) {
    if (/own (terms|agreement)/.test(m[2])) continue
    const name = m[1].split(/,| \(| and /)[0].trim()
    ours++
    assert.ok(!clause10.includes(name), name + ' works for us, so Terms clause 10 does not name it')
  }
  assert.ok(ours >= 5, 'the providers that work for us were found')
})

test('the delete-account page: the app and the company, the two ways to ask, what is kept, no form', async () => {
  const page = PAGES.find(p => p.path === '/delete-account')
  assert.ok(page && page.foot && !page.legal && !page.nav && !page.soon && page.cta === false, 'a footer page, not a legal document, no register-interest band')
  assert.match(page.updated, /^\d{1,2} [A-Z][a-z]+ \d{4}$/, 'it has a date')
  const r = await get('/delete-account')
  assert.equal(r.statusCode, 200)
  const html = unescape(r.body)
  assert.ok(html.includes('<title>Delete your Macaroonie account | Macaroonie</title>'), 'its title')
  assert.ok(html.includes('<h1>Delete your Macaroonie account</h1>'), 'its heading')
  assert.ok(html.includes('<p class="updated">Last updated ' + page.updated + '</p>'), 'its date')

  // Near the top: the app as its store listing names it, and the company behind it.
  const heroAt = html.indexOf('<section class="page-hero')
  const hero = html.slice(heroAt, html.indexOf('</section>', heroAt))
  for (const bit of ['Macaroonie Office', 'Android', COMPANY.name, 'trading as ' + COMPANY.tradingName]) assert.ok(hero.includes(bit), 'the top names ' + bit)

  // The steps: a numbered list before what is kept, the employer first, then
  // an email to the company's address from the address the person signs in with.
  const article = html.slice(html.indexOf('<article class="legal-doc'), html.indexOf('</article>'))
  const steps = /<ol class="ask-steps">([\s\S]*?)<\/ol>/.exec(article)
  assert.ok(steps, 'numbered steps')
  assert.ok(article.indexOf('<ol class="ask-steps">') < article.indexOf('<h2 id="what-happens">'), 'the steps come first')
  const items = steps[1].split('<li>').slice(1)
  assert.equal(items.length, 2, 'two ways to ask')
  for (const words of ['Ask your employer', 'Owner role', '<strong>Logins</strong>', '<strong>Delete this login</strong>', '<strong>Yes, delete it</strong>', '<strong>Stop them signing in</strong> is not the same']) {
    assert.ok(items[0].includes(words), 'step 1: ' + words)
  }
  const mailto = 'mailto:' + COMPANY.email + '?subject=Delete%20my%20Macaroonie%20account&body='
  assert.ok(items[1].includes('href="' + mailto) && items[1].includes('>' + COMPANY.email + '</a>'), 'step 2 mails the company with a subject')
  for (const words of ['from the email address you sign in with', 'is enough to show us it is you', 'from any other address, we will ask you to prove who you are', 'within one month', 'up to two more months']) assert.ok(items[1].includes(words), 'step 2: ' + words)
  assert.ok(article.includes('<a class="btn btn-primary" href="' + mailto), 'and a button for it')
  const privacy = unescape((await get('/privacy')).body)
  assert.ok(privacy.includes('We may ask you to prove who you are. We will reply within one month.'), 'the Privacy policy promises the same')

  // What is deleted and what is kept: the Privacy policy's own periods.
  const table = article.slice(article.indexOf('<h2 id="what-happens">'), article.indexOf('<h2 id="guests">'))
  const retention = privacy.slice(privacy.indexOf('<h2 id="retention">'), privacy.indexOf('<h2 id="security">'))
  for (const words of ['until you ask us to delete it', 'Auth0 keeps its record of your sign-ins for 6 months', '30, 90, 180 or 365 days', '30 days after they are opened or dismissed', 'deleted when that backup is replaced', '90 days', '365 days', '400 days']) {
    assert.ok(table.includes(words) && retention.includes(words), 'the page and Privacy section 9 both say ' + words)
  }
  for (const words of ['Your account:', 'Auth0', 'Notifications', 'Pepper', 'pass your request to your employer', 'as long as the law requires']) assert.ok(table.includes(words), 'what is kept: ' + words)
  for (const id of ['customers', 'retention', 'your-rights', 'guests']) assert.ok(article.includes('href="/privacy#' + id + '"'), 'links Privacy #' + id)
  // Every row says what happens: a period, what it lasts until, or who
  // decides (Google Play asks what is kept and for how long).
  const rows = [...table.matchAll(/<tr><td data-label="Data">([\s\S]*?)<\/td><td data-label="What happens">([\s\S]*?)<\/td><\/tr>/g)]
  assert.ok(rows.length >= 10, 'the rows were found')
  for (const [, data, outcome] of rows) {
    assert.match(outcome, /\d+ days|\buntil\b|\bwhen\b|\bdecides\b|as long as/, 'the row for "' + data.slice(0, 50) + '" says what happens and for how long')
  }
  // What Delete this login leaves (rows kept by the person's sub) is said
  // as kept until the person emails us, not left out.
  const row = start => {
    const r = rows.find(x => x[1].startsWith(start))
    assert.ok(r, 'the table has a row for ' + start)
    return r
  }
  assert.ok(row('Notifications')[2].startsWith('Not deleted with your account') && row('Notifications')[2].includes('until you remove it or ask us by email'), 'push codes outlive the account until removed or asked')
  for (const words of ['<strong>Turn off here</strong>', 'the bin (<strong>Remove this device</strong>)', 'then <strong>Yes, remove it</strong>']) assert.ok(row('Notifications')[2].includes(words), 'removing a code: ' + words)
  assert.ok(row('Your settings in the office')[2].startsWith('Not deleted with your account'), 'settings outlive the account')
  assert.ok(row('Pepper:')[2].includes('one never opened stays until you ask us by email'), 'a capture never opened stays')
  assert.ok(row('The record of Pepper')[2].includes('is not deleted with your account'), 'who asked stays on Pepper\'s actions')
  assert.ok(row('Reports:')[2].includes('are not deleted with your account'), 'reports made outlive the account')
  // Step 2 points to what an emailed request deletes, and that list names
  // each thing the table keeps until the person asks.
  const byEmail = /<p id="by-email">([\s\S]*?)<\/p>/.exec(article)
  assert.ok(byEmail && items[1].includes('href="#by-email"'), 'step 2 links what an emailed request deletes')
  for (const words of ['the pages you opened and your searches', 'your notification codes', 'your settings in the office', 'Pepper chats, files and captures', 'the counts of your AI use', 'the record of the reports you ran', 'off the record of Pepper\'s actions', 'reports, schedules and data links you made', 'ask your employer']) {
    assert.ok(byEmail[1].includes(words), 'an emailed request: ' + words)
  }

  // Guests and loyalty members are sent to the loyalty app (its Settings tab)
  // or the restaurant.
  const guests = article.slice(article.indexOf('<h2 id="guests">'))
  for (const words of ['loyalty.macaroonie.com/', '<strong>Settings</strong>', 'Leave and delete my account', 'Delete my account', 'Ask the restaurant', 'pass your request to the restaurant']) assert.ok(guests.includes(words), 'guests: ' + words)

  // No form, nothing new collected, no register-interest band.
  assert.ok(!html.includes('<form') && !html.includes('<input') && !html.includes('class="cta-band"'), 'no form and no band')
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1])
  assert.equal(new Set(ids).size, ids.length, 'ids are unique')
  for (const m of html.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(m[1]), '#' + m[1] + ' has a target')

  // The Privacy policy links it where it talks about deleting your data.
  const rights = privacy.slice(privacy.indexOf('<h2 id="your-rights">'), privacy.indexOf('<h2 id="complaints">'))
  assert.ok(retention.includes('href="/delete-account"') && rights.includes('href="/delete-account"'), 'Privacy sections 9 and 12 link it')
  assert.ok((await get('/sitemap.xml')).body.includes('<loc>https://macaroonie.com/delete-account</loc>'), 'in the sitemap')
})

test('the delete-account page quotes what the screens say', async () => {
  // The words the page tells people to tap are the screens' own: a renamed
  // button fails here, so change the page with it.
  const repo = new URL('../../', import.meta.url)
  const read = rel => fs.readFileSync(new URL(rel, repo), 'utf8')
  const team = read('admin/src/pages/Team.jsx')
  for (const words of ['Delete this login', 'Stop them signing in', 'Let them back in']) assert.ok(team.includes(words), 'the Logins page has ' + words)
  assert.match(read('admin/src/lib/accessAsks.js'), /deleteLoginAsk.* from '.*shared\/loginAsks\.js'/, 'the page asks with the shared words')
  assert.ok(read('shared/loginAsks.js').includes("yes: 'Yes, delete it'"), 'its question answers Yes, delete it')
  assert.ok(read('api/src/routes/team.js').includes('app.delete(\'/:userId/permanent\''), 'Delete this login deletes the account')
  const notices = read('admin/src/components/notices/NoticeSettings.jsx')
  for (const words of ['Turn off here', 'Your devices']) assert.ok(notices.includes(words), 'Notices has ' + words)
  // Remove this device is the bin's label (no words on screen), then Yes, remove it.
  assert.ok(notices.includes('<ConfirmDelete label="Remove this device" confirmLabel="Yes, remove it"'), 'Notices has the bin Remove this device, then Yes, remove it')
  const card = read('api/src/assets/loyaltyApp.js')
  for (const words of ['Your card and your data', 'Leave and delete my account', 'Type DELETE', '>Delete my account<', '[\'me\', \'Settings\']']) assert.ok(card.includes(words), 'the loyalty card has ' + words)
  // Your card and your data is on the Settings tab only (settingsHtml()).
  const settingsTab = card.slice(card.indexOf('function settingsHtml('), card.indexOf('function render('))
  assert.ok(settingsTab.includes('Your card and your data') && settingsTab.includes('Leave and delete my account'), 'Your card and your data is on the Settings tab')
  // The loyalty app on loyalty.<domain>/<slug> mounts the card with every
  // part, so its Settings tab is always there (a website's card block can
  // hide it: show_settings). Its parts may switch a part on (vouchers, A2)
  // but never one off: each part is on unless false.
  const app = read('api/src/views/site/loyalty.eta')
  const mount = /mountLoyalty\(([^\n]*)\)/.exec(app)
  const parts = mount && /parts:\s*\{([^}]*)\}/.exec(mount[1])
  assert.ok(mount && (!parts || !/\bfalse\b/.test(parts[1])), 'the loyalty app shows every part, Settings included')
  assert.ok(read('api/src/routes/loyaltySite.js').includes('serveLoyaltyApp('), 'loyalty.<domain>/<slug> is the loyalty app')
  // The page and Privacy section 9 say the Auth0 sign-in account stays until
  // the person asks us: true while the API never deletes an Auth0 user.
  const mgmt = read('api/src/services/auth0MgmtSvc.js')
  const calls = [...mgmt.matchAll(/\/api\/v2\/users\//g)].map(m => mgmt.slice(m.index, m.index + 300))
  assert.ok(calls.length >= 1, 'the Auth0 user calls were found')
  for (const call of calls) assert.ok(!/method:\s*'DELETE'/.test(call), 'no Auth0 user is deleted by the API: ' + call.split('\n')[0])
})

test('the delete-account page and the emailed-request steps cover every table that keeps a person\'s sub', async () => {
  // Delete this login (routes/team.js) deletes only the users row, so every
  // table that keeps a person's Auth0 sub outlives it. Each one is on the
  // page (what happens to it), and the steps for an emailed request
  // (docs/claude/outstanding/shell.md item 86) delete or clear it, or hand
  // it to the employer. A new table with a *_sub column fails here until
  // both say what happens to it.
  const MINE = 'the record of the reports you ran'
  const EMPLOYER = 'what you did in its Macaroonie'
  const COVERED = {
    usage_events: 'The office pages you opened and your menu searches',
    push_devices: 'the code for each browser or phone you turned notices on',
    user_notify: 'your notice settings',
    home_pins: 'pinned pages',
    reminders: 'Your reminders',
    home_suggestion_hides: 'hidden suggestions',
    form_drafts: 'unsent form drafts',
    local_info_feedback: 'flags on Local info',
    report_stars: 'starred reports',
    ai_conversations: 'what you asked Pepper',
    ai_attachments: 'the files you attached',
    ai_captures: 'Captures',
    ai_actions: 'the details of each action it took',
    ai_images: 'the instructions for the pictures you asked it to make',
    ai_usage_people: 'counts of your AI use',
    // The platform's own: a manual test run a platform admin recorded (migration 376).
    test_manual_runs: 'the test runs you recorded on the Testing page',
    reports: 'the reports, schedules and data links you made',
    report_schedules: 'the reports, schedules and data links you made',
    report_data_links: 'the reports, schedules and data links you made',
    report_runs: MINE,
    report_print_links: MINE + ', with their print links',
    report_files: MINE + ', with their print links and files',
    // Who did something in the employer's Macaroonie: the employer's records.
    ops_task_log: EMPLOYER,
    team_suggestions: EMPLOYER,
    pepper_rules: EMPLOYER,
  }
  const repo = new URL('../../', import.meta.url)
  const found = new Set()
  for (const f of fs.readdirSync(new URL('migrations/', repo)).filter(f => f.endsWith('.sql')).sort()) {
    const s = fs.readFileSync(new URL('migrations/' + f, repo), 'utf8').replace(/--.*$/gm, '')
    for (const m of s.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?(\w+)\s*\(([\s\S]*?)\n\);/g)) if (/\b\w+_sub\s+text\b/.test(m[2])) found.add(m[1])
    for (const m of s.matchAll(/ALTER TABLE (?:IF EXISTS )?(?:ONLY )?(\w+)([^;]*);/g)) if (/ADD COLUMN (?:IF NOT EXISTS )?\w+_sub\s+text\b/.test(m[2])) found.add(m[1])
    for (const m of s.matchAll(/DROP TABLE (?:IF EXISTS )?(\w+)/g)) found.delete(m[1])
  }
  assert.ok(found.size >= 20 && found.has('push_devices') && found.has('ai_actions'), 'the tables were found: ' + [...found].join(', '))
  assert.deepEqual([...found].filter(t => !COVERED[t]), [], 'a table keeps a person\'s sub: say on the page what happens to it, add it to the emailed-request steps, then to COVERED here')

  const page = unescape((await get('/delete-account')).body)
  const table = page.slice(page.indexOf('<h2 id="what-happens">'), page.indexOf('<h2 id="guests">'))
  for (const t of found) assert.ok(table.includes(COVERED[t]), t + ': the page says "' + COVERED[t] + '"')

  // The steps: the sub is written down before anything that removes it, the
  // rows kept by it go before the account, and the Auth0 user goes last.
  const notes = fs.readFileSync(new URL('docs/claude/outstanding/shell.md', repo), 'utf8')
  const at = notes.indexOf('**An emailed request is done by hand')
  assert.ok(at > 0, 'the emailed-request steps were found (moved? point this test at them)')
  const end = notes.indexOf('\n  - **', at)
  const steps = notes.slice(at, end < 0 ? undefined : end)
  for (const t of found) if (COVERED[t] !== EMPLOYER) assert.ok(steps.includes('`' + t + '`'), 'the emailed-request steps deal with ' + t)
  const order = ['Find the sub first', 'Delete the rows kept by the sub', 'Delete the account', 'Delete the Auth0 user last']
  const places = order.map(w => steps.indexOf(w))
  assert.ok(places.every(p => p >= 0), 'the steps name ' + order.filter((w, i) => places[i] < 0).join(', '))
  assert.deepEqual([...places].sort((a, b) => a - b), places, 'the sub first, then the rows, then the account, then the Auth0 user')
})

test('every page: the footer links the legal pages and gives the company details; the form links the privacy policy', async () => {
  assert.ok(LEGAL_LINKS.some(l => l.path === '/privacy#cookies'), 'the footer links the cookies part')
  assert.deepEqual(LEGAL_LINKS.map(l => l.path), ['/terms', '/privacy', '/privacy#cookies', '/delete-account'], 'Cookies follows the Privacy policy, then Delete your account')
  for (const path of PAGES.map(p => p.path)) {
    const html = unescape((await get(path)).body)
    const foot = html.slice(html.indexOf('<footer class="site-foot">'))
    for (const l of LEGAL_LINKS) assert.ok(foot.includes('href="' + l.path + '"'), path + ' footer links ' + l.path)
    assert.ok(foot.includes(COMPANY.tradingName + ' is a trading name of ' + COMPANY.name + ', a company registered in ' + COMPANY.registeredIn + ', company number ' + COMPANY.number + '.'), path + ' trading disclosure')
    assert.ok(foot.includes('Registered office: ' + COMPANY.office + '.'), path + ' registered office')
    assert.ok(foot.includes('<a href="mailto:' + COMPANY.email + '">' + COMPANY.email + '</a>'), path + ' contact email')
    assert.match(foot, new RegExp('<p class="copy">&copy; \\d{4} ' + COMPANY.name + '</p>'), path + ' copyright names the company')
    const header = html.slice(html.indexOf('<header'), html.indexOf('</header>'))
    assert.ok(!header.includes('href="/terms"') && !header.includes('href="/privacy"') && !header.includes('href="/delete-account"'), path + ' legal pages are not in the header')
  }
  const home = (await get('/')).body
  const form = home.slice(home.indexOf('id="interest-form"'), home.indexOf('</form>'))
  const consent = form.indexOf('name="consent"')
  const link = form.indexOf('<a href="/privacy#register-interest">')
  const submit = form.indexOf('id="interest-submit"')
  assert.ok(consent > 0 && link > consent && link < submit, 'the privacy link sits after the consent box, before the button')
  assert.ok(!/<label class="check">(?:(?!<\/label>)[\s\S])*<a /.test(form), 'the link is not inside the tick box label')
})

test('the For CTOs page: the owner\'s five steps, every part, links to real pages, figures from the code', async () => {
  const page = PAGES.find(p => p.path === '/evaluate')
  assert.ok(page && page.nav === 'For CTOs' && !page.soon && page.updated, 'a dated page in the nav')
  const r = await get('/evaluate')
  assert.equal(r.statusCode, 200)
  const html = unescape(r.body)
  const header = html.slice(html.indexOf('<header'), html.indexOf('</header>'))
  assert.ok(header.includes('href="/evaluate"'), 'in the header')
  assert.ok((await get('/sitemap.xml')).body.includes('<loc>https://macaroonie.com/evaluate</loc>'), 'in the sitemap')
  // The header on every page links it already, so look for the two links
  // the pages' own content adds.
  assert.ok((await get('/')).body.includes('<a class="band-more" href="/evaluate">'), '/ links the page from its How it fits band')
  assert.ok(unescape((await get('/features')).body).includes('<p class="sub index-more">Evaluating Macaroonie for your group? <a href="/evaluate">Read the guide for CTOs</a>'), '/features links the page under its index')
  assert.ok(html.includes('Checked against the code on ' + page.updated), 'dated')

  // The owner's five steps and their checks, in the owner's words and order.
  assert.deepEqual(EVALUATE.steps.map(s => s.title), [
    'Frame the Problem & Build-vs-Buy Thesis', 'Map Reality & Gather Requirements', 'Shortlist & Run Scripted Evaluations',
    'Deep Technical & Architecture Audit', 'Security, Privacy & Compliance Review'])
  assert.deepEqual(EVALUATE.steps.map(s => s.asks), [
    ['Clarify the why', 'Challenge buy first', 'Set baseline metrics'],
    ['Shadow actual work', 'Separate tiers before demos', 'Weight the scorecard'],
    ['Trim early', 'Use a single demo script', 'Check product health'],
    ['Integration & data flow', 'Scale, reliability & lock-in', 'Tech debt impact'],
    ['Data & access controls', 'Regulatory alignment', 'AI/data boundaries']])

  // Top down: three at-a-glance lines, then the five steps as the summary,
  // each tile with its title and verdict. A verdict is one sentence of 15
  // words at most, and what shows before anything is opened (the intro, the
  // glance, the verdicts at the top and in each step, the key points) stays
  // under 600 words.
  const glance = html.slice(html.indexOf('id="at-a-glance"'), html.indexOf('<div class="eval-tools"'))
  assert.ok(EVALUATE.glance.length <= 3, 'at a glance keeps to the facts that cut across every step')
  for (const g of EVALUATE.glance) assert.ok(glance.includes('<li id="' + g.id + '"><strong>' + g.label + '.</strong> ' + g.text + '</li>'), g.id)
  const words = t => t.split(/\s+/).filter(Boolean).length
  for (const s of EVALUATE.steps) {
    assert.ok(glance.includes('<a href="#' + s.id + '"><span class="eval-nav-n">' + s.n + '</span><span class="eval-nav-text"><span class="eval-nav-title">' + s.title + '</span><span class="eval-nav-verdict">' + s.summary + '</span></span></a>'), s.id + ' and its verdict in the summary')
    assert.ok(words(s.summary) <= 15 && (s.summary.match(/[.!?](\s|$)/g) || []).length === 1, s.id + ' verdict is one sentence of 15 words at most: ' + s.summary)
  }
  const shown = words(EVALUATE.intro) + EVALUATE.glance.reduce((n, g) => n + words(g.text), 0) +
    EVALUATE.steps.reduce((n, s) => n + 2 * words(s.summary) + s.points.reduce((m, p) => m + words(p.text), 0), 0)
  assert.ok(shown < 600, 'under 600 words before anything is opened: ' + shown)
  let from = 0
  const ids = EVALUATE.glance.map(g => g.id)
  for (const s of EVALUATE.steps) {
    const at = html.indexOf('<section class="eval-step" id="' + s.id + '"')
    assert.ok(at > from, s.id + ' comes after the step before')
    from = at
    const step = html.slice(at, html.indexOf('</section>', at))
    assert.ok(glance.includes('href="#' + s.id + '"'), s.id + ' is linked from the top')
    assert.ok(step.includes('<h2 id="' + s.id + '-title">' + s.title + '</h2>'), s.id + ' title')
    assert.ok(step.includes('Your checks: ' + s.asks.join(', ')), s.id + ' checks')
    assert.ok(step.includes('<p class="eval-verdict">' + s.summary + '</p>'), s.id + ' verdict')
    const parts = step.indexOf('<div class="eval-parts">')
    for (const p of s.points) {
      const i = step.indexOf('<li id="' + p.id + '"><span>' + p.text + '</span></li>')
      assert.ok(i > 0 && i < parts, p.id + ' is a key point, outside the details')
    }
    for (const d of [...s.details, { ...s.notYet, gaps: true }]) {
      const open = '<details class="eval-part' + (d.gaps ? ' eval-gaps' : '') + '" id="' + d.id + '">'
      const i = step.indexOf(open)
      assert.ok(i > parts, d.id + ' is a closed details element')
      const body = step.slice(i, step.indexOf('</details>', i))
      assert.ok(body.includes('<span class="eval-count">' + d.items.length + '<span class="sr"> items</span></span>'), d.id + ' count')
      if (d.gaps) assert.ok(body.includes('<summary><span class="eval-part-name">Not in place yet</span>') && !body.includes('class="badge"'), d.id + ' is named Not in place yet, once')
      else assert.ok(body.includes('<span class="eval-part-name">' + d.heading + '</span>'), d.id + ' heading')
      assert.ok(d.items.length > 0, d.id + ' has items')
      for (const item of d.items) assert.ok(body.includes('<li id="' + item.id + '">' + item.text + '</li>'), item.id)
      ids.push(d.id, ...d.items.map(item => item.id))
    }
    assert.equal(s.notYet.id, s.id + '-not-yet', s.id + ' Not yet anchor')
    ids.push(s.id, ...s.points.map(p => p.id))
    assert.ok(step.includes('<button class="btn btn-ghost" type="button" data-eval-step aria-expanded="false">Open all in this step</button>'), s.id + ' opens all its parts at once')
  }
  assert.equal(new Set(ids).size, ids.length, 'every line has its own id')
  const all = [...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1])
  assert.equal(new Set(all).size, all.length, 'ids are unique on the page')
  for (const m of html.matchAll(/href="#([^"]+)"/g)) assert.ok(all.includes(m[1]), '#' + m[1] + ' has a target')
  assert.ok(!/<details[^>]* open/.test(html), 'parts start closed')
  for (const tool of ['data-eval-all="open"', 'data-eval-all="close"', 'data-eval-print="summary"', 'data-eval-print="all"']) assert.ok(html.includes(tool), tool)

  // The See also links land on pages and anchors that are there.
  const archParts = new Set(ARCH_LAYERS.flatMap(l => l.parts.map(p => p.id)))
  for (const s of EVALUATE.steps) {
    assert.ok(s.links.length > 0, s.id + ' has links')
    for (const l of s.links) {
      const [path, hash] = l.href.split('#')
      assert.ok(PAGES.some(p => p.path === path && !p.soon) || FEATURE_GROUPS.some(g => '/features/' + g.slug === path), l.href + ' is a site page')
      const target = await get(path)
      assert.equal(target.statusCode, 200, l.href)
      if (!hash) continue
      if (path === '/architecture') assert.ok(archParts.has(hash) && target.body.includes('id="detail-' + hash + '"'), l.href + ' is a part of the picture')
      else assert.ok(target.body.includes('id="' + hash + '"'), l.href + ' has its anchor')
    }
  }

  // The figures are the code's.
  const text = html.slice(html.indexOf('<section class="tight eval"'), html.indexOf('<footer'))
  const has = (words, why) => assert.ok(text.includes(words), why + ': ' + words)
  has(MODULE_GROUPS.length + ' module groups', 'module groups')
  has(MODULE_GROUPS.map(g => g.label).join(', ') + '.', 'the groups by name')
  has('set on each of ' + MODULES.length + ' modules', 'modules')
  has(MODULES.filter(m => m.use).length + ' of them add a use level', 'modules with a use level')
  has(BUILTIN_ROLES.length + ' built-in roles', 'built-in roles')
  has('The till has ' + POS_PERMISSIONS.length + ' permissions', 'till permissions')
  has('which of ' + MANAGER_ACTIONS.length + ' actions need a manager', 'manager actions')
  // s2-29 names the till permissions one by one: a permission added, taken
  // away or replaced needs its words here and on the page.
  const TILL_WORDS = {
    void: 'void', refund: 'refund', comp: 'comp', open_discount: 'typed discount', open_drawer: 'open drawer',
    reopen: 'reopen', take_over: 'take over', price_override: 'change prices', transfer: 'move items',
    phone_orders: 'take phone orders', sold_out: 'mark sold out', reports: 'see reports', close_day: 'close the day', manager: 'approve for others',
  }
  assert.deepEqual(Object.keys(TILL_WORDS).sort(), [...PERMISSION_KEYS].sort(), 'every till permission has its words on the page')
  const tillList = EVALUATE.steps[1].details.flatMap(d => d.items).find(i => i.id === 's2-29').text
  has(tillList, 's2-29')
  const named = tillList.slice(tillList.indexOf('one by one: ') + 12, tillList.indexOf('; plus')).replace(' and ', ', ').split(', ')
  assert.deepEqual([...named].sort(), Object.values(TILL_WORDS).sort(), 's2-29 names exactly the till permissions')
  has('The kiosk has ' + KIOSK_LANGUAGES.length, 'kiosk languages')
  has('chosen from ' + SITE_LANGUAGES.length, 'website languages')
  has('up to ' + MAX_FIELDS + ' each', 'custom fields')
  assert.equal(Object.keys(CUSTOM_OBJECTS).length, 4, 'custom fields on the four objects the page names (s1-13)')
  has('Two demos and ' + GALLERY.length + ' screenshots', 'screenshots')
  has('a ' + CATCH_UP_MINUTES + '-minute catch-up and up to ' + HISTORY_MONTHS + ' months of history', 'sales from another till')
  // The security figures, from the constants behind them.
  has('PBKDF2-SHA256 hashes (' + PIN_ITERATIONS.toLocaleString('en-GB') + ' iterations', 'till PIN hashing')
  has('ends after ' + ACT_IDLE_SECONDS + ' s idle or ' + ACT_MAX_MINUTES + ' min at most. ' + PIN_TRIES + ' wrong PINs lock that person out for ' +
    PIN_LOCK_MINUTES + ' min, and ' + DEVICE_TRIES + ' lock the device', 'shared tablets')
  has('locks after ' + ACT_IDLE_SECONDS / 60 + ' minutes idle', 'shared tablets (s2-30)')
  has('default ' + AI_DEFAULTS.monthly_token_limit.toLocaleString('en-GB') + ' units', 'the AI allowance')
  has('a daily share per person (default ' + AI_DEFAULTS.person_daily_pct + '%)', 'the AI share per person')
  has('(default ' + AI_DEFAULTS.chat_retention_days + ')', 'the chat retention')
  assert.ok(!AI_DEFAULTS.web_search && !AI_DEFAULTS.guest_chat_enabled, 'web search and the guest website chat are off by default (s5-32)')

  // And a few claims, against the code that makes them true.
  const repo = new URL('../../', import.meta.url)
  const read = rel => fs.readFileSync(new URL(rel, repo), 'utf8')
  const ls = rel => fs.readdirSync(new URL(rel, repo))
  // Importers live under services/connectors/ (square.js, loyverse.js) with
  // a route each (routes/square.js): look through both folders, all the way.
  const walk = rel => fs.readdirSync(new URL(rel, repo), { withFileTypes: true })
    .flatMap(e => e.isDirectory() ? walk(rel + e.name + '/') : [rel + e.name])
  assert.ok(walk('api/src/services/').some(f => /connectors\/square\.js$/.test(f)), 'the walk finds the importers that exist')
  assert.ok(SYSTEMS.simphony && ![...walk('api/src/services/'), ...walk('api/src/routes/')].some(f => /simphony/i.test(f)), 'Simphony is listed but has no importer or route: still planned (s4-21)')
  assert.match(read('.github/workflows/deploy.yml'), /paths-ignore: \['android-app\/\*\*', 'office-app\/\*\*'\]/, 'a merge deploys unless only the phone apps changed (s3-3)')
  assert.match(read('migrations/176_forced_rls.sql'), /FORCE ROW LEVEL SECURITY/, 'RLS is forced (s4-2, s4-15)')
  assert.match(read('api/src/config/db.js'), /const systemPool = postgres\(env\.DATABASE_URL, \{\s+max:\s+5,/, 'the system pool has 5 connections (s4-16)')
  assert.match(read('api/src/app.js'), /register\(rateLimit, \{\s+max:\s+200,\s+timeWindow: '1 minute'/, '200 requests a minute per address (s4-27)')
  assert.match(read('migrations/218_hub_first.sql'), /hub_first boolean NOT NULL DEFAULT true/, 'hub first is on by default (s2-20)')
  assert.ok(ls('migrations/').filter(f => f.endsWith('.sql')).length > 350, 'over 350 migrations (s3-22, s4-7)')
  const sections = dir => ls(dir).filter(f => f.endsWith('.jsx') && read(dir + f).includes('export const id')).length
  assert.ok(sections('admin/src/pages/help/') > 60 && sections('admin/src/pages/docs/') > 60, 'over 60 Help and Docs sections (s3-17)')

  // No statement the fact check struck out, or its overstated first wording,
  // and nothing the repo can't show.
  for (const gone of [
    '252 API test files', '135 shared rule test files', 'office-app/test',
    'card data never reaches', 'every session recorded', 'no outgoing webhooks', 'every change waits for the person',
    'Every route refuses a venue id', 'signature checks on Stripe and Square webhooks', '67 operator sections', 'with no schema change',
    // The loyalty link, disclosed by the first review round, then switched off
    // (loyalty, migration 369): memberships at different groups are not linked.
    'unsalted SHA-256', 'links one guest\'s loyalty memberships', 'The legal pages name both',
  ]) assert.ok(!text.toLowerCase().includes(gone.toLowerCase()), 'struck out: ' + gone)
  for (const claim of [/\b9\d(\.\d+)?\s?%/, /\bSLA of\b/i, /\b(is|are|we are) (certified|accredited)\b/i, /\b(ISO 27001|SOC 2|Cyber Essentials)(?: Plus)? (certified|compliant|accredited)\b/i,
    /\b(daily|nightly|hourly) backups?\b/i, /\bbacked up (daily|nightly|every)\b/i, /\bhosted in (the UK|London|Ireland|the EU)\b/i, /\bpen(etration)? tested\b/i]) {
    assert.ok(!claim.test(text), 'no unsupported claim like ' + claim)
  }
  // Its own script only: site.js holds every page's parts.
  const script = read('api/platform-site/site.js')
  const own = script.slice(script.indexOf('  function evaluate() {'), script.indexOf('\n  function ', script.indexOf('  function evaluate() {') + 1))
  assert.ok(own.includes('data-eval-print') && !own.includes('function zoom'), 'evaluate() is found on its own')
  assert.ok(!/localStorage|sessionStorage|document\.cookie/.test(read('api/src/views/platform/site/evaluate.eta') + own), 'the page keeps nothing on the device')
})

test('sitemap and robots', async () => {
  const map = await get('/sitemap.xml')
  assert.equal(map.statusCode, 200)
  assert.match(map.headers['content-type'], /xml/)
  for (const p of PAGES) {
    assert.equal(map.body.includes('<loc>https://macaroonie.com' + p.path + '</loc>'), !p.soon, p.path)
  }
  const robots = await get('/robots.txt')
  assert.match(robots.body, /Sitemap: https:\/\/macaroonie\.com\/sitemap\.xml/)
})

test('any other GET on the apex still goes to office; unknown site pages are 404', async () => {
  for (const path of ['/timeline', '/pos/kitchen-flow', '/reports/abc?x=1', '/featuresx', '/delete-accounts', '/delete-account/x']) {
    const r = await get(path)
    assert.equal(r.statusCode, 301, path)
    assert.equal(r.headers.location, 'https://office.macaroonie.com' + path, path)
  }
  assert.equal((await get('/features/nope')).statusCode, 404)
  assert.equal((await get('/try/nope')).statusCode, 404)
  assert.equal((await get('/sw.js')).statusCode, 200, 'the self-removing service worker stays')
})

test('the register-interest form still works', async () => {
  const app = await getApp()
  const email = 'site-test-' + Date.now() + '@example.com'
  const post = (payload) => app.inject({ method: 'POST', url: '/api/platform-interest', headers: { host: APEX, 'content-type': 'application/json' }, payload: JSON.stringify(payload) })
  const r = await post({ name: 'Site test', email, consent: true, website: '' })
  assert.equal(r.statusCode, 201, r.body)
  const [row] = await sql`SELECT name FROM platform_interest WHERE email = ${email}`
  assert.equal(row?.name, 'Site test')
  const bot = await post({ name: 'Bot', email: 'bot-' + email, consent: true, website: 'spam' })
  assert.equal(bot.statusCode, 204, 'the honeypot')
  await sql`DELETE FROM platform_interest WHERE email = ${email}`
})

test('tenant sites and office are left alone', async () => {
  for (const host of ['harbour.macaroonie.com', 'office.macaroonie.com']) {
    for (const path of ['/features', '/architecture', '/site/site.css', '/sitemap.xml', '/delete-account']) {
      const r = await get(path, host)
      assert.ok(!r.body.includes('What Macaroonie does') && !r.body.includes('How it works</h1>') && !r.body.includes('.tile-title') && !r.body.includes('Delete your Macaroonie account</h1>'), host + path + ' is not the platform site')
    }
  }
})
