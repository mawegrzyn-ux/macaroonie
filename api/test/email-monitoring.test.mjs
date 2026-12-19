// The email monitor's own log by venue (outstanding 270). A row of
// email_log belongs to its booking's venue, else its online order's (the
// bookings.emails report's rule); a test email has neither and belongs to
// no venue. GET /api/email-monitoring/summary?venue_id counts only that
// venue's rows and /log?venue_id lists only them; with no venue both are
// the group's, test emails included. /log reads in pages: before= the last
// row read gives the rows after it, compared in SQL (the row's own
// created_at, to the microsecond, then its id). Another tenant's venue or
// email, and a venue id that is no venue, are refused. Today's failed
// booking emails at a venue read its log and stay booking emails. SendGrid
// is asked only with the venue's own key, never the platform's
// SENDGRID_API_KEY (outstanding 383): a venue with none is not configured,
// its SendGrid routes answer 400, and nothing leaves for SendGrid.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { env } from '../src/config/env.js'

const realFetch = globalThis.fetch
const NO_VENUE = '7d1c2a40-4e5b-4c6d-8e9f-0a1b2c3d4e5f'
let ids, owner, admin, bOwner, soho, leeds, theirs
const tables = {}
const rows = {}          // name -> email_log id
let orderNo = 900

const summary = (who, q) => who.get('/api/email-monitoring/summary' + q)
const log = (who, q = '') => who.get('/api/email-monitoring/log' + q)

async function booking(venue, tenant = ids.a) {
  const at = new Date(Date.now() + 3 * 86400000)
  const [row] = await sql`
    INSERT INTO bookings (tenant_id, venue_id, table_id, starts_at, ends_at, covers, guest_name, guest_email, status)
    VALUES (${tenant}, ${venue}, ${tables[venue]}, ${at}, ${new Date(at.getTime() + 5400000)}, 2, 'Zqm Guest', 'guest@zqm.test', 'confirmed')
    RETURNING id`
  return row.id
}

async function order(venue) {
  const [row] = await sql`
    INSERT INTO orders (tenant_id, venue_id, service_date, order_number, promised_at, guest_name, subtotal_pence, total_pence, payment_method)
    VALUES (${ids.a}, ${venue}, CURRENT_DATE, ${++orderNo}, now(), 'Zqm Diner', 1200, 1200, 'venue')
    RETURNING id`
  return row.id
}

/** One email_log row as a sender writes it; `at` sets created_at (default
 *  now). The time goes in as text: a string sent for a timestamptz is made a
 *  JavaScript Date on the way and loses its microseconds. */
async function email(name, { tenant = ids.a, booking = null, order = null, type, status = 'sent', at = null }) {
  const atText = at instanceof Date ? at.toISOString() : at
  const [row] = await sql`
    INSERT INTO email_log (tenant_id, booking_id, order_id, template_type, recipient, subject, provider, status, error, sent_at, created_at)
    VALUES (${tenant}, ${booking}, ${order}, ${type}, ${name + '@zqm.test'}, ${'Zqm ' + name}, 'smtp', ${status},
            ${status === 'sent' ? null : 'Mailbox full'}, ${status === 'sent' ? new Date() : null},
            COALESCE(${atText}::text::timestamptz, now()))
    RETURNING id`
  rows[name] = row.id
  return row.id
}

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  admin = as(A.admin, ids.a)
  bOwner = as(B.owner, ids.b)
  const venue = async (who, name, slug) => (await ok(who.post('/api/venues', { name, slug, timezone: 'Europe/London', currency: 'GBP' }), 'venue')).id
  soho = await venue(owner, 'Zqm Soho', 'soho-zqm')
  leeds = await venue(owner, 'Zqm Leeds', 'leeds-zqm')
  theirs = await venue(bOwner, 'Zqm Theirs', 'theirs-zqm')
  for (const [who, v] of [[owner, soho], [owner, leeds], [bOwner, theirs]]) {
    tables[v] = (await ok(who.post(`/api/venues/${v}/tables`, { label: 'T1', min_covers: 1, max_covers: 4 }), 'table')).id
  }
  // No venue here has a SendGrid key and none may be asked for: the
  // summary's SendGrid part must never leave this process.
  globalThis.fetch = async (url, opts) => {
    if (String(url).includes('sendgrid')) return new Response('{"errors":[{"message":"stand-in"}]}', { status: 401 })
    return realFetch(url, opts)
  }

  // Soho: two booking emails (one failed), an order email, Pepper's code
  // email for a booking (its booking's venue), and one 40 days ago.
  const sohoBooking = await booking(soho)
  await email('soho-confirmed', { booking: sohoBooking, type: 'confirmation' })
  await email('soho-reminder', { booking: sohoBooking, type: 'reminder', status: 'failed' })
  await email('soho-order', { order: await order(soho), type: 'order_confirmation' })
  await email('soho-code', { booking: sohoBooking, type: 'ai_access_code' })
  await email('soho-old', { booking: sohoBooking, type: 'confirmation', at: new Date(Date.now() - 40 * 86400000) })
  // Leeds: a booking email, a failed order email, a bounced booking email.
  const leedsBooking = await booking(leeds)
  await email('leeds-confirmed', { booking: leedsBooking, type: 'confirmation' })
  await email('leeds-ready', { order: await order(leeds), type: 'order_ready', status: 'failed' })
  await email('leeds-cancelled', { booking: leedsBooking, type: 'cancellation', status: 'bounced' })
  // A test email from the designer: no booking, no order, so no venue.
  await email('test-send', { type: 'booking.confirmation_test' })
  // Tenant B's own email, never counted or listed for A.
  await email('theirs', { tenant: ids.b, booking: await booking(theirs, ids.b), type: 'confirmation' })
})
after(async () => {
  globalThis.fetch = realFetch
  await closeApp()
})

