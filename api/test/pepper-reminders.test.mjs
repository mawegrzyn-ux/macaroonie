// A person's own reminders by chat (migration 453, tools/reminders.js): set from
// a time, a day, so many minutes or a repeat, as the card shows it; changed, put
// off, ticked off and stopped, with Undo; private in Done by Pepper, the activity
// list and the audit; and refused on a shared device, whose chats are its
// account's. The chat's own parts (the card, a day changed on it, Confirm, Undo)
// run against a stand-in Claude.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { startFakeClaude } from './support/fake-claude.mjs'

const claude = await startFakeClaude()
const { as, ok, getApp, closeApp, sql } = await import('./support/app.mjs')
const { resetAndSeed, A } = await import('./support/seed.mjs')
const { makeContext } = await import('../src/ai/context.js')
const { audienceTools, parseInput, calledWith } = await import('../src/ai/tools/index.js')
const { sweepReminders } = await import('../src/services/reminders.js')
const { DEVICE_HEADER, ACT_HEADER } = await import('../src/middleware/sharedDevice.js')
const { clock, momentOf, momentText } = await import('../../shared/reminders.js')

const L = 'Europe/London'
const quiet = { info() {}, warn() {}, error() {}, debug() {}, child() { return this } }
let ids, app, owner, operator
const tool = name => audienceTools('staff').find(t => t.name === name)
const ctxOf = (sub = A.owner, more = {}) => makeContext({
  app, channel: 'staff_chat', tenantId: ids.a, log: quiet, auth: { authorization: 'Bearer test:' + sub, ...more },
  principal: { sub, email: sub + '@test.local' }, actor: sub + '@test.local',
})
const run = (name, input = {}, sub) => tool(name).run(ctxOf(sub), parseInput(tool(name), input))
const card = (name, input = {}, sub) => tool(name).describe(ctxOf(sub), parseInput(tool(name), input))
const undo = (name, out) => tool(name).inverse(ctxOf(), out._undo)
const mine = async (who = owner) => (await ok(who.get('/api/reminders'))).reminders
const clear = () => sql`DELETE FROM reminders`
const day = n => clock(new Date(Date.now() + n * 86400_000), L).date
const text = s => [{ type: 'text', text: s }]

async function cardFor(name, input, who = owner) {
  claude.script.push(
    () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'toolu_r' + Math.random().toString(36).slice(2, 10), name, input }] }),
    () => ({ stop_reason: 'end_turn', content: text('Check the card.') }),
  )
  const r = await ok(who.post('/api/ai/chat', { message: 'do it' }))
  const c = r.items.find(i => i.type === 'action' && i.status === 'pending')
  assert.ok(c, JSON.stringify(r.items.filter(i => i.type !== 'user')))
  return c
}
const itemOf = (res, id) => res.items.find(i => i.type === 'action' && i.id === id)

before(async () => {
  ids = await resetAndSeed()
  app = await getApp()
  owner = as(A.owner, ids.a); operator = as(A.operator, ids.a)
  await ok(owner.post('/api/venues', { name: 'Zql First', slug: 'zql-first', timezone: L }))
})
after(async () => { await claude.close(); await closeApp() })

