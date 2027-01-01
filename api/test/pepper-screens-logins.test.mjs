// Pepper: messages on the signage screens, what a screen shows, and stopping a login
// (1 Jan 2027, no migration; docs/claude/outstanding/pepper.md 860). Run through the
// tools as a chat runs them, with no model; the typed word itself is chat.js's
// (pepper-actions.test.mjs).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, getApp, closeApp, sql } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { makeContext } from '../src/ai/context.js'
import { audienceTools, parseInput, toolAllowed } from '../src/ai/tools/index.js'

const quiet = { info() {}, warn() {}, error() {}, debug() {}, child() { return this } }
let ids, owner, app, V, V2, left, right, bar, board, poster, day
const tool = name => audienceTools('staff').find(t => t.name === name)
const ctxOf = (sub = A.owner, extra = {}) => makeContext({
  app, channel: 'staff_chat', tenantId: ids.a, log: quiet, auth: { authorization: 'Bearer test:' + sub },
  principal: { sub, email: sub + '@test.local' }, actor: sub + '@test.local', ...extra,
})
const run = (name, input = {}, sub, extra) => tool(name).run(ctxOf(sub, extra), parseInput(tool(name), input))
const card = (name, input = {}, sub, extra) => tool(name).describe(ctxOf(sub, extra), parseInput(tool(name), input))
const confirm = async (name, input = {}, sub) => run(name, { ...input, ...(await card(name, input, sub)).pin }, sub)
const undo = (name, out) => tool(name).inverse(ctxOf(), out._undo)
const on = async () => (await ok(owner.get('/api/screens/messages'))).map(m => m.words)
const screenOf = async id => (await ok(owner.get('/api/screens/screens'))).screens.find(s => s.id === id)

before(async () => {
  ids = await resetAndSeed()
  app = await getApp()
  owner = as(A.owner, ids.a)
  V = await ok(owner.post('/api/venues', { name: 'Zql First', slug: 'zql-first', timezone: 'Europe/London' }))
  V2 = await ok(owner.post('/api/venues', { name: 'Zql Second', slug: 'zql-second', timezone: 'Europe/London' }))
  const screen = (name, place, venue = V) => ok(owner.post('/api/screens/screens', { venue_id: venue.id, name, place }), name)
  left = await screen('Counter left', 'Counter'); right = await screen('Counter right', 'Counter'); bar = await screen('Over the bar', 'Bar')
  await screen('Zql far', 'Window', V2)
  // Linked and heard from just now, but the bar's an hour ago.
  await sql`UPDATE screens SET secret_hash = md5(id::text), last_seen_at = now() WHERE tenant_id = ${ids.a}`
  await sql`UPDATE screens SET last_seen_at = now() - interval '1 hour' WHERE id = ${bar.id}`
  board = await ok(owner.post('/api/screens/designs', { name: 'Lunch board' }))
  poster = await ok(owner.post('/api/screens/designs/media', { name: 'Steak night', url: '/uploads/x.jpg', width: 1920, height: 1080 }))
  day = await ok(owner.post('/api/screens/playlists', { name: 'All day' }))
})
after(closeApp)

