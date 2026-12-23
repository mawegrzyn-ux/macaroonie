// Bookings wave 5 (23 Dec 2026): booking emails after staff changes, and the
// manage page's look.
//   1  item 179: a booking made inside the reminder window gets no reminder
//      (admin-override, and a hold confirmed); one outside it does; moved out
//      of the window it gets one, moved into it none
//   2  items 182 and 185: a confirmation or a change email for a booking
//      that has started, or whose guest has arrived or is seated, is skipped
//      when the job runs and logged as skipped / booking_started; a booking
//      still ahead gets both; the cancellation still goes
//   3  item 135: the manage page's logo and colour are the location's own
//      published look where it has one, else the group's published look;
//      never the draft
//
// Clock rule: "near" is two hours from now on the venue's clock (inside the
// default 24-hour reminder window at any hour), "far" is day+4 at 12:00 (the
// window still ahead). Email goes to a stand-in SendGrid.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'

const { processEmailJob } = await import('../src/jobs/emailWorker.js')
const { notificationQueue } = await import('../src/jobs/queues.js')
const { reminderJobId } = await import('../src/services/holdBooking.js')
const { zonedInstant, localDateTime } = await import('../../shared/localInfo.js')

const TZ = 'Europe/London'
let ids, owner, guest, V, W, T1, T2
const sent = []
const realFetch = globalThis.fetch

const settle = (ms = 300) => new Promise(r => setTimeout(r, ms))
const at = (day, hhmm) => zonedInstant(day, hhmm, TZ).toISOString()
const clock = ms => localDateTime(new Date(ms), TZ)
const addDays = (day, n) => {
  const d = new Date(day + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
async function jobsFor(bookingId, type) {
  const jobs = await notificationQueue.getJobs(['waiting', 'delayed'])
  return jobs.filter(j => j.data?.bookingId === bookingId && j.data.type === type)
}
const book = (when, extra = {}) => ok(owner.post('/api/bookings/admin-override', {
  venue_id: V.id, covers: 2, table_ids: [T1.id], guest_name: 'Zqw Guest', guest_email: 'zqw@example.com', ...when, ...extra,
}), 'admin-override')
const near = () => { const c = clock(Date.now() + 2 * 3600_000); return { date: c.date, time: c.time.slice(0, 5) } }
const far = () => ({ date: addDays(clock(Date.now()).date, 4), time: '12:00' })
const job = (id, type) => processEmailJob({ data: { bookingId: id, tenantId: ids.a, venueId: V.id, type }, log: () => {} })
const logOf = async (id, type) => sql`
  SELECT status, error, subject FROM email_log WHERE booking_id = ${id} AND template_type = ${type} ORDER BY created_at`

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  guest = as(null, null)
  V = await ok(owner.post('/api/venues', { name: 'Zqw Soho', slug: 'zqw-soho', timezone: TZ }), 'venue')
  W = await ok(owner.post('/api/venues', { name: 'Zqw Ware', slug: 'zqw-ware', timezone: TZ }), 'venue 2')
  T1 = await ok(owner.post(`/api/venues/${V.id}/tables`, { label: 'T1', min_covers: 1, max_covers: 8 }), 'table')
  T2 = await ok(owner.post(`/api/venues/${V.id}/tables`, { label: 'T2', min_covers: 1, max_covers: 8 }), 'table 2')
  // Rules for the staff hold, and the venue's own sender (the reminder stays on, 24 hours before).
  await ok(owner.post(`/api/venues/${V.id}/rules`, {
    slot_duration_mins: 60, buffer_after_mins: 0, min_covers: 1, max_covers: 8, book_from_days: 0, book_until_days: 30,
    cutoff_before_mins: 0, hold_ttl_secs: 300, allow_widget_bookings_after_doors_close: true,
    allow_cross_section_combo: true, allow_non_adjacent_combo: false, enable_unconfirmed_flow: false,
    enable_reconfirmed_status: false, enable_arrived_status: true,
  }), 'rules')
  await ok(owner.post(`/api/email-templates/settings/${V.id}`, { email_provider: 'sendgrid', provider_api_key: 'SG.wave5-test', from_name: 'Zqw', from_email: 'hello@zqw.example' }), 'email settings')
  globalThis.fetch = async (url, opts) => {
    if (String(url).startsWith('https://api.sendgrid.com/')) {
      const body = JSON.parse(opts.body)
      sent.push({ to: body.personalizations[0].to[0].email, subject: body.subject })
      return new Response('', { status: 202, headers: { 'x-message-id': 'sg' + sent.length } })
    }
    return realFetch(url, opts)
  }
})
after(async () => { globalThis.fetch = realFetch; await closeApp() })

