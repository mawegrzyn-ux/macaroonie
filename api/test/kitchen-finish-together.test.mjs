// A Sleeper set to Finish together (migration 323): prep times in
// kds_prep_times, learned from kitchen dish times (the median of each dish's
// own times over 28 trading days, from 10 dishes) or set in Store tech, and
// the dishes sent together held so they finish together. Through the real
// routes: the times learned and set (set over learned), a till order with a
// Finish together Sleeper before a grill and a fryer (the holds kept on the
// dishes, the kitchen screens' tickets and their "at" times, a tap too
// early refused), a printer after the Sleeper printing the fries when they
// wake through the minute sweep, a time changed after the hold moving
// nothing, a Rush, the Sleeper's dishes in the view, the station settings,
// and who may read and change the times (another group's stations and dishes
// refused).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { linkDevice } from './support/devices.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { sequencer } from '../src/services/posSvc.js'
import { loadKitchenConfig, kitchenPrintsDue, learnAllPrepTimes, dishTimesClock, DISH_TIMES_V } from '../src/services/kitchenSvc.js'
import { ulid } from '../../shared/pos/ids.js'
import { flowTimes, stationTickets, stationSettings, PREP_LEARN_MIN } from '../../shared/pos/kitchen.js'
import { OWN_TIME_HOWS } from '../../shared/pos/kitchenTimes.js'
import { businessDate } from '../../shared/pos/reports.js'

let ids, owner, other, V, VB, steakDish, friesDish, plainDish, grill, fryer, pass, wait, printerBox, printer, flowId, till, screen, staffId

