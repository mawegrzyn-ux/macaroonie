// Pepper makes pictures, tables, charts and diagrams (5 Dec 2026):
//   - a platform admin adds a group's own key for each image maker
//     (migration 336): checked with the maker, sealed, never sent back
//   - POST /api/ai/images makes a picture with the group's maker and saves it
//     to its Media library in "Pepper pictures", and logs it (a failure too)
//   - the make_picture tool: a card to confirm first, then the picture under
//     the done card; the model is never told its address or ids
//   - show_table, show_chart and show_diagram: a card in the chat from what
//     the tool kept; the model gets a short line instead
import test from 'node:test'
import assert from 'node:assert/strict'
import { startFakeClaude } from './support/fake-claude.mjs'
import { startFakeImageMakers } from './support/fake-image-makers.mjs'

const claude = await startFakeClaude()
const makers = await startFakeImageMakers()
const { as, ok, closeApp, sql, getApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B, PLATFORM } = await import('./support/seed.mjs')

let ids, owner, viewer, ownerB, pa
const text = s => [{ type: 'text', text: s }]
const GOOD_OPENAI = 'sk-good-openai-key-12345678abcd'
const GOOD_GEMINI = 'AIza-good-gemini-key-000000wxyz'

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  viewer = as(A.viewer, ids.a)
  ownerB = as(B.owner, ids.b)
  pa = as(PLATFORM, null)
})
test.after(async () => { await makers.close(); await claude.close(); await closeApp() })

const keysOf = tenant => '/api/ai/images/platform/' + tenant

