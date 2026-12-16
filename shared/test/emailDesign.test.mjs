// The guest email block model (shared/emailDesign.js; the email designer's
// spec 2.1 to 2.3 and 7.1): normalising, each check of 2.3 once, richText().
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  normaliseDesign, normaliseLook, defaultLook, designProblems, lookProblems, richText, lineTokens, fillLine, fieldMap,
  kindFields, commonValues, venueValues, tokenColours, newBlock, newId, makeDesign, fieldsUsed, hasErrors, LIMITS, COMMON_FIELDS, VENUE_FIELDS,
} from '../emailDesign.js'
import { fieldText } from '../emailRichText.js'

const TENANT = '11111111-1111-1111-1111-111111111111'
const OTHER = '22222222-2222-2222-2222-222222222222'

const KIND = {
  id: 'test.kind',
  venue: true,
  fields: kindFields([
    { key: 'guest_name', label: 'Guest name', type: 'text', example: 'Bob', group: 'Guest' },
    { key: 'manage_link', label: 'Manage link', type: 'link', example: 'https://x.test/m', group: 'Booking' },
    { key: 'notes', label: 'Notes', type: 'multiline', example: 'a', group: 'Booking', maybe_empty: true },
  ]),
  recommends: [{ key: 'manage_link', why: 'Guests can\'t change or cancel without the manage link' }],
  details: 'optional',
}
const REQUIRED = { ...KIND, details: 'required', recommends: [], subject_fields: ['brand'] }

const b = (type, data = {}, id) => newBlock(type, data, id)
const design = (...blocks) => ({ v: 1, blocks })
const text = words => b('text', { doc: richText(words) })
const ok = design(b('heading', { text: 'Hi {guest_name}' }), b('button', { label: 'Manage', link: '{manage_link}' }))
const codes = (problems, level) => problems.filter(p => !level || p.level === level).map(p => p.code)
const check = (d, opts = {}, kind = KIND) => designProblems(d, kind, { subject: 'Hello {guest_name}', preheader: '', tenantId: TENANT, ...opts })

test('normalising drops unknown blocks, a section in a column and a second details block', () => {
  const raw = design(
    { id: 'a1', type: 'heading', data: { text: 'Hi', size: 99, align: 'middle', colour: 'red' } },
    { id: 'a2', type: 'marquee', data: {} },
    { id: 'a3', type: 'columns', data: { columns: [{ id: 'c1', blocks: [{ type: 'columns', data: {} }, { type: 'details' }, { type: 'text', data: {} }] }, { id: 'c2' }, { id: 'c3', blocks: [{ type: 'spacer' }] }] } },
    { id: 'a4', type: 'details', data: { options: { show_table: true, 'bad key': true, show_x: 'yes' } } },
    { id: 'a5', type: 'details' },
    'not a block',
  )
  const n = normaliseDesign(raw)
  assert.deepEqual(n.blocks.map(x => x.type), ['heading', 'columns', 'details'])
  assert.deepEqual(n.blocks[0].data, { text: 'Hi', size: 26, align: 'left', colour: 'text' })
  const cols = n.blocks[1].data.columns
  assert.equal(cols.length, 2, 'a section has at most two columns')
  assert.deepEqual(cols[0].blocks.map(x => x.type), ['text'])
  assert.deepEqual(cols[1].blocks, [])
  assert.deepEqual(n.blocks[2].data.options, { show_table: true })
  assert.equal(n.blocks[1].data.background, 'none')
})

test('normalising keeps v 1 only, ids once, colours as a token, #rrggbb or transparent', () => {
  assert.deepEqual(normaliseDesign({ v: 2, blocks: [b('spacer')] }), { v: 1, blocks: [] })
  assert.deepEqual(normaliseDesign(null), { v: 1, blocks: [] })
  const n = normaliseDesign(design(
    { id: 'same', type: 'divider', data: { colour: '#ABC' } },
    { id: 'same', type: 'divider', data: { colour: 'transparent' } },
    { id: 'bad id!', type: 'divider', data: { colour: 'url(x)' } },
    { id: 'x', type: 'button', data: { colour: 'accent', label: 'L'.repeat(80) } },
  ))
  const ids = n.blocks.map(x => x.id)
  assert.equal(ids[0], 'same')
  assert.equal(new Set(ids).size, 4)
  assert.match(ids[2], /^[a-z0-9]{8}$/)
  assert.deepEqual(n.blocks.map(x => x.data.colour), ['#aabbcc', 'transparent', 'border', 'accent'])
  assert.equal(n.blocks[3].data.label.length, LIMITS.buttonLabel)
  assert.match(newId(), /^[a-z0-9]{8}$/)
})