async function device(d, method, url, body) {
  const app = await getApp()
  const res = await app.inject({
    method, url,
    headers: {
      authorization: `Device ${d.device_id}.${d.secret}`,
      [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    payload: body !== undefined ? JSON.stringify(body) : undefined,
  })
  let json = null
  try { json = res.json() } catch { json = null }
  return { status: res.statusCode, json, body: res.body }
}
const ev = (type, payload, extra = {}) => ({ id: ulid(), type, payload, client_at: new Date().toISOString(), staff_id: staffId, ...extra })
const line = dish => ({ id: ulid(), item_id: dish.id, section_id: dish.section_id, name: dish.name, qty: 1, unit_price: 900, modifiers: [], vat_rate: 20 })
const checkEvents = (check, lines) => [
  ev('check.opened', { mode: 'tab', tab_name: 'Zft ' + check.slice(-4), number: Math.floor(Math.random() * 9000) + 1 }, { check_id: check }),
  ...lines.map(l => ev('line.added', { line: l }, { check_id: check })),
  ev('lines.sent', { send_id: ulid(), line_ids: lines.map(l => l.id), held_course_ids: [] }, { check_id: check }),
]
/** A till check with these dishes, sent through POST /pos-api/events: { check, lines }. */
async function sendCheck(dishes) {
  const check = ulid()
  const lines = dishes.map(line)
  const r = await device(till, 'POST', '/pos-api/events', { events: checkEvents(check, lines) })
  assert.equal(r.status, 200, r.body)
  for (const x of r.json.results) assert.ok(x.ok, JSON.stringify(x))
  return { check, lines }
}
async function tap(type, payload) {
  const r = await device(screen, 'POST', '/pos-api/events', { events: [{ id: ulid(), type, payload, client_at: new Date().toISOString() }] })
  assert.equal(r.status, 200, r.body)
  return r.json.results[0]
}
const stateOf = async id => (await sql`SELECT state FROM kds_orders WHERE tenant_id = ${ids.a} AND id = ${id}`)[0].state
const itemOf = (state, l) => state.items.find(i => i.id === l.id)
const plus = (iso, secs) => new Date(Date.parse(iso) + secs * 1000).toISOString()
const timeOf = (view, station, dish) => view.times.find(t => t.station_id === station.id && t.item_id === dish.id)
const prepTimes = (client = owner, venue = V) => client.get(`/api/pos/venues/${venue}/prep-times`)
const setTimes = (times, client = owner, venue = V) => client.put(`/api/pos/venues/${venue}/prep-times`, { times })

/** Rows of kitchen dish times for one dish at one station, as the kitchen keeps them (on a kitchen order of their own). */
async function dishTimeRows(station, dish, list) {
  const orderId = 'web-' + crypto.randomUUID()
  await sql`INSERT INTO kds_orders (id, tenant_id, venue_id, source, status, state, last_seq, dish_times_v)
            VALUES (${orderId}, ${ids.a}, ${V}, 'online', 'collected', '{}'::jsonb, 0, ${DISH_TIMES_V})`
  const clock = await dishTimesClock(sql, ids.a, V)
  const today = businessDate(new Date(), clock.timeZone, clock.dayStartsAt)
  for (const [n, r] of list.entries()) {
    const day = new Date(Date.parse(today + 'T12:00:00Z') - (r.daysAgo || 0) * 86400000)
    await sql`
      INSERT INTO kds_dish_times (tenant_id, venue_id, kitchen_order_id, order_source, item_key, part_index, item_id, item_name, station_id, station_name, station_kind,
                                  trading_day, hour, reached_at, done_at, seconds_at_station, how, voided)
      VALUES (${ids.a}, ${V}, ${orderId}, 'online', ${'k' + n}, ${r.part ?? null}, ${dish.id}, ${dish.name}, ${station.id}, ${station.name}, 'prep',
              ${day.toISOString().slice(0, 10)}::date, 12, ${day}, ${new Date(day.getTime() + r.secs * 1000)}, ${r.secs}, ${r.how || 'tapped'}, ${!!r.voided})`
  }
}

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  const filledB = await fillTenant(B.owner, ids.b, { mark: 'Yft', slug: 'yft' })
  assert.deepEqual(filledB.failed, [], 'fixtures B')
  owner = as(A.owner, ids.a)
  other = as(B.owner, ids.b)
  V = filled.ids.venue
  VB = filledB.ids.venue
  const menu = await ok(owner.get('/api/menus/' + filled.ids.menu))
  const all = menu.sections.flatMap(s => s.items.map(i => ({ ...i, section_id: s.id })))
  ;[steakDish, friesDish] = all.filter(i => i.kind !== 'combo')
  // The meal deal: its one choice is the first dish (the steak here), and it
  // has no prep time of its own anywhere. The flow never names it: it goes
  // where its pick goes, as meal deals usually do.
  plainDish = all.find(i => i.kind === 'combo')
  assert.ok(steakDish && friesDish && plainDish, 'two dishes and a meal deal in the fixtures\' menu')
  assert.equal(plainDish.combo.steps[0].options[0].item_id, steakDish.id, 'the deal\'s choice is the steak')
  grill = await ok(owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'Zft Grill', kind: 'prep' }))
  fryer = await ok(owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'Zft Fryer', kind: 'prep', settings: { show_upcoming: true, extra_mins: 1 } }))
  pass = await ok(owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'Zft Pass', kind: 'expo' }))
  wait = await ok(owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'Zft Together', kind: 'sleeper', settings: { hold_mode: 'together', delay_mins: 20 } }))
  printer = await ok(owner.post(`/api/pos/venues/${V}/printers`, { name: 'Zft Fryer printer', host: '10.0.0.41', port: 9100, columns: 42 }))
  printerBox = await ok(owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'Zft Fryer tickets', kind: 'printer', settings: { printer_id: printer.id } }))
  const flow = await ok(owner.post(`/api/pos/venues/${V}/kds-flows`, { name: 'Zft Together' }))
  flowId = flow.id
  await ok(owner.put(`/api/pos/kds-flows/${flowId}`, {
    links: [
      { from: null, to: wait.id, targets: [] },
      { from: wait.id, to: grill.id, targets: [{ kind: 'item', id: steakDish.id }] },
      { from: wait.id, to: fryer.id, targets: [{ kind: 'item', id: friesDish.id }] },
      { from: wait.id, to: printerBox.id, targets: [{ kind: 'item', id: friesDish.id }] },
      { from: grill.id, to: pass.id, targets: [] },
      { from: fryer.id, to: pass.id, targets: [] },
    ],
    layout: {},
  }))
  await ok(owner.put(`/api/pos/venues/${V}/kds-flows/active`, { flow_id: flowId }))
  staffId = filled.ids.staff
  const role = await ok(owner.post('/api/pos/roles', { name: 'Zft Server', permissions: { void: true } }))
  await ok(owner.put(`/api/pos/venues/${V}/staff/${staffId}/pos`, { pos_role_id: role.id, pin: '3692' }))
  till = await linkDevice(owner, V, { kind: 'terminal', name: 'Zft Till' })
  screen = await linkDevice(owner, V, { kind: 'kds', name: 'Zft Screen', settings: {} })
})
after(closeApp)

