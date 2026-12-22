// The live site shows what the page builder shows (website builder step B1,
// docs/WEBSITE_BUILDER.md): each block's Design tab (step D1) is drawn on
// a wrapper, as the builder draws it; blocks with nothing to show (find us, contact, opening hours,
// reviews) render nothing rather than empty cards or seven days of Closed;
// one id per page; the inline menu's prices in the location's currency,
// with "from" and option prices as online ordering shows them
// (shared/menuBlock.js); each page its own title and canonical link; the
// accent font on extra pages too; the theme's accent font and the hero's own
// fonts (shared/heroBlock.js).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp, getApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { env } from '../src/config/env.js'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'

let ids, owner, filled

const site = { host: 'zqx-site.' + env.PUBLIC_ROOT_DOMAIN }
async function page(url) {
  const app = await getApp()
  const res = await app.inject({ method: 'GET', url, headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, ...site } })
  return { status: res.statusCode, headers: res.headers, body: res.body }
}
const count = (s, re) => (s.match(re) || []).length

before(async () => {
  ids = await resetAndSeed()
  filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  await ok(owner.patch('/api/website/tenant-site', { is_published: true, brand_name: 'Zqx Kitchen' }))
})
after(closeApp)

test('home: the hero\'s gradient is on its wrapper; empty blocks render nothing; one id per page', async () => {
  await ok(owner.patch('/api/website/tenant-site', { home_blocks: [
    { id: 'h1', type: 'hero', data: { design: { bg: { type: 'gradient', from: 'primary', to: 'accent', angle: 135 } }, heading: 'Zqx welcome', ctas: [] } },
    // A group with two locations: its home page has no hours to show.
    { id: 'oh1', type: 'opening_hours', data: { heading: 'Zqx hours' } },
    // Everything hidden and no map: nothing to show.
    { id: 'fu1', type: 'find_us', data: { heading: 'Zqx find us', hide_address: true, hide_phone: true, hide_email: true, directions_html: '<p></p>' } },
    { id: 'rb1', type: 'reviews_band', data: { heading: 'Zqx said', items: [] } },
    { id: 'a1', type: 'text', data: { html: '<p>Zqx one</p>', anchor_id: 'dupe' } },
    { id: 'a2', type: 'text', data: { html: '<p>Zqx two</p>', anchor_id: 'dupe' } },
    { id: 'c1', type: 'contact', data: { heading: '' } },
    { id: 'c2', type: 'contact', data: { heading: '' } },
  ] }))
  await ok(owner.post('/api/website/tenant-site/publish', {}))
  const res = await page('/')
  assert.equal(res.status, 200, res.body.slice(0, 300))
  assert.match(res.body, /Zqx welcome/)
  assert.match(res.body, /class="block hero"[^>]*>/)
  const hero = res.body.slice(res.body.indexOf('class="blk blk-h1"'), res.body.indexOf('Zqx welcome'))
  assert.match(hero, /^class="blk blk-h1" data-type="hero" data-bg="gradient" style="background:linear-gradient\(135deg, var\(--c-primary\), var\(--c-accent\)\);--blk-bg:transparent;"/,
    'the wrapper paints the gradient, as the builder does')
  assert.match(hero, /class="block hero"[^>]*background:var\(--blk-bg, transparent\)/, 'the hero lets its wrapper show')
  assert.match(hero, /color:#fff/, 'white words on a gradient')
  assert.doesNotMatch(res.body, /Zqx hours/, 'no hours: no block')
  assert.doesNotMatch(res.body, />\s*Closed\s*</, 'no seven days of Closed')
  assert.doesNotMatch(res.body, /Zqx find us/, 'nothing to show: no block')
  assert.doesNotMatch(res.body, /Zqx said|No reviews to display/, 'no reviews: no block, no note to the public')
  assert.doesNotMatch(res.body, /id="find-us"|id="hours"/, 'a block that draws nothing holds no anchor')
  assert.match(res.body, /Zqx one/)
  assert.match(res.body, /Zqx two/)
  assert.equal(count(res.body, /id="dupe"/g), 1, 'the first block keeps the id, the copy gets none')
  assert.ok(count(res.body, /id="contact"/g) <= 1, 'never two #contact')
  assert.match(res.body, /<link rel="canonical" href="[^"]*\/"/)
})

test('a pop-up drawn before the page body takes none of the page\'s anchors', async () => {
  await ok(owner.post('/api/website/pages', {
    venue_id: null, slug: 'zqx-pop', title: 'Zqx pop', kind: 'modal', is_published: true,
    blocks: [
      { id: 'pc', type: 'contact', data: { heading: 'Zqx pop contact' } },
      { id: 'pt', type: 'text', data: { html: '<p>Zqx pop text</p>', anchor_id: 'story' } },
    ],
  }))
  await ok(owner.patch('/api/website/tenant-site', { social_links: { instagram: 'https://instagram.com/zqx' }, home_blocks: [
    { id: 'hc', type: 'contact', data: { heading: 'Zqx home contact' } },
    { id: 'ht', type: 'text', data: { html: '<p>Zqx home text</p>', anchor_id: 'story' } },
  ] }))
  await ok(owner.post('/api/website/tenant-site/publish', {}))
  const res = await page('/')
  assert.equal(res.status, 200, res.body.slice(0, 300))
  const main = res.body.slice(res.body.lastIndexOf('</template>'))
  assert.match(main, /Zqx home contact/)
  assert.match(main, /id="contact"/, 'the page\'s own Contact keeps #contact')
  assert.match(main, /id="story"/, 'the page\'s own anchor is kept')
})

test('a tab\'s anchor and a block\'s anchor make one id on the page', async () => {
  await ok(owner.patch('/api/website/tenant-site', { home_blocks: [
    { id: 'tb1', type: 'tabs', data: { tabs: [
      { id: 'tab1', label: 'Zqx lunch', anchor: 'lunch', blocks: [{ id: 'tt1', type: 'text', data: { html: '<p>Zqx lunch menu</p>' } }] },
      { id: 'tab2', label: 'Zqx dinner', anchor: 'Dinner time!', blocks: [] },
    ] } },
    { id: 'tx1', type: 'text', data: { html: '<p>Zqx after tabs</p>', anchor_id: 'lunch' } },
  ] }))
  await ok(owner.post('/api/website/tenant-site/publish', {}))
  const res = await page('/')
  assert.equal(res.status, 200, res.body.slice(0, 300))
  const main = res.body.slice(res.body.lastIndexOf('</template>'))
  assert.match(main, /Zqx lunch menu/)
  assert.equal(count(main, /id="lunch"/g), 1, 'the tab, first on the page, keeps #lunch')
  assert.match(main, /data-anchor="Dinner-time"/, 'a tab\'s anchor made safe as the builder makes it')
})

test('an extra page: its own title and canonical link, and the accent font for its hero', async () => {
  const pg = await ok(owner.post('/api/website/pages', {
    venue_id: null, slug: 'zqx-private', title: 'Private dining', kind: 'page', is_published: true,
    blocks: [{ id: 'ph', type: 'hero', data: { heading_html: 'Book <em>the room</em>', design: { bg: { type: 'colour', colour: 'surface' } }, ctas: [] } }],
  }))
  assert.ok(pg.id)
  await ok(owner.post('/api/website/tenant-site/publish', {}))
  const res = await page('/p/zqx-private')
  assert.equal(res.status, 200, res.body.slice(0, 300))
  assert.match(res.body, /<title>Private dining – Zqx Kitchen<\/title>/)
  assert.match(res.body, /<link rel="canonical" href="[^"]*\/p\/zqx-private"/)
  assert.match(res.body, /og:url"\s+content="[^"]*\/p\/zqx-private"/)
  assert.match(res.body, /family=Caveat/, 'the hero\'s accent words load their font')
})

test('a location page: the menu in the location\'s currency, "from" and option prices, its own title', async () => {
  const V = filled.ids.venue
  await ok(owner.patch('/api/venues/' + V, { currency: 'EUR' }))
  const menuId = filled.ids.menu
  assert.ok(menuId, 'the fixture menu')
  await ok(owner.patch('/api/website/config?venue_id=' + V, { page_blocks: [
    { id: 'mi1', type: 'menu_inline', data: { heading: 'Zqx menu', menu_id: menuId } },
    { id: 'oh2', type: 'opening_hours', data: { heading: 'Zqx open' } },
  ] }))
  await ok(owner.post('/api/website/tenant-site/publish', {}))
  const venues = await ok(owner.get('/api/venues'))
  const slug = venues.find(v => v.id === V).slug
  const res = await page('/locations/' + slug)
  assert.equal(res.status, 200, res.body.slice(0, 300))
  assert.match(res.body, /Zqx menu/)
  assert.doesNotMatch(res.body, /£/, 'no pounds on a euro location')
  // Green Curry: one option, Chicken at 13.50: the price and the option's.
  assert.match(res.body, /€13\.50/)
  // Pad Thai: Small at 0 keeps the dish price (no price beside it), Large is
  // its own price, so the dish shows "from" its cheapest.
  assert.match(res.body, /from €/)
  assert.doesNotMatch(res.body, /€0\.00/, 'an included option shows no price')
  assert.match(res.body, /Zqx open/, 'a location has hours')
  assert.match(res.body, /opacity:\.7;">\([^)<]+\)<\/span>/, 'each sitting with its name')
  assert.match(res.body, new RegExp('<title>Zqx Ware – Zqx Kitchen</title>'))
  assert.match(res.body, new RegExp('<link rel="canonical" href="[^"]*/locations/' + slug + '"'))
})

test('the CTA strip: an icon either side of the heading, a picture beside the text, its own fonts; an empty one draws nothing', async () => {
  await ok(owner.patch('/api/website/tenant-site', { home_blocks: [
    { id: 'ct1', type: 'cta_strip', data: {
      heading: 'Zqx hungry', subheading: 'Zqx line', design: { bg: { type: 'colour', colour: 'surface' } }, align: 'left',
      visual: 'icon', icon: 'star-anise', icon_place: 'sides', icon_size: 'lg',
      heading_font: 'Playfair Display', text_font: '@heading', button_font: 'Caveat', button_caps: true,
      ctas: [{ text: 'Zqx book', link: '#reservations', style: 'primary' }, { text: '', link: '#x' }],
    } },
    { id: 'ct2', type: 'cta_strip', data: {
      heading: 'Zqx picture', visual: 'image', image_url: '/uploads/zqx/room.jpg', image_side: 'left', image_alt: 'Zqx room', ctas: [],
    } },
    { id: 'ct3', type: 'cta_strip', data: { heading: 'Zqx refused', visual: 'image', image_url: 'javascript:alert(1)', ctas: [] } },
    { id: 'ct4', type: 'cta_strip', data: { heading: '', subheading: '', ctas: [{ text: '' }], design: { scheme: 'dark' } } },
  ] }))
  await ok(owner.post('/api/website/tenant-site/publish', { accept_errors: true })) // its buttons go to made-up pages
  const res = await page('/')
  assert.equal(res.status, 200, res.body.slice(0, 300))
  // After the pop-ups' templates, when there are any (an earlier test adds one).
  const main = res.body.slice(Math.max(0, res.body.lastIndexOf('</template>')))
  const strips = main.split('class="block block-cta"').slice(1)
  assert.equal(strips.length, 3, 'the empty strip draws nothing')

  const [icon, picture, refused] = strips
  assert.equal(count(icon, /icon-star-anise\.png/g), 4, 'two icons, each with mask and -webkit-mask')
  assert.match(icon, /scaleX\(-1\)/, 'the right-hand icon faces the heading')
  assert.match(icon, /width:min\(96px, 16%\)/, 'either side: the size chosen, at most a sixth of the row')
  assert.match(icon, /background-color:var\(--c-primary\)/, 'drawn in the brand colour on a light band')
  assert.match(icon, /<h2 style="font-family:&#39;Playfair Display&#39;, serif;[^"]*margin:0;/)
  assert.match(icon, /<p style="font-family:var\(--f-heading\)[^"]*">Zqx line<\/p>/)
  assert.match(icon, /text-transform:uppercase;[^"]*">Zqx book<\/a>/)
  assert.equal(count(icon, /<a href=/g), 1, 'a button with no words is left out')
  assert.match(icon, /justify-content:flex-start/)
  assert.match(main, /family=Playfair\+Display[^"]*family=Caveat|family=Caveat[^"]*family=Playfair\+Display/, 'the strip loads the fonts it picked')
  assert.match(icon, /border-radius:var\(--btn-r, 4px\)/, 'the theme\'s button corners')

  assert.ok(picture.indexOf('<img src="/uploads/zqx/room.jpg" alt="Zqx room"') >= 0, 'the picture with its description')
  assert.ok(picture.indexOf('/uploads/zqx/room.jpg') < picture.indexOf('Zqx picture'), 'a picture on the left comes first')
  assert.match(picture, /max-width:var\(--cw, 1100px\)/)

  assert.match(refused, /Zqx refused/)
  assert.doesNotMatch(refused, /javascript:|<img/, 'a refused address draws no picture')
})

test('columns: the widths, stacking by the block\'s own width and the order on phones, from the shared rule', async () => {
  await ok(owner.patch('/api/website/tenant-site', { home_blocks: [
    { id: 'co1', type: 'columns', data: {
      ratio: '1-3', gap: 'wide', align: 'center', stackOn: 'tablet', design: { bg: { type: 'colour', colour: 'surface' } },
      mobile_order: ['cb', 'zz'],
      columns: [
        { id: 'ca', blocks: [{ id: 'cat', type: 'text', data: { html: '<p>Zqx left</p>' } }] },
        { id: 'cb', blocks: [{ id: 'cbt', type: 'text', data: { html: '<p>Zqx right</p>' } }] },
      ],
    } },
    { id: 'co2', type: 'columns', data: { stackOn: 'never', ratio: '1-2', columns: [{ id: 'x1', blocks: [] }, { id: 'x2', blocks: [] }, { id: 'x3', blocks: [] }] } },
  ] }))
  await ok(owner.post('/api/website/tenant-site/publish', {}))
  const res = await page('/')
  assert.equal(res.status, 200, res.body.slice(0, 300))
  const one = res.body.slice(res.body.indexOf('class="block cols-co1"'), res.body.indexOf('class="block cols-co2"'))
  assert.match(res.body, /<div class="blk blk-co1" data-type="columns" data-bg="colour" style="background:var\(--c-surface\);--blk-bg:transparent;">\s*<section class="block cols-co1"/,
    'the background is the wrapper\'s, from the Design tab')
  assert.match(one, /\.cols-co1\{container-type:inline-size\}\.cols-co1 \.cols-grid\{display:grid;grid-template-columns:minmax\(0, 1fr\) minmax\(0, 3fr\);gap:56px;align-items:center\}/)
  assert.match(one, /@container \(max-width: 900px\)\{\.cols-co1 \.cols-grid\{grid-template-columns:minmax\(0, 1fr\)\}\.cols-co1 \.cols-col-0\{order:1\}\.cols-co1 \.cols-col-1\{order:0\}\}/,
    'stacks at 900 px of the block, the right column first')
  assert.ok(one.indexOf('Zqx left') < one.indexOf('Zqx right'), 'side by side in the row\'s order')
  assert.match(one, /class="cols-col cols-col-0"[\s\S]*Zqx left[\s\S]*class="cols-col cols-col-1"[\s\S]*Zqx right/)
  assert.equal(count(one, /@media/g), 1, 'one window-width rule, for browsers without container queries')
  assert.match(one, /@supports not \(container-type: inline-size\)\{@media \(max-width: 900px\)\{/)
  const two = res.body.slice(res.body.indexOf('class="block cols-co2"'))
  assert.match(two, /grid-template-columns:minmax\(0, 1fr\) minmax\(0, 1fr\) minmax\(0, 1fr\)/, 'a two-column ratio on three columns: equal')
  assert.doesNotMatch(two.slice(0, two.indexOf('</style>')), /@container/, 'never stacks')
})

test('the Design tab on the site: each block\'s wrapper holds its scheme, background, spacing, device and anchor', async () => {
  await ok(owner.patch('/api/website/tenant-site', { home_blocks: [
    { id: 'dz1', type: 'text', data: { html: '<p>Zqx designed</p>', anchor_id: 'zqx-designed',
      design: { scheme: 'dark', space: { top: 4, bottom: 0, mobile: { top: 1 } }, visibility: { devices: ['desktop'] } } } },
    { id: 'dz2', type: 'text', data: { html: '<p>Zqx phones</p>',
      design: { visibility: { devices: ['mobile'] }, bg: { type: 'image', image_url: '/uploads/zqx/bg.jpg', focal: [0.2, 0.7], overlay: { colour: '#000000', opacity: 0.5 } } } } },
    { id: 'dz3', type: 'text', data: { html: '<p>Zqx refused</p>', design: { scheme: 'nope', bg: { type: 'image', image_url: 'javascript:alert(1)' } } } },
    { id: 'dz4', type: 'columns', data: { design: { scheme: 'brand' }, columns: [
      { id: 'dk', blocks: [{ id: 'dz5', type: 'text', data: { html: '<p>Zqx inside</p>' } }] },
    ] } },
  ] }))
  await ok(owner.post('/api/website/tenant-site/publish', {}))
  const res = await page('/')
  assert.equal(res.status, 200, res.body.slice(0, 300))
  const tag = (id) => (res.body.match(new RegExp('<div class="blk blk-' + id + '"[^>]*>')) || [''])[0]

  const one = tag('dz1')
  assert.match(one, /data-type="text" id="zqx-designed" data-bg="scheme" data-hide="mobile"/, 'the anchor is the wrapper\'s; hidden on phones')
  assert.match(one, /--c-bg:#[0-9a-f]{6};--c-surface:#[0-9a-f]{6};[^"]*--c-text:#[0-9a-f]{6};/, 'the scheme\'s colours')
  assert.match(one, /color:var\(--c-text\);background:var\(--c-bg\);--blk-bg:transparent;/)
  assert.match(one, /--blk-pt-d:var\(--boxed-step-4\);--blk-pb-d:0px;--blk-pt-m:var\(--boxed-step-1\);/)
  assert.doesNotMatch(res.body, /class="block-anchor"[^>]*id="zqx-designed"|id="zqx-designed"[^>]*class="block-anchor"/, 'one anchor, on the wrapper')

  const two = tag('dz2')
  assert.match(two, /data-bg="image" data-hide="desktop"/, 'shown on phones only')
  assert.match(two, /background:linear-gradient\(rgba\(0, 0, 0, 0\.5\), rgba\(0, 0, 0, 0\.5\)\), url\(&quot;\/uploads\/zqx\/bg\.jpg&quot;\) 20% 70% \/ cover no-repeat;/,
    'the shade over the picture, at its focal point')

  assert.equal(tag('dz3'), '<div class="blk blk-dz3" data-type="text">', 'an unknown scheme and a refused picture draw nothing')
  assert.doesNotMatch(res.body, /javascript:alert/)

  assert.match(tag('dz4'), /data-bg="scheme"/)
  assert.equal(tag('dz5'), '<div class="blk blk-dz5" data-type="text">', 'a block inside has a wrapper of its own')

  // The page-wide rules: every wrapper resets the variables, so a block
  // inside a designed one starts from the theme; phones take their values.
  assert.match(res.body, /\.blk\{--blk-bg:initial;--blk-pt-d:initial;/)
  assert.match(res.body, /@media \(max-width: 700px\)\{\.blk\{--blk-pt:var\(--blk-pt-m,var\(--blk-pt-d\)\);/)
  assert.match(res.body, /@media \(min-width: 701px\)\{\.blk\[data-hide="desktop"\]\{display:none!important\}\}/)
  assert.match(res.body, /<section class="block" style="padding:var\(--blk-pt, 48px\) 0 var\(--blk-pb, 48px\);">/, 'the text block spaces itself by the variables')
})

test('the theme\'s accent font, Accent as a block font, and the hero\'s own fonts', async () => {
  // Only a font name can be the accent font (a group's own font is one: website-brand-fonts.test.mjs).
  const bad = await owner.patch('/api/website/tenant-site', { theme: { typography: { script_font: 'Comic Sans;}' } } })
  assert.equal(bad.status, 400)
  await ok(owner.patch('/api/website/tenant-site', {
    theme: { typography: { heading_font: 'Inter', body_font: 'Inter', script_font: 'Lora' } },
    home_blocks: [
      { id: 'fh1', type: 'hero', data: { heading_html: 'Zqx fresh <em>daily</em>', heading_font: 'Playfair Display',
        heading_size: 'lg', heading_weight: '600', heading_caps: true, text_font: '@heading', subheading: 'Zqx line',
        button_font: '@script', ctas: [{ text: 'Zqx book', link: 'javascript:alert(1)', style: 'primary' }] } },
      { id: 'fh2', type: 'hero', data: { heading_html: 'Zqx two <em>words</em>', accent_font: 'Caveat', design: { bg: { type: 'colour', colour: 'surface' } } } },
      { id: 'fs1', type: 'scrolling_text', data: { items: ['Zqx scroll'], font_family: '' } },
      { id: 'fd1', type: 'heading', data: { heading: 'Zqx accent heading', font_family: '@script' } },
    ],
  }))
  await ok(owner.post('/api/website/tenant-site/publish', {}))
  const res = await page('/')
  assert.equal(res.status, 200, res.body.slice(0, 300))
  const b = res.body
  const part = (from, to) => b.slice(b.indexOf(from), b.indexOf(to, b.indexOf(from)))

  // The page: the accent font as a variable, how it stands, and loaded.
  assert.match(b, /--f-script:\s+'Lora', serif;/, 'the theme\'s accent font, unescaped in the style element')
  assert.match(b, /--f-script-style: italic;/, 'not a handwriting font: its words lean')
  assert.match(b, /fonts\.googleapis\.com\/css2\?[^"]*family=Lora/, 'the accent font is loaded where a block uses it')

  // The first hero: its own heading font, size, weight and capitals; the
  // accent words in the theme's accent font; the text in the heading font;
  // the buttons in the accent font; a link the site can't use goes nowhere.
  const h1 = part('class="blk blk-fh1"', '</section>')
  assert.match(h1, /<h1 class="hero-heading" style="font-family:'Playfair Display', serif;font-size:clamp\(36px, 6\.5vw, 84px\);font-weight:600;font-style:normal;text-transform:uppercase;/)
  assert.match(h1, /--hero-em-font:var\(--f-script\);--hero-em-style:var\(--f-script-style, normal\);/)
  assert.match(h1, /<p style="font-family:var\(--f-heading\);/, 'the line below in the theme heading font')
  assert.match(h1, /<a href="#" data-btn="" style="[^"]*font-family:var\(--f-script\);/)
  assert.match(b, /<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com\/css2\?family=Playfair\+Display:ital,wght@0,400;[^"]*;1,800&amp;display=swap" \/>\s*<section class="block hero"/, 'the hero loads the font it names, with its italics')
  assert.match(h1, /\.hero-heading em\{font-family:var\(--hero-em-font\);font-style:var\(--hero-em-style\);/)

  // The second: its accent words in Caveat, upright; the theme heading font and weight.
  const h2 = part('class="blk blk-fh2"', '</section>')
  assert.match(h2, /style="font-family:var\(--f-heading\);font-size:clamp\(32px, 5vw, 64px\);font-weight:var\(--fw-heading, 700\);/)
  assert.match(h2, /--hero-em-font:'Caveat', cursive;--hero-em-style:normal;--hero-em-colour:var\(--c-primary\)/)
  assert.match(b, /family=Caveat:wght@/, 'the font the hero names is loaded (Caveat has no italic to ask for)')

  // Scrolling text with no font of its own, and a heading set to Accent.
  assert.match(part('class="blk blk-fs1"', 'Zqx scroll'), /font-family: var\(--f-script\) !important;/)
  assert.match(part('class="blk blk-fd1"', 'Zqx accent heading'), /font-family:var\(--f-script\);/)
})

test('the booking widget\'s fonts: a theme font choice reaches its frame as the font\'s name; Onethai forces no font', async () => {
  await ok(owner.patch('/api/website/tenant-site', {
    theme: { typography: { heading_font: 'Inter', body_font: 'Karla', script_font: 'Lora' } },
    home_blocks: [
      { id: 'rw1', type: 'reservations_widget', data: { font_family: '@script', font_calendar_family: '@body', font_slots_family: 'Poppins' } },
      { id: 'rw2', type: 'reservations_widget', data: { font_family: 'Comic Sans' } },
    ],
  }))
  await ok(owner.post('/api/website/tenant-site/publish', {}))
  let res = await page('/')
  assert.equal(res.status, 200, res.body.slice(0, 300))
  const srcs = [...res.body.matchAll(/<iframe[^>]*src="([^"]*)"/g)].map(m => m[1].replaceAll('&amp;', '&'))
  const w1 = srcs.find(s => s.includes('font=')) || ''
  assert.match(w1, /[?&]font=Lora(&|$)/, 'Accent: the theme\'s accent font by name (the frame has no theme)')
  assert.match(w1, /[?&]calFont=Karla(&|$)/, 'Theme body: the theme\'s body font')
  assert.match(w1, /[?&]slotFont=Poppins(&|$)/, 'a font from the list as it is')
  assert.ok(!srcs.some(s => /@script|@body|Comic/.test(s)), 'no theme key and no font off the list reaches the frame')

  // Onethai: headings take the theme's font or their block's own, as in the builder.
  await ok(owner.patch('/api/website/tenant-site', { template_key: 'onethai',
    home_blocks: [{ id: 'oh1', type: 'heading', data: { heading: 'Zqx own font', font_family: 'Lora' } }] }))
  await ok(owner.post('/api/website/tenant-site/publish', {}))
  res = await page('/')
  assert.equal(res.status, 200)
  assert.ok(!/font-family:\s*'Fraunces', serif !important/.test(res.body), 'no forced Fraunces')
  assert.match(res.body, /section\.block h1, section\.block h2, section\.block h3 \{\s*color: var\(--plum\);/)
  await ok(owner.patch('/api/website/tenant-site', { template_key: 'classic' }))
})