test('a venue\'s summary counts only its own emails; with no venue, the group\'s, test emails included', async () => {
  const s = await ok(summary(owner, `?venue_id=${soho}&days=30`))
  assert.deepEqual(s.local, { sent: 3, failed: 1 }, 'Soho: its booking, order and code emails, not 40 days ago')
  assert.equal(s.venue_id, soho)
  assert.equal(s.configured, false, 'no SendGrid key at Soho')
  assert.deepEqual((await ok(summary(owner, `?venue_id=${soho}&days=90`))).local, { sent: 4, failed: 1 }, 'the older one within 90 days')
  assert.deepEqual((await ok(summary(owner, `?venue_id=${leeds}&days=30`))).local, { sent: 1, failed: 1, bounced: 1 })

  const group = await ok(summary(admin, '?days=30'))
  assert.deepEqual(group.local, { sent: 5, failed: 2, bounced: 1 }, 'every venue and the test email, none of B\'s')
  assert.equal(group.venue_id, null)
  // SendGrid's figures are a venue's (its own key): none for the group.
  assert.equal(group.sendgrid, null)
  assert.equal(group.suppressions, null)
})

test('a venue\'s log holds only its own rows, each with its venue; with no venue, every row of the group', async () => {
  const sohoRows = await ok(log(owner, `?venue_id=${soho}`))
  assert.deepEqual(sohoRows.map(r => r.id).sort(),
    ['soho-confirmed', 'soho-reminder', 'soho-order', 'soho-code', 'soho-old'].map(n => rows[n]).sort())
  for (const r of sohoRows) {
    assert.equal(r.venue_id, soho, r.recipient)
    assert.equal(r.venue_name, 'Zqm Soho', r.recipient)
  }
  const leedsRows = await ok(log(owner, `?venue_id=${leeds}`))
  assert.deepEqual(leedsRows.map(r => r.id).sort(), ['leeds-confirmed', 'leeds-ready', 'leeds-cancelled'].map(n => rows[n]).sort())

  const group = await ok(log(owner))
  const mine = Object.keys(rows).filter(n => n !== 'theirs').map(n => rows[n])
  assert.deepEqual(group.map(r => r.id).sort(), mine.sort(), 'every row of A, the test email included, none of B\'s')
  const t = group.find(r => r.id === rows['test-send'])
  assert.equal(t.venue_id, null, 'a test email belongs to no venue')
  assert.equal(group.find(r => r.id === rows['leeds-ready']).venue_id, leeds, 'an order email: its order\'s venue')
  // Newest first, then by id: the database's own order (a time read back
  // into JavaScript keeps milliseconds only, so it can't be compared here).
  const inOrder = await sql`SELECT id FROM email_log WHERE tenant_id = ${ids.a} ORDER BY created_at DESC, id DESC`
  assert.deepEqual(group.map(r => r.id), inOrder.map(r => r.id))
})

test('the log reads in pages: before the last row read gives the next, none twice or missed, ties and microseconds kept', async () => {
  // Three at the same moment (ties broken by id) and two a microsecond apart,
  // which a time read back into JavaScript (milliseconds) can't tell apart.
  const at = '2026-12-01 10:00:00.000005+00'
  for (const n of ['tie-a', 'tie-b', 'tie-c']) await email(n, { order: await order(soho), type: 'order_ready', at })
  await email('micro-1', { order: await order(soho), type: 'order_ready', at: '2026-12-01 09:00:00.000001+00' })
  await email('micro-2', { order: await order(soho), type: 'order_ready', at: '2026-12-01 09:00:00.000002+00' })

  for (const q of [`venue_id=${soho}&`, '']) {
    const whole = await ok(log(owner, `?${q}limit=500`))
    const paged = []
    let last = null
    for (let i = 0; i < 20; i++) {
      const page = await ok(log(owner, `?${q}limit=3` + (last ? `&before=${last}` : '')))
      assert.ok(page.length <= 3)
      paged.push(...page)
      if (page.length < 3) break
      last = page.at(-1).id
    }
    assert.deepEqual(paged.map(r => r.id), whole.map(r => r.id), (q || 'the group') + ': the pages are the whole log, in order')
    assert.ok(whole.length > 6)
  }
  const ties = (await ok(log(owner, `?venue_id=${soho}&limit=500`))).map(r => r.id)
    .filter(id => [rows['tie-a'], rows['tie-b'], rows['tie-c']].includes(id))
  assert.deepEqual(ties, [rows['tie-a'], rows['tie-b'], rows['tie-c']].sort().reverse(), 'ties newest id first')
  const after1 = await ok(log(owner, `?venue_id=${soho}&before=${rows['micro-2']}`))
  assert.equal(after1[0]?.id, rows['micro-1'], 'a microsecond earlier comes next')
  assert.ok(!after1.some(r => r.id === rows['micro-2']))
})

