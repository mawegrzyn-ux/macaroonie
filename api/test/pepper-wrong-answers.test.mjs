// Pepper's answers that were wrong, one by one (1 Jan 2027, no migration;
// docs/claude/outstanding/pepper.md 860): a figure that wasn't the page's, a
// gap that read as nothing, a record that couldn't be found by the name on it.
// The allergy answers are in allergen-lookup.test.mjs, a dish's margin with an
// option in recipe-links.test.mjs, a guest's price in pepper-guest-menu.test.mjs.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, getApp, closeApp, sql } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { sellTwoDays } from './support/tillDays.mjs'
import { makeContext } from '../src/ai/context.js'
import { audienceTools, parseInput } from '../src/ai/tools/index.js'
import { ulid } from '../../shared/pos/ids.js'

const quiet = { info() {}, warn() {}, error() {}, debug() {}, child() { return this } }
let ids, owner, V, venue, V2, filled, app
const tool = name => audienceTools('staff').find(t => t.name === name)
const ctxOf = extra => makeContext({
  app, channel: 'staff_chat', tenantId: ids.a, log: quiet, auth: { authorization: 'Bearer test:' + A.owner },
  principal: { sub: A.owner, email: A.owner + '@test.local' }, actor: A.owner + '@test.local', ...extra,
})
const run = (name, input = {}, extra) => tool(name).run(ctxOf(extra), parseInput(tool(name), input))
const card = (name, input = {}) => tool(name).describe(ctxOf(), parseInput(tool(name), input))
const pounds = p => '£' + (p / 100).toFixed(2)

before(async () => {
  ids = await resetAndSeed()
  app = await getApp()
  filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  V = filled.ids.venue; V2 = filled.ids.venue2
  ;[venue] = await sql`SELECT id, name, timezone FROM venues WHERE id = ${V}`
  await sellTwoDays({ owner, tenantId: ids.a, filled })
})
after(closeApp)

test('till_day: streams and order types are net, as on the Z, and an open day says whether it fills the cash-up', async () => {
  const days = await ok(owner.get(`/api/pos/venues/${V}/days?limit=10`))
  const open = days.find(d => !d.closed_at)
  assert.ok(open, 'the second day is open')
  const day = await ok(owner.get(`/api/pos/venues/${V}/days/${open.id}`))
  const out = await run('till_day', { venue: V, date: open.business_date })
  const f = day.figures
  const named = (list, map) => list.map(x => (x.id ? day.names[map][x.id] : 'None') + ': ' + pounds(x.net))
  assert.deepEqual(out.revenue_streams, named(f.revenue_streams, 'revenue_streams'))
  assert.equal(f.revenue_streams.reduce((n, s) => n + s.net, 0), f.sales.net, 'they add up to the net sales')
  assert.deepEqual(out.order_types, f.order_types.map(t => day.names.order_types[t.id] + ': ' + t.checks + (t.checks === 1 ? ' check' : ' checks') + ', ' + pounds(t.net)))
  assert.match(out.net_note, /net, as on the Z/)
  const fill = on => sql`UPDATE pos_settings SET recon_auto_fill = ${on} WHERE venue_id = ${V}`
  await fill(true)
  assert.equal((await run('till_day', { venue: V, date: open.business_date })).cash_recon, 'fills when the day is closed')
  await fill(false)
  assert.match((await run('till_day', { venue: V, date: open.business_date })).cash_recon, /^not filled by itself/)
  await fill(true)
})

test('till_checks: a busy day says how many checks there were, not how many it lists', async () => {
  const [day] = await ok(owner.get(`/api/pos/venues/${V}/days?limit=1`))
  const few = await run('till_checks', { venue: V, date: day.business_date })
  assert.equal(few.count, day.checks + (day.checks === 1 ? ' check' : ' checks'))
  assert.equal(few.note, undefined)
  const [one] = await sql`SELECT * FROM pos_checks WHERE day_id = ${day.id} LIMIT 1`
  const made = Array.from({ length: 301 }, () => ulid())
  await sql`INSERT INTO pos_checks SELECT (jsonb_populate_record(NULL::pos_checks, to_jsonb(c) || jsonb_build_object('id', n.id, 'number', 90000 + n.i, 'number_code', NULL))).*
              FROM pos_checks c, unnest(${made}::text[]) WITH ORDINALITY AS n(id, i) WHERE c.id = ${one.id}`
  const many = await run('till_checks', { venue: V, date: day.business_date })
  assert.equal(many.checks.length, 300)
  assert.equal(many.count, (day.checks + 301) + ' checks')
  assert.match(many.note, /latest 300/)
  assert.equal((await run('till_checks', { venue: V, date: day.business_date, status: one.status })).count, 'more than 300')
  await sql`DELETE FROM pos_checks WHERE id = ANY(${made}::text[])`
})