test('station settings: a Sleeper\'s mode and a prep station\'s extra time are kept and checked', async () => {
  assert.equal(wait.settings.hold_mode, 'together')
  assert.equal(wait.settings.delay_mins, 20)
  assert.equal(fryer.settings.extra_mins, 1)
  assert.equal(grill.settings.extra_mins, 0)
  assert.equal(grill.settings.hold_mode, 'fixed', 'the defaults fill in')
  for (const settings of [{ hold_mode: 'later' }, { extra_mins: 61 }, { extra_mins: -1 }]) {
    const bad = await owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'Zft Bad', kind: 'sleeper', settings })
    assert.equal(bad.status, 400, JSON.stringify(settings))
  }
  const config = await device(screen, 'GET', '/pos-api/config')
  assert.equal(config.json.stations.find(s => s.id === wait.id).settings.hold_mode, 'together', 'kitchen screens know the mode (a Rush wakes on the screen too)')
})

test('learned prep times: the median of each dish\'s own times over 28 trading days, from ' + PREP_LEARN_MIN + ' dishes; a time set is used over it', async () => {
  assert.deepEqual(OWN_TIME_HOWS, ['tapped', 'alone'], 'the times learned from (the index kds_dish_times_own reads these)')
  // What learning has to go on, as the card says it (the fixtures' bumped order is in it too).
  const base = (await ok(prepTimes())).learn
  // The fries at the fryer: 12 times of its own around 3 minutes, and rows that don't count.
  await dishTimeRows(fryer, friesDish, [
    ...[180, 180, 180, 180, 180, 180, 170, 190, 200, 175, 185].map(secs => ({ secs })),
    { secs: 178, how: 'alone' },
    { secs: 900, how: 'with_ticket' }, { secs: 900, how: 'later_station' }, { secs: 999, voided: true },
    { secs: 999, part: 0 }, { secs: 999, daysAgo: 40 },
  ])
  // The steak at the grill: 9 of its own, one short of being used.
  await dishTimeRows(grill, steakDish, Array.from({ length: PREP_LEARN_MIN - 1 }, () => ({ secs: 300, how: 'alone' })))
  let view = await ok(prepTimes())
  assert.equal(timeOf(view, fryer, friesDish), undefined, 'nothing learned until the job or Learn now runs')
  // 12 fries and 9 steaks of their own; with them 2 bumped with the ticket or done
  // at a later station (the voided one, the meal part and the one 40 days ago aren't counted).
  assert.deepEqual([view.learn.own - base.own, view.learn.timed - base.timed], [12 + PREP_LEARN_MIN - 1, 12 + PREP_LEARN_MIN - 1 + 2])
  view = await ok(owner.post(`/api/pos/venues/${V}/prep-times/learn`, {}))
  assert.ok(view.learned >= 2)
  const fries = timeOf(view, fryer, friesDish)
  assert.deepEqual([fries.learned_secs, fries.learned_n, fries.set_secs, fries.used_secs], [180, 12, null, 180])
  const steak = timeOf(view, grill, steakDish)
  assert.deepEqual([steak.learned_secs, steak.learned_n, steak.used_secs], [300, PREP_LEARN_MIN - 1, null], 'too few dishes: not used')
  assert.ok(view.learn.at)
  assert.deepEqual([view.learn.days, view.learn.min], [28, PREP_LEARN_MIN])
  // A time typed by a person is used over the learned one.
  view = await ok(setTimes([{ station_id: grill.id, item_id: steakDish.id, set_secs: 600 }]))
  const set = timeOf(view, grill, steakDish)
  assert.deepEqual([set.set_secs, set.learned_secs, set.used_secs, set.set_by], [600, 300, 600, 'a-owner@test.local'])
  // The nightly job learns every venue's again, and changes nothing typed.
  const r = await learnAllPrepTimes(console)
  assert.ok(r.venues >= 1)
  view = await ok(prepTimes())
  assert.deepEqual([timeOf(view, fryer, friesDish).used_secs, timeOf(view, grill, steakDish).used_secs], [180, 600])
  // The other group's venue learned nothing of these.
  const theirs = await ok(prepTimes(other, VB))
  assert.equal(theirs.times.some(t => t.item_id === friesDish.id || t.station_id === fryer.id), false)
})

