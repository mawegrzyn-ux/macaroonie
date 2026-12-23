// Naming and exporting a Pepper chat (5 Dec 2026, no migration):
//   - PATCH /api/ai/conversations/:id { title }: the person's own chat only;
//     a name they give stays (the first message names only an unnamed chat),
//     and the list keeps its order
//   - GET /api/ai/conversations/:id/export: the chat as a Markdown file
//     (shared/chatExport.js), what the chat shows and nothing hidden
import test from 'node:test'
import assert from 'node:assert/strict'
import { startFakeClaude } from './support/fake-claude.mjs'

const claude = await startFakeClaude()
const { as, ok, closeApp, sql } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')

let ids, owner, admin, ownerB
const text = s => [{ type: 'text', text: s }]

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  admin = as(A.admin, ids.a)
  ownerB = as(B.owner, ids.b)
})
test.after(async () => { await claude.close(); await closeApp() })

const say = async (who, message, conversationId = null, answer = 'Noted.') => {
  claude.script.push(() => ({ stop_reason: 'end_turn', content: text(answer) }))
  return ok(who.post('/api/ai/chat', { message, ...(conversationId ? { conversation_id: conversationId } : {}) }))
}

test('a chat is named by its person; the name stays, and the list keeps its order', async () => {
  const first = await say(owner, 'How many covers at Soho tonight?')
  const id = first.conversation_id
  const older = await say(owner, 'Who is on the rota tomorrow?')
  let list = await ok(owner.get('/api/ai/conversations'))
  assert.deepEqual(list.map(c => c.id), [older.conversation_id, id])
  assert.equal(list[1].title, 'How many covers at Soho tonight?', 'the first message names a new chat')
  const [{ updated_at: before }] = await sql`SELECT updated_at FROM ai_conversations WHERE id = ${id}`

  const named = await ok(owner.patch('/api/ai/conversations/' + id, { title: '  Soho\n covers   ' }))
  assert.deepEqual(named, { id, title: 'Soho covers' })
  list = await ok(owner.get('/api/ai/conversations'))
  assert.deepEqual(list.map(c => [c.id, c.title]), [[older.conversation_id, 'Who is on the rota tomorrow?'], [id, 'Soho covers']], 'the order is kept')
  const [{ updated_at: after }] = await sql`SELECT updated_at FROM ai_conversations WHERE id = ${id}`
  assert.equal(after.getTime(), before.getTime())
  assert.equal((await ok(owner.get('/api/ai/conversations/' + id))).title, 'Soho covers')

  // Another message: the name stays.
  await say(owner, 'And tomorrow?', id)
  assert.equal((await ok(owner.get('/api/ai/conversations/' + id))).title, 'Soho covers')

  // Long names are cut to 80; an empty one, or anything else in the body, is refused.
  assert.equal((await ok(owner.patch('/api/ai/conversations/' + id, { title: 'x'.repeat(200) }))).title.length, 80)
  const empty = await owner.patch('/api/ai/conversations/' + id, { title: '   ' })
  assert.equal(empty.status, 400)
  assert.match(String(empty.json.issues?.title), /Give the chat a name/)
  assert.equal((await owner.patch('/api/ai/conversations/' + id, { title: 'Ok', user_sub: A.admin })).status, 400)
  assert.equal((await owner.patch('/api/ai/conversations/' + id, {})).status, 400)
  await ok(owner.patch('/api/ai/conversations/' + id, { title: 'Soho covers' }))

  // Only the person's own chat, in their own group.
  for (const [who, why] of [[admin, 'another person in the group'], [ownerB, 'another group']]) {
    const r = await who.patch('/api/ai/conversations/' + id, { title: 'Mine now' })
    assert.equal(r.status, 404, why)
    assert.equal(r.json.code, 'conversation_gone')
  }
  assert.equal((await owner.patch('/api/ai/conversations/00000000-0000-4000-8000-000000000000', { title: 'Gone' })).status, 404)
  const [{ title }] = await sql`SELECT title FROM ai_conversations WHERE id = ${id}`
  assert.equal(title, 'Soho covers')
})

