// The Stock page, redrawn (Counter step 12): what it says on each tab, what it
// puts first, and how a count's progress and review are read
// (admin/src/components/stock/stockWords.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as w from '../../admin/src/components/stock/stockWords.js'
import * as again from '../../admin/src/components/stock/transferAgain.js'

const when = at => at.slice(0, 10)
const item = (name, on_hand, low = false) => ({ item_id: name, name, base_unit: 'g', on_hand, low })

test('On hand says how many items, what they are worth and what is below zero or par', () => {
  assert.equal(w.onHandSays(null), '')
  assert.equal(w.onHandSays({ items: [] }), 'No items in use yet. Add them on the Items and prices page.')
  assert.equal(w.onHandSays({ items: [item('Rice', null), item('Oil', null)] }), '2 items, none of them counted yet. Start with a full count.')
  assert.equal(w.onHandSays({ total_value: 12.5, items: [item('Rice', 100, true), item('Oil', 5)] }), '2 items, worth £12.50. 1 is below the usual amount.')
  assert.equal(w.onHandSays({ items: [item('Rice', 100), item('Oil', null)] }), '2 items. Nothing is below its usual amount.', 'an item this venue never keeps is no news')
  assert.equal(w.onHandSays({ items: [item('Rice', -5, true), item('Oil', 5, true), item('Eggs', 9)] }), '3 items. 1 is below zero. 2 are below the usual amount.')
  assert.equal(w.onHandSays({ items: [item('Rice', -5), item('Oil', 5)] }), '2 items. 1 is below zero.', 'below zero is never "Nothing is below its usual amount"')
})

test('a batch\'s label is of its tubs still on the list and good, and what is past its date is said', () => {
  const now = Date.parse('2027-01-02T12:00:00Z')
  const r = (id, production_id, use_by, not_after = null) => ({ id, production_id, use_by, not_after })
  const data = { ready: [r('a', 'b1', '2027-01-02T11:00:00Z'), r('b', 'b1', '2027-01-03T11:00:00Z'), r('c', 'b1', '2027-01-04T11:00:00Z'), r('d', null, null, '2027-01-01T23:59:00Z'), r('e', null, null)] }
  assert.deepEqual(w.batchTubs(data, 'b1', now), { row: data.ready[1], ids: ['b', 'c'] }); assert.equal(w.batchTubs(data, 'b2', now), null); assert.equal(w.batchTubs(undefined, 'b1', now), null)
  assert.equal(w.readySays(data, now), ' 5 containers on the kitchen\'s list, 2 past their use-by: throw them away.')
})

test('what moved an item since its count is said by what moved it', () => {
  assert.deepEqual(w.movedWords({ base_unit: 'g', received_since: 2000, used_since: -500, wasted_since: -250, transferred_since: -1000, returned_since: 0, adjusted_since: 30 }),
    ['2 kg delivered', '500 g taken by sales', '250 g wasted', '1 kg sent to other venues', '30 g added by an adjustment'])
  assert.deepEqual(w.movedWords({ base_unit: 'g', used_since: 40 }), ['40 g given back by refunds'])
  assert.deepEqual(w.movedWords({ base_unit: 'g' }), [])
})

