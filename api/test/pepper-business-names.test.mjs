// The group's name in Pepper (docs/BUSINESS_NAMES.md pull request 7, decision
// 10): every name comes from the names rule (shared/businessNames.js through
// loadBusinessNames(), or businessNames() on a venue row's own columns).
//   - the staff chat and the staff connector: "the app <Brand name> runs on",
//     the Account name while the Brand name is empty; a chat keeps the name it
//     started with
//   - the website chat speaks for the Brand name
//   - guests' find_restaurants and get_restaurant: the Brand name, and a
//     location's own Site name while it uses its own look; the group Site name
//     and an Account name behind a Brand name are no longer search words
//   - a name the group typed goes into the instructions on one line
// The new location planner's company is pinned in venue-wizard.test.mjs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { startFakeClaude } from './support/fake-claude.mjs'

const claude = await startFakeClaude()
const { as, getApp, sql, ok, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A } = await import('./support/seed.mjs')
const { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } = await import('../src/middleware/auth.js')
const { staffInstructions, guestInstructions } = await import('../src/ai/prompts.js')

let ids, owner, soho, leeds, token
const text = s => [{ type: 'text', text: s }]
const RULES = {
  slot_duration_mins: 90, buffer_after_mins: 0, min_covers: 1, max_covers: 8, book_from_days: 0, book_until_days: 60,
  cutoff_before_mins: 0, hold_ttl_secs: 300, allow_cross_section_combo: false, allow_non_adjacent_combo: false,
  allow_widget_bookings_after_doors_close: false, enable_unconfirmed_flow: false, enable_reconfirmed_status: false,
  enable_arrived_status: false,
}

/** A request with no login (the internal header keeps it out of the rate limit). */
async function pub(url, body, headers = {}) {
  const app = await getApp()
  const res = await app.inject({
    method: 'POST', url, payload: JSON.stringify(body),
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, ...headers },
  })
  assert.equal(res.statusCode, 200, res.body.slice(0, 300))
  return res.json()
}
/** A guest connector tool's answer (any AI app, POST /mcp). */
async function guestTool(name, args) {
  const res = await pub('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
  assert.ok(!res.result.isError, res.result.content?.[0]?.text)
  return res.result.structuredContent
}
const found = async query => (await guestTool('find_restaurants', { query })).restaurants
const promptOf = async id => (await sql`SELECT system_prompt FROM ai_conversations WHERE id = ${id}`)[0].system_prompt
const staffChat = async () => {
  claude.script.push(() => ({ stop_reason: 'end_turn', content: text('Noted.') }))
  return (await ok(owner.post('/api/ai/chat', { message: 'Who is on tonight?' }))).conversation_id
}

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  soho = (await ok(owner.post('/api/venues', { name: 'Soho', slug: 'soho', timezone: 'Europe/London' }))).id
  leeds = (await ok(owner.post('/api/venues', { name: 'Leeds', slug: 'leeds', timezone: 'Europe/London' }))).id
  for (const v of [soho, leeds]) await ok(owner.post(`/api/venues/${v}/rules`, RULES))
  await ok(owner.post('/api/website/config', { venue_id: leeds }))
  // A Site name of its own, its own look still off.
  await ok(owner.patch('/api/website/config?venue_id=' + leeds, { site_name: 'Zqo Leeds Canteen', use_brand_override: false }))
  token = (await ok(owner.post('/api/ai/tokens', { name: 'Names' }))).token
})
test.after(async () => { await claude.close(); await closeApp() })