test('a till order: the fries wait for the steak, the kitchen screens say when, and the times are kept on the dishes', async () => {
  const { check, lines: [s, f] } = await sendCheck([steakDish, friesDish])
  const state = await stateOf(check)
  const sent = itemOf(state, s).sent_at
  // The steak takes 10 minutes at the grill; the fries 3 minutes plus the fryer's 1 minute extra.
  assert.deepEqual(itemOf(state, s).holds[wait.id], { secs: 0, finish: 600, group: s.id }, 'one group, named by its first dish')
  assert.deepEqual(itemOf(state, f).holds[wait.id], { secs: 360, finish: 240, group: s.id })
  // What the kitchen screens draw from: their config and the orders they sync.
  const config = (await device(screen, 'GET', '/pos-api/config')).json
  const sync = (await device(screen, 'GET', '/pos-api/kitchen/sync?since=0')).json
  const cfg = { enabled: true, stations: Object.fromEntries(config.stations.map(x => [x.id, { ...x, settings: stationSettings(x) }])), flow: config.flow }
  const orders = Object.fromEntries(sync.orders.map(o => [o.id, o]))
  const now = new Date().toISOString()
  const ticket = st => stationTickets(orders, cfg.stations[st.id], now, cfg).find(t => t.order.id === check)
  assert.equal(ticket(grill).items[0].state, 'active', 'the grill starts the steak now')
  const atFryer = ticket(fryer)
  assert.equal(atFryer.sleeping_until, plus(sent, 360), 'the fryer\'s screen shows the fries "at" their wake')
  assert.deepEqual(atFryer.items[0].sleeps, [{ station_id: wait.id, until: plus(sent, 360) }])
  const atPass = ticket(pass)
  assert.deepEqual(atPass.items.find(i => i.id === f.id).sleeps, [{ station_id: wait.id, until: plus(sent, 360) }])
  // The fryer can't do them yet.
  const early = await tap('kitchen.item_done', { order_id: check, station_id: fryer.id, item_id: f.id, done: true })
  assert.equal(early.ok, false)
  assert.match(early.error, /Still at Zft Together/)
  // Nothing printed for the fries yet: the printer after the Sleeper waits for the wake.
  assert.equal((await sql`SELECT count(*)::int AS n FROM pos_print_jobs WHERE tenant_id = ${ids.a} AND kitchen_order_id = ${check}`)[0].n, 0)

  // A time changed after the hold, and learned again, move nothing already held.
  await ok(setTimes([{ station_id: fryer.id, item_id: friesDish.id, set_secs: 60 }]))
  await ok(owner.post(`/api/pos/venues/${V}/prep-times/learn`, {}))
  const kcfg = await loadKitchenConfig(sql, ids.a, V)
  assert.equal(kcfg.prep_times[fryer.id][friesDish.id], 60, 'the sequencer\'s config has the new time')
  const kept = await stateOf(check)
  assert.equal(flowTimes(itemOf(kept, f), kcfg, now).wakes(wait.id), plus(sent, 360))
  // Dishes sent after it follow it: 10 minutes less 1 + 1.
  const next = await sendCheck([steakDish, friesDish])
  assert.equal(itemOf(await stateOf(next.check), next.lines[1]).holds[wait.id].secs, 480)

  // A Rush wakes the held fries at once.
  const rush = await tap('kitchen.priority', { order_id: check, on: true })
  assert.ok(rush.ok, rush.error)
  const rushed = await stateOf(check)
  const later = new Date(Date.now() + 1000).toISOString()
  assert.ok(Date.parse(flowTimes(itemOf(rushed, f), kcfg, later).wakes(wait.id)) <= Date.parse(later))
  const done = await tap('kitchen.item_done', { order_id: check, station_id: fryer.id, item_id: f.id, done: true })
  assert.ok(done.ok, done.error)
})

