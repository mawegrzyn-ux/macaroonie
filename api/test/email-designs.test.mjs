// Guest email designs through the API (the email designer's spec 5.2, 5.3
// and 7.2): who may read and save, every refusal of 2.3 as a 422 through
// PUT /designs and POST /preview, the sanitiser on save, other tenants' ids,
// the booking sender picking the venue's design, then the group's, then the
// built-in (SendGrid stand-in), the look, test sends and their hourly limit,
// /send-test, and mailVenue().
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'

const { as, ok, sql, closeApp, getApp } = await import('./support/app.mjs')
const { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } = await import('../src/middleware/auth.js')
const { default: sharp } = await import('sharp')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')
const { processEmailJob } = await import('../src/jobs/emailWorker.js')
const { mailVenue, mailFrom } = await import('../src/services/guestEmails.js')
const { withTenant } = await import('../src/config/db.js')
const { env } = await import('../src/config/env.js')
const { KINDS } = await import('../../shared/emails/index.js')
const { newBlock, richText, kindFields } = await import('../../shared/emailDesign.js')

const realFetch = globalThis.fetch
const sent = []
let ids, owner, bOwner, soho, leeds, table

const b = (type, data = {}) => newBlock(type, data)
const design = (...blocks) => ({ v: 1, blocks })
const GOOD = () => design(b('heading', { text: 'Hello {guest_name}' }), b('details'), b('button', { label: 'Manage', link: '{manage_link}' }))
const draft = (over = {}) => ({ venue_id: soho, kind: 'booking.confirmation', subject: 'Booked at {venue_name}', preheader: '', design: GOOD(), ...over })
const raw = text => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })

// A group-only kind (no PR 1 kind is one): one design for every location,
// a subject that may hold only {brand}, and a details block it can't do without.
const GROUP_KIND = {
  id: 'test.group_only', area: 'test', label: 'Group test', venue: false,
  fields: kindFields([{ key: 'code', label: 'Code', type: 'text', example: 'ABC123', group: 'Gift' }], { venue: false }),
  subject_fields: ['brand'], recommends: [], details: 'required', detail_options: [],
  builtIn: { subject: 'From {brand}', preheader: '', design: design(b('heading', { text: 'Your code {code}' }), b('details')) },
  sample: { fields: { code: 'ABC123' }, details: [{ type: 'card', label: 'Code', value: 'ABC123' }] },
}

async function booking(over = {}) {
  const startsAt = new Date(Date.now() + 3 * 86400000)
  const [row] = await sql`
    INSERT INTO bookings (tenant_id, venue_id, table_id, starts_at, ends_at, covers, guest_name, guest_email, status)
    VALUES (${ids.a}, ${soho}, ${table}, ${startsAt}, ${new Date(startsAt.getTime() + 5400000)}, 2,
            ${over.guest_name ?? '<b>Bob</b>'}, ${'guest_email' in over ? over.guest_email : 'bob@guest.test'}, 'confirmed')
    RETURNING id`
  return row.id
}
const send = async (id, type = 'confirmation') => {
  const n = sent.length
  const res = await processEmailJob({ data: { bookingId: id, tenantId: ids.a, venueId: soho, type }, log: () => {} })
  assert.equal(sent.length, n + 1, 'one email sent')
  assert.equal(res.provider, 'sendgrid')
  return sent.at(-1)
}
const htmlOf = mail => mail.content.find(c => c.type === 'text/html').value
const textOf = mail => mail.content.find(c => c.type === 'text/plain').value
const errorCodes = res => (res.json?.problems || []).filter(p => p.level === 'error').map(p => p.code)

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  bOwner = as(B.owner, ids.b)
  soho = (await ok(owner.post('/api/venues', { name: 'Soho', slug: 'soho-em', timezone: 'Europe/London', currency: 'GBP' }), 'venue')).id
  leeds = (await ok(owner.post('/api/venues', { name: 'Leeds', slug: 'leeds-em', timezone: 'Europe/London', currency: 'GBP' }), 'venue')).id
  table = (await ok(owner.post(`/api/venues/${soho}/tables`, { label: 'T1', min_covers: 1, max_covers: 4 }), 'table')).id
  // Soho's emails go through SendGrid, a stand-in: nothing leaves this process.
  await ok(owner.post(`/api/email-templates/settings/${soho}`, { email_provider: 'sendgrid', provider_api_key: 'SG.em-test', from_name: 'Zqe Soho', from_email: 'hello@zqe.example' }))
  globalThis.fetch = async (url, opts) => {
    if (String(url).startsWith('https://api.sendgrid.com/')) {
      const body = JSON.parse(opts.body)
      sent.push({ to: body.personalizations[0].to[0].email, subject: body.subject, from: body.from, content: body.content })
      return new Response('', { status: 202, headers: { 'x-message-id': 'sg' + sent.length } })
    }
    return realFetch(url, opts)
  }
  KINDS[GROUP_KIND.id] = GROUP_KIND
})
after(async () => {
  delete KINDS[GROUP_KIND.id]
  globalThis.fetch = realFetch
  await closeApp()
})

