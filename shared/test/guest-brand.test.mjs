// What a guest sees starts from the group's Brand & theme (CLAUDE.md rule 33,
// .claude/skills/macaroonie-guest-design/SKILL.md):
//
//   1. every designer page, device app, kind of device and table of designs is
//      named below, as a guest's or as staff's: a new one fails until it is;
//   2. a new guest design made for two very different brands must not look the
//      same, holds the brand's own colours, and can be read on both;
//   3. scripts/check-brand.mjs, which counts fixed colours in the code.
//
// A design that doesn't start from the brand yet has `later` with the item of
// docs/claude/outstanding/ that says so. That list only gets shorter: once such
// a design does start from the brand, the test says to take `later` off.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { boardFromKit, brandKit, contrast, displayFromKit, hslOf, inkOn, kioskBrandFromKit, kitFromBrand, printFromKit, voucherLookFromKit, PRINT_PAPER } from '../themeKit.js'
import { BOARD_STARTS, startBoard } from '../screenBoards.js'
import { cardColours } from '../loyalty.js'
import { tokenColours } from '../emailDesign.js'
import { guestPageStyle, siteColours } from '../blockStyle.js'
import { pageStyle } from '../menuLayout.js'
import { normaliseDesign } from '../kiosk.js'
import { templateDisplay } from '../customerDisplay.js'
import { cardLook, defaultVoucherLayout, shopInk } from '../voucherLayout.js'
import { DEVICE_KINDS } from '../techBoard.js'
import { OURS, STAFF, fixedColours, isGuests, lowered, rises } from '../../scripts/check-brand.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

// Two groups as Brand & theme saves them: a calm dark green on cream, and a loud orange on near-black.
const BRANDS = [
  { colors: { primary: '#14532d', accent: '#c8a24a', background: '#fbf7ee', surface: '#f1eadb', text: '#22301f', muted: '#5d6b58', border: '#d9d2bf' }, typography: { heading_font: 'Playfair Display', body_font: 'Lora' } },
  { colors: { primary: '#ff6a13', accent: '#33d1ff', background: '#15131a', surface: '#221f29', text: '#f7f4ff', muted: '#a9a3b8', border: '#3a3545' }, typography: { heading_font: 'Montserrat', body_font: 'Inter' } },
].map(theme => ({ theme }))

const MENU = { name: 'Menu', sections: [{ title: 'Mains', items: [{ id: 'a', name: 'Green curry', price_pence: 1250 }] }] }

/**
 * What guests see. `is`: what it is known by (a designer's page, a device app's folder, a kind of device, tables).
 * `start(site)`: a new one for a group, by the function the app itself uses. `words(site, made)`: pairs that have to
 * be readable, [ink, paper, least contrast]. `later`: it doesn't start from the brand yet, and where that is written.
 */
const GUEST = {
  'Signage board': {
    is: ['ScreenDesigner', 'screen_designs'],
    start: site => BOARD_STARTS.map(s => startBoard(s.key, { width: 1920, height: 1080, look: boardFromKit(kitFromBrand(site), {}), menu: MENU })),
    words: (site, made) => made.flatMap(b => [[b.text_color, b.background, 4.5], [b.accent_color, b.background, 3], [b.muted_color, b.background, 3]]),
  },
  'Website page': { is: [], start: site => siteColours(site) },
  'Email': {
    is: ['email_look'],
    start: site => tokenColours(site.theme.colors),
  },
  'Loyalty card': {
    is: [],
    start: site => cardColours({}, site.theme.colors),
    words: (site, c) => [[c.text, c.background, 4.5]],
  },
  'Booking pages (manage, pay a deposit)': {
    is: [],
    start: site => guestPageStyle(site),
    words: (site, s) => [[s.on_primary, s.primary, 4.5], [s.heading, '#ffffff', 4.5]],
  },
  'Printed menu': {
    is: ['MenuDesigner', 'menu_print_designs'],
    start: site => pageStyle(printFromKit(brandKit(site)), {}),
    words: (site, s) => ['--ink', '--plum', '--muted'].map(k => [s[k], PRINT_PAPER, 4.5]),
  },
  'Kiosk design': {
    is: ['KioskDesigner', 'kiosk', 'kiosk_designs', 'kiosk_design_versions'],
    start: site => normaliseDesign({ brand: kioskBrandFromKit(brandKit(site)) }).brand,
    words: (site, { colors: c }) => [[c.text, c.background, 4.5], [c.text, c.surface, 4.5], [c.primary_text, c.primary, 4.5], [c.accent_text, c.accent, 4.5]],
  },
  'Customer display': {
    is: ['DisplayDesigner', 'display', 'display_designs'],
    start: site => displayFromKit(kitFromBrand(site), templateDisplay('tablet')),
    words: (site, d) => [[d.text, d.background, 4.5], [inkOn(d.accent), d.accent, 4.5],
      ...Object.values(d.pages).flatMap(p => p.zones.filter(z => z.background).map(z => [z.colour, z.background, 4.5]))],
  },
  'Gift voucher card': {
    is: ['VoucherDesigner', 'voucher_designs'],
    start: site => defaultVoucherLayout('money', voucherLookFromKit(brandKit(site))),
    words: (site, made) => { const l = cardLook(made); return [[l.ink_color, l.background, 4.5], [l.accent_color, l.background, 4.5], [shopInk(site.theme.colors.primary), site.theme.colors.primary, 4.5]] },
  },
}