test('a printer after the Sleeper prints the fries when they wake, through the minute sweep', async () => {
  // Sent ten minutes ago (the sequencer's clock pinned): the fries' 8 minute wait is over now.
  const sentAt = new Date(Date.now() - 10 * 60_000)
  const check = ulid()
  const lines = [steakDish, friesDish].map(line)
  const seq = sequencer(ids.a, V)
  for (const e of checkEvents(check, lines)) {
    const r = await seq.submit({ ...e, venue_id: V, device_id: till.device_id, client_at: sentAt.toISOString() }, { now: sentAt })
    assert.ok(r.ok, r.error)
    assert.equal((r.jobs || []).filter(j => j.printer_id === printer.id).length, 0, 'nothing for the fryer printer at the send')
  }
  const state = await stateOf(check)
  assert.equal(itemOf(state, lines[1]).holds[wait.id].secs, 480)
  assert.equal(await kitchenPrintsDue(), 1, 'the sweep prints at this venue')
  const jobs = await sql`SELECT printer_id, kind, station_id FROM pos_print_jobs WHERE tenant_id = ${ids.a} AND kitchen_order_id = ${check}`
  assert.deepEqual(jobs.map(j => [j.printer_id, j.kind, j.station_id]), [[printer.id, 'kitchen', printerBox.id]])
  const printed = await stateOf(check)
  assert.equal(itemOf(printed, lines[1]).printed[printerBox.id] >= plus(sentAt.toISOString(), 480), true, 'printed at or after the wake')
  assert.equal(await kitchenPrintsDue(), 0, 'printed once')
})

test('the view: the dishes each station and the Sleeper get, with their times to finish', async () => {
  await ok(setTimes([{ station_id: fryer.id, item_id: friesDish.id, set_secs: null }]))
  const view = await ok(prepTimes())
  assert.deepEqual(view.stations.map(s => s.name).filter(n => n.startsWith('Zft')), ['Zft Grill', 'Zft Fryer'])
  assert.equal(view.stations.find(s => s.id === fryer.id).extra_mins, 1)
  assert.ok(view.dishes.some(d => d.id === steakDish.id))
  assert.ok(view.reach[grill.id].includes(steakDish.id))
  assert.deepEqual(view.reach[fryer.id].filter(id => [friesDish.id, plainDish.id].includes(id)), [friesDish.id])
  assert.ok(view.reach[grill.id].includes(plainDish.id), 'the meal deal is sent to the grill with its steak')
  const z = view.sleepers.find(x => x.id === wait.id)
  assert.deepEqual([z.hold_mode, z.delay_mins], ['together', 20])
  const of = dish => z.dishes.find(d => d.item_id === dish.id)
  assert.deepEqual(of(steakDish), { item_id: steakDish.id, stations: [grill.id], missing: [], finish_secs: 600, before: null })
  assert.deepEqual(of(friesDish), { item_id: friesDish.id, stations: [fryer.id], missing: [], finish_secs: 240, before: null }, 'learned 3:00, the set time cleared, plus the extra minute')
  assert.deepEqual(of(plainDish), { item_id: plainDish.id, stations: [grill.id], missing: [grill.id], finish_secs: null, before: null }, 'no prep time of its own at the grill: not held')
  // A cleared time with nothing learned goes from the table.
  await ok(setTimes([{ station_id: fryer.id, item_id: plainDish.id, set_secs: 90 }]))
  await ok(setTimes([{ station_id: fryer.id, item_id: plainDish.id, set_secs: null }]))
  assert.equal((await sql`SELECT count(*)::int AS n FROM kds_prep_times WHERE tenant_id = ${ids.a} AND station_id = ${fryer.id} AND item_id = ${plainDish.id}`)[0].n, 0)
})

