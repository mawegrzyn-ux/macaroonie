// shared/test/pageAssist.test.mjs: Pepper in the page editor, the rule
// (shared/pageAssist.js): what goes into the page and what is left out.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  pageView, applyPageAnswer, htmlToText, textToHtml, richFixed, catalogueText, designSettings,
  ANSWER_SCHEMA, ADDABLE_TYPES, PAGE_FIELDS,
} from '../pageAssist.js'
import { newBlockOf } from '../blockDefaults.js'
import { claimWords } from '../pepperAssist.js'

let n = 0
const newId = () => 'new-' + (++n)
const block = (type, data = {}, extra = {}) => {
  const b = newBlockOf(type, newId)
  return { ...b, id: extra.id || b.id, data: { ...b.data, ...data }, ...extra }
}

const CTX = {
  page: { name: 'Home', kind: 'home', path: '/' },
  brand: 'Thai Garden',
  locations: [{ name: 'Soho', address: '12 Dean Street, London', phone: '020 7946 0123', email: 'soho@thaigarden.example' }],
  pictures: [
    { url: '/uploads/t/media/a.jpg', filename: 'curry.jpg', alt: 'A green curry', width: 1600, height: 900 },
    { url: '/uploads/t/media/b.jpg', filename: 'room.jpg', alt: '', width: 1200, height: 1200 },
  ],
  menus: [{ id: 'menu-1', name: 'Dinner' }],
  paths: ['/menu', '/order', '/p/about'],
  modals: ['allergy-info'],
  colours: { primary: '#630812', accent: '#f4a7b9', background: '#ffffff', surface: '#f9f6f1', text: '#1a1a1a', muted: '#666666', border: '#e5e7eb' },
}

function page() {
  return [
    block('header', {}, { id: 'h' }),
    block('hero', { heading: 'Welcome' }, { id: 'hero' }),
    block('text', { html: '<p>We cook fresh every day.</p>' }, { id: 'txt' }),
    block('columns', {}, { id: 'cols' }),
    block('footer', {}, { id: 'f' }),
  ]
}

function run(blocks, ops, { ctx = {}, brief = 'Make the page better', say = '' } = {}) {
  const v = pageView(blocks, { ...CTX, ...ctx })
  assert.ok(!v.error, 'view: ' + v.error)
  const out = applyPageAnswer(blocks, { say, ops }, v.input, { brief, claims: claimWords(), newId })
  return { ...out, view: v }
}
const op = (o) => ({ do: 'set', ref: '', type: '', after: '', into: '', slot: 0, fields: [], style: [], ...o })
const field = (name, text = '', items = []) => ({ name, text, items })
const refOf = (view, id) => [...view.input.refs.entries()].find(([, v]) => v === id)[0]
const top = blocks => blocks.map(b => b.type)

test('rich text reads and writes paragraphs, headings, lists, bold and links', () => {
  const html = '<h2>Our food</h2><p style="text-align: center">Fresh <strong>every</strong> day.<br>Open late.</p><ul><li><p>Curry</p></li><li><p>Noodles</p></li></ul><p>See <a href="/menu">the menu</a> &amp; more</p>'
  const text = htmlToText(html)
  assert.equal(text, '## Our food\n\nFresh **every** day.\nOpen late.\n\n- Curry\n- Noodles\n\nSee [the menu](/menu) & more')
  const back = textToHtml(text, { link: u => (u === '/menu' ? '/menu' : null), align: 'center' })
  assert.equal(back, '<h2 style="text-align: center">Our food</h2><p style="text-align: center">Fresh <strong>every</strong> day.<br>Open late.</p><ul><li><p>Curry</p></li><li><p>Noodles</p></li></ul><p style="text-align: center">See <a href="/menu">the menu</a> &amp; more</p>')
  // A link refused keeps its words; markup is written as text.
  assert.equal(textToHtml('Go [here](https://evil.example) <script>x</script>', { link: () => null }), '<p>Go here &lt;script&gt;x&lt;/script&gt;</p>')
  assert.equal(textToHtml('1. One\n2. Two'), '<ol><li><p>One</p></li><li><p>Two</p></li></ol>')
})