test('show_screen_message: the words, where, how long, who won\'t get it; on at once; Undo takes it off', async () => {
  const c = await card('show_screen_message', { message: 'The kitchen closes at 21:30 tonight', venue: V.id })
  assert.deepEqual(c.lines, ['"The kitchen closes at 21:30 tonight"', 'On every screen at ' + V.name + ' (3 screens)', 'Along the bottom', 'For: an hour'])
  assert.deepEqual(c.warnings, ['Over the bar is offline and won\'t show it until back.'])
  const out = await run('show_screen_message', { message: 'The kitchen closes at 21:30 tonight', venue: V.id })
  assert.deepEqual(await on(), ['The kitchen closes at 21:30 tonight'])
  assert.match((await undo('show_screen_message', out)).message, /off the screens/)
  assert.deepEqual(await on(), [])
  const counter = await card('show_screen_message', { message: 'Two for one', venue: V.id, places: ['counter'], urgent: true, look: 'full', lasts: 'off' })
  assert.deepEqual(counter.lines.slice(1), ['On the screens in Counter at ' + V.name + ' (2 screens)', 'Over the whole screen, urgent: white on red', 'For: until it is taken off'])
  assert.equal(counter.warnings, undefined)
  await assert.rejects(card('show_screen_message', { message: 'x', venue: V.id, places: ['Roof'] }), /No place called "Roof".*Bar, Counter/)
  await assert.rejects(card('show_screen_message', { message: 'x', every_venue: true, places: ['Bar'] }), /At every venue/)
  assert.match((await card('show_screen_message', { message: 'x', every_venue: true })).lines[1], /^On every screen at both venues \(4 screens\)$/)
  assert.throws(() => parseInput(tool('show_screen_message'), { message: 'x'.repeat(201), venue: V.id }))
  await sql`UPDATE screens SET secret_hash = NULL WHERE venue_id = ${V2.id}`
  await assert.rejects(card('show_screen_message', { message: 'x', venue: V2.id }), /No signage screen at Zql Second is linked yet/)
  await sql`UPDATE screens SET secret_hash = md5(id::text) WHERE venue_id = ${V2.id}`
})

test('screens_status says what is on and which screens have it; take_message_off finds it by its words', async () => {
  await run('show_screen_message', { message: 'Wi-Fi is down', venue: V.id, lasts: 'off' })
  await run('show_screen_message', { message: 'Two for one cocktails', venue: V.id, places: ['Bar'], lasts: 'off' })
  const s = await run('screens_status', { venue: V.id })
  assert.deepEqual(s.messages.map(m => [m.says, m.where]), [['Two for one cocktails', 'On the screens in Bar, until it is taken off.'], ['Wi-Fi is down', 'On every screen, until it is taken off.']])
  assert.match(s.messages[1].reach, /It is on 0 of 3 screens/)
  await assert.rejects(card('take_message_off', { venue: V.id }), /More than one message is on/)
  await assert.rejects(card('take_message_off', { venue: V.id, message: 'nothing like it' }), /No message on the screens says that/)
  const c = await card('take_message_off', { venue: V.id, message: 'wi-fi' })
  assert.match(c.lines[0], /^"Wi-Fi is down" at /)
  // Another one put up with the same words after the card stays.
  await run('show_screen_message', { message: 'Wi-Fi is down again', venue: V.id, lasts: 'off' })
  await run('take_message_off', { venue: V.id, message: 'wi-fi', ...c.pin })
  assert.deepEqual((await on()).sort(), ['Two for one cocktails', 'Wi-Fi is down again'])
  await confirm('take_message_off', { all: true })
  assert.deepEqual(await on(), [])
  // Named or not, what was done at one venue is that venue's; one change at several is said to be missing there.
  const venues = (await sql`SELECT venue_id FROM ai_actions WHERE tenant_id = ${ids.a} AND tool = 'take_message_off' ORDER BY created_at`).map(r => r.venue_id)
  assert.deepEqual(venues, [V.id, V.id])
  assert.match((await run('done_by_pepper', { venue: V.id })).not_in_this_list, /several venues at once, or to something the venues share.*ask without a venue/)
  assert.equal((await run('done_by_pepper', {})).not_in_this_list, undefined)
  await assert.rejects(card('take_message_off', {}), /No message is on the screens now/)
  assert.equal((await run('screens_status', {})).messages, 'none on now')
})