test('a meal deal: the kitchen, the prep times view and the flow designer\'s setup send it where its pick goes', async () => {
  const pick = { step: 'Main', item_id: steakDish.id, section_id: steakDish.section_id, name: steakDish.name, modifiers: [], upcharge: 0 }
  const sendDeal = async (dishes = []) => {
    const check = ulid()
    const deal = { ...line(plainDish), combo: [pick] }
    const lines = [deal, ...dishes.map(line)]
    const r = await device(till, 'POST', '/pos-api/events', { events: checkEvents(check, lines) })
    assert.equal(r.status, 200, r.body)
    for (const x of r.json.results) assert.ok(x.ok, JSON.stringify(x))
    return itemOf(await stateOf(check), deal)
  }
  const item = await sendDeal()
  assert.deepEqual(Object.keys(item.route).sort(), [wait.id, grill.id, pass.id].sort(), 'at the grill with its steak')
  assert.deepEqual(item.holds[wait.id], { secs: 0, finish: null, group: item.id }, 'no time of its own at the grill: not held, as the view says')
  // The setup the designer's Check a dish routes from gives the deal its choices.
  const setup = await ok(owner.get(`/api/pos/venues/${V}/setup`))
  const ofSetup = id => setup.items.find(i => i.id === id)
  assert.deepEqual(ofSetup(plainDish.id).picks, [{ item_id: steakDish.id, section_id: steakDish.section_id }])
  assert.equal(ofSetup(steakDish.id).picks, undefined)
  assert.equal('combo' in ofSetup(plainDish.id), false, 'only its choices go to the page')
  // With a time of its own at the grill it is held like any dish, and the view says so.
  await ok(setTimes([{ station_id: grill.id, item_id: plainDish.id, set_secs: 300 }]))
  const view = await ok(prepTimes())
  assert.equal(view.sleepers.find(x => x.id === wait.id).dishes.find(d => d.item_id === plainDish.id).finish_secs, 300)
  const held = await sendDeal([steakDish])
  assert.deepEqual(held.holds[wait.id], { secs: 300, finish: 300, group: held.id }, 'the steak takes 10 minutes, the deal 5')
  await ok(setTimes([{ station_id: grill.id, item_id: plainDish.id, set_secs: null }]))
})