test('normalising cuts to the limits: blocks counting children, a heading, a text', () => {
  const many = design(...Array.from({ length: 50 }, () => b('spacer')))
  assert.equal(normaliseDesign(many).blocks.length, LIMITS.blocks)
  const nested = design(b('columns', { columns: [{ id: 'c', blocks: Array.from({ length: 45 }, () => b('spacer')) }] }))
  assert.equal(normaliseDesign(nested).blocks[0].data.columns[0].blocks.length, LIMITS.blocks - 1)
  const long = normaliseDesign(design(b('heading', { text: 'h'.repeat(300) }), text('t'.repeat(2500))))
  assert.equal(long.blocks[0].data.text.length, LIMITS.heading)
  assert.equal(long.blocks[1].data.doc.content[0].content[0].text.length, LIMITS.text)
})

test('the look: v 1, no details, 12 blocks each; anything else is the built-in look', () => {
  assert.deepEqual(normaliseLook(null), defaultLook())
  const n = normaliseLook({ v: 1, header: [b('details'), b('logo'), ...Array.from({ length: 20 }, () => b('spacer'))], footer: [b('footer')] })
  assert.equal(n.header[0].type, 'logo')
  assert.equal(n.header.length, LIMITS.lookBlocks)
  assert.deepEqual(n.footer.map(x => x.type), ['footer'])
  assert.deepEqual(lookProblems(defaultLook()), [])
  assert.deepEqual(lookProblems(defaultLook({ venue: false })), [])
  assert.ok(JSON.stringify(defaultLook({ venue: false })).includes('"brand"'))
  const bad = lookProblems({ v: 1, header: [b('details'), b('heading', { text: '{guest_name}' })], footer: [] })
  assert.deepEqual(codes(bad), ['placement', 'field'])
  assert.equal(bad[0].where, 'header')
})

test('a design with nothing wrong has no problems', () => {
  assert.deepEqual(check(ok), [])
  assert.equal(hasErrors(check(ok)), false)
})

test('a field that is not the kind\'s: one-line box, rich text field node, {key} typed in rich text', () => {
  const p1 = check(design(...ok.blocks, b('heading', { text: 'Hi {gest_name}' })))
  assert.deepEqual(codes(p1), ['field'])
  assert.equal(p1[0].message, '{gest_name} isn\'t a field in this email.')
  assert.equal(p1[0].level, 'error')
  const node = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'field', attrs: { key: 'gest_name' } }] }] }
  assert.deepEqual(codes(check(design(...ok.blocks, b('text', { doc: node })))), ['field'])
  const typo = check(design(...ok.blocks, text('Dear {gest_name}')))
  assert.deepEqual(codes(typo), ['field'])
  const typed = check(design(...ok.blocks, b('text', { doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Dear {guest_name}' }] }] } })))
  assert.match(typed[0].message, /typed as words/)
  assert.deepEqual(codes(check(design(...ok.blocks, b('heading', { text: 'Hi {Guest Name}' })))), ['field'])
  // Keys every object inherits are no field either.
  const inherited = check(design(...ok.blocks, b('heading', { text: 'Hello {constructor} and {__proto__}' })), { subject: 'Hi {constructor}' })
  assert.deepEqual(codes(inherited), ['field', 'field', 'field'])
  assert.deepEqual(inherited.map(p => p.where), ['blocks', 'blocks', 'subject'])
  for (const key of ['constructor', '__proto__']) {
    const field = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'field', attrs: { key } }] }] }
    assert.deepEqual(codes(check(design(...ok.blocks, b('text', { doc: field })))), ['field'], key)
    assert.deepEqual(codes(check(design(...ok.blocks, b('button', { label: 'x', link: '{' + key + '}' })))), ['field'], key)
  }
  assert.equal(fillLine('Hi {constructor}{__proto__}', {}, fieldMap(KIND.fields)), 'Hi ')
  assert.equal(fillLine('Hi {constructor}', {}), 'Hi ')
  assert.equal(fieldText('constructor', { values: {}, defs: {} }), '')
})

test('a brace on its own is an error; {{ and }} are braces', () => {
  assert.deepEqual(codes(check(design(...ok.blocks, b('heading', { text: 'Price {from' })))), ['brace'])
  assert.deepEqual(check(design(...ok.blocks, b('heading', { text: 'A {{brace}} and {guest_name}' }))), [])
  assert.equal(fillLine('A {{brace}} {guest_name}', { guest_name: 'Bob' }, { guest_name: { type: 'text' } }), 'A {brace} Bob')
})