test('what needs doing: what is on its way, a count half done or waiting, then what is below par', () => {
  const todo = w.stockToDo({
    can: true,
    counts: [{ id: 'a', kind: 'full', status: 'approved', items: 3 }, { id: 'c1', kind: 'full', status: 'draft', items: 1 }, { id: 'c2', kind: 'key', key_list_name: 'Proteins', status: 'submitted', items: 2, submitted_by: 'Sam' }],
    transfers: { incoming: [{ id: 't1', from_name: 'Hertford', can_receive: true, transit_late: true, lines: [{ name: 'Rice', qty_base: 3000, base_unit: 'g' }] }] },
    items: [item('Rice', 1, true), item('Oil', 1, true), item('Eggs', 9)],
  })
  assert.deepEqual(todo.map(t => t.key), ['in:t1', 'draft:c1', 'wait:c2', 'low'])
  assert.deepEqual(todo.map(t => t.button), ['Receive', 'Carry on counting', 'Look at it', 'Show them'])
  assert.equal(todo[0].text, 'Hertford has sent stock here, and it is late')
  assert.equal(todo[0].more, '3 kg of Rice')
  assert.equal(todo[1].more, 'Full count, 1 item counted so far')
  assert.equal(todo[2].more, 'Key items: Proteins, sent in by Sam')
  assert.equal(todo[3].text, '2 items are below the usual amount')
  assert.deepEqual(todo[0].go, { tab: 'transfers', transfer: 't1' })
  assert.equal(todo[3].show, 'low', 'its button narrows the list')
  assert.deepEqual(w.stockToDo({}), [])
  assert.equal(w.stockToDo({ counts: [{ id: 'c', kind: 'full', status: 'draft', items: 0 }] })[0].button, 'Look at it', 'View only looks, it does not count')
})

test('stock below zero comes first of all, with what makes it so', () => {
  const todo = w.stockToDo({ counts: [{ id: 'c1', kind: 'full', status: 'draft', items: 1 }], items: [item('Rice', -5, true), item('Oil', 0), item('Eggs', null)] })
  assert.deepEqual(todo.map(t => t.key), ['zero', 'draft:c1', 'low'])
  assert.deepEqual({ ...todo[0] }, { key: 'zero', text: '1 item is below zero', more: 'Rice. A delivery not booked in, or a recipe that takes too much.', button: 'Show it', show: 'zero' })
  assert.equal(w.stockToDo({ items: [item('Rice', -5), item('Oil', -1)] })[0].text, '2 items are below zero')
})

test('the Counts tab says what is going on, else when the last full count was', () => {
  assert.equal(w.countsSays([], when), 'Nothing has been counted here yet.')
  assert.equal(w.countsSays([{ status: 'draft', items: 1 }, { status: 'submitted' }], when), 'A count is being taken: 1 item counted so far. 1 count is waiting for approval.')
  assert.equal(w.countsSays([{ status: 'approved', kind: 'key', counted_at: '2026-12-20T10:00:00Z' }, { status: 'approved', kind: 'full', counted_at: '2026-12-01T10:00:00Z' }], when), 'The last full count was 2026-12-01.')
  assert.equal(w.countsSays([{ status: 'approved', kind: 'key', counted_at: '2026-12-20T10:00:00Z' }, { status: 'cancelled', kind: 'full', counted_at: '2026-12-21T10:00:00Z' }], when), 'No full count yet. The last count was 2026-12-20.')
})

const sheet = {
  kind: 'full', items: { a: { name: 'Rice' }, b: { name: 'Eggs' }, c: { name: 'Oil' } },
  areas: [{ id: 'dry', name: 'Dry store', item_ids: ['a', 'c'], done: null }, { id: 'cold', name: 'Walk-in', item_ids: ['a'], done: { by: 'Sam' } }], other: ['b'],
  lines: [{ item_id: 'a', area_id: 'cold', qty_base: 5 }],
}

test('a count counts an item once however many areas it is in', () => {
  const p = w.countProgress(sheet)
  assert.deepEqual([p.done, p.of, p.left], [1, 3, 2])
  assert.deepEqual(p.areas.dry, { done: 0, of: 2, left: 2 }, 'rice was counted in the walk-in, not here')
  assert.deepEqual(p.areas.cold, { done: 1, of: 1, left: 0 })
  assert.equal(w.countProgress({ ...sheet, lines: [{ item_id: 'a', area_id: null }] }).areas.dry.done, 1, 'counted under Everything does for each area')
  assert.deepEqual(p.other, { done: 0, of: 1, left: 1 })
  assert.equal(p.allDone, false)
  assert.equal(w.countProgress({ ...sheet, areas: [] }).allDone, false, 'no areas is not all of them done')
})