test('View reads and previews; saving, the look, resets and test sends need Manage; no access, nothing', async () => {
  const roles = await ok(owner.get('/api/access/roles'))
  const opRole = roles.find(r => r.key === 'operator')
  await ok(owner.patch('/api/access/roles/' + opRole.id, { permissions: { ...opRole.permissions, email_templates: 'view' } }))
  const op = as(A.operator, ids.a)

  const ctx = await ok(op.get('/api/email-templates/context?venue_id=' + soho))
  assert.equal(ctx.venue_id, soho)
  assert.equal(ctx.brand.origin.startsWith('https://'), true)
  assert.deepEqual(ctx.designs, [])
  assert.equal(ctx.look, null)
  const prev = await ok(op.post('/api/email-templates/preview', { ...draft(), scheme: 'light' }))
  assert.equal(prev.subject, 'Booked at Soho', 'the picked venue\'s name in the sample')
  assert.ok(prev.html.startsWith('<!doctype html>') && prev.text.includes('Hello John Smith'))
  assert.ok(prev.bytes > 0)

  assert.equal((await op.put('/api/email-templates/designs', draft())).status, 403)
  assert.equal((await op.put('/api/email-templates/look', { look: { v: 1, header: [], footer: [] } })).status, 403)
  assert.equal((await op.delete('/api/email-templates/look')).status, 403)
  assert.equal((await op.delete('/api/email-templates/designs/00000000-0000-0000-0000-000000000000')).status, 403)
  assert.equal((await op.post('/api/email-templates/test', { ...draft(), to: 'x@zqe.test' })).status, 403)
  assert.equal((await op.post('/api/email-templates/send-test', { venue_id: soho, type: 'confirmation', to: 'x@zqe.test' })).status, 403)

  const viewer = as(A.viewer, ids.a)
  assert.equal((await viewer.get('/api/email-templates/context')).status, 403)
  assert.equal((await viewer.post('/api/email-templates/preview', draft())).status, 403)
})

// One PNG into the tenant's Media library as the designer's picture boxes send it.
async function upload(sub, name) {
  const data = await sharp({ create: { width: 60, height: 40, channels: 3, background: '#a03050' } }).png().toBuffer()
  const boundary = '----email' + Math.random().toString(16).slice(2)
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: image/png\r\n\r\n`),
    data, Buffer.from(`\r\n--${boundary}--\r\n`),
  ])
  const res = await (await getApp()).inject({
    method: 'POST', url: '/api/media/items/upload?scope=emails', payload,
    headers: { authorization: 'Bearer test:' + sub, 'x-tenant-id': ids.a, 'content-type': `multipart/form-data; boundary=${boundary}`, [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET },
  })
  return { status: res.statusCode, json: res.json() }
}

test('the designer\'s pictures: Guest emails Manage uploads to the Media library, View can\'t', async () => {
  const none = { website: 'none', menus: 'none', screens: 'none', pos_setup: 'none', vouchers: 'none' }
  for (const [key, level] of [['email_maker', 'manage'], ['email_looker', 'view']]) {
    const role = await ok(owner.post('/api/access/roles', { key, label: 'Zqe ' + key, permissions: { ...none, email_templates: level } }), key)
    await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id)
              VALUES (${ids.a}, ${'a-' + key + '@test.local'}, 'operator', ${'a-' + key}, ${role.id})`
  }
  const made = await upload('a-email_maker', 'email-logo.png')
  assert.equal(made.status, 201, JSON.stringify(made.json))
  const refused = await upload('a-email_looker', 'nope.png')
  assert.equal(refused.status, 403, 'Guest emails view can\'t upload')
  // And the picture goes on a design.
  const saved = await ok(as('a-email_maker', ids.a).put('/api/email-templates/designs',
    draft({ design: design(...GOOD().blocks, b('image', { src: made.json.url, alt: 'Logo' })) })))
  assert.equal(saved.design.blocks.at(-1).data.src, made.json.url)
  await sql`DELETE FROM email_templates WHERE tenant_id = ${ids.a}`
})

