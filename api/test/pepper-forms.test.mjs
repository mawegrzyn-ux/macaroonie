// Pepper opens forms (open_form, OUTSTANDING 44 item 3): the card comes from
// the server's own result (streamed as it happens and rebuilt from the stored
// conversation), never from the model's words; each form needs View on its
// module; a checklist is picked from the ones due; the staff connector gets a
// link instead of a card.
import test from 'node:test'
import assert from 'node:assert/strict'
import { startFakeClaude } from './support/fake-claude.mjs'

const claude = await startFakeClaude()
const { as, getApp, ok, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')
const { fillTenant } = await import('./support/fixtures.mjs')
const { makeContext } = await import('../src/ai/context.js')
const { audienceTools, parseInput } = await import('../src/ai/tools/index.js')
const { OPEN_FORMS } = await import('../src/ai/tools/forms.js')

let ids, owner, V, venueName, today

function parseSse(body) {
  return body.split('\n\n').filter(Boolean).flatMap(chunk => {
    const data = chunk.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join('\n')
    return data ? [JSON.parse(data)] : []
  })
}
const quiet = { info() {}, warn() {}, error() {}, debug() {} }
async function tool(sub, input, channel = 'staff_chat', said = '') {
  const app = await getApp()
  const ctx = makeContext({
    app, channel, tenantId: ids.a, log: quiet, said,
    auth: { authorization: 'Bearer test:' + sub }, principal: { sub, email: sub + '@test.local' }, actor: sub + '@test.local',
  })
  const t = audienceTools('staff').find(x => x.name === 'open_form')
  return t.run(ctx, parseInput(t, input))
}

test.before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  V = filled.ids.venue
  const venues = await ok(owner.get('/api/venues'))
  venueName = venues.find(v => v.id === V).name
  today = (await ok(owner.get(`/api/ops/today?venue_id=${V}`))).date
})
test.after(async () => { await claude.close(); await closeApp() })

test('one list with the sheet (shared/forms.js), each form with its module, level and page', async () => {
  const { FORMS } = await import('../../shared/forms.js')
  assert.equal(OPEN_FORMS, FORMS, 'open_form reads the shared list itself')
  for (const k of ['cash_up', 'checklist', 'cooking', 'delivery', 'expense', 'holds', 'rota_day', 'sold_out', 'temps', 'wages',
    'order', 'corrective', 'hs_action', 'booking', 'booking_change']) {
    assert.ok(OPEN_FORMS[k], k)
  }
  for (const [k, f] of Object.entries(OPEN_FORMS)) {
    assert.ok(f.module && f.path.startsWith('/') && ['use', 'manage'].includes(f.edit) && f.fields, k)
  }
})

test('a card per form: the day, the week, the venue', async () => {
  const cash = await tool(A.owner, { form: 'cash_up', venue: venueName })
  assert.deepEqual(cash.form_card.ref, { date: today })
  assert.equal(cash.form_card.venue_id, V)
  assert.match(cash.form_card.title, /^Cash-up for /)
  assert.equal(cash.form_card.read_only, false)
  const wages = await tool(A.owner, { form: 'wages', venue: venueName, date: '2026-11-19' })
  assert.deepEqual(wages.form_card.ref, { week: '2026-11-16' }, 'any day names its week')
  const sold = await tool(A.owner, { form: 'sold_out', venue: venueName })
  assert.deepEqual(sold.form_card.ref, {})
  for (const form of ['temps', 'holds', 'cooking', 'delivery', 'expense', 'rota_day']) {
    const r = await tool(A.owner, { form, venue: venueName, date: '2026-11-20' })
    assert.equal(r.form_card.form, form)
    assert.equal(r.form_card.ref.date, '2026-11-20', form)
  }
})

