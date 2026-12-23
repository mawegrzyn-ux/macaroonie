// The website's check before publishing (shared/publishCheck.js, website
// builder step S2): errors (broken links, test pages) and warnings (empty
// data blocks, missing alt text, descriptions, repeated anchors, contrast,
// misspelt name placeholders such as {brnad}), and files no longer stored
// (a version brought back from History, website S3 part 2). Pages inside
// pages (migration 378): links to nested addresses, a moved page's old
// address (moved_link, the header's and footer's links too) and a page
// inside a page that isn't published (parent_draft).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkSite, brokenLink, movedLink, emptyBlock, anchorsOf, eachShownBlock, TEST_PAGE_WORDS, fileAddresses, fileKind, filesWords, MAX_FILE_LOOKUPS } from '../publishCheck.js'
import { siteColours } from '../blockStyle.js'

const COLOURS = siteColours({ theme: { colors: { primary: '#630812', accent: '#f4a7b9', background: '#ffffff', text: '#1a1a1a' } } })
const blk = (id, type, data = {}, extra = {}) => ({ id, type, data, ...extra })
const home = (blocks, extra = {}) => ({
  place: { label: 'Home page', section: 'tenant-page', venue_id: null, page_id: null },
  kind: 'home', path: '/', blocks, ctx: { colours: COLOURS }, venue_slug: null, ...extra,
})
function site({ homeBlocks = [], tenantPages = [], venues = [{ slug: 'soho' }], venuePages = {}, locationBlocks = {}, units, siteDescription = 'A site' } = {}) {
  return {
    units: units || [home(homeBlocks)],
    homeBlocks, tenantPages, venues, venuePages, locationBlocks, siteDescription,
  }
}

test('anchors: the ones blocks ask for and fall back to, tabs too; hidden blocks give none', () => {
  const blocks = [
    blk('a', 'text', { anchor_id: '#Our Menu' }),
    blk('b', 'opening_hours'),
    blk('c', 'tabs', { tabs: [{ id: 't1', label: 'One', anchor: 'one', blocks: [blk('d', 'find_us')] }] }),
    blk('e', 'text', { anchor_id: 'gone' }, { hidden: true }),
  ]
  assert.deepEqual(anchorsOf(blocks).map(a => a.id), ['Our-Menu', 'hours', 'one', 'find-us'])
  const seen = []
  eachShownBlock(blocks, b => seen.push(b.id))
  assert.deepEqual(seen, ['a', 'b', 'c', 'd'])
})

test('links that go nowhere, and the ones the check leaves alone', () => {
  const s = site({
    homeBlocks: [blk('h', 'text', { anchor_id: 'menu' })],
    tenantPages: [
      { slug: 'about', kind: 'page', blocks: [blk('p', 'text', { anchor_id: 'team' })] },
      { slug: 'deal', kind: 'modal', blocks: [blk('m', 'text', { anchor_id: 'terms' })] },
      { slug: 'ordering', kind: 'page', system_key: 'order', blocks: [] },
    ],
    venuePages: { soho: [{ slug: 'events', kind: 'page', blocks: [] }, { slug: 'brunch', kind: 'modal', blocks: [] }] },
    locationBlocks: { soho: [blk('l', 'opening_hours')] },
  })
  const unit = s.units[0]
  const ok = ['https://example.com/x', 'mailto:a@b.c', 'tel:123', '//cdn.example/x', '#', '#menu', '/', '/#menu',
    '/menu', '/menu/dinner', '/locations', '/order', '/p/about', '/p/about#team', '/p/about/', '/#modal/deal', '#modal/deal:terms',
    '/locations/soho', '/locations/soho#hours', '/locations/soho/menu', '/locations/soho/order', '/locations/soho/p/events',
    '/uploads/a.pdf', '/reservations/x', '/v/abc', '/files/menu.pdf', '/sitemap.xml',
    // A pop-up is a page at its address too; one on a location's page is that location's.
    '/p/deal', '/locations/soho/p/brunch', '/locations/soho#modal/brunch']
  for (const href of ok) assert.equal(brokenLink(href, unit, s), null, href)
  const bad = {
    '#nope': /a part of this page called nope, and there isn't one\. .*Link to this block$/,
    '#reservations': /called reservations, and there isn't one\. Add the Booking widget block there, or pick another link$/,
    '/#nope': /the home page/,
    '/p/missing': /isn't on the published site/,
    '/p/about#nope': /that page/,
    '#modal/missing': /pop-up "missing"/,
    '#modal/deal:nope': /that pop-up/,
    '/loyalty': null,
    '/locations/elsewhere': /a venue that isn't on the site/,
    '/locations/soho#nope': /that venue's page/,
    '/locations/soho/p/missing': /isn't on the published site/,
    '/locations/soho/rubbish': /isn't a page on the site/,
    '/p/missing#modal/deal': /isn't on the published site/,
    '/#modal/missing': /pop-up "missing"/,
    '/#modal/brunch': /pop-up "brunch"/,
    '/about-us': /isn't a page on the site/,
  }
  for (const [href, why] of Object.entries(bad)) {
    const got = brokenLink(href, unit, s)
    if (why === null) assert.equal(got, null, href + ' (no loyalty page published: the site still serves the address)')
    else assert.match(got || '', why, href)
  }
})