test('a link field where words go, a text field as a link\'s address', () => {
  assert.deepEqual(codes(check(design(...ok.blocks, b('heading', { text: 'Go to {manage_link}' })))), ['field_type'])
  const node = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'field', attrs: { key: 'manage_link' } }] }] }
  assert.deepEqual(codes(check(design(...ok.blocks, b('text', { doc: node })))), ['field_type'])
  assert.deepEqual(codes(check(design(...ok.blocks, b('button', { label: 'x', link: '{guest_name}' })))), ['field_type'])
  const rich = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: '{guest_name}' } }] }] }] }
  assert.deepEqual(codes(check(design(...ok.blocks, b('text', { doc: rich })))), ['field_type'])
})

test('a link neither a link field nor a typed address is refused, in rich text too', () => {
  for (const href of ['javascript:alert(1)', 'data:text/html,x', '{{manage_link}}', 'not a link']) {
    assert.deepEqual(codes(check(design(...ok.blocks, b('button', { label: 'x', link: href })))), ['link'], href)
    const rich = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href } }] }] }] }
    assert.deepEqual(codes(check(design(...ok.blocks, b('text', { doc: rich })))), ['link'], href)
  }
  assert.deepEqual(check(design(...ok.blocks, b('button', { label: 'x', link: 'example.com/menu' }))), [])
  assert.deepEqual(check(design(...ok.blocks, b('button', { label: 'x', link: '/menu' }))), [])
})

test('pictures: https or this tenant\'s upload, PNG, JPEG or GIF', () => {
  const pic = src => codes(check(design(...ok.blocks, b('image', { src, alt: 'A' }))))
  assert.deepEqual(pic('https://cdn.test/a.png'), [])
  assert.deepEqual(pic('/uploads/' + TENANT + '/media/a.JPG'), [])
  assert.deepEqual(pic('http://cdn.test/a.png'), ['image'])
  assert.deepEqual(pic('/uploads/' + OTHER + '/media/a.png'), ['image'])
  assert.deepEqual(pic('/uploads/' + TENANT + '/../x/a.png'), ['image'])
  assert.deepEqual(pic('https://cdn.test/a.svg'), ['image_type'])
  assert.deepEqual(pic('https://cdn.test/a.webp?x=1'), ['image_type'])
  assert.deepEqual(codes(check(design(...ok.blocks, b('logo', { src: 'https://cdn.test/l.webp' })))), ['image_type'])
})

test('a logo over an SVG or WebP brand logo with no picture of its own is a warning', () => {
  const p = check(design(...ok.blocks, b('logo')), { brand: { logo_url: '/uploads/x/logo.svg' } })
  assert.deepEqual(p.map(x => x.level + ':' + x.code), ['warning:logo_svg'])
  assert.deepEqual(check(design(...ok.blocks, b('logo')), { brand: { logo_url: 'https://cdn.test/logo.png' } }), [])
})

test('the subject: empty, too long, a field the kind keeps out of it', () => {
  assert.deepEqual(codes(check(ok, { subject: '  ' })), ['subject_empty'])
  assert.deepEqual(codes(check(ok, { subject: 'x'.repeat(201) })), ['limit'])
  assert.equal(check(ok, { subject: '' })[0].where, 'subject')
  const req = design(b('details'))
  assert.deepEqual(designProblems(req, REQUIRED, { subject: 'From {brand}' }), [])
  const p = designProblems(req, REQUIRED, { subject: 'For {guest_name}' })
  assert.deepEqual(codes(p), ['subject_field'])
  assert.match(p[0].message, /use \{brand\}/)
  assert.deepEqual(codes(check(ok, { preheader: 'y'.repeat(151) })), ['limit'])
  assert.deepEqual(codes(check(ok, { preheader: 'Hi {nobody}' })), ['field'])
})

test('details: required, at most one, top level only', () => {
  assert.deepEqual(codes(designProblems(design(b('heading', { text: 'x' })), REQUIRED, { subject: 'S' })), ['details_missing'])
  assert.deepEqual(codes(designProblems(design(b('details'), b('details')), REQUIRED, { subject: 'S' })), ['details_twice'])
  const inColumn = design(...ok.blocks, b('columns', { columns: [{ id: 'c', blocks: [b('details')] }] }))
  assert.deepEqual(codes(check(inColumn)), ['placement'])
})