test('a checklist by name, or the one due; an unknown one lists what is due', async () => {
  const due = await ok(owner.get(`/api/checklists/due?venue_id=${V}&date=${today}`))
  const open = due.filter(d => !d.not_required)
  assert.ok(open.length, 'the fixtures have a checklist due')
  const named = await tool(A.owner, { form: 'checklist', venue: venueName, checklist: open[0].template.name })
  assert.equal(named.form_card.ref.template.id, open[0].template.id)
  assert.equal(named.form_card.title, open[0].template.name)
  await assert.rejects(tool(A.owner, { form: 'checklist', venue: venueName, checklist: 'No such list at all' }), /No checklist due called/)
})

test('each form needs View on its module; below the level that changes it, read only', async () => {
  // The viewer has no Cash Recon by default.
  await assert.rejects(tool(A.viewer, { form: 'cash_up', venue: venueName }), /don't have access to Cash/)
  // Viewers see the rota and the food safety logs without changing them.
  const rota = await tool(A.viewer, { form: 'rota_day', venue: venueName })
  assert.equal(rota.form_card.read_only, true)
  const temps = await tool(A.viewer, { form: 'temps', venue: venueName })
  assert.equal(temps.form_card.read_only, true)
  assert.equal((await tool(A.operator, { form: 'temps', venue: venueName })).form_card.read_only, false, 'operators log checks')
})

test('through the staff connector: a link to the page, no card', async () => {
  const r = await tool(A.owner, { form: 'cash_up', venue: venueName }, 'staff_mcp')
  assert.equal(r.form_card, undefined)
  assert.match(r.url, /\/cash-recon$/)
})

test('in the chat: the card streams and comes back with the conversation, from the server\'s result', async () => {
  claude.script.push(
    () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'toolu_f1', name: 'open_form', input: { form: 'cash_up', venue: venueName } }] }),
    () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Here is today\'s cash-up.' }] }),
  )
  const res = await as(A.owner, ids.a).post('/api/ai/chat', { message: 'do today\'s cash-up' }, { accept: 'text/event-stream' })
  assert.equal(res.status, 200)
  const events = parseSse(res.body)
  const card = events.find(e => e.type === 'card')?.card
  assert.equal(card?.type, 'form')
  assert.equal(card.form.form, 'cash_up')
  assert.equal(card.form.venue_id, V)
  const done = events[events.length - 1]
  const item = done.items.find(i => i.type === 'form')
  assert.deepEqual(item, card, 'the stored conversation shows the same card')
  assert.ok(!done.items.some(i => i.type === 'step' && /form/i.test(i.text)), 'no step line for it')
})

// ── Pepper's values (step 3b) ─────────────────────────────

const fridgeName = () => 'Walk-in'