test('another tenant\'s venue or email, and a venue that is none, are refused', async () => {
  for (const path of ['/api/email-monitoring/summary', '/api/email-monitoring/log']) {
    assert.equal((await bOwner.get(`${path}?venue_id=${soho}`)).status, 404, path + ': A\'s venue as B')
    assert.equal((await owner.get(`${path}?venue_id=${NO_VENUE}`)).status, 404, path + ': no such venue')
    assert.equal((await owner.get(`${path}?venue_id=soho`)).status, 404, path + ': not an id')
  }
  assert.equal((await log(bOwner, `?before=${rows['soho-confirmed']}`)).status, 404, 'A\'s email as B\'s cursor')
  assert.equal((await log(owner, `?before=${NO_VENUE}`)).status, 404, 'no such email')
  const bRows = await ok(log(bOwner))
  assert.deepEqual(bRows.map(r => r.id), [rows.theirs], 'B reads only its own')
  assert.deepEqual((await ok(summary(bOwner, '?days=30'))).local, { sent: 1 })
})

test('Today\'s failed booking emails at a venue are that venue\'s booking emails only', async () => {
  // A day in the past, at noon UTC (the same date in London all year), so
  // the feed's day doesn't depend on when the test runs.
  const noon = new Date(Date.now() - 3 * 86400000)
  noon.setUTCHours(12, 0, 0, 0)
  const date = noon.toISOString().slice(0, 10)
  await email('day-soho-booking', { booking: await booking(soho), type: 'confirmation', status: 'failed', at: noon })
  await email('day-soho-order', { order: await order(soho), type: 'order_confirmation', status: 'failed', at: noon })
  await email('day-leeds-booking', { booking: await booking(leeds), type: 'confirmation', status: 'failed', at: noon })
  const feed = await ok(owner.get(`/api/ops/today?venue_id=${soho}&date=${date}`))
  const listed = [...feed.tasks, ...(feed.aside || [])].filter(t => t.kind === 'failed_email').map(t => t.key)
  assert.deepEqual(listed, ['email_failed:' + rows['day-soho-booking']], 'Soho\'s failed booking email, not its order email or Leeds\'s')
})

test('SendGrid is asked only with the venue\'s own key, never the platform\'s, even when it is set', async () => {
  const platformKey = env.SENDGRID_API_KEY
  const asked = []
  const stub = globalThis.fetch
  env.SENDGRID_API_KEY = 'SG.platform-zqm'
  globalThis.fetch = async (url, opts) => {
    if (String(url).includes('sendgrid')) {
      asked.push(new Headers(opts?.headers).get('authorization'))
      return new Response('{"errors":[{"message":"stand-in"}]}', { status: 401 })
    }
    return realFetch(url, opts)
  }
  try {
    // Leeds has no email settings of its own: it sends through the platform,
    // but its monitor shows no SendGrid account.
    const s = await ok(summary(owner, `?venue_id=${leeds}&days=30`))
    assert.equal(s.provider, 'sendgrid')
    assert.equal(s.configured, false, 'no key of its own')
    assert.equal(s.sendgrid, null)
    assert.equal(s.suppressions, null)
    assert.equal(s.local.bounced, 1, 'its own log still counted')
    for (const [what, res] of [
      ['stats', await owner.get(`/api/email-monitoring/stats?venue_id=${leeds}`)],
      ['suppressions', await owner.get(`/api/email-monitoring/suppressions/bounces?venue_id=${leeds}`)],
      ['remove', await owner.delete(`/api/email-monitoring/suppressions/bounces/guest%40elsewhere.test?venue_id=${leeds}`)],
    ]) {
      assert.equal(res.status, 400, what + ': ' + res.body.slice(0, 200))
      assert.match(res.json.error, /No SendGrid API key/, what)
    }
    assert.deepEqual(asked, [], 'nothing asked of SendGrid with no key of the venue\'s own')

    // Soho with a key of its own: that key, and only it, is sent.
    await ok(owner.post(`/api/email-templates/settings/${soho}`, { email_provider: 'sendgrid', provider_api_key: 'SG.soho-own-zqm', from_name: 'Zqm Soho', from_email: 'hello@zqm.example' }))
    const own = await ok(summary(owner, `?venue_id=${soho}&days=30`))
    assert.equal(own.provider, 'sendgrid')
    assert.ok(own.suppressions, 'its own account\'s lists are read')
    assert.ok(asked.length > 0, 'SendGrid asked with Soho\'s key')
    assert.deepEqual([...new Set(asked)], ['Bearer SG.soho-own-zqm'], 'only the venue\'s own key, never the platform\'s')
  } finally {
    env.SENDGRID_API_KEY = platformKey
    globalThis.fetch = stub
  }
})
