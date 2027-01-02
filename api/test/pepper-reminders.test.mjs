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
const { DEVICE_HEADER } = await import('../src/middleware/sharedDevice.js')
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
  assert.deepEqual(c.lines.slice(0, 2), ['Ring the gas man', momentText(at, L)])
  assert.match(c.lines[2], /only: notices aren't on for any of your own devices/)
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
    assert.equal(c.pin.date, day(1)); assert.ok(c.warnings.some(w => /has gone by today, so this is tomorrow/.test(w)))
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
  await run('remind_me', { reminder: 'Order the linen', time: '09:00', repeat: { every: 'day' }, date: day(2) })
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
  assert.match(done.message, /Done for this time\. It comes again on /)
  const stop = await card('change_reminder', { reminder: 'linen', action: 'stop' })
  assert.deepEqual(stop.lines, ['Order the linen', 'It won\'t come again.'])
  const stopped = await run('change_reminder', { reminder: 'linen', action: 'stop' })
  assert.deepEqual((await mine()).map(r => r.words), ['Ring the gas man'])
  await undo('change_reminder', stopped)
  assert.equal((await mine()).length, 2)
  // A card pressed after the reminder changed does nothing.
  const old = await card('change_reminder', { reminder: 'gas', action: 'done' })
  await run('change_reminder', { reminder: 'gas', action: 'change', new_words: 'Ring the gas engineer' })
  await assert.rejects(run('change_reminder', { action: 'done', ...old.pin }), /changed since this card was made/)
  await assert.rejects(card('change_reminder', { reminder: 'gas', action: 'done', time: '10:00' }), /leave out time/)
  await assert.rejects(card('change_reminder', { reminder: 'gas', action: 'later' }), /how long/)
  await assert.rejects(card('change_reminder', { reminder: 'gas', action: 'change' }), /Say what changes/)
  await assert.rejects(card('change_reminder', { reminder: 'the', action: 'done' }), /More than one reminder matches/)
  await assert.rejects(card('change_reminder', { action: 'done' }), /None has gone off\. Which one/)
  await clear()
})

test('"that\'s done" is the one that has just gone off; my_reminders says which were sent', async () => {
  await sql`INSERT INTO reminders (tenant_id, user_sub, words, at, timezone) VALUES (${ids.a}, ${A.owner}, 'Ring the gas man', now() - interval '1 minute', ${L})`
  await run('remind_me', { reminder: 'Order the linen', date: day(2), time: '09:00' })
  await sweepReminders(quiet)
  const list = await run('my_reminders')
  assert.match(list.reminders[0].gone_off, /^Due /); assert.match(list.reminders[0].told, /no notice was sent/); assert.match(list.reminders[1].when, / at 09:00$/)
  assert.equal((await run('change_reminder', { action: 'done' })).message, 'Done.')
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
  assert.match(c.lines[1], /at 17:00 \(Dubai time\)$/)
  await run('remind_me', { reminder: 'x', date: day(3), time: '17:00', venue: 'dubai' })
  assert.equal(new Date((await mine())[0].at).toISOString(), momentOf(day(3), '17:00', 'Asia/Dubai').toISOString())
  await clear()
})

test('the tools say what they are and aren\'t, and a stray field is refused', () => {
  const d = tool('remind_me').description
  for (const w of ['send_notice', 'schedule_report', 'make_rule', 'add_hs_action', 'nobody else sees it']) assert.ok(d.includes(w), w)
  assert.match(tool('snooze_task').description, /something of the person's own is remind_me/)
  assert.match(tool('my_tasks').description, /my_reminders/)
  assert.throws(() => calledWith(tool('remind_me'), { reminder: 'x', time: '17:00', person: 'Ann' }))
})