test('every refusal of 2.3 is a 422 with its problem, through PUT /designs and POST /preview; warnings save', async () => {
  const heading = text => design(b('heading', { text }), b('button', { label: 'Manage', link: '{manage_link}' }))
  const withBlock = blk => design(blk, b('button', { label: 'Manage', link: '{manage_link}' }))
  const cases = [
    ['a field that isn\'t the kind\'s', { design: heading('Hi {gest_name}') }, 'field'],
    ['a brace on its own', { design: heading('Hi { there') }, 'brace'],
    ['a link field where words go', { design: heading('Go to {manage_link}') }, 'field_type'],
    ['a words field as a link', { design: withBlock(b('button', { label: 'Go', link: '{guest_name}' })) }, 'field_type'],
    ['a {key} typed as words in a text', { design: withBlock(b('text', { doc: raw('Hi {guest_name}') })) }, 'field'],
    ['an unknown field in a text', { design: withBlock(b('text', { doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'field', attrs: { key: 'gest_name' } }] }] } })) }, 'field'],
    ['a link we can\'t send', { design: withBlock(b('button', { label: 'Go', link: 'javascript:alert(1)' })) }, 'link'],
    ['a picture not https', { design: withBlock(b('image', { src: 'http://cdn.test/a.png', alt: 'A' })) }, 'image'],
    ['an SVG picture', { design: withBlock(b('image', { src: 'https://cdn.test/a.svg', alt: 'A' })) }, 'image_type'],
    ['another tenant\'s upload', { design: withBlock(b('image', { src: `/uploads/${'@'}/a.png`.replace('@', 'B_TENANT'), alt: 'A' })) }, 'image'],
    ['an empty subject', { subject: '  ' }, 'subject_empty'],
    ['a field in the subject the kind doesn\'t allow', { venue_id: null, kind: GROUP_KIND.id, subject: 'Your code {code}', design: design(b('details')) }, 'subject_field'],
    ['a details-required kind without its details', { venue_id: null, kind: GROUP_KIND.id, subject: 'From {brand}', design: design(b('heading', { text: 'Hi' })) }, 'details_missing'],
    ['two details blocks', { design: design(b('details'), b('details')) }, 'details_twice'],
    ['a section in a column', { design: design(b('columns', { columns: [{ blocks: [b('columns')] }] })) }, 'placement'],
    ['a type a column doesn\'t take', { design: design(b('columns', { columns: [{ blocks: [b('details')] }] })) }, 'placement'],
    ['a block the designer doesn\'t know', { design: design({ id: 'zz1', type: 'video', data: {} }) }, 'type'],
    ['past the block limit, counting sections', { design: design(b('columns', { columns: [{ blocks: Array.from({ length: 20 }, () => b('spacer')) }, { blocks: Array.from({ length: 20 }, () => b('spacer')) }] })) }, 'limit'],
    ['a heading past its limit', { design: heading('x'.repeat(201)) }, 'limit'],
    ['v not 1', { design: { ...GOOD(), v: 2 } }, 'version'],
    ['an unknown kind', { kind: 'booking.nothing' }, 'kind'],
    ['a group-only kind with a venue', { kind: GROUP_KIND.id, subject: 'From {brand}', design: design(b('details')) }, 'venue'],
  ]
  const before = (await sql`SELECT count(*)::int AS n FROM email_templates WHERE tenant_id = ${ids.a}`)[0].n
  for (const [what, over, code] of cases) {
    const body = JSON.parse(JSON.stringify(draft(over)).replace('B_TENANT', ids.b))
    for (const [method, url, extra] of [['put', '/api/email-templates/designs', {}], ['post', '/api/email-templates/preview', { scheme: 'light' }]]) {
      const res = await owner[method](url, { ...body, ...extra })
      assert.equal(res.status, 422, what + ' (' + url + '): ' + res.status + ' ' + res.body.slice(0, 200))
      assert.ok(errorCodes(res).includes(code), what + ': ' + JSON.stringify(res.json.problems))
      assert.ok(res.json.problems.every(p => p.message && p.where), 'each problem says what and where')
    }
  }
  assert.equal((await sql`SELECT count(*)::int AS n FROM email_templates WHERE tenant_id = ${ids.a}`)[0].n, before, 'nothing saved')

  // Warnings don't refuse: no manage link, a picture without words. The
  // tenant's own upload is fine.
  const warned = await ok(owner.put('/api/email-templates/designs', draft({
    venue_id: leeds,
    design: design(b('heading', { text: 'Hi' }), b('image', { src: `/uploads/${ids.a}/pic.png`, alt: '' })),
  })))
  const codes = warned.problems.map(p => p.level + ':' + p.code)
  assert.ok(codes.includes('warning:recommends') && codes.includes('warning:alt'), codes.join())
  assert.equal(warned.kind, 'booking.confirmation')
  assert.equal(warned.venue_id, leeds)
  assert.equal(warned.updated_by, A.owner + '@test.local')
  await ok(owner.delete('/api/email-templates/designs/' + warned.id))

  // A body past the shapes is a 400.
  assert.equal((await owner.put('/api/email-templates/designs', draft({ subject: 'x'.repeat(201) }))).status, 400)
  assert.equal((await owner.put('/api/email-templates/designs', draft({ design: { v: 1, blocks: Array.from({ length: 41 }, () => b('spacer')) } }))).status, 400)
})