test('rich text with formatting Pepper can\'t keep is fixed; alignment is not', () => {
  assert.equal(richFixed('<p style="text-align: center">Hi</p>'), false)
  assert.equal(richFixed('<p>Hi <u>there</u></p>'), true)
  assert.equal(richFixed('<p><img src="/x.jpg"></p>'), true)
  assert.equal(richFixed('<p style="color: red">Hi</p>'), true)
  assert.equal(richFixed('<blockquote>Hi</blockquote>'), true)
})

test('the catalogue names every type and setting, and the answer schema is strict', () => {
  const text = catalogueText()
  for (const t of ADDABLE_TYPES) assert.ok(text.includes('- ' + t + ':'), t)
  assert.ok(text.includes('- header: ') && text.includes('Added: no'))
  assert.ok(text.includes('background_picture'))
  const opSchema = ANSWER_SCHEMA.properties.ops.items
  assert.equal(opSchema.additionalProperties, false)
  assert.deepEqual(opSchema.required, Object.keys(opSchema.properties))
  assert.ok(!ADDABLE_TYPES.includes('header') && !ADDABLE_TYPES.includes('online_ordering') && !ADDABLE_TYPES.includes('dish_list'))
  for (const t of ADDABLE_TYPES) assert.ok(PAGE_FIELDS[t], t)
})

test('the page as the model reads it: refs, places, locks, pictures by ref, no ids', () => {
  const blocks = page()
  blocks[3].data.columns[1].blocks.push(block('image', { url: '/uploads/t/media/a.jpg' }, { id: 'img', locked: true }))
  blocks[1].data.design = { bg: { type: 'image', image_url: '/uploads/t/media/b.jpg', focal: [0.5, 0.5] } }
  const v = pageView(blocks, CTX)
  const img = v.data.blocks.find(b => b.type === 'image')
  assert.equal(img.inside, refOf(v, 'cols'))
  assert.equal(img.slot, 2)
  assert.equal(img.locked, true)
  assert.equal(img.fields.url, 'm1')
  assert.equal(v.data.blocks.find(b => b.type === 'hero').style.background_picture, 'm2')
  assert.equal(v.data.blocks.find(b => b.type === 'columns').slots, 2)
  assert.equal(v.data.blocks.find(b => b.type === 'text').fields.html, 'We cook fresh every day.')
  const sent = JSON.stringify(v.data)
  for (const id of ['txt', 'cols', 'img', 'menu-1']) assert.ok(!sent.includes('"' + id + '"'), id)
  assert.ok(!sent.includes('/uploads/'))
  assert.deepEqual(v.data.menus, [{ ref: 'u1', name: 'Dinner' }])
  assert.ok(v.data.links.includes('/p/about') && v.data.links.includes('#modal/allergy-info'))
  assert.equal(pageView(blocks, { ...CTX, scope: 'block', blockId: 'nope' }).error, 'block')
})

test('adding blocks: placed after the header or before the footer, filled and styled', () => {
  const blocks = page()
  const r = run(blocks, [
    op({ do: 'add', ref: 'n1', type: 'heading', after: 'start', fields: [field('heading', 'Fresh Thai food'), field('level', 'h1')], style: [{ name: 'space_above', value: '4' }] }),
    op({ do: 'add', ref: 'n2', type: 'opening_hours', fields: [field('heading', 'When we are open')] }),
    op({ do: 'add', ref: 'n3', type: 'reviews_band' }),
  ])
  assert.ok(!r.error, r.error)
  assert.deepEqual(top(r.blocks), ['header', 'heading', 'hero', 'text', 'columns', 'opening_hours', 'reviews_band', 'footer'])
  const h = r.blocks[1]
  assert.equal(h.data.heading, 'Fresh Thai food')
  assert.equal(h.data.level, 'h1')
  assert.deepEqual(h.data.design.space, { top: 4 })
  assert.equal(r.blocks[6].data.source, 'db', 'a reviews band Pepper adds shows real reviews only')
  assert.deepEqual(r.blocks[6].data.items, [])
  assert.deepEqual(r.changed.map(c => c.what), ['added', 'added', 'added'])
  assert.equal(blocks.length, 5, 'the draft sent is never changed')
})

