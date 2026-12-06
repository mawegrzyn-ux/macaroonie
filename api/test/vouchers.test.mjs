// Gift vouchers in the office (gift vouchers step V1, migration 327): the
// module's levels (owner and admin manage, operator use, viewer none; a
// custom role takes its loyalty level), the settings (switching on needs the
// website address; guest accounts follow), designs saved whole and in the
// office's order, another tenant's dish, section, venue or order type ids
// refused, an item design over dishes paying two VAT rates refused naming
// them and saved once limited to eat in (its rate worked out, never typed),
// what stops a design going on sale, a design with vouchers keeping its kind
// and refusing delete, codes and voucher numbers, the sealed columns, and the
// menu link after Loyalty.
import { test, before, after } from 'node:test'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { withTenant } from '../src/config/db.js'
import { SEALED, seal, unseal, isSealed, sealStoredSecrets } from '../src/services/vault.js'
import { newCode, nextVoucherNo, codeHash, itemVat } from '../src/services/voucherSvc.js'
import { tillConfig } from '../src/services/posSvc.js'
import { streamMenus, streamTypes } from '../../shared/pos/streams.js'
import { normaliseCode, validVoucherNo, normaliseProduct, codeHint } from '../../shared/vouchers.js'

let ids, owner, admin, operator, viewer, bOwner
let venueA, venueB, eatIn, takeOut, standard, zero, bType
let menu, tea, scones, bDish, bSection

async function makeMenu(who, name, sections, extra = {}) {
  const m = await ok(who.post('/api/menus', { name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + Math.random().toString(36).slice(2, 6) }))
  const full = await ok(who.get('/api/menus/' + m.id))
  await ok(who.patch('/api/menus/' + m.id, { ...full, ...extra, sections }), 'menu ' + name)
  await ok(who.post(`/api/menus/${m.id}/publish`, {}), 'publish ' + name)
  return ok(who.get('/api/menus/' + m.id))
}
const dishIn = (m, name) => m.sections.flatMap(s => s.items).find(i => i.name === name)

const money = (extra = {}) => ({
  name: 'Gift card', kind: 'money', status: 'draft', layout: {},
  product: { amounts: [2500, 5000], open: null, venue_ids: null, ...extra },
})
const itemDesign = (item = {}, extra = {}) => ({
  name: 'Afternoon tea', kind: 'item', status: 'on_sale', layout: {},
  product: { amounts: [4500], venue_ids: null, item: { label: 'Afternoon tea for two', item_ids: [tea.id], qty: 2, order_type_ids: [], ...item }, ...extra },
})

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  admin = as(A.admin, ids.a)
  operator = as(A.operator, ids.a)
  viewer = as(A.viewer, ids.a)
  bOwner = as(B.owner, ids.b)
  venueA = (await ok(owner.post('/api/venues', { name: 'Tea room', slug: 'tea-room-v1', timezone: 'Europe/London', currency: 'GBP' }))).id
  venueB = (await ok(bOwner.post('/api/venues', { name: 'Their place', slug: 'their-place-v1', timezone: 'Europe/London', currency: 'GBP' }))).id
  const tax = await ok(owner.get('/api/tax-rates'))
  eatIn = tax.order_types.find(t => t.name === 'Eat in').id
  takeOut = tax.order_types.find(t => t.name === 'Take out').id
  standard = tax.rates.find(r => r.name === 'Standard').id
  zero = tax.rates.find(r => r.name === 'Zero').id
  // Afternoon tea is standard rated eaten in and zero rated taken out (cold
  // food to take away); scones are standard everywhere.
  menu = await makeMenu(owner, 'Tea room', [{ title: 'Teas', items: [
    { name: 'Afternoon tea', price_pence: 2250, is_orderable: true, variant_groups: [], variants: [],
      tax: { rate: standard, rules: [{ venues: [], streams: [], types: [takeOut], rate: zero }] } },
    { name: 'Scones', price_pence: 650, is_orderable: true, variant_groups: [], variants: [] },
  ] }])
  tea = dishIn(menu, 'Afternoon tea')
  scones = dishIn(menu, 'Scones')
  const bMenu = await makeMenu(bOwner, 'Their menu', [{ title: 'Theirs', items: [{ name: 'Their dish', price_pence: 900, is_orderable: true, variant_groups: [], variants: [] }] }])
  bDish = dishIn(bMenu, 'Their dish')
  bSection = bMenu.sections[0]
  bType = (await ok(bOwner.get('/api/tax-rates'))).order_types[0].id
})
after(closeApp)