test('a forged script node or onclick is stored without it; a group-only kind saves for All locations only', async () => {
  const forged = {
    v: 1,
    blocks: [
      { id: 'fa1', type: 'heading', onclick: 'evil()', data: { text: 'Hi {guest_name}', onclick: 'evil()', style: 'x' } },
      {
        id: 'fa2', type: 'text', data: {
          doc: {
            type: 'doc', content: [
              { type: 'script', content: [{ type: 'text', text: 'alert(1)' }] },
              {
                type: 'paragraph', attrs: { onclick: 'evil()' },
                content: [
                  { type: 'text', text: 'Menu', marks: [{ type: 'link', attrs: { href: 'https://thai.test/menu', onclick: 'evil()' } }] },
                  // A mark that isn't allowed takes its words with it.
                  { type: 'text', text: 'Zqe forged', marks: [{ type: 'script' }] },
                ],
              },
            ],
          },
        },
      },
      { id: 'fa3', type: 'button', data: { label: 'Manage', link: '{manage_link}', onmouseover: 'evil()' } },
    ],
  }
  const saved = await ok(owner.put('/api/email-templates/designs', draft({ design: forged })))
  const [row] = await sql`SELECT design::text AS d FROM email_templates WHERE id = ${saved.id}`
  assert.ok(!/script|onclick|onmouseover|evil/i.test(row.d), row.d)
  assert.ok(row.d.includes('https://thai.test/menu'), 'the link kept')
  assert.ok(!row.d.includes('Zqe forged'))
  await ok(owner.delete('/api/email-templates/designs/' + saved.id))

  const group = await ok(owner.put('/api/email-templates/designs', draft({ venue_id: null, kind: GROUP_KIND.id, subject: 'From {brand}', design: GROUP_KIND.builtIn.design })))
  assert.equal(group.venue_id, null)
  const prev = await ok(owner.post('/api/email-templates/preview', draft({ venue_id: null, kind: GROUP_KIND.id, subject: 'From {brand}', design: GROUP_KIND.builtIn.design, scheme: 'dark' })))
  assert.ok(prev.html.includes('Your code ABC123'))
  await ok(owner.delete('/api/email-templates/designs/' + group.id))
})