test('a platform admin adds a group\'s image maker keys: checked with the maker, sealed and never sent back', async () => {
  assert.equal((await owner.get(keysOf(ids.a))).status, 403, 'a group\'s own owner can\'t see or set them')
  assert.equal((await owner.put(keysOf(ids.a) + '/openai', { api_key: GOOD_OPENAI })).status, 403)

  const bad = await pa.put(keysOf(ids.a) + '/openai', { api_key: 'sk-bad-openai-key-000000000000' })
  assert.equal(bad.status, 422)
  assert.match(bad.json.error, /rejected this key/)
  assert.equal((await pa.put(keysOf(ids.a) + '/openai', { model: 'gpt-image-1' })).status, 422, 'no key yet: a key first')

  const saved = await pa.put(keysOf(ids.a) + '/openai', { api_key: GOOD_OPENAI })
  assert.equal(saved.status, 200, saved.body)
  assert.ok(!saved.body.includes(GOOD_OPENAI), 'the key is never sent back')
  const openai = saved.json.makers.find(m => m.provider === 'openai')
  assert.equal(openai.has_key, true)
  assert.equal(openai.key_hint, 'abcd')
  assert.equal(openai.is_default, true, 'the group\'s first maker is its first choice')
  assert.equal(openai.enabled, true)
  const [row] = await sql`SELECT api_key FROM ai_image_keys WHERE tenant_id = ${ids.a} AND provider = 'openai'`
  assert.match(row.api_key, /^v1:/, 'sealed')
  assert.ok(!row.api_key.includes(GOOD_OPENAI))

  // A model the maker doesn't know: saved with a warning.
  const unknown = await ok(pa.put(keysOf(ids.a) + '/gemini', { api_key: GOOD_GEMINI, model: 'nope' }))
  assert.match(unknown.warning, /doesn't know the model nope/)
  assert.equal(unknown.makers.find(m => m.provider === 'gemini').is_default, false)
  assert.equal((await pa.put(keysOf(ids.a) + '/gemini', { model: 'not a model!' })).status, 422)
  const fixed = await ok(pa.put(keysOf(ids.a) + '/gemini', { model: '', is_default: true }))
  assert.equal(fixed.makers.find(m => m.provider === 'gemini').model, null, 'empty: the maker\'s default model')
  assert.deepEqual(fixed.makers.filter(m => m.is_default).map(m => m.provider), ['gemini'], 'one first choice')
  assert.equal((await pa.put(keysOf(ids.a) + '/dalle', { api_key: GOOD_OPENAI })).status, 404)
  assert.equal((await pa.get(keysOf('00000000-0000-4000-8000-000000000000'))).status, 404)

  assert.deepEqual(await ok(pa.post(keysOf(ids.a) + '/gemini/test', {})), { ok: true })
  assert.equal((await ok(pa.post(keysOf(ids.a) + '/grok/test', {}))).ok, false, 'no key to check')

  const list = await ok(pa.get('/api/ai/platform/tenants'))
  const a = list.tenants.find(t => t.id === ids.a)
  assert.deepEqual(a.image_keys.map(k => k.provider).sort(), ['gemini', 'openai'])
  assert.ok(!JSON.stringify(list).includes(GOOD_GEMINI))
  const b = await ok(pa.get(keysOf(ids.b)))
  assert.ok(b.makers.every(m => !m.has_key), 'the other group has none')
})

test('a picture is made with the group\'s first choice and saved to its Media library', async () => {
  makers.requests.length = 0
  const made = await owner.post('/api/ai/images', { prompt: 'Red velvet macarons on a white plate, soft morning light', alt_text: 'Six red macarons on a plate' })
  assert.equal(made.status, 201, made.body)
  const out = made.json
  assert.equal(out.provider, 'gemini')
  assert.equal(out.model, 'gemini-2.5-flash-image')
  assert.equal(out.category.name, 'Pepper pictures')
  assert.equal(out.item.filename, 'red-velvet-macarons-on-a-white-plate.png')
  assert.equal(out.item.mimetype, 'image/png')
  assert.equal(out.item.width, 96)
  assert.equal(out.item.height, 64)
  assert.equal(out.item.alt_text, 'Six red macarons on a plate')
  const call = makers.requests.find(r => r.path.endsWith(':generateContent'))
  assert.equal(call.googKey, GOOD_GEMINI, 'the group\'s own key, unsealed')
  assert.equal(call.body.generationConfig.imageConfig.aspectRatio, '1:1')

  const library = await ok(owner.get('/api/media/items?category_id=' + out.category.id))
  assert.deepEqual(library.map(i => i.id), [out.item.id])
  const [log] = await sql`SELECT * FROM ai_images WHERE tenant_id = ${ids.a} AND media_item_id = ${out.item.id}`
  assert.equal(log.ok, true)
  assert.equal(log.provider, 'gemini')
  assert.match(log.prompt, /^Red velvet macarons/)

  // A maker named, and a shape: ChatGPT's size for it. The category is reused.
  makers.requests.length = 0
  const wide = await ok(owner.post('/api/ai/images', { prompt: 'A wide banner of the shop front at dusk', provider: 'openai', shape: 'landscape', name: 'Shop front' }))
  assert.equal(wide.provider, 'openai')
  assert.equal(wide.item.filename, 'shop-front.png')
  assert.equal(wide.category.id, out.category.id)
  const gen = makers.requests.find(r => r.path === '/v1/images/generations')
  assert.equal(gen.auth, 'Bearer ' + GOOD_OPENAI)
  assert.equal(gen.body.size, '1536x1024')
  const cats = await sql`SELECT count(*)::int AS n FROM media_categories WHERE tenant_id = ${ids.a} AND name = 'Pepper pictures'`
  assert.equal(cats[0].n, 1)

  const grok = await owner.post('/api/ai/images', { prompt: 'A cat in a chef hat', provider: 'grok' })
  assert.equal(grok.status, 422)
  assert.match(grok.json.error, /Grok \(xAI\) isn't set up for your group\. It has: ChatGPT, Gemini\./)
})

test('a refused or failed picture says why, and is logged', async () => {
  const refused = await owner.post('/api/ai/images', { prompt: 'Something forbidden, please draw it' })
  assert.equal(refused.status, 422)
  assert.match(refused.json.error, /Gemini wouldn't draw that/)
  const refusedOpenai = await owner.post('/api/ai/images', { prompt: 'Something forbidden, please draw it', provider: 'openai' })
  assert.equal(refusedOpenai.status, 422)
  assert.match(refusedOpenai.json.error, /ChatGPT wouldn't draw that: Your request was rejected by the safety system/)
  const logs = await sql`SELECT ok, error FROM ai_images WHERE tenant_id = ${ids.a} AND NOT ok ORDER BY created_at`
  assert.equal(logs.length, 2)
  assert.ok(logs.every(l => l.error && !l.ok))

  // The maker turns the key down later: a setting to fix, not the person's sign-in.
  makers.script.push(() => ({ status: 401, body: { error: { message: 'Incorrect API key provided.' } } }))
  const turned = await owner.post('/api/ai/images', { prompt: 'A bowl of noodles from above', provider: 'openai' })
  assert.equal(turned.status, 409)
  assert.match(turned.json.error, /turned down this group's key/)

  // Not a picture.
  makers.script.push(() => ({ status: 200, body: { data: [{ b64_json: Buffer.from('<html>nope</html>').toString('base64') }] } }))
  const junk = await owner.post('/api/ai/images', { prompt: 'A bowl of noodles from above', provider: 'openai' })
  assert.equal(junk.status, 502)
  assert.match(junk.json.error, /isn't a picture/)

  assert.equal((await owner.post('/api/ai/images', { prompt: 'short' })).status, 422, 'instructions too short')
})

test('pictures are counted in Postgres per person and per group; an account the maker won\'t serve says so', async () => {
  // An account problem (not the key) passes the maker's own words on.
  makers.script.push(() => ({ status: 403, body: { error: { message: 'Your organization must be verified to use the model gpt-image-1.' } } }))
  const unverified = await owner.post('/api/ai/images', { prompt: 'A bowl of noodles from above', provider: 'openai' })
  assert.equal(unverified.status, 502)
  assert.match(unverified.json.error, /won't make pictures for this group's account: Your organization must be verified/)
  assert.doesNotMatch(unverified.json.error, /turned down this group's key/)

  // Ten in ten minutes for one person, whichever way they ask (Pepper's own
  // calls skip the route's rate limit, so the count is the limit).
  const admin = as(A.admin, ids.a)
  await sql`INSERT INTO ai_images (tenant_id, user_sub, provider, model, prompt, ok)
            SELECT ${ids.a}, ${A.admin}, 'gemini', 'm', 'limit test', true FROM generate_series(1, 10)`
  const tooMany = await admin.post('/api/ai/images', { prompt: 'A bowl of noodles from above' })
  assert.equal(tooMany.status, 429)
  assert.match(tooMany.json.error, /10 pictures in the last 10 minutes/)
  assert.equal(makers.requests.filter(r => r.body?.contents?.[0]?.parts?.[0]?.text === 'A bowl of noodles from above').length, 0, 'the maker is never asked')
  // A hundred a day for the group.
  await sql`INSERT INTO ai_images (tenant_id, user_sub, provider, model, prompt, ok, created_at)
            SELECT ${ids.a}, 'someone-else', 'gemini', 'm', 'limit test', true, now() - interval '2 hours' FROM generate_series(1, 100)`
  const groupFull = await owner.post('/api/ai/images', { prompt: 'A bowl of noodles from above' })
  assert.equal(groupFull.status, 429)
  assert.match(groupFull.json.error, /100 pictures today/)
  await sql`DELETE FROM ai_images WHERE tenant_id = ${ids.a} AND prompt = 'limit test'`
})

test('only people who can change the Media library make pictures, and only with their own group\'s keys', async () => {
  const no = await viewer.post('/api/ai/images', { prompt: 'A cup of coffee on a wooden table' })
  assert.equal(no.status, 403)
  const other = await ownerB.post('/api/ai/images', { prompt: 'A cup of coffee on a wooden table' })
  assert.equal(other.status, 409, 'the other group has no maker: it never uses this group\'s keys')
  assert.match(other.json.error, /No image maker is set up/)

  await ok(pa.put(keysOf(ids.a) + '/gemini', { enabled: false }))
  await ok(pa.put(keysOf(ids.a) + '/openai', { enabled: false }))
  assert.equal((await owner.post('/api/ai/images', { prompt: 'A cup of coffee on a wooden table' })).status, 409, 'every key switched off')
  assert.deepEqual((await ok(owner.get('/api/ai/images/makers'))).makers, [])
  await ok(pa.put(keysOf(ids.a) + '/gemini', { enabled: true }))
  await ok(pa.put(keysOf(ids.a) + '/openai', { enabled: true }))

  const list = await ok(owner.get('/api/ai/images/makers'))
  assert.deepEqual(list.makers.map(m => [m.provider, m.is_default]), [['openai', false], ['gemini', true]])
  assert.ok(!JSON.stringify(list).includes(GOOD_OPENAI))
  assert.deepEqual((await ok(owner.get('/api/ai/status'))).image_makers, ['openai', 'gemini'])
  assert.deepEqual((await ok(ownerB.get('/api/ai/status'))).image_makers, [])
})

test('make_picture: a card first, then the picture under the done card, and the model never sees its address', async () => {
  claude.script.push(
    () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'toolu_pic1', name: 'make_picture',
      input: { prompt: 'A tall poster of a bowl of ramen, steam rising, warm light', shape: 'portrait', alt_text: 'A bowl of ramen' } }] }),
    () => ({ stop_reason: 'end_turn', content: text('Check the card.') }),
  )
  const r = await ok(owner.post('/api/ai/chat', { message: 'make me a ramen poster' }))
  const card = r.items.find(i => i.type === 'action' && i.tool === 'make_picture')
  assert.ok(card, JSON.stringify(r.items))
  assert.equal(card.status, 'pending')
  assert.equal(card.class, 'consequential')
  assert.deepEqual(card.lines, ['To draw: A tall poster of a bowl of ramen, steam rising, warm light', 'Shape: Portrait (tall)', 'Made by: Gemini (Google), charged to your group. It takes up to a minute or two.', 'Saved to: Media library, Pepper pictures'])
  assert.deepEqual(card.fields.map(f => f.key), ['prompt', 'alt_text'])
  assert.equal(card.shown, undefined, 'nothing shown before it is made')

  // The card named Gemini: a first choice changed while it waits doesn't move it.
  await ok(pa.put(keysOf(ids.a) + '/openai', { is_default: true }))
  makers.requests.length = 0
  const done = await ok(owner.post(`/api/ai/actions/${card.id}/confirm`, { values: { prompt: 'A tall poster of a bowl of ramen, steam rising, warm evening light' } }))
  await ok(pa.put(keysOf(ids.a) + '/gemini', { is_default: true }))
  assert.equal(makers.requests.filter(r => r.path === '/v1/images/generations').length, 0, 'not ChatGPT')
  const after = done.items.find(i => i.type === 'action' && i.id === card.id)
  assert.equal(after.status, 'done', JSON.stringify(after))
  assert.equal(after.shown.type, 'picture')
  const pic = after.shown.picture
  assert.match(pic.link, /^\/media\?item=[0-9a-f-]{36}&category=[0-9a-f-]{36}$/)
  assert.equal(pic.alt_text, 'A bowl of ramen')
  assert.equal(pic.maker, 'Gemini (Google)')
  assert.match(makers.requests.find(r => r.path.endsWith(':generateContent')).body.contents[0].parts[0].text, /warm evening light/, 'the words changed on the card')
  assert.equal(makers.requests.find(r => r.path.endsWith(':generateContent')).body.generationConfig.imageConfig.aspectRatio, '2:3')

  // What the model was told: the file's name, never its address or ids.
  const [{ content }] = await sql`
    SELECT content FROM ai_messages WHERE conversation_id = ${r.conversation_id} AND role = 'user' ORDER BY seq DESC LIMIT 1`
  const note = content.map(b => b.text).join(' ')
  assert.match(note, /Done: .*a-tall-poster-of-a-bowl-of-ramen-steam\.png/)
  assert.ok(!note.includes(pic.item_id) && !note.includes(pic.url), note)

  const again = await ok(owner.get('/api/ai/conversations/' + r.conversation_id))
  assert.equal(again.items.find(i => i.id === card.id).shown.picture.item_id, pic.item_id, 'the picture stays with the card')
})

test('show_table, show_chart and show_diagram put cards in the chat; the model gets a short line', async () => {
  const table = { title: 'Sales by venue', columns: [{ label: 'Venue' }, { label: 'Net sales', format: 'money' }, { label: 'Growth', format: 'percent' }],
    rows: [['Soho', 1204.5, 4.7], ['=HYPERLINK("x")', '980', -2]], note: 'Last week' }
  const chart = { kind: 'combo', title: 'Covers and spend', labels: ['2026-11-30', '2026-12-01', '2026-12-02'],
    series: [{ label: 'Covers', values: [120, 98, 143] }, { label: 'Spend a head', values: [18.2, 19.5, 17.9], format: 'money' }] }
  const diagram = { title: 'Closing up', nodes: [{ id: 'a', label: 'Cash up' }, { id: 'b', label: 'Till right?', shape: 'diamond' }, { id: 'c', label: 'Lock up', tone: 'green' }],
    edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c', label: 'Yes' }, { from: 'b', to: 'a', label: 'No' }] }
  claude.requests.length = 0
  claude.script.length = 0
  claude.script.push(
    () => ({ stop_reason: 'tool_use', content: [
      { type: 'tool_use', id: 'toolu_t1', name: 'show_table', input: table },
      { type: 'tool_use', id: 'toolu_c1', name: 'show_chart', input: chart },
      { type: 'tool_use', id: 'toolu_d1', name: 'show_diagram', input: diagram },
      { type: 'tool_use', id: 'toolu_c2', name: 'show_chart', input: { kind: 'pie', labels: ['a', 'b'], series: [{ label: 'x', values: [1, 2] }, { label: 'y', values: [3, 4] }] } },
    ] }),
    () => ({ stop_reason: 'end_turn', content: text('Here they are.') }),
  )
  const r = await ok(owner.post('/api/ai/chat', { message: 'show me' }))
  const t = r.items.find(i => i.type === 'table')
  assert.ok(t, JSON.stringify(r.items.map(i => i.type)))
  assert.deepEqual(t.table.rows, [['Soho', 1204.5, 4.7], ['=HYPERLINK("x")', 980, -2]])
  assert.equal(t.table.currency, 'GBP')
  const c = r.items.find(i => i.type === 'chart')
  assert.equal(c.chart.kind, 'combo')
  assert.equal(c.chart.line, 1)
  const d = r.items.find(i => i.type === 'diagram')
  assert.deepEqual(d.diagram.nodes.map(n => n.id), ['a', 'b', 'c'])
  assert.equal(r.items.filter(i => i.type === 'chart').length, 1, 'the pie with two series made no card')

  // What the model got back: a short line, not the card; the pie's mistake explained.
  const results = claude.requests.at(-1).body.messages.at(-1).content.filter(b => b.type === 'tool_result')
  const byId = Object.fromEntries(results.map(b => [b.tool_use_id, b]))
  assert.match(JSON.parse(byId.toolu_t1.content[0].text).shown, /A table "Sales by venue" of 2 rows is on screen/)
  assert.ok(!('_card' in byId.toolu_t1) && !byId.toolu_t1.content[0].text.includes('Soho'), 'the card stays out of what the model gets')
  assert.equal(byId.toolu_c2.is_error, true)
  assert.match(byId.toolu_c2.content[0].text, /A pie chart shows one series/)

  const again = await ok(owner.get('/api/ai/conversations/' + r.conversation_id))
  assert.deepEqual(again.items.filter(i => ['table', 'chart', 'diagram'].includes(i.type)).map(i => i.type), ['table', 'chart', 'diagram'])
  assert.deepEqual(again.items.find(i => i.type === 'table').table, t.table)
})

test('in an AI app on the staff connector the show tools hand back the figures, not a card', async () => {
  const { token } = await ok(owner.post('/api/ai/tokens', { name: 'Cards' }))
  const { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } = await import('../src/middleware/auth.js')
  const app = await getApp()
  const call = async (name, args) => {
    const res = await app.inject({
      method: 'POST', url: '/mcp/staff/thai-house',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer ' + token, [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET },
      payload: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    })
    assert.equal(res.statusCode, 200, res.body.slice(0, 300))
    const out = res.json().result
    assert.ok(!out.isError, JSON.stringify(out).slice(0, 300))
    return JSON.parse(out.content[0].text)
  }
  const t = await call('show_table', { title: 'Covers', columns: [{ label: 'Venue' }, { label: 'Covers', format: 'number' }], rows: [['Soho', 1204], ['Leeds', 880]] })
  assert.match(t.shown, /^Nothing is drawn in this app: show this table/)
  assert.deepEqual(t.columns, ['Venue', 'Covers'])
  assert.deepEqual(t.rows, [['Soho', '1,204'], ['Leeds', '880']])
  assert.equal(t._card, undefined)
  const c = await call('show_chart', { kind: 'bar', title: 'Covers', labels: ['Soho', 'Leeds'], series: [{ label: 'Covers', values: [1204, 880] }] })
  assert.match(c.shown, /show these figures in your answer/)
  assert.deepEqual(c.rows, [['Soho', '1,204'], ['Leeds', '880']])
  const d = await call('show_diagram', { nodes: [{ id: 'a', label: 'Last orders' }, { id: 'b', label: 'Cash up' }], edges: [{ from: 'a', to: 'b', label: 'then' }] })
  assert.deepEqual(d.arrows, ['Last orders -> Cash up (then)'])
})

test('removing a key stops its maker; the pictures it made stay in the Media library', async () => {
  const before = await sql`SELECT count(*)::int AS n FROM media_items WHERE tenant_id = ${ids.a}`
  const view = await ok(pa.delete(keysOf(ids.a) + '/openai'))
  assert.equal(view.makers.find(m => m.provider === 'openai').has_key, false)
  const after = await sql`SELECT count(*)::int AS n FROM media_items WHERE tenant_id = ${ids.a}`
  assert.equal(after[0].n, before[0].n)
  assert.equal((await owner.post('/api/ai/images', { prompt: 'A bowl of noodles from above', provider: 'openai' })).status, 422)
  assert.equal((await ok(pa.get(keysOf(ids.a)))).month.made >= 3, true)
})