test('levels: owner and admin manage, operator uses (reads), viewer has none; another tenant sees nothing', async () => {
  for (const who of [owner, admin]) assert.equal((await who.get('/api/vouchers/settings')).status, 200)
  assert.equal((await operator.get('/api/vouchers/settings')).status, 200, 'Use reads')
  assert.equal((await operator.get('/api/vouchers/designs')).status, 200)
  assert.equal((await operator.put('/api/vouchers/settings', { enabled: false, settings: {} })).status, 403, 'Use can\'t change the settings')
  assert.equal((await operator.post('/api/vouchers/designs', money())).status, 403, 'nor make designs')
  assert.equal((await viewer.get('/api/vouchers/settings')).status, 403, 'a viewer has no vouchers by default')
  assert.equal((await viewer.get('/api/vouchers/designs')).status, 403)
  const me = await ok(operator.get('/api/me'))
  assert.equal(me.permissions.vouchers, 'use')
})

test('a custom role takes its loyalty level on vouchers (migration 327), and keeps one it was given', async () => {
  const sqlText = fs.readFileSync(new URL('../../migrations/327_vouchers_core.sql', import.meta.url), 'utf8')
  const update = sqlText.match(/UPDATE tenant_roles[\s\S]*?NOT \(permissions \? 'vouchers'\);/)[0]
  const make = (key, permissions) => ok(owner.post('/api/access/roles', { key, label: key, permissions }), 'role ' + key)
  const manager = await make('loymgr', { loyalty: 'manage' })
  const looker = await make('loyview', { loyalty: 'view' })
  const none = await make('noloy', { bookings: 'view' })
  const given = await make('given', { loyalty: 'manage', vouchers: 'view' })
  await sql.unsafe(update)
  await sql.unsafe(update)
  const rows = await sql`SELECT id, permissions->>'vouchers' AS v FROM tenant_roles WHERE id IN ${sql([manager.id, looker.id, none.id, given.id])}`
  const level = id => rows.find(r => r.id === id).v
  assert.deepEqual([level(manager.id), level(looker.id), level(none.id), level(given.id)], ['manage', 'view', 'none', 'view'])
})

