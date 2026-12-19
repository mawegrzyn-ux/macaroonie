// Pepper makes slide decks and handouts in its own chat (migration 363, task #270):
//   - make_deck keeps the checked slides (ai_decks, a version per change) and
//     puts a card in the chat; the model gets a short line, never the HTML or ids
//   - GET /api/ai/decks/:deckId?as=view|file writes the HTML from fixed layouts
//     on each GET: everything escaped, one hash-pinned script, the group's
//     colours and logo (made 480 px at most, as data)
//   - only the person whose chat it is opens it; not on the connector
//   - a deck goes with its chat: deleted, cleaned up or erased
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { startFakeClaude } from './support/fake-claude.mjs'

const claude = await startFakeClaude()
const { as, ok, closeApp, sql, getApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')
const { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } = await import('../src/middleware/auth.js')
const { audienceTools } = await import('../src/ai/tools/index.js')
const { cleanUpAi, eraseFromAi } = await import('../src/ai/erase.js')

let ids, owner, other, ownerB
const text = s => [{ type: 'text', text: s }]
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
const sha = s => createHash('sha256').update(s, 'utf8').digest('base64')
const deckUrl = (id, as) => '/api/ai/decks/' + id + (as ? '?as=' + as : '')

let calls = 0
/** One chat turn: the model calls make_deck once, then ends. */
async function deckTurn(input, { who = owner, conversation_id } = {}) {
  const id = 'toolu_deck' + (++calls)
  claude.script.length = 0
  claude.script.push(
    () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name: 'make_deck', input }] }),
    () => ({ stop_reason: 'end_turn', content: text('It is on screen.') }),
  )
  const r = await ok(who.post('/api/ai/chat', { message: 'Make the slides', ...(conversation_id ? { conversation_id } : {}) }))
  const result = claude.requests.at(-1).body.messages.at(-1).content.find(b => b.type === 'tool_result' && b.tool_use_id === id)
  assert.ok(result, 'the model got the tool\'s result')
  const said = result.content[0].text
  // The reply's items are the whole chat's: this turn's card is the last.
  return { r, said, error: result.is_error ? said : null, out: result.is_error ? null : JSON.parse(said), card: r.items.findLast(i => i.type === 'deck') }
}

function parseSse(body) {
  return body.split('\n\n').filter(Boolean).flatMap(chunk => {
    const data = chunk.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join('\n')
    return data ? [JSON.parse(data)] : []
  })
}

/** The document's policy (the first element in its head) and its scripts. */
function partsOf(html) {
  const head = html.match(/^<!doctype html>\n<html lang="en"><head><meta http-equiv="Content-Security-Policy" content="([^"]+)">/)
  assert.ok(head, 'the policy is the first element in the head: ' + html.slice(0, 160))
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1])
  const styles = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(m => m[1])
  return { policy: head[1], scripts, styles }
}

const WEEK = {
  title: 'Week 50 at a glance',
  slides: [
    { layout: 'title', heading: 'Week 50 at a glance', sub: 'Soho and Leeds' },
    { layout: 'points', heading: 'What went well', points: ['Covers up 8% on last week', 'No waste over target'] },
    { layout: 'table', heading: 'Sales by venue', table: { columns: [{ label: 'Venue' }, { label: 'Net sales', format: 'money' }], rows: [['Soho', 1204.5], ['Leeds', 980]] } },
  ],
}

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  other = as(A.admin, ids.a)
  ownerB = as(B.owner, ids.b)
})
test.after(async () => { await claude.close(); await closeApp() })

