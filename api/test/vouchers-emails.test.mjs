// Voucher emails and the guest's voucher page (gift vouchers step V5,
// migration 329; docs/VOUCHERS.md 6.4, 6.9, 6.10, 8, 10, 13, D15, D25):
// office issue makes each voucher's page token and queues the recipient's
// email at the send hour on its send date in Head office's time (across a
// clock change too), or at once, and the buyer's copy if asked; the buyer's
// copy of a gift has no code; Send again is Use, to the address on file, 5
// in 24 hours; a new code is emailed to the holder on file; the page by
// token on the tenant's site (also with no published site), behind the
// staging password, a wrong or another tenant's token refused, opened
// counted; the hosted QR picture; the code is never in email_log or
// last_error; the minute job sends each email once with two runners; a
// forget clears the queued addresses. SendGrid is a stand-in (fetch).
// The V5 review fixes: a provider's error keeps only the address's hint and a
// forget clears it on every email; a new code or a new address while an
// email is with the provider is sent again; a voucher on hold holds its
// emails back until it is taken off hold; a gift that went to its recipient
// never goes to the buyer, even once the recipient is forgotten; the buyer's
// receipt says Sending on for a send date still to come.
// The email designer's PR 3: the three kinds (voucher.gift, voucher.own,
// voucher.receipt) through the minute job, each with its plain-text part; the
// receipt carries no code, QR or page in either part (D15).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { env } from '../src/config/env.js'
import { unseal } from '../src/services/vault.js'
import { pageToken, tokenHash, sweepVouchers } from '../src/services/voucherSvc.js'
import { printScale, voucherPageData, PRINT_WIDTH, PRINT_GAP, PRINT_FACE_H } from '../src/services/voucherPage.js'
import { sendDueEmails, voucherEmail, senderName, EMAIL_TRIES } from '../src/services/voucherEmails.js'
import { formatCode, normaliseCode, localDay, addMonths, dayEnd, RESENDS_A_DAY, EMAIL_HELD, GIFT_SENT_WORDS } from '../../shared/vouchers.js'
import { GIFT_KIND, OWN_KIND, RECEIPT_KIND, KEEP_SAFE } from '../../shared/emails/vouchers.js'

const LOOKER = 'a-voucher-looker'
let ids, mine, owner, operator, viewer, looker, bOwner
let money, bMoney, siteA, siteB
const sent = []
let failWith = null        // a function (mail) -> Response to fail a send
let delayMs = 0
let onSend = null          // a function (mail) run while the provider has each email (it is in flight)
const realFetch = globalThis.fetch

const host = slug => slug + '.' + env.PUBLIC_ROOT_DOMAIN
async function page(url, slug) {
  const app = await getApp()
  const res = await app.inject({ method: 'GET', url, headers: { host: host(slug) } })
  return { status: res.statusCode, headers: res.headers, body: res.body, raw: res.rawPayload }
}
const issueBody = (extra = {}) => ({ design_id: money.id, amount_pence: 5000, count: 1, paid_by: 'bank_transfer', ...extra })
const emailsOf = id => sql`SELECT * FROM voucher_emails WHERE voucher_id = ${id} ORDER BY created_at, id`
async function codeOf(id) {
  const [v] = await sql`SELECT code_secret FROM vouchers WHERE id = ${id}`
  return unseal(v.code_secret)
}
async function tokenOf(id) {
  const [v] = await sql`SELECT id, tenant_id, code_hash, page_token_hash FROM vouchers WHERE id = ${id}`
  const token = pageToken(v)
  assert.equal(tokenHash(token), v.page_token_hash, 'only the token\'s hash is stored, and it is the one the page finds')
  return token
}
/** Send everything due now (or at `at`) for tenant A, and return what went out since. */
async function flush(at = null, tenantId = ids.a) {
  const from = sent.length
  await sendDueEmails({ tenantId, at })
  return sent.slice(from)
}
const plusDays = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86_400_000).toISOString().slice(0, 10)
/** The next day the UK's clocks go forward (the last Sunday of March), at least 3 days ahead. */
function nextClockChange(today) {
  for (let y = Number(today.slice(0, 4)); ; y++) {
    const last = new Date(Date.UTC(y, 2, 31))
    last.setUTCDate(31 - last.getUTCDay())
    const day = last.toISOString().slice(0, 10)
    if (day > plusDays(today, 2)) return day
  }
}
const localParts = (at, tz) => Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
  timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
}).formatToParts(new Date(at)).map(p => [p.type, p.value]))