test('online orders: a step that doesn\'t fit is refused in whole words, and the waiting ones are named', async () => {
  const [o] = await sql`SELECT id, order_number, status, guest_name, service_date::text AS day FROM orders WHERE venue_id = ${V} ORDER BY created_at LIMIT 1`
  assert.ok(o, 'the fixtures place an order')
  const put = (status, day) => sql`UPDATE orders SET status = ${status}, service_date = ${day}::date WHERE id = ${o.id}`
  await put('completed', o.day)
  const say = { ready: 'marked ready', preparing: 'marked preparing', collected: 'marked collected', reject: 'turned down', cancel: 'cancelled', accept: 'accepted' }
  for (const [action, words] of Object.entries(say)) {
    await assert.rejects(card('update_online_order', { venue: V, order: String(o.order_number), date: o.day, action, reason: 'x' }), err => err.message.endsWith('it can\'t be ' + words + '.'), action)
  }
  const { today } = await ok(owner.get(`/api/stock/venues/${V}/waste/pickers`))
  await put('placed', today)
  const t = (await run('my_tasks', { venue: V, date: today })).tasks.find(x => /online orders? waiting to be accepted$/.test(x.task))
  assert.ok(t, 'it is on the list')
  assert.ok(t.detail.includes('#' + o.order_number + ' ' + o.guest_name), t.detail)
  await put(o.status, o.day)
})

test('pause_online_orders: the card says when guests get last time\'s message, and Undo can take a new one off', async () => {
  const message = async () => (await sql`SELECT pause_message FROM ordering_settings WHERE venue_id = ${V}`)[0]?.pause_message ?? null
  const was = await message()
  await sql`UPDATE ordering_settings SET pause_message = NULL, is_paused = false WHERE venue_id = ${V}`
  assert.deepEqual((await card('pause_online_orders', { venue: V, paused: true })).lines, [venue.name, 'No message for guests'])
  const done = await run('pause_online_orders', { venue: V, paused: true, message: 'The oven is down' })
  assert.equal(await message(), 'The oven is down')
  await tool('pause_online_orders').inverse(ctxOf(), done._undo)
  assert.equal(await message(), null, 'there was none before')
  await run('pause_online_orders', { venue: V, paused: true, message: 'The oven is down' })
  await run('pause_online_orders', { venue: V, paused: false })
  assert.equal(await message(), 'The oven is down', 'kept while it isn\'t said again, as on the page')
  assert.deepEqual((await card('pause_online_orders', { venue: V, paused: true })).lines, [venue.name, 'Message for guests, the one from last time: The oven is down'])
  await run('pause_online_orders', { venue: V, paused: true, message: '' })
  assert.equal(await message(), null, 'empty words take it off')
  await sql`UPDATE ordering_settings SET pause_message = ${was}, is_paused = false WHERE venue_id = ${V}`
})

test('my_tasks: an area that couldn\'t be read is said, never passed off as nothing to do', async () => {
  const feed = { day: 'Today', now: '10:00', date: '2027-01-01', counts: {}, tasks: [], aside: [], errors: [{ area: 'food_safety', message: 'Couldn\'t load this part' }] }
  const broken = { inject: async () => ({ statusCode: 200, json: () => feed }) }
  const out = await run('my_tasks', { venue: V }, { app: broken })
  assert.deepEqual(out.couldnt_load.areas, ['food_safety'])
  assert.match(out.couldnt_load.why, /never that nothing is due there/)
  assert.equal(out.note, 'Nothing to do on the list. Part of it couldn\'t be read.')
  delete feed.errors
  assert.equal((await run('my_tasks', { venue: V }, { app: broken })).couldnt_load, undefined)
})