let week, weekChat
test('a deck is a card in the chat; the model gets a short line; the chat rebuilds it; a streamed turn says what it is doing', async () => {
  const t = await deckTurn(WEEK)
  assert.equal(t.error, null, t.said)
  assert.ok(t.card, JSON.stringify(t.r.items.map(i => i.type)))
  assert.match(t.card.deck.id, UUID)
  assert.deepEqual({ ...t.card.deck, id: undefined }, { id: undefined, version: 1, title: 'Week 50 at a glance', kind: 'slides', count: 3 })
  assert.equal(t.out.shown, 'The slide deck "Week 50 at a glance" (version 1, 3 slides) is on screen in the chat, with full screen and Download .html.')
  assert.deepEqual(t.out.slides, ['1. Week 50 at a glance (title)', '2. What went well (points)', '3. Sales by venue (table)'])
  assert.ok(!t.said.includes('<'), 'no HTML for the model')
  assert.ok(!UUID.test(t.said), 'no ids for the model')
  assert.ok(!t.r.items.some(i => i.type === 'step'), 'the card stands for the call')
  week = t.card.deck
  weekChat = t.r.conversation_id

  const again = await ok(owner.get('/api/ai/conversations/' + weekChat))
  assert.deepEqual(again.items.find(i => i.type === 'deck'), t.card)

  // Streamed: the model's long call shows the tool's own busy words.
  claude.script.length = 0
  claude.script.push(
    () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'toolu_stream', name: 'make_deck',
      input: { title: 'Closing up', kind: 'handout', slides: [{ layout: 'steps', heading: 'Closing up', steps: ['Cash up', 'Lock the back door'] }] } }] }),
    () => ({ stop_reason: 'end_turn', content: text('Here it is.') }),
  )
  const res = await owner.post('/api/ai/chat', { message: 'A closing handout', conversation_id: weekChat }, { accept: 'text/event-stream' })
  assert.equal(res.status, 200, res.body.slice(0, 300))
  const events = parseSse(res.body)
  assert.ok(events.filter(e => e.type === 'activity').map(e => e.text).includes('Writing the slides...'))
  assert.ok(events.some(e => e.type === 'step' && e.text === 'Made a slide deck or handout'))
  const done = events.at(-1)
  const handout = done.items.find(i => i.type === 'deck' && i.deck.kind === 'handout')
  assert.deepEqual({ ...handout.deck, id: undefined }, { id: undefined, version: 1, title: 'Closing up', kind: 'handout', count: 1 })
})