test('values: unknown fields are left out, the rest go on the card for the sheet', async () => {
  const r = await tool(A.owner, { form: 'delivery', venue: venueName, values: { supplier: 'Fresh Co', notes: 'Two boxes short', colour: 'red' } })
  assert.deepEqual(r.form_card.values, { supplier: 'Fresh Co', notes: 'Two boxes short' })
  assert.match(r.message, /Left out: colour \(not a field/)
  // A form with no fields takes nothing.
  const cash = await tool(A.owner, { form: 'cash_up', venue: venueName, values: { notes: 'hi' } })
  assert.equal(cash.form_card.values, undefined)
})

test('values: a wrong type or out of range refuses the call', async () => {
  await assert.rejects(tool(A.owner, { form: 'delivery', venue: venueName, values: { accepted: 'yes' } }), /values\.accepted/)
  await assert.rejects(tool(A.owner, { form: 'expense', venue: venueName, values: { amount: -5 } }), /values\.amount/)
  // The expense form is plain (step 8A3): its rules are the route's (a description up to 500).
  await assert.rejects(tool(A.owner, { form: 'expense', venue: venueName, values: { description: 'x'.repeat(501) } }), /values\.description/)
  await assert.rejects(tool(A.owner, { form: 'temps', venue: venueName, values: { readings: { name: 'Walk-in' } } }), /list of rows/)
})

test('values: a measured value only when its number is in the person\'s own words', async () => {
  const said = 'the walk-in is reading 3 and the delivery came in at 4'
  const temps = await tool(A.owner, { form: 'temps', venue: venueName, values: { readings: [{ name: fridgeName(), temp: 3 }] } }, 'staff_chat', said)
  const [reading] = temps.form_card.values.readings
  assert.equal(reading.temp, 3)
  assert.match(reading.name, /Walk-in$/, 'the venue\'s own name')
  assert.ok(reading.equipment_id, 'placed by the server, not the model')
  // A temperature the person never said is left out, and the row with it.
  const guessed = await tool(A.owner, { form: 'temps', venue: venueName, values: { readings: [{ name: fridgeName(), temp: 2.5 }] } }, 'staff_chat', said)
  assert.equal(guessed.form_card.values, undefined)
  assert.match(guessed.message, /measured value the person didn't say/)
  const delivery = await tool(A.owner, { form: 'delivery', venue: venueName, values: { supplier: 'Fresh Co', product_temp: 7 } }, 'staff_chat', said)
  assert.deepEqual(delivery.form_card.values, { supplier: 'Fresh Co' }, 'the guessed temperature is left out, the supplier stays')
  const stated = await tool(A.owner, { form: 'delivery', venue: venueName, values: { product_temp: 4 } }, 'staff_chat', said)
  assert.equal(stated.form_card.values.product_temp, 4)
  const minus = await tool(A.owner, { form: 'delivery', venue: venueName, values: { product_temp: -18 } }, 'staff_chat', 'frozen stuff at minus 18')
  assert.equal(minus.form_card.values.product_temp, -18)
  // An amount isn't measured: from a receipt or the person's words.
  const exp = await tool(A.owner, { form: 'expense', venue: venueName, values: { description: 'Milk', amount: 4.2 } })
  assert.deepEqual(exp.form_card.values, { description: 'Milk', amount: 4.2 })
})

test('values: an unknown fridge is left out with the reason; read only takes no values', async () => {
  const r = await tool(A.owner, { form: 'temps', venue: venueName, values: { readings: [{ name: 'No such fridge', temp: 3 }] } }, 'staff_chat', '3')
  assert.equal(r.form_card.values, undefined)
  assert.match(r.message, /No such fridge \(No fridge or freezer called/)
  const viewer = await tool(A.viewer, { form: 'temps', venue: venueName, values: { readings: [{ name: fridgeName(), temp: 3 }] } }, 'staff_chat', '3')
  assert.equal(viewer.form_card.read_only, true)
  assert.equal(viewer.form_card.values, undefined)
})

test('in the chat: the person\'s words decide the measured values, and the card keeps them', async () => {
  claude.script.push(
    () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'toolu_f2', name: 'open_form',
      input: { form: 'temps', venue: venueName, values: { readings: [{ name: fridgeName(), temp: 4 }, { name: fridgeName(), temp: 9 }] } } }] }),
    () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'The form is ready.' }] }),
  )
  const res = await as(A.owner, ids.a).post('/api/ai/chat', { message: 'open the fridge checks, the walk-in is 4' }, { accept: 'text/event-stream' })
  const events = parseSse(res.body)
  const card = events.find(e => e.type === 'card')?.card
  assert.deepEqual(card.form.values.readings.map(r => r.temp), [4], 'the 9 nobody said is left out')
  const done = events[events.length - 1]
  assert.deepEqual(done.items.find(i => i.type === 'form'), card)
})

// ── A saved form's line in the chat (step 3c, F9) ─────────