/** What only staff see, or paper in black on white. */
const NOT_GUEST = new Set([
  'KitchenDesigner', 'NavDesigner', 'OrderFlowDesigner', 'StoreDesigner', 'TillLayoutDesigner',
  'PrintDesigner', 'print_designs', 'print_design_uses', 'print_design_variations',   // receipts and tickets
  'components', 'kitchen', 'lib', 'screens',                                          // pos/src: the till and kitchen screens
  'hub', 'till',                                                                      // kinds of device
  'kds_designs', 'pos_till_layouts', 'report_layouts',
])

const named = new Set(Object.values(GUEST).flatMap(g => g.is))
const answered = name => named.has(name) || NOT_GUEST.has(name)
const under = dir => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })
const HELP = ': is it a guest\'s or staff\'s? Name it in GUEST (with how a new one starts from the brand) or NOT_GUEST, in shared/test/guest-brand.test.mjs'

test('every designer, device app, kind of device and table of designs is known as a guest\'s or staff\'s', () => {
  const designers = under('admin/src/pages').map(f => f.name.match(/^(\w*Designer)\.jsx$/)?.[1]).filter(Boolean)
  const apps = under('pos/src').filter(f => f.isDirectory()).map(f => f.name)
  const tables = under('migrations').filter(f => f.name.endsWith('.sql'))
    .flatMap(f => [...fs.readFileSync(path.join(ROOT, 'migrations', f.name), 'utf8').matchAll(/CREATE TABLE (?:IF NOT EXISTS )?(\w*(?:design|layout|theme|_look\b)\w*)/gi)].map(m => m[1].toLowerCase()))
  for (const [what, names] of Object.entries({ designers, apps, devices: Object.values(DEVICE_KINDS), tables: [...new Set(tables)] })) {
    assert.ok(names.length > 1, 'found no ' + what)
    for (const n of names) assert.ok(answered(n), n + HELP)
  }
  for (const n of named) assert.ok(!NOT_GUEST.has(n), n + ' is named as both')
})