const NASTY = ['<script>alert(1)</script>', '"><img src=x onerror=alert(1)>', 'javascript:alert(2)', 'https://evil.example/x', '</style><b>bold</b>']
const NASTY_SHORT = ['<b onclick=x>', '"><img src=x>', 'javascript:x', '</style>']
let nasty
test('everything written is escaped; one script, pinned by its hash; the group\'s colour; file and handout have no script', async () => {
  // A primary normaliseKit() keeps as it is (readable on white).
  await sql`INSERT INTO tenant_site (tenant_id, theme) VALUES (${ids.a}, ${sql.json({ colors: { primary: '#b3261e', background: '#ffffff', text: '#1f2328' } })})
            ON CONFLICT (tenant_id) DO UPDATE SET theme = EXCLUDED.theme`
  const input = {
    title: NASTY[0] + ' deck',
    slides: [
      { layout: 'title', heading: NASTY[0], sub: NASTY[1] },
      { layout: 'points', heading: NASTY[4], points: NASTY },
      { layout: 'figures', heading: NASTY[3], figures: [{ label: NASTY_SHORT[0], value: NASTY_SHORT[1], note: NASTY[3] }] },
      { layout: 'table', heading: NASTY[2], table: { columns: [{ label: NASTY_SHORT[1] }, { label: NASTY_SHORT[3] }], rows: [[NASTY_SHORT[0], NASTY_SHORT[2]]] } },
      { layout: 'chart', heading: NASTY[1], chart: { kind: 'bar', labels: [NASTY_SHORT[1], NASTY_SHORT[3]], series: [{ label: NASTY_SHORT[0], values: [1, 2] }] } },
      { layout: 'diagram', heading: NASTY[0], diagram: { nodes: [{ id: 'a', label: NASTY_SHORT[0] }, { id: 'b', label: NASTY_SHORT[2] }], edges: [{ from: 'a', to: 'b', label: NASTY_SHORT[1] }] } },
      { layout: 'steps', heading: NASTY[4], steps: [NASTY[0], NASTY[2]] },
      { layout: 'checklist', heading: NASTY[1], items: [NASTY_SHORT[3], NASTY_SHORT[1]] },
    ],
  }
  const t = await deckTurn(input)
  assert.equal(t.error, null, t.said)
  nasty = t.card.deck

  const res = await owner.get(deckUrl(nasty.id))
  assert.equal(res.status, 200, res.body)
  assert.equal(res.headers['x-content-type-options'], 'nosniff')
  assert.equal(res.headers['cache-control'], 'no-store')
  assert.match(res.headers['content-security-policy'], /^sandbox; default-src 'none'$/)
  assert.match(String(res.headers['content-type']), /application\/json/, 'answered as JSON, never as a page')
  const { html } = res.json
  assert.deepEqual({ ...res.json, html: undefined }, { id: nasty.id, version: 1, title: input.title, kind: 'slides', count: 8, html: undefined })

  const { policy, scripts, styles } = partsOf(html)
  for (const d of ['default-src \'none\'', 'img-src data:', 'font-src \'none\'', 'connect-src \'none\'', 'media-src \'none\'',
    'form-action \'none\'', 'frame-src \'none\'', 'child-src \'none\'', 'worker-src \'none\'', 'manifest-src \'none\'',
    'base-uri \'none\'', 'object-src \'none\'']) assert.ok(policy.includes(d), d)
  assert.equal(scripts.length, 1, 'the runtime only')
  assert.ok(policy.includes('script-src \'sha256-' + sha(scripts[0]) + '\''), 'the runtime\'s hash')
  assert.equal(styles.length, 1)
  assert.ok(policy.includes('style-src \'sha256-' + sha(styles[0]) + '\''), 'the style\'s hash')
  assert.equal(html.split('<script').length, 2, 'no other script tag')
  assert.equal(html.split('</style>').length, 2, 'the one style closes once')
  assert.ok(!html.includes('<img src=x') && !html.includes('<b onclick') && !html.includes('<b>bold'), 'tags are text')
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
  // Every tag the document has (all text is escaped, so a < starts a tag of ours).
  const tags = html.replace(/<(script|style)>[\s\S]*?<\/\1>/g, '').match(/<[a-z][^>]*>/gi)
  assert.ok(tags.length > 20)
  // Each tag's attributes, name and value (a value's words are escaped text).
  const attrs = tags.flatMap(t => [...t.replace(/^<[a-z0-9]+/i, '').matchAll(/([^\s=>/]+)(?:="([^"]*)")?/g)].map(m => ({ tag: t, name: m[1].toLowerCase(), value: m[2] ?? '' })))
  assert.ok(!attrs.some(a => a.name === 'href' || a.name === 'xlink:href'), 'no links')
  assert.ok(!attrs.some(a => a.name === 'src' && !a.value.startsWith('data:image/')), 'no src but data:image/')
  assert.ok(!attrs.some(a => a.name !== 'xmlns' && /^\s*(javascript:|https?:|\/\/)/i.test(a.value)), 'no address in an attribute')
  assert.ok(!attrs.some(a => /^on/.test(a.name)), 'no handler attributes')
  // The chart's own SVG root carries one (drawChart(); the policy blocks it, the slide's CSS sizes the chart).
  assert.ok(!attrs.some(a => a.name === 'style' && !a.tag.startsWith('<svg')), 'no style attributes outside the chart')
  assert.ok(!tags.some(t => /^<(img|iframe|object|embed|a|form|link|base|meta http-equiv="refresh")\b/i.test(t) && !/^<img class="logo"/.test(t)), 'no tag the text asked for')
  assert.ok(html.includes('&quot;&gt;&lt;img src=x onerror=alert(1)&gt;'), 'shown as the words it is')
  assert.ok(html.includes('--primary:#b3261e;'), 'the group\'s colour')
  assert.ok(!html.includes('/uploads/'))

  const file = (await ok(owner.get(deckUrl(nasty.id, 'file')))).html
  assert.ok(partsOf(file).policy.includes('script-src \'none\''))
  assert.ok(!file.includes('<script'), 'the download has no script')
  const [closing] = await sql`SELECT id FROM ai_decks WHERE tenant_id = ${ids.a} AND title = 'Closing up'`
  const handout = (await ok(owner.get(deckUrl(closing.id)))).html
  assert.ok(partsOf(handout).policy.includes('script-src \'none\''))
  assert.ok(!handout.includes('<script'), 'a handout has no script')
})

test('versions: kept slides stay as they were, each version serves its own; the refusals in their own words', async () => {
  const change = {
    title: 'Week 50 at a glance', deck: 'Week 50 at a glance',
    slides: [{ layout: 'keep', slide: 1 }, { layout: 'points', heading: 'What to fix', points: ['Late deliveries'] }, { layout: 'keep', slide: 3 }],
  }
  const t = await deckTurn(change, { conversation_id: weekChat })
  assert.equal(t.error, null, t.said)
  assert.deepEqual({ ...t.card.deck, id: undefined }, { id: undefined, version: 2, title: 'Week 50 at a glance', kind: 'slides', count: 3 })
  assert.notEqual(t.card.deck.id, week.id)
  const [v1, v2] = await sql`SELECT version, spec, bytes, deck_key FROM ai_decks WHERE tenant_id = ${ids.a} AND title = 'Week 50 at a glance' ORDER BY version`
  assert.equal(v2.deck_key, v1.deck_key, 'one deck')
  assert.deepEqual(v2.spec.slides[0], v1.spec.slides[0])
  assert.deepEqual(v2.spec.slides[2], v1.spec.slides[2])
  assert.equal(v2.spec.slides[1].heading, 'What to fix')
  assert.equal(v1.bytes, Buffer.byteLength(JSON.stringify(WEEK)))
  assert.equal(v2.bytes, Buffer.byteLength(JSON.stringify(change)))
  assert.ok((await ok(owner.get(deckUrl(week.id)))).html.includes('What went well'), 'version 1 still serves its own')
  assert.ok(!(await ok(owner.get(deckUrl(t.card.deck.id)))).html.includes('What went well'))

  const refused = async (input, words, conversation_id = weekChat) => {
    const rows = async () => (await sql`SELECT count(*)::int AS n FROM ai_decks WHERE tenant_id = ${ids.a}`)[0].n
    const before = await rows()
    const r = await deckTurn(input, { conversation_id })
    assert.ok(r.error, 'refused: ' + r.said)
    assert.equal(await rows(), before, 'nothing kept')
    if (words instanceof RegExp) assert.match(r.error, words)
    else assert.ok(r.error.includes(words), r.error)
  }
  await refused({ title: 'Week 50 at a glance', deck: 'Week 50 at a glance', slides: [{ layout: 'keep', slide: 9 }] },
    'This deck has 3 slides: there is no slide 9.')
  await refused({ title: 'Week 51', slides: [{ layout: 'keep', slide: 1 }] },
    'keep only works when changing a deck: set deck to the title of a deck made in this chat.')
  await refused({ title: 'week 50 AT a glance', slides: [{ layout: 'title', heading: 'Again' }] },
    'A deck called "Week 50 at a glance" is already in this chat: to change it, set deck to its title; for a new one, give it another title.')
  await refused({ title: 'Big table', slides: [{ layout: 'table', heading: 'Every day', table: {
    columns: [{ label: 'Day' }, { label: 'Covers', format: 'number' }], rows: [1, 2, 3, 4, 5, 6, 7].map(n => ['Day ' + n, n * 10]) } }] },
  'Slide 1: a table slide shows at most 6 rows and 4 columns. Split it over two slides, or make a handout.')
  const cell = 'x'.repeat(40)
  const big = { title: 'Everything', kind: 'handout', slides: Array.from({ length: 12 }, (_, i) => ({
    layout: 'table', heading: 'Part ' + (i + 1),
    table: { columns: Array.from({ length: 6 }, (_, c) => ({ label: 'Column ' + (c + 1) })), rows: Array.from({ length: 20 }, () => Array(6).fill(cell)) },
  })) }
  assert.ok(Buffer.byteLength(JSON.stringify(big)) > 32 * 1024)
  const TOO_BIG = /^This deck is too big \(\d+ KB, 32 KB at most\): use fewer slides or shorter words\.$/
  await refused(big, TOO_BIG)
  // Checked before the caps: a call that can never be kept isn't put right for them first.
  await refused({ ...big, kind: undefined, title: 'Everything again' }, TOO_BIG, null)

  // Versions 3 to 10 written straight in: the 11th is refused.
  for (let v = 3; v <= 10; v++) {
    await sql`INSERT INTO ai_decks (tenant_id, conversation_id, deck_key, version, title, kind, spec, bytes)
              VALUES (${ids.a}, ${weekChat}, ${v1.deck_key}, ${v}, 'Week 50 at a glance', 'slides', ${sql.json(v2.spec)}, 100)`
  }
  await refused({ title: 'Week 50 at a glance', deck: 'Week 50 at a glance', slides: [{ layout: 'keep', slide: 1 }] },
    'This deck has 10 versions, the most kept. Make a new deck with a new title, writing out its slides.')
  const known = await sql`SELECT count(*)::int AS n FROM ai_decks WHERE tenant_id = ${ids.a} AND conversation_id = ${weekChat}`
  assert.equal(known[0].n, 11, 'nothing more kept: 10 versions and the handout')

  // A chat's make_deck inputs, as its history replays them, add up to 160 KB
  // at most: refused calls count as much as kept ones.
  const first = await deckTurn({ title: 'Opening', slides: [{ layout: 'title', heading: 'Opening' }] })
  assert.equal(first.error, null, first.said)
  const chat = first.r.conversation_id
  for (let i = 1; i <= 2; i++) await refused({ ...big, title: 'Everything ' + i }, TOO_BIG, chat)
  // Kept as written: keys the tool doesn't take and spaces it trims count too.
  const padded = { title: '  Padded  ', slides: [{ layout: 'title', heading: 'Padded', extra: 'y'.repeat(2000) }] }
  const kept = await deckTurn(padded, { conversation_id: chat })
  assert.equal(kept.error, null, kept.said)
  const [p] = await sql`SELECT bytes FROM ai_decks WHERE id = ${kept.card.deck.id}`
  assert.equal(p.bytes, Buffer.byteLength(JSON.stringify(padded)), 'the call as written')
  const [{ decks }] = await sql`SELECT SUM(bytes)::int AS decks FROM ai_decks WHERE conversation_id = ${chat}`
  assert.ok(decks < 4 * 1024, 'the kept decks alone are small: ' + decks)
  // 2 refused calls of 63 KB and the kept ones: a third puts the history over 160 KB.
  const FULL = 'This chat is full of slides: start a new chat for another deck (the decks here stay).'
  await refused({ ...big, title: 'Everything 3' }, FULL, chat)
  await refused({ title: 'Second', slides: [{ layout: 'title', heading: 'Second deck' }] },
    'This chat is full of slides: start a new chat for another deck (the decks here stay).', chat)
  await refused({ title: 'Third', deck: 'Padded', slides: [{ layout: 'keep', slide: 1 }] },
    'This chat is full of slides: start a new chat for another deck (the decks here stay).', chat)
  // A call cut off at the model's limit is replayed too, so it counts as well.
  const cut = await deckTurn({ title: 'Cut', slides: [{ layout: 'title', heading: 'Cut' }] })
  assert.equal(cut.error, null, cut.said)
  claude.script.length = 0
  claude.script.push(
    () => ({ stop_reason: 'max_tokens', content: [{ type: 'tool_use', id: 'toolu_cut', name: 'make_deck', input: { ...big, title: 'Cut off' } }] }),
    () => ({ stop_reason: 'max_tokens', content: [{ type: 'tool_use', id: 'toolu_cut2', name: 'make_deck', input: { ...big, title: 'Cut off again' } }] }),
    () => ({ stop_reason: 'max_tokens', content: [{ type: 'tool_use', id: 'toolu_cut3', name: 'make_deck', input: { ...big, title: 'Cut off once more' } }] }),
    () => ({ stop_reason: 'end_turn', content: text('Too long, sorry.') }),
  )
  await ok(owner.post('/api/ai/chat', { message: 'All of it', conversation_id: cut.r.conversation_id }))
  await refused({ title: 'After', slides: [{ layout: 'title', heading: 'After' }] },
    'This chat is full of slides: start a new chat for another deck (the decks here stay).', cut.r.conversation_id)
})

test('a change keeps the deck\'s kind; the deck it makes, kept slides filled in, is 32 KB at most', async () => {
  const cell = 'x'.repeat(40)
  const v1 = await deckTurn({ title: 'Rota sheet', kind: 'handout', slides: [{
    layout: 'table', heading: 'Who works when',
    table: { columns: Array.from({ length: 6 }, (_, c) => ({ label: 'Column ' + (c + 1) })), rows: Array.from({ length: 20 }, () => Array(6).fill(cell)) },
  }] })
  assert.equal(v1.error, null, v1.said)
  assert.equal(v1.card.deck.kind, 'handout')
  const chat = v1.r.conversation_id
  // No kind on the change: still a handout (a 20-row table is over a slide's caps).
  const v2 = await deckTurn({ title: 'Rota sheet', deck: 'Rota sheet', slides: [{ layout: 'keep', slide: 1 }, { layout: 'points', heading: 'Notes', points: ['Swap shifts with the manager'] }] }, { conversation_id: chat })
  assert.equal(v2.error, null, v2.said)
  assert.deepEqual({ ...v2.card.deck, id: undefined }, { id: undefined, version: 2, title: 'Rota sheet', kind: 'handout', count: 2 })
  // Twelve copies of the big table: a short call, a deck twice the size.
  const copies = { title: 'Rota sheet', deck: 'Rota sheet', slides: Array.from({ length: 12 }, () => ({ layout: 'keep', slide: 1 })) }
  assert.ok(Buffer.byteLength(JSON.stringify(copies)) < 1024)
  const t = await deckTurn(copies, { conversation_id: chat })
  assert.match(t.error || '', /^This deck is too big \(\d+ KB, 32 KB at most\): use fewer slides or shorter words\.$/, t.said)
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM ai_decks WHERE conversation_id = ${chat}`
  assert.equal(n, 2, 'nothing kept')
})

test('the logo: the Media library file made 480 px at most, as data; without it the brand name alone', async () => {
  // A logo with see-through parts stays a PNG (one without becomes a JPEG).
  const png = await sharp({ create: { width: 1200, height: 600, channels: 4, background: { r: 179, g: 38, b: 30, alpha: 0.5 } } }).png().toBuffer()
  const boundary = '----deck' + Math.random().toString(16).slice(2)
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="logo.png"\r\nContent-Type: image/png\r\n\r\n`),
    png, Buffer.from(`\r\n--${boundary}--\r\n`),
  ])
  const app = await getApp()
  const up = await app.inject({
    method: 'POST', url: '/api/media/items/upload', payload,
    headers: { authorization: 'Bearer test:' + A.owner, 'x-tenant-id': ids.a, 'content-type': `multipart/form-data; boundary=${boundary}`, [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET },
  })
  assert.equal(up.statusCode, 201, up.body)
  const item = up.json()
  assert.match(item.url, /^\/uploads\//)
  await sql`UPDATE tenant_site SET logo_url = ${item.url} WHERE tenant_id = ${ids.a}`

  const html = (await ok(owner.get(deckUrl(week.id)))).html
  const m = html.match(/<img class="logo" alt="" src="data:image\/png;base64,([A-Za-z0-9+/]+={0,2})">/)
  assert.ok(m, 'the logo on the title slide, as data')
  const bytes = Buffer.from(m[1], 'base64')
  assert.equal(bytes.subarray(1, 4).toString('latin1'), 'PNG')
  const width = bytes.readUInt32BE(16)
  assert.ok(width <= 480 && width > 0, 'at most 480 px wide: ' + width)
  assert.equal(bytes.readUInt32BE(20), width / 2, 'its shape kept')
  assert.ok(!html.includes('/uploads/'), 'never its address')
  assert.ok((await ok(owner.get(deckUrl(week.id, 'file')))).html.includes('src="data:image/png;base64,'), 'in the download too')

  await sql`DELETE FROM media_items WHERE id = ${item.id} AND tenant_id = ${ids.a}`
  const without = await ok(owner.get(deckUrl(week.id)))
  assert.ok(!without.html.includes('<img'), 'no logo')
  assert.match(without.html, /Week 50 at a glance/)
  const brand = html.match(/<footer><span>([^<]+)<\/span>/)?.[1]
  assert.ok(brand, 'the group\'s name on the slides')
  assert.ok(without.html.includes('<footer><span>' + brand + '</span>'), 'the brand name alone')
})

test('who opens a deck: only the person whose chat it is, with Pepper', async () => {
  assert.equal((await as(null, ids.a).get(deckUrl(week.id))).status, 401, 'no token')
  for (const who of [other, ownerB]) {
    const r = await who.get(deckUrl(week.id))
    assert.equal(r.status, 404)
    assert.equal(r.json.code, 'deck_gone')
    assert.ok(!r.body.includes('Week 50'))
  }
  const role = await ok(owner.post('/api/access/roles', { key: 'no-pepper', label: 'No Pepper', permissions: { ai_assistant: 'none' } }))
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id)
            VALUES (${ids.a}, 'no-pepper@test.local', 'operator', 'auth0|no-pepper', ${role.id})`
  assert.equal((await as('auth0|no-pepper', ids.a).get(deckUrl(week.id))).status, 403)
  const bad = await owner.get(deckUrl('not-a-deck'))
  assert.equal(bad.status, 404)
  assert.equal(bad.json.code, 'deck_gone')
  assert.equal((await owner.get(deckUrl(week.id, 'print'))).status, 400)
  assert.equal((await owner.get(deckUrl(week.id, 'view'))).status, 200)
})

test('not on the connector: AI apps neither list nor call make_deck, and it refuses outside Pepper\'s chat', async () => {
  const tool = audienceTools('staff').find(t => t.name === 'make_deck')
  assert.ok(tool, 'a staff tool')
  assert.equal(tool.chatOnly, true)
  assert.equal(tool.readOnly, true)
  assert.equal(tool.busy, 'Writing the slides...')
  assert.equal(tool.activity, 'Made a slide deck or handout')

  const { token } = await ok(owner.post('/api/ai/tokens', { name: 'Slides app' }))
  const app = await getApp()
  const mcp = async (method, params = {}) => (await app.inject({
    method: 'POST', url: '/mcp/staff/thai-house',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer ' + token },
    payload: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })).json().result
  const names = (await mcp('tools/list')).tools.map(t => t.name)
  assert.ok(names.includes('show_table'), 'the other card tools are listed')
  assert.ok(!names.includes('make_deck'))
  const called = await mcp('tools/call', { name: 'make_deck', arguments: { title: 'x', slides: [{ layout: 'title', heading: 'x' }] } })
  assert.equal(called.isError, true)
  assert.match(called.content[0].text, /Unknown tool make_deck/)

  const input = { title: 'x', slides: [{ layout: 'title', heading: 'x' }] }
  for (const ctx of [{ channel: 'mcp', tenantId: ids.a }, { channel: 'staff_chat', tenantId: ids.a }]) {
    await assert.rejects(tool.run(ctx, input), err => err.status === 422 && /Decks can only be made in .+'s own chat\./.test(err.message))
  }
  const before = await sql`SELECT count(*)::int AS n FROM ai_decks WHERE tenant_id = ${ids.a} AND title = 'x'`
  assert.equal(before[0].n, 0)
})

test('a deck goes with its chat: deleted, cleaned up when idle, erased with a name on a slide', async () => {
  const count = async chat => (await sql`SELECT count(*)::int AS n FROM ai_decks WHERE conversation_id = ${chat}`)[0].n

  const a = await deckTurn({ title: 'Delete me', slides: [{ layout: 'title', heading: 'Delete me' }] })
  assert.equal(await count(a.r.conversation_id), 1)
  await ok(owner.delete('/api/ai/conversations/' + a.r.conversation_id))
  assert.equal(await count(a.r.conversation_id), 0)
  assert.equal((await owner.get(deckUrl(a.card.deck.id))).status, 404)

  const b = await deckTurn({ title: 'Old one', slides: [{ layout: 'title', heading: 'Old one' }] })
  await sql`UPDATE ai_conversations SET updated_at = now() - interval '400 days' WHERE id = ${b.r.conversation_id}`
  await cleanUpAi(null)
  assert.equal(await count(b.r.conversation_id), 0)

  const c = await deckTurn({ title: 'Complaints', slides: [{ layout: 'points', heading: 'Who called', points: ['Priya Kowalczyk rang about the noise'] }] })
  const keep = await deckTurn({ title: 'Nothing personal', slides: [{ layout: 'title', heading: 'Nothing personal' }] })
  assert.equal(await count(c.r.conversation_id), 1)
  const erased = await sql.begin(tx => eraseFromAi(tx, ids.a, ['Priya Kowalczyk']))
  assert.ok(erased.chats >= 1)
  assert.equal(await count(c.r.conversation_id), 0)
  assert.equal(await count(keep.r.conversation_id), 1, 'a chat that doesn\'t name them keeps its deck')
  const rest = await sql`SELECT spec::text AS s FROM ai_decks WHERE tenant_id = ${ids.a}`
  assert.ok(!rest.some(r => r.s.includes('Kowalczyk')))
})