test('after an area comes the next not done, round to the start, then what is in no area', () => {
  const c = (areas, other = [], lines = []) => ({ areas: areas.map((a, n) => ({ id: n + 1, name: 'A' + (n + 1), item_ids: [], done: a })), other, lines })
  assert.equal(w.nextArea(c([null, {}, null]), 1).id, 3)
  assert.equal(w.nextArea(c([null, {}, null]), 3).id, 1)
  assert.equal(w.nextArea(c([null, {}]), 1), null, 'never the one you are in')
  assert.deepEqual(w.nextArea(c([null, {}], ['x']), 1), { id: 'other', name: 'Not in an area' })
  assert.equal(w.nextArea(c([null, {}], ['x'], [{ item_id: 'x', area_id: null }]), 1), null, 'all of those are counted')
})

test('only a full count asks about what was left out', () => {
  assert.deepEqual(w.leftOut(sheet, sheet.lines).map(i => i.name), ['Eggs', 'Oil'])
  assert.deepEqual(w.leftOut({ ...sheet, kind: 'key' }, []), [])
})

test('a line that did not save is said before anything else', () => {
  assert.equal(w.savesSay({ busy: 1, failed: 2, saved: 9 }).text, '2 lines not saved')
  assert.equal(w.savesSay({ busy: 1, saved: 9 }).text, 'Saving')
  assert.equal(w.savesSay({ saved: 1 }).text, 'Everything is saved')
  assert.equal(w.savesSay({}).text, 'Each line saves by itself')
})

test('a review puts the biggest difference first, in pounds, then by how much of it is out', () => {
  const r = (name, expected, counted, value) => ({ name, expected, counted, diff: expected == null ? null : counted - expected, value })
  const rows = [r('Same', 10, 10, 0), r('Small', 100, 99, -1), r('New', null, 4, null), r('Big', 10, 20, 12), r('Half', 10, 5, null), r('Little', 1000, 990, null)]
  const p = w.reviewParts(rows)
  assert.deepEqual(p.off.map(x => x.name), ['Big', 'Small', 'Half', 'Little'])
  assert.deepEqual(p.fresh.map(x => x.name), ['New'])
  assert.deepEqual(p.same.map(x => x.name), ['Same'])
  assert.equal(w.reviewSays({ status: 'submitted', review: { rows } }), '4 of 5 items differ from what was expected. Waiting for approval.')
  assert.equal(w.reviewSays({ status: 'approved', review: { rows: [rows[0]] } }), 'Everything counted is what was expected.')
  assert.equal(w.reviewSays({ status: 'approved', review: { rows: [rows[2]] } }), 'These items had no figure before this count.')
  assert.equal(w.reviewSays({ status: 'cancelled', review: null }), 'This count was cancelled. It changed nothing.')
})

test('waste is said without what was undone or taken back', () => {
  const day = { from: '2026-12-23', today: '2026-12-23', value: 0, entries: [{ undone_at: 'x' }, { reversed: true }, { reverses_id: 'y' }] }
  assert.equal(w.wasteSays(day), 'Nothing wasted today so far.')
  assert.equal(w.wasteSays({ ...day, value: 4.5, entries: [...day.entries, {}] }), '1 thing wasted today, worth £4.50.')
  assert.equal(w.wasteSays({ ...day, today: '2026-12-24', entries: [] }), 'Nothing wasted on Wed 23 Dec.')
  assert.equal(w.wasteAmount({ what: 'recipe', qty: 2, unit: 'l' }), '2 l of the batch')
})