before(async () => {
  ids = await resetAndSeed()
  mine = await fillTenant(A.owner, ids.a)
  assert.deepEqual(mine.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  operator = as(A.operator, ids.a)
  viewer = as(A.viewer, ids.a)
  bOwner = as(B.owner, ids.b)
  // A role with Gift vouchers View only (the built-in viewer has none).
  const lookRole = await ok(owner.post('/api/access/roles', { key: 'vlook5', label: 'Voucher looker', permissions: { vouchers: 'view' } }), 'looker role')
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id)
            VALUES (${ids.a}, ${LOOKER + '@test.local'}, 'operator', ${LOOKER}, ${lookRole.id})`
  looker = as(LOOKER, ids.a)
  money = (await ok(owner.get('/api/vouchers/designs'))).find(d => d.kind === 'money' && d.status === 'on_sale')
  ;[{ subdomain_slug: siteA }] = await sql`SELECT subdomain_slug FROM tenant_site WHERE tenant_id = ${ids.a}`
  // A's emails go through SendGrid, a stand-in: nothing leaves this process.
  await ok(owner.post(`/api/email-templates/settings/${mine.ids.venue}`, { email_provider: 'sendgrid', provider_api_key: 'SG.voucher-test', from_name: 'Ware kitchen', from_email: 'hello@ware.example' }))
  globalThis.fetch = async (url, opts) => {
    if (String(url).startsWith('https://api.sendgrid.com/')) {
      const body = JSON.parse(opts.body)
      // The plain-text part goes first, then the HTML (emailSvc's SendGrid).
      const part = type => (body.content.find(c => c.type === type) || {}).value || ''
      const mail = { to: body.personalizations[0].to[0].email, subject: body.subject, html: part('text/html'), text: part('text/plain'), from: body.from }
      if (delayMs) await new Promise(r => setTimeout(r, delayMs))
      if (onSend) await onSend(mail)
      if (failWith) return failWith(mail)
      sent.push(mail)
      return new Response('', { status: 202, headers: { 'x-message-id': 'sg' + sent.length } })
    }
    return realFetch(url, opts)
  }
  // Tenant B: one venue in Sydney, a site address but nothing published, Vouchers on, gifts sent at 07:00.
  await ok(bOwner.post('/api/venues', { name: 'Harbour', slug: 'harbour-v5', timezone: 'Australia/Sydney', currency: 'GBP' }))
  siteB = 'bqx-vemails'
  await ok(bOwner.patch('/api/website/tenant-site', { subdomain_slug: siteB }))
  const bs = await ok(bOwner.get('/api/vouchers/settings'))
  await ok(bOwner.put('/api/vouchers/settings', { enabled: true, settings: { ...bs.settings, accounts: false, send_hour: 7 } }))
  bMoney = await ok(bOwner.post('/api/vouchers/designs', { name: 'Theirs', kind: 'money', status: 'on_sale', product: { amounts: [1000] }, layout: {} }))
  // The fixtures' own emails (an office issue and a resend) go first, so each test counts its own.
  await flush()
})
after(async () => { globalThis.fetch = realFetch; await closeApp() })

test('office issue: the recipient\'s email is due at 09:00 on the send date in Head office\'s time, across the clock change; the code isn\'t shown', async () => {
  const today = localDay(new Date(), 'Europe/London')
  const bst = nextClockChange(today)
  const gmt = plusDays(bst, -1)
  const gift = day => ok(owner.post('/api/vouchers/issue', issueBody({ recipient: { name: 'Sam Smith', email: 'sam.' + day + '@zqx.test' }, deliver_on: day })))
  const onBst = (await gift(bst)).vouchers[0]
  const onGmt = (await gift(gmt)).vouchers[0]
  assert.equal(onBst.code, null, 'emailed to the recipient: the office doesn\'t see the code')
  assert.equal(onBst.emailed.to_hint, 's***@zqx.test')
  assert.equal(new Date(onBst.emailed.due_at).toISOString(), bst + 'T08:00:00.000Z', 'the clocks went forward that night: 09:00 BST')
  assert.equal(new Date(onGmt.emailed.due_at).toISOString(), gmt + 'T09:00:00.000Z', 'the day before: 09:00 GMT')
  const [row] = await emailsOf(onBst.id)
  assert.deepEqual([row.kind, row.to_role, row.to_hint, row.sent_at], ['recipient', 'recipient', 's***@zqx.test', null])
  assert.ok(row.to_secret.startsWith('v1:'), 'the address is sealed')
  assert.equal(unseal(row.to_secret), 'sam.' + bst + '@zqx.test')
  const d = await ok(owner.get('/api/vouchers/' + onBst.id))
  assert.equal(d.deliver_on, bst)
  assert.equal(new Date(d.deliver_at).toISOString(), bst + 'T08:00:00.000Z')
  // A gift never arrives at the end of its life: its 12 months run from the send date (D1).
  assert.equal(d.expires_on, localDay(addMonths(new Date(bst + 'T08:00:00Z'), 12, 'Europe/London'), 'Europe/London'))
  assert.equal(new Date(d.expires_at).toISOString(), dayEnd(d.expires_on, 'Europe/London').toISOString())
  // Not sent before its time; sent at it, each on its own day.
  assert.deepEqual(await flush(), [])
  assert.deepEqual(await flush(gmt + 'T08:59:30Z'), [], 'not at 09:00 BST the day before: that day is GMT')
  assert.deepEqual((await flush(gmt + 'T09:00:30Z')).map(m => m.to), ['sam.' + gmt + '@zqx.test'])
  assert.deepEqual(await flush(bst + 'T07:59:30Z'), [])
  assert.deepEqual((await flush(bst + 'T08:00:30Z')).map(m => m.to), ['sam.' + bst + '@zqx.test'])
  // Without a send date: at once. A send date needs the recipient's email, today or later, within 12 months.
  const now = (await ok(owner.post('/api/vouchers/issue', issueBody({ recipient: { name: 'Al', email: 'al.now@zqx.test' } })))).vouchers[0]
  assert.ok(Math.abs(Date.parse(now.emailed.due_at) - Date.now()) < 60_000)
  for (const [body, words] of [
    [issueBody({ deliver_on: plusDays(today, 5) }), /send date is for a voucher emailed to its recipient/],
    [issueBody({ recipient: { email: 'x@zqx.test' }, deliver_on: plusDays(today, -2) }), /today or a later day/],
    [issueBody({ recipient: { email: 'x@zqx.test' }, deliver_on: plusDays(today, 400) }), /within 12 months/],
    [issueBody({ recipient: { email: 'x@zqx.test' }, deliver_on: '2027-02-30' }), /Pick the day/],
  ]) {
    const res = await owner.post('/api/vouchers/issue', body)
    assert.equal(res.status, 422, res.body)
    assert.match(res.json.error, words)
  }
})

test('the send hour and the zone are the selling venue\'s: Head office in Sydney sends at 07:00 there', async () => {
  const day = plusDays(localDay(new Date(), 'Australia/Sydney'), 10)
  const res = await ok(bOwner.post('/api/vouchers/issue', { design_id: bMoney.id, amount_pence: 1000, count: 1, paid_by: 'cash', recipient: { email: 'kim@bqx.test' }, deliver_on: day }))
  const at = localParts(res.vouchers[0].emailed.due_at, 'Australia/Sydney')
  assert.deepEqual([at.year + '-' + at.month + '-' + at.day, at.hour + ':' + at.minute], [day, '07:00'])
})

test('the buyer\'s copy of a gift has no code; bought for themselves it is the voucher itself; the recipient gets the code, the QR and the page', async () => {
  const res = await ok(owner.post('/api/vouchers/issue', issueBody({
    buyer: { name: 'Bea Buyer', email: 'bea.copy@zqx.test' }, recipient: { name: 'Ray Recipient', email: 'ray.copy@zqx.test' },
    from_name: 'Bea', message: 'Happy birthday <script>alert(1)</script>', copy_to_buyer: true,
  })))
  const v = res.vouchers[0]
  assert.deepEqual([v.code, v.emailed.to_hint, v.copy.to_hint], [null, 'r***@zqx.test', 'b***@zqx.test'])
  const out = await flush()
  const code = await codeOf(v.id)
  const token = await tokenOf(v.id)
  const toBuyer = out.find(m => m.to === 'bea.copy@zqx.test')
  const toRay = out.find(m => m.to === 'ray.copy@zqx.test')
  assert.ok(toBuyer && toRay, 'both sent: ' + out.map(m => m.to))
  // The receipt: the number, the value, the recipient's first name; never the code, the QR or the page (D15), in either part.
  for (const part of [toBuyer.html, toBuyer.text]) {
    for (const secret of [code, formatCode(code), token]) assert.ok(!part.includes(secret), 'no ' + secret + ' in the buyer\'s copy')
    assert.ok(!part.includes('/v/') && !part.includes('/voucher-api/qr/'), 'no page and no QR in the buyer\'s copy')
    assert.match(part, new RegExp(v.voucher_no))
    assert.match(part, /£50/)
    assert.match(part, /Ray\b/)
    assert.doesNotMatch(part, /Recipient/, 'the first name only')
  }
  assert.match(toBuyer.subject, /receipt/)
  // The recipient's: the code as text, the hosted QR, the page, the message escaped.
  assert.ok(toRay.html.includes(formatCode(code)))
  assert.ok(toRay.text.includes(formatCode(code)), 'the code in the plain-text part too')
  assert.ok(toRay.html.includes('/voucher-api/qr/' + token + '.png'))
  assert.ok(toRay.html.includes('/v/' + token))
  assert.ok(toRay.html.includes('&lt;script&gt;'), 'every value escaped')
  assert.ok(!toRay.html.includes('<script>'))
  for (const m of [toBuyer, toRay]) {
    assert.ok(!m.subject.includes(code) && !/Bea|Ray/.test(m.subject), 'no code and no names in a subject: ' + m.subject)
    assert.equal(m.from.email, 'hello@ware.example', 'the tenant\'s mail settings')
    assert.equal(m.from.name, 'Ware kitchen', 'no From name in the settings: the venue\'s email From name')
  }
  const d = await ok(owner.get('/api/vouchers/' + v.id))
  assert.ok(d.delivered_at, 'delivered when the voucher itself went')
  // Bought for themselves (no recipient email): the buyer's copy is the voucher itself.
  const own = (await ok(owner.post('/api/vouchers/issue', issueBody({ buyer: { email: 'own.copy@zqx.test' }, copy_to_buyer: true })))).vouchers[0]
  assert.ok(normaliseCode(own.code), 'no recipient email: the office sees the code too')
  const [mine2] = (await flush()).filter(m => m.to === 'own.copy@zqx.test')
  assert.ok(mine2.html.includes(formatCode(await codeOf(own.id))))
  // The recipient's address only delivers: no customer is made of it, and nobody is opted in.
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM customers WHERE tenant_id = ${ids.a} AND lower(email) IN ('ray.copy@zqx.test', 'bea.copy@zqx.test')`
  assert.equal(n, 0)
  // A copy is for one voucher, to a buyer with an email.
  assert.equal((await owner.post('/api/vouchers/issue', issueBody({ count: 2, buyer: { email: 'x@zqx.test' }, copy_to_buyer: true }))).status, 422)
  assert.equal((await owner.post('/api/vouchers/issue', issueBody({ copy_to_buyer: true }))).status, 422)
})

