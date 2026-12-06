// The voucher card designer (gift vouchers step V3, no migration;
// docs/VOUCHERS.md 8): a design's card (voucher_designs.layout) is saved whole
// through PUT /api/vouchers/designs/:designId and refused, never clamped, when
// a block is outside the card or not whole grid cells (the designer clamps on
// the same grid, shared/printGrid.js), or names a block type or setting the
// card doesn't have. A design without a card has the standard one for its
// kind. Pictures (a face's background, an image block) must be the tenant's
// own Media library pictures: another tenant's is refused, and the address
// stored is the library's. GET /api/vouchers/brand gives the designer the
// logo, brand colours (brandColours()) and fonts. Media uploads take Gift
// vouchers manage (routes/media.js). From the V3 review fixes: a kind change
// gives the card the new kind's headline block, a font is never a name every
// object has, and a card's pictures are read from the Media library by id (a
// replaced picture shows its new file, a deleted one is left off the card and
// never stops a save). From the D1 third fixes: an item card saved with the
// old standard (What it buys 8 x 6) is still standard on a kind change. From
// step D2: a picture's transparency (an image or logo block's opts.opacity, a
// face's background.opacity) saves whole and reads back, kept through a
// replaced picture and a copy; one that isn't a whole percent from 10 to 100,
// or on a block with no picture, is refused in the designer's words.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'

const CARD_MAKER = 'a-card-maker'
const CARD_LOOKER = 'a-card-looker'
let ids, owner, operator, viewer, bOwner, maker, looker
let mine, theirs

/** One picture as multipart/form-data into a tenant's Media library (or, with url, the replace route). */
async function upload(sub, tenantId, name, url = '/api/media/items/upload') {
  const data = await sharp({ create: { width: 60, height: 40, channels: 3, background: '#a03050' } }).png().toBuffer()
  const boundary = '----card' + Math.random().toString(16).slice(2)
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: image/png\r\n\r\n`),
    data, Buffer.from(`\r\n--${boundary}--\r\n`),
  ])
  const app = await getApp()
  const res = await app.inject({
    method: 'POST', url, payload,
    headers: { authorization: 'Bearer test:' + sub, 'x-tenant-id': tenantId, 'content-type': `multipart/form-data; boundary=${boundary}`, [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET },
  })
  return { status: res.statusCode, json: res.json() }
}

// A card as the designer sends it: landscape, 12 columns of 2 mm rows inside
// a 4 mm margin (23 rows), 3 mm bleed for a print shop.
const face = (blocks = [], background = {}) => ({ background: { color: '#ffffff', picture: null, fit: 'cover', ...background }, blocks })
const card = (front = face(), extra = {}) => ({
  size: 'card', orientation: 'landscape', margin_mm: 4, cols: 12, row_mm: 2, bleed_mm: 3,
  font_body: 'Inter', font_heading: 'Fraunces', ink_color: '#1a1a1a', accent_color: '#630812',
  front, back: null, ...extra,
})
const money = (layout = {}, extra = {}) => ({
  name: 'Gift card', kind: 'money', status: 'draft', layout,
  product: { amounts: [2500, 5000], open: null, venue_ids: null }, ...extra,
})
const whole = d => ({ name: d.name, kind: d.kind, status: d.status, product: d.product, layout: d.layout })

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  operator = as(A.operator, ids.a)
  viewer = as(A.viewer, ids.a)
  bOwner = as(B.owner, ids.b)
  // A role that makes the cards and nothing else that uses the Media library.
  const makerRole = await ok(owner.post('/api/access/roles', {
    key: 'cards', label: 'Card maker',
    permissions: { vouchers: 'manage', website: 'none', menus: 'none', screens: 'none', pos_setup: 'none' },
  }), 'card maker role')
  const lookerRole = await ok(owner.post('/api/access/roles', {
    key: 'card_looker', label: 'Card looker',
    permissions: { vouchers: 'view', website: 'none', menus: 'none', screens: 'none', pos_setup: 'none' },
  }), 'card looker role')
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id)
            VALUES (${ids.a}, ${CARD_MAKER + '@test.local'}, 'operator', ${CARD_MAKER}, ${makerRole.id}),
                   (${ids.a}, ${CARD_LOOKER + '@test.local'}, 'operator', ${CARD_LOOKER}, ${lookerRole.id})`
  maker = as(CARD_MAKER, ids.a)
  looker = as(CARD_LOOKER, ids.a)
  const a = await upload(A.owner, ids.a, 'mine.png')
  assert.equal(a.status, 201, JSON.stringify(a.json))
  mine = a.json
  const b = await upload(B.owner, ids.b, 'theirs.png')
  assert.equal(b.status, 201, JSON.stringify(b.json))
  theirs = b.json
})
after(closeApp)

