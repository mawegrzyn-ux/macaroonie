// Pepper's platform backlog change tools (add_backlog_item, move_backlog_item,
// update_backlog_item, outstanding 197): the platform's own Backlog board
// changed through its routes as the person, for platform admins in person on
// their own device only. Checked here, against the real routes: each tool's
// card (describe()) and its change (run()), then Undo; an item added at the
// top or the bottom lands where the board shows it; a move to a place number
// lands there in GET /api/backlog's order, Undo puts it back (also from the
// top of a column whose items shared one sort order, made within one
// millisecond: ties go by the microsecond, as the board orders them), and a place two items
// with one sort order make unreachable is refused with the nearest ones, never
// the item's own; an edit sends only the fields that change, and Undo puts
// back only those; the card shows a whole description; Undo is refused once
// the board changed it since; two items with one title are refused without a
// column and picked with one; a card pins the item it showed, so Confirm
// changes that one even after a better title match is added or a twin moves
// into its place, and refuses once it is gone; the audit rows (Undo's
// too) belong to no group, so no group's Activity tab or Done by Pepper shows
// them; an ordinary owner, someone switched in on a shared device a platform
// admin signed in, the platform admin on a shared device and a read-only
// token don't get them (the connector's list, toolsFor(), the chat's list)
// and run() refuses them; a platform admin's ordinary access token lists and
// runs them. Nothing here reads the clock but the Undo window, opened and
// used within the same test.
import test from 'node:test'
import assert from 'node:assert/strict'
import { startFakeClaude } from './support/fake-claude.mjs'

const claude = await startFakeClaude()
const { as, ok, sql, getApp, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A, PLATFORM } = await import('./support/seed.mjs')
const { makeContext } = await import('../src/ai/context.js')
const idx = await import('../src/ai/tools/index.js')
const { toolDefs } = await import('../src/ai/chat.js')
const { moveOrder, TITLE_MAX, MAX_LABELS } = await import('../src/ai/tools/backlog.js')
const { ACTION_LABELS } = await import('../../shared/pepperActions.js')
const { DEVICE_HEADER } = await import('../src/middleware/sharedDevice.js')

const CHANGE_TOOLS = ['add_backlog_item', 'move_backlog_item', 'update_backlog_item']
let ids, admin, owner, platform
const tokens = {}

// The board, each column in its own order. Backlog is numbered 0, 1, 2, 3 (as
// the page's drags leave a column); To do's three share sort order 0 (as the
// page and a promoted issue make them).
const BOARD = [
  { title: 'Alpha login screen', type: 'story', status: 'backlog', priority: 'high', labels: ['core'], story_points: 5, sort_order: 0, description: 'Sign in again.' },
  { title: 'Bravo kiosk receipts', type: 'bug', status: 'backlog', priority: 'critical', labels: ['kiosk'], sort_order: 1 },
  { title: 'Charlie rota export', type: 'task', status: 'backlog', priority: 'medium', labels: [], sort_order: 2 },
  { title: 'Delta stock counts', type: 'story', status: 'backlog', priority: 'low', labels: ['stock'], sort_order: 3 },
  { title: 'Echo email blocks', type: 'task', status: 'todo', priority: 'medium', labels: [], sort_order: 0 },
  { title: 'Foxtrot web search', type: 'task', status: 'todo', priority: 'medium', labels: [], sort_order: 0 },
  { title: 'Golf till layouts', type: 'task', status: 'todo', priority: 'medium', labels: [], sort_order: 0 },
  { title: 'Hotel printer slips', type: 'story', status: 'in_progress', priority: 'high', labels: [], sort_order: 0 },
  { title: 'India done thing', type: 'task', status: 'done', priority: 'low', labels: [], sort_order: 0 },
]

// The board's items are all made within one millisecond, a microsecond apart
// in the order listed (as a fast run can make them): the board orders ties by
// the microsecond, so the tools must too, never by the JSON created_at, which
// is to the millisecond (the Undo of a move among ties once failed now and then).
async function resetBoard(rows = BOARD) {
  await sql`DELETE FROM backlog_items`
  for (const b of rows) await ok(platform.post('/api/backlog', b), 'add ' + b.title)
  await sql`
    UPDATE backlog_items b SET created_at = timestamptz '2026-12-01 10:00:00+00' + o.n * interval '1 microsecond'
    FROM (SELECT id, row_number() OVER (ORDER BY created_at, id) AS n FROM backlog_items) o
    WHERE b.id = o.id
  `
}
/** The board as GET /api/backlog orders it: titles per column. */
async function board() {
  const g = await ok(platform.get('/api/backlog'))
  return Object.fromEntries(Object.entries(g).map(([c, rows]) => [c, rows.map(r => r.title)]))
}
const itemNamed = async title => Object.values(await ok(platform.get('/api/backlog'))).flat().find(r => r.title === title)