test('the From name (business names): the settings\' own, else the venue\'s email From name, else the Brand name; Settings says what an empty box uses', async () => {
  const s = await ok(owner.get('/api/vouchers/settings'))
  const [{ name: venueName }] = await sql`SELECT name FROM venues WHERE id = ${mine.ids.venue}`
  assert.deepEqual(s.sender, { name: 'Ware kitchen', source: 'venue', venue: venueName, line: 'Using the ' + venueName + ' venue\'s email From name: Ware kitchen' })
  await ok(owner.put('/api/vouchers/settings', { enabled: s.enabled, settings: { ...s.settings, email: { ...s.settings.email, from_name: 'Thai House gifts' } } }))
  try {
    await ok(owner.post('/api/vouchers/issue', issueBody({ recipient: { name: 'Fen', email: 'fen.from@zqx.test' } })))
    const [m] = (await flush()).filter(x => x.to === 'fen.from@zqx.test')
    assert.equal(m.from.name, 'Thai House gifts', 'the settings\' own From name first')
  } finally {
    await ok(owner.put('/api/vouchers/settings', { enabled: s.enabled, settings: s.settings }))
  }
  // No From name in the settings or the venue's: the Brand name by the names rule (brand().names.brand).
  const b = { names: { brand: { name: 'One Thai', source: 'brand' } } }
  // sender: guestEmails.js mailVenue()'s { venue, settings }.
  assert.deepEqual(senderName('', null, b), { name: 'One Thai', source: 'brand', venue: null })
  assert.deepEqual(senderName('', { venue: { name: 'Ware' }, settings: null }, b), { name: 'One Thai', source: 'brand', venue: null })
  assert.deepEqual(senderName('  ', { venue: { name: 'Ware' }, settings: { from_name: ' ' } }, b), { name: 'One Thai', source: 'brand', venue: null })
  assert.deepEqual(senderName('', { venue: { name: 'Ware' }, settings: { from_name: 'Ware kitchen' } }, b), { name: 'Ware kitchen', source: 'venue', venue: 'Ware' })
  assert.deepEqual(senderName('', null, null, 'Ware'), { name: 'Ware', source: 'none', venue: null })
})

test('Send again: Use, to the address on file, 5 in 24 hours; not before a gift\'s send date; listed for View with hints only', async () => {
  const v = (await ok(owner.post('/api/vouchers/issue', issueBody({ recipient: { name: 'Ola', email: 'ola.again@zqx.test' } })))).vouchers[0]
  assert.equal((await looker.post(`/api/vouchers/${v.id}/resend`, {})).status, 403, 'View can\'t send')
  assert.equal((await viewer.post(`/api/vouchers/${v.id}/resend`, {})).status, 403, 'nor a role without Gift vouchers')
  const first = await ok(operator.post(`/api/vouchers/${v.id}/resend`, {}), 'Use sends again')
  assert.equal(first.email.kind, 'resend')
  assert.equal(first.email.to_hint, 'o***@zqx.test')
  for (let i = 1; i < RESENDS_A_DAY; i++) await ok(operator.post(`/api/vouchers/${v.id}/resend`, {}))
  const capped = await operator.post(`/api/vouchers/${v.id}/resend`, {})
  assert.equal(capped.status, 429, capped.body)
  assert.equal(capped.json.code, 'resend_cap')
  assert.equal((await viewer.get(`/api/vouchers/${v.id}/emails`)).status, 403)
  const list = await ok(looker.get(`/api/vouchers/${v.id}/emails`), 'View lists them')
  assert.equal(list.length, 1 + RESENDS_A_DAY)
  assert.ok(list.every(e => e.to_hint === 'o***@zqx.test' && !('to_secret' in e)), 'hints only')
  assert.ok(!JSON.stringify(list).includes('ola.again'))
  const out = (await flush()).filter(m => m.to === 'ola.again@zqx.test')
  assert.equal(out.length, 1 + RESENDS_A_DAY, 'each one sent once')
  assert.equal((await ok(owner.get(`/api/vouchers/${v.id}/history`))).filter(h => h.kind === 'resend').length, RESENDS_A_DAY)
  // No address on file; a gift still waiting for its send date.
  const bare = (await ok(owner.post('/api/vouchers/issue', issueBody()))).vouchers[0]
  const none = await operator.post(`/api/vouchers/${bare.id}/resend`, {})
  assert.deepEqual([none.status, none.json.code], [409, 'no_email'])
  const later = (await ok(owner.post('/api/vouchers/issue', issueBody({ recipient: { email: 'wait@zqx.test' }, deliver_on: plusDays(localDay(new Date()), 20) })))).vouchers[0]
  const early = await operator.post(`/api/vouchers/${later.id}/resend`, {})
  assert.equal(early.status, 409)
  assert.match(early.json.error, /^It is emailed on /)
})