test('change_screen_shows: a board, a picture or a playlist by name, on a screen or a place; Undo puts each back', async () => {
  const c = await card('change_screen_shows', { venue: V.id, screens: ['Counter left'], show: 'lunch' })
  assert.equal(c.title, 'Show Lunch board on Counter left?')
  assert.deepEqual([c.before, c.after], [['Counter left: nothing'], ['Counter left: Lunch board']])
  await run('change_screen_shows', { venue: V.id, screens: ['Counter left'], show: 'lunch' })
  assert.equal((await screenOf(left.id)).design_id, board.id)
  const both = await run('change_screen_shows', { venue: V.id, place: 'counter', show: 'All day' })
  assert.deepEqual([(await screenOf(left.id)).playlist_id, (await screenOf(right.id)).playlist_id], [day.id, day.id])
  await undo('change_screen_shows', both)
  assert.deepEqual([(await screenOf(left.id)).design_id, (await screenOf(right.id)).design_id, (await screenOf(left.id)).playlist_id], [board.id, null, null])
  const pic = await run('change_screen_shows', { venue: V.id, screens: ['Over the bar'], show: 'Steak night' })
  assert.equal((await screenOf(bar.id)).design_id, poster.id)
  await ok(owner.post('/api/screens/screens/show', { venue_id: V.id, screen_ids: [bar.id], design_id: board.id }))
  await assert.rejects(undo('change_screen_shows', pic), /changed since/)
  await assert.rejects(card('change_screen_shows', { venue: V.id, screens: ['Over the bar'], show: 'Lunch board' }), /shows that already/)
  await assert.rejects(card('change_screen_shows', { venue: V.id, show: 'Lunch board' }), /Which screens/)
  await assert.rejects(card('change_screen_shows', { venue: V.id, every_screen: true }), /Say what to show/)
  await ok(owner.post('/api/screens/playlists', { name: 'Lunch board' }))
  await assert.rejects(card('change_screen_shows', { venue: V.id, screens: ['Counter right'], show: 'Lunch board' }), /more than one "Lunch board": a board, a playlist/)
  assert.match((await card('change_screen_shows', { venue: V.id, screens: ['Counter right'], show: 'Lunch board', kind: 'playlist' })).lines[1], /A playlist/)
  // Two screens that showed different things, and one of those deleted since: Undo puts back both or neither.
  const gone = await ok(owner.post('/api/screens/designs', { name: 'Gone soon' }))
  await ok(owner.post('/api/screens/screens/show', { venue_id: V.id, screen_ids: [right.id], design_id: gone.id }))
  const two = await run('change_screen_shows', { venue: V.id, place: 'Counter', show: 'All day' })
  await ok(owner.delete('/api/screens/designs/' + gone.id))
  await assert.rejects(undo('change_screen_shows', two), /What Counter right showed has been deleted since, so nothing was put back/)
  assert.deepEqual([(await screenOf(left.id)).playlist_id, (await screenOf(right.id)).playlist_id], [day.id, day.id])
  const none = await card('change_screen_shows', { venue: V.id, screens: ['Over the bar'], nothing: true })
  assert.match(none.lines[1], /not a dark screen/)
  await confirm('change_screen_shows', { venue: V.id, screens: ['Over the bar'], nothing: true })
  // Another board of a nearer name made after the card: Confirm does nothing, and asks for a new look.
  const held = await card('change_screen_shows', { venue: V.id, screens: ['Over the bar'], show: 'steak' })
  await ok(owner.post('/api/screens/designs', { name: 'Steak' }))
  await assert.rejects(run('change_screen_shows', { venue: V.id, screens: ['Over the bar'], show: 'steak', ...held.pin }), /changed since this card was made/)
  assert.equal((await screenOf(bar.id)).design_id, null)
  assert.equal((await screenOf(bar.id)).design_id, null)
  // A screen in a wall shows what the wall does.
  const wall = await ok(owner.post('/api/screens/walls', { venue_id: V.id, name: 'Zql wall', cols: 2, rows: 1 }))
  await sql`UPDATE screens SET wall_id = ${wall.id}, wall_col = 0, wall_row = 0 WHERE id = ${right.id}`
  await assert.rejects(card('change_screen_shows', { venue: V.id, screens: ['Counter right'], show: 'Steak night' }), /in a wall/)
  assert.match((await card('change_screen_shows', { venue: V.id, place: 'Counter', show: 'Steak night' })).warnings[0], /Counter right is in a wall, so left as/)
})