test('a design without a card has the standard card for its kind: money shows the value, item what it buys', async () => {
  const m = await ok(owner.post('/api/vouchers/designs', { name: 'Plain money', kind: 'money' }))
  const types = m.layout.front.blocks.map(b => b.type)
  assert.equal(m.layout.size, 'card')
  for (const t of ['logo', 'value', 'code', 'qr', 'expiry']) assert.ok(types.includes(t), 'the money card has ' + t + ': ' + types)
  assert.ok(m.layout.back && m.layout.back.blocks.some(b => b.type === 'terms'), 'the terms on the back')
  const i = await ok(owner.post('/api/vouchers/designs', { name: 'Plain item', kind: 'item' }))
  const itemTypes = i.layout.front.blocks.map(b => b.type)
  assert.ok(itemTypes.includes('item') && !itemTypes.includes('value'), 'the item card shows what it buys: ' + itemTypes)
  // What the designer saves back unchanged is accepted as it is.
  const again = await ok(owner.put('/api/vouchers/designs/' + m.id, whole(m)), 'the standard card saves')
  assert.deepEqual(again.layout, m.layout)
})

test('the card is saved whole: settings, both faces and every block as sent, kept on a copy', async () => {
  const d = await ok(owner.post('/api/vouchers/designs', money(card())))
  const sent = card(face([
    { id: 'v1', type: 'value', x: 0, y: 8, w: 6, h: 6, opts: { size_pt: 22, align: 'left', color: '#123456' } },
    { id: 't1', type: 'text', x: 0, y: 15, w: 6, h: 3, opts: { text: 'For {recipient}, from {from}', font: 'Lora', weight: 'bold' } },
    { id: 'q1', type: 'qr', x: 2, y: 0, w: 2, h: 6, opts: {} },
    { id: 'p1', type: 'panel', x: 0, y: 19, w: 6, h: 4, opts: { text: 'Scratch here' } },
  ], { color: '#f4ead8' }), { size: 'A6', orientation: 'portrait', margin_mm: 6, cols: 6, row_mm: 5, bleed_mm: 0, back: face([{ id: 'tm', type: 'terms', x: 0, y: 0, w: 6, h: 6, opts: {} }]) })
  const saved = await ok(owner.put('/api/vouchers/designs/' + d.id, whole({ ...d, layout: sent })))
  assert.equal(saved.layout.size, 'A6')
  assert.equal(saved.layout.orientation, 'portrait')
  assert.equal(saved.layout.cols, 6)
  assert.equal(saved.layout.bleed_mm, 0)
  assert.equal(saved.layout.front.background.color, '#f4ead8')
  assert.deepEqual(saved.layout.front.blocks.map(b => [b.id, b.type, b.x, b.y, b.w, b.h]),
    [['v1', 'value', 0, 8, 6, 6], ['t1', 'text', 0, 15, 6, 3], ['q1', 'qr', 2, 0, 2, 6], ['p1', 'panel', 0, 19, 6, 4]], 'every block where it was put')
  assert.equal(saved.layout.front.blocks[1].opts.text, 'For {recipient}, from {from}')
  assert.equal(saved.layout.front.blocks[1].opts.font, 'Lora')
  assert.equal(saved.layout.back.blocks[0].type, 'terms')
  const read = await ok(owner.get('/api/vouchers/designs/' + d.id))
  assert.deepEqual(read.layout, saved.layout, 'read back as saved')
  const copy = await ok(owner.post('/api/vouchers/designs/' + d.id + '/copy', {}))
  assert.deepEqual(copy.layout, saved.layout, 'a copy keeps the card')
})