test('who may read and change prep times; another group\'s venue, stations and dishes are refused', async () => {
  // Store tech view reads; manage changes. Operators have no Store tech.
  const role = await ok(owner.post('/api/access/roles', { key: 'zft_view', label: 'Store tech view', permissions: { pos_setup: 'view' } }))
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id) VALUES (${ids.a}, 'zft-view@test.local', 'operator', 'zft-view', ${role.id})`
  const viewer = as('zft-view', ids.a)
  await ok(prepTimes(viewer))
  assert.equal((await setTimes([{ station_id: grill.id, item_id: steakDish.id, set_secs: 1 }], viewer)).status, 403)
  assert.equal((await viewer.post(`/api/pos/venues/${V}/prep-times/learn`, {})).status, 403)
  assert.equal((await prepTimes(as(A.operator, ids.a))).status, 403)
  // Bad bodies.
  assert.equal((await setTimes([{ station_id: grill.id, item_id: steakDish.id, set_secs: 99999 }])).status, 400)
  assert.equal((await setTimes([{ station_id: grill.id, item_id: steakDish.id, set_secs: 1 }, { station_id: grill.id, item_id: steakDish.id, set_secs: 2 }])).status, 400)
  assert.equal((await setTimes([])).status, 400)
  // Not a prep station, or not this venue's.
  assert.equal((await setTimes([{ station_id: pass.id, item_id: steakDish.id, set_secs: 60 }])).status, 422)
  // Another group: this venue is none of theirs; this group's station and dish aren't theirs at their venue.
  assert.equal((await prepTimes(other)).status, 404)
  assert.equal((await setTimes([{ station_id: grill.id, item_id: steakDish.id, set_secs: 60 }], other)).status, 404)
  const theirs = await ok(prepTimes(other, VB))
  const theirStation = theirs.stations[0]
  assert.ok(theirStation, 'their fixtures\' prep station')
  assert.equal((await setTimes([{ station_id: grill.id, item_id: steakDish.id, set_secs: 60 }], other, VB)).status, 422)
  assert.equal((await setTimes([{ station_id: theirStation.id, item_id: steakDish.id, set_secs: 60 }], other, VB)).status, 422, 'not a dish of theirs')
  const ours = await ok(prepTimes())
  assert.equal(timeOf(ours, grill, steakDish).set_secs, 600, 'unchanged')
})

test('learning and saving prep times at the same moment: one waits for the other, neither fails (the job neither)', async () => {
  // 40 dishes at the grill, each with 12 times of its own: learning locks every one of the venue's rows.
  const dishes = await sql`
    INSERT INTO menu_items (tenant_id, section_id, name, sort_order)
    SELECT ${ids.a}, ${steakDish.section_id}, 'Zft Lock ' || n, 900 + n FROM generate_series(1, 40) n
    RETURNING id`
  const dishIds = dishes.map(d => d.id)
  const orderId = 'web-' + crypto.randomUUID()
  await sql`INSERT INTO kds_orders (id, tenant_id, venue_id, source, status, state, last_seq, dish_times_v)
            VALUES (${orderId}, ${ids.a}, ${V}, 'online', 'collected', '{}'::jsonb, 0, ${DISH_TIMES_V})`
  const clock = await dishTimesClock(sql, ids.a, V)
  const day = businessDate(new Date(), clock.timeZone, clock.dayStartsAt)
  await sql`
    INSERT INTO kds_dish_times (tenant_id, venue_id, kitchen_order_id, order_source, item_key, item_id, item_name, station_id, station_name, station_kind,
                                trading_day, hour, reached_at, done_at, seconds_at_station, how)
    SELECT ${ids.a}, ${V}, ${orderId}, 'online', i.id || '-' || k, i.id, i.name, ${grill.id}, ${grill.name}, 'prep',
           ${day}::date, 12, ${day}::date + time '12:00', ${day}::date + time '12:00' + make_interval(secs => 100 + k), 100 + k, 'tapped'
      FROM menu_items i CROSS JOIN generate_series(1, 12) k
     WHERE i.tenant_id = ${ids.a} AND i.id = ANY(${dishIds}::uuid[])`
  // The pairs in a different order each time, as a person's edits come.
  const shuffled = () => dishIds.map(id => [Math.random(), id]).sort((a, b) => a[0] - b[0]).map(([, id]) => id)
  const times = n => shuffled().map(id => ({ station_id: grill.id, item_id: id, set_secs: 60 + n }))
  const failed = []
  for (let n = 0; n < 15; n++) {
    const [learn, save] = await Promise.all([owner.post(`/api/pos/venues/${V}/prep-times/learn`, {}), setTimes(times(n))])
    if (learn.status !== 200 || save.status !== 200) failed.push([n, learn.status, save.status])
  }
  assert.deepEqual(failed, [], 'Learn now and Save prep times pressed together')
  // The nightly job with a save: the venue is learned, the save kept.
  const warned = []
  const log = { warn: (o, msg) => warned.push(msg + ': ' + (o?.err?.message || '')) }
  for (let n = 15; n < 25; n++) {
    const [, save] = await Promise.all([learnAllPrepTimes(log), setTimes(times(n))])
    if (save.status !== 200) failed.push([n, 'job', save.status])
  }
  assert.deepEqual([failed, warned], [[], []], 'the job and a save together')
  const view = await ok(prepTimes())
  const ours = view.times.filter(t => dishIds.includes(t.item_id))
  assert.equal(ours.length, 40)
  assert.deepEqual([...new Set(ours.map(t => [t.set_secs, t.learned_n, t.used_secs].join()))], ['84,12,84'], 'every dish: the last time set, 12 learned')
  await sql`DELETE FROM kds_prep_times WHERE tenant_id = ${ids.a} AND item_id = ANY(${dishIds}::uuid[])`
  await sql`DELETE FROM kds_orders WHERE tenant_id = ${ids.a} AND id = ${orderId}`
  await sql`DELETE FROM menu_items WHERE tenant_id = ${ids.a} AND id = ANY(${dishIds}::uuid[])`
})