test('gift vouchers: found by the name it is from, used only when somebody used it, and no card for one that can\'t be sent', async () => {
  const designs = await ok(owner.get('/api/vouchers/designs'))
  const money = designs.find(d => d.kind === 'money' && d.status === 'on_sale')
  const issue = body => ok(owner.post('/api/vouchers/issue', { design_id: money.id, amount_pence: 2500, count: 1, paid_by: 'bank_transfer', ...body })).then(r => r.vouchers[0])
  const gift = await issue({ buyer: { name: 'Zqx Payer', email: 'payer@zqx.test' }, recipient: { name: 'Zqx Lucky', email: 'lucky@zqx.test' }, from_name: 'Auntie Zqxmo' })
  const found = await run('find_voucher', { name: 'Auntie Zqxmo' })
  assert.deepEqual(found.vouchers.map(v => [v.voucher, v.from, v.for]), [[gift.voucher_no, 'Auntie Zqxmo', 'Zqx Lucky']])

  const plain = await issue({ buyer: { name: 'Zqx Walker' } })
  await assert.rejects(card('resend_voucher', { voucher: plain.voucher_no }), /no email address on file/)
  // A gift that went to its recipient goes to nobody else once their email is gone.
  await sql`UPDATE vouchers SET recipient_email_hash = NULL, recipient_email_hint = NULL WHERE id = ${gift.id}`
  await sql`UPDATE voucher_emails SET sent_at = now() WHERE voucher_id = ${gift.id} AND to_role = 'recipient'`
  assert.equal((await ok(owner.get('/api/vouchers/' + gift.id))).sent_to_recipient, true)
  await assert.rejects(card('resend_voucher', { voucher: gift.voucher_no }), /went to its recipient/)

  // The value of an item voucher with no use left, by what became of it.
  const value = async set => {
    await sql`UPDATE vouchers SET kind = 'item', uses_left = 0, status = ${set.status}, last_used_at = ${set.used ?? null}, expires_at = ${set.expires ?? null} WHERE id = ${plain.id}`
    return (await run('find_voucher', { number: plain.voucher_no })).vouchers[0].value
  }
  const past = new Date(Date.now() - 5 * 86400_000)
  assert.equal(await value({ status: 'used', used: past }), 'used')
  assert.equal(await value({ status: 'expired', expires: past }), 'never used')
  assert.equal(await value({ status: 'cancelled' }), 'never used')
})

test('a booking is found by every reference it goes by, and shown by the one on its panel', async () => {
  const [b] = await sql`SELECT b.id, b.reference, b.guest_name, v.name AS venue_name FROM bookings b JOIN venues v ON v.id = b.venue_id WHERE b.tenant_id = ${ids.a} AND b.starts_at > now() ORDER BY b.starts_at LIMIT 1`
  const email = b.venue_name.slice(0, 2).toUpperCase() + '-' + b.id.slice(0, 4).toUpperCase()
  for (const ref of [b.reference, '#' + b.reference.toLowerCase(), b.id.slice(0, 8), email]) {
    assert.equal((await run('get_booking', { booking: ref })).booking_id, b.id, ref)
    const found = await run('find_bookings', { search: ref })
    assert.ok(found.bookings.some(x => x.booking_id === b.id && x.reference === b.reference), ref)
  }
  await assert.rejects(run('get_booking', { booking: 'ZZ-0000' }), /not found/)
  await assert.rejects(run('get_booking', { booking: 'the one tonight' }), /a reference: 8 characters/)
})

test('a customer\'s visits are the page\'s: the bookings they came to and those counted before', async () => {
  const c = await ok(owner.post('/api/customers', { name: 'Zqx Regular', email: 'regular@zqx.test', visit_count: 3 }))
  const [b] = await sql`SELECT * FROM bookings WHERE tenant_id = ${ids.a} LIMIT 1`
  const made = []
  for (const [days, status] of [[-20, 'checked_out'], [-10, 'confirmed'], [-5, 'no_show'], [-4, 'cancelled'], [20, 'confirmed']]) {
    const [row] = await sql`INSERT INTO bookings SELECT (jsonb_populate_record(NULL::bookings, to_jsonb(x) || ${sql.json({
      customer_id: c.id, status, guest_name: 'Zqx Regular',
    })} || jsonb_build_object('id', gen_random_uuid(), 'reference', upper(substring(gen_random_uuid()::text, 1, 8)), 'manage_token', gen_random_uuid(),
      'starts_at', now() + ${days + ' days'}::interval, 'ends_at', now() + ${days + ' days'}::interval + interval '1 hour'))).* FROM bookings x WHERE x.id = ${b.id} RETURNING id`
    made.push(row.id)
  }
  const page = (await ok(owner.get('/api/customers?q=' + encodeURIComponent('Zqx Regular') + '&offset=0&limit=25'))).rows[0]
  assert.equal(page.visits, 5, 'the page\'s own')
  assert.equal((await run('find_customers', { search: 'Zqx Regular' })).customers[0].visits, 5)
  assert.equal((await run('customer_details', { customer: 'Zqx Regular' })).visits, 5)
  await sql`DELETE FROM bookings WHERE id = ANY(${made}::uuid[])`
})

