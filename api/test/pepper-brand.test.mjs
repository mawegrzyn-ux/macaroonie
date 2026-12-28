// Pepper and the brand (tools/brand.js, 28 Dec 2026): brand_look reads the
// group's brand or a venue's own look; change_brand its name, tagline and
// pictures (one attached in the chat goes into the Media library);
// change_look its colours, fonts, corners and layout, keeping every part of
// the theme it isn't asked about; set_own_look gives a venue a look of its
// own. Each is a card first, waits for Publish, and has an Undo that refuses
// once it was changed again. Website at Manage and every venue.
import test from 'node:test'
import assert from 'node:assert/strict'
import { startFakeClaude } from './support/fake-claude.mjs'

const claude = await startFakeClaude()
const { as, ok, sql, getApp, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')
const { makeContext } = await import('../src/ai/context.js')
const { audienceTools, parseInput } = await import('../src/ai/tools/index.js')
const { READY_LOOKS, ownLookCopy } = await import('../../shared/brandLook.js')
const { BRAND_OVERRIDE_FIELDS } = await import('../../shared/siteConfig.js')

const DESIGNER = 'br-designer'     // Website at Manage, limited to North in one test
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex')
const quiet = { info() {}, warn() {}, error() {}, debug() {} }
const said = s => [{ type: 'text', text: s }]
let ids, owner, designer, designerId, North, South

/** A tool as `sub`, straight away (the staff connector's way), or with `step` 'describe' its card. */
async function run(sub, name, input, step = 'run', tenantId = ids.a) {
  const ctx = makeContext({
    app: await getApp(), channel: 'staff_mcp', tenantId, log: quiet,
    auth: { authorization: 'Bearer test:' + sub }, principal: { sub, email: sub + '@test.local' }, actor: sub + '@test.local',
  })
  const t = audienceTools('staff').find(x => x.name === name)
  try {
    return await t[step](ctx, parseInput(t, input))
  } catch (err) {
    return { error: err.message, status: err.status }
  }
}

const chat = async (who, tool, input, attachments = []) => {
  claude.script.push(
    () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'toolu_b' + Math.random().toString(36).slice(2, 10), name: tool, input }] }),
    () => ({ stop_reason: 'end_turn', content: said('Check the card.') }),
  )
  return ok(who.post('/api/ai/chat', { message: 'do it', attachments }))
}
async function cardFor(tool, input, attachments) {
  const r = await chat(owner, tool, input, attachments)
  const card = r.items.find(i => i.type === 'action' && i.status === 'pending')
  assert.ok(card, 'a card for ' + tool + ': ' + JSON.stringify(r.items.filter(i => i.type !== 'user')))
  return card
}
const itemOf = (res, id) => res.items.find(i => i.type === 'action' && i.id === id)
const confirm = async card => itemOf(await ok(owner.post(`/api/ai/actions/${card.id}/confirm`, {})), card.id)
/** Undo's answer: 'undone', or why it was refused (the card stays done). */
const undo = async card => {
  const i = itemOf(await ok(owner.post(`/api/ai/actions/${card.id}/undo`, {})), card.id)
  return i.undo_error || i.status
}
const brand = () => ok(owner.get('/api/website/brand-defaults'))
const config = id => ok(owner.get('/api/website/config?venue_id=' + id))
const media = name => sql`SELECT url, filename, mimetype FROM media_items WHERE tenant_id = ${ids.a} AND filename = ${name}`

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  North = (await ok(owner.post('/api/venues', { name: 'North', slug: 'br-north', timezone: 'Europe/London' }))).id
  const role = await ok(owner.post('/api/access/roles', { key: 'designer', label: 'Designer', permissions: { website: 'manage', ai_assistant: 'view' } }))
  designerId = (await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id)
    VALUES (${ids.a}, 'designer@test.local', 'operator', ${DESIGNER}, ${role.id}) RETURNING id`)[0].id
  designer = as(DESIGNER, ids.a)
  await sql`INSERT INTO media_items (tenant_id, filename, url, storage_key, mimetype, bytes) VALUES
    (${ids.a}, 'round-logo.png', '/uploads/a/round-logo.png', 'a/round-logo.png', 'image/png', 10),
    (${ids.b}, 'b-logo.png', '/uploads/b/b-logo.png', 'b/b-logo.png', 'image/png', 10)`
  await ok(owner.patch('/api/website/brand-defaults', {
    brand_name: 'One Thai', tagline: 'Street food', theme: { colors: { primary: '#630812' }, logo: { height_px: 60 }, spacing: { gap_px: 30 } },
  }))
})
test.after(async () => { await claude.close(); await closeApp() })

test('brand_look: the brand in words, the fonts and looks to pick from, and no ids', async () => {
  const venues = await ok(owner.get('/api/venues'))
  if (venues.length < 2) South = (await ok(owner.post('/api/venues', { name: 'South', slug: 'br-south', timezone: 'Europe/London' }))).id
  else South = venues.find(v => v.id !== North).id
  await sql`UPDATE venues SET name = 'South' WHERE id = ${South}`
  const out = await run(A.owner, 'brand_look', {})
  assert.equal(out.error, undefined, out.error)
  assert.equal(out.whose, 'The group\'s brand')
  assert.equal(out.name, 'One Thai')
  assert.equal(out.tagline, 'Street food')
  assert.equal(out.logo, 'None')
  assert.equal(out.look['Main colour'], '#630812')
  assert.equal(out.look['Widest a page gets'], '1100 px')
  assert.equal(out.look['Space at the sides'], 'Small, 24 px')
  assert.equal(out.hard_to_read, undefined)
  assert.deepEqual(out.venues_with_their_own_look, [])
  assert.match(out.on_the_website, /never been published/)
  assert.ok(out.fonts_to_pick_from.listed.includes('Lora'))
  assert.equal(out.ready_made_looks.length, READY_LOOKS.length)
  assert.match((await run(A.owner, 'brand_look', { venue: 'North' })).whose, /^The group's brand: North has no look of its own/)
  assert.ok(!JSON.stringify(out).includes(ids.a))
  assert.equal((await run(A.operator, 'change_look', { corners: 'round' })).status, 403)
})

test('change_look: a card with before and after, the rest of the theme kept, and Undo', async () => {
  const was = await brand()
  const card = await cardFor('change_look', { colours: { primary: '#FFD400', text: '#1a1a1a' }, heading_font: 'lora', corners: 'round', page_width_px: 1200, side_space_phone: 'Very small', section_space_px: 90 })
  assert.equal(card.class, 'reversible')
  assert.deepEqual(card.before, ['Main colour: #630812', 'Font for headings: Inter', 'Corners: Soft', 'Widest a page gets: 1100 px', 'Space at the sides on a phone: The same size', 'Space above and below each section: 72 px'])
  assert.deepEqual(card.after, ['Main colour: #ffd400', 'Font for headings: Lora', 'Corners: Round', 'Widest a page gets: 1200 px', 'Space at the sides on a phone: Very small, 16 px', 'Space above and below each section: 90 px'])
  assert.equal(card.warningTitle, 'Hard to read')
  assert.match(card.warnings[0], /^Main colour: The white words on buttons/)
  assert.match(card.lines.at(-1), /when you publish.*Guest emails/)
  assert.deepEqual((await brand()).theme, was.theme, 'nothing saved before Confirm')

  const done = await confirm(card)
  assert.equal(done.status, 'done', JSON.stringify(done))
  const now = await brand()
  assert.equal(now.theme.colors.primary, '#ffd400')
  assert.equal(now.primary_colour, '#ffd400', 'the older column follows')
  assert.deepEqual(now.theme.logo, { height_px: 60 })
  assert.equal(now.theme.spacing.gap_px, 30)
  assert.equal(now.theme.spacing.container_max_px, 1200)
  assert.equal(now.theme.spacing.boxed_step_mobile, 1)
  assert.equal(await undo(card), 'undone')
  const back = await brand()
  assert.deepEqual([back.theme, back.primary_colour, back.font_family], [was.theme, was.primary_colour, was.font_family])
})

test('change_look: a ready-made look to start from; what is there already, an unknown font and a wrong colour are refused', async () => {
  const card = await run(A.owner, 'change_look', { start_from: 'fresh-greens', colours: { accent: '#123456' } }, 'describe')
  assert.ok(card.lines.includes('Starting from: Fresh greens'))
  assert.ok(card.after.includes('Accent: #123456') && card.after.includes('Font for headings: Lora'))
  const none = await run(A.owner, 'change_look', { colours: { primary: '#630812' } })
  assert.equal(none.status, 422)
  assert.match(none.error, /already/)
  assert.match((await run(A.owner, 'change_look', {})).error, /^Say what to change/)
  const font = await run(A.owner, 'change_look', { text_font: 'Comic Sans' })
  assert.match(font.error, /isn't a font you can use.*Lora/)
  assert.ok((await run(A.owner, 'change_look', { colours: { primary: 'red' } })).error)
  assert.ok((await run(A.owner, 'change_look', { page_width_px: 5000 })).error)
  // The group's own font.
  await sql`INSERT INTO brand_fonts (tenant_id, family, weight, style, format, url, storage_key, bytes, filename, licence_by)
    VALUES (${ids.a}, 'Acme Sans', 400, 'normal', 'woff2', '/uploads/a/acme.woff2', 'a/acme.woff2', 10, 'acme.woff2', 'Owner')`
  assert.deepEqual((await run(A.owner, 'change_look', { accent_font: 'acme sans' }, 'describe')).after, ['Accent font: Acme Sans'])
})

test('Undo refuses once the look was changed again', async () => {
  const card = await cardFor('change_look', { text_size_px: 18 })
  await confirm(card)
  await ok(owner.patch('/api/website/brand-defaults', { theme: { ...(await brand()).theme, radii: { sm_px: 1 } } }))
  assert.match(await undo(card), /changed again since/)
  assert.equal((await brand()).theme.typography.base_size_px, 18)
})

test('Confirm does what the card showed, or nothing', async () => {
  const card = await cardFor('change_look', { text_size_px: 20 })
  await ok(owner.patch('/api/website/brand-defaults', { theme: { ...(await brand()).theme, typography: { base_size_px: 15 } } }))
  const done = await confirm(card)
  assert.equal(done.status, 'failed')
  assert.match(done.error, /The look changed since this card was made/)
  assert.equal((await brand()).theme.typography.base_size_px, 15)
})

test('change_brand: the name at once, a logo attached in the chat into the Media library, and Undo', async () => {
  const [{ id: file }] = await sql`INSERT INTO ai_attachments (tenant_id, user_sub, kind, media_type, filename, bytes, data)
    VALUES (${ids.a}, ${A.owner}, 'image', 'image/png', 'new-logo.png', ${PNG.length}, ${PNG}) RETURNING id`
  const card = await cardFor('change_brand', { name: 'Two Thai', logo: { attached: 'new-logo' }, tagline: '' }, [file])
  assert.deepEqual(card.before, ['Brand name: One Thai', 'Tagline: Street food', 'Logo: None'])
  assert.deepEqual(card.after, ['Brand name: Two Thai', 'Tagline: None', 'Logo: new-logo.png (attached here)'])
  assert.match(card.lines.at(-1), /new name straight away.*rest when you publish.*emails use the logo/)
  assert.equal((await media('new-logo.png')).length, 0, 'not stored before Confirm')
  const done = await confirm(card)
  assert.equal(done.status, 'done', JSON.stringify(done))
  const [item] = await media('new-logo.png')
  assert.equal(item.mimetype, 'image/png')
  const now = await brand()
  assert.deepEqual([now.brand_name, now.tagline, now.logo_url], ['Two Thai', null, item.url])
  assert.equal((await run(A.owner, 'brand_look', {})).logo, 'new-logo.png')
  assert.equal(await undo(card), 'undone')
  const back = await brand()
  assert.deepEqual([back.brand_name, back.tagline, back.logo_url], ['One Thai', 'Street food', null])
  // The same picture again: the one already in the library, not a second copy.
  const [{ id: again }] = await sql`INSERT INTO ai_attachments (tenant_id, user_sub, kind, media_type, filename, bytes, data)
    VALUES (${ids.a}, ${A.owner}, 'image', 'image/png', 'new-logo.png', ${PNG.length}, ${PNG}) RETURNING id`
  await confirm(await cardFor('change_brand', { browser_icon: { attached: 'new-logo.png' } }, [again]))
  assert.equal((await media('new-logo.png')).length, 1)
  assert.equal((await brand()).favicon_url, item.url)
})

test('change_brand: a Media library picture by name, never another group\'s; attaching is for Pepper\'s own chat', async () => {
  const out = await run(A.owner, 'change_brand', { logo: { media: 'round-logo' } })
  assert.equal(out.error, undefined, out.error)
  assert.equal((await brand()).logo_url, '/uploads/a/round-logo.png')
  assert.match((await run(A.owner, 'change_brand', { logo: { media: 'round-logo' } })).error, /already/)
  assert.equal((await run(A.owner, 'change_brand', { logo: { media: 'b-logo' } })).status, 404)
  assert.match((await run(A.owner, 'change_brand', { logo: { attached: 'x' } })).error, /own chat/)
  assert.ok((await run(A.owner, 'change_brand', { logo: { media: 'round-logo', remove: true } })).error, 'one of the three')
  assert.equal((await run(A.owner, 'change_brand', { logo: { remove: true } })).error, undefined)
  assert.equal((await brand()).logo_url, null)
  // No name of its own: the account's is used.
  const card = await run(A.owner, 'change_brand', { name: ' ' }, 'describe')
  assert.match(card.after[0], /^Brand name: None of its own: .+ is used$/)
})

test('set_own_look: a copy of the group\'s, changed apart from it, and back; Undo both ways', async () => {
  const early = await run(A.owner, 'change_look', { venue: 'North', corners: 'round' })
  assert.equal(early.status, 409)
  assert.match(early.error, /set_own_look/)
  const give = await cardFor('set_own_look', { venue: 'North', own_look: true })
  assert.equal((await confirm(give)).status, 'done')
  const site = await brand()
  const pick = row => Object.fromEntries(BRAND_OVERRIDE_FIELDS.map(k => [k, row[k] ?? null]))
  assert.deepEqual(pick(await config(North)), pick(ownLookCopy(site)))
  assert.equal((await run(A.owner, 'set_own_look', { venue: 'North', own_look: true })).status, 409, 'already')
  assert.deepEqual((await run(A.owner, 'brand_look', {})).venues_with_their_own_look, ['North'])

  const look = await cardFor('change_look', { venue: 'North', colours: { primary: '#003366' } })
  assert.equal(look.lines[0], 'For: North\'s own look')
  await confirm(look)
  assert.equal((await config(North)).theme.colors.primary, '#003366')
  assert.deepEqual((await brand()).theme, site.theme, 'the group\'s is untouched')
  assert.match((await run(A.owner, 'change_look', { corners: 'square' }, 'describe')).lines[0], /not North: a look of their own/)
  assert.equal((await run(A.owner, 'brand_look', { venue: 'North' })).look['Main colour'], '#003366')
  assert.match(await undo(give), /changed again since/)

  await ok(owner.patch('/api/website/config?venue_id=' + North, { site_name: 'North Thai' }))
  const stop = await cardFor('set_own_look', { venue: 'North', own_look: false })
  assert.match(stop.lines.at(-1), /North Thai/)
  await confirm(stop)
  assert.equal((await config(North)).use_brand_override, false)
  assert.match(await undo(look), /went back to the group's brand since/)
  assert.equal(await undo(stop), 'undone')
  const back = await config(North)
  assert.deepEqual([back.use_brand_override, back.theme.colors.primary], [true, '#003366'])
  // Given again: a fresh copy, and Undo brings the earlier look's values back.
  await run(A.owner, 'set_own_look', { venue: 'North', own_look: false })
  const again = await cardFor('set_own_look', { venue: 'North', own_look: true })
  await confirm(again)
  assert.equal((await config(North)).theme.colors.primary, site.theme.colors.primary)
  assert.equal(await undo(again), 'undone')
  const after = await config(North)
  assert.deepEqual([after.use_brand_override, after.theme.colors.primary], [false, '#003366'])
})

test('a login limited to certain venues reads the brand and is refused a change before any card', async () => {
  await ok(owner.put(`/api/team/${designerId}/venues`, { venue_ids: null, stock: {} }))
  let r = await chat(designer, 'change_look', { corners: 'square' })
  assert.ok(r.items.some(i => i.type === 'action' && i.status === 'pending'), 'with every venue: a card')
  await ok(owner.put(`/api/team/${designerId}/venues`, { venue_ids: [North], stock: {} }))
  // What the model was told last.
  const told = () => claude.requests.at(-1).body.messages.at(-1).content.map(b => JSON.stringify(b.content ?? b.text)).join(' ')
  await chat(designer, 'brand_look', {})
  assert.match(told(), /One Thai/)
  for (const [tool, input] of [['change_look', { corners: 'square' }], ['change_brand', { name: 'X' }], ['set_own_look', { venue: 'North', own_look: true }]]) {
    r = await chat(designer, tool, input)
    assert.ok(!r.items.some(i => i.type === 'action'), tool)
    assert.match(told(), /don't have permission to change Website/, tool + ': ' + told())
  }
})

test('another group\'s owner sees and changes only their own brand; one venue has one look', async () => {
  const was = await brand()
  const out = await run(B.owner, 'change_look', { colours: { primary: '#0a0a0a' } }, 'run', ids.b)
  assert.equal(out.error, undefined, out.error)
  assert.deepEqual((await brand()).theme, was.theme)
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM venues WHERE tenant_id = ${ids.b} AND is_active`
  if (n === 0) await ok(as(B.owner, ids.b).post('/api/venues', { name: 'Only', slug: 'br-only', timezone: 'Europe/London' }))
  if (n < 2) {
    const [v] = await sql`SELECT name FROM venues WHERE tenant_id = ${ids.b}`
    assert.equal((await run(B.owner, 'set_own_look', { venue: v.name, own_look: true }, 'run', ids.b)).status, 422)
    // Naming the only venue is the group's brand.
    assert.equal((await run(B.owner, 'change_look', { venue: v.name, corners: 'square' }, 'run', ids.b)).brand, 'The group\'s brand')
  }
  assert.equal((await run(B.owner, 'brand_look', { venue: 'North' }, 'run', ids.b)).status, 404)
})
