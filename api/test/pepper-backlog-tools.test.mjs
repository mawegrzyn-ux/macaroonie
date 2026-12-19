// Pepper's platform backlog tools (list_backlog, get_backlog_item): the
// platform's own Backlog board read through GET /api/backlog as the person,
// for platform admins only. Checked here: a platform admin's access token
// (full and read-only) on the staff connector lists and runs both, passing
// the route's requirePlatformAdmin through the in-process call; the filters,
// Done left out unless asked for, the counts, the cap and how many it left
// out, one item by its title, several matches and none; an owner who isn't a
// platform admin never sees them (connector list, a call by name, the staff
// chat's tool list and a call there) and run() refuses them; the registry's
// rules (toolAllowed(), staffToolsFor(), objectActions()); the route stays
// the real gate; and a platform admin taken off the list loses them on their
// tokens at once.
// Fix round (15 Dec 2026): an empty list says when only Done items or another
// column's match; items with exactly one title all come back from
// get_backlog_item (MAX_SAME at most); a chat whose tool search found a
// backlog tool keeps its definition (deferred, never run) for whoever asks
// next without it, as the API refuses a reference to a tool not in `tools`.
// The narrow gate (15 Dec 2026, core's own pull request first): a platform
// admin's token passes requirePlatformAdmin and nothing else of a platform
// admin's (core's req.platformAdminToken, the principal's
// platformAdminToken), so its other tools are its person's own in the group:
// an operator's, with the two Backlog tools.
// Token gate fix round (15 Dec 2026): someone switched in on a shared tablet
// a platform admin signed in can't make an access token, which would be the
// signed-in account's (its platform admin and its role) off the device.
import test from 'node:test'
import assert from 'node:assert/strict'
import { startFakeClaude } from './support/fake-claude.mjs'

const claude = await startFakeClaude()
const { as, ok, sql, getApp, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A, PLATFORM } = await import('./support/seed.mjs')
const { makeContext, staffPermissionLevel } = await import('../src/ai/context.js')
const idx = await import('../src/ai/tools/index.js')
const { objectActions } = await import('../src/ai/registry.js')
const { MAX_LIST, DESCRIPTION_CLIP, MAX_SAME } = await import('../src/ai/tools/backlog.js')
const { toolDefs } = await import('../src/ai/chat.js')
const { DEVICE_HEADER, ACT_HEADER } = await import('../src/middleware/sharedDevice.js')

let ids, admin, owner
const tokens = {}
const itemIds = []

const LONG = 'Two read-only tools on the staff connector so Claude can read the board. ' +
  'They read through the route as the person, so requirePlatformAdmin stays the gate; titles only, never ids. ' +
  'The list is capped and says how many it left out, and Done is hidden unless asked for. End of the description.'

// The board, in each column's own order (sort_order), Done last.
const BOARD = [
  { title: 'Pepper backlog tools', type: 'story', status: 'backlog', priority: 'high', labels: ['pepper'], story_points: 3, sort_order: 0, description: LONG },
  { title: 'Kiosk receipts reprint', type: 'bug', status: 'backlog', priority: 'critical', labels: ['kiosk'], sort_order: 1, description: 'Reprint from the done screen.' },
  { title: 'Rota tip pots export', type: 'task', status: 'todo', priority: 'medium', labels: ['rota'], sort_order: 0 },
  { title: 'Pepper write tools for the backlog', type: 'story', status: 'todo', priority: 'low', labels: ['pepper', 'later'], sort_order: 1 },
  { title: 'Stock counts on the phone', type: 'story', status: 'in_progress', priority: 'high', labels: [], sort_order: 0 },
  { title: 'Email designer blocks', type: 'task', status: 'in_review', priority: 'medium', labels: ['emails'], sort_order: 0 },
  { title: 'Pepper web search', type: 'story', status: 'done', priority: 'high', labels: ['Pepper'], sort_order: 0, description: 'Shipped.' },
]
const NOT_DONE = BOARD.filter(b => b.status !== 'done').map(b => b.title)