test('the screens are for Digital signage at Use; another group\'s are never found', async () => {
  for (const name of ['show_screen_message', 'take_message_off', 'change_screen_shows']) {
    assert.equal(toolAllowed(tool(name), { screens: 'use' }), true, name)
    assert.equal(toolAllowed(tool(name), { screens: 'view', website: 'manage' }), false, name)
    await assert.rejects(run(name, { venue: V.id, message: 'x', all: true, every_screen: true, nothing: true }, A.viewer), /permission/, name)
  }
  const theirs = makeContext({ ...ctxOf(B.owner), tenantId: ids.b })
  await assert.rejects(tool('show_screen_message').describe(theirs, parseInput(tool('show_screen_message'), { message: 'x', venue: V.id })), /No venue called|no venues yet/)
})

test('set_login: the owner stops a login with a typed word, and lets them back in; nobody else, never their own', async () => {
  await sql`UPDATE users SET full_name = 'Olly Operator' WHERE tenant_id = ${ids.a} AND auth0_user_id = ${A.operator}`
  const active = async () => (await sql`SELECT is_active FROM users WHERE tenant_id = ${ids.a} AND auth0_user_id = ${A.operator}`)[0].is_active
  const c = await card('set_login', { person: 'Olly', can_sign_in: false })
  assert.equal(tool('set_login').class, 'destructive'); assert.equal(tool('set_login').chatOnly, true)
  assert.equal(c.title, 'Stop Olly Operator signing in?'); assert.equal(c.confirm_word, 'Operator')
  assert.ok(c.lines.some(l => /until an owner lets them back in/.test(l)), c.lines.join(' | '))
  await assert.rejects(card('set_login', { person: 'Olly', can_sign_in: true }), /can sign in already/)
  await run('set_login', { person: 'Olly Operator', can_sign_in: false })
  assert.equal(await active(), false)
  const back = await card('set_login', { person: 'Olly', can_sign_in: true })
  assert.match(back.title, /sign in again\?/); assert.ok(back.lines.some(l => /Operator role can do/.test(l)), back.lines.join(' | '))
  await run('set_login', { person: 'Olly', can_sign_in: true })
  assert.equal(await active(), true)
  // The card is for the login it showed: that one gone and another Olly there now, Confirm stops nobody.
  const held = await card('set_login', { person: 'Olly', can_sign_in: false })
  await sql`UPDATE users SET full_name = 'Somebody Else' WHERE tenant_id = ${ids.a} AND auth0_user_id = ${A.operator}`
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, full_name) VALUES (${ids.a}, 'olly2@test.local', 'viewer', 'a-olly2', 'Olly Other')`
  const stopped = await run('set_login', { person: 'Olly', can_sign_in: false, ...held.pin })
  assert.equal(stopped.person, 'Somebody Else', 'the login the card was made for')
  assert.equal((await sql`SELECT is_active FROM users WHERE auth0_user_id = 'a-olly2'`)[0].is_active, true)
  await assert.rejects(run('set_login', { person: 'Olly', can_sign_in: false, id: crypto.randomUUID() }), /isn't there any more/)
  await sql`UPDATE users SET full_name = 'Olly Operator', is_active = true WHERE tenant_id = ${ids.a} AND auth0_user_id = ${A.operator}`
  await sql`DELETE FROM users WHERE auth0_user_id = 'a-olly2'`
  const [me] = await sql`SELECT email FROM users WHERE tenant_id = ${ids.a} AND auth0_user_id = ${A.owner}`
  await assert.rejects(card('set_login', { person: me.email, can_sign_in: false }), /your own login/)
  await assert.rejects(run('set_login', { person: 'Olly', can_sign_in: false }, A.admin), /Only the group's owner/)
  await assert.rejects(run('set_login', { person: 'Olly', can_sign_in: false }, A.owner, { channel: 'staff_mcp' }), /in Macaroonie itself/)
  assert.equal(await active(), true)
  assert.equal((await sql`SELECT count(*)::int AS n FROM ai_actions WHERE tool = 'set_login' AND ok`)[0].n, 3)
})