test('a new code is emailed to the holder on file, and a gift still waiting takes it; with no address the office sees it once', async () => {
  const v = (await ok(owner.post('/api/vouchers/issue', issueBody({ recipient: { email: 'nina.code@zqx.test' } })))).vouchers[0]
  await flush()
  const oldToken = await tokenOf(v.id)
  const res = await ok(owner.post(`/api/vouchers/${v.id}/reissue`, {}))
  assert.equal(res.code, null, 'emailed, not shown')
  assert.equal(res.emailed.to_hint, 'n***@zqx.test')
  const [mail] = (await flush()).filter(m => m.to === 'nina.code@zqx.test')
  const code = await codeOf(v.id)
  assert.ok(mail.html.includes(formatCode(code)), 'the new code')
  const token = await tokenOf(v.id)
  assert.notEqual(token, oldToken, 'a new page token with the new code')
  assert.equal((await page('/v/' + oldToken, siteA)).status, 404, 'the old link stops')
  assert.equal((await page('/v/' + token, siteA)).status, 200)
  // A gift waiting for its send date: no second email; the waiting one carries the new code.
  const day = plusDays(localDay(new Date()), 30)
  const w = (await ok(owner.post('/api/vouchers/issue', issueBody({ recipient: { email: 'wanda.code@zqx.test' }, deliver_on: day })))).vouchers[0]
  const again = await ok(owner.post(`/api/vouchers/${w.id}/reissue`, {}))
  assert.equal(again.code, null)
  assert.equal(new Date(again.emailed.due_at).toISOString(), new Date(w.emailed.due_at).toISOString())
  assert.equal((await emailsOf(w.id)).length, 1)
  const [late] = (await flush(new Date(Date.parse(w.emailed.due_at) + 1000))).filter(m => m.to === 'wanda.code@zqx.test')
  assert.ok(late.html.includes(formatCode(await codeOf(w.id))))
})