test('a block outside the card, or not on whole grid cells, is refused and nothing is saved', async () => {
  const d = await ok(owner.post('/api/vouchers/designs', money(card())))
  const before = await ok(owner.get('/api/vouchers/designs/' + d.id))
  const tries = [
    ['off the right edge', card(face([{ id: 'x', type: 'text', x: 10, y: 0, w: 4, h: 3, opts: { text: 'Hi' } }]))],
    ['off the bottom', card(face([{ id: 'x', type: 'value', x: 0, y: 21, w: 6, h: 4, opts: {} }]))],
    ['a half cell', card(face([{ id: 'x', type: 'code', x: 0.5, y: 0, w: 6, h: 3, opts: {} }]))],
    ['above the card', card(face([{ id: 'x', type: 'code', x: 0, y: -1, w: 6, h: 3, opts: {} }]))],
    ['no size', card(face([{ id: 'x', type: 'code', x: 0, y: 0, w: 0, h: 3, opts: {} }]))],
    ['on the back', card(face(), { back: face([{ id: 'x', type: 'terms', x: 0, y: 0, w: 13, h: 3, opts: {} }]) })],
    ['a portrait card with a landscape block', card(face([{ id: 'x', type: 'text', x: 0, y: 0, w: 12, h: 3, opts: { text: 'Hi' } }]), { orientation: 'portrait', cols: 6 })],
  ]
  for (const [what, layout] of tries) {
    const res = await owner.put('/api/vouchers/designs/' + d.id, whole({ ...d, layout }))
    assert.equal(res.status, 422, what + ': ' + JSON.stringify(res.json))
    assert.equal(res.json.code, 'layout', what)
    assert.match(res.json.error, /outside the card|whole grid squares/i, what + ': ' + res.json.error)
    assert.ok(Array.isArray(res.json.problems) && res.json.problems.length, what + ': the problems listed')
  }
  const other = [
    ['an unknown block', card(face([{ id: 'x', type: 'barcode', x: 0, y: 0, w: 4, h: 3, opts: {} }])), /block/i],
    ['an unknown size', card(face(), { size: 'A5' }), /size/i],
    ['an unknown font', card(face([{ id: 'x', type: 'text', x: 0, y: 0, w: 4, h: 3, opts: { font: 'Comic Sans' } }])), /font/i],
    ['a colour that isn\'t one', card(face([], { color: 'red' })), /colour/i],
    ['the same block twice', card(face([{ id: 'x', type: 'code', x: 0, y: 0, w: 4, h: 3 }, { id: 'x', type: 'qr', x: 4, y: 0, w: 4, h: 6 }])), /twice/i],
    ['a card with no front', { size: 'card', back: face() }, /front/i],
  ]
  for (const [what, layout, words] of other) {
    const res = await owner.put('/api/vouchers/designs/' + d.id, whole({ ...d, layout }))
    assert.equal(res.status, 422, what + ': ' + JSON.stringify(res.json))
    assert.equal(res.json.code, 'layout', what)
    assert.match(res.json.error, words, what + ': ' + res.json.error)
  }
  // A new design is refused the same way.
  const made = await owner.post('/api/vouchers/designs', money(tries[0][1]))
  assert.equal(made.status, 422)
  const after = await ok(owner.get('/api/vouchers/designs/' + d.id))
  assert.deepEqual(after.layout, before.layout, 'nothing saved')
})