test('a chat exports as a Markdown file: what the chat shows, with its cards in words', async () => {
  claude.script.push(
    () => ({ stop_reason: 'tool_use', content: [{ type: 'text', text: 'Here are the figures.' }, { type: 'tool_use', id: 'toolu_x1', name: 'show_table',
      input: { title: 'Sales by venue', columns: [{ label: 'Venue' }, { label: 'Net sales', format: 'money' }], rows: [['Soho', 1204.5], ['Leeds', 980]] } }] }),
    () => ({ stop_reason: 'end_turn', content: text('Soho is **ahead**.') }),
  )
  const r = await ok(owner.post('/api/ai/chat', { message: 'Compare sales by venue', page: { path: '/timeline' } }))
  await ok(owner.patch('/api/ai/conversations/' + r.conversation_id, { title: 'Sales: last week' }))

  const res = await owner.request('GET', '/api/ai/conversations/' + r.conversation_id + '/export', undefined, { host: 'thai-house.macaroonie.com', 'x-forwarded-proto': 'https' })
  assert.equal(res.status, 200, res.body)
  assert.match(res.headers['content-type'], /^text\/markdown; charset=utf-8/)
  assert.match(res.headers['content-disposition'], /^attachment; filename="pepper-sales-last-week-\d{4}-\d{2}-\d{2}\.md"$/)
  assert.equal(res.headers['cache-control'], 'no-store')
  const md = res.body
  assert.match(md, /^# Sales: last week\n\n_Exported from Pepper on \d+ \w{3} \d{4}, \d{2}:\d{2} UTC\._/)
  assert.match(md, /\*\*You:\*\* Compare sales by venue/)
  assert.match(md, /\*\*Pepper:\*\*\n\nHere are the figures\./)
  assert.match(md, /\*\*Table: Sales by venue\*\*\n\n\| Venue \| Net sales \|\n\| --- \| --- \|\n\| Soho \| £1,204\.50 \|\n\| Leeds \| £980\.00 \|/)
  assert.match(md, /\*\*Pepper:\*\*\n\nSoho is \*\*ahead\*\*\./)
  // What the model was told but the chat never shows stays out.
  const sent = JSON.stringify(claude.requests.at(-1).body.messages)
  assert.match(sent, /timeline/i, 'the page line went to the model')
  assert.doesNotMatch(md, /\/timeline|Timeline/, 'and isn\'t in the file')
  assert.doesNotMatch(md, /tool_use|toolu_|_context/)

  // Only the person's own chat.
  assert.equal((await admin.get('/api/ai/conversations/' + r.conversation_id + '/export')).status, 404)
  assert.equal((await ownerB.get('/api/ai/conversations/' + r.conversation_id + '/export')).status, 404)

  // An unnamed chat is still a file, named for Pepper.
  const fresh = await say(owner, 'Hello there')
  await sql`UPDATE ai_conversations SET title = NULL WHERE id = ${fresh.conversation_id}`
  const plain = await owner.request('GET', '/api/ai/conversations/' + fresh.conversation_id + '/export')
  assert.equal(plain.status, 200)
  assert.match(plain.headers['content-disposition'], /filename="pepper-chat-\d{4}-\d{2}-\d{2}\.md"/)
  assert.match(plain.body, /^# Chat with Pepper\n/)
  assert.match(plain.body, /\*\*You:\*\* Hello there\n\n\*\*Pepper:\*\*\n\nNoted\./)
})

test('Earlier chats finds a chat by its name: every word, any order, across all of them, only the person\'s own', async () => {
  const brixton = await say(owner, 'Covers at Brixton on Friday?')
  await ok(owner.patch('/api/ai/conversations/' + brixton.conversation_id, { title: 'Brixton Friday covers' }))
  const pct = await say(owner, 'What is 50% of the wage bill?')
  await say(admin, 'Brixton rota for Friday')
  // An old, unnamed chat past the 30 the list shows is still found.
  const [old] = await sql`
    INSERT INTO ai_conversations (tenant_id, channel, user_sub, system_prompt, title, updated_at)
    VALUES (${ids.a}, 'staff_chat', ${A.owner}, 'x', 'Brixton deep clean', now() - interval '60 days')
    RETURNING id`
  const [blank] = await sql`
    INSERT INTO ai_conversations (tenant_id, channel, user_sub, system_prompt, title, updated_at)
    VALUES (${ids.a}, 'staff_chat', ${A.owner}, 'x', NULL, now() - interval '61 days')
    RETURNING id`
  await sql`
    INSERT INTO ai_conversations (tenant_id, channel, user_sub, system_prompt, title)
    SELECT ${ids.a}, 'staff_chat', ${A.owner}, 'x', 'Filler ' || g FROM generate_series(1, 30) g`

  const find = async (q, who = owner) => (await ok(who.get('/api/ai/conversations?q=' + encodeURIComponent(q)))).map(c => c.id)
  assert.equal((await ok(owner.get('/api/ai/conversations'))).length, 30, 'the list still shows 30')
  assert.deepEqual(await find('friday BRIXTON'), [brixton.conversation_id], 'every word, in any order, case ignored')
  assert.deepEqual(await find('brixton'), [brixton.conversation_id, old.id], 'newest first, older ones included')
  assert.deepEqual(await find('  deep\n clean '), [old.id])
  assert.deepEqual(await find('brixton tuesday'), [], 'every word must be in the name')
  assert.ok((await find('new chat')).includes(blank.id), 'an unnamed chat by the name the list shows')
  // % and _ are letters here, not patterns.
  assert.deepEqual(await find('50%'), [pct.conversation_id])
  assert.deepEqual(await find('%'), [pct.conversation_id])
  assert.deepEqual(await find('_'), [])
  assert.equal((await find('')).length, 30, 'an empty search is the list')
  // Another person's and another group's chats are never found.
  assert.deepEqual(await find('brixton', admin), [(await ok(admin.get('/api/ai/conversations')))[0].id])
  assert.deepEqual(await find('brixton', ownerB), [])
  await sql`DELETE FROM ai_conversations WHERE tenant_id = ${ids.a} AND title LIKE 'Filler %'`
})