test('settings: off at first; switching on needs the website address; guest accounts follow; What buyers agree to checked', async () => {
  const first = await ok(owner.get('/api/vouchers/settings'))
  assert.equal(first.enabled, false)
  assert.equal(first.site, null)
  assert.equal(first.settings.validity_months, 12)
  assert.equal(first.settings.accounts, true)
  assert.equal(first.accounts_open, false)

  const on = await owner.put('/api/vouchers/settings', { enabled: true, settings: first.settings })
  assert.equal(on.status, 422, on.body)
  assert.equal(on.json.code, 'site')
  assert.match(on.json.error, /website address/)
  // A site row without a subdomain is no address either.
  await sql`INSERT INTO tenant_site (tenant_id) VALUES (${ids.a})`
  assert.equal((await owner.put('/api/vouchers/settings', { enabled: true, settings: first.settings })).status, 422)
  // Saving while off is fine without an address.
  await ok(owner.put('/api/vouchers/settings', { enabled: false, settings: { ...first.settings, validity_months: 6 } }))
  assert.equal((await ok(owner.get('/api/vouchers/settings'))).settings.validity_months, 6)

  await ok(owner.patch('/api/website/tenant-site', { subdomain_slug: 'tea-room-vv1' }))
  const saved = await ok(owner.put('/api/vouchers/settings', { enabled: true, settings: { ...first.settings, send_hour: 30, junk: 'x' } }))
  assert.equal(saved.enabled, true)
  assert.equal(saved.settings.send_hour, 23, 'cleaned by normaliseVoucherSettings()')
  assert.equal(saved.settings.junk, undefined)
  assert.equal(saved.settings.validity_months, 12, 'a whole save: what wasn\'t sent goes back to its default')
  assert.deepEqual(saved.site, { slug: 'tea-room-vv1' })
  assert.equal(saved.accounts_open, true, 'guest accounts open with vouchers on')
  const [p] = await sql`SELECT enabled, accounts_open FROM loyalty_programmes WHERE tenant_id = ${ids.a} AND scope = 'tenant'`
  assert.deepEqual({ ...p }, { enabled: false, accounts_open: true })

  const noAccounts = await ok(owner.put('/api/vouchers/settings', { enabled: true, settings: { ...saved.settings, accounts: false } }))
  assert.equal(noAccounts.accounts_open, false)
  await ok(owner.put('/api/vouchers/settings', { enabled: false, settings: saved.settings }))
  assert.equal((await ok(owner.get('/api/vouchers/settings'))).accounts_open, false, 'off closes them')
  await ok(owner.put('/api/vouchers/settings', { enabled: true, settings: saved.settings }))
  // A reply address that isn't one is refused in words, never blanked while the page says Saved.
  const badReply = await owner.put('/api/vouchers/settings', { enabled: true, settings: { ...saved.settings, email: { from_name: 'Tea', reply_to: 'bookings@teahouse' } } })
  assert.equal(badReply.status, 422, badReply.body)
  assert.equal(badReply.json.code, 'reply_to')
  assert.match(badReply.json.error, /Replies go to isn't an email address/)
  assert.equal((await ok(owner.get('/api/vouchers/settings'))).settings.email.from_name, '', 'nothing was saved')
  const goodReply = await ok(owner.put('/api/vouchers/settings', { enabled: true, settings: { ...saved.settings, email: { from_name: '', reply_to: 'Bookings@Teahouse.example' } } }))
  assert.equal(goodReply.settings.email.reply_to, 'bookings@teahouse.example')
  await ok(owner.put('/api/vouchers/settings', { enabled: true, settings: saved.settings }))

  // What buyers agree to (business names): empty uses the default; the
  // settings carry the names the office's lines fill in, the privacy page
  // (none published here) and what an empty From name uses.
  const words = await ok(owner.get('/api/vouchers/settings'))
  assert.equal(words.settings.consent_text, '', 'empty: the default sentence')
  assert.deepEqual(words.names.brand, { name: 'Thai House', source: 'account' }, 'no Brand name: the Account name')
  assert.equal(words.names.values.legal_name, 'Thai House', 'no Legal business name: the brand name')
  assert.equal(words.privacy_url, null)
  assert.deepEqual(words.sender, { name: 'Thai House', source: 'account', venue: null, line: 'Using your account name: Thai House' })
  // A misspelt placeholder, or a sentence over 600 characters, is refused in words under its box; nothing saved.
  const misspelt = await owner.put('/api/vouchers/settings', { enabled: true, settings: { ...saved.settings, consent_text: 'I agree that {brnad} keeps my details.' } })
  assert.equal(misspelt.status, 422, misspelt.body)
  assert.equal(misspelt.json.code, 'consent_text')
  assert.equal(misspelt.json.error, '{brnad} isn\'t a name we can fill in: use {brand} or {legal_name}')
  assert.deepEqual(misspelt.json.problems.map(p => p.field), ['consent_text'])
  const long = await owner.put('/api/vouchers/settings', { enabled: true, settings: { ...saved.settings, consent_text: 'x'.repeat(601) } })
  assert.equal(long.status, 422, long.body)
  assert.equal(long.json.code, 'consent_text')
  assert.equal(long.json.error, 'The wording buyers agree to is 601 characters long: the most is 600. Take 1 out.')
  // Every other box too: over its limit is refused, never cut short.
  const longTerms = await owner.put('/api/vouchers/settings', { enabled: true, settings: { ...saved.settings, terms_text: 't'.repeat(2001) } })
  assert.equal(longTerms.status, 422, longTerms.body)
  assert.equal(longTerms.json.code, 'terms_text')
  assert.equal((await ok(owner.get('/api/vouchers/settings'))).settings.consent_text, '', 'nothing was saved')
  const own = await ok(owner.put('/api/vouchers/settings', { enabled: true, settings: { ...saved.settings, consent_text: '  I agree that {legal_name} keeps my details for this voucher.  ', email: { from_name: '  Tea Room  ', reply_to: '' } } }))
  assert.equal(own.settings.consent_text, 'I agree that {legal_name} keeps my details for this voucher.', 'trimmed, placeholders kept')
  assert.equal(own.settings.email.from_name, 'Tea Room')
  assert.equal(own.sender.source, 'account', 'sender: what an empty From name would use')
  await ok(owner.put('/api/vouchers/settings', { enabled: true, settings: saved.settings }))
  // Another tenant's settings are its own.
  assert.equal((await ok(bOwner.get('/api/vouchers/settings'))).enabled, false)
})

let gift
test('a money design: made, saved whole, read back; what stops it going on sale', async () => {
  gift = await ok(owner.post('/api/vouchers/designs', { name: 'Gift card', kind: 'money' }))
  assert.equal(gift.status, 'draft')
  assert.equal(gift.product.validity_months, 12, 'a new design takes the settings\' validity')
  assert.ok(gift.problems.includes('Add an amount, or let buyers type one'), gift.problems.join('; '))

  const put = await ok(owner.put('/api/vouchers/designs/' + gift.id, money({ open: { min: 1000, max: 20000 }, sell: { web: true, till: true, office: false } })))
  assert.deepEqual(put.product.amounts, [2500, 5000])
  assert.deepEqual(put.product.open, { min: 1000, max: 20000 })
  assert.equal(put.product.sell.office, false)
  assert.deepEqual(put.problems, [])
  // Whole: a save without the open amount takes it away (nothing is merged).
  const again = await ok(owner.put('/api/vouchers/designs/' + gift.id, money({ amounts: [5000, 2500] })))
  assert.equal(again.product.open, null)
  assert.deepEqual(again.product.amounts, [5000, 2500], 'the order the office dragged them into')
  assert.equal(again.product.sell.office, true)
  // The layout and the product must be sent with a save.
  const { layout, ...noLayout } = money()
  assert.equal((await owner.put('/api/vouchers/designs/' + gift.id, noLayout)).status, 400)

  const bad = await owner.put('/api/vouchers/designs/' + gift.id, money({ amounts: [50] }))
  assert.equal(bad.status, 422)
  assert.match(bad.json.error, /from £1 to £100,000/)
  const empty = await owner.put('/api/vouchers/designs/' + gift.id, { ...money({ amounts: [] }), status: 'on_sale' })
  assert.equal(empty.status, 422)
  assert.equal(empty.json.error, 'Add an amount, or let buyers type one')
  const onSale = await ok(owner.put('/api/vouchers/designs/' + gift.id, { ...money(), status: 'on_sale' }))
  assert.equal(onSale.status, 'on_sale')
  const read = await ok(operator.get('/api/vouchers/designs/' + gift.id))
  assert.deepEqual(read.product, onSale.product)
  assert.equal((await viewer.get('/api/vouchers/designs/' + gift.id)).status, 403)
})

test('another tenant\'s dish, section, venue or order type ids are refused, never kept', async () => {
  const before = (await ok(owner.get('/api/vouchers/designs'))).length
  const tries = [
    [itemDesign({ item_ids: [bDish.id] }), 'item_ids'],
    [itemDesign({ item_ids: [], section_ids: [bSection.id] }), 'section_ids'],
    [itemDesign({ order_type_ids: [bType] }), 'order_type_ids'],
  ]
  for (const [body, code] of tries) {
    const res = await owner.post('/api/vouchers/designs', body)
    assert.equal(res.status, 422, code + ': ' + res.body)
    assert.equal(res.json.code, code)
  }
  // Venue ids: refused app-wide (refuseOtherTenantsVenues, 404) before the
  // route's own check (checkProductIds(), 422) is reached.
  for (const body of [itemDesign({}, { venue_ids: [venueB] }), money({ venue_ids: [venueA, venueB] })]) {
    const res = await owner.post('/api/vouchers/designs', body)
    assert.equal(res.status, 404, res.body)
    assert.equal(res.json.error, 'Venue not found')
  }
  assert.equal((await ok(owner.get('/api/vouchers/designs'))).length, before, 'nothing was made')
  const res = await owner.put('/api/vouchers/designs/' + gift.id, money({ venue_ids: [venueB] }))
  assert.equal(res.status, 404)
  const [stored] = await sql`SELECT product FROM voucher_designs WHERE id = ${gift.id}`
  assert.equal(stored.product.venue_ids, null, 'the saved design is untouched')
  // Tenant B can't read, change, copy or delete A's design.
  for (const r of [bOwner.get('/api/vouchers/designs/' + gift.id), bOwner.put('/api/vouchers/designs/' + gift.id, money()),
    bOwner.post(`/api/vouchers/designs/${gift.id}/copy`, {}), bOwner.delete('/api/vouchers/designs/' + gift.id)]) {
    assert.equal((await r).status, 404)
  }
  assert.deepEqual(await ok(bOwner.get('/api/vouchers/designs')), [])
})

let teaDesign
test('an item design over dishes paying two VAT rates is refused, naming them; limited to eat in it is saved at 20%', async () => {
  const two = await owner.post('/api/vouchers/designs', itemDesign())
  assert.equal(two.status, 422, two.body)
  assert.equal(two.json.code, 'product')
  assert.match(two.json.error, /don't pay one VAT rate/)
  assert.match(two.json.error, /20% \(Afternoon tea, Eat in at /)
  assert.match(two.json.error, /0% \(Afternoon tea, Take out at /)
  assert.match(two.json.error, /order types/)
  // Refused as a draft too: a rate that isn't known at sale can't be put right later.
  assert.equal((await owner.post('/api/vouchers/designs', { ...itemDesign(), status: 'draft' })).status, 422)

  teaDesign = await ok(owner.post('/api/vouchers/designs', itemDesign({ order_type_ids: [eatIn], vat_rate: 0 })))
  assert.equal(teaDesign.product.item.vat_rate, 20, 'worked out from the menus, not the 0 that was sent')
  assert.deepEqual(teaDesign.product.item.order_type_ids, [eatIn])
  assert.deepEqual(teaDesign.product.spend, { till: true, kiosk: false, online: false })
  assert.deepEqual(teaDesign.problems, [])
  // Scones pay one rate everywhere: no order types needed.
  const sc = await ok(owner.post('/api/vouchers/designs', itemDesign({ label: 'Scones', item_ids: [scones.id], order_type_ids: [] })))
  assert.equal(sc.product.item.vat_rate, 20)
  // The same rule straight from the service: one context per venue and order type.
  const found = await withTenant(ids.a, tx => itemVat(tx, ids.a, normaliseProduct(itemDesign().product, 'item')))
  assert.deepEqual(found.rates.map(r => r.rate), [20, 0])
  assert.equal(found.rate, null)
  // On sale with no covered dish on a live menu: the VAT isn't known.
  const ghost = await owner.post('/api/vouchers/designs', itemDesign({ item_ids: [], section_ids: [] }))
  assert.equal(ghost.status, 422)
  assert.equal(ghost.json.error, 'Pick the dishes it covers')
})

test('a stream whose named menus aren\'t live at the venue sells every menu there, as the till does: its order types count for the VAT', async () => {
  // Tea garden: Restaurant names the live Tea room menu and offers Eat in
  // only; Takeaway names a menu not published yet and offers Take out only.
  // The till falls back to every menu it has for Takeaway (streamMenus()),
  // so afternoon tea is sold there taken out, at 0%.
  const garden = (await ok(owner.post('/api/venues', { name: 'Tea garden', slug: 'tea-garden-v1', timezone: 'Europe/London', currency: 'GBP' }))).id
  const soon = await ok(owner.post('/api/menus', { name: 'Takeaway soon', slug: 'takeaway-soon-v1' }))
  const types = (await ok(owner.get('/api/tax-rates'))).order_types
  const stream = (name, menuIds, on) => ok(owner.post(`/api/pos/venues/${garden}/revenue-streams`, {
    name, menu_ids: menuIds, order_types: types.map(t => ({ order_type_id: t.id, enabled: t.id === on })),
  }), 'stream ' + name)
  await stream('Restaurant', [menu.id], eatIn)
  await stream('Takeaway', [soon.id], takeOut)

  const here = { venue_ids: [garden] }
  const two = await owner.post('/api/vouchers/designs', itemDesign({}, here))
  assert.equal(two.status, 422, 'refused, not saved at one rate: ' + two.body)
  assert.match(two.json.error, /20% \(Afternoon tea, Eat in at Tea garden \(Restaurant\)\)/)
  assert.match(two.json.error, /0% \(Afternoon tea, Take out at Tea garden \(Takeaway\)\)/)
  const eatInOnly = await ok(owner.post('/api/vouchers/designs', itemDesign({ order_type_ids: [eatIn] }, here)))
  assert.equal(eatInOnly.product.item.vat_rate, 20)
  assert.deepEqual(await ok(owner.delete('/api/vouchers/designs/' + eatInOnly.id)), { ok: true })

  // The same menus and order types as the till's config at the venue.
  const till = await withTenant(ids.a, tx => tillConfig(tx, ids.a, garden))
  const takeaway = till.revenue_streams.find(r => r.name === 'Takeaway')
  assert.deepEqual(streamMenus(till.menus, takeaway.menu_ids).map(m => m.id), [menu.id], 'the till shows the Tea room menu for Takeaway')
  assert.deepEqual(streamTypes(till.order_types, takeaway).map(x => x.type.id), [takeOut])
})

test('designs in the office\'s order: drag sends every one; copy; delete only without vouchers', async () => {
  const list = await ok(owner.get('/api/vouchers/designs'))
  assert.ok(list.length >= 3)
  const reversed = list.map(d => d.id).reverse()
  const after = await ok(owner.put('/api/vouchers/designs/order', { ids: reversed }))
  assert.deepEqual(after.map(d => d.id), reversed)
  assert.equal((await owner.put('/api/vouchers/designs/order', { ids: reversed.slice(1) })).status, 422, 'every design once')
  assert.equal((await bOwner.put('/api/vouchers/designs/order', { ids: reversed })).status, 422, 'not another tenant\'s')

  const copy = await ok(owner.post(`/api/vouchers/designs/${teaDesign.id}/copy`, {}))
  assert.equal(copy.name, 'Afternoon tea (copy)')
  assert.equal(copy.status, 'draft')
  assert.deepEqual(copy.product.item, teaDesign.product.item)
  assert.equal((await ok(owner.get('/api/vouchers/designs'))).at(-1).id, copy.id, 'last in the list')
  assert.deepEqual(await ok(owner.delete('/api/vouchers/designs/' + copy.id)), { ok: true })
  assert.equal((await owner.get('/api/vouchers/designs/' + copy.id)).status, 404)

  // A design with a voucher: it keeps its kind and can't be deleted (retire it).
  await withTenant(ids.a, async tx => {
    const c = await newCode(tx, ids.a)
    const no = await nextVoucherNo(tx, ids.a)
    await tx`
      INSERT INTO vouchers (tenant_id, voucher_no, design_id, kind, form, status, code_hash, code_hint, code_secret, face_value_pence, balance_pence)
      VALUES (${ids.a}, ${no}, ${gift.id}, 'money', 'digital', 'pending', ${c.hash}, ${c.hint}, ${seal(c.code)}, 2500, 0)`
  })
  const del = await owner.delete('/api/vouchers/designs/' + gift.id)
  assert.equal(del.status, 409)
  assert.equal(del.json.code, 'has_vouchers')
  const kind = await owner.put('/api/vouchers/designs/' + gift.id, { ...itemDesign({ order_type_ids: [eatIn] }), name: 'Gift card' })
  assert.equal(kind.status, 409)
  assert.equal(kind.json.code, 'kind_locked')
  const retired = await ok(owner.put('/api/vouchers/designs/' + gift.id, { ...money(), status: 'retired' }))
  assert.equal(retired.status, 'retired')
  assert.equal(retired.vouchers, 1)
})

test('codes and numbers: 75 random bits with a check character, stored hashed and sealed; numbers in sequence', async () => {
  const made = await withTenant(ids.a, async tx => {
    const codes = []
    for (let i = 0; i < 20; i++) codes.push(await newCode(tx, ids.a))
    const nos = [await nextVoucherNo(tx, ids.a), await nextVoucherNo(tx, ids.a)]
    return { codes, nos }
  })
  assert.equal(new Set(made.codes.map(c => c.code)).size, 20)
  for (const c of made.codes) {
    assert.equal(normaliseCode(c.code), c.code)
    assert.ok(!/^\d+$/.test(c.code))
    assert.equal(c.hash, codeHash(c.code))
    assert.equal(c.hint, codeHint(c.code))
  }
  for (const no of made.nos) assert.ok(validVoucherNo(no), no)
  assert.equal(Number(made.nos[1].slice(1, 8)), Number(made.nos[0].slice(1, 8)) + 1)
  const [seq] = await sql`SELECT voucher_seq FROM voucher_settings WHERE tenant_id = ${ids.b}`
  assert.equal(Number(seq.voucher_seq), 0, 'another tenant\'s sequence is its own')
})

test('the code and the emails are sealed columns: sealed at start-up if stored plain', async () => {
  const listed = SEALED.filter(s => ['vouchers', 'voucher_sales'].includes(s.table)).map(s => s.table + '.' + s.column).sort()
  assert.deepEqual(listed, ['voucher_sales.buyer_email_secret', 'vouchers.buyer_email_secret', 'vouchers.code_secret', 'vouchers.recipient_email_secret'])
  const [v] = await sql`SELECT id FROM vouchers WHERE tenant_id = ${ids.a} LIMIT 1`
  await sql`UPDATE vouchers SET code_secret = 'PLAINCODE0000001', recipient_email_secret = 'sam@example.test' WHERE id = ${v.id}`
  await sealStoredSecrets()
  const [after] = await sql`SELECT code_secret, recipient_email_secret FROM vouchers WHERE id = ${v.id}`
  assert.ok(isSealed(after.code_secret) && isSealed(after.recipient_email_secret))
  assert.equal(unseal(after.code_secret), 'PLAINCODE0000001')
  // Nothing a route returns carries a code or its hash.
  const all = JSON.stringify(await ok(owner.get('/api/vouchers/designs')))
  assert.ok(!/code_secret|code_hash|PLAINCODE/.test(all))
})

test('the menu link sits straight after Loyalty, once (migration 327 replayed)', async () => {
  const text = fs.readFileSync(new URL('../../migrations/327_vouchers_core.sql', import.meta.url), 'utf8')
  const menuSql = text.match(/WITH anchors AS \([\s\S]*?x\.route = '\/vouchers'\);/)[0]
  await sql`DELETE FROM nav_items WHERE tenant_id = ${ids.a} AND route = '/vouchers'`
  await sql.unsafe(menuSql)
  await sql.unsafe(menuSql)
  const rows = await sql`SELECT route, parent_id, sort_order, module, label FROM nav_items WHERE tenant_id = ${ids.a} AND route IN ('/loyalty', '/vouchers')`
  const loyalty = rows.find(r => r.route === '/loyalty')
  const vouchers = rows.filter(r => r.route === '/vouchers')
  assert.equal(vouchers.length, 1)
  assert.equal(vouchers[0].parent_id, loyalty.parent_id)
  assert.equal(vouchers[0].sort_order, loyalty.sort_order + 1)
  assert.equal(vouchers[0].module, 'vouchers')
  const siblings = await sql`SELECT route, sort_order FROM nav_items WHERE tenant_id = ${ids.a} AND parent_id IS NOT DISTINCT FROM ${loyalty.parent_id} ORDER BY sort_order`
  assert.equal(new Set(siblings.map(s => s.sort_order)).size, siblings.length, 'no two links share a place')
})