test('transfers say what is on its way here first, then what nobody has received', () => {
  assert.equal(w.transfersSays({ incoming: [], outgoing: [] }), 'Nothing is on its way here, and nothing you sent is waiting.')
  assert.equal(w.transfersSays({ incoming: [{}], outgoing: [{ transit_late: true }, {}] }), "1 transfer is on its way here. 2 transfers you sent haven't been received yet, 1 of them late.")
  assert.equal(w.transfersSays({ incoming: [], outgoing: [{ transit_late: true }] }), "1 transfer you sent hasn't been received yet, late.")
  assert.equal(w.sinceSent(0), '1 hour')
  assert.equal(w.sinceSent(47), '47 hours')
  assert.equal(w.sinceSent(75), '3 days')
  assert.deepEqual(w.transferStory({ status: 'cancelled', sent_at: '2026-12-01', sent_by: 'Sam', receipts: [], cancelled_at: '2026-12-02', cancel_mistake: true }, when), ['Sent 2026-12-01 by Sam.', 'Cancelled as a mistake, it never left, 2026-12-02.'])
  assert.deepEqual(w.transferStory({ status: 'received', sent_at: '2026-12-01', receipts: [{ received_at: '2026-12-02' }, { received_at: '2026-12-03' }], received_at: '2026-12-03', received_by: 'Ann' }, when), ['Sent 2026-12-01.', 'Arrived in 2 parts: 2026-12-02, 2026-12-03.', 'Received 2026-12-03 by Ann.'])
})