test('publish_menu: what goes live is what the card listed, when it said', async () => {
  const m = await ok(owner.post('/api/menus', { name: 'Zqx evening', slug: 'zqx-evening' }))
  const dish = price => ok(owner.patch('/api/menus/' + m.id, { ...body, sections: [{ title: 'Mains', items: [{ name: 'Zqx stew', price_pence: price }] }] }))
  const { menuSaveBody } = await import('../src/routes/menus.js')
  let body = menuSaveBody(await ok(owner.get('/api/menus/' + m.id)))
  await dish(900)
  const now = await card('publish_menu', { menu: 'Zqx evening' })
  assert.ok(now.pin.seen)
  assert.equal(now.pin.date, undefined)
  await dish(100)
  await assert.rejects(run('publish_menu', { menu: 'Zqx evening', ...now.pin }), /draft changed since this card was made/)
  const again = await card('publish_menu', { menu: 'Zqx evening' })
  assert.match((await run('publish_menu', { menu: 'Zqx evening', ...again.pin })).message, /^Published/)
  // A time with no day is that day's, however long the card waits.
  await dish(950)
  const { localParts } = await import('../src/ai/tools/util.js')
  const soon = localParts(new Date(Date.now() + 20 * 60_000), venue.timezone), here = localParts(new Date(), venue.timezone)
  if (soon.date === here.date) assert.equal((await card('publish_menu', { menu: 'Zqx evening', time: soon.time })).pin.date, here.date)
  await assert.rejects(run('publish_menu', { menu: 'Zqx evening', date: '2026-12-01', time: '18:00' }), /has passed/)
})

test('waste with no price paid is "not known", never £0.00, and a part of it says what it leaves out', async () => {
  const days = { venue: V, days: 7 }
  const s = { from: '2027-01-01', to: '2027-01-07', by: 'reason', till_voids: 0, rows: [{ label: 'Burnt', entries: 2, value: null, unvalued: 2 }] }
  const answer = body => run('waste_summary', days, { app: { inject: async () => ({ statusCode: 200, json: () => ({ ...s, ...body }) }) } })
  assert.match((await answer({ entries: 2, value: 0, unvalued: 2 })).value, /^not known/)
  const part = await answer({ entries: 3, value: 4.5, unvalued: 1 })
  assert.equal(part.value, '£4.50')
  assert.match(part.value_leaves_out, /^1 entry with no price paid yet/)
  assert.equal(part.rows[0].with_no_price, 2)
  const whole = await answer({ entries: 3, value: 4.5, unvalued: 0, rows: [] })
  assert.equal(whole.value_leaves_out, undefined)
  // The route's own count of what its value leaves out.
  const real = await ok(owner.get(`/api/stock/venues/${V}/waste/summary?days=90`))
  assert.equal(typeof real.unvalued, 'number')
  assert.ok(real.unvalued <= real.entries)
})

test('a cash-up day: a nought is an empty box, on the day and on the card that sends it in', async () => {
  const date = '2026-11-03'
  const config = await ok(owner.get(`/api/venues/${V}/cash-recon/config`))
  const income = config.income_sources.filter(x => x.is_active), channels = config.payment_channels.filter(x => x.is_active), sc = config.sc_sources.filter(x => x.is_active)
  const save = first => ok(owner.put(`/api/venues/${V}/cash-recon/daily/${date}`, {
    income: income.map((x, i) => ({ source_id: x.id, gross_amount: i ? 0 : first })), takings: channels.map(x => ({ channel_id: x.id, amount: 0 })), sc: sc.map(x => ({ source_id: x.id, amount: 0 })),
  }))
  await save(0)
  const all = income.length + channels.length + sc.length
  const empty = await run('cash_day', { venue: V, date })
  assert.equal(empty.not_entered.length, all, JSON.stringify(empty))
  assert.deepEqual(empty.income, [])
  assert.ok((await card('submit_cash_day', { venue: V, date })).warnings.some(w => /^Nothing is entered for this day/.test(w)))
  await save(120)
  assert.equal((await run('cash_day', { venue: V, date })).not_entered.length, all - 1)
  assert.ok((await card('submit_cash_day', { venue: V, date })).warnings.some(w => /^Not entered, or nought: /.test(w)))
})