const quiet = { info() {}, warn() {}, error() {}, debug() {} }
async function ctxFor(principal = { isPlatformAdmin: true }, { sub = PLATFORM, shared, channel = 'staff_chat' } = {}) {
  return makeContext({
    app: await getApp(), channel, tenantId: ids.a, log: quiet,
    auth: { authorization: 'Bearer test:' + sub, ...(shared ? { shared } : {}) },
    principal: { sub, email: sub + '@test.local', ...principal }, actor: sub,
  })
}
const tool = name => idx.audienceTools('staff').find(t => t.name === name)
/** describe() or run() as a platform admin in person (or `ctx`); a refusal as { error, status }. */
async function step(name, input, which = 'run', ctx = null) {
  try {
    return await tool(name)[which](ctx ?? await ctxFor(), idx.parseInput(tool(name), input))
  } catch (err) {
    return { error: err.message, status: err.status }
  }
}
async function undo(name, out, ctx = null) {
  try {
    return await tool(name).inverse(ctx ?? await ctxFor(), out._undo)
  } catch (err) {
    return { error: err.message, status: err.status }
  }
}

/** The staff connector as a real app calls it. */
async function mcp(token, method, params = {}) {
  const app = await getApp()
  const res = await app.inject({
    method: 'POST', url: '/mcp/staff/thai-house',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer ' + token },
    payload: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  return res.json()
}
const listed = async token => (await mcp(token, 'tools/list')).result.tools
async function call(token, name, args = {}) {
  const r = (await mcp(token, 'tools/call', { name, arguments: args })).result
  return r.isError ? { error: r.content[0].text } : r.structuredContent
}

/** A card for one tool call, made through the chat as the platform admin. */
async function cardFor(name, input) {
  claude.script.push(
    () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'toolu_w' + Math.random().toString(36).slice(2, 10), name, input }] }),
    () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Check the card.' }] }),
  )
  const r = await ok(admin.post('/api/ai/chat', { message: 'do it' }, { accept: 'application/json' }))
  const card = r.items.find(i => i.type === 'action' && i.status === 'pending')
  assert.ok(card, 'a card for ' + name + ': ' + JSON.stringify(r.items.filter(i => i.type !== 'user')))
  return card
}
const itemOf = (res, id) => res.items.find(i => i.type === 'action' && i.id === id)