test('another tenant\'s venue and design ids are 404s, and change nothing', async () => {
  const mine = await ok(owner.put('/api/email-templates/designs', draft({ design: design(b('heading', { text: 'Zqe mine' })) })))
  const bVenue = (await ok(bOwner.post('/api/venues', { name: 'Away', slug: 'away-em', timezone: 'Europe/London' }))).id

  assert.equal((await bOwner.get('/api/email-templates/context?venue_id=' + soho)).status, 404)
  assert.equal((await bOwner.put('/api/email-templates/designs', draft())).status, 404)
  assert.equal((await bOwner.post('/api/email-templates/preview', draft())).status, 404)
  assert.equal((await bOwner.post('/api/email-templates/test', { ...draft(), to: 'x@zqe.test' })).status, 404)
  assert.equal((await bOwner.post('/api/email-templates/send-test', { venue_id: soho, type: 'confirmation', to: 'x@zqe.test' })).status, 404)
  assert.equal((await bOwner.delete('/api/email-templates/designs/' + mine.id)).status, 404)
  assert.equal((await owner.put('/api/email-templates/designs', draft({ venue_id: bVenue }))).status, 404, 'A can\'t use B\'s venue either')
  assert.equal((await owner.delete('/api/email-templates/designs/not-an-id')).status, 404)
  assert.equal((await owner.get('/api/email-templates/context?venue_id=00000000-0000-0000-0000-000000000000')).status, 404)

  const [still] = await sql`SELECT design->'blocks'->0->'data'->>'text' AS t FROM email_templates WHERE id = ${mine.id}`
  assert.equal(still.t, 'Zqe mine')
  assert.equal((await sql`SELECT count(*)::int AS n FROM email_templates WHERE tenant_id = ${ids.b}`)[0].n, 0)
  // B sees none of A's designs.
  const bCtx = await ok(bOwner.get('/api/email-templates/context'))
  assert.deepEqual(bCtx.designs, [])
  await ok(owner.delete('/api/email-templates/designs/' + mine.id))
})