test('test pages are errors; a page without a description is a warning', () => {
  const units = [
    home([]),
    { place: { label: 'Page "Test page"' }, kind: 'page', title: 'Test page', slug: 'x', description: 'd', blocks: [], ctx: {} },
    { place: { label: 'Page' }, kind: 'page', title: 'Lunch', slug: 'lorem-ipsum', description: 'd', blocks: [], ctx: {} },
    { place: { label: 'Page' }, kind: 'page', title: 'Contest winners', slug: 'contest', description: '', blocks: [], ctx: {} },
    { place: { label: 'Pop-up' }, kind: 'modal', title: 'Temp', slug: 'temp', blocks: [], ctx: {} },
  ]
  const r = checkSite(site({ units }))
  assert.deepEqual(r.errors.map(e => [e.code, e.place.label]), [['test_page', 'Page "Test page"'], ['test_page', 'Page'], ['test_page', 'Pop-up']])
  assert.deepEqual(r.warnings.map(w => w.code), ['no_description'], 'Contest is not a test page; it has no description of its own')
  assert.match(r.warnings[0].text, /Google shows the website's/)
  assert.match(r.errors[0].text, /untick Goes live when you next publish/, 'the tick as the page\'s details name it')
  assert.equal(TEST_PAGE_WORDS.test('Testimonials'), false)
  // The home page with no site description.
  const r2 = checkSite(site({ siteDescription: '' }))
  assert.deepEqual(r2.warnings.map(w => [w.code, w.block_id, w.text]), [['no_description', null, 'has no description for Google: add one under On Google']])
})

test('broken links inside columns and text, with the block named; hidden blocks are skipped', () => {
  const homeBlocks = [
    blk('t', 'text', { html: '<p><a href="/p/missing">x</a> <a href="#menu">y</a></p>' }, { name: 'Intro' }),
    blk('c', 'columns', { columns: [{ id: 'c1', blocks: [blk('b', 'hero', { ctas: [{ text: 'Go', link: '#nowhere' }] })] }] }),
    blk('f', 'faq', { items: [{ q: 'Where?', a: 'See [the map](/locations/nowhere)' }] }),
    blk('x', 'text', { html: '<a href="/nope">z</a>' }, { hidden: true }),
    blk('m', 'text', { anchor_id: 'menu' }),
  ]
  const r = checkSite(site({ homeBlocks }))
  assert.deepEqual(r.errors.map(e => [e.code, e.block_id, e.block_type]),
    [['broken_link', 't', 'text'], ['broken_link', 'b', 'hero'], ['broken_link', 'f', 'faq']])
  assert.equal(r.errors[0].block_name, 'Intro')
  assert.match(r.errors[0].text, /^has a link that goes to \/p\/missing/)
})

test('warnings: repeated anchors, empty data blocks, alt text, contrast', () => {
  const homeBlocks = [
    blk('a', 'text', { anchor_id: 'menu' }),
    blk('b', 'heading', { anchor_id: 'menu' }),
    blk('h', 'opening_hours'),
    blk('i', 'image', { url: '/uploads/a.jpg' }),
    blk('j', 'image', { url: '/uploads/b.jpg' }),
    blk('k', 'image', {}),
    blk('g', 'gallery'),
    blk('m', 'menu_inline', { menu_id: 'gone' }),
    blk('d', 'text', { design: { colours: { text: '#dddddd' } } }),
    blk('e', 'text', { design: { colours: { button: { bg: '#ffff00', fg: '#ffffff' } } } }),
    blk('ok', 'text', { design: { scheme: 'dark' } }),
  ]
  const ctx = {
    colours: COLOURS, opening_hours: [], media_alt: { '/uploads/b.jpg': 'A plate' },
    gallery_items_by_block: { g: [{ alt_text: '' }, { alt_text: 'x' }, {}] }, menus_by_id: {},
  }
  const r = checkSite(site({ units: [home(homeBlocks, { ctx })], homeBlocks }))
  assert.deepEqual(r.errors, [])
  const got = r.warnings.map(w => [w.code, w.block_id])
  assert.deepEqual(got, [
    ['duplicate_anchor', 'b'],
    ['empty_block', 'h'],
    ['missing_alt', 'i'],
    ['empty_block', 'k'],
    ['missing_alt', 'g'],
    ['empty_block', 'm'],
    ['contrast', 'd'],
    ['contrast', 'e'],
  ])
  assert.match(r.warnings.find(w => w.block_id === 'g').text, /has 2 pictures with no words for guests who can't see them/)
  assert.match(r.warnings.find(w => w.block_id === 'i').text, /fill in What the picture shows/)
  assert.match(r.warnings.find(w => w.block_id === 'b').text, /the same name for links, menu,/)
  assert.match(r.warnings.find(w => w.block_id === 'h').text, /only on a venue's page/)
  assert.match(r.warnings.find(w => w.block_id === 'e').text, /button words that are hard to read \(1\.\d to 1, aim for 4\.5/)
})

test('empty data blocks, by the rule each partial draws with', () => {
  assert.equal(emptyBlock(blk('h', 'opening_hours'), { opening_hours: [{ day: 1 }] }), null)
  assert.match(emptyBlock(blk('h', 'opening_hours'), { venue_slug: 'soho' }), /set them on the Booking hours page/)
  assert.equal(emptyBlock(blk('f', 'find_us'), { config: { phone: '123' } }), null)
  assert.match(emptyBlock(blk('f', 'find_us', { hide_phone: true }), { config: { phone: '123' } }), /no address or map/)
  assert.match(emptyBlock(blk('c', 'contact'), { config: {} }), /no phone, email or social/)
  assert.match(emptyBlock(blk('m', 'menu_inline'), {}), /no menu picked/)
  assert.equal(emptyBlock(blk('m', 'menu_inline', { menu_id: 'x' }), { menus_by_id: { x: {} } }), null)
  assert.equal(emptyBlock(blk('r', 'reviews_band', { items: [{ text: 'Good' }] }), {}), null)
  assert.match(emptyBlock(blk('r', 'reviews_band', { source: 'db', items: [{ text: 'Good' }] }), {}), /no reviews/)
  assert.equal(emptyBlock(blk('s', 'cta_strip', {}), {}), null, 'a new banner with buttons draws its starter words')
  assert.match(emptyBlock(blk('s', 'cta_strip', { heading: '', subheading: '', ctas: [{ text: '' }] }), {}), /no heading, text or button words/)
  assert.equal(emptyBlock(blk('t', 'text', {}), {}), null)
})

test('a misspelt name placeholder: the footer\'s (c) line, a legal page\'s HTML and block text; other pages are left alone', () => {
  const legal = (slug, extra) => ({
    place: { label: 'Page: ' + slug, section: 'tenant-pages', venue_id: null, page_id: 'p-' + slug },
    kind: 'page', path: '/p/' + slug, slug, title: slug, blocks: [], ctx: { colours: COLOURS }, venue_slug: null, ...extra,
  })
  const s = site({
    homeBlocks: [blk('f1', 'footer', { copyright_text: '© {year} {brnad}' })],
    units: [
      home([blk('f1', 'footer', { copyright_text: '© {year} {brnad}' }), blk('f2', 'footer', { copyright_text: '© {year} {legal_name}' })]),
      legal('privacy', { content: '<p>{legal_nme} keeps your data.</p>' }),
      legal('terms', { content: '<p>{Legal Name} is ignored here: the page has blocks.</p>', blocks: [blk('t1', 'text', { html: '<p>{Brand} sells vouchers.</p>' })] }),
      legal('house-rules', { is_legal: true, content: '<p>{brand} and {legal_name} are fine.</p>' }),
      legal('about', { content: '<p>{brnad} is not checked on an ordinary page.</p>', blocks: [blk('a1', 'text', { html: '<p>{brnad}</p>' })] }),
    ],
  })
  s.footer = { copyright_text: '{year} {legal-name} {venue}' }
  const found = checkSite(s).warnings.filter(w => w.code === 'name_placeholder')
  assert.deepEqual(found.map(w => [w.place.label, w.block_id]), [
    ['Footer', null], ['Home page', 'f1'], ['Page: privacy', null], ['Page: terms', 't1'],
  ])
  assert.match(found[0].text, /\{legal-name\}/)
  assert.doesNotMatch(found[0].text, /\{venue\}/, 'a word that is no name is left alone')
  assert.match(found[1].text, /\{brnad\}.*\{brand\}, \{legal_name\} or \{year\}/)
  assert.match(found[2].text, /\{legal_nme\}.*\{brand\} or \{legal_name\}/)
  assert.match(found[3].text, /\{Brand\}/)
  assert.ok(!checkSite(s).errors.some(e => e.code === 'name_placeholder'), 'warnings only')
})

test('file addresses: uploads and web addresses in data, HTML and whole copies, once each, capped', () => {
  const value = {
    logo: '/uploads/t1/logo.png',
    blocks: [
      blk('a', 'image', { url: 'https://cdn.example.com/a.jpg?w=200' }),
      blk('b', 'text', { html: '<p><img src="/uploads/t1/pic.webp"> see /uploads/t1/menu.pdf.</p>' }),
      blk('c', 'image', { url: '/uploads/t1/logo.png' }),
    ],
    note: 'no address here',
  }
  assert.deepEqual(fileAddresses(value), [
    '/uploads/t1/logo.png', 'https://cdn.example.com/a.jpg?w=200', '/uploads/t1/pic.webp', '/uploads/t1/menu.pdf',
  ], 'in order, once each, a sentence\'s full stop left off')
  assert.deepEqual(fileAddresses(null), [])
  const many = Array.from({ length: MAX_FILE_LOOKUPS + 50 }, (_, i) => '/uploads/t1/p' + i + '.png')
  assert.equal(fileAddresses(many).length, MAX_FILE_LOOKUPS, 'at most MAX_FILE_LOOKUPS')
})

test('file kinds and the words for missing files', () => {
  assert.equal(fileKind('/uploads/a.JPG'), 'picture')
  assert.equal(fileKind('https://x.example/b.pdf?dl=1'), 'pdf')
  assert.equal(fileKind('/uploads/c.mp4'), 'file')
  assert.equal(fileKind(null), 'file')
  assert.equal(filesWords(['/uploads/a.png']), '1 picture')
  assert.equal(filesWords(['/uploads/a.png', '/uploads/b.svg', '/uploads/c.pdf']), '2 pictures and 1 PDF')
  assert.equal(filesWords(['/uploads/c.pdf', '/uploads/d.pdf', '/uploads/e.mov']), '2 PDFs and 1 file')
  assert.equal(filesWords([]), '')
})

test('files no longer stored: a warning on the block or page that shows them, the rest on the home page; never an error', () => {
  const gonePic = '/uploads/t1/gone.png'
  const goneDoc = '/uploads/t1/gone.pdf'
  const goneLogo = '/uploads/t1/old-logo.png'
  const homeBlocks = [blk('img', 'image', { url: gonePic, alt: 'Gone' }), blk('ok', 'image', { url: '/uploads/t1/here.png', alt: 'Here' })]
  const page = {
    place: { label: 'Menu', section: 'tenant-page', venue_id: null, page_id: 'p1' },
    kind: 'page', path: '/p/menu', title: 'Menu', slug: 'menu', blocks: [], meta_description: 'Menu',
    content: '<p><a href="' + goneDoc + '">Download</a></p>', og_image_url: null, ctx: { colours: COLOURS },
  }
  const r = checkSite({ ...site({ units: [home(homeBlocks), page], homeBlocks }), missingFiles: [gonePic, goneDoc, goneLogo, gonePic] })
  assert.equal(r.errors.filter(e => e.code === 'missing_file').length, 0, 'never an error')
  const missing = r.warnings.filter(w => w.code === 'missing_file')
  assert.equal(missing.length, 3, JSON.stringify(missing))
  const onBlock = missing.find(w => w.block_id === 'img')
  assert.ok(onBlock, 'named on the block that shows it')
  assert.match(onBlock.text, /uses 1 picture no longer stored/)
  assert.match(onBlock.text, /it shows blank\. Pick it again/)
  const onPage = missing.find(w => w.place.page_id === 'p1')
  assert.match(onPage.text, /1 PDF no longer stored .* in its text or sharing picture/)
  const rest = missing.find(w => !w.block_id && w.place.label === 'Home page')
  assert.match(rest.text, /1 picture .* in the site's look \(logo, browser icon, sharing picture or background\)/, 'the logo: on the home page')
  assert.ok(!missing.some(w => w.block_id === 'ok'), 'a file still stored is not named')

  const none = checkSite(site({ homeBlocks, units: [home(homeBlocks)] }))
  assert.equal(none.warnings.filter(w => w.code === 'missing_file').length, 0, 'no missingFiles given: nothing looked up, nothing said')
})

// A small tree: menus > lunch > kids at the top level; about at the top; a
// location's events > brunch. drinks moved inside menus (it was /p/drinks).
const TREE = {
  tenantPages: [
    { id: 'menus', slug: 'menus', path: 'menus', kind: 'page', blocks: [blk('mh', 'text', { anchor_id: 'today' })] },
    { id: 'lunch', slug: 'lunch', path: 'menus/lunch', parent_id: 'menus', kind: 'page', blocks: [blk('lh', 'text', { anchor_id: 'set' })] },
    { id: 'kids', slug: 'kids', path: 'menus/lunch/kids', parent_id: 'lunch', kind: 'page', blocks: [] },
    { id: 'drinks', slug: 'drinks', path: 'menus/drinks', parent_id: 'menus', kind: 'page', blocks: [] },
    { id: 'about', slug: 'about', path: 'about', kind: 'page', blocks: [] },
    { id: 'deal', slug: 'deal', path: 'deal', kind: 'modal', blocks: [] },
    { id: 'ord', slug: 'order', path: 'order', kind: 'page', system_key: 'order', blocks: [] },
  ],
  venuePages: {
    soho: [
      { id: 'ev', slug: 'events', path: 'events', kind: 'page', blocks: [] },
      { id: 'br', slug: 'brunch', path: 'events/brunch', parent_id: 'ev', kind: 'page', blocks: [] },
    ],
  },
}

test('links to pages inside pages: at their path; an old address forwards (not broken, but a warning); 4 parts or an unknown page are broken', () => {
  const s = site(TREE)
  const unit = s.units[0]
  const ok = ['/p/menus', '/p/menus/lunch', '/p/menus/lunch/', '/p/menus/lunch#set', '/p/menus/lunch/kids', '/p/menus/drinks',
    '/locations/soho/p/events/brunch', '/p/menus/lunch?x=1', '/p/deal']
  for (const href of ok) {
    assert.equal(brokenLink(href, unit, s), null, href)
    assert.equal(movedLink(href, unit, s), null, href + ' is at its own address')
  }
  const moved = {
    '/p/drinks': '/p/menus/drinks',
    '/p/lunch': '/p/menus/lunch',
    '/p/lunch#set': '/p/menus/lunch',
    '/p/about/lunch': '/p/menus/lunch',
    '/p/menus/kids': '/p/menus/lunch/kids',
    '/locations/soho/p/brunch': '/locations/soho/p/events/brunch',
  }
  for (const [href, now] of Object.entries(moved)) {
    assert.equal(brokenLink(href, unit, s), null, href + ' forwards, so it is not broken')
    assert.equal(movedLink(href, unit, s), now, href)
  }
  assert.match(brokenLink('/p/lunch#nope', unit, s) || '', /a part of that page called nope, and there isn't one/, 'the anchor is looked for on the page it forwards to')
  const bad = ['/p/menus/lunch/kids/more', '/p/menus/nothing', '/p/Menus', '/p/menus%2Flunch', '/p/menus//lunch', '/locations/soho/p/events/nothing']
  for (const href of bad) assert.match(brokenLink(href, unit, s) || '', /isn't on the published site/, href)
  assert.match(brokenLink('/p/order', unit, s) || '', /isn't on the published site/, 'a built-in page\'s slug under /p/ as before')
  assert.equal(movedLink('/p/menus/order', unit, s), null, 'nor forwards to a built-in page')
  for (const href of ['https://example.com/p/lunch', '#modal/deal', '//cdn/p/lunch', '/menu']) assert.equal(movedLink(href, unit, s), null, href)
})

test('the check: a moved page\'s old address is a warning on the block, and on the header and footer; never an error', () => {
  const blocks = [blk('t', 'text', { html: '<p><a href="/p/drinks?from=home">Drinks</a> <a href="/p/menus/lunch">Lunch</a></p>' })]
  const s = { ...site({ ...TREE, homeBlocks: blocks, units: [home(blocks)] }),
    header: { links: [{ label: 'Kids', url: '/p/kids' }, { label: 'About', url: '/p/about' }], cta: { text: 'Book', url: '/p/lunch' } },
    footer: { columns: [{ items: [{ label: 'Brunch', url: '/locations/soho/p/brunch' }] }], copyright_text: '{year}' },
  }
  const r = checkSite(s)
  assert.deepEqual(r.errors.filter(e => e.code === 'broken_link'), [])
  const moved = r.warnings.filter(w => w.code === 'moved_link')
  assert.deepEqual(moved.map(w => [w.place.section, w.block_id, w.block_type]).sort(), [
    ['tenant-footer', null, 'footer'], ['tenant-header', null, 'header'], ['tenant-header', null, 'header'], ['tenant-page', 't', 'text'],
  ])
  assert.equal(moved.find(w => w.block_id === 't').text,
    'has a link that goes to /p/drinks, which now lives at /p/menus/drinks: the old address forwards there, but change the link')
  assert.ok(moved.some(w => w.place.label === 'Header' && /goes to \/p\/kids, which now lives at \/p\/menus\/lunch\/kids/.test(w.text)))
  assert.ok(moved.some(w => w.place.label === 'Footer' && /\/locations\/soho\/p\/events\/brunch/.test(w.text)))
  const none = checkSite({ ...site({ ...TREE, homeBlocks: [], units: [home([])] }), header: { links: [{ url: '/p/missing' }] } })
  assert.deepEqual([...none.errors, ...none.warnings].filter(x => x.place.section === 'tenant-header'), [], 'the header\'s broken links are not looked for')
})

test('a published page inside a page that isn\'t published: a warning naming the page and its address', () => {
  const unit = (id, parent_id, path, extra = {}) => ({
    place: { label: 'Page "' + id + '"', section: 'tenant-pages', venue_id: null, page_id: id },
    kind: 'page', title: id, slug: id, description: 'd', path, parent_id, blocks: [], ctx: { colours: COLOURS }, venue_slug: null, ...extra,
  })
  const live = [
    { id: 'menus', slug: 'menus', path: 'menus', kind: 'page', blocks: [] },
    { id: 'lunch', slug: 'lunch', path: 'menus/lunch', parent_id: 'menus', kind: 'page', blocks: [] },
    { id: 'wine', slug: 'wine', path: 'drinks/wine', parent_id: 'drinks', kind: 'page', blocks: [] },
    { id: 'gin', slug: 'gin', path: 'bar/gin', parent_id: 'bar', kind: 'page', blocks: [] },
  ]
  const s = {
    ...site({
      tenantPages: live,
      venuePages: { soho: [{ id: 'kids', slug: 'kids', path: 'events/kids', parent_id: 'ev', kind: 'page', blocks: [] }] },
      units: [
        home([]), unit('menus', null, '/p/menus'), unit('lunch', 'menus', '/p/menus/lunch'), unit('wine', 'drinks', '/p/drinks/wine'),
        unit('gin', 'bar', '/p/bar/gin'),
        unit('kids', 'ev', '/locations/soho/p/events/kids', { venue_slug: 'soho', place: { label: 'Soho: page "kids"', section: 'pages', venue_id: 'v', page_id: 'kids' } }),
      ],
    }),
    tenantDrafts: [{ id: 'drinks', slug: 'drinks', path: 'drinks', title: 'Drinks', kind: 'page' }],
    venueDrafts: { soho: [{ id: 'ev', slug: 'events', path: 'events', title: 'Events', kind: 'page' }] },
  }
  const found = checkSite(s).warnings.filter(w => w.code === 'parent_draft')
  assert.deepEqual(found.map(w => w.place.page_id).sort(), ['gin', 'kids', 'wine'], 'lunch sits inside a published page')
  assert.equal(found.find(w => w.place.page_id === 'wine').text,
    'lives inside "Drinks", which isn\'t published: /p/drinks shows Page not found while this page is live')
  assert.match(found.find(w => w.place.page_id === 'kids').text, /inside "Events", .*\/locations\/soho\/p\/events shows Page not found/)
  assert.equal(found.find(w => w.place.page_id === 'gin').text,
    'lives inside a page that isn\'t published: /p/bar shows Page not found while this page is live', 'a copy holds no drafts: the address from its own')
  assert.ok(!checkSite(s).errors.some(e => e.code === 'parent_draft'), 'a warning only')
})