test.before(async () => {
  ids = await resetAndSeed()
  admin = as(PLATFORM, ids.a)
  owner = as(A.owner, ids.a)
  platform = as(PLATFORM, null)
  // A platform admin who is also a team member of the group (an access token is a team member's).
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id) VALUES (${ids.a}, 'platform@test.local', 'operator', ${PLATFORM})`
  tokens.admin = (await ok(admin.post('/api/ai/tokens', { name: 'Claude' }))).token
  tokens.adminRead = (await ok(admin.post('/api/ai/tokens', { name: 'Claude read', read_only: true }))).token
  tokens.owner = (await ok(owner.post('/api/ai/tokens', { name: 'Owner app' }))).token
  await resetBoard()
})
test.after(async () => { await claude.close(); await closeApp() })

test('moveOrder: the page\'s index on a column numbered 0, 1, 2; null between two items with one sort order', () => {
  const dense = [0, 1, 2].map(s => ({ sort_order: s }))
  assert.deepEqual([1, 2, 3, 4].map(p => moveOrder(dense, p)), [0, 1, 2, 3])
  const ties = [0, 0, 0].map(s => ({ sort_order: s }))
  assert.deepEqual([1, 2, 3, 4].map(p => moveOrder(ties, p)), [0, null, null, 1])
  assert.equal(moveOrder([{ sort_order: -2 }], 1), null, 'no sort order below 0 on the move route')
  assert.equal(moveOrder([], 1), 0)
})

test('add_backlog_item: the card shows every field; bottom and top land where the board shows them; Undo takes it off', async () => {
  // The bottom of a column: after its last item, through the chat's card and Confirm.
  const card = await cardFor('add_backlog_item', {
    title: 'Kilo voucher refunds', description: 'Refund a voucher sale to the card.', type: 'bug', priority: 'high',
    labels: ['vouchers', 'Vouchers', 'refunds'], story_points: 3,
  })
  assert.equal(card.class, 'reversible')
  assert.equal(card.title, 'Add "Kilo voucher refunds" to the platform backlog?')
  assert.deepEqual(card.lines, [
    'Column: Backlog, place 5 of 5 (the bottom)', 'Title: Kilo voucher refunds', 'Type: Bug', 'Priority: High',
    'Labels: vouchers, refunds', 'Story points: 3', 'Description: Refund a voucher sale to the card.',
  ])
  assert.equal(card.warningTitle, undefined, 'no item has that title')
  assert.equal(card.confirmLabel, 'Add item')
  assert.ok(!(await board()).backlog.includes('Kilo voucher refunds'), 'nothing added before Confirm')
  const done = itemOf(await ok(admin.post(`/api/ai/actions/${card.id}/confirm`, {})), card.id)
  assert.equal(done.status, 'done', JSON.stringify(done))
  assert.equal(done.result, 'Added "Kilo voucher refunds" to the platform backlog: Backlog, place 5 of 5.')
  assert.ok(done.undo_until, 'Undo is open')
  assert.deepEqual((await board()).backlog, ['Alpha login screen', 'Bravo kiosk receipts', 'Charlie rota export', 'Delta stock counts', 'Kilo voucher refunds'])
  const kilo = await itemNamed('Kilo voucher refunds')
  assert.deepEqual([kilo.type, kilo.priority, kilo.labels, kilo.story_points], ['bug', 'high', ['vouchers', 'refunds'], 3])
  const undone = itemOf(await ok(admin.post(`/api/ai/actions/${card.id}/undo`, {})), card.id)
  assert.equal(undone.status, 'undone', JSON.stringify(undone))
  assert.equal(await itemNamed('Kilo voucher refunds'), undefined, 'off the board again')

  // The top of a column whose items share one sort order: first in the board's order.
  const top = await step('add_backlog_item', { title: 'Lima allergens', column: 'todo', at: 'top' })
  assert.equal(top.message, 'Added "Lima allergens" to the platform backlog: To do, place 1 of 4.')
  assert.deepEqual((await board()).todo, ['Lima allergens', 'Echo email blocks', 'Foxtrot web search', 'Golf till layouts'])
  // An empty column, and the defaults (task, medium, no labels, none).
  const empty = await step('add_backlog_item', { title: 'Mike review queue', column: 'in_review' }, 'describe')
  assert.deepEqual(empty.lines, ['Column: In review, place 1 of 1 (the top)', 'Title: Mike review queue', 'Type: Task',
    'Priority: Medium', 'Labels: none', 'Story points: none', 'Description: none'])
  // An item with exactly that title already: said on the card, never refused.
  const twin = await step('add_backlog_item', { title: 'bravo KIOSK receipts' }, 'describe')
  assert.equal(twin.warningTitle, 'Already on the board with this title')
  assert.deepEqual(twin.warnings, ['Backlog, place 2', 'Titles needn\'t be unique: Confirm adds another item with this title.'])

  // Undo is refused once the item was changed on the board since; the change stays.
  assert.equal((await undo('add_backlog_item', top)).error, undefined)
  const again = await step('add_backlog_item', { title: 'November notices', column: 'in_progress' })
  await ok(platform.patch('/api/backlog/' + again._undo.id, { priority: 'critical' }))
  const refused = await undo('add_backlog_item', again)
  assert.equal(refused.status, 409)
  assert.match(refused.error, /^"November notices" was changed on the board since it was added \(its priority\), so Undo would throw that away/)
  assert.ok(await itemNamed('November notices'), 'still there')
  // Gone already: said in words.
  await ok(platform.delete('/api/backlog/' + again._undo.id))
  assert.match((await undo('add_backlog_item', again)).error, /^"November notices" is no longer on the board/)
  // The limits are the route's.
  assert.match((await step('add_backlog_item', { title: 'x'.repeat(TITLE_MAX + 1) })).error, /title/)
  assert.match((await step('add_backlog_item', { title: 'Labels', labels: Array.from({ length: MAX_LABELS + 1 }, (_, i) => 'l' + i) })).error, /labels/)
  assert.deepEqual((await board()).todo, ['Echo email blocks', 'Foxtrot web search', 'Golf till layouts'])
})

test('move_backlog_item: to a place number and another column\'s top, as the board orders them; Undo puts it back', async () => {
  await resetBoard()
  const card = await step('move_backlog_item', { title: 'delta', to_place: 2 }, 'describe')
  assert.equal(card.title, 'Move "Delta stock counts" on the platform backlog?')
  assert.deepEqual(card.lines, ['From: Backlog, place 4 of 4 (the bottom)', 'To: Backlog, place 2 of 4'])
  assert.deepEqual(card.pin, { item: (await itemNamed('Delta stock counts')).id, to_column: 'backlog' })
  const moved = await step('move_backlog_item', { title: 'delta', to_place: 2 })
  assert.equal(moved.message, 'Moved "Delta stock counts" from Backlog, place 4 to Backlog, place 2 of 4.')
  assert.deepEqual((await board()).backlog, ['Alpha login screen', 'Delta stock counts', 'Bravo kiosk receipts', 'Charlie rota export'])
  assert.equal((await undo('move_backlog_item', moved)).message, '"Delta stock counts" is back at Backlog, place 4.')
  assert.deepEqual((await board()).backlog, ['Alpha login screen', 'Bravo kiosk receipts', 'Charlie rota export', 'Delta stock counts'])

  // To the top of another column whose items share one sort order, and back.
  const across = await step('move_backlog_item', { title: 'Bravo', to_column: 'todo', to_place: 'top' })
  assert.equal(across.to, 'To do, place 1 of 4')
  let b = await board()
  assert.deepEqual(b.todo, ['Bravo kiosk receipts', 'Echo email blocks', 'Foxtrot web search', 'Golf till layouts'])
  assert.deepEqual(b.backlog, ['Alpha login screen', 'Charlie rota export', 'Delta stock counts'])
  assert.equal((await undo('move_backlog_item', across)).error, undefined)
  b = await board()
  assert.deepEqual(b.backlog, ['Alpha login screen', 'Bravo kiosk receipts', 'Charlie rota export', 'Delta stock counts'])
  assert.deepEqual(b.todo, ['Echo email blocks', 'Foxtrot web search', 'Golf till layouts'])
  // The bottom by default, within its own column.
  const bottom = await step('move_backlog_item', { title: 'Alpha' })
  assert.equal(bottom.to, 'Backlog, place 4 of 4')
  assert.deepEqual((await board()).backlog, ['Bravo kiosk receipts', 'Charlie rota export', 'Delta stock counts', 'Alpha login screen'])
  assert.equal((await undo('move_backlog_item', bottom)).error, undefined)
  assert.deepEqual((await board()).backlog, ['Alpha login screen', 'Bravo kiosk receipts', 'Charlie rota export', 'Delta stock counts'])

  // Refused in words: where it is already, past the bottom, between two items with one sort order.
  assert.match((await step('move_backlog_item', { title: 'Alpha', to_place: 'top' }, 'describe')).error,
    /^"Alpha login screen" is already at place 1 of Backlog \(the top\): nothing to move/)
  assert.match((await step('move_backlog_item', { title: 'Alpha', to_column: 'todo', to_place: 5 }, 'describe')).error,
    /^To do has 3 items, so "Alpha login screen" can go at places 1 to 4 there/)
  const tie = await step('move_backlog_item', { title: 'Alpha', to_column: 'todo', to_place: 2 }, 'describe')
  assert.equal(tie.status, 422)
  assert.match(tie.error, /^Place 2 of To do can't be reached in one move: the items around it there share one sort order.*The nearest places it can go: 1 or 4\.$/)
  // Within its own column, never the place it is at already (To do's three share sort order 0).
  assert.match((await step('move_backlog_item', { title: 'Echo', to_place: 2 }, 'describe')).error, /The nearest places it can go: 3\.$/)
  assert.match((await step('move_backlog_item', { title: 'Golf', to_place: 2 }, 'describe')).error, /The nearest places it can go: 1\.$/)
  // To the top of its column of ties, then Undo with nothing changed: the move put the others up one, and Undo still puts it back.
  const fox = await step('move_backlog_item', { title: 'Foxtrot', to_place: 'top' })
  assert.deepEqual((await board()).todo, ['Foxtrot web search', 'Echo email blocks', 'Golf till layouts'])
  assert.equal((await undo('move_backlog_item', fox)).message, '"Foxtrot web search" is back at To do, place 2.')
  assert.deepEqual((await board()).todo, ['Echo email blocks', 'Foxtrot web search', 'Golf till layouts'])

  // Undo is refused once it was moved since (here: an item moved in above it); it stays where the board put it.
  const later = await step('move_backlog_item', { title: 'Charlie', to_place: 'top' })
  await ok(platform.patch('/api/backlog/' + (await itemNamed('Delta stock counts')).id + '/move', { status: 'backlog', sort_order: 0 }))
  const refused = await undo('move_backlog_item', later)
  assert.equal(refused.status, 409)
  assert.match(refused.error, /^"Charlie rota export" was moved on the board since \(or items were moved in above it\), so Undo would undo that too/)
  assert.deepEqual((await board()).backlog, ['Delta stock counts', 'Charlie rota export', 'Alpha login screen', 'Bravo kiosk receipts'])
})

test('update_backlog_item: only the fields that change are sent, before and after on the card; Undo puts back only those', async () => {
  await resetBoard()
  const before = await itemNamed('Alpha login screen')
  const input = { title: 'alpha', priority: 'low', add_labels: ['Pepper'], remove_labels: ['CORE'], story_points: null, type: 'story' }
  const card = await step('update_backlog_item', input, 'describe')
  assert.equal(card.title, 'Change "Alpha login screen" on the platform backlog?')
  assert.deepEqual(card.lines, ['Item: "Alpha login screen" (Backlog, place 1)'])
  assert.deepEqual(card.before, ['Priority: High', 'Labels: core', 'Story points: 5'])
  assert.deepEqual(card.after, ['Priority: Low', 'Labels: Pepper', 'Story points: none'])
  assert.equal(card.confirmLabel, 'Save changes')
  const out = await step('update_backlog_item', input)
  assert.equal(out.message, 'Changed "Alpha login screen" on the platform backlog: priority, labels, story points.')
  const after = await itemNamed('Alpha login screen')
  assert.deepEqual([after.priority, after.labels, after.story_points], ['low', ['Pepper'], null])
  for (const k of ['title', 'description', 'type', 'status', 'sort_order']) assert.deepEqual(after[k], before[k], k + ' untouched')
  // Someone changes another field on the board: Undo still puts back its own, and leaves that.
  await ok(platform.patch('/api/backlog/' + after.id, { description: 'Changed on the page.' }))
  assert.equal((await undo('update_backlog_item', out)).message, '"Alpha login screen" has its earlier priority, labels, story points again.')
  const back = await itemNamed('Alpha login screen')
  assert.deepEqual([back.priority, back.labels, back.story_points, back.description], ['high', ['core'], 5, 'Changed on the page.'])

  // A new title and a cleared description, then Undo refused once the title changed again.
  const renamed = await step('update_backlog_item', { title: 'Charlie', new_title: 'Charlie rota export v2', description: '' })
  assert.deepEqual(renamed.fields, ['title'], 'a description it never had is no change')
  await ok(platform.patch('/api/backlog/' + renamed._undo.id, { title: 'Charlie rota export v3' }))
  const refused = await undo('update_backlog_item', renamed)
  assert.equal(refused.status, 409)
  assert.match(refused.error, /^"Charlie rota export v3"'s title changed again on the board since/)
  assert.ok(await itemNamed('Charlie rota export v3'))

  // Nothing to change, a label it hasn't got, more than the route takes: refused in words.
  assert.match((await step('update_backlog_item', { title: 'Bravo', priority: 'critical' }, 'describe')).error,
    /^Nothing to change: "Bravo kiosk receipts" already has those values/)
  assert.match((await step('update_backlog_item', { title: 'Bravo' }, 'describe')).error, /^Nothing to change: say what to change/)
  assert.match((await step('update_backlog_item', { title: 'Bravo', remove_labels: ['stock'] }, 'describe')).error,
    /^"Bravo kiosk receipts" has no label stock to remove: its labels are kiosk/)
  const many = Array.from({ length: MAX_LABELS }, (_, i) => 'extra' + i)
  assert.match((await step('update_backlog_item', { title: 'Bravo', add_labels: many }, 'describe')).error, /^An item takes at most 10 labels/)

  // A long description: the card shows the whole text before and after, so a change at its end shows.
  const long = 'A paragraph about the stock counts. '.repeat(30).trim()
  await ok(platform.patch('/api/backlog/' + (await itemNamed('Delta stock counts')).id, { description: long }))
  const longer = await step('update_backlog_item', { title: 'Delta', description: long + ' Blocked by vouchers.' }, 'describe')
  assert.deepEqual(longer.before, ['Description: ' + long])
  assert.deepEqual(longer.after, ['Description: ' + long + ' Blocked by vouchers.'])
})

test('two items with one title: refused without a column, listing where each is; picked with a column, and a place in one column', async () => {
  await resetBoard([
    ...BOARD,
    { title: 'Fix login redirect', type: 'bug', status: 'backlog', priority: 'high', labels: [], sort_order: 9 },
    { title: 'Fix login redirect', type: 'bug', status: 'todo', priority: 'low', labels: [], sort_order: 9 },
    { title: 'Fix login redirect', type: 'bug', status: 'todo', priority: 'medium', labels: [], sort_order: 10 },
  ])
  const which = await step('move_backlog_item', { title: 'fix login', to_column: 'done' }, 'describe')
  assert.equal(which.status, 409)
  assert.match(which.error, /^3 items have exactly the title "Fix login redirect": Backlog, place 5; To do, place 4; To do, place 5\. Say which with its column/)
  const backlog = await step('update_backlog_item', { title: 'fix login', column: 'backlog', priority: 'critical' }, 'describe')
  assert.deepEqual(backlog.lines, ['Item: "Fix login redirect" (Backlog, place 5)'])
  const twins = Object.values(await ok(platform.get('/api/backlog'))).flat().filter(r => r.title === 'Fix login redirect')
  assert.deepEqual(backlog.pin, { item: twins.find(r => r.status === 'backlog').id })
  assert.match((await step('update_backlog_item', { title: 'fix login', column: 'todo', priority: 'critical' }, 'describe')).error,
    /^2 items have exactly the title "Fix login redirect": To do, place 4; To do, place 5\. Say which with its place in To do/)
  const fifth = await step('update_backlog_item', { title: 'fix login', column: 'todo', place: 5, priority: 'critical' }, 'describe')
  assert.deepEqual(fifth.before, ['Priority: Medium'])
  assert.deepEqual(fifth.pin, { item: twins.find(r => r.status === 'todo' && r.priority === 'medium').id })
  assert.match((await step('update_backlog_item', { title: 'fix login', column: 'todo', place: 1, priority: 'critical' }, 'describe')).error,
    /^No item titled "Fix login redirect" is at place 1 of To do: they are at To do, place 4; To do, place 5/)
  const out = await step('move_backlog_item', { title: 'fix login', column: 'todo', place: 4, to_column: 'done', to_place: 'top' })
  assert.equal(out.message, 'Moved "Fix login redirect" from To do, place 4 to Done, place 1 of 2.')
  assert.equal((await ok(platform.get('/api/backlog'))).done[0].priority, 'low', 'the one at place 4')
})

test('a card changes the item it showed: a better title match added since, a twin moved into its place, or gone', async () => {
  // Part of a title: an item added before Confirm whose title starts with those words isn't the one changed.
  await resetBoard([{ title: 'Fix login redirect', type: 'bug', status: 'backlog', priority: 'low', labels: [], sort_order: 0 }])
  const card = await cardFor('update_backlog_item', { title: 'login', priority: 'critical' })
  assert.equal(card.title, 'Change "Fix login redirect" on the platform backlog?')
  await ok(platform.post('/api/backlog', { title: 'Login audit', type: 'task', status: 'backlog', priority: 'medium', labels: [] }))
  const done = itemOf(await ok(admin.post(`/api/ai/actions/${card.id}/confirm`, {})), card.id)
  assert.equal(done.result, 'Changed "Fix login redirect" on the platform backlog: priority.')
  assert.deepEqual([(await itemNamed('Fix login redirect')).priority, (await itemNamed('Login audit')).priority], ['critical', 'medium'])

  // Twins: the one the card showed at place 2, after the item above it goes and the other twin moves up into place 2.
  await resetBoard([
    { title: 'Zulu', type: 'task', status: 'backlog', priority: 'medium', labels: [], sort_order: 0 },
    { title: 'Dup item', type: 'task', status: 'backlog', priority: 'high', labels: [], sort_order: 1 },
    { title: 'Dup item', type: 'task', status: 'backlog', priority: 'low', labels: [], sort_order: 2 },
  ])
  const twin = await cardFor('move_backlog_item', { title: 'Dup item', column: 'backlog', place: 2, to_column: 'done' })
  assert.deepEqual(twin.lines, ['From: Backlog, place 2 of 3', 'To: Done, place 1 of 1 (the top)'])
  await ok(platform.delete('/api/backlog/' + (await itemNamed('Zulu')).id))
  assert.equal(itemOf(await ok(admin.post(`/api/ai/actions/${twin.id}/confirm`, {})), twin.id).status, 'done')
  const g = await ok(platform.get('/api/backlog'))
  assert.deepEqual([g.done.map(r => r.priority), g.backlog.map(r => r.priority)], [['high'], ['low']], 'the high one moved')

  // Gone before Confirm: refused, and nothing else is changed.
  const gone = await cardFor('update_backlog_item', { title: 'Dup item', column: 'backlog', story_points: 8 })
  await ok(platform.delete('/api/backlog/' + g.backlog[0].id))
  await ok(platform.post('/api/backlog', { title: 'Dup item', type: 'task', status: 'backlog', priority: 'low', labels: [] }))
  const res = await ok(admin.post(`/api/ai/actions/${gone.id}/confirm`, {}))
  assert.equal(itemOf(res, gone.id).status, 'failed')
  assert.match(JSON.stringify(res), /The item on the card is no longer on the board/)
  const dups = Object.values(await ok(platform.get('/api/backlog'))).flat().filter(r => r.title === 'Dup item')
  assert.deepEqual(dups.map(r => r.story_points), [null, null], 'neither item with that title is changed')
})

test('who may: platform admins in person on their own device; nobody else lists, finds or runs them', async () => {
  await resetBoard()
  const manageAll = Object.fromEntries(idx.TOOL_MODULE_KEYS.map(k => [k, 'manage']))
  const acting = { sub: PLATFORM, isPlatformAdmin: true, acting: { kind: 'office', name: 'Manager' } }
  for (const name of CHANGE_TOOLS) {
    const t = tool(name)
    assert.equal(t.platform, true, name)
    assert.equal(t.class, 'reversible', name)
    assert.ok(ACTION_LABELS[name], name + ' has words for the Activity tab and the reports')
    assert.equal(idx.toolAllowed(t, manageAll), false, 'all Manage is not enough')
    assert.equal(idx.toolAllowed(t, {}, acting), false, 'someone switched in on a platform admin\'s tablet')
    assert.ok(!idx.staffToolsFor(acting).includes(t) && !idx.staffToolsFor(null).includes(t))
    assert.ok(idx.staffToolsFor({ isPlatformAdmin: true }).includes(t) && idx.staffToolsFor({ platformAdminToken: true }).includes(t))
    assert.ok(!toolDefs({ channel: 'staff_chat', principal: acting }).some(d => d.name === name), 'not in the chat\'s list for them')
    assert.equal(idx.findTool({ channel: 'staff_chat', principal: acting }, name), null)
  }
  const inputs = {
    add_backlog_item: { title: 'Nobody adds this' },
    move_backlog_item: { title: 'Alpha', to_place: 'bottom' },
    update_backlog_item: { title: 'Alpha', priority: 'low' },
  }
  const shared = { [DEVICE_HEADER]: 'a-device-token' }
  for (const name of CHANGE_TOOLS) {
    for (const which of ['describe', 'run']) {
      for (const ctx of [await ctxFor({}, { sub: A.owner }), await ctxFor(acting),
        makeContext({ app: await getApp(), channel: 'guest_chat', tenantId: ids.a })]) {
        const r = await step(name, inputs[name], which, ctx)
        assert.equal(r.status, 403, name + ' ' + which)
        assert.equal(r.error, 'Only Macaroonie\'s platform admins can change the platform backlog.')
      }
      // The platform admin on a shared device: a change there needs someone switched in, whom the route refuses.
      const onDevice = await step(name, inputs[name], which, await ctxFor({ isPlatformAdmin: true }, { shared }))
      assert.match(onDevice.error, /^The platform backlog isn't changed on a shared device/)
      // A principal that claims too much doesn't get past the route: the owner's own login is asked.
      assert.match((await step(name, inputs[name], which, await ctxFor({ isPlatformAdmin: true }, { sub: A.owner }))).error,
        /Platform admin access required/)
    }
  }
  assert.deepEqual(await board(), Object.fromEntries(['backlog', 'todo', 'in_progress', 'in_review', 'done']
    .map(c => [c, BOARD.filter(b => b.status === c).map(b => b.title)])), 'nothing changed')
})

test('the connector: a platform admin\'s token lists and runs them; read-only and an owner\'s token don\'t', async () => {
  await resetBoard()
  const full = await listed(tokens.admin)
  for (const name of CHANGE_TOOLS) {
    const t = full.find(x => x.name === name)
    assert.ok(t, name + ' listed')
    assert.equal(t.annotations.readOnlyHint, false)
    assert.equal(t.annotations.destructiveHint, false)
    assert.match(t.description, /Platform admins only/)
  }
  const read = (await listed(tokens.adminRead)).map(x => x.name)
  assert.ok(read.includes('list_backlog') && !CHANGE_TOOLS.some(n => read.includes(n)), 'a read-only token reads only')
  const owners = (await listed(tokens.owner)).map(x => x.name)
  assert.ok(!owners.some(n => n.endsWith('backlog') || n.includes('backlog_item')))

  // The connector runs a change straight away (no card); ids stay out of what it says.
  const added = await call(tokens.admin, 'add_backlog_item', { title: 'Oscar connector item', column: 'in_review' })
  assert.equal(added.message, 'Added "Oscar connector item" to the platform backlog: In review, place 1 of 1.')
  assert.equal(added._undo, undefined)
  assert.ok(!JSON.stringify(added).includes((await itemNamed('Oscar connector item')).id))
  assert.equal((await call(tokens.admin, 'move_backlog_item', { title: 'Oscar', to_column: 'done', to_place: 'top' })).to, 'Done, place 1 of 2')
  assert.deepEqual((await call(tokens.admin, 'update_backlog_item', { title: 'Oscar', priority: 'high' })).fields, ['priority'])
  assert.match((await call(tokens.adminRead, 'add_backlog_item', { title: 'Read only' })).error, /^This access token can only read/)
  assert.match((await call(tokens.owner, 'move_backlog_item', { title: 'Oscar' })).error, /Unknown tool move_backlog_item/)
  assert.equal(await itemNamed('Read only'), undefined)
})

test('the audit: every change and its Undo belong to no group, so no group\'s Activity tab or Done by Pepper shows them', async () => {
  await resetBoard()
  const card = await cardFor('update_backlog_item', { title: 'Golf', priority: 'high' })
  await ok(admin.post(`/api/ai/actions/${card.id}/confirm`, {}))
  await ok(admin.post(`/api/ai/actions/${card.id}/undo`, {}))
  assert.equal((await itemNamed('Golf till layouts')).priority, 'medium', 'undone')
  const rows = await sql`SELECT tenant_id, tool, ok, undo_of, user_sub FROM ai_actions WHERE tool = ANY(${CHANGE_TOOLS}) ORDER BY created_at`
  assert.ok(rows.length >= 8, rows.length + ' rows')
  assert.ok(rows.every(r => r.tenant_id === null), 'no tenant on any')
  assert.ok(rows.some(r => r.undo_of && r.tool === 'update_backlog_item' && r.ok), 'the Undo\'s own row')
  assert.ok(rows.every(r => r.user_sub === PLATFORM || r.user_sub === null))
  for (const who of [owner, admin]) {
    const activity = await ok(who.get('/api/ai/activity'))
    assert.ok(!activity.some(r => CHANGE_TOOLS.includes(r.tool)), 'not on the Activity tab')
    const done = await ok(who.get('/api/ai/done?who=all'))
    assert.ok(!done.rows.some(r => CHANGE_TOOLS.includes(r.tool)), 'not in Done by Pepper')
  }
})