test('a picture must be one of the tenant\'s own Media library pictures, and its address is the library\'s', async () => {
  const d = await ok(owner.post('/api/vouchers/designs', money(card())))
  const withBackground = picture => card(face([], { picture, fit: 'contain' }))
  // The library's address is stored, whatever address came with the id.
  const saved = await ok(owner.put('/api/vouchers/designs/' + d.id, whole({ ...d, layout: withBackground({ media_id: mine.id, url: 'https://elsewhere.example/x.png' }) })))
  assert.deepEqual(saved.layout.front.background.picture, { media_id: mine.id, url: mine.url })
  assert.equal(saved.layout.front.background.fit, 'contain')
  const image = card(face([{ id: 'img', type: 'image', x: 0, y: 0, w: 4, h: 6, opts: { picture: { media_id: mine.id, url: mine.url }, fit: 'cover' } }]))
  const withImage = await ok(owner.put('/api/vouchers/designs/' + d.id, whole({ ...d, layout: image })))
  assert.deepEqual(withImage.layout.front.blocks[0].opts.picture, { media_id: mine.id, url: mine.url })

  // Another tenant's picture, by its id or with its address, is refused.
  for (const [what, layout] of [
    ['their background', withBackground({ media_id: theirs.id, url: theirs.url })],
    ['their picture with my address', withBackground({ media_id: theirs.id, url: mine.url })],
    ['their image block', card(face([{ id: 'img', type: 'image', x: 0, y: 0, w: 4, h: 6, opts: { picture: { media_id: theirs.id, url: theirs.url } } }]))],
    ['a picture on the back', card(face(), { back: face([], { picture: { media_id: theirs.id, url: theirs.url } }) })],
    ['a made-up picture', withBackground({ media_id: '00000000-0000-4000-8000-000000000000', url: mine.url })],
    ['an address with no picture', withBackground({ url: mine.url })],
  ]) {
    const res = await owner.put('/api/vouchers/designs/' + d.id, whole({ ...d, layout }))
    assert.equal(res.status, 422, what + ': ' + JSON.stringify(res.json))
    assert.match(res.json.code, /picture|layout/, what)
    assert.match(res.json.error, /Media library|picture/i, what + ': ' + res.json.error)
  }
  const read = await ok(owner.get('/api/vouchers/designs/' + d.id))
  assert.equal(read.layout.front.blocks[0].opts.picture.media_id, mine.id, 'still my picture')
  // Tenant B can't use A's picture on its own design either.
  const bd = await ok(bOwner.post('/api/vouchers/designs', money(card())))
  const res = await bOwner.put('/api/vouchers/designs/' + bd.id, whole({ ...bd, layout: withBackground({ media_id: mine.id, url: mine.url }) }))
  assert.equal(res.status, 422)
})