test('1: item 179: no reminder for a booking made or moved inside the reminder window', async () => {
  const inside = await book(near())
  const outside = await book(far())
  await settle()
  assert.deepEqual(await jobsFor(inside.id, 'reminder'), [], 'made inside the window: no reminder')
  assert.deepEqual((await jobsFor(outside.id, 'reminder')).map(j => j.id), [reminderJobId(outside.id, outside.starts_at)], 'outside it: one')
  assert.equal((await jobsFor(inside.id, 'confirmation')).length + (await logOf(inside.id, 'confirmation')).length > 0, true, 'the confirmation is still queued')

  // A hold confirmed (POST /bookings) inside the window: none either.
  const n = near()
  const h = await ok(owner.post('/api/bookings/holds', { venue_id: V.id, table_id: T2.id, starts_at: at(n.date, n.time), covers: 2, guest_name: 'TBC' }), 'hold')
  const held = await ok(owner.post('/api/bookings', { hold_id: h.id, guest_name: 'Zqw Held', guest_email: 'held@example.com' }), 'confirm')
  await settle()
  assert.deepEqual(await jobsFor(held.id, 'reminder'), [], 'a confirmed hold inside the window: no reminder')

  // Moved out of the window: its reminder is made; moved into it: none.
  const f = far()
  const later = at(f.date, '13:30')
  await ok(owner.patch(`/api/bookings/${inside.id}/move`, { table_id: T1.id, starts_at: later }), 'move out')
  await settle()
  assert.deepEqual((await jobsFor(inside.id, 'reminder')).map(j => j.id), [reminderJobId(inside.id, later)], 'moved later: reminded as usual')
  const sooner = at(near().date, near().time)
  await ok(owner.patch(`/api/bookings/${outside.id}/move`, { table_id: T1.id, starts_at: sooner }), 'move in')
  await settle()
  assert.deepEqual(await jobsFor(outside.id, 'reminder'), [], 'moved inside the window: no new reminder, the old one removed')
})

test('2: items 182 and 185: no confirmation or change email once the booking has started or the guest is in; the cancellation goes', async () => {
  const b = await book(far(), { guest_email: 'ahead@example.com' })
  const before = sent.length
  await job(b.id, 'confirmation')
  await job(b.id, 'modification')
  assert.equal(sent.length, before + 2, 'a booking still ahead gets both')
  assert.deepEqual((await logOf(b.id, 'modification')).map(r => r.status), ['sent'])

  for (const status of ['seated', 'arrived']) {
    await sql`UPDATE bookings SET status = ${status}::booking_status WHERE id = ${b.id}`
    const n = sent.length
    for (const type of ['confirmation', 'modification']) {
      const r = await job(b.id, type)
      assert.deepEqual(r, { status: 'skipped', reason: 'booking_started' }, status + ' ' + type)
    }
    assert.equal(sent.length, n, status + ': nothing sent')
  }
  const skipped = (await logOf(b.id, 'confirmation')).filter(r => r.status === 'skipped')
  assert.deepEqual(skipped.map(r => [r.error, r.subject]), [
    ['booking_started', 'Not sent: guest is seated'],
    ['booking_started', 'Not sent: guest is arrived'],
  ], 'logged as skipped / booking_started, in words')

  // Started (its start has passed) and still confirmed: skipped too.
  const started = await book(near(), { guest_email: 'started@example.com' })
  await sql`UPDATE bookings SET starts_at = now() - interval '10 minutes', ends_at = now() + interval '80 minutes' WHERE id = ${started.id}`
  const n = sent.length
  assert.equal((await job(started.id, 'confirmation')).reason, 'booking_started')
  assert.equal((await job(started.id, 'modification')).reason, 'booking_started')
  assert.equal(sent.length, n, 'nothing sent for a booking that has started')
  assert.deepEqual((await logOf(started.id, 'modification')).map(r => [r.status, r.error, r.subject]),
    [['skipped', 'booking_started', 'Not sent: booking has started']])

  // The cancellation still goes, started or not.
  await sql`UPDATE bookings SET status = 'cancelled' WHERE id = ${started.id}`
  await job(started.id, 'cancellation')
  assert.equal(sent.length, n + 1, 'the cancellation is sent')
  assert.equal(sent.at(-1).to, 'started@example.com')
  assert.deepEqual((await logOf(started.id, 'cancellation')).map(r => r.status), ['sent'])
})