test('usage and variance say the figure and what to look at first', () => {
  const use = { from: '2026-12-17', to: '2026-12-23', today: '2026-12-23', items: [{}], uncosted: [{}, {}] }
  assert.equal(w.usageSays(use), 'From Thu 17 Dec to Wed 23 Dec, sales took 1 item off stock. 2 dishes sold without a full recipe.')
  assert.equal(w.usageSays({ ...use, from: use.to, items: [], uncosted: [] }), 'Today, sales took nothing off stock.')
  const row = (name, flagged, reviewed = null, unexplained = 5) => ({ name, flagged, reviewed, unexplained })
  assert.equal(w.varianceSays({ rows: [row('Chicken', true), row('Rice', true), row('Oil', false)] }), '2 items to look at. Start with Chicken.')
  assert.equal(w.varianceSays({ rows: [row('Chicken', true, {}), row('Rice', true)] }), '1 of 2 flagged items to look at. Start with Rice.')
  assert.equal(w.varianceSays({ rows: [row('Chicken', true, {})] }), 'Every flagged item has been reviewed.')
  assert.equal(w.varianceSays({ rows: [row('Chicken', false)] }), 'Nothing is over your limits in this period.')
  assert.match(w.varianceSays({ period: { current: true }, rows: [row('Chicken', false, null, null)] }), /isn't known yet/)
  assert.equal(w.varianceSays({ period: { current: false }, rows: [row('Chicken', false, null, null)] }), 'Nothing was counted at the start and the end of this period.')
  // Many small gaps: no item over its limits, the venue over its own (the figure below says so in red).
  assert.equal(w.varianceSays({ band: { over: true, unexplained_pct: 2.314 }, rows: [row('Chicken', false)] }), 'No single item is over your limits, but together they are: 2.31% of sales can\'t be explained.')
  assert.equal(w.varianceSays({ band: { over: true, unexplained_pct: -1.5 }, rows: [row('Chicken', false)] }), 'No single item is over your limits, but together they are: 1.50% of sales can\'t be explained.')
  assert.equal(w.varianceSays({ band: { over: true, unexplained_pct: 2.3 }, rows: [row('Chicken', true)] }), '1 item to look at. Start with Chicken.', 'an item over its limits is said first')
})

test('a period says where it stands, and why it was opened again', () => {
  assert.equal(w.periodState({ current: true }, when).label, 'Running')
  assert.match(w.periodState({ status: 'closed', closed_at: '2026-12-01', closed_by: 'Sam' }, when).text, /^Closed 2026-12-01 by Sam\./)
  assert.match(w.periodState({ status: 'open', reopened_at: '2026-12-02', reopen_note: 'Booked in late' }, when).text, /Opened again 2026-12-02: Booked in late\.$/)
  assert.equal(w.periodName({ words: 'Mon 1 Dec to Mon 8 Dec', status: 'closed' }, when), 'Mon 1 Dec to Mon 8 Dec, closed')
})

test('adjustments leave out what was reversed', () => {
  assert.equal(w.adjustmentsSays([{}, { reversed: true }, { reverses_id: 'x' }]), '1 figure put right here.')
  assert.match(w.adjustmentsSays([]), /^For stock/)
})

// A transfer of 3 kg of Rice (2 trays) and 1 l of Oil as GET /stock/transfers/:id gives it, with what has arrived.
const line = (id, name, base_unit, qty_base, received_base = null) => ({ id, name, base_unit, qty_base, received_base })
const receipt = (id, lines, more = {}) => ({ id, received_by: 'Kim', note: null, final: false, lines: lines.map(([line_id, qty, qty_base]) => ({ line_id, qty, qty_base })), ...more })
const transfer = (receipts = [], more = {}) => {
  const sum = id => receipts.flatMap(r => r.lines).filter(l => l.line_id === id).reduce((n, l) => n + l.qty_base, 0) || null
  return { id: 't', label: 'Transfer 7', from_name: 'Soho', status: 'sent', receipts, lines: [line('r', 'Rice', 'g', 3000, sum('r')), line('o', 'Oil', 'ml', 1000, sum('o'))], ...more }
}

test('a receipt says what had arrived of each line as the window opened; a part only what came', () => {
  const was = transfer([receipt('1', [['r', 1, 1000]])])
  const got = { r: { qty: 2, unit: 'kg' }, o: { qty: 0, unit: 'l' } }
  assert.deepEqual(again.receiptBody(was, got, { note: ' One short ', final: true }), {
    lines: [{ line_id: 'r', qty: 2, unit: 'kg', of: 1000 }, { line_id: 'o', qty: 0, unit: 'l', of: 0 }], note: 'One short', final: true,
  })
  assert.deepEqual(again.receiptBody(was, got, { note: '', final: false }), { lines: [{ line_id: 'r', qty: 2, unit: 'kg', of: 1000 }], note: null, final: false })
})

test('a try whose answer never came is found again, and told from somebody else\'s', () => {
  const was = transfer()
  const body = again.receiptBody(was, { r: { qty: 1, unit: 'kg' }, o: { qty: null } }, { final: false })
  assert.equal(again.sinceOpened(was, was, [body]), null, 'it never got there: it is sent again')
  const mine = transfer([receipt('1', [['r', 1, 1000]])])
  const ours = again.sinceOpened(was, mine, [body])
  assert.equal(ours.how, 'ours')
  assert.deepEqual(again.sinceWords(mine, ours, when), { title: 'Your last try did get there', text: 'It is saved: 1 kg of Rice arrived. The rest is still on its way.' })
  // The same without a try of ours, or with another quantity, another note or as the last of it, is somebody else's.
  assert.equal(again.sinceOpened(was, mine).how, 'changed')
  for (const other of [receipt('1', [['r', 1.5, 1500]]), receipt('1', [['r', 1, 1000]], { note: 'Wet' }), receipt('1', [['r', 1, 1000], ['o', 1, 1000]])]) {
    assert.equal(again.sinceOpened(was, transfer([other]), [body]).how, 'changed')
  }
  // Typed over after the lost answer: the first try is still the one that got there.
  assert.equal(again.sinceOpened(was, mine, [body, { ...body, lines: [{ ...body.lines[0], qty: 2 }] }]).how, 'ours')
  // A receipt that was there as the window opened is not this try.
  assert.equal(again.sinceOpened(mine, mine, [body]), null)
})

test('the last of it received with no answer, received or cancelled by somebody else, changed by the sender', () => {
  const was = transfer()
  const body = again.receiptBody(was, { r: { qty: 3, unit: 'kg' }, o: { qty: 1, unit: 'l' } })
  const done = transfer([receipt('1', [['r', 3, 3000], ['o', 1, 1000]], { final: true })], { status: 'received', received_at: '2026-12-24T07:00:00Z', received_by: 'Kim' })
  const ours = again.sinceOpened(was, done, [body])
  assert.deepEqual([ours.how, again.sinceWords(done, ours, when).text], ['ours', 'It is saved: Transfer 7 is received.'])
  const theirs = again.sinceOpened(was, done)
  assert.deepEqual([theirs.how, ...Object.values(again.sinceWords(done, theirs, when))], ['closed', 'Transfer 7 is received already', 'It was received 2026-12-24 by Kim.'])
  const gone = transfer([], { status: 'cancelled', cancelled_at: '2026-12-24T07:00:00Z', cancelled_by: null })
  assert.deepEqual(again.sinceWords(gone, again.sinceOpened(was, gone), when), { title: 'Transfer 7 is cancelled already', text: 'It was cancelled 2026-12-24.' })
  const edited = { ...was, lines: [line('r2', 'Rice', 'g', 2000)] }
  assert.equal(again.sinceWords(edited, again.sinceOpened(was, edited), when).text, 'Soho changed what is on it while you had this open. What you typed isn\'t saved yet.')
  const part = transfer([receipt('1', [['r', 1, 1000]])])
  assert.equal(again.sinceWords(part, again.sinceOpened(was, part), when).text, '1 kg of Rice was received by Kim while you had this open. What you typed isn\'t saved yet.')
  assert.deepEqual(again.keptFor({ r: { qty: 3 }, o: { qty: 1 } }, was, part), { o: { qty: 1 } }, 'what was typed on the line that moved goes')
})

test('what sales suggest, beside what is typed', () => {
  const kg = { each_qty: 2.5, each_unit: 'kg' }
  const s = [{ level_id: 'L', ...kg, why: null, week: [null, 3, 3, 3, 3, 4, 6], days: { '2027-01-08': 4, '2027-01-09': 6 } }, { level_id: 'M', ...kg, why: 'size', week: null, days: {} }]
  assert.equal(w.prepSuggest({ level_id: 'L', ...kg, day: '2027-01-09', wanted: 4 }, s), 'Sales suggest 6.')
  assert.equal(w.prepSuggest({ level_id: 'L', each_qty: 5, each_unit: 'kg', day: '2027-01-09', wanted: 4 }, s), '', 'the tubs are another size since it was worked out')
  assert.equal(w.suggestionFor(s, { id: 'L', ...kg }), s[0])
  assert.equal(w.suggestionFor(s, { id: 'L', each_qty: 2.5, each_unit: 'g' }), null)
  assert.equal(w.prepSuggest({ level_id: 'L', ...kg, day: '2027-01-08', wanted: 4 }, s), '', 'the same is not said')
  for (const l of [{ level_id: 'L', day: '2027-02-01' }, { level_id: 'M', day: '2027-01-08' }, { level_id: 'X', day: '2027-01-08' }]) assert.equal(w.prepSuggest({ ...kg, wanted: 4, ...l }, s), '')
  assert.equal(w.prepSuggest({ level_id: 'L', ...kg, day: '2027-01-08', wanted: 1 }, null), '', 'not read yet')
  assert.equal(w.levelSuggest(s[0], [4, 4, 4, 4, 4, 4, 4], 'Soho', true), 'Sales at Soho suggest Mon to Thu 3, Fri 4, Sat 6.', 'a day nothing is known of isn\'t said to need none')
  assert.equal(w.levelSuggest(s[0], [9, 3, 3, 3, 3, 4, 6], 'Soho', true), 'Sales at Soho suggest the same.', 'nor does it count as different')
  assert.match(w.levelSuggest({ why: 'kept_lately' }, [], 'Soho', false), /^Kept as stock only lately/)
  assert.equal(w.levelSuggest({ why: null, week: Array(7).fill(null) }, [], 'Soho', true), '')
  assert.match(w.levelSuggest(s[1], [], 'Soho', true), /^Say what each holds/)
  assert.equal(w.levelSuggest(s[1], [], 'Soho', false), '', 'whoever can\'t say it isn\'t asked')
  assert.match(w.levelSuggest({ why: 'not_kept' }, [], 'Soho', true), /Keep it as stock on the Prep tab/)
  assert.equal(w.levelSuggest({ why: 'no_sales' }, [], 'Soho', false), 'Sales at Soho used none of it in the last 4 weeks.')
  assert.equal(w.levelSuggest(null, [], 'Soho', true), '')
})

test('today\'s prep and thaw list, as a person reads it', () => {
  const clock = t => new Date(t).toISOString().slice(11, 16)
  const l = { state: 'thawed', make: 4, ahead: 1, day: '2027-01-09', wait_mins: 1440, need_at: '2027-01-09T11:00:00Z', start_by: '2027-01-08T11:00:00Z', wanted: 4, there: 0, here_now: 3, from: 'labels', key: 'todo', station_id: 'f', station: 'Freezer' }
  assert.equal(w.prepDo(l), 'Take out 4')
  assert.equal(w.prepDue(l, clock), 'By 11:00, for tomorrow at 11:00.')
  assert.equal(w.prepThere(l, clock), '4 wanted, none there for tomorrow (3 here now, for before then).')
  const made = { ...l, state: 'made', ahead: 0, wait_mins: 0, day: '2027-01-08', need_at: '2027-01-08T11:00:00Z', make_batches: 1, there: 1.5, here_now: 2, from: 'count', counted_by: 'Sam', counted_at: '2027-01-08T09:05:00Z', station_id: null, station: null }
  assert.equal(w.prepDue(made, clock), 'Ready by 11:00, 1 batch.')
  assert.equal(w.prepThere(made, clock), '4 wanted, 1.5 there, counted by Sam at 09:05.')
  assert.equal(w.prepDue({ ...made, ahead: 2, day: '2027-01-10', start_by: null, make_batches: null }, clock), 'Any time today, for Sunday at 11:00.')
  assert.deepEqual(w.prepStations([l, { ...l, make: 2 }, made]).map(s => [s.name, s.lines.length]), [['Freezer', 2], [null, 1]])
  assert.equal(w.prepListSays({ lines: [l, made] }, clock), '2 things left, the first by 11:00.')
  assert.equal(w.prepListSays({ lines: [{ ...l, key: 'late' }] }, clock), '1 thing left, 1 late.')
  assert.equal(w.prepListSays({ lines: [{ ...l, key: 'done' }] }, clock), 'All done.')
  assert.equal(w.prepListSays({ lines: [] }, clock), 'Nothing is wanted today.')
  // In service: the two used were there when they were needed, and a count starts from what is left.
  const served = { ...made, there: 3, used: 2, from: 'labels' }
  assert.equal(w.prepThere(served, clock), '4 wanted, 1 there, 2 used since 11:00.')
  assert.equal(w.prepHere(served), 1)
  // Nothing left to do, and not done either.
  const slow = { ...l, key: 'check', make: 0, there: 4, here_now: 4, ready_late: true }
  assert.equal(w.prepCheck(slow, clock), 'Some of it is only ready after 11:00.')
  assert.match(w.prepCheck({ ...slow, ready_late: false, wait_unknown: true }, clock), /^How long it takes to thaw isn't known/)
  assert.match(w.prepCheck({ ...slow, too_late: true }, clock), /^Too late/)
  assert.equal(w.prepCheck(l, clock), '')
  assert.equal(w.prepListSays({ lines: [slow] }, clock), 'Nothing left to do. 1 thing to check.')
  assert.equal(w.prepListSays({ lines: [l, slow] }, clock), '1 thing left, the first by 11:00. 1 thing to check.')
})