test('a section in a column, an unknown type, a limit passed, v not 1', () => {
  const nested = design(...ok.blocks, b('columns', { columns: [{ id: 'c', blocks: [b('columns')] }] }))
  assert.deepEqual(codes(check(nested)), ['placement'])
  assert.deepEqual(codes(check(design(...ok.blocks, { id: 'u', type: 'video', data: {} }))), ['type'])
  assert.deepEqual(codes(check(design(...ok.blocks, ...Array.from({ length: 40 }, () => b('spacer'))))), ['limit'])
  assert.deepEqual(codes(check(design(...ok.blocks, b('columns', { columns: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] })))), ['limit'])
  assert.deepEqual(codes(check(design(...ok.blocks, b('heading', { text: 'h'.repeat(201) })))), ['limit'])
  assert.deepEqual(codes(check(design(...ok.blocks, text('t'.repeat(2001))))), ['limit'])
  assert.deepEqual(codes(check(design(...ok.blocks, b('image', { src: 'https://x.test/a.png', alt: 'a'.repeat(201) })))), ['limit'])
  assert.deepEqual(codes(check({ ...ok, v: 2 })), ['version'])
  assert.deepEqual(codes(check({ v: 1, blocks: [...ok.blocks, b('text', { doc: richText('z'.repeat(70000)) })] })), ['limit', 'limit'], 'a text over 2000 characters and a design over 64 KB')
})

test('warnings: a picture without words, a button without a link, a recommended field missing', () => {
  const p = check(design(b('heading', { text: 'Hi' }), b('image', { src: 'https://x.test/a.png', alt: '' }), b('button', { label: 'Go', link: '' })))
  assert.deepEqual(p.map(x => x.level + ':' + x.code), ['warning:alt', 'warning:no_link', 'warning:recommends'])
  assert.equal(p[2].message, 'Guests can\'t change or cancel without the manage link')
  assert.equal(hasErrors(p), false)
})

test('richText(): paragraphs, line breaks and fields from words with {key}s', () => {
  assert.deepEqual(richText('Thanks, {guest_name}.\n\nSee you soon.\nBye {{x}}'), {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Thanks, ' }, { type: 'field', attrs: { key: 'guest_name' } }, { type: 'text', text: '.' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'See you soon.' }, { type: 'hardBreak' }, { type: 'text', text: 'Bye {x}' }] },
    ],
  })
  assert.deepEqual(lineTokens('a {b} {C d} }').parts, [{ text: 'a ' }, { field: 'b' }, { text: ' ' }, { bad: '{C d}' }, { text: ' }' }])
})

test('fields: every kind\'s common ones, the location\'s for venue kinds, their values from the brand', () => {
  assert.deepEqual(kindFields([], { venue: false }).map(f => f.key), COMMON_FIELDS.map(f => f.key))
  assert.deepEqual(kindFields([], { venue: true }).map(f => f.key), [...VENUE_FIELDS, ...COMMON_FIELDS].map(f => f.key))
  assert.deepEqual(commonValues({ name: 'Thai', origin: 'https://thai.test/', privacy_link: '/p/privacy', year: 2026 }), {
    brand: 'Thai', legal_name: 'Thai', year: '2026', site_link: 'https://thai.test', privacy_link: 'https://thai.test/p/privacy',
  })
  assert.equal(commonValues({ origin: 'javascript:alert(1)' }).site_link, '')
  // The location's values: every VENUE_FIELDS key, the address from its parts that are there.
  assert.deepEqual(venueValues({ name: 'Soho', address_line1: '1 Road', city: '', postcode: 'W1', phone: '020', email: 'a@b.test' }), {
    venue_name: 'Soho', venue_address: '1 Road, W1', venue_phone: '020', venue_email: 'a@b.test',
  })
  assert.deepEqual(Object.keys(venueValues(null)).sort(), VENUE_FIELDS.map(f => f.key).sort())
  assert.ok(Object.values(venueValues(undefined)).every(v => v === ''))
  assert.deepEqual(tokenColours({ primary: '#112233', surface: '#eeeeee', text: 'red' }), {
    primary: '#112233', accent: '#f4a7b9', text: '#1a1a1a', muted: '#666666', border: '#e5e7eb', card: '#ffffff', outer: '#eeeeee',
  })
  const d = makeDesign('t', [{ type: 'heading', data: { text: '{guest_name}' } }, { type: 'columns', data: { columns: [{ blocks: [{ type: 'button', data: { label: 'x', link: '{manage_link}' } }] }] } }])
  assert.deepEqual(d.blocks.map(x => x.id), ['t1', 't2'])
  assert.equal(d.blocks[1].data.columns[0].id, 't3')
  assert.deepEqual(fieldsUsed(d, { subject: '{brand}' }).sort(), ['brand', 'guest_name', 'manage_link'])
})