const coloursIn = made => new Set((JSON.stringify(made).match(/#[0-9a-f]{6}\b/gi) || []).map(c => c.toLowerCase()))
// One of the brand's colours, or a shade of a strong one: on paper a bright orange is printed darker, to be read.
const shadeOf = (a, b) => { const [h1, s1] = hslOf(a), [h2, s2] = hslOf(b); const d = Math.abs(h1 - h2); return s1 > 0.3 && s2 > 0.3 && Math.min(d, 360 - d) < 3 }
const holdsBrand = (made, site) => Object.values(site.theme.colors).some(c => !['#ffffff', '#000000'].includes(c) && [...coloursIn(made)].some(m => m === c || shadeOf(m, c)))

for (const [name, g] of Object.entries(GUEST)) {
  test(name + (g.later ? ' does not start from the brand yet' : ' starts from the brand'), () => {
    const made = BRANDS.map(g.start)
    if (g.later) {
      const items = under('docs/claude/outstanding').map(f => fs.readFileSync(path.join(ROOT, 'docs/claude/outstanding', f.name), 'utf8')).join('\n')
      assert.ok(new RegExp('^\\*\\*' + g.later + '\\.', 'm').test(items), 'item ' + g.later + ' is not in docs/claude/outstanding: is it done? Then give this design its real start and take `later` off')
      assert.deepEqual(made[0], made[1], name + ' starts from the brand now: take its `later` off here, and its line off item ' + g.later)
      return
    }
    assert.notDeepEqual(made[0], made[1], name + ' looks the same for two different brands')
    BRANDS.forEach((site, i) => {
      assert.ok(holdsBrand(made[i], site), name + ' holds none of the brand\'s colours')
      for (const [ink, paper, least] of g.words?.(site, made[i]) || []) assert.ok(contrast(ink, paper) >= least, `${name}: ${ink} on ${paper} can't be read (${contrast(ink, paper).toFixed(1)})`)
    })
  })
}

test('a group with nothing on Brand & theme: no kit, so each design\'s own standard look stands in', () => {
  for (const site of [null, {}, { theme: {} }, { theme: { colors: {}, typography: {} } }, { theme: { colors: { primary: 'red' } } }]) assert.equal(brandKit(site), null, JSON.stringify(site))
  assert.ok(brandKit({ theme: { typography: { heading_font: 'Lora' } } }), 'a font is enough')
  assert.deepEqual(defaultVoucherLayout('money', null), defaultVoucherLayout('money'))
})

test('the count of fixed colours: what is one, and what is not', () => {
  const colours = (src, file) => fixedColours(src, file).map(c => c.colour)
  assert.deepEqual(colours('a { color: #1f2a44; background: #FFF; border: 1px solid #333 }'), ['#1f2a44', '#333'])
  assert.deepEqual(colours("const INK = '#1f2a4480'\nconst paper = '#ffffff'\nconst none = '#000000'"), ['#1f2a4480'])
  assert.deepEqual(colours('box-shadow: 0 0 2px rgba(0, 0, 0, .2); color: rgb(99, 8, 18); fill: hsl(20 50% 40%); stop: hsl(0, 0%, 100%)'), ['rgb(99, 8, 18)', 'hsl(20 50% 40%)'])
  // A number, an address, a character and a comment aren't colours.
  assert.deepEqual(colours('Order #104 is ready &#8217; <a href="/p#add">x</a> <!-- #1f2a44 -->\n/* #1f2a44 */ // #1f2a44'), [])
  // Tailwind's names count in the device apps, where they reach a guest.
  assert.deepEqual(colours('<b className="bg-amber-500 text-primary p-100">', 'pos/src/kiosk/X.jsx'), ['bg-amber-500'])
  assert.deepEqual(colours('<b className="bg-amber-500">', 'admin/src/pages/KioskDesigner.jsx'), [])
})

test('a colour that means something says so, with a reason', () => {
  assert.equal(fixedColours('/* brand-ok: an error is red on every brand */\ncolor: #b91c1c;').length, 0)
  assert.equal(fixedColours('color: #b91c1c; /* brand-ok: an error is red */').length, 0)
  assert.equal(fixedColours('/* brand-ok: */\ncolor: #b91c1c;').length, 1)
})

test('a count may fall and never rise, and a new file starts at none', () => {
  const files = { 'screen/a.js': "x = '#1f2a44'", 'screen/new.js': "y = '#1f2a44'", 'screen/less.js': '' }
  const baseline = { 'screen/a.js': 1, 'screen/less.js': 4, 'screen/gone.js': 2 }
  assert.deepEqual(rises(files, baseline).map(r => [r.file, r.was, r.now]), [['screen/new.js', 0, 1]])
  assert.deepEqual(lowered(files, baseline), { 'screen/a.js': 1 })
})

test('code that may draw for a guest counts until it is named as staff\'s', () => {
  for (const f of ['pos/src/display/X.jsx', 'pos/src/brandnew/App.jsx', 'screen/player.js', 'api/src/views/site/shared/head.eta', 'shared/brandnew.js', 'admin/src/pages/BrandNewDesigner.jsx']) assert.ok(isGuests(f), f)
  for (const f of ['pos/src/kitchen/Kds.jsx', 'pos/src/screens/Till.jsx', 'admin/src/pages/Rota.jsx', 'shared/scene/finishes.js', 'shared/test/guest-brand.test.mjs', 'shared/themeKit.js']) assert.ok(!isGuests(f), f)
  // A name in either list is a file or folder there is.
  for (const f of [...Object.keys(STAFF), ...OURS]) assert.ok(fs.existsSync(path.join(ROOT, f)), f + ' is gone: take it off scripts/check-brand.mjs')
})