test('the booking sender: the venue\'s design, else the group\'s, else the built-in; reset falls back; the look everywhere', async () => {
  await sql`DELETE FROM email_templates WHERE tenant_id = ${ids.a}`
  const id = await booking()

  // The built-in: the old words, the guest's name escaped in HTML and as typed in the text.
  let mail = await send(id)
  assert.equal(mail.to, 'bob@guest.test')
  assert.deepEqual(mail.from, { email: 'hello@zqe.example', name: 'Zqe Soho' })
  assert.deepEqual(mail.content.map(c => c.type), ['text/plain', 'text/html'], 'text/plain first')
  assert.equal(mail.subject, 'Booking confirmed at Soho')
  assert.ok(htmlOf(mail).includes('You&#39;re booked, &lt;b&gt;Bob&lt;/b&gt;!') || htmlOf(mail).includes('You\'re booked, &lt;b&gt;Bob&lt;/b&gt;!'), 'escaped in HTML')
  assert.ok(!htmlOf(mail).includes('<b>Bob</b>'))
  assert.ok(textOf(mail).includes('You\'re booked, <b>Bob</b>!'), 'as typed in the text')
  assert.ok(/\/manage\/[0-9a-f-]{36}/.test(textOf(mail)), 'the manage link')

  // The group's design.
  const group = await ok(owner.put('/api/email-templates/designs', draft({
    venue_id: null, subject: 'Fish & Chips at {venue_name}', preheader: 'For {guest_name}',
    design: design(b('heading', { text: 'Zqe group heading for {guest_name}' }), b('details'), b('button', { label: 'Manage', link: '{manage_link}' })),
  })))
  mail = await send(id)
  assert.equal(mail.subject, 'Fish & Chips at Soho', 'the subject unescaped')
  assert.ok(htmlOf(mail).includes('Zqe group heading for &lt;b&gt;Bob&lt;/b&gt;'))
  assert.ok(textOf(mail).includes('Zqe group heading for <b>Bob</b>'))

  // Soho's own design wins.
  const own = await ok(owner.put('/api/email-templates/designs', draft({
    design: design(b('heading', { text: 'Zqe Soho heading' }), b('button', { label: 'Manage', link: '{manage_link}' })),
  })))
  mail = await send(id)
  assert.ok(htmlOf(mail).includes('Zqe Soho heading') && !htmlOf(mail).includes('Zqe group heading'))
  assert.equal(mail.subject, 'Booked at Soho')

  // The context lists both rows, the group's first.
  const ctx = await ok(owner.get('/api/email-templates/context?venue_id=' + soho))
  assert.deepEqual(ctx.designs.map(d => d.venue_id), [null, soho])

  // The look applies to every kind: on, then off again.
  const look = await ok(owner.put('/api/email-templates/look', {
    look: { v: 1, header: [b('heading', { text: 'Zqe look top' })], footer: [b('footer', { doc: richText('Zqe look foot at {venue_name}') })] },
  }))
  assert.equal(look.updated_by, A.owner + '@test.local')
  mail = await send(id)
  assert.ok(htmlOf(mail).includes('Zqe look top') && htmlOf(mail).includes('Zqe look foot at Soho'))
  mail = await send(id, 'modification')
  assert.ok(htmlOf(mail).includes('Zqe look top') && textOf(mail).includes('Zqe look foot at Soho'), 'another kind too')
  const prev = await ok(owner.post('/api/email-templates/preview', draft({ scheme: 'light' })))
  assert.ok(prev.html.includes('Zqe look top'), 'the saved look in the preview')
  const drafted = await ok(owner.post('/api/email-templates/preview', draft({ scheme: 'light', look: { v: 1, header: [b('heading', { text: 'Zqe draft look' })], footer: [] } })))
  assert.ok(drafted.html.includes('Zqe draft look') && !drafted.html.includes('Zqe look top'), 'a draft look in the preview')
  assert.equal((await owner.put('/api/email-templates/look', { look: { v: 1, header: [b('details')], footer: [] } })).status, 422, 'details can\'t go in the look')
  await ok(owner.delete('/api/email-templates/look'))
  mail = await send(id)
  assert.ok(!htmlOf(mail).includes('Zqe look'))

  // Reset: Soho falls back to the group's, the group's to the built-in.
  await ok(owner.delete('/api/email-templates/designs/' + own.id))
  assert.ok(htmlOf(await send(id)).includes('Zqe group heading'))
  await ok(owner.delete('/api/email-templates/designs/' + group.id))
  assert.equal((await send(id)).subject, 'Booking confirmed at Soho')
  assert.equal((await owner.delete('/api/email-templates/designs/' + group.id)).status, 404, 'gone')

  // email_log keeps today's values.
  const logged = await sql`SELECT template_type, status FROM email_log WHERE booking_id = ${id} ORDER BY created_at`
  assert.ok(logged.length >= 8)
  assert.deepEqual([...new Set(logged.map(r => r.template_type))].sort(), ['confirmation', 'modification'])
  assert.ok(logged.every(r => r.status === 'sent'))

  // A booking with no email still sends nothing.
  const none = await booking({ guest_email: null })
  const n = sent.length
  assert.deepEqual(await processEmailJob({ data: { bookingId: none, tenantId: ids.a, venueId: soho, type: 'confirmation' }, log: () => {} }), { status: 'skipped', reason: 'no_email' })
  assert.equal(sent.length, n)
})