test('remind_me: the card says the words, the whole day and time, and where it reaches them', async () => {
  const c = await card('remind_me', { reminder: 'Ring the gas man', date: day(3), time: '17:00' })
  const at = momentOf(day(3), '17:00', L)
  assert.ok(!c.title.includes('gas man'), 'the title goes in lists others may see')
  assert.equal(c.title, 'Remind you on ' + momentText(at, L) + '?'); assert.equal(c.lines[0], 'Ring the gas man')
  assert.match(c.lines[1], /only: notices aren't on for any of your own devices/)
  assert.equal(c.warnings, undefined)
  const out = await run('remind_me', { reminder: 'Ring the gas man', date: day(3), time: '17:00' })
  assert.equal(out.message, 'Set for ' + momentText(at, L) + '.'); assert.equal(out.when, momentText(at, L))
  const [r] = await mine()
  assert.deepEqual([r.words, r.date, r.time], ['Ring the gas man', day(3), '17:00'])
  await undo('remind_me', out)
  assert.deepEqual(await mine(), [])
  await undo('remind_me', out)   // already gone: nothing to do
})

test('a time alone is today, or tomorrow once it has gone; minutes are pinned; a repeat starts at its next time', async () => {
  const now = new Date(), here = clock(now, L)
  const gone = clock(new Date(now.getTime() - 2 * 60_000), L), soon = clock(new Date(now.getTime() + 3 * 60_000), L)
  if (gone.date === here.date && soon.date === here.date) {
    const c = await card('remind_me', { reminder: 'x', time: gone.time })
    assert.equal(c.pin.date, day(1)); assert.ok(c.warnings.some(w => w.startsWith(gone.time + ' has gone by, so this is ' + momentText(momentOf(day(1), gone.time, L), L).split(' at ')[0])))
    assert.equal((await card('remind_me', { reminder: 'x', time: soon.time })).pin.date, here.date)
  }
  const twenty = await card('remind_me', { reminder: 'x', in_minutes: 20 })
  const at = momentOf(twenty.pin.date, twenty.pin.time, L).getTime() - Date.now()
  assert.ok(at > 19 * 60_000 && at <= 21 * 60_000, 'never short of it: ' + at / 60_000)
  assert.ok('in_minutes' in twenty.pin && twenty.pin.in_minutes === undefined, 'worked out once, when it was said')
  const mondays = await run('remind_me', { reminder: 'Order the linen', time: '09:00', repeat: { every: 'week', days: ['monday'] } })
  assert.equal(mondays.repeats, 'Every Monday at 09:00'); assert.match(mondays.when, /^Monday .* at 09:00$/)
  await assert.rejects(card('remind_me', { reminder: 'x' }), /Ask what time/)
  await assert.rejects(card('remind_me', { reminder: 'x', in_minutes: 5, time: '17:00' }), /not both/)
  await assert.rejects(card('remind_me', { reminder: 'x', time: '17:00', repeat: { every: 'week' } }), /give the days/)
  await assert.rejects(card('remind_me', { reminder: 'x', time: '17:00', date: '2020-01-01' }), /gone by/)
  const night = await card('remind_me', { reminder: 'x', time: '05:00', date: day(4) })
  assert.match(night.warnings[0], /That is 05:00, in the night\. A reminder comes in quiet hours too/)
  // What a connected app isn't shown on a card is in the answer.
  assert.match((await run('remind_me', { reminder: 'x', time: '05:00', date: day(4) })).to_look_at[0], /in the night/)
  await clear()
})

test('change_reminder: another time, put off, ticked off, stopped and once more, each undone', async () => {
  await run('remind_me', { reminder: 'Ring the gas man', date: day(3), time: '17:00' })
  await run('remind_me', { reminder: 'Order the linen', time: '09:00', repeat: { every: 'day' }, date: day(1) })
  const c = await card('change_reminder', { reminder: 'gas', action: 'change', time: '18:30' })
  assert.deepEqual([c.before[1], c.after[1]], [momentText(momentOf(day(3), '17:00', L), L), momentText(momentOf(day(3), '18:30', L), L)])
  const moved = await run('change_reminder', { reminder: 'gas', action: 'change', time: '18:30' })
  assert.match(moved.message, /18:30\.$/)
  await undo('change_reminder', moved)
  const back = await run('change_reminder', { reminder: 'gas', action: 'later', minutes: 60 })
  assert.match(back.message, /at 18:00\.$/, 'push it back an hour: from its own time')
  const linen = await card('change_reminder', { reminder: 'linen', action: 'later', tomorrow: true })
  assert.match(linen.lines[0], /Only this time: then every day at 09:00 as before/)
  const once = await run('change_reminder', { reminder: 'linen', action: 'change', repeat: 'once' })
  assert.equal((await mine()).find(r => r.words === 'Order the linen').repeat, null)
  await undo('change_reminder', once)
  const done = await run('change_reminder', { reminder: 'linen', action: 'done' })
  assert.match(done.message, /Done for this time\. It comes again on .* at 09:00\.$/)
  const tuesday = await card('change_reminder', { reminder: 'linen', action: 'later', date: day(6), time: '11:00' })
  assert.equal(tuesday.after[1], momentText(momentOf(day(6), '11:00', L), L), 'this time on another day'); assert.equal(tuesday.after[2], 'Every day at 09:00')
  assert.match(tuesday.lines[0], /^Nothing comes before then\. After it, every day at 09:00 as before/, 'the days between are not hidden')
  await assert.rejects(card('change_reminder', { reminder: 'linen', action: 'later', time: '08:00' }), /not brought forward/)
  const stop = await card('change_reminder', { reminder: 'linen', action: 'stop' })
  assert.deepEqual([stop.lines[0], stop.lines[2], stop.lines[3]], ['Order the linen', 'Every day at 09:00', 'It won\'t come again.']); assert.match(stop.lines[1], / at 09:00$/, 'which one it is')
  const stopped = await run('change_reminder', { reminder: 'linen', action: 'stop' })
  assert.match(stopped.message, /^Stopped: .* at 09:00, every day at 09:00\. It won't come again\.$/)
  assert.deepEqual((await mine()).map(r => r.words), ['Ring the gas man'])
  await undo('change_reminder', stopped)
  assert.equal((await mine()).length, 2)
  // What a card would have said of an odd hour is in the answer too.
  const early = await run('change_reminder', { reminder: 'gas', action: 'change', time: '05:00' })
  assert.match(early.to_look_at[0], /in the night/); await undo('change_reminder', early)
  // A card pressed after the reminder changed does nothing.
  const old = await card('change_reminder', { reminder: 'gas', action: 'done' })
  await run('change_reminder', { reminder: 'gas', action: 'change', new_words: 'Ring the gas engineer' })
  await assert.rejects(run('change_reminder', { action: 'done', ...old.pin }), /changed since this card was made/)
  await assert.rejects(card('change_reminder', { reminder: 'gas', action: 'done', time: '10:00' }), /leave out time/)
  await assert.rejects(card('change_reminder', { reminder: 'gas', action: 'later' }), /how long/)
  await assert.rejects(card('change_reminder', { reminder: 'gas', action: 'change' }), /Say what changes/)
  await assert.rejects(card('change_reminder', { reminder: 'the', action: 'done' }), /More than one reminder matches .*Ring the gas engineer \(.* at 18:00\)/)
  await assert.rejects(card('change_reminder', { action: 'done' }), /None has gone off\. Which one/)
  await clear()
})

test('the card\'s own moment: pressed late it does what it showed, or nothing', async () => {
  // "An hour from now" and "make it six" said at one time and pressed at a later one: the clock is moved by hand.
  const real = Date
  const at = new Date(Date.now() + 86400_000); at.setUTCHours(17, 0, 0, 0)
  const clockAt = (ms, fn) => { const start = real.now(); globalThis.Date = class extends real { constructor(...a) { super(...(a.length ? a : [ms + real.now() - start])) } static now() { return ms + real.now() - start } }; return fn().finally(() => { globalThis.Date = real }) }
  await sql`INSERT INTO reminders (tenant_id, user_sub, words, at, timezone, sent_at) VALUES (${ids.a}, ${A.owner}, 'Ring the gas man', ${at}, ${L}, ${at})`
  const five = at.getTime() + 5 * 60_000
  const hour = await clockAt(five, () => card('change_reminder', { action: 'later', minutes: 60 }))
  const late = await clockAt(five + 35 * 60_000, () => run('change_reminder', { action: 'later', minutes: 60, ...hour.pin }))
  assert.equal(late.message, 'It is now for ' + momentText(five + 60 * 60_000, L) + '.')
  await sql`UPDATE reminders SET at = ${at}, sent_at = ${at}`
  const six = clock(at.getTime() + 2 * 3600_000, L).time
  const make = await clockAt(five, () => card('change_reminder', { action: 'change', time: six }))
  await assert.rejects(clockAt(five + 20 * 3600_000, () => run('change_reminder', { action: 'change', time: six, ...make.pin })), /too late for it now, so nothing was changed/)
  const again = await clockAt(five, () => card('change_reminder', { action: 'later', minutes: 60 }))
  await assert.rejects(clockAt(five + 20 * 3600_000, () => run('change_reminder', { action: 'later', minutes: 60, ...again.pin })), /gone by/)
  await clear()
})

test('two that say the same, two that are due, just once more, and a day that isn\'t one of its days', async () => {
  for (const time of ['12:00', '17:00']) await run('remind_me', { reminder: 'Check the fryer oil', date: day(3), time })
  const which = momentText(momentOf(day(3), '12:00', L), L)
  await assert.rejects(card('change_reminder', { reminder: 'check the fryer oil', action: 'stop' }), new RegExp('Check the fryer oil \\(' + which + '\\).*17:00'))
  assert.equal((await card('change_reminder', { reminder: 'Check the fryer oil (' + which + ')', action: 'stop' })).lines[0], 'Check the fryer oil')
  await sql`UPDATE reminders SET at = now() - interval '5 minutes', sent_at = now() WHERE at = ${momentOf(day(3), '12:00', L)}`
  const [due] = await mine()
  assert.equal((await card('change_reminder', { reminder: 'Check the fryer oil', action: 'done' })).pin.id, due.id, 'the one that is due')
  await assert.rejects(card('change_reminder', { reminder: 'Check the fryer oil', action: 'stop' }), /More than one/, 'gone for good is asked about')
  const daily = async words => sql`INSERT INTO reminders (tenant_id, user_sub, words, at, timezone, repeat, sent_at) VALUES (${ids.a}, ${A.owner}, ${words}, now() - interval '1 minute', ${L}, ${sql.json({ every: 'day', time: '09:00' })}, now())`
  await daily('Order the linen')
  const ask = await card('change_reminder', { action: 'done' }).catch(e => e.message)
  assert.match(ask, /More than one has gone off.*fryer oil.*linen/); assert.equal(ask.split('fryer oil').length, 2, 'only those: ' + ask)
  await clear(); await daily('Order the linen')
  const once = await run('change_reminder', { action: 'change', repeat: 'once' })
  assert.match(once.message, /^It is now for .* at 09:00\.$/, 'one more to come, and no more after it')
  const [left] = await mine(); assert.deepEqual([left.due, left.repeat], [false, null])
  await clear(); await daily('Order the linen')
  const words = await run('change_reminder', { action: 'change', new_words: 'Order the linen and the aprons' })
  assert.match(words.message, /^It is still due, from .*\. It comes again on .* at 09:00\.$/)
  await clear()
  const monday = [0, 1, 2, 3, 4, 5, 6].map(n => day(n + 3)).find(d => new Date(d + 'T12:00:00Z').getUTCDay() === 1)
  const wednesday = new Date(Date.parse(monday + 'T12:00:00Z') + 2 * 86400_000).toISOString().slice(0, 10)
  const mondays = { reminder: 'Order the gas', time: '09:00', repeat: { every: 'week', days: ['monday'] } }
  await assert.rejects(card('remind_me', { ...mondays, date: wednesday }), /Wednesday .* isn't one of its days \(every Monday at 09:00\): the first from then is Monday /)
  await run('remind_me', { ...mondays, date: monday })
  await assert.rejects(card('change_reminder', { reminder: 'gas', action: 'change', date: wednesday }), /isn't one of its days/)
  assert.match((await card('change_reminder', { reminder: 'gas', action: 'later', date: wednesday })).after[1], /^Wednesday /)
  await clear()
})

test('"that\'s done" is the one that has just gone off; my_reminders says which were sent', async () => {
  await sql`INSERT INTO reminders (tenant_id, user_sub, words, at, timezone) VALUES (${ids.a}, ${A.owner}, 'Ring the gas man', now() - interval '1 minute', ${L})`
  await run('remind_me', { reminder: 'Order the linen', date: day(2), time: '09:00' })
  await sweepReminders(quiet)
  const list = await run('my_reminders')
  assert.match(list.reminders[0].gone_off, /^Due /); assert.match(list.reminders[0].told, /no notice was sent/); assert.match(list.reminders[1].when, / at 09:00$/)
  assert.equal((await run('change_reminder', { action: 'done' })).message, 'Done. It won\'t come again.')
  assert.deepEqual((await run('my_reminders')).reminders.map(r => r.reminder), ['Order the linen'])
  await clear()
  assert.match((await run('my_reminders')).note, /None waiting/)
})

test('through the chat: a day and time changed on the card, Confirm, Undo; the words are nobody else\'s', async () => {
  const c = await cardFor('remind_me', { reminder: 'See the solicitor about the lease', date: day(3), time: '17:00' }, operator)
  assert.deepEqual(c.fields.map(f => [f.key, f.kind]), [['reminder', 'text'], ['date', 'date'], ['time', 'time']])
  const res = await ok(operator.post(`/api/ai/actions/${c.id}/confirm`, { values: { date: day(4), time: '18:15' } }))
  const done = itemOf(res, c.id)
  assert.equal(done.status, 'done', JSON.stringify(done)); assert.match(done.result, /18:15\.$/); assert.ok(done.undo_until)
  assert.deepEqual((await mine(operator)).map(r => [r.date, r.time]), [[day(4), '18:15']])
  const again = await cardFor('change_reminder', { reminder: 'solicitor', action: 'change', new_words: 'See the solicitor about the rent' }, operator)
  await ok(operator.post(`/api/ai/actions/${again.id}/confirm`, {}))
  const undone = itemOf(await ok(operator.post(`/api/ai/actions/${again.id}/undo`, {})), again.id)
  assert.equal(undone.status, 'undone', JSON.stringify(undone))
  await assert.rejects(run('change_reminder', { reminder: 'nothing like it', action: 'done' }, A.operator), /No reminder called/)
  // What a manager of Pepper gets: that it was done, by whom and when, and not a word of it.
  for (const path of ['/api/ai/done?who=all', '/api/ai/activity']) {
    const seen = JSON.stringify(await ok(owner.get(path)))
    assert.ok(!/solicitor|lease|rent/.test(seen), path + ' keeps the words to their person')
  }
  const row = (await ok(owner.get('/api/ai/done?who=all'))).rows.find(r => r.tool === 'remind_me')
  assert.deepEqual([row.label, row.title, row.lines, row.who], ['Set a reminder', null, [], A.operator + '@test.local'])
  assert.ok(!/solicitor/.test(JSON.stringify(await run('done_by_pepper', { who: 'all' }))))
  assert.ok(!/solicitor/.test(JSON.stringify(await sql`SELECT input, result FROM ai_actions WHERE tool IN ('remind_me', 'change_reminder')`)), 'nor the record itself')
  // Their own list says it, except on a device others hold.
  const own = (await ok(operator.get('/api/ai/done'))).rows.find(r => r.tool === 'remind_me')
  assert.ok(own.lines.includes('See the solicitor about the lease'))
  const [v] = await sql`SELECT id FROM venues WHERE tenant_id = ${ids.a} LIMIT 1`
  const tablet = await ok(owner.post('/api/shared-devices', { venue_id: v.id, name: 'Kitchen tablet' }))
  const there = await ok(operator.get('/api/ai/done', undefined, { [DEVICE_HEADER]: tablet.token }))
  assert.ok(!/solicitor/.test(JSON.stringify(there)))
  // A card of theirs still waiting: on For review at home, not on the tablet, and no press there uses it up.
  const waits = await cardFor('remind_me', { reminder: 'See the solicitor again', date: day(5), time: '10:00' }, operator)
  const review = headers => ok(operator.get('/api/ai/review', undefined, headers))
  assert.ok((await review()).items.some(i => i.id === waits.id))
  assert.ok(!/solicitor/.test(JSON.stringify(await review({ [DEVICE_HEADER]: tablet.token }))))
  await ok(operator.put('/api/shared-devices/my-pin', { pin: '7391' }))
  const [u] = await sql`SELECT id FROM users WHERE auth0_user_id = ${A.operator}`
  const person = await ok(operator.post('/api/shared-devices/act', { person: 'user:' + u.id, pin: '7391' }, { [DEVICE_HEADER]: tablet.token }))
  const on = { [DEVICE_HEADER]: tablet.token, [ACT_HEADER]: person.token }
  const pressed = await operator.post(`/api/ai/actions/${waits.id}/confirm`, {}, on)
  assert.equal(pressed.status, 403); assert.match(pressed.json.error, /somebody's own, and this device is shared/)
  assert.equal((await operator.post(`/api/ai/actions/${waits.id}/cancel`, {}, on)).status, 403, 'nor does Cancel there')
  assert.equal(itemOf(await ok(operator.post(`/api/ai/actions/${waits.id}/confirm`, {})), waits.id).status, 'done', 'it still waited for them')
  assert.equal((await operator.post(`/api/ai/actions/${waits.id}/undo`, {}, on)).status, 403)
  assert.equal(itemOf(await ok(operator.post(`/api/ai/actions/${waits.id}/undo`, {})), waits.id).status, 'undone')
  await clear()
})

test('not by chat on a shared device; the venue is asked only when their clocks differ', async () => {
  for (const [name, input] of [['remind_me', { reminder: 'x', in_minutes: 5 }], ['my_reminders', {}], ['change_reminder', { action: 'done' }]]) {
    const on = ctxOf(A.owner, { shared: { [DEVICE_HEADER]: 'sd_x' } })
    await assert.rejects((tool(name).describe ?? tool(name).run)(on, parseInput(tool(name), input)), /shared by everyone who uses this device/, name)
  }
  await ok(owner.post('/api/venues', { name: 'Zql Dubai', slug: 'zql-dubai', timezone: 'Asia/Dubai' }))
  await assert.rejects(card('remind_me', { reminder: 'x', date: day(3), time: '17:00' }), /different time zones.*Zql Dubai, Zql First/)
  const c = await card('remind_me', { reminder: 'x', date: day(3), time: '17:00', venue: 'dubai' })
  assert.match(c.title, /at 17:00 \(Dubai time\)\?$/)
  assert.match((await run('remind_me', { reminder: 'x', date: day(3), time: '17:00', venue: 'dubai' })).message, /\(Dubai time\)\.$/)
  assert.match((await run('my_reminders')).reminders[0].when, /at 17:00 \(Dubai time\)$/)
  assert.equal(new Date((await mine())[0].at).toISOString(), momentOf(day(3), '17:00', 'Asia/Dubai').toISOString())
  // Ten minutes from now is the same on every clock, and its card is pressed with no question either.
  const ten = await card('remind_me', { reminder: 'Check the oven', in_minutes: 10 })
  const set = await run('remind_me', { reminder: 'Check the oven', ...ten.pin })
  assert.match(set.when, / time\)$/)
  assert.ok(Math.abs(Date.parse((await mine()).find(r => r.words === 'Check the oven').at) - Date.now() - 10 * 60_000) < 61_000)
  assert.match((await card('remind_me', { reminder: 'x', date: day(3), time: '17:00', venue: 'first' })).title, /\(London time\)/)
  await assert.rejects(run('remind_me', { reminder: 'x', date: day(3), time: '17:00', venue: crypto.randomUUID() }), /isn't one of theirs any more/)
  // Nobody's venue: a private thing never shows as a venue's in Done by Pepper.
  assert.equal((await sql`SELECT count(*)::int AS n FROM ai_actions WHERE tool IN ('remind_me', 'change_reminder') AND venue_id IS NOT NULL`)[0].n, 0)
  await clear()
})

test('the tools say what they are and aren\'t, and a stray field is refused', () => {
  const d = tool('remind_me').description
  for (const w of ['send_notice', 'schedule_report', 'make_rule', 'add_hs_action', 'nobody else sees it']) assert.ok(d.includes(w), w)
  assert.match(tool('snooze_task').description, /something of the person's own is remind_me/)
  assert.match(tool('my_tasks').description, /my_reminders/)
  assert.throws(() => calledWith(tool('remind_me'), { reminder: 'x', time: '17:00', person: 'Ann' }))
})