test('3: item 135: the manage page has the location\'s own published logo and colour, else the group\'s; never the draft', async () => {
  const token = async id => (await sql`SELECT manage_token FROM bookings WHERE id = ${id}`)[0].manage_token
  const page = async id => {
    const r = await guest.get('/manage/' + await token(id))
    assert.equal(r.status, 200, r.body.slice(0, 200))
    return { primary: /--primary:\s*([^;]+);/.exec(r.body)?.[1].trim(), logo: /<div class="header">\s*<img src="([^"]*)"/.exec(r.body)?.[1] ?? null }
  }
  await ok(owner.patch('/api/website/tenant-site', { logo_url: '/uploads/zqw-group.png', primary_colour: '#112233', theme: {} }), 'group look')
  for (const v of [V, W]) await ok(owner.post('/api/website/config', { venue_id: v.id }), 'config')
  await ok(owner.patch('/api/website/config?venue_id=' + V.id, { use_brand_override: true, primary_colour: '#445566', theme: {} }), 'own look')
  // The config route takes no location logo; the column is what the site reads.
  await sql`UPDATE website_config SET logo_url = '/uploads/zqw-soho.png' WHERE venue_id = ${V.id}`
  const atV = await book(far(), { guest_email: 'v@example.com' })
  const tW = await ok(owner.post(`/api/venues/${W.id}/tables`, { label: 'W1', min_covers: 1, max_covers: 8 }), 'table W')
  const atW = await ok(owner.post('/api/bookings/admin-override', { venue_id: W.id, covers: 2, table_ids: [tW.id], guest_name: 'Zqw W', ...far() }), 'W booking')

  // Never published: no published look, so no logo and the default colour (not the draft's).
  assert.deepEqual(await page(atV.id), { primary: '#630812', logo: null }, 'nothing published')

  await ok(owner.post('/api/website/tenant-site/publish', { accept_errors: true }), 'publish')
  assert.deepEqual(await page(atV.id), { primary: '#445566', logo: '/uploads/zqw-soho.png' }, 'a location with its own look: its own')
  assert.deepEqual(await page(atW.id), { primary: '#112233', logo: '/uploads/zqw-group.png' }, 'a location without: the group\'s')

  // Draft changes don't show until they are published.
  await ok(owner.patch('/api/website/tenant-site', { logo_url: '/uploads/zqw-draft.png', primary_colour: '#778899' }), 'draft')
  await sql`UPDATE website_config SET logo_url = '/uploads/zqw-soho-draft.png', primary_colour = '#aabbcc' WHERE venue_id = ${V.id}`
  assert.deepEqual(await page(atV.id), { primary: '#445566', logo: '/uploads/zqw-soho.png' }, 'the location\'s draft is not shown')
  assert.deepEqual(await page(atW.id), { primary: '#112233', logo: '/uploads/zqw-group.png' }, 'the group\'s draft is not shown')

  // The theme's colour wins over the old column, as on the website (siteColours()).
  await ok(owner.patch('/api/website/config?venue_id=' + V.id, { theme: { colors: { primary: '#0a0b0c' } } }), 'theme colour')
  await ok(owner.post('/api/website/tenant-site/publish', { accept_errors: true }), 'publish again')
  assert.deepEqual(await page(atV.id), { primary: '#0a0b0c', logo: '/uploads/zqw-soho-draft.png' }, 'published: the theme\'s colour and the new logo')
})