test('POST /test sends the draft as it is, refuses one with errors, and the 21st in an hour is a 429', async () => {
  const n = sent.length
  const res = await ok(owner.post('/api/email-templates/test', { ...draft({ subject: 'Draft for {guest_name}', design: design(b('heading', { text: 'Zqe draft heading' }), b('button', { label: 'Manage', link: '{manage_link}' })) }), to: 'tester@zqe.test' }))
  assert.equal(res.ok, true)
  assert.equal(res.subject, '[TEST] Draft for John Smith')
  assert.equal(sent.length, n + 1)
  const mail = sent.at(-1)
  assert.equal(mail.to, 'tester@zqe.test')
  assert.equal(mail.from.name, 'Zqe Soho', 'Soho\'s sender')
  assert.ok(htmlOf(mail).includes('Zqe draft heading'))
  assert.equal((await sql`SELECT count(*)::int AS n FROM email_templates WHERE tenant_id = ${ids.a}`)[0].n, 0, 'nothing saved')
  const [log] = await sql`SELECT template_type, status, booking_id FROM email_log WHERE tenant_id = ${ids.a} AND recipient = 'tester@zqe.test'`
  assert.deepEqual({ ...log }, { template_type: 'booking.confirmation_test', status: 'sent', booking_id: null })

  // All locations: the sender mailVenue() picks (Soho, the one with settings).
  await ok(owner.post('/api/email-templates/test', { ...draft({ venue_id: null }), to: 'tester@zqe.test' }))
  assert.equal(sent.at(-1).from.name, 'Zqe Soho')
  await ok(owner.post('/api/email-templates/test', { ...draft({ venue_id: null, kind: GROUP_KIND.id, subject: 'From {brand}', design: GROUP_KIND.builtIn.design }), to: 'tester@zqe.test' }))
  assert.ok(htmlOf(sent.at(-1)).includes('Your code ABC123'))

  const bad = await owner.post('/api/email-templates/test', { ...draft({ design: design(b('heading', { text: '{nope}' })) }), to: 'tester@zqe.test' })
  assert.equal(bad.status, 422)
  assert.ok(errorCodes(bad).includes('field'))
  assert.equal((await owner.post('/api/email-templates/test', { ...draft(), to: 'not an email' })).status, 400)

  // Up to 20 test emails in the tenant's last hour, counted from email_log.
  const [{ n: had }] = await sql`SELECT count(*)::int AS n FROM email_log WHERE tenant_id = ${ids.a} AND template_type LIKE '%\_test' AND created_at > now() - interval '1 hour'`
  assert.ok(had < 20)
  for (let i = had; i < 20; i++) {
    await sql`INSERT INTO email_log (tenant_id, template_type, recipient, subject, provider, status) VALUES (${ids.a}, 'booking.reminder_test', 'filler@zqe.test', 'Zqe filler', 'sendgrid', 'sent')`
  }
  const m = sent.length
  const limited = await owner.post('/api/email-templates/test', { ...draft(), to: 'tester@zqe.test' })
  assert.equal(limited.status, 429, limited.body)
  assert.equal(sent.length, m, 'nothing sent')
  assert.equal((await owner.post('/api/email-templates/send-test', { venue_id: soho, type: 'confirmation', to: 'tester@zqe.test' })).status, 200, '/send-test isn\'t limited')
  // Another tenant has its own count.
  const bVenue = (await sql`SELECT id FROM venues WHERE tenant_id = ${ids.b} LIMIT 1`)[0]?.id ?? null
  const bTest = await bOwner.post('/api/email-templates/test', { ...draft({ venue_id: bVenue }), to: 'b@zqe.test' })
  assert.notEqual(bTest.status, 429)
  await sql`DELETE FROM email_log WHERE tenant_id = ${ids.a} AND subject = 'Zqe filler'`
})

test('POST /test sent 25 at once: 20 go and 5 are 429s, each sent one logged once', async () => {
  await sql`DELETE FROM email_log WHERE tenant_id = ${ids.a} AND template_type LIKE '%\_test'`
  const n = sent.length
  const res = await Promise.all(Array.from({ length: 25 }, (_, i) =>
    owner.post('/api/email-templates/test', { ...draft(), to: `burst${i}@zqe.test` })))
  const codes = res.map(r => r.status).sort()
  assert.deepEqual(codes, [...Array(20).fill(200), ...Array(5).fill(429)], codes.join(','))
  assert.equal(sent.length, n + 20, 'twenty sent')
  const rows = await sql`SELECT status, count(*)::int AS n FROM email_log WHERE tenant_id = ${ids.a} AND recipient LIKE 'burst%' GROUP BY status`
  assert.deepEqual(rows.map(r => ({ ...r })), [{ status: 'sent', n: 20 }], 'one row each, none left queued')
  await sql`DELETE FROM email_log WHERE tenant_id = ${ids.a} AND template_type LIKE '%\_test'`

  // A send the provider refuses: its row is marked failed, with the subject as drawn.
  const stub = globalThis.fetch
  globalThis.fetch = async (url, opts) => (String(url).startsWith('https://api.sendgrid.com/')
    ? new Response('{"errors":[{"message":"Zqe refused"}]}', { status: 400 }) : stub(url, opts))
  let failed
  try { failed = await owner.post('/api/email-templates/test', { ...draft(), to: 'fails@zqe.test' }) } finally { globalThis.fetch = stub }
  assert.equal(failed.status, 422, failed.body)
  const [row] = await sql`SELECT status, subject, error FROM email_log WHERE tenant_id = ${ids.a} AND recipient = 'fails@zqe.test'`
  assert.equal(row.status, 'failed')
  assert.equal(row.subject, '[TEST] Booked at Soho')
  assert.ok(row.error)
  await sql`DELETE FROM email_log WHERE tenant_id = ${ids.a} AND template_type LIKE '%\_test'`
})