test('a container added in the answer takes blocks; containers never nest', () => {
  const r = run(page(), [
    op({ do: 'add', ref: 'n1', type: 'columns', after: refOfPage('txt'), fields: [field('count', '3'), field('ratio', '1-2-1')] }),
    op({ do: 'add', ref: 'n2', type: 'image', into: 'n1', slot: 2, fields: [field('url', 'm1')] }),
    op({ do: 'add', ref: 'n3', type: 'tabs', into: 'n1', slot: 1 }),
  ])
  const cols = r.blocks.find(b => b.type === 'columns' && b.data.columns.length === 3)
  assert.ok(cols)
  assert.equal(cols.data.ratio, '1-2-1')
  assert.equal(cols.data.columns[1].blocks[0].type, 'image')
  assert.equal(cols.data.columns[1].blocks[0].data.url, '/uploads/t/media/a.jpg')
  assert.equal(cols.data.columns[1].blocks[0].data.alt, 'A green curry', 'the library\'s alt text fills an empty one')
  assert.ok(r.notes.some(t => /can't go inside another one/.test(t)))
  assert.equal(new Set(cols.data.columns.map(c => c.id)).size, 3)
})

function refOfPage(id) {
  const v = pageView(page(), CTX)
  return refOf(v, id)
}

test('moving and removing; the header and footer stay', () => {
  const v = pageView(page(), CTX)
  const r = run(page(), [
    op({ do: 'move', ref: refOf(v, 'txt'), after: 'start' }),
    op({ do: 'remove', ref: refOf(v, 'cols') }),
    op({ do: 'remove', ref: refOf(v, 'f') }),
    op({ do: 'move', ref: refOf(v, 'h'), after: refOf(v, 'hero') }),
  ])
  assert.deepEqual(top(r.blocks), ['header', 'text', 'hero', 'footer'])
  assert.deepEqual(r.changed.map(c => [c.block, c.what]), [['txt', 'moved'], ['cols', 'removed']])
  assert.ok(r.notes.some(t => /footer stays where it is/.test(t)))
})

test('locked blocks are never changed, moved, removed or put into', () => {
  const blocks = page()
  blocks[1].locked = true
  blocks[3].locked = true
  const v = pageView(blocks, CTX)
  const r = applyPageAnswer(blocks, { say: '', ops: [
    op({ do: 'set', ref: refOf(v, 'hero'), fields: [field('heading', 'New')] }),
    op({ do: 'remove', ref: refOf(v, 'hero') }),
    op({ do: 'add', type: 'heading', into: refOf(v, 'cols'), slot: 1 }),
    op({ do: 'set', ref: refOf(v, 'txt'), fields: [field('html', 'Fresh food daily.')] }),
  ] }, v.input, { brief: 'x', newId })
  assert.equal(r.blocks[1].data.heading, 'Welcome')
  assert.equal(r.blocks[3].data.columns[0].blocks.length, 0)
  assert.equal(r.blocks[2].data.html, '<p>Fresh food daily.</p>')
  assert.ok(r.notes.filter(t => /locked/.test(t)).length >= 2)
})

test('words with a fact not on the page or in the brief keep their own; known ones go in', () => {
  const v = pageView(page(), CTX)
  const hero = refOf(v, 'hero')
  let r = run(page(), [op({ ref: hero, fields: [field('subheading', 'Call 020 7000 1111 to book')] })])
  assert.equal(r.error, 'nothing')
  assert.ok(r.notes[0].includes('kept its own words') && r.notes[0].includes('0207000'))
  r = run(page(), [op({ ref: hero, fields: [field('subheading', 'Call 020 7946 0123 to book, or 10% off online')] })], { brief: 'mention 10% off' })
  assert.equal(r.blocks[1].data.subheading, 'Call 020 7946 0123 to book, or 10% off online')
  r = run(page(), [op({ ref: hero, fields: [field('subheading', 'Main courses from £12.50')] })])
  assert.equal(r.error, 'nothing')
})

test('an allergen or diet claim goes in only when the box or the brief holds it', () => {
  const v = pageView(page(), CTX)
  const txt = refOf(v, 'txt')
  let r = run(page(), [op({ ref: txt, fields: [field('html', 'Every dish is gluten-free.')] })])
  assert.equal(r.error, 'nothing')
  assert.ok(/gluten-free/.test(r.notes[0]))
  r = run(page(), [op({ ref: txt, fields: [field('html', 'Every dish is gluten-free.')] })], { brief: 'say we are gluten free' })
  assert.equal(r.blocks[2].data.html, '<p>Every dish is gluten-free.</p>')
})

test('buttons and links: a page, an anchor (also of a block added now), a pop-up, a known address', () => {
  const v = pageView(page(), CTX)
  const hero = refOf(v, 'hero')
  const good = [
    { title: 'Book a table', link: '#reservations', style: 'primary', text: '' },
    { title: 'Our story', link: '/p/about', style: 'secondary', text: '' },
    { title: 'Allergies', link: '#modal/allergy-info', style: 'primary', text: '' },
  ]
  const r = run(page(), [op({ do: 'add', type: 'reservations_widget' }), op({ ref: hero, fields: [field('ctas', '', good)] })])
  assert.deepEqual(r.blocks[1].data.ctas, [
    { text: 'Book a table', link: '#reservations', style: 'primary' },
    { text: 'Our story', link: '/p/about', style: 'secondary' },
    { text: 'Allergies', link: '#modal/allergy-info', style: 'primary' },
  ])
  // One button that goes nowhere: the buttons stay as they were, none lost.
  const bad = run(page(), [op({ do: 'add', type: 'reservations_widget' }),
    op({ ref: hero, fields: [field('ctas', '', [...good.slice(0, 2), { title: 'Elsewhere', link: 'https://elsewhere.example', style: 'primary', text: '' }])] })])
  assert.deepEqual(bad.blocks[1].data.ctas, page()[1].data.ctas)
  assert.ok(bad.notes.some(t => t.includes('left as they were: the button "Elsewhere" goes nowhere on your site')))
  // A web address only by its own host: a known phone number inside another address doesn't let it in.
  const phone = run(page(), [op({ ref: hero, fields: [field('ctas', '', [{ title: 'Call', link: 'https://evil.example/02079460123', style: 'primary', text: '' }])] })])
  assert.equal(phone.error, 'nothing', 'its only change left out')
  assert.ok(phone.notes.some(t => /"Call" goes nowhere on your site/.test(t)))
  const tel = run(page(), [op({ ref: hero, fields: [field('ctas', '', [{ title: 'Call', link: 'tel:02079460123', style: 'primary', text: '' }])] })])
  assert.equal(tel.blocks[1].data.ctas[0]?.link, 'tel:02079460123', 'the group\'s own number as a phone link')
  // In rich text a link that goes nowhere keeps its words, with a note.
  const r3 = run(page(), [op({ ref: refOf(v, 'txt'), fields: [field('html', 'See [our menu](/menu) or [their site](https://elsewhere.example).')] })])
  assert.equal(r3.blocks[2].data.html, '<p>See <a href="/menu">our menu</a> or their site.</p>')
  assert.ok(r3.notes.some(t => /goes nowhere on your site/.test(t)))
  // Three is the most; a fourth with a good link is cut with a note.
  const r2 = run(page(), [op({ ref: hero, fields: [field('ctas', '', ['/menu', '/order', '/p/about', '/'].map(l => ({ title: 'Go', link: l, style: '', text: '' })))] })])
  assert.equal(r2.blocks[1].data.ctas.length, 3)
  assert.ok(r2.notes.some(t => /only the first 3/.test(t)))
})

test('pictures: a library ref goes in, a described one is suggested, an unknown ref is refused', () => {
  const r = run(page(), [
    op({ do: 'add', ref: 'n1', type: 'image', fields: [field('url', 'new: a steaming bowl of green curry on a wooden table')] }),
    op({ do: 'add', ref: 'n2', type: 'cta_strip', fields: [field('image_url', 'm2')] }),
    op({ do: 'add', ref: 'n3', type: 'image', fields: [field('url', 'm9')] }),
    op({ ref: refOfPage('hero'), style: [{ name: 'background_picture', value: 'm1' }, { name: 'picture_shade', value: '0.6' }] }),
  ])
  const img = r.blocks.find(b => b.type === 'image')
  assert.equal(img.data.url, null)
  assert.deepEqual(r.pictures, [{ block: img.id, field: 'url', describe: 'a steaming bowl of green curry on a wooden table' }])
  const cta = r.blocks.find(b => b.type === 'cta_strip')
  assert.equal(cta.data.image_url, '/uploads/t/media/b.jpg')
  assert.equal(cta.data.visual, 'image')
  assert.ok(r.notes.some(t => /isn't in your Media library/.test(t)))
  assert.deepEqual(r.blocks[1].data.design.bg, { type: 'image', image_url: '/uploads/t/media/a.jpg', focal: [0.5, 0.5], overlay: { colour: '#000000', opacity: 0.6 } })
  // A picture suggested for a block taken out again in the same answer goes too.
  const r2 = run(page(), [
    op({ do: 'add', ref: 'n1', type: 'image', fields: [field('url', 'new: a dish')] }),
    op({ do: 'remove', ref: 'n1' }),
    op({ ref: refOfPage('hero'), fields: [field('heading', 'Hello')] }),
  ])
  assert.deepEqual(r2.pictures, [])
})

test('style: settings go through the Design tab\'s rule, unknown ones are left out, poor contrast is noted', () => {
  const hero = refOfPage('txt')
  const r = run(page(), [op({ ref: hero, style: [
    { name: 'scheme', value: 'dark' }, { name: 'space_below_phone', value: '1' }, { name: 'corners', value: 'lg' },
    { name: 'shadow', value: 'md' }, { name: 'show_on', value: 'phone' }, { name: 'sparkle', value: 'on' },
    { name: 'heading_font', value: 'Comic Sans' }, { name: 'text_font', value: 'Poppins' },
  ] })])
  const d = r.blocks[2].data.design
  assert.equal(d.scheme, 'dark')
  assert.deepEqual(d.space, { mobile: { bottom: 1 } })
  assert.deepEqual(d.box, { radius: 'lg', shadow: 'md' })
  assert.deepEqual(d.visibility, { devices: ['mobile'] })
  assert.deepEqual(d.type, { text: { font: 'Poppins' } })
  assert.ok(r.notes.some(t => /style settings weren't ones/.test(t)))
  // A group's own font is taken.
  const own = run(page(), [op({ ref: hero, style: [{ name: 'heading_font', value: 'Acme Sans' }] })], { ctx: { customFonts: ['Acme Sans'] } })
  assert.equal(own.blocks[2].data.design?.type?.heading?.font, 'Acme Sans')
  // Pale words on a white background.
  const pale = run(page(), [op({ ref: hero, style: [{ name: 'background_colour', value: '#ffffff' }, { name: 'text_colour', value: '#eeeeee' }] })])
  assert.ok(pale.notes.some(t => /hard to read/.test(t)))
  // An own-font block's font is its own field.
  const heroFont = run(page(), [op({ ref: refOfPage('hero'), style: [{ name: 'heading_font', value: '@script' }] })])
  assert.equal(heroFont.blocks[1].data.heading_font, '@script')
})

test('the block picked: only it and what is inside it change', () => {
  const blocks = page()
  const v = pageView(blocks, { ...CTX, scope: 'block', blockId: 'cols' })
  const r = applyPageAnswer(blocks, { say: '', ops: [
    op({ do: 'add', type: 'heading', into: refOf(v, 'cols'), slot: 1, fields: [field('heading', 'Left')] }),
    op({ ref: refOf(v, 'hero'), fields: [field('heading', 'Elsewhere')] }),
    op({ do: 'add', type: 'heading', after: 'start' }),
  ] }, v.input, { brief: 'x', newId })
  assert.equal(r.blocks[3].data.columns[0].blocks[0].data.heading, 'Left')
  assert.equal(r.blocks[1].data.heading, 'Welcome')
  assert.equal(r.blocks.length, 5)
  assert.ok(r.notes.some(t => /only the block you picked/.test(t)))
})

test('fields: choices, flags, a menu by ref, FAQ items with links, tabs, a stamp number', () => {
  const r = run(page(), [
    op({ do: 'add', ref: 'n1', type: 'menu_inline', fields: [field('menu_id', 'u1'), field('hide_prices', 'yes')] }),
    op({ do: 'add', ref: 'n2', type: 'faq', fields: [field('items', '', [
      { title: 'Do you take walk-ins?', text: 'Yes. Or [book a table](#reservations) or [see this](https://x.example).', link: '', style: '' },
    ])] }),
    op({ do: 'add', ref: 'n3', type: 'tabs', fields: [field('tabs', '', [{ title: 'Lunch' }, { title: 'Dinner' }, { title: 'Drinks' }].map(t => ({ ...t, text: '', link: '', style: '' })))] }),
    op({ do: 'add', ref: 'n4', type: 'story_with_stamp', fields: [field('stamp_show', 'yes'), field('stamp_number', '25')] }),
    op({ do: 'add', ref: 'n5', type: 'gallery', fields: [field('columns', '4'), field('layout', 'carousel')] }),
    op({ do: 'add', ref: 'n6', type: 'reservations_widget' }),
  ])
  const menu = r.blocks.find(b => b.type === 'menu_inline')
  assert.equal(menu.data.menu_id, 'menu-1')
  assert.equal(menu.data.hide_prices, true)
  const faq = r.blocks.find(b => b.type === 'faq')
  assert.deepEqual(faq.data.items, [{ q: 'Do you take walk-ins?', a: 'Yes. Or [book a table](#reservations) or see this.' }])
  const tabs = r.blocks.find(b => b.type === 'tabs')
  assert.deepEqual(tabs.data.tabs.map(t => t.label), ['Lunch', 'Dinner', 'Drinks'])
  const story = r.blocks.find(b => b.type === 'story_with_stamp')
  assert.equal(story.data.stamp_show, true)
  assert.equal(story.data.stamp_number, '', 'a number not on the page or in the brief')
  const gallery = r.blocks.find(b => b.type === 'gallery')
  assert.equal(gallery.data.columns, 4)
  assert.equal(gallery.data.layout, 'grid')
  assert.ok(r.notes.some(t => /settings aren't ones this block takes/.test(t)))
})

test('what can\'t be added, nothing changed, and Pepper\'s own words', () => {
  let r = run(page(), [op({ do: 'add', type: 'online_ordering' }), op({ do: 'add', type: 'voucher_shop' })], { ctx: { hidden: ['voucher_shop'] }, say: 'I could not add those.' })
  assert.equal(r.error, 'nothing')
  assert.equal(r.say, 'I could not add those.')
  assert.equal(r.notes.length, 2)
  r = run(page(), [])
  assert.equal(r.error, 'nothing')
  r = run(page(), [op({ do: 'set', ref: 'b99', fields: [field('heading', 'x')] })])
  assert.ok(r.notes.some(t => /isn't on the page/.test(t)))
})

test('a block\'s design as Pepper\'s settings', () => {
  assert.deepEqual(designSettings({ scheme: 'brand', bg: { type: 'gradient', from: 'primary', to: 'accent', angle: 90 }, space: { top: 2, mobile: { bottom: 0 } }, box: { radius: 'sm' } }), {
    scheme: 'brand', background: 'gradient', gradient_from: 'primary', gradient_to: 'accent', gradient_angle: '90',
    space_above: '2', space_below_phone: '0', corners: 'sm',
  })
})

test('lists keep their own items: a diet word already in one is the list\'s own; one item refused keeps them all', () => {
  const items = [
    { q: 'Do you take walk-ins?', a: 'Yes, subject to availibility.' },
    { q: 'Do you have gluten-free dishes?', a: 'Yes, ask for the gluten-free menu.' },
  ]
  const blocks = [block('faq', { heading: 'Questions', items }, { id: 'faq' })]
  const v = pageView(blocks, CTX)
  const ref = refOf(v, 'faq')
  const fixed = items.map(i => ({ title: i.q, text: i.a.replace('availibility', 'availability'), link: '', style: '' }))
  let r = run(blocks, [op({ ref, fields: [field('items', '', fixed)] })], { brief: 'Fix the spelling.' })
  assert.deepEqual(r.blocks[0].data.items.map(i => i.q), ['Do you take walk-ins?', 'Do you have gluten-free dishes?'])
  assert.match(r.blocks[0].data.items[0].a, /availability/)
  // A new diet claim in one item: every item stays as it was, with a note.
  r = run(blocks, [op({ ref, fields: [field('items', '', [...fixed, { title: 'Is it nut-free?', text: 'Every dish is nut-free.', link: '', style: '' }])] })], { brief: 'Fix the spelling.' })
  assert.equal(r.error, 'nothing')
  assert.ok(r.notes.some(t => /"nut-free"/i.test(t)))
  // Scrolling phrases the same way.
  const s = [block('scrolling_text', { items: ['Made fresh daily', 'Gluten-free options'] }, { id: 'st' })]
  const vs = pageView(s, CTX)
  r = run(s, [op({ ref: refOf(vs, 'st'), fields: [field('items', '', ['Made fresh every day', 'Gluten-free options'].map(t => ({ title: t, text: '', link: '', style: '' })))] })])
  assert.deepEqual(r.blocks[0].data.items, ['Made fresh every day', 'Gluten-free options'])
})

test('a hero\'s heading: read and written with its accent words in *stars*, drawn from heading_html', () => {
  const blocks = [block('hero', { heading: 'Welcome to Thai Garden', heading_html: 'Welcome to <em>Thai Garden</em>' }, { id: 'hero' })]
  const v = pageView(blocks, CTX)
  assert.equal(v.data.blocks[0].fields.heading, 'Welcome to *Thai Garden*')
  const r = run(blocks, [op({ ref: refOf(v, 'hero'), fields: [field('heading', 'Come in & *eat well*')] })])
  assert.equal(r.blocks[0].data.heading_html, 'Come in &amp; <em>eat well</em>')
  assert.equal(r.blocks[0].data.heading, 'Come in & eat well')
  // No accent words written: the heading's HTML is the plain words.
  const plain = run(blocks, [op({ ref: refOf(v, 'hero'), fields: [field('heading', 'Hello there')] })])
  assert.equal(plain.blocks[0].data.heading_html, 'Hello there')
})

test('rich text: a Heading 1 and a line across are read and written back', () => {
  const html = '<h1>Our story</h1><p>We cook fresh food every day.</p><hr><p>Book now.</p>'
  assert.equal(htmlToText(html), '# Our story\n\nWe cook fresh food every day.\n\n---\n\nBook now.')
  assert.equal(textToHtml('# Our story\n\nWe cook fresh food.\n\n---\n\nBook now.'), '<h1>Our story</h1><p>We cook fresh food.</p><hr><p>Book now.</p>')
})

test('a malformed draft or an odd type name never throws', () => {
  const blocks = [
    block('columns', {}, { id: 'cols' }),
    { id: 'tb', type: 'tabs', data: { tabs: [] } },
  ]
  blocks[0].data.columns = [{ blocks: [{ id: 'bare', type: 'text' }] }]
  const v = pageView(blocks, CTX)
  assert.ok(!v.error)
  const r = run(blocks, [
    op({ do: 'add', type: 'constructor' }),
    op({ do: 'add', type: 'heading', into: refOf(v, 'tb'), slot: 1, fields: [field('heading', 'Hi')] }),
    op({ ref: refOf(v, 'bare'), fields: [field('html', 'Hello')] }),
  ])
  assert.ok(r.notes.some(t => /can't add that kind of block/.test(t)))
  assert.ok(!r.notes.some(t => /undefined/.test(t)))
})

test('a block Pepper adds keeps only its items that pass, never its template\'s', () => {
  const r = run(page(), [
    op({ do: 'add', ref: 'n1', type: 'hero', fields: [field('ctas', '', [
      { title: 'See the menu', link: '/menu', style: 'primary', text: '' },
      { title: 'Elsewhere', link: 'https://elsewhere.example', style: 'secondary', text: '' },
    ])] }),
    op({ do: 'add', ref: 'n2', type: 'faq', fields: [field('items', '', [
      { title: 'Can I park?', text: 'Yes, behind the restaurant.', link: '', style: '' },
      { title: 'Is it nut-free?', text: 'Every dish is nut-free.', link: '', style: '' },
    ])] }),
  ])
  const hero = r.blocks.find(b => b.type === 'hero' && b.id !== 'hero')
  assert.deepEqual(hero.data.ctas, [{ text: 'See the menu', link: '/menu', style: 'primary' }])
  const faq = r.blocks.find(b => b.type === 'faq')
  assert.deepEqual(faq.data.items.map(i => i.q), ['Can I park?'], 'the template\'s question is gone too')
  assert.ok(r.notes.some(t => /^The new Welcome banner block's buttons: the button "Elsewhere" was left out/.test(t)))
})

test('lists: items past the most are cut first; each item is checked against its own words', () => {
  const hero = refOfPage('hero')
  const four = ['/menu', '/order', '/p/about'].map(l => ({ title: 'Go', link: l, style: '', text: '' }))
  const r = run(page(), [op({ ref: hero, fields: [field('ctas', '', [...four, { title: 'Bad', link: 'https://elsewhere.example', style: '', text: '' }])] })])
  assert.equal(r.blocks[1].data.ctas.length, 3)
  assert.ok(r.notes.some(t => /only the first 3/.test(t)))
  // A diet word in one question doesn't let Pepper write one into another answer.
  const items = [{ q: 'Is the satay nut-free?', a: 'No, it has peanuts.' }, { q: 'Do you take walk-ins?', a: 'Yes.' }]
  const blocks = [block('faq', { heading: 'Questions', items }, { id: 'faq' })]
  const v = pageView(blocks, CTX)
  const out = run(blocks, [op({ ref: refOf(v, 'faq'), fields: [field('items', '', [
    { title: 'Is the satay nut-free?', text: 'No, it has peanuts.', link: '', style: '' },
    { title: 'Do you take walk-ins?', text: 'Yes, and every dish is nut-free.', link: '', style: '' },
  ])] })], { brief: 'Fix the spelling.' })
  assert.equal(out.error, 'nothing')
})

test('a link already on the page is kept as it is, an email link with a subject too', () => {
  const blocks = [block('cta_strip', { heading: 'Hungry?', ctas: [{ text: 'Email us', link: 'mailto:soho@thaigarden.example?subject=Booking', style: 'primary' }] }, { id: 'cta' })]
  const v = pageView(blocks, CTX)
  const r = run(blocks, [op({ ref: refOf(v, 'cta'), fields: [field('ctas', '', [{ title: 'Write to us', link: 'mailto:soho@thaigarden.example?subject=Booking', style: 'primary', text: '' }])] })])
  assert.deepEqual(r.blocks[0].data.ctas, [{ text: 'Write to us', link: 'mailto:soho@thaigarden.example?subject=Booking', style: 'primary' }])
})

test('a hero heading: line breaks, accent words side by side, characters, and what Pepper can\'t keep', () => {
  const hero = html => [block('hero', { heading: '', heading_html: html }, { id: 'hero' })]
  const view = html => pageView(hero(html), CTX)
  assert.equal(view('Fresh<br><em>Thai</em> food').data.blocks[0].fields.heading, 'Fresh\n*Thai* food')
  assert.equal(view('<em>Fresh</em> <em>pasta</em> daily').data.blocks[0].fields.heading, '*Fresh* *pasta* daily')
  assert.equal(view('Caf&#xe9; <em>Thai</em>').data.blocks[0].fields.heading, 'Café *Thai*')
  // Written back as it was read: nothing lost.
  const echo = html => { const v = view(html); return run(hero(html), [op({ ref: refOf(v, 'hero'), fields: [field('heading', v.data.blocks[0].fields.heading)] })]) }
  assert.equal(echo('Fresh<br><em>Thai</em> food').error, 'nothing', 'the same heading is no change')
  const mama = run(hero('Hello'), [op({ ref: refOf(view('Hello'), 'hero'), fields: [field('heading', 'Mama\'s "best" <kitchen>\n*since* 1990')] })], { brief: 'since 1990' })
  assert.equal(mama.blocks[0].data.heading_html, 'Mama\'s "best" &lt;kitchen&gt;<br><em>since</em> 1990')
  // A star of its own or a named character: kept, with a note.
  for (const html of ['Rated 5* by <em>guests</em>', 'Caf&eacute; Thai']) {
    const v = view(html)
    const r = run(hero(html), [op({ ref: refOf(v, 'hero'), fields: [field('heading', 'Something new')] })])
    assert.equal(r.error, 'nothing', html)
    assert.ok(r.notes.some(t => /a star or a special character/.test(t)), html)
  }
})

test('rich text: a paragraph that only starts like a heading, a line or a list stays words; # is h2 where the text had no h1', () => {
  const html = '<p># of guests: up to 12</p><p>---</p><p>- 20% today</p><p>1. is our number</p>'
  const text = htmlToText(html)
  assert.equal(textToHtml(text), html)
  assert.equal(textToHtml('# Our story', { h1: false }), '<h2>Our story</h2>')
  assert.equal(textToHtml('# Our story'), '<h1>Our story</h1>')
})

test('a block type not offered on this page is said so', () => {
  const r = run(page(), [op({ do: 'add', type: 'image' })], { ctx: { hidden: ['image'] } })
  assert.ok(r.notes.some(t => /can't add an? Picture block: it isn't offered on this page/.test(t)), r.notes.join(' | '))
})