test('a saved form becomes a line on its card, kept with the chat for a reload, and told to the model', async () => {
  claude.script.push(
    () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'toolu_f3', name: 'open_form', input: { form: 'delivery', venue: venueName, values: { supplier: 'Fresh Co' } } }] }),
    () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'The delivery check is ready.' }] }),
  )
  const me = as(A.owner, ids.a)
  const first = await ok(me.post('/api/ai/chat', { message: 'log the fresh co delivery' }))
  const conv = first.conversation_id
  const card = first.items.find(i => i.type === 'form')
  assert.equal(card.tool_use_id, 'toolu_f3')
  assert.equal(card.saved, undefined)

  const saved = await ok(me.post(`/api/ai/conversations/${conv}/forms/toolu_f3`, { summary: 'Fresh Co: accepted,\n 4°C' }))
  assert.equal(saved.items.find(i => i.type === 'form').saved.summary, 'Fresh Co: accepted, 4°C', 'one line')
  const again = await ok(me.get(`/api/ai/conversations/${conv}`))
  const kept = again.items.find(i => i.type === 'form')
  assert.equal(kept.saved.summary, 'Fresh Co: accepted, 4°C', 'still there after a reload')
  assert.ok(!again.items.some(i => i.type === 'note' && /saved the form/.test(i.text)), 'the note itself isn\'t shown')
  // Saved again (Edit): the latest line wins.
  await ok(me.post(`/api/ai/conversations/${conv}/forms/toolu_f3`, { summary: 'Fresh Co: rejected' }))
  assert.equal((await ok(me.get(`/api/ai/conversations/${conv}`))).items.find(i => i.type === 'form').saved.summary, 'Fresh Co: rejected')

  // The next turn tells the model what was saved, without our markers.
  claude.script.push(() => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Noted.' }] }))
  const before = claude.requests.length
  await ok(me.post('/api/ai/chat', { conversation_id: conv, message: 'thanks' }))
  const sent = JSON.stringify(claude.requests[before].body.messages)
  assert.match(sent, /saved the form from the form card: Fresh Co: rejected/)
  assert.ok(!sent.includes('"_form"') && !sent.includes('"_note"'), 'our markers stay with us')

  // Only an open_form card of this chat, only the chat's own person, never empty.
  assert.equal((await me.post(`/api/ai/conversations/${conv}/forms/toolu_nope`, { summary: 'x' })).status, 404)
  assert.equal((await as(A.admin, ids.a).post(`/api/ai/conversations/${conv}/forms/toolu_f3`, { summary: 'x' })).status, 404)
  assert.equal((await as(B.owner, ids.b).post(`/api/ai/conversations/${conv}/forms/toolu_f3`, { summary: 'x' })).status, 404, 'another group')
  assert.equal((await me.post(`/api/ai/conversations/${conv}/forms/toolu_f3`, { summary: '  ' })).status, 400)
})

// ── The four forms of F1 added in step 3e ─────────────────