test('POST /send-test still sends the saved booking design with sample fields', async () => {
  await ok(owner.put('/api/email-templates/designs', draft({ design: design(b('heading', { text: 'Zqe saved {guest_name}' }), b('button', { label: 'Manage', link: '{manage_link}' })) })))
  const res = await ok(owner.post('/api/email-templates/send-test', { venue_id: soho, type: 'confirmation', to: 'widget@zqe.test' }))
  assert.equal(res.ok, true)
  assert.equal(res.subject, '[TEST] Booked at Soho')
  const mail = sent.at(-1)
  assert.equal(mail.to, 'widget@zqe.test')
  assert.ok(htmlOf(mail).includes('Zqe saved John Smith'))
  assert.ok(textOf(mail).includes(`${env.PUBLIC_SITE_SCHEME}://${env.PUBLIC_ROOT_DOMAIN}/manage/00000000-0000-0000-0000-000000000000`))
  const [log] = await sql`SELECT template_type FROM email_log WHERE recipient = 'widget@zqe.test'`
  assert.equal(log.template_type, 'confirmation_test')
  // A reminder: the built-in.
  const r = await ok(owner.post('/api/email-templates/send-test', { venue_id: soho, type: 'reminder', to: 'widget@zqe.test' }))
  assert.equal(r.subject, '[TEST] Reminder: your booking at Soho is coming up')
  assert.equal((await owner.post('/api/email-templates/send-test', { venue_id: soho, type: 'thanks', to: 'widget@zqe.test' })).status, 400)
  await sql`DELETE FROM email_templates WHERE tenant_id = ${ids.a}`
})

test('mailVenue(): venues that can send first, among them the given one, then the widget\'s, then the oldest; none: the platform\'s sender', async () => {
  const pick = venueId => withTenant(ids.b, tx => mailVenue(tx, ids.b, venueId))
  await sql`DELETE FROM venues WHERE tenant_id = ${ids.b}`
  assert.deepEqual(await pick(null), { venue: null, settings: null }, 'no venues')

  const first = (await ok(bOwner.post('/api/venues', { name: 'First', slug: 'first-em', timezone: 'Europe/London' }))).id
  const second = (await ok(bOwner.post('/api/venues', { name: 'Second', slug: 'second-em', timezone: 'Europe/London' }))).id
  const third = (await ok(bOwner.post('/api/venues', { name: 'Third', slug: 'third-em', timezone: 'Europe/London' }))).id
  let got = await pick(null)
  assert.deepEqual(got, { venue: { id: first, name: 'First' }, settings: null }, 'none can send: the oldest')
  const sender = mailFrom(got.settings, got.venue.name)
  assert.equal(sender.from.email, env.EMAIL_FROM, 'the platform\'s sender')
  assert.equal(sender.from.name, 'First')
  assert.equal((await pick(second)).venue.id, second, 'the given venue')

  await sql`
    INSERT INTO tenant_site (tenant_id, default_widget_venue_id) VALUES (${ids.b}, ${third})
    ON CONFLICT (tenant_id) DO UPDATE SET default_widget_venue_id = EXCLUDED.default_widget_venue_id`
  assert.equal((await pick(null)).venue.id, third, 'the widget\'s before the oldest')

  await ok(bOwner.post(`/api/email-templates/settings/${second}`, { email_provider: 'smtp', from_name: 'Zqe Second', from_email: 'second@zqe.example' }))
  got = await pick(null)
  assert.equal(got.venue.id, second, 'the one with settings')
  assert.equal(got.settings.from_name, 'Zqe Second')
  assert.equal((await pick(first)).venue.id, second, 'a venue that can send beats the given one that can\'t')
  assert.equal(mailFrom(got.settings, got.venue.name).from.email, 'second@zqe.example')

  await ok(bOwner.post(`/api/email-templates/settings/${first}`, { email_provider: 'smtp', from_name: 'Zqe First' }))
  assert.equal((await pick(first)).venue.id, first, 'the given venue among those that can send')
  assert.equal((await pick(null)).venue.id, first, 'then the widget\'s (it can\'t send), so the oldest that can')
  // Never another tenant's venue.
  assert.notEqual((await pick(soho)).venue.id, soho)
})