test('a notice never goes up with nothing to say', async () => {
  await run('set_website_banner', { on: true, text: 'Closed today: power cut' })
  await run('set_website_banner', { on: false })
  await run('set_website_banner', { on: true, text: '' })
  const site = await ok(owner.get('/api/website/tenant-site'))
  assert.deepEqual([site.banner_enabled, site.banner_text], [true, 'Closed today: power cut'], 'as the card said')
  await ok(owner.patch('/api/website/tenant-site', { banner_enabled: false, banner_text: null }))
  await assert.rejects(run('set_website_banner', { on: true, text: '' }), /What should the notice say/)
})

test('a screen was last seen in its own venue\'s time', async () => {
  const at = '2026-11-20T12:00:00.000Z'
  const screens = [{ name: 'Left', short_code: 'A1', venue_id: V2, venue_name: 'Second', paired: true, online: true, last_seen_at: at }]
  const [{ timezone }] = await sql`SELECT timezone FROM venues WHERE id = ${V2}`
  await sql`UPDATE venues SET timezone = 'Asia/Dubai' WHERE id = ${V2}`
  const out = await run('screens_status', {}, { app: { inject: async ({ url }) => ({ statusCode: 200, json: () => (url.endsWith('/messages') ? [] : { screens }) }) } })
  assert.match(out.screens[0].last_seen, /16:00$/)
  await sql`UPDATE venues SET timezone = ${timezone} WHERE id = ${V2}`
})

test('a rule\'s choice can be said in words, a schedule keeps its task on Home, a new location goes by its name', async () => {
  const { TRIGGERS } = await import('../../shared/rules.js')
  const [trigger, key, choices] = Object.entries(TRIGGERS).flatMap(([t, d]) => Object.entries(d.conditions).filter(([, c]) => c.type === 'choice').map(([k, c]) => [t, k, c.choices]))[0]
  const [value, label] = Object.entries(choices)[1]
  const rule = await ok(owner.post('/api/ai/rules', { rule: { name: 'Zqx rule', trigger, conditions: { [key]: Object.keys(choices)[0] }, action_tool: 'add_hs_action', action_input: { task: 'Look at it' }, per_day: 3 } }))
  await run('change_rule', { rule: 'Zqx rule', conditions: { [key]: label.toUpperCase() } })
  assert.equal((await sql`SELECT conditions FROM pepper_rules WHERE id = ${rule.id}`)[0].conditions[key], value)
  await assert.rejects(card('change_rule', { rule: 'Zqx rule', conditions: { [key]: 'nothing like it' } }), /is one of/)

  const names = [{ id: '00000000-0000-4000-8000-000000000001', title: 'New venue', name: 'Leeds Dock', status: 'draft', updated_at: '2027-01-01' }, { id: '00000000-0000-4000-8000-000000000002', title: 'New venue', name: '', status: 'draft', updated_at: '2027-01-01' }]
  const list = await run('location_openings', {}, { app: { inject: async () => ({ statusCode: 200, json: () => names }) } })
  assert.deepEqual(list.openings.map(o => o.title), ['Leeds Dock', 'New venue'])
})

test('a supplier\'s own way of writing codes is used on an order being filled in', async () => {
  const { supplierInfo } = await import('../src/ai/tools/purchasing.js')
  const [s] = await sql`SELECT id, quick_order FROM suppliers WHERE tenant_id = ${ids.a} LIMIT 1`
  const layout = { separator: ';', joiner: ' x ' }
  await sql`UPDATE suppliers SET quick_order = ${sql.json(layout)} WHERE id = ${s.id}`
  const info = await supplierInfo(ctxOf(), venue, [s.id])
  assert.deepEqual(info[s.id].quick_order, layout)
  await sql`UPDATE suppliers SET quick_order = ${s.quick_order ? sql.json(s.quick_order) : null} WHERE id = ${s.id}`
})

test('an item whose energy is cleared keeps no source for it', async () => {
  const item = await ok(owner.post('/api/inventory/items', { name: 'Zqx barley', base_unit: 'g' }))
  const kept = async () => (await sql`SELECT kcal_per_100g, kcal_source FROM inv_items WHERE id = ${item.id}`)[0]
  await run('update_inventory_item', { item: 'Zqx barley', kcal: 350 })
  assert.equal(Number((await kept()).kcal_per_100g), 350)
  assert.match((await kept()).kcal_source, /^Told to/)
  await run('update_inventory_item', { item: 'Zqx barley', kcal: null })
  assert.deepEqual(await kept(), { kcal_per_100g: null, kcal_source: null })
})