test('the new forms: a supplier order, corrective actions, an H&S action, a new booking', async () => {
  const order = await tool(A.owner, { form: 'order', venue: venueName, values: { items: [{ name: 'Milk', qty: 6 }, { name: 'Eggs' }] } })
  assert.equal(order.form_card.title, 'Supplier order')
  assert.deepEqual(order.form_card.ref, {}, 'an order has no day: the person picks the list and the delivery')
  assert.deepEqual(order.form_card.values, { items: [{ name: 'Milk', qty: 6 }] }, 'a row with no quantity is left out')
  assert.match(order.message, /items\[1\] \(no qty\)/)

  const fix = await tool(A.operator, { form: 'corrective', venue: venueName, date: '2026-11-20', values: { reading: 'Walk-in', action: 'Moved stock to the spare fridge' } })
  assert.equal(fix.form_card.read_only, false, 'operators log corrective actions (Use)')
  assert.equal(fix.form_card.ref.date, '2026-11-20')

  const act = await tool(A.owner, { form: 'hs_action', venue: venueName, values: { task: 'Fix the door hinge', priority: 'high', due_date: '2026-11-30' } })
  assert.equal(act.form_card.title, 'New H&S action')
  assert.deepEqual(act.form_card.values, { task: 'Fix the door hinge', priority: 'high', due_date: '2026-11-30' })
  await assert.rejects(tool(A.owner, { form: 'hs_action', venue: venueName, values: { priority: 'urgent' } }), /values\.priority/)
  await assert.rejects(tool(A.owner, { form: 'hs_action', venue: venueName, values: { due_date: 'tomorrow' } }), /values\.due_date/)

  const book = await tool(A.owner, { form: 'booking', venue: venueName, date: '2026-11-28', values: { name: 'Jane Smith', covers: 4, time: '19:30', phone: '07700900123' } })
  assert.match(book.form_card.title, /^New booking, /)
  assert.equal(book.form_card.ref.date, '2026-11-28')
  assert.deepEqual(book.form_card.values, { name: 'Jane Smith', covers: 4, time: '19:30', phone: '07700900123' })
  await assert.rejects(tool(A.owner, { form: 'booking', venue: venueName, values: { covers: 2.5 } }), /values\.covers/)
  await assert.rejects(tool(A.owner, { form: 'booking', venue: venueName, values: { time: '7.30pm' } }), /values\.time/)
  // Bookings need Manage to make one: below it the card is read only and takes no values.
  const viewer = await tool(A.viewer, { form: 'booking', venue: venueName, values: { name: 'Jane' } })
  assert.equal(viewer.form_card.read_only, true)
  assert.equal(viewer.form_card.values, undefined)
})

test('booking_change finds the booking by the guest\'s name or its reference, on the day', async () => {
  const { MONDAY } = await import('./support/fixtures/parts.mjs')
  const day = (await ok(owner.get(`/api/bookings?venue_id=${V}&date=${MONDAY}&limit=200`))).filter(b => !['cancelled', 'no_show'].includes(b.status))
  const bob = day.find(b => / Bob$/.test(b.guest_name))
  assert.ok(bob, 'the fixtures book Bob')
  const byName = await tool(A.owner, { form: 'booking_change', venue: venueName, date: MONDAY, booking: bob.guest_name })
  assert.deepEqual(byName.form_card.ref.booking, { id: bob.id, guest_name: bob.guest_name, reference: bob.reference }, 'the reference on the booking\'s panel')
  assert.match(byName.form_card.title, /^Booking for .* Bob, /)
  const byRef = await tool(A.owner, { form: 'booking_change', venue: venueName, date: MONDAY, booking: '#' + bob.id.slice(0, 8) })
  assert.equal(byRef.form_card.ref.booking.id, bob.id)
  // The panel's own, and the one in the guest's email (two letters of the venue and 4 characters).
  const email = bob.venue_name ? bob.venue_name : venueName
  for (const ref of [bob.reference, email.slice(0, 2) + '-' + bob.id.slice(0, 4)]) {
    assert.equal((await tool(A.owner, { form: 'booking_change', venue: venueName, date: MONDAY, booking: ref })).form_card.ref.booking.id, bob.id, ref)
  }
  await assert.rejects(tool(A.owner, { form: 'booking_change', venue: venueName, date: MONDAY }), /Which booking/)
  await assert.rejects(tool(A.owner, { form: 'booking_change', venue: venueName, date: MONDAY, booking: 'Nobody At All' }), /No booking on .* called/)
})