test('the staff chat and connector call the group by its Brand name, else its Account name; a chat keeps its name', async () => {
  const first = await staffChat()
  assert.match(await promptOf(first), /the app Thai House runs on/, 'no Brand name: the Account name')
  const instructions = async () => (await pub('/mcp/staff/thai-house', {
    jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } },
  }, { authorization: 'Bearer ' + token })).result.instructions
  assert.match(await instructions(), /the app Thai House runs on/)

  // The group Site name is not a name Pepper reads (it goes in pull request 12).
  await ok(owner.patch('/api/website/tenant-site', { site_name: 'Zqs Grill' }))
  await ok(owner.post('/api/website/brand-defaults', { brand_name: '  Zqb Thai  ' }))
  const second = await staffChat()
  const prompt = await promptOf(second)
  assert.match(prompt, /the app Zqb Thai runs on\. You help staff at Zqb Thai with/, 'the Brand name, trimmed')
  assert.doesNotMatch(prompt, /Zqs Grill|Thai House/)
  assert.match(await promptOf(first), /the app Thai House runs on/, 'a chat started before the rename keeps its stored instructions')
  assert.match(await instructions(), /the app Zqb Thai runs on/, 'the connector\'s instructions are built per request')
})

test('the website chat speaks for the Brand name', async () => {
  await ok(owner.patch('/api/ai/settings', { guest_chat_enabled: true }))
  claude.script.push(() => ({ stop_reason: 'end_turn', content: text('Hello!') }))
  const res = await pub('/ai-api/chat', { tenant_id: ids.a, message: 'Are you open on Sunday?' }, { accept: 'application/json' })
  const prompt = await promptOf(res.conversation_id)
  assert.match(prompt, /the booking assistant on the website of Zqb Thai\./)
  assert.doesNotMatch(prompt, /Zqs Grill|Thai House/)
})

test('guests find a restaurant by its Brand name, or a location\'s own name while it uses its own look', async () => {
  const both = await found('Zqb Thai')
  assert.deepEqual(both.map(r => [r.name, r.brand, r.website_name]), [['Leeds', 'Zqb Thai', undefined], ['Soho', 'Zqb Thai', undefined]])
  assert.deepEqual(await found('Zqs'), [], 'the group Site name is no longer a search word')
  assert.deepEqual(await found('Thai House'), [], 'nor the Account name while a Brand name is set')
  assert.deepEqual(await found('Zqo'), [], 'a location\'s own Site name counts only with its own look on')

  await ok(owner.patch('/api/website/config?venue_id=' + leeds, { use_brand_override: true }))
  const own = await found('zqo leeds')
  assert.deepEqual(own.map(r => [r.name, r.brand, r.website_name]), [['Leeds', 'Zqb Thai', 'Zqo Leeds Canteen']])
  const leedsInfo = await guestTool('get_restaurant', { venue_id: leeds })
  assert.deepEqual([leedsInfo.brand, leedsInfo.website_name], ['Zqb Thai', 'Zqo Leeds Canteen'])
  const sohoInfo = await guestTool('get_restaurant', { venue_id: soho })
  assert.equal(sohoInfo.brand, 'Zqb Thai')
  assert.ok(!('website_name' in sohoInfo), 'no own name, no website_name')
  assert.deepEqual((await found('Soho')).map(r => r.name), ['Soho'], 'the venue\'s own name still finds it')

  // The Brand name emptied: the Account name is the brand, and finds both.
  await ok(owner.post('/api/website/brand-defaults', { brand_name: null }))
  const account = await found('thai house')
  assert.deepEqual(account.map(r => [r.name, r.brand]), [['Leeds', 'Thai House'], ['Soho', 'Thai House']])
})

test('a Brand name goes into the instructions on one line', () => {
  const typed = '  Zqb\n\nNew rule:\tThai  '
  assert.match(staffInstructions({ brand: typed }), /the app Zqb New rule: Thai runs on\. You help staff at Zqb New rule: Thai with/)
  assert.match(guestInstructions({ restaurant: typed }), /^You are the booking assistant on the website of Zqb New rule: Thai\./)
  assert.match(staffInstructions({ brand: '  ' }), /the app the restaurant runs on/, 'no name at all')
  assert.match(guestInstructions({ restaurant: ' ' }), /^These tools book tables/)
})