test('GET /brand: the name by the names rule, the logo, the brand colours and fonts for "Use the brand", read with Gift vouchers view', async () => {
  const plain = await ok(owner.get('/api/vouchers/brand'))
  assert.match(plain.colours.primary, /^#[0-9a-f]{6}$/)
  assert.equal(plain.logo_url, null, 'no website yet: no logo')
  assert.ok(plain.name, 'the group\'s name')
  await sql`INSERT INTO tenant_site (tenant_id, subdomain_slug, logo_url, theme)
            VALUES (${ids.a}, 'cards-a', ${mine.url}, ${sql.json({ colors: { primary: '#224466', text: '#101010' }, typography: { heading_font: 'Lora', body_font: 'Not A Font' } })})
            ON CONFLICT (tenant_id) DO UPDATE SET logo_url = EXCLUDED.logo_url, theme = EXCLUDED.theme`
  const brand = await ok(operator.get('/api/vouchers/brand'), 'Use reads it')
  assert.equal(brand.logo_url, mine.url)
  assert.equal(brand.colours.primary, '#224466')
  assert.equal(brand.colours.text, '#101010')
  assert.deepEqual(brand.fonts, { heading: 'Lora', body: null }, 'only fonts the card can load')
  // The name by the names rule (business names): the Brand name, else the
  // Account name; a group Site name is never read.
  assert.deepEqual(plain.names.brand, { name: plain.name, source: 'account' })
  await sql`UPDATE tenant_site SET site_name = 'Old site name', brand_name = NULL WHERE tenant_id = ${ids.a}`
  assert.equal((await ok(owner.get('/api/vouchers/brand'))).name, plain.name, 'the group Site name isn\'t read')
  await sql`UPDATE tenant_site SET brand_name = '  One Thai  ' WHERE tenant_id = ${ids.a}`
  const named = await ok(owner.get('/api/vouchers/brand'))
  assert.equal(named.name, 'One Thai')
  assert.deepEqual(named.names.brand, { name: 'One Thai', source: 'brand' })
  assert.equal(named.names.values.legal_name, 'One Thai', 'no Legal business name: the brand name')
  await sql`UPDATE tenant_site SET site_name = NULL, brand_name = NULL WHERE tenant_id = ${ids.a}`
  assert.equal((await looker.get('/api/vouchers/brand')).status, 200, 'Gift vouchers view is enough')
  assert.equal((await viewer.get('/api/vouchers/brand')).status, 403, 'no Gift vouchers: refused')
  const b = await ok(bOwner.get('/api/vouchers/brand'))
  assert.notEqual(b.logo_url, mine.url, 'another tenant sees its own brand')
  assert.notEqual(b.colours.primary, '#224466')
})

test('Media library uploads take Gift vouchers manage; view is not enough', async () => {
  const made = await upload(CARD_MAKER, ids.a, 'card-art.png')
  assert.equal(made.status, 201, 'a card maker adds a picture: ' + JSON.stringify(made.json))
  const refused = await upload(CARD_LOOKER, ids.a, 'nope.png')
  assert.equal(refused.status, 403, 'Gift vouchers view can\'t upload')
  // And the card maker can put it on a card.
  const d = await ok(maker.post('/api/vouchers/designs', money(card(face([], { picture: { media_id: made.json.id, url: made.json.url } })))))
  assert.equal(d.layout.front.background.picture.media_id, made.json.id)
})

test('a kind change gives the card the new kind\'s headline: an item voucher says what it buys, a money voucher its value', async () => {
  // Made as money with the standard card, then switched to Item in the design editor (which sends the card as loaded).
  const m = await ok(owner.post('/api/vouchers/designs', { name: 'Tea', kind: 'money' }))
  assert.ok(m.layout.front.blocks.some(b => b.type === 'value'))
  const tea = { amounts: [4500], open: null, venue_ids: null, item: { label: 'Afternoon tea for two', item_ids: [], section_ids: [], qty: 1 } }
  const asItem = await ok(owner.put('/api/vouchers/designs/' + m.id, { ...whole(m), kind: 'item', product: tea }), 'switched to item')
  const types = asItem.layout.front.blocks.map(b => b.type)
  assert.ok(types.includes('item') && !types.includes('value'), 'the item card shows what it buys: ' + types)
  assert.deepEqual(asItem.layout, (await ok(owner.post('/api/vouchers/designs', { name: 'Tea 2', kind: 'item' }))).layout, 'the standard item card')
  // And back to money: the value again.
  const back = await ok(owner.put('/api/vouchers/designs/' + m.id, { ...whole(asItem), kind: 'money', product: { amounts: [2500], open: null, venue_ids: null } }))
  assert.deepEqual(back.layout.front.blocks.map(b => b.type), m.layout.front.blocks.map(b => b.type))
  // A designed card keeps its look; its Value block becomes What it buys where it was.
  const designed = card(face([{ id: 'big', type: 'value', x: 2, y: 4, w: 8, h: 6, opts: { size_pt: 30, color: '#123456' } }]))
  const d = await ok(owner.post('/api/vouchers/designs', money(designed)))
  const turned = await ok(owner.put('/api/vouchers/designs/' + d.id, { ...whole(d), kind: 'item', product: tea }))
  assert.deepEqual(turned.layout.front.blocks.map(b => [b.id, b.type, b.x, b.y, b.w, b.h, b.opts.size_pt, b.opts.color]), [['big', 'item', 2, 4, 8, 6, 30, '#123456']])
  // The same kind: the card as sent.
  const same = await ok(owner.put('/api/vouchers/designs/' + d.id, whole({ ...turned, name: 'Renamed' })))
  assert.deepEqual(same.layout, turned.layout)
})

test('an item card saved with the old standard (What it buys 8 x 6) is still the standard card on a switch to money (D1 third fixes)', async () => {
  const tea = { amounts: [4500], open: null, venue_ids: null, item: { label: 'Zqx Pad Thai for two', item_ids: [], section_ids: [], qty: 2 } }
  const now = (await ok(owner.post('/api/vouchers/designs', { name: 'Old item 0', kind: 'item', product: tea }))).layout
  const before = { ...now, front: { ...now.front, blocks: now.front.blocks.map(b => (b.type === 'item' ? { ...b, h: 6 } : b)) } }
  const d = await ok(owner.post('/api/vouchers/designs', { name: 'Old item', kind: 'item', product: tea, layout: before }))
  assert.deepEqual(d.layout.front.blocks.find(b => b.type === 'item').h, 6, 'kept as saved')
  const asMoney = await ok(owner.put('/api/vouchers/designs/' + d.id, { ...whole(d), kind: 'money', product: { amounts: [2500], open: null, venue_ids: null } }))
  assert.deepEqual(asMoney.layout, (await ok(owner.post('/api/vouchers/designs', { name: 'Old item 2', kind: 'money' }))).layout, 'the standard money card')
})

test('a font that every object has (constructor, valueOf, __proto__) is refused, not stored', async () => {
  const d = await ok(owner.post('/api/vouchers/designs', money(card())))
  for (const [what, layout] of [
    ['the text font', card(face(), { font_body: 'constructor' })],
    ['the heading font', card(face(), { font_heading: '__proto__' })],
    ['a block font', card(face([{ id: 'x', type: 'text', x: 0, y: 0, w: 4, h: 3, opts: { text: 'Hi', font: 'valueOf' } }]))],
  ]) {
    const res = await owner.put('/api/vouchers/designs/' + d.id, whole({ ...d, layout }))
    assert.equal(res.status, 422, what + ': ' + JSON.stringify(res.json))
    assert.equal(res.json.code, 'layout', what)
    assert.match(res.json.error, /unknown font/i, what)
  }
  const read = await ok(owner.get('/api/vouchers/designs/' + d.id))
  assert.equal(read.layout.font_body, 'Inter')
})

test('a card\'s pictures come from the Media library by id: a replaced picture shows its new file, a deleted one is left off and never stops a save', async () => {
  const art = await upload(A.owner, ids.a, 'art.png')
  const gone = await upload(A.owner, ids.a, 'gone.png')
  assert.equal(art.status, 201)
  assert.equal(gone.status, 201)
  const layout = card(face(
    [{ id: 'img', type: 'image', x: 0, y: 0, w: 4, h: 6, opts: { picture: { media_id: gone.json.id, url: gone.json.url } } }],
    { picture: { media_id: art.json.id, url: art.json.url } },
  ))
  const d = await ok(owner.post('/api/vouchers/designs', money(layout)))
  assert.equal(d.layout.front.background.picture.url, art.json.url)
  assert.equal(d.missing_pictures, 0)

  // The Media library's editor replaces the file behind the same item: the card follows it.
  const replaced = await upload(A.owner, ids.a, 'art.png', '/api/media/items/' + art.json.id + '/replace')
  assert.equal(replaced.status, 200, JSON.stringify(replaced.json))
  assert.notEqual(replaced.json.url, art.json.url, 'a new file')
  const read = await ok(owner.get('/api/vouchers/designs/' + d.id))
  assert.deepEqual(read.layout.front.background.picture, { media_id: art.json.id, url: replaced.json.url }, 'the library\'s address now')
  const listed = (await ok(owner.get('/api/vouchers/designs'))).find(x => x.id === d.id)
  assert.equal(listed.layout.front.background.picture.url, replaced.json.url, 'in the list too')

  // A picture deleted from the library: left off the card, and the card says so.
  await ok(owner.delete('/api/media/items/' + gone.json.id))
  const after = await ok(owner.get('/api/vouchers/designs/' + d.id))
  assert.equal(after.layout.front.blocks[0].type, 'image', 'the block stays, to pick another')
  assert.equal(after.layout.front.blocks[0].opts.picture, undefined, 'no picture on it')
  assert.equal(after.missing_pictures, 1)
  // The design editor saves the design as loaded with only its name changed: accepted.
  const renamed = await ok(owner.put('/api/vouchers/designs/' + d.id, whole({ ...after, name: 'Renamed card' })), 'a save with a deleted picture')
  assert.equal(renamed.name, 'Renamed card')
  assert.equal(renamed.missing_pictures, 0, 'saved without it')
  assert.equal(renamed.layout.front.background.picture.url, replaced.json.url)
})

test('a QR code\'s background (a colour, or transparent) and the value\'s size to 96 pt save whole; a background that is neither is refused (D1)', async () => {
  const d = await ok(owner.post('/api/vouchers/designs', money(card())))
  const sent = card(face([
    { id: 'v', type: 'value', x: 0, y: 8, w: 8, h: 14, opts: { size_pt: 96, color: '#ffffff' } },
    { id: 'q1', type: 'qr', x: 8, y: 0, w: 4, h: 13, opts: { color: '#ffffff', background: 'transparent' } },
  ], { color: '#1f3a5f' }), {
    back: face([{ id: 'q2', type: 'qr', x: 0, y: 0, w: 4, h: 13, opts: { color: '#1f3a5f', background: '#FEF3C7' } }]),
  })
  const saved = await ok(owner.put('/api/vouchers/designs/' + d.id, whole({ ...d, layout: sent })), 'a card with QR backgrounds')
  assert.deepEqual(saved.layout.front.blocks[1].opts, { color: '#ffffff', background: 'transparent' }, 'transparent kept')
  assert.deepEqual(saved.layout.back.blocks[0].opts, { color: '#1f3a5f', background: '#fef3c7' }, 'a colour kept, in lower case')
  assert.equal(saved.layout.front.blocks[0].opts.size_pt, 96, 'the value at the rule\'s largest size')
  const read = await ok(owner.get('/api/vouchers/designs/' + d.id))
  assert.deepEqual(read.layout, saved.layout, 'read back as saved')
  // The designer sends the card back as loaded: accepted unchanged.
  assert.deepEqual((await ok(owner.put('/api/vouchers/designs/' + d.id, whole(read)))).layout, saved.layout)
  assert.deepEqual((await ok(owner.post('/api/vouchers/designs/' + d.id + '/copy', {}))).layout, saved.layout, 'a copy keeps them')
  // A QR with no background set stays as every card before: nothing stored, drawn white.
  const plain = await ok(owner.post('/api/vouchers/designs', money(card(face([{ id: 'q', type: 'qr', x: 8, y: 0, w: 4, h: 13, opts: {} }])))))
  assert.deepEqual(plain.layout.front.blocks[0].opts, {})

  for (const background of ['none', 'white', '#fff', 'rgb(0, 0, 0)', 7]) {
    const layout = card(face([{ id: 'q', type: 'qr', x: 8, y: 0, w: 4, h: 13, opts: { background } }]))
    const res = await owner.put('/api/vouchers/designs/' + d.id, whole({ ...read, layout }))
    assert.equal(res.status, 422, String(background) + ': ' + JSON.stringify(res.json))
    assert.equal(res.json.code, 'layout')
    assert.match(res.json.error, /QR code block: its background must be a colour code like #ffffff, or transparent/, res.json.error)
  }
  const big = await owner.put('/api/vouchers/designs/' + d.id, whole({ ...read, layout: card(face([{ id: 'v', type: 'value', x: 0, y: 0, w: 8, h: 14, opts: { size_pt: 97 } }])) }))
  assert.equal(big.status, 422, 'past the rule\'s 96 pt')
  assert.match(big.json.error, /text size is 5 to 96 pt/)
  assert.deepEqual((await ok(owner.get('/api/vouchers/designs/' + d.id))).layout, saved.layout, 'nothing saved by a refusal')
  // View can't change it.
  assert.equal((await viewer.put('/api/vouchers/designs/' + d.id, whole({ ...read, layout: card() }))).status, 403)
})

test('a picture\'s transparency (a picture block, the logo, a face\'s background) saves whole; a value the designer can\'t set is refused in its words (D2)', async () => {
  const d = await ok(owner.post('/api/vouchers/designs', money(card())))
  const fade = await upload(A.owner, ids.a, 'fade.png')
  assert.equal(fade.status, 201)
  const pic = { media_id: fade.json.id, url: fade.json.url }
  const sent = card(face([
    { id: 'logo', type: 'logo', x: 0, y: 0, w: 4, h: 6, opts: { align: 'left', opacity: 60 } },
    { id: 'ring', type: 'image', x: 8, y: 14, w: 4, h: 9, opts: { picture: pic, fit: 'contain', opacity: 40 } },
    { id: 'solid', type: 'image', x: 4, y: 0, w: 4, h: 6, opts: { picture: pic, opacity: 100 } },
  ], { color: '#14532d', picture: pic, fit: 'contain', opacity: 30 }), {
    back: face([], { picture: pic, fit: 'cover', opacity: 85 }),
  })
  const saved = await ok(owner.put('/api/vouchers/designs/' + d.id, whole({ ...d, layout: sent })), 'a card with faded pictures')
  assert.deepEqual(saved.layout.front.blocks[0].opts, { align: 'left', opacity: 60 })
  assert.deepEqual(saved.layout.front.blocks[1].opts, { picture: pic, fit: 'contain', opacity: 40 })
  assert.deepEqual(saved.layout.front.blocks[2].opts, { picture: pic }, '100 is solid: nothing stored')
  assert.deepEqual(saved.layout.front.background, { color: '#14532d', picture: pic, fit: 'contain', opacity: 30 })
  assert.equal(saved.layout.back.background.opacity, 85)
  const read = await ok(owner.get('/api/vouchers/designs/' + d.id))
  assert.deepEqual(read.layout, saved.layout, 'read back as saved')
  // The designer sends the card back as loaded: accepted unchanged; a copy keeps it.
  assert.deepEqual((await ok(owner.put('/api/vouchers/designs/' + d.id, whole(read)))).layout, saved.layout)
  assert.deepEqual((await ok(owner.post('/api/vouchers/designs/' + d.id + '/copy', {}))).layout, saved.layout, 'a copy keeps them')
  // A picture with no transparency set is the shape every card had before: nothing stored.
  const plain = await ok(owner.post('/api/vouchers/designs', money(card(face([{ id: 'p', type: 'image', x: 0, y: 0, w: 4, h: 6, opts: { picture: pic } }], { picture: pic })))))
  assert.deepEqual(plain.layout.front.blocks[0].opts, { picture: pic })
  assert.deepEqual(Object.keys(plain.layout.front.background), ['color', 'picture', 'fit'])

  const words = 'its transparency is None to 90% (opacity a whole number from 10 to 100)'
  const refusals = [
    ['a picture at 5', card(face([{ id: 'p', type: 'image', x: 0, y: 0, w: 4, h: 6, opts: { picture: pic, opacity: 5 } }])), 'Front: the Picture block: ' + words],
    ['a logo at 101', card(face([{ id: 'l', type: 'logo', x: 0, y: 0, w: 4, h: 6, opts: { opacity: 101 } }])), 'Front: the Logo block: ' + words],
    ['half a percent', card(face([{ id: 'p', type: 'image', x: 0, y: 0, w: 4, h: 6, opts: { picture: pic, opacity: 40.5 } }])), 'Front: the Picture block: ' + words],
    ['words, not a number', card(face([{ id: 'p', type: 'image', x: 0, y: 0, w: 4, h: 6, opts: { picture: pic, opacity: '40' } }])), 'Front: the Picture block: ' + words],
    ['the background at 0', card(face([], { picture: pic, opacity: 0 })), 'Front: the background picture\'s transparency is None to 90% (opacity a whole number from 10 to 100)'],
    ['the back\'s background at 200', card(face(), { back: face([], { picture: pic, opacity: 200 }) }), 'Back: the background picture\'s transparency is None to 90% (opacity a whole number from 10 to 100)'],
    ['words with a transparency', card(face([{ id: 't', type: 'text', x: 0, y: 0, w: 4, h: 3, opts: { text: 'Hi', opacity: 50 } }])), 'Front: the Text block: only a picture or the logo takes a transparency'],
  ]
  for (const [what, layout, error] of refusals) {
    const res = await owner.put('/api/vouchers/designs/' + d.id, whole({ ...read, layout }))
    assert.equal(res.status, 422, what + ': ' + JSON.stringify(res.json))
    assert.equal(res.json.code, 'layout', what)
    assert.equal(res.json.error, error, what)
  }
  assert.equal((await owner.post('/api/vouchers/designs', money(refusals[0][1]))).status, 422, 'a new design is refused the same way')
  assert.deepEqual((await ok(owner.get('/api/vouchers/designs/' + d.id))).layout, saved.layout, 'nothing saved by a refusal')
  // A replaced picture keeps the transparency: it belongs to the block and the face, not the file.
  const replaced = await upload(A.owner, ids.a, 'fade-again.png', '/api/media/items/' + fade.json.id + '/replace')
  assert.equal(replaced.status, 200, JSON.stringify(replaced.json))
  const after = await ok(owner.get('/api/vouchers/designs/' + d.id))
  assert.equal(after.layout.front.blocks[1].opts.picture.url, replaced.json.url)
  assert.equal(after.layout.front.blocks[1].opts.opacity, 40)
  assert.equal(after.layout.front.background.opacity, 30)
  // View can't change it.
  assert.equal((await viewer.put('/api/vouchers/designs/' + d.id, whole({ ...read, layout: card() }))).status, 403)
})