// pepper.forms-take-values (23 Dec 2026): the six Today forms that opened empty.
test('cooking checks: dishes by name on the cooking list (others by their name), a core temperature only if said', async () => {
  const said = 'pad thai was 75, curry 82 at lunch, and the special 90'
  const r = await tool(A.owner, { form: 'cooking', venue: venueName, values: { checks: [
    { dish: 'pad thai', temp: 75, session: 'lunch' }, { dish: 'green curry', temp: 81 }, { dish: 'Chef special', temp: 90 },
  ] } }, 'staff_chat', said)
  const checks = r.form_card.values.checks
  assert.equal(checks.length, 2, 'the curry\'s 81 was never said')
  assert.equal(checks[0].name, 'Zqx Pad Thai')
  assert.ok(checks[0].item_id && checks[0].kind === 'menu' && checks[0].session === 'Lunch' && checks[0].session_id)
  assert.equal(checks[1].name, 'Chef special')
  assert.equal(checks[1].item_id, null, 'not on the list: logged by its name')
  assert.match(r.message, /checks\[1\]\.temp \(81 is a measured value/)
})

test('a checklist: tasks ticked by their words, notes as said; an unknown task is left out', async () => {
  const due = (await ok(owner.get(`/api/checklists/due?venue_id=${V}&date=${today}`))).filter(d => !d.not_required)
  const inst = await ok(owner.get(`/api/checklists/instance?template_id=${due[0].template.id}&date=${today}`))
  const first = inst.items[0]
  const r = await tool(A.owner, { form: 'checklist', venue: venueName, checklist: due[0].template.name, values: {
    ticked: [{ item: first.label.toLowerCase() }, { item: 'Polish the moon' }], notes: 'Door sticks a bit',
  } })
  assert.deepEqual(r.form_card.values.ticked, [{ id: first.id, name: first.label }])
  assert.equal(r.form_card.values.notes, 'Door sticks a bit')
  assert.match(r.message, /Polish the moon \(No task on /)
})

test('the cash-up: amounts by their line\'s name, only the amounts the person said in digits', async () => {
  const said = 'till says 1,250.50, cash in the drawer 310, tips were about eighty'
  const r = await tool(A.owner, { form: 'cash_up', venue: venueName, values: { amounts: [
    { line: 'till', amount: 1250.5 }, { line: 'cash', amount: 310, notes: 'counted twice' }, { line: 'card tips', amount: 80 },
    { line: 'Deliveroo', amount: 310 },
  ] } }, 'staff_chat', said)
  const a = r.form_card.values.amounts
  assert.deepEqual(a.map(x => [x.kind, x.name, x.amount]), [['income', 'Zqx Till', 1250.5], ['takings', 'Zqx Cash', 310]])
  assert.equal(a[1].notes, 'counted twice')
  assert.match(r.message, /amounts\[2\]\.amount \(80 is a measured value/, 'eighty in words is not a number said')
  assert.match(r.message, /Deliveroo \(No cash-up line called/)
})

test('the wages: pay by the staff member\'s name, measured, a name twice kept once', async () => {
  const r = await tool(A.owner, { form: 'wages', venue: venueName, values: { pay: [
    { name: 'jo', total: 420, paid: 420 }, { name: 'sam', total: 300 }, { name: 'Jo Bloggs', paid: 420 },
  ] } }, 'staff_chat', 'Jo gets 420 all in cash, Sam 350')
  assert.deepEqual(r.form_card.values.pay.map(p => [p.name, p.total, p.paid]), [['Zqx Jo Bloggs', 420, 420]])
  assert.match(r.message, /pay\[1\]\.total \(300 is a measured value/)
  assert.match(r.message, /Zqx Sam Smith \(no amount to put in\)/, 'a row with no amount said adds nobody')
  assert.match(r.message, /Zqx Jo Bloggs \(given twice/)
})

test('sold out: dishes on the online menus, today unless said; one already sold out is left out', async () => {
  const av = await ok(owner.get(`/api/orders/availability/${V}`))
  const items = av.menus.flatMap(m => m.sections.flatMap(s => s.items))
  const off = items.find(i => i.sold_out)
  const on = items.filter(i => !i.sold_out)
  const values = { dishes: [{ name: on[0].name.toLowerCase() }, { name: on[1].name, until: 'indefinite' }, ...(off ? [{ name: off.name }] : [])] }
  const r = await tool(A.owner, { form: 'sold_out', venue: venueName, values })
  assert.deepEqual(r.form_card.values.dishes, [
    { id: on[0].id, name: on[0].name, until: 'today' }, { id: on[1].id, name: on[1].name, until: 'indefinite' },
  ])
  if (off) assert.match(r.message, /already sold out/)
})

test('the rota for a day: changes worked out as set_rota does, the named people\'s entries placed unsaved', async () => {
  const r = await tool(A.owner, { form: 'rota_day', venue: venueName, date: '2026-12-30', values: { changes: [
    { person: 'jo', shift: 'lunch' }, { person: 'sam', status: 'sick', shift: 'lunch' },
  ] } })
  const v = r.form_card.values
  assert.equal(v.changes.length, 2)
  assert.match(v.changes[0].name, /^Zqx Jo Bloggs, .*Zqx Lunch/)
  assert.equal(v.entries.length, 2)
  assert.ok(v.entries.every(e => e.work_date === '2026-12-30' && e.shift_id))
  assert.deepEqual(v.entries.map(e => e.status).sort(), ['on', 'sick'])
  assert.equal(v.staff_ids.length, 2)
  assert.equal(v.day, '2026-12-30', 'the day goes with the values, for a change that leaves no entry')
  assert.match(r.message, /marked for the person to check: changes\./, 'only the form\'s own fields are named to the model')
  const week = await ok(owner.get(`/api/rota/venues/${V}/weeks/2026-12-28`))
  assert.equal(week.entries.filter(e => e.work_date === '2026-12-30').length, 0, 'nothing is saved by placing')
  await assert.rejects(tool(A.owner, { form: 'rota_day', venue: venueName, values: { changes: [{ person: 'Nobody Here' }] } }), /Nobody Here/)
})

test('the rota for a day: taking someone off sends the day and their empty day (review fix)', async () => {
  await ok(owner.put(`/api/rota/venues/${V}/weeks/2026-12-28/entries`, { entries: [] }))
  const week = await ok(owner.get(`/api/rota/venues/${V}/weeks/2026-12-28`))
  const jo = week.staff.find(st => /Jo Bloggs/.test(st.name))
  const lunch = week.shifts.find(sh => /Lunch/.test(sh.name))
  await ok(owner.put(`/api/rota/venues/${V}/weeks/2026-12-28/entries`, { entries: [{ staff_id: jo.id, work_date: '2026-12-31', shift_id: lunch.id, status: 'on' }] }))
  const r = await tool(A.owner, { form: 'rota_day', venue: venueName, date: '2026-12-31', values: { changes: [{ person: 'jo', status: 'off' }] } })
  const v = r.form_card.values
  assert.equal(v.day, '2026-12-31')
  assert.deepEqual(v.staff_ids, [jo.id])
  assert.deepEqual(v.entries, [], 'nothing left for Jo that day: the sheet clears the day for the named people')
  assert.match(v.changes[0].name, /off/)
  await ok(owner.put(`/api/rota/venues/${V}/weeks/2026-12-28/entries`, { entries: [] }))
})

test('a checklist with notes already keeps them: Pepper\'s notes are left out (review fix)', async () => {
  const due = (await ok(owner.get(`/api/checklists/due?venue_id=${V}&date=${today}`))).filter(d => !d.not_required)
  const inst = await ok(owner.get(`/api/checklists/instance?template_id=${due[0].template.id}&date=${today}`))
  await ok(owner.put('/api/checklists/instance', {
    template_id: due[0].template.id, date: today, notes: 'Ours',
    items: inst.items.map(it => ({ template_item_id: it.id, checked: !!inst.item_values?.[it.id]?.checked })),
  }))
  const r = await tool(A.owner, { form: 'checklist', venue: venueName, checklist: due[0].template.name, values: { notes: 'Pepper notes' } })
  assert.equal(r.form_card.values, undefined)
  assert.match(r.message, /notes \(the checklist has notes already/)
})