/** The staff connector as a real app calls it: a bearer token, no internal header. */
async function mcp(token, method, params = {}) {
  const app = await getApp()
  const res = await app.inject({
    method: 'POST', url: '/mcp/staff/thai-house',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer ' + token },
    payload: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  let json = null
  try { json = res.json() } catch { json = null }
  return { status: res.statusCode, json, body: res.body }
}
const listed = async token => (await mcp(token, 'tools/list')).json.result.tools
async function call(token, name, args = {}) {
  const r = (await mcp(token, 'tools/call', { name, arguments: args })).json.result
  return r.isError ? { error: r.content[0].text } : r.structuredContent
}

test.before(async () => {
  ids = await resetAndSeed()
  admin = as(PLATFORM, ids.a)
  owner = as(A.owner, ids.a)
  // A platform admin who is also a team member of the group (an access token is a team member's).
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id) VALUES (${ids.a}, 'platform@test.local', 'operator', ${PLATFORM})`
  for (const b of BOARD) itemIds.push((await ok(as(PLATFORM, null).post('/api/backlog', b), 'add ' + b.title)).id)
  tokens.admin = (await ok(admin.post('/api/ai/tokens', { name: 'Claude' }))).token
  tokens.adminRead = (await ok(admin.post('/api/ai/tokens', { name: 'Claude read', read_only: true }))).token
  tokens.owner = (await ok(owner.post('/api/ai/tokens', { name: 'Owner app' }))).token
  tokens.ownerRead = (await ok(owner.post('/api/ai/tokens', { name: 'Owner read', read_only: true }))).token
  tokens.operator = (await ok(as(A.operator, ids.a).post('/api/ai/tokens', { name: 'Operator app' }))).token
})
test.after(async () => { await claude.close(); await closeApp() })

test('the connector lists both tools to a platform admin\'s token, full or read-only, and never to an owner\'s', async () => {
  for (const t of [tokens.admin, tokens.adminRead]) {
    const tools = await listed(t)
    for (const name of ['list_backlog', 'get_backlog_item']) {
      const tool = tools.find(x => x.name === name)
      assert.ok(tool, name + ' listed')
      assert.equal(tool.annotations.readOnlyHint, true)
      assert.match(tool.description, /Platform admins only/)
    }
  }
  const all = idx.audienceTools('staff')
  for (const t of [tokens.owner, tokens.ownerRead]) {
    const names = (await listed(t)).map(x => x.name)
    assert.ok(!names.includes('list_backlog') && !names.includes('get_backlog_item'), 'hidden from the owner')
  }
  // The owner otherwise sees every tool (but those for Pepper's own chat only: chatOnly).
  assert.equal((await listed(tokens.owner)).length, all.filter(t => !t.platform && !t.chatOnly).length)
  // A call by name is an unknown tool for the owner, and the route was never asked.
  for (const name of ['list_backlog', 'get_backlog_item']) {
    const r = await call(tokens.owner, name, { title: 'Pepper backlog tools' })
    assert.match(r.error, new RegExp('Unknown tool ' + name))
  }
})

test('a platform admin who is an operator in the group gets, on their token, an operator\'s tools and the Backlog tools only', async () => {
  // The token passes the platform-admin gate and nothing else of a platform
  // admin's: no Manage on every module, so no change tool an operator lacks.
  const operator = (await listed(tokens.operator)).map(x => x.name)
  const adminNames = (await listed(tokens.admin)).map(x => x.name)
  // The two reading ones, and the three change ones (pepper-backlog-write.test.mjs).
  const backlog = ['list_backlog', 'get_backlog_item', 'add_backlog_item', 'move_backlog_item', 'update_backlog_item']
  assert.deepEqual([...adminNames].sort(), [...operator, ...backlog].sort())
  const ownerNames = (await listed(tokens.owner)).map(x => x.name)
  assert.equal(idx.audienceTools('staff').find(t => t.name === 'anonymise_customer').confirm, true, 'a change tool (Customers at Manage)')
  assert.ok(ownerNames.includes('anonymise_customer'), 'an owner can')
  assert.ok(!operator.includes('anonymise_customer') && !adminNames.includes('anonymise_customer'), 'an operator, and the admin\'s token, can\'t')
  // Called by name all the same, the tool's own check reads the operator's level.
  const r = await call(tokens.admin, 'anonymise_customer', { customer: 'Nobody Of That Name' })
  assert.match(r.error, /You don't have permission to change customers/)
})

test('list_backlog: board order, Done left out, counts per column, clipped descriptions, no ids', async () => {
  for (const t of [tokens.admin, tokens.adminRead]) {
    const out = await call(t, 'list_backlog')
    assert.equal(out.error, undefined, out.error)
    assert.deepEqual(out.items.map(i => i.title), NOT_DONE, 'column by column, each in its own order, no Done')
    assert.deepEqual(out.counts, { backlog: 2, todo: 2, in_progress: 1, in_review: 1, done: 1 })
    assert.match(out.done_left_out, /^1 Done item not listed/)
    assert.equal(out.left_out, undefined)
    const first = out.items[0]
    assert.deepEqual(
      { column: first.column, type: first.type, priority: first.priority, labels: first.labels, story_points: first.story_points },
      { column: 'backlog', type: 'story', priority: 'high', labels: ['pepper'], story_points: 3 })
    assert.ok(first.description.length <= DESCRIPTION_CLIP && first.description.endsWith('...'), first.description)
    assert.match(first.created, /^\d{4}-\d{2}-\d{2}$/)
    assert.match(first.updated, /^\d{4}-\d{2}-\d{2}$/)
    const text = JSON.stringify(out)
    for (const id of itemIds) assert.ok(!text.includes(id), 'no item id reaches the model')
    assert.ok(!/"id"/.test(text))
  }
})

test('list_backlog: column, type, priority, label, words and include_done', async () => {
  const t = tokens.admin
  const titles = async args => (await call(t, 'list_backlog', args)).items.map(i => i.title)
  assert.deepEqual(await titles({ column: 'done' }), ['Pepper web search'], 'Done when asked for')
  assert.deepEqual(await titles({ include_done: true }), BOARD.map(b => b.title))
  assert.deepEqual(await titles({ column: 'todo' }), ['Rota tip pots export', 'Pepper write tools for the backlog'])
  assert.deepEqual(await titles({ type: 'bug' }), ['Kiosk receipts reprint'])
  assert.deepEqual(await titles({ priority: 'high' }), ['Pepper backlog tools', 'Stock counts on the phone'])
  // A label in any case; counts follow the filters, Done included.
  const pepper = await call(t, 'list_backlog', { label: 'PEPPER' })
  assert.deepEqual(pepper.items.map(i => i.title), ['Pepper backlog tools', 'Pepper write tools for the backlog'])
  assert.deepEqual(pepper.counts, { backlog: 1, todo: 1, in_progress: 0, in_review: 0, done: 1 })
  // Every word, in the title or the description.
  assert.deepEqual(await titles({ words: 'connector PEPPER' }), ['Pepper backlog tools'])
  assert.deepEqual(await titles({ words: 'done screen' }), ['Kiosk receipts reprint'])
  const none = await call(t, 'list_backlog', { words: 'unicorns' })
  assert.deepEqual(none.items, [])
  assert.equal(none.note, 'No item on the board matches.')
  assert.match((await call(t, 'list_backlog', { column: 'sideways' })).error, /Invalid input: column/)
})

test('get_backlog_item: one by its title with the whole description, several named, none said', async () => {
  const one = await call(tokens.adminRead, 'get_backlog_item', { title: 'backlog tools' })
  assert.equal(one.title, 'Pepper backlog tools')
  assert.equal(one.description, LONG, 'the whole description')
  assert.equal(one.place, '1 of 2 in Backlog')
  assert.equal(one.story_points, 3)
  assert.ok(!JSON.stringify(one).includes(itemIds[0]))
  // Done items are found too.
  assert.equal((await call(tokens.admin, 'get_backlog_item', { title: 'web search' })).place, '1 of 1 in Done')
  const several = await call(tokens.admin, 'get_backlog_item', { title: 'pepper' })
  assert.match(several.error, /More than one backlog item matches "pepper"/)
  for (const title of ['Pepper backlog tools', 'Pepper write tools for the backlog', 'Pepper web search']) assert.ok(several.error.includes(title), title)
  assert.match((await call(tokens.admin, 'get_backlog_item', { title: 'unicorn stables' })).error, /^No backlog item called "unicorn stables"/)
})

test('list_backlog: when only Done items or another column\'s match, the note says so, never that nothing matches', async () => {
  // Only the Done item says "Shipped.": Done is left out, and the note says that is all there is.
  const onlyDone = await call(tokens.admin, 'list_backlog', { words: 'shipped' })
  assert.deepEqual(onlyDone.items, [])
  assert.equal(onlyDone.counts.done, 1)
  assert.match(onlyDone.done_left_out, /^1 Done item not listed/)
  assert.equal(onlyDone.note, 'Only Done items match: 1 Done item. Ask with column done or include_done to list them.')
  // The only bug is in Backlog, not In progress.
  const elsewhere = await call(tokens.admin, 'list_backlog', { column: 'in_progress', type: 'bug' })
  assert.deepEqual(elsewhere.items, [])
  assert.equal(elsewhere.counts.backlog, 1)
  assert.equal(elsewhere.note, 'Nothing in In progress matches. Matching items in other columns: 1 item in Backlog. Ask with one of those columns, or without a column.')
  // Asked for Done with nothing there, while open items match.
  const notDone = await call(tokens.admin, 'list_backlog', { column: 'done', label: 'rota' })
  assert.equal(notDone.note, 'Nothing in Done matches. Matching items in other columns: 1 item in To do. Ask with one of those columns, or without a column.')
  // Nothing anywhere stays plain.
  assert.equal((await call(tokens.admin, 'list_backlog', { words: 'unicorns' })).note, 'No item on the board matches.')
})

test('get_backlog_item: items with exactly the same title all come back, each with its whole description', async () => {
  // Promoting an issue or a feature request copies its title, so two items can share one.
  const twins = [
    { title: 'Fix login redirect', type: 'bug', status: 'done', priority: 'high', labels: [], sort_order: 5, description: 'The first one, fixed.' },
    { title: 'Fix login redirect', type: 'bug', status: 'todo', priority: 'medium', labels: [], sort_order: 5, description: 'Reopened: it came back.' },
    { title: 'Fix login page', type: 'bug', status: 'backlog', priority: 'low', labels: [], sort_order: 5 },
  ]
  const made = []
  try {
    for (const b of twins) made.push((await ok(as(PLATFORM, null).post('/api/backlog', b), 'add ' + b.title)).id)
    const both = await call(tokens.admin, 'get_backlog_item', { title: 'FIX LOGIN REDIRECT' })
    assert.equal(both.error, undefined, both.error)
    assert.equal(both.title, 'Fix login redirect')
    assert.equal(both.same_title, 2)
    assert.match(both.note, /^2 items have exactly this title/)
    assert.deepEqual(both.items.map(i => [i.column, i.place, i.description]), [
      ['todo', '3 of 3 in To do', 'Reopened: it came back.'],
      ['done', '2 of 2 in Done', 'The first one, fixed.'],
    ], 'board order, each whole')
    for (const id of made) assert.ok(!JSON.stringify(both).includes(id), 'no ids')
    // Part of a title names each title once, then the whole title reads both.
    const which = await call(tokens.admin, 'get_backlog_item', { title: 'fix login' })
    assert.equal(which.error, 'More than one backlog item matches "fix login": Fix login page, Fix login redirect. Which one?')
    // One item with its title stays one item.
    const page = await call(tokens.admin, 'get_backlog_item', { title: 'Fix login page' })
    assert.equal(page.place, '3 of 3 in Backlog')
    assert.equal(page.items, undefined)
  } finally {
    for (const id of made) await ok(as(PLATFORM, null).delete('/api/backlog/' + id), 'remove a twin')
  }
})

// ── The staff chat ────────────────────────────────────────────

const toolNamesSent = () => (claude.requests.at(-1).body.tools || []).map(t => t.name)
const lastToolResult = () => claude.requests.at(-1).body.messages.at(-1).content.find(b => b.type === 'tool_result')

test('the staff chat: a platform admin gets and runs them, an owner gets neither in the list nor by name', async () => {
  claude.script.length = 0
  claude.script.push(
    () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'toolu_b1', name: 'list_backlog', input: { column: 'in_progress' } }] }),
    () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'One item is in progress.' }] }),
  )
  await ok(admin.post('/api/ai/chat', { message: 'what is in progress on the backlog?' }, { accept: 'application/json' }))
  const first = claude.requests.at(-2).body
  const sent = first.tools.find(t => t.name === 'list_backlog')
  assert.ok(sent, 'offered to the platform admin')
  assert.equal(sent.defer_loading, true, 'found through tool search, never a core tool')
  const res = lastToolResult()
  assert.ok(!res.is_error, res.content[0].text)
  assert.deepEqual(JSON.parse(res.content[0].text).items.map(i => i.title), ['Stock counts on the phone'])

  claude.script.push(
    () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'toolu_b2', name: 'get_backlog_item', input: { title: 'Pepper backlog tools' } }] }),
    () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'There is no such tool.' }] }),
  )
  await ok(owner.post('/api/ai/chat', { message: 'read the backlog' }, { accept: 'application/json' }))
  const names = claude.requests.at(-2).body.tools.map(t => t.name)
  assert.ok(names.includes('list_venues') && !names.includes('list_backlog') && !names.includes('get_backlog_item'), 'not in the owner\'s list')
  const refused = lastToolResult()
  assert.equal(refused.is_error, true)
  assert.equal(refused.content[0].text, 'There is no tool called get_backlog_item.')
  assert.equal(claude.script.length, 0)
  assert.ok(toolNamesSent().length > 0)
})

// What the API does with tool search (Anthropic's tool search docs): each
// tool_reference in the history is expanded into its tool's definition on
// every request, and a reference to a tool missing from `tools` is a 400.
function missingReferences(body) {
  const have = new Set((body.tools || []).map(t => t.name))
  return body.messages.filter(m => m.role === 'assistant').flatMap(m => m.content)
    .filter(b => b?.type === 'tool_search_tool_result').flatMap(b => b.content?.tool_references || [])
    .map(r => r.tool_name).filter(n => !have.has(n))
}
const asTheApi = reply => body => {
  const [gone] = missingReferences(body)
  return gone ? { status: 400, type: 'invalid_request_error', message: 'Tool reference \'' + gone + '\' not found in available tools' } : reply
}

test('a chat whose tool search found a backlog tool carries on for someone who no longer has it', async () => {
  claude.script.length = 0
  claude.script.push(
    asTheApi({ stop_reason: 'tool_use', content: [
      { type: 'server_tool_use', id: 'srvtoolu_b1', name: 'tool_search_tool_bm25', input: { query: 'backlog board' } },
      { type: 'tool_search_tool_result', tool_use_id: 'srvtoolu_b1', content: { type: 'tool_search_tool_search_result', tool_references: [{ type: 'tool_reference', tool_name: 'list_backlog' }] } },
      { type: 'tool_use', id: 'toolu_b3', name: 'list_backlog', input: { column: 'in_review' } },
    ] }),
    asTheApi({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Email designer blocks is in review.' }] }),
  )
  const first = await ok(admin.post('/api/ai/chat', { message: 'what is in review?' }, { accept: 'application/json' }))
  assert.equal(claude.script.length, 0)
  assert.deepEqual(JSON.parse(lastToolResult().content[0].text).items.map(i => i.title), ['Email designer blocks'])

  // Taken off the platform admins, the same person carries on in the same chat.
  await sql`UPDATE platform_admins SET is_active = false WHERE auth0_user_id = ${PLATFORM}`
  try {
    claude.script.push(
      asTheApi({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'toolu_b4', name: 'list_backlog', input: {} }] }),
      asTheApi({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'I can no longer read the backlog.' }] }),
    )
    const again = await ok(admin.post('/api/ai/chat', { conversation_id: first.conversation_id, message: 'and what is in progress?' }, { accept: 'application/json' }))
    assert.equal(again.stop_reason, 'end_turn')
    assert.equal(claude.script.length, 0)
    // list_backlog's definition is kept, deferred, for the history's reference;
    // get_backlog_item, which the history never named, isn't sent.
    const sent = claude.requests.at(-2).body.tools
    assert.equal(sent.find(t => t.name === 'list_backlog')?.defer_loading, true, 'kept for the reference')
    assert.ok(!sent.some(t => t.name === 'get_backlog_item'), 'nothing the history doesn\'t name')
    // ...but never run for them.
    const refused = lastToolResult()
    assert.equal(refused.is_error, true)
    assert.equal(refused.content[0].text, 'There is no tool called list_backlog.')
    // A new chat of theirs has neither.
    claude.script.push(asTheApi({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Hello.' }] }))
    await ok(admin.post('/api/ai/chat', { message: 'hello' }, { accept: 'application/json' }))
    const fresh = claude.requests.at(-1).body.tools.map(t => t.name)
    assert.ok(fresh.includes('list_venues') && !fresh.includes('list_backlog') && !fresh.includes('get_backlog_item'))
  } finally {
    await sql`UPDATE platform_admins SET is_active = true WHERE auth0_user_id = ${PLATFORM}`
  }
})

test('the chat\'s tool list for someone switched in on a platform admin\'s shared device: only what the history found', async () => {
  // A manager's PIN on an office tablet a platform admin signed in: the chat is the device account's.
  const acting = { channel: 'staff_chat', principal: { sub: PLATFORM, isPlatformAdmin: true, acting: { kind: 'office', name: 'Manager' } } }
  const plain = toolDefs(acting).map(d => d.name)
  assert.ok(plain.includes('list_venues') && !plain.includes('list_backlog') && !plain.includes('get_backlog_item'))
  const kept = toolDefs(acting, { referenced: new Set(['list_backlog', 'list_venues', 'no_such_tool']) })
  assert.equal(kept.find(d => d.name === 'list_backlog')?.defer_loading, true)
  assert.equal(kept.filter(d => d.name === 'list_venues').length, 1, 'a tool the person has is sent once')
  assert.ok(!kept.some(d => d.name === 'get_backlog_item' || d.name === 'no_such_tool'))
  assert.equal(idx.findTool(acting, 'list_backlog'), null, 'kept for the history, never found to run')
  // The platform admin in person has both, whatever the history names.
  const own = toolDefs({ channel: 'staff_chat', principal: { sub: PLATFORM, isPlatformAdmin: true } }).map(d => d.name)
  assert.ok(own.includes('list_backlog') && own.includes('get_backlog_item'))
})

// ── The registry's rules, run(), and the route as the gate ────

const quiet = { info() {}, warn() {}, error() {}, debug() {} }
async function ctxFor(sub, principal, channel = 'staff_chat') {
  return makeContext({
    app: await getApp(), channel, tenantId: ids.a, log: quiet,
    auth: { authorization: 'Bearer test:' + sub }, principal: { sub, email: sub + '@test.local', ...principal }, actor: sub,
  })
}
const tool = name => idx.audienceTools('staff').find(t => t.name === name)

test('the registry: platform-only everywhere a person\'s tools are listed or found', async () => {
  const list = tool('list_backlog')
  assert.equal(list.platform, true)
  assert.equal(list.section, 'backlog')
  assert.equal(idx.SECTION_MODULES.backlog, undefined, 'no module of a group gates it')
  assert.ok(!idx.CORE_TOOLS.has('list_backlog') && !idx.CORE_TOOLS.has('get_backlog_item'))
  const manageAll = Object.fromEntries(idx.TOOL_MODULE_KEYS.map(k => [k, 'manage']))
  assert.equal(idx.toolAllowed(list, manageAll), false, 'all Manage is not enough')
  assert.equal(idx.toolAllowed(list, manageAll, { isPlatformAdmin: false }), false)
  assert.equal(idx.toolAllowed(list, {}, { isPlatformAdmin: true }), true)
  // Someone switched in on a shared device a platform admin signed in is not the admin.
  assert.equal(idx.toolAllowed(list, {}, { isPlatformAdmin: true, acting: { kind: 'office' } }), false)
  assert.ok(!idx.staffToolsFor(null).includes(list) && idx.staffToolsFor({ isPlatformAdmin: true }).includes(list))
  // A platform admin's token (platformAdminToken) gets the platform-only tools,
  // and its module levels stay the person's own (an operator's here).
  assert.equal(idx.toolAllowed(list, {}, { platformAdminToken: true }), true)
  assert.ok(idx.staffToolsFor({ platformAdminToken: true }).includes(list))
  assert.equal(await staffPermissionLevel(await ctxFor(PLATFORM, { platformAdminToken: true }), 'customers'), 'view')
  assert.equal(await staffPermissionLevel(await ctxFor(PLATFORM, { isPlatformAdmin: true }), 'customers'), 'manage')
  assert.equal(idx.findTool(await ctxFor(A.owner, {}), 'list_backlog'), null)
  assert.equal(idx.findTool(await ctxFor(PLATFORM, { isPlatformAdmin: true }), 'list_backlog'), list)
  assert.equal(idx.findTool({ channel: 'staff_chat' }, 'list_backlog'), null, 'a rule (no person) never finds it')
  // A record naming one offers it to platform admins only.
  assert.deepEqual(objectActions({ actions: ['list_backlog'] }).map(a => a.name), [])
  assert.deepEqual(objectActions({ actions: ['list_backlog'] }, { isPlatformAdmin: true }).map(a => a.name), ['list_backlog'])
  assert.equal(MAX_LIST, 50)
})

test('run() refuses anyone but a platform admin, and the route stays the real gate', async () => {
  for (const name of ['list_backlog', 'get_backlog_item']) {
    const t = tool(name)
    const input = idx.parseInput(t, name === 'get_backlog_item' ? { title: 'Pepper backlog tools' } : {})
    await assert.rejects(t.run(await ctxFor(A.owner, {}), input), /Only Macaroonie's platform admins can read the platform backlog/)
    await assert.rejects(t.run(await ctxFor(PLATFORM, { isPlatformAdmin: true, acting: { kind: 'office' } }), input), /Only Macaroonie's platform admins/)
    // A principal that claims too much doesn't get past the route: the owner's own login is asked.
    await assert.rejects(t.run(await ctxFor(A.owner, { isPlatformAdmin: true }), input), /Platform admin access required/)
    // The guest chat never has them.
    await assert.rejects(t.run(makeContext({ app: await getApp(), channel: 'guest_chat', tenantId: ids.a }), input), /Only Macaroonie's platform admins/)
  }
  // The platform admin's own login through the chat's tool path.
  const out = await tool('list_backlog').run(await ctxFor(PLATFORM, { isPlatformAdmin: true }), idx.parseInput(tool('list_backlog'), { type: 'bug' }))
  assert.deepEqual(out.items.map(i => i.title), ['Kiosk receipts reprint'])
})

test('a platform admin taken off the list loses them on their tokens at once', async () => {
  await sql`UPDATE platform_admins SET is_active = false WHERE auth0_user_id = ${PLATFORM}`
  try {
    const names = (await listed(tokens.admin)).map(x => x.name)
    assert.ok(names.length > 20 && !names.includes('list_backlog'))
    assert.match((await call(tokens.admin, 'list_backlog')).error, /Unknown tool list_backlog/)
  } finally {
    await sql`UPDATE platform_admins SET is_active = true WHERE auth0_user_id = ${PLATFORM}`
  }
  assert.ok((await listed(tokens.admin)).some(x => x.name === 'list_backlog'))
})

test('the cap: at most MAX_LIST items, and how many more matched', async () => {
  for (let i = 1; i <= MAX_LIST + 5; i++) {
    await sql`INSERT INTO backlog_items (title, type, status, priority, labels, sort_order)
              VALUES (${'Filler item ' + i}, 'task', 'todo', 'low', ${['filler']}, ${100 + i})`
  }
  const out = await call(tokens.admin, 'list_backlog', { label: 'filler' })
  assert.equal(out.items.length, MAX_LIST)
  assert.equal(out.items[0].title, 'Filler item 1')
  assert.equal(out.items.at(-1).title, 'Filler item ' + MAX_LIST)
  assert.equal(out.left_out, 5)
  assert.match(out.note, new RegExp('^Only the first ' + MAX_LIST + ' of ' + (MAX_LIST + 5) + ' matching items are listed: 5 more items matched'))
  assert.equal(out.counts.todo, MAX_LIST + 5)
  // The whole board: Done still counted, the cap still said.
  const all = await call(tokens.admin, 'list_backlog')
  assert.equal(all.items.length, MAX_LIST)
  assert.equal(all.left_out, NOT_DONE.length + MAX_LIST + 5 - MAX_LIST)
  assert.equal(all.counts.done, 1)
  assert.match(all.done_left_out, /^1 Done item not listed/)
  // One title on many items: at most MAX_SAME whole items, and how many share it.
  for (let i = 1; i <= MAX_SAME + 2; i++) {
    await sql`INSERT INTO backlog_items (title, type, status, priority, labels, sort_order, description)
              VALUES ('Same title', 'task', 'backlog', 'low', ${[]}, ${200 + i}, ${'Copy ' + i})`
  }
  const same = await call(tokens.admin, 'get_backlog_item', { title: 'same title' })
  assert.equal(same.same_title, MAX_SAME + 2)
  assert.deepEqual(same.items.map(i => i.description), Array.from({ length: MAX_SAME }, (_, i) => 'Copy ' + (i + 1)))
  assert.match(same.note, new RegExp('^' + (MAX_SAME + 2) + ' items have exactly this title: the first ' + MAX_SAME + ' in board order are below'))
})

test('someone switched in on a shared tablet a platform admin signed in can\'t make an access token', async () => {
  const venue = await ok(owner.post('/api/venues', { name: 'Tablet Bar', slug: 'tablet-bar', timezone: 'Europe/London' }))
  await ok(as(A.operator, ids.a).put('/api/shared-devices/my-pin', { pin: '7391' }), 'the operator\'s office PIN')
  const device = await ok(admin.post('/api/shared-devices', { venue_id: venue.id, name: 'Office tablet' }), 'mark shared')
  const [opRow] = await sql`SELECT id FROM users WHERE tenant_id = ${ids.a} AND auth0_user_id = ${A.operator}`
  const switched = await ok(admin.post('/api/shared-devices/act', { person: 'user:' + opRow.id, pin: '7391' }, { [DEVICE_HEADER]: device.token }), 'switch in')
  const [{ n: before }] = await sql`SELECT count(*)::int AS n FROM ai_access_tokens WHERE tenant_id = ${ids.a}`
  const res = await admin.post('/api/ai/tokens', { name: 'Mine now' }, { [DEVICE_HEADER]: device.token, [ACT_HEADER]: switched.token })
  assert.equal(res.status, 403)
  assert.match(res.json.error, /signed in as yourself, not switched in on a shared device/)
  const [{ n: after }] = await sql`SELECT count(*)::int AS n FROM ai_access_tokens WHERE tenant_id = ${ids.a}`
  assert.equal(after, before, 'no token made')
})