test('the guest\'s page by token: on the site\'s address with no published site, noindex, opened counted; a wrong or another tenant\'s token is not found', async () => {
  const [pub] = await sql`SELECT is_published, live_publish_id FROM tenant_site WHERE tenant_id = ${ids.b}`
  assert.ok(!pub.is_published && !pub.live_publish_id, 'tenant B has never published a site')
  const b = (await ok(bOwner.post('/api/vouchers/issue', { design_id: bMoney.id, amount_pence: 1000, count: 1, paid_by: 'cash', message: 'Enjoy <b>it</b>' }))).vouchers[0]
  const token = await tokenOf(b.id)
  const res = await page('/v/' + token, siteB)
  assert.equal(res.status, 200, res.body.slice(0, 300))
  assert.ok(res.body.includes(b.code), 'the code')
  assert.match(res.body, /<svg[^>]+viewBox/, 'the QR, drawn in the page')
  assert.match(res.body, /class="vl-face"/, 'the designed card, from the one renderer')
  assert.match(res.body, /Enjoy &lt;b&gt;it&lt;\/b&gt;/)
  assert.match(res.body, /<meta name="robots" content="noindex/)
  assert.match(String(res.headers['x-robots-tag']), /noindex/)
  assert.equal(res.headers['cache-control'], 'no-store')
  assert.equal(res.headers['referrer-policy'], 'no-referrer')
  let [row] = await sql`SELECT views, first_viewed_at FROM vouchers WHERE id = ${b.id}`
  assert.equal(row.views, 1)
  assert.ok(row.first_viewed_at)
  await page('/v/' + token, siteB)
  const print = await page('/v/' + token + '/print', siteB)
  assert.equal(print.status, 200)
  assert.match(print.body, /Print or save as PDF/)
  ;[row] = await sql`SELECT views FROM vouchers WHERE id = ${b.id}`
  assert.equal(row.views, 2, 'the print page isn\'t a view')
  const opened = (await ok(bOwner.get(`/api/vouchers/${b.id}/history`))).filter(h => h.kind === 'viewed')
  assert.equal(opened.length, 1, 'history viewed once')
  const d = await ok(bOwner.get('/api/vouchers/' + b.id))
  assert.equal(d.views, 2)
  // A wrong token, a token that isn't one, another tenant's token on this site: a plain not found.
  for (const [url, slug] of [['/v/' + 'x'.repeat(32), siteB], ['/v/abc', siteB], ['/v/' + token, siteA], ['/v/' + token + '/print', siteA]]) {
    const r = await page(url, slug)
    assert.equal(r.status, 404, url + ' on ' + slug)
    assert.ok(!r.body.includes(b.code))
  }
  // The hosted QR the emails show: a PNG while it can be spent; anything else 404.
  const qr = await page('/voucher-api/qr/' + token + '.png', siteB)
  assert.equal(qr.status, 200)
  assert.equal(qr.headers['content-type'], 'image/png')
  assert.equal(qr.headers['cross-origin-resource-policy'], 'cross-origin', 'mail apps show it from their own site')
  assert.deepEqual([...qr.raw.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47])
  assert.equal((await page('/voucher-api/qr/' + 'y'.repeat(32) + '.png', siteB)).status, 404)
  // Cancelled: the page says so and shows no code; the QR is gone.
  await ok(bOwner.post(`/api/vouchers/${b.id}/cancel`, { reason: 'Test', confirm: 'CANCEL' }))
  const gone = await page('/v/' + token, siteB)
  assert.equal(gone.status, 200)
  assert.match(gone.body, /This voucher was cancelled/)
  assert.ok(!gone.body.includes(b.code))
  assert.equal((await page('/voucher-api/qr/' + token + '.png', siteB)).status, 404)
})

test('the print page puts the faces side by side, small enough to leave the code and the details room on one A4 sheet', () => {
  assert.equal(printScale({ pageW: 85.6, pageH: 54 }, 2), 1, 'a card prints at its own size, front and back side by side')
  for (const [w, h] of [[85.6, 54], [105, 148], [148, 105], [210, 297], [297, 210], [99, 210], [210, 99]]) {
    for (const n of [1, 2]) {
      const s = printScale({ pageW: w, pageH: h }, n)
      assert.ok(n * w * s + (n - 1) * PRINT_GAP <= PRINT_WIDTH + 1e-9, w + 'x' + h + ' x' + n + ' across')
      assert.ok(h * s <= PRINT_FACE_H + 1e-9, w + 'x' + h + ' high')
      assert.ok(s > 0 && s <= 1)
    }
  }
})

test('the page is behind the staging password on the staging address only: the emailed link is the live one', async () => {
  const v = (await ok(owner.post('/api/vouchers/issue', issueBody()))).vouchers[0]
  const token = await tokenOf(v.id)
  assert.equal((await page('/v/' + token, siteA)).status, 200)
  const staged = await page('/v/' + token, 'staging-' + siteA)
  assert.equal(staged.status, 401, 'the staging password is asked for')
  assert.ok(!staged.body.includes(v.code))
  // The email links to the live address, which never asks: guests open their voucher while the site is in staging.
  const e = (await ok(owner.post('/api/vouchers/issue', issueBody({ recipient: { email: 'stage.link@zqx.test' } })))).vouchers[0]
  const [mail] = (await flush()).filter(m => m.to === 'stage.link@zqx.test')
  const link = (mail.html.match(/href="([^"]+\/v\/[A-Za-z0-9_-]{32})"/) || [])[1]
  assert.ok(link, 'View your voucher')
  assert.equal(new URL(link).hostname, host(siteA), 'the live address, never staging-')
  assert.equal((await page(new URL(link).pathname, siteA)).status, 200)
})

test('the code is never in email_log or last_error; a failed send is tried again later, then given up', async () => {
  const v = (await ok(owner.post('/api/vouchers/issue', issueBody({ recipient: { email: 'flaky@zqx.test' } })))).vouchers[0]
  const code = await codeOf(v.id)
  const token = await tokenOf(v.id)
  // A provider that refuses and echoes what it was sent (the code and the page link) in its error.
  failWith = mail => {
    const at = mail.text.indexOf(KEEP_SAFE)
    const near = mail.text.slice(Math.max(0, at - 40), at)
    const link = (mail.html.match(/https?:\/\/[^"]+\/v\/[A-Za-z0-9_-]+/) || [''])[0]
    return new Response(JSON.stringify({ errors: [{ message: 'Rejected near ' + near + ' and ' + link }] }), { status: 400 })
  }
  try {
    assert.deepEqual(await flush(), [])
  } finally { failWith = null }
  let [e] = await emailsOf(v.id)
  assert.equal(e.tries, 1)
  assert.equal(e.sent_at, null)
  assert.match(e.last_error, /Rejected near .*\[hidden\].*\/v\/\[hidden\]/, 'the reason is kept, the code and the link taken out: ' + e.last_error)
  for (const secret of [code, formatCode(code), token]) assert.ok(!e.last_error.includes(secret), 'no secret in last_error')
  assert.ok(Date.parse(e.due_at) > Date.now() + 60_000, 'tried again later')
  const logged = await sql`SELECT * FROM email_log WHERE tenant_id = ${ids.a}`
  const text = JSON.stringify(logged)
  for (const secret of [code, formatCode(code), token]) assert.ok(!text.includes(secret), 'nothing of the code in email_log')
  const all = JSON.stringify(await sql`SELECT * FROM voucher_emails WHERE tenant_id = ${ids.a}`)
  assert.ok(!all.includes(code) && !all.includes(formatCode(code)), 'voucher_emails never holds the code')
  // Its next try works.
  const [retried] = (await flush(new Date(Date.parse(e.due_at) + 1000))).filter(m => m.to === 'flaky@zqx.test')
  assert.ok(retried)
  ;[e] = await emailsOf(v.id)
  assert.deepEqual([e.tries, !!e.sent_at, e.to_secret, e.to_hint], [2, true, null, 'f***@zqx.test'], 'sent: the address goes, the hint stays')
  // One that keeps failing is given up after EMAIL_TRIES, its address cleared; the drawer shows why.
  const g = (await ok(owner.post('/api/vouchers/issue', issueBody({ recipient: { email: 'never@zqx.test' } })))).vouchers[0]
  await sql`UPDATE voucher_emails SET tries = ${EMAIL_TRIES - 1} WHERE voucher_id = ${g.id}`
  failWith = () => new Response('{"errors":[{"message":"Mailbox full"}]}', { status: 400 })
  try { await flush() } finally { failWith = null }
  const [given] = await ok(owner.get(`/api/vouchers/${g.id}/emails`))
  assert.deepEqual([given.state, given.tries], ['failed', EMAIL_TRIES])
  assert.match(given.last_error, /Mailbox full/)
  const [raw] = await emailsOf(g.id)
  assert.equal(raw.to_secret, null)
  assert.deepEqual((await flush(new Date(Date.now() + 86_400_000))).filter(m => m.to === 'never@zqx.test'), [], 'never tried again')
})

test('the job sends each email once, with two runners at the same time', async () => {
  const made = []
  for (let i = 0; i < 4; i++) {
    made.push((await ok(owner.post('/api/vouchers/issue', issueBody({ recipient: { email: 'twice' + i + '@zqx.test' } })))).vouchers[0])
  }
  delayMs = 40
  const from = sent.length
  try {
    await Promise.all([sendDueEmails({ tenantId: ids.a }), sendDueEmails({ tenantId: ids.a }), sendDueEmails({ tenantId: ids.a })])
  } finally { delayMs = 0 }
  const out = sent.slice(from).map(m => m.to).filter(t => t.startsWith('twice')).sort()
  assert.deepEqual(out, ['twice0@zqx.test', 'twice1@zqx.test', 'twice2@zqx.test', 'twice3@zqx.test'], 'each once')
  for (const v of made) {
    const [e] = await emailsOf(v.id)
    assert.ok(e.sent_at)
    assert.equal(e.tries, 1)
  }
})

test('forget clears the person\'s queued addresses; a gift\'s own email still goes when the buyer is forgotten', async () => {
  const day = plusDays(localDay(new Date()), 14)
  const v = (await ok(owner.post('/api/vouchers/issue', issueBody({
    buyer: { name: 'Fay', email: 'fay.forget@zqx.test' }, recipient: { name: 'Gus', email: 'gus.forget@zqx.test' }, deliver_on: day, copy_to_buyer: true,
  })))).vouchers[0]
  // Changing the recipient's email re-addresses their waiting email.
  await ok(owner.patch(`/api/vouchers/${v.id}/recipient`, { email: 'gus.new@zqx.test' }))
  let rows = await emailsOf(v.id)
  const toGus = rows.find(e => e.to_role === 'recipient')
  assert.deepEqual([unseal(toGus.to_secret), toGus.to_hint], ['gus.new@zqx.test', 'g***@zqx.test'])
  await ok(owner.post(`/api/vouchers/${v.id}/forget`, { role: 'buyer', confirm: 'FORGET' }))
  rows = await emailsOf(v.id)
  const toFay = rows.find(e => e.to_role === 'buyer')
  assert.deepEqual([toFay.to_secret, toFay.to_hint, !!toFay.failed_at, toFay.last_error], [null, null, true, 'The address was cleared'])
  assert.ok(rows.find(e => e.to_role === 'recipient').to_secret, 'the gift still goes to its recipient')
  const out = await flush(new Date(Date.parse(day + 'T12:00:00Z')))
  assert.deepEqual(out.filter(m => /forget|gus/.test(m.to)).map(m => m.to), ['gus.new@zqx.test'])
  // Then the recipient: their (sent) email's hint goes too.
  await ok(owner.post(`/api/vouchers/${v.id}/forget`, { role: 'recipient', confirm: 'FORGET' }))
  rows = await emailsOf(v.id)
  assert.ok(rows.every(e => e.to_secret == null && e.to_hint == null), 'no address or hint left')
})

test('a voucher used up or cancelled before its email went: the email is given up, never sent', async () => {
  const used = (await ok(owner.post('/api/vouchers/issue', issueBody({ recipient: { email: 'late.used@zqx.test' } })))).vouchers[0]
  await ok(owner.post(`/api/vouchers/${used.id}/adjust`, { amount_pence: -5000, reason: 'Spent while the till was offline' }))
  const gone = (await ok(owner.post('/api/vouchers/issue', issueBody({ recipient: { email: 'late.cancel@zqx.test' } })))).vouchers[0]
  await ok(owner.post(`/api/vouchers/${gone.id}/cancel`, { reason: 'Refunded', confirm: 'CANCEL' }))
  assert.deepEqual((await flush()).filter(m => m.to.startsWith('late.')), [])
  const [u] = await ok(owner.get(`/api/vouchers/${used.id}/emails`))
  const [c] = await ok(owner.get(`/api/vouchers/${gone.id}/emails`))
  assert.deepEqual([u.state, u.last_error], ['failed', 'The voucher was used before the email went'])
  assert.deepEqual([c.state, c.last_error], ['failed', 'The voucher was cancelled'])
})

test('a provider\'s error that names the address keeps only its hint; a forget clears it from emails given up too', async () => {
  const address = 'jane.private@zqx.test'
  const v = (await ok(owner.post('/api/vouchers/issue', issueBody({ recipient: { name: 'Jane', email: address } })))).vouchers[0]
  await sql`UPDATE voucher_emails SET tries = ${EMAIL_TRIES - 1} WHERE voucher_id = ${v.id}`
  // Postmark's inactive recipient, SES's sandbox and an SMTP 550 all name the address, in any case.
  failWith = mail => new Response(JSON.stringify({ errors: [{
    message: 'Found inactive addresses: ' + mail.to + '. 550 <' + mail.to.toUpperCase() + '>: Recipient address rejected',
  }] }), { status: 400 })
  try { await flush() } finally { failWith = null }
  const [e] = await ok(looker.get(`/api/vouchers/${v.id}/emails`), 'View lists it')
  assert.equal(e.state, 'failed')
  assert.match(e.last_error, /Found inactive addresses: j\*\*\*@zqx\.test/, 'the reason is kept, with the hint: ' + e.last_error)
  assert.ok(!e.last_error.toLowerCase().includes('jane.private'), 'never the address itself: ' + e.last_error)
  const [raw] = await emailsOf(v.id)
  assert.ok(!raw.last_error.toLowerCase().includes('jane.private'))
  // Forgetting the recipient clears what an email given up says of them too: the hint went with the address.
  await ok(owner.post(`/api/vouchers/${v.id}/forget`, { role: 'recipient', confirm: 'FORGET' }))
  const [after] = await emailsOf(v.id)
  assert.deepEqual([after.to_secret, after.to_hint], [null, null])
  assert.ok(after.failed_at, 'still given up')
  assert.ok(!/j\*\*\*|jane/i.test(after.last_error || ''), 'no address or hint left in its reason: ' + after.last_error)
})

test('a new code made while the email is with the provider is sent again, with the new code', async () => {
  const v = (await ok(owner.post('/api/vouchers/issue', issueBody({ recipient: { email: 'race.code@zqx.test' } })))).vouchers[0]
  const oldCode = await codeOf(v.id)
  let reissued = null
  onSend = async mail => {
    if (mail.to === 'race.code@zqx.test' && !reissued) reissued = await ok(owner.post(`/api/vouchers/${v.id}/reissue`, {}))
  }
  let first
  try { first = (await flush()).filter(m => m.to === 'race.code@zqx.test') } finally { onSend = null }
  assert.ok(reissued, 'the new code was made while the first email was in flight')
  assert.equal(reissued.code, null, 'emailed, not shown')
  assert.equal(first.length, 1)
  assert.ok(first[0].html.includes(formatCode(oldCode)), 'that one carried the old code')
  const newCode = await codeOf(v.id)
  assert.notEqual(newCode, oldCode)
  const again = (await flush()).filter(m => m.to === 'race.code@zqx.test')
  assert.equal(again.length, 1, 'the new code goes in an email of its own')
  assert.ok(again[0].html.includes(formatCode(newCode)))
  assert.ok(again[0].html.includes('/v/' + await tokenOf(v.id)), 'with the new code\'s page')
  assert.equal((await flush()).filter(m => m.to === 'race.code@zqx.test').length, 0, 'once')
})

test('a new recipient email given while the email is with the provider gets it too; the first shows where it went', async () => {
  const v = (await ok(owner.post('/api/vouchers/issue', issueBody({ recipient: { name: 'Olly', email: 'old.addr@zqx.test' } })))).vouchers[0]
  let changed = false
  onSend = async mail => {
    if (mail.to === 'old.addr@zqx.test' && !changed) {
      changed = true
      await ok(owner.patch(`/api/vouchers/${v.id}/recipient`, { email: 'new.addr@zqx.test' }))
    }
  }
  let first
  try { first = (await flush()).filter(m => /\.addr@/.test(m.to)).map(m => m.to) } finally { onSend = null }
  assert.deepEqual(first, ['old.addr@zqx.test'], 'it was already on its way to the old address')
  const again = (await flush()).filter(m => /\.addr@/.test(m.to)).map(m => m.to)
  assert.deepEqual(again, ['new.addr@zqx.test'], 'the new address gets it')
  const rows = await emailsOf(v.id)
  assert.deepEqual(rows.map(e => [e.kind, e.to_hint, !!e.sent_at]), [['recipient', 'o***@zqx.test', true], ['recipient', 'n***@zqx.test', true]],
    'each row says where its email went')
})

test('a voucher on hold keeps its emails back, without counting a try, and sends them once it is taken off hold', async () => {
  const day = plusDays(localDay(new Date()), 2)
  const v = (await ok(owner.post('/api/vouchers/issue', issueBody({ recipient: { email: 'frozen.one@zqx.test' }, deliver_on: day })))).vouchers[0]
  await ok(owner.post(`/api/vouchers/${v.id}/freeze`, { reason: 'Card dispute' }))
  const due = new Date(Date.parse(v.emailed.due_at) + 1000)
  assert.deepEqual((await flush(due)).filter(m => m.to === 'frozen.one@zqx.test'), [], 'not sent while on hold')
  let [e] = await emailsOf(v.id)
  assert.deepEqual([e.sent_at, e.failed_at, e.tries, e.last_error], [null, null, 0, EMAIL_HELD], 'held back, not given up, no try counted')
  assert.ok(e.to_secret, 'the address is kept for when it goes')
  assert.ok(Date.parse(e.due_at) > due.getTime(), 'looked at again later')
  const [d] = await sql`SELECT delivered_at FROM vouchers WHERE id = ${v.id}`
  assert.equal(d.delivered_at, null)
  // Still on hold at its next look: held again.
  assert.deepEqual((await flush(new Date(Date.parse(e.due_at) + 1000))).filter(m => m.to === 'frozen.one@zqx.test'), [])
  ;[e] = await emailsOf(v.id)
  assert.equal(e.tries, 0)
  // Taken off hold: it goes at the job's next run, with the code and a QR picture that loads.
  await ok(owner.post(`/api/vouchers/${v.id}/unfreeze`, { reason: 'Dispute won' }))
  const out = (await flush(due)).filter(m => m.to === 'frozen.one@zqx.test')
  assert.equal(out.length, 1, 'taken off hold, it is due again at once')
  const token = await tokenOf(v.id)
  assert.ok(out[0].html.includes(formatCode(await codeOf(v.id))))
  assert.equal((await page('/voucher-api/qr/' + token + '.png', siteA)).status, 200)
  ;[e] = await emailsOf(v.id)
  assert.deepEqual([!!e.sent_at, e.last_error, e.tries], [true, null, 1])
})

test('a gift that went to its recipient never goes to the buyer, even once the recipient is forgotten', async () => {
  const v = (await ok(owner.post('/api/vouchers/issue', issueBody({
    buyer: { name: 'Alex', email: 'alex.gift@zqx.test' }, recipient: { name: 'Sam', email: 'sam.gift@zqx.test' },
  })))).vouchers[0]
  assert.deepEqual((await flush()).filter(m => /\.gift@/.test(m.to)).map(m => m.to), ['sam.gift@zqx.test'])
  await ok(owner.post(`/api/vouchers/${v.id}/forget`, { role: 'recipient', confirm: 'FORGET' }))
  const d = await ok(owner.get('/api/vouchers/' + v.id))
  assert.equal(d.sent_to_recipient, true)
  assert.equal(d.recipient_email_hint, null)
  // Send again (Use) is refused: the address on file would be the buyer's.
  const again = await operator.post(`/api/vouchers/${v.id}/resend`, {})
  assert.equal(again.status, 409, again.body)
  assert.equal(again.json.error, GIFT_SENT_WORDS)
  // A new code isn't emailed to the buyer either: with nobody to send it to, the office sees it once.
  const fresh = await ok(owner.post(`/api/vouchers/${v.id}/reissue`, {}))
  assert.equal(fresh.emailed, null)
  assert.ok(normaliseCode(fresh.code), 'shown once to the office')
  assert.deepEqual((await flush()).filter(m => /\.gift@/.test(m.to)), [], 'nothing to the buyer')
  // A new recipient email makes it theirs again.
  await ok(owner.patch(`/api/vouchers/${v.id}/recipient`, { email: 'sam.new.gift@zqx.test' }))
  await ok(operator.post(`/api/vouchers/${v.id}/resend`, {}))
  assert.deepEqual((await flush()).filter(m => /\.gift@/.test(m.to)).map(m => m.to), ['sam.new.gift@zqx.test'])
})

test('the buyer\'s receipt for a gift still to be sent says Sending on; once it went, Sent on', async () => {
  const day = plusDays(localDay(new Date()), 10)
  const v = (await ok(owner.post('/api/vouchers/issue', issueBody({
    buyer: { name: 'Bea', email: 'bea.later@zqx.test' }, recipient: { name: 'Ray', email: 'ray.later@zqx.test' }, deliver_on: day, copy_to_buyer: true,
  })))).vouchers[0]
  const [receipt] = (await flush()).filter(m => m.to === 'bea.later@zqx.test')
  assert.ok(receipt, 'the receipt goes now')
  assert.match(receipt.text, /^Sending on: /m)
  assert.doesNotMatch(receipt.text, /Sent on/, 'not for a day still to come')
  assert.match(receipt.text, /We'll email it to Ray on /)
  assert.match(receipt.html, /email it to Ray on /)
  // The same receipt built once the gift went; handed a code, a page and a QR it shows none of them (D15).
  const [row] = await sql`SELECT *, deliver_on::text AS deliver_on_text FROM vouchers WHERE id = ${v.id}`
  const code = await codeOf(v.id)
  const sentNow = voucherEmail({ kind: 'buyer', role: 'buyer', voucher: { ...row, delivered_at: new Date() }, code, origin: 'https://' + host(siteA), token: 't'.repeat(32) })
  assert.equal(sentNow.kindId, RECEIPT_KIND)
  assert.equal(sentNow.showCode, false)
  const labels = sentNow.details[0].rows.map(r => r.label)
  assert.ok(labels.includes('Sent on') && !labels.includes('Sending on'), labels.join())
  assert.match(sentNow.fields.send_line, /^We've emailed it to Ray\.$/)
  const all = JSON.stringify(sentNow)
  for (const secret of [code, formatCode(code), 't'.repeat(32), '/v/', '/voucher-api/']) assert.ok(!all.includes(secret), 'no ' + secret + ' in the receipt')
  assert.deepEqual(sentNow.details.map(d => d.type), ['rows'], 'rows only: no card and no code part')
})

test('the three kinds through the minute job: the gift on its send date, the voucher to its holder, Send again, the receipt; their voucher_emails rows', async () => {
  const day = plusDays(localDay(new Date()), 6)
  const v = (await ok(owner.post('/api/vouchers/issue', issueBody({
    buyer: { name: 'Gina Giver', email: 'gina.kinds@zqx.test' }, recipient: { name: 'Hal Holder', email: 'hal.kinds@zqx.test' },
    from_name: 'Gina', message: 'Enjoy *dinner* & <b>more</b>', deliver_on: day, copy_to_buyer: true,
  })))).vouchers[0]
  // The receipt goes at once: the voucher.receipt kind, no code anywhere.
  const [receipt] = (await flush()).filter(m => /\.kinds@/.test(m.to))
  assert.equal(receipt.to, 'gina.kinds@zqx.test')
  assert.match(receipt.subject, /gift voucher receipt$/)
  assert.match(receipt.text, /Thank you for your gift voucher/)
  assert.match(receipt.text, /^For: Hal$/m)
  const code = await codeOf(v.id)
  for (const part of [receipt.html, receipt.text]) assert.ok(!part.includes(code) && !part.includes(formatCode(code)), 'no code in the receipt')
  // The gift on its send date: voucher.gift, from Gina, with the code, the QR, the page and the message escaped.
  const [due] = (await emailsOf(v.id)).filter(e => e.kind === 'recipient')
  assert.deepEqual(await flush(new Date(Date.parse(due.due_at) - 60_000)), [], 'not before its send hour')
  const [gift] = (await flush(new Date(Date.parse(due.due_at) + 1000))).filter(m => /\.kinds@/.test(m.to))
  const token = await tokenOf(v.id)
  assert.equal(gift.to, 'hal.kinds@zqx.test')
  assert.match(gift.subject, /^You've been sent a .*gift voucher$/)
  assert.ok(!/Gina|Hal/.test(gift.subject), 'no names in a subject')
  assert.match(gift.text, /Gina sent you a gift voucher/)
  assert.match(gift.text, /^Hello Hal,$/m)
  assert.match(gift.text, /^From Gina$/m)
  assert.ok(gift.text.includes(formatCode(code)) && gift.html.includes(formatCode(code)))
  assert.ok(gift.text.includes(KEEP_SAFE))
  assert.ok(gift.html.includes('/voucher-api/qr/' + token + '.png'), 'the hosted QR')
  assert.ok(gift.html.includes('/v/' + token) && gift.text.includes('/v/' + token), 'the page in both parts')
  assert.ok(gift.html.includes('&lt;b&gt;more&lt;/b&gt;') && !gift.html.includes('<b>more</b>'), 'the message escaped')
  assert.ok((await ok(owner.get('/api/vouchers/' + v.id))).delivered_at, 'delivered')
  // Send again: voucher.own to the holder, the code again.
  await ok(operator.post(`/api/vouchers/${v.id}/resend`, {}))
  const [again] = (await flush()).filter(m => /\.kinds@/.test(m.to))
  assert.equal(again.to, 'hal.kinds@zqx.test')
  assert.match(again.subject, /^Your .*gift voucher$/)
  assert.doesNotMatch(again.subject, /receipt|sent/)
  assert.match(again.text, /^Your gift voucher$/m)
  assert.ok(again.text.includes(formatCode(code)))
  // Bought for themselves: voucher.own to the buyer.
  const self = (await ok(owner.post('/api/vouchers/issue', issueBody({ buyer: { name: 'Ivy Own', email: 'ivy.kinds@zqx.test' }, copy_to_buyer: true })))).vouchers[0]
  const [mineMail] = (await flush()).filter(m => m.to === 'ivy.kinds@zqx.test')
  assert.match(mineMail.subject, /^Your .*gift voucher$/)
  assert.match(mineMail.text, /^Hello Ivy,$/m)
  assert.doesNotMatch(mineMail.text, /^From /m, 'no From line to the buyer')
  assert.ok(mineMail.text.includes(formatCode(await codeOf(self.id))))
  // The rows: what went, each sent once, the address gone and its hint kept, no code.
  const rows = await emailsOf(v.id)
  const byKind = (a, b) => a[0].localeCompare(b[0])
  assert.deepEqual(rows.map(e => [e.kind, e.to_role, e.to_hint, !!e.sent_at, e.to_secret, e.last_error, e.failed_at]).sort(byKind), [
    ['buyer', 'buyer', 'g***@zqx.test', true, null, null, null],
    ['recipient', 'recipient', 'h***@zqx.test', true, null, null, null],
    ['resend', 'recipient', 'h***@zqx.test', true, null, null, null],
  ])
  const stored = JSON.stringify(rows)
  assert.ok(!stored.includes(code) && !stored.includes(formatCode(code)) && !stored.includes(token), 'voucher_emails never holds the code or the token')
  // Which kind each row was: the rule the sender uses.
  const [vrow] = await sql`SELECT * FROM vouchers WHERE id = ${v.id}`
  assert.deepEqual(rows.map(e => voucherEmail({ kind: e.kind, role: e.to_role, voucher: vrow }).kindId), rows.map(e => ({ buyer: RECEIPT_KIND, recipient: GIFT_KIND, resend: OWN_KIND })[e.kind]))
})

// ── The wave 3 merge review fixes ───────────────────────────────────────────

test('a new code on an expired voucher is shown once, never reported as emailed: its email would be given up', async () => {
  const v = (await ok(owner.post('/api/vouchers/issue', issueBody({ recipient: { email: 'old.reissue@zqx.test' } })))).vouchers[0]
  await flush()
  await sql`UPDATE vouchers SET expires_at = now() - interval '1 day' WHERE id = ${v.id}`
  await sweepVouchers({ tenantId: ids.a })
  assert.equal((await ok(owner.get('/api/vouchers/' + v.id))).status, 'expired')
  const res = await ok(owner.post(`/api/vouchers/${v.id}/reissue`, {}))
  assert.equal(res.emailed, null, 'nothing emailed')
  assert.ok(res.code, 'shown to the office once')
  assert.equal(normaliseCode(res.code), await codeOf(v.id))
  assert.equal((await emailsOf(v.id)).length, 1, 'only the email that went at issue: nothing queued to be given up')
  // On hold, a new code still goes by email: it waits for the hold to come off.
  const held = (await ok(owner.post('/api/vouchers/issue', issueBody({ recipient: { email: 'held.reissue@zqx.test' } })))).vouchers[0]
  await flush()
  await ok(owner.post(`/api/vouchers/${held.id}/freeze`, { reason: 'Checking a dispute' }))
  const out = await ok(owner.post(`/api/vouchers/${held.id}/reissue`, {}))
  assert.deepEqual([out.code, out.emailed?.to_hint], [null, 'h***@zqx.test'])
})

test('the guest\'s page and email show what is on the voucher: value added, used or cancelled; amounts written as everywhere else', async () => {
  const v = (await ok(owner.post('/api/vouchers/issue', issueBody({ recipient: { email: 'top.up@zqx.test' } })))).vouchers[0]
  await flush()
  await ok(owner.post(`/api/vouchers/${v.id}/adjust`, { amount_pence: 1000, reason: 'Goodwill for a late table' }))
  const token = await tokenOf(v.id)
  const topped = await voucherPageData(ids.a, token, { print: true })
  assert.deepEqual([topped.value, topped.valueSub], ['£60', 'left (sold for £50)'], 'the balance, never the face value')
  assert.deepEqual(topped.history.map(h => h.amount), ['+£10', '+£50'])
  await ok(operator.post(`/api/vouchers/${v.id}/resend`, {}))
  const [mail] = (await flush()).filter(m => m.to === 'top.up@zqx.test')
  assert.match(mail.text, /^Gift voucher: £60$/m, 'the email\'s value card')
  assert.match(mail.text, /left \(sold for £50\)/)
  assert.match(mail.html, /left \(sold for £50\)/)
  // Used up: £0 under "used", never the £50 it sold for.
  await ok(owner.post(`/api/vouchers/${v.id}/adjust`, { amount_pence: -6000, reason: 'Spent while the till was offline' }))
  const used = await voucherPageData(ids.a, token, { print: true })
  assert.deepEqual([used.state, used.value, used.valueSub], ['used', '£0', 'left of £50'])
  assert.equal(used.history[0].amount, '−£60')
  const gone = (await ok(owner.post('/api/vouchers/issue', issueBody()))).vouchers[0]
  await ok(owner.post(`/api/vouchers/${gone.id}/cancel`, { reason: 'Refunded', confirm: 'CANCEL' }))
  const cancelled = await voucherPageData(ids.a, await tokenOf(gone.id), { print: true })
  assert.deepEqual([cancelled.state, cancelled.value, cancelled.valueSub], ['cancelled', '£0', 'left of £50'])
  assert.deepEqual(cancelled.history.map(h => h.amount), ['−£50', '+£50'])
})
