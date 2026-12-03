// The public balance look-up (gift vouchers step W3, no migration;
// docs/VOUCHERS.md 9, 10, 13, D15, D24): POST /voucher-api/t/<slug>/balance
// { code, email }. The holder's email (the recipient's, the buyer's for
// themselves) shows status, balance or uses, expiry, where it can be spent
// and its history; the buyer's email on a gift shows the value and the send
// day before it goes, then status and expiry only; a code alone, a wrong
// email, an unknown code, a voucher not sold get one answer. Never a name,
// an email or the message. Failed tries are counted in Postgres per address
// (10 an hour), per code (5 a day) and per site (200 an hour, then a 15
// minute pause), at once and across processes; a right look-up isn't
// counted. Another tenant's code finds nothing on this site.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import crypto from 'node:crypto'
import { unseal } from '../src/services/vault.js'
import * as voucherSvc from '../src/services/voucherSvc.js'
import { codeFrom, formatCode, localDay, signedMoney, LOOKUP_WRONG, LOOKUP_TRIES, LOOKUP_LOCKED_WORDS } from '../../shared/vouchers.js'

const SLUG = 'zqx-site'
const B_SLUG = 'yyc-site'
let ids, owner, bOwner, money, bMoney
let n = 0
// Each call comes from an address of its own unless a test names one (the look-up counts failures per address).
// The review fixes' helpers, read when a test runs (so the file's other tests run on code without them).
const addressKey = (...a) => voucherSvc.addressKey(...a)

const freshIp = () => '10.7.' + Math.floor(n / 200) + '.' + ((n++ % 200) + 1)

async function call(method, url, { body, ip = freshIp() } = {}) {
  const app = await getApp()
  const res = await app.inject({
    method, url,
    headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, 'x-forwarded-for': ip, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    payload: body !== undefined ? JSON.stringify(body) : undefined,
  })
  let json = null
  try { json = res.json() } catch { json = null }
  return { status: res.statusCode, json, body: res.body }
}
const lookUp = (code, email, { slug = SLUG, ip } = {}) => call('POST', `/voucher-api/t/${slug}/balance`, { body: { code, email }, ip })
const laterDay = (day, d) => new Date(Date.parse(day + 'T12:00:00Z') + d * 86_400_000).toISOString().slice(0, 10)
const clearTries = () => sql`DELETE FROM voucher_tries WHERE key LIKE 'look-%'`

/** An office-issued voucher (POST /api/vouchers/issue) and its code, read sealed from its row as only its holder would have it. */
async function issue(client, design, body = {}) {
  const out = await ok(client.post('/api/vouchers/issue', { design_id: design.id, amount_pence: 2500, count: 1, paid_by: 'bank_transfer', ...body }))
  const [row] = await sql`SELECT * FROM vouchers WHERE id = ${out.vouchers[0].id}`
  return { ...row, code: formatCode(unseal(row.code_secret)) }
}
const gift = (over = {}) => ({
  buyer: { name: 'Bea Buyer', email: 'bea.buyer@lookup.test' },
  recipient: { name: 'Remy Recipient', email: 'remy.recipient@lookup.test' },
  from_name: 'Bea', message: 'Happy birthday Remy', ...over,
})
/** Words that must never be in a look-up's answer. */
function noPeople(json) {
  const text = JSON.stringify(json)
  for (const w of ['Bea', 'Remy', 'Happy birthday', 'lookup.test', '@']) assert.ok(!text.includes(w), 'no ' + w + ' in ' + text)
}

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures A')
  const fb = await fillTenant(B.owner, ids.b, { mark: 'Yyc', slug: 'yyc' })
  assert.deepEqual(fb.failed, [], 'fixtures B')
  owner = as(A.owner, ids.a)
  bOwner = as(B.owner, ids.b)
  money = (await ok(owner.get('/api/vouchers/designs'))).find(d => d.kind === 'money' && d.status === 'on_sale')
  bMoney = (await ok(bOwner.get('/api/vouchers/designs'))).find(d => d.kind === 'money' && d.status === 'on_sale')
  assert.ok(money && bMoney, 'the fixtures\' designs')
  await clearTries()
})
after(closeApp)

test('the holder\'s email shows status, balance, expiry, where it is valid and its history; never a name, an email or the message', async () => {
  const v = await issue(owner, money, gift())
  // £5 taken off in the office, so the history has a spend in it.
  await ok(owner.post(`/api/vouchers/${v.id}/adjust`, { amount_pence: -500, reason: 'Spent offline' }))
  const r = await lookUp(v.code, 'Remy.Recipient@Lookup.test ')
  assert.equal(r.status, 200, r.body)
  assert.equal(r.json.level, 'holder')
  assert.equal(r.json.state, 'active')
  assert.equal(r.json.status_words, 'Active')
  assert.equal(r.json.balance_pence, 2000)
  assert.equal(r.json.left_words, 'left of £25')
  assert.equal(r.json.expires_on, localDay(v.expires_at, 'Europe/London'))
  assert.match(r.json.expiry_words, /^Can be spent until /)
  assert.equal(r.json.valid_at, 'all our venues')
  assert.match(r.json.how_to, /till/)
  // The guest's money words are signedMoney()'s, as on the voucher's own page (wave 3 merge fixes).
  assert.deepEqual(r.json.history.map(h => [h.words, h.amount]), [['Adjusted', signedMoney(-500)], ['Bought', signedMoney(2500)]])
  assert.ok(!('code' in r.json) && !('voucher_no' in r.json), 'nothing it doesn\'t need')
  noPeople(r.json)
  // The QR's text and a code typed in lower case with spaces find it too.
  assert.equal((await lookUp('MV1.' + v.code.replace(/-/g, ''), 'remy.recipient@lookup.test')).status, 200)
  assert.equal((await lookUp(v.code.toLowerCase().replace(/-/g, ' '), 'remy.recipient@lookup.test')).status, 200)
  // A right look-up is never counted.
  const [{ n: counted }] = await sql`SELECT count(*)::int AS n FROM voucher_tries WHERE tenant_id = ${ids.a} AND key LIKE 'look-%'`
  assert.equal(counted, 0)
})

test('a code alone, a wrong email, an unknown code or not a code: one answer', async () => {
  await clearTries()
  const v = await issue(owner, money, gift())
  const unknown = formatCode(codeFrom(Array.from({ length: 15 }, (_, i) => (i * 11 + 5) & 31)))
  const answers = await Promise.all([
    lookUp(v.code, ''),
    call('POST', `/voucher-api/t/${SLUG}/balance`, { body: { code: v.code } }),
    lookUp(v.code, 'someone.else@lookup.test'),
    lookUp(unknown, 'remy.recipient@lookup.test'),
    lookUp('not a code', 'remy.recipient@lookup.test'),
    call('POST', `/voucher-api/t/${SLUG}/balance`, { body: 'garbage' }),
  ])
  for (const a of answers) {
    assert.deepEqual([a.status, a.json?.error, a.json?.code], [404, LOOKUP_WRONG, 'not_found'], a.body)
    assert.ok(!('level' in (a.json || {})))
  }
  // A printed card not sold yet: nothing, whatever email is given (its balance is checked at a till, D24).
  const [card] = await sql`SELECT * FROM vouchers WHERE tenant_id = ${ids.a} AND status = 'inactive' AND form = 'card' LIMIT 1`
  assert.ok(card, 'the fixture\'s batch')
  assert.equal((await lookUp(formatCode(unseal(card.code_secret)), 'anyone@lookup.test')).status, 404)
  await clearTries()
})

test('the buyer\'s email on a gift: the value and the send day before it goes, then its status and expiry only', async () => {
  const today = localDay(new Date(), 'Europe/London')
  const v = await issue(owner, money, gift({ deliver_on: laterDay(today, 10), buyer: { name: 'Bea Buyer', email: 'bea.later@lookup.test' } }))
  const before = await lookUp(v.code, 'bea.later@lookup.test')
  assert.equal(before.status, 200, before.body)
  assert.equal(before.json.level, 'gift_waiting')
  assert.equal(before.json.value_words, '£25')
  assert.equal(before.json.sends_on, laterDay(today, 10))
  assert.equal(before.json.delivery, 'waiting')
  assert.match(before.json.delivery_words, /^Sending on /)
  for (const k of ['balance_pence', 'history', 'state', 'expires_on']) assert.ok(!(k in before.json), k)
  noPeople(before.json)
  // Its holder can look it up before it goes too (they would need its code).
  assert.equal((await lookUp(v.code, 'remy.recipient@lookup.test')).json.level, 'holder')
  // Once it has gone: status and expiry, never the balance or the history.
  await sql`UPDATE vouchers SET delivered_at = now() WHERE id = ${v.id}`
  const after = await lookUp(v.code, 'bea.later@lookup.test')
  assert.equal(after.status, 200, after.body)
  assert.equal(after.json.level, 'gift_sent')
  assert.equal(after.json.status_words, 'Active')
  assert.match(after.json.expiry_words, /^Can be spent until /)
  for (const k of ['balance_pence', 'uses_left', 'history', 'value_words', 'left_words', 'valid_at']) assert.ok(!(k in after.json), k)
  noPeople(after.json)
  // A gift with no send date whose email hasn't gone yet (review fixes): still the value and where it is, never "it went".
  const now = await issue(owner, money, gift({ buyer: { name: 'Bea Buyer', email: 'bea.now@lookup.test' } }))
  const going = await lookUp(now.code, 'bea.now@lookup.test')
  assert.deepEqual([going.json.level, going.json.value_words, going.json.delivery, going.json.delivery_words], ['gift_waiting', '£25', 'sending', 'On its way'])
  assert.ok(!('sends_on' in going.json), 'no send day of its own')
  // Its email failed every try: not sent, and the buyer is told so.
  await sql`UPDATE voucher_emails SET failed_at = now(), last_error = 'Refused' WHERE voucher_id = ${now.id} AND to_role = 'recipient'`
  const failed = await lookUp(now.code, 'bea.now@lookup.test')
  assert.deepEqual([failed.json.level, failed.json.delivery], ['gift_waiting', 'not_sent'])
  assert.match(failed.json.delivery_words, /didn't go through/)
  noPeople(failed.json)
  // Sent: status and expiry only.
  await sql`UPDATE voucher_emails SET sent_at = now() WHERE voucher_id = ${now.id} AND to_role = 'recipient'`
  assert.equal((await lookUp(now.code, 'bea.now@lookup.test')).json.level, 'gift_sent')
  // Cancelled before it went: not sent, never "it went to the person it is for".
  const refunded = await issue(owner, money, gift({ buyer: { name: 'Bea Buyer', email: 'bea.refund@lookup.test' }, deliver_on: laterDay(today, 10) }))
  await ok(owner.post(`/api/vouchers/${refunded.id}/cancel`, { reason: 'Refunded', confirm: 'CANCEL' }))
  const gone = await lookUp(refunded.code, 'bea.refund@lookup.test')
  assert.deepEqual([gone.json.level, gone.json.delivery, gone.json.delivery_words], ['gift_waiting', 'not_sent', 'Not sent: it was cancelled'])
})

test('bought for themselves: the buyer\'s email is the holder\'s', async () => {
  const v = await issue(owner, money, { buyer: { name: 'Sol Self', email: 'sol.self@lookup.test' } })
  const r = await lookUp(v.code, 'sol.self@lookup.test')
  assert.equal(r.status, 200, r.body)
  assert.equal(r.json.level, 'holder')
  assert.equal(r.json.balance_pence, 2500)
  // Cancelled: still its holder's to see, with nothing left.
  await ok(owner.post(`/api/vouchers/${v.id}/cancel`, { reason: 'Test', confirm: 'CANCEL' }))
  const gone = await lookUp(v.code, 'sol.self@lookup.test')
  assert.deepEqual([gone.json.level, gone.json.state, gone.json.balance_pence], ['holder', 'cancelled', 0])
  assert.equal(gone.json.how_to, '')
  assert.equal(gone.json.expiry_words, '', 'never "can be spent until" (review fixes)')
})

test('ended and held vouchers are never "can be spent until" or "ready to use" (review fixes)', async () => {
  // Used up by an adjust.
  const v = await issue(owner, money, { buyer: { name: 'Sol Used', email: 'sol.used@lookup.test' } })
  await ok(owner.post(`/api/vouchers/${v.id}/adjust`, { amount_pence: -2500, reason: 'Spent offline' }))
  const used = await lookUp(v.code, 'sol.used@lookup.test')
  assert.deepEqual([used.json.state, used.json.status_words, used.json.value_words, used.json.expiry_words], ['used', 'Used', '£0', ''])
  // On hold: what is left stays its holder's, with words that say it can't be spent now.
  const held = await issue(owner, money, { buyer: { name: 'Sol Held', email: 'sol.held@lookup.test' } })
  await ok(owner.post(`/api/vouchers/${held.id}/freeze`, { reason: 'Checking' }))
  const h = await lookUp(held.code, 'sol.held@lookup.test')
  assert.equal(h.json.status_words, 'On hold')
  assert.match(h.json.expiry_words, /^On hold: ask us/)
  assert.ok(!/Can be spent until/.test(h.json.expiry_words))
  // An item voucher on hold isn't "ready to use".
  const item = (await ok(owner.get('/api/vouchers/designs'))).find(d => d.kind === 'item' && d.status === 'on_sale')
  assert.ok(item, 'the fixture\'s item design')
  const iv = await issue(owner, item, { amount_pence: item.product.amounts[0], buyer: { name: 'Sol Item', email: 'sol.item@lookup.test' } })
  const ready = await lookUp(iv.code, 'sol.item@lookup.test')
  assert.equal(ready.json.left_words, 'Ready to use')
  await ok(owner.post(`/api/vouchers/${iv.id}/freeze`, { reason: 'Checking' }))
  const frozen = await lookUp(iv.code, 'sol.item@lookup.test')
  assert.equal(frozen.json.status_words, 'On hold')
  assert.notEqual(frozen.json.left_words, 'Ready to use')
})

test('tries: 10 an hour per address, at once too, then locked; a right code from there is refused, another address isn\'t', async () => {
  await clearTries()
  const v = await issue(owner, money, gift())
  const ip = '10.88.0.1'
  // Ten guessed codes, each its own (so no code's own limit is reached), all at once.
  const guesses = Array.from({ length: LOOKUP_TRIES.ip.max }, (_, i) => formatCode(codeFrom(Array.from({ length: 15 }, (_, j) => (i * 5 + j * 3 + 1) & 31))))
  const wrong = await Promise.all(guesses.map(g => lookUp(g, 'remy.recipient@lookup.test', { ip })))
  assert.ok(wrong.every(r => r.status === 404), wrong.map(r => r.status).join())
  const [row] = await sql`SELECT * FROM voucher_tries WHERE tenant_id = ${ids.a} AND key LIKE 'look-ip:%' ORDER BY updated_at DESC LIMIT 1`
  assert.equal(row.failures, LOOKUP_TRIES.ip.max, 'every failure counted, at once too')
  assert.ok(row.locked_until > new Date(Date.now() + 50 * 60_000), 'locked for an hour')
  assert.ok(!JSON.stringify(row).includes(ip), 'the address is kept as a hash')
  // Keyed with the vault's key (review fixes): a plain sha256 of the address, which anyone can work back, is never the key.
  assert.equal(row.key, addressKey('look-ip', ip))
  assert.notEqual(row.key, 'look-ip:' + crypto.createHash('sha256').update(ip).digest('hex'))
  const locked = await lookUp(v.code, 'remy.recipient@lookup.test', { ip })
  assert.deepEqual([locked.status, locked.json.error, locked.json.code], [429, LOOKUP_LOCKED_WORDS, 'tries'], 'locked, even with the right email')
  assert.ok(locked.json.retry_at, 'it says when')
  assert.equal((await lookUp(v.code, 'remy.recipient@lookup.test')).status, 200, 'another address: fine')
  await clearTries()
})

test('tries: 5 a day per code, from any address; spending it is untouched, another code isn\'t locked', async () => {
  await clearTries()
  const v = await issue(owner, money, gift())
  for (let i = 0; i < LOOKUP_TRIES.code.max; i++) assert.equal((await lookUp(v.code, 'guess' + i + '@lookup.test')).status, 404)
  const [row] = await sql`SELECT * FROM voucher_tries WHERE tenant_id = ${ids.a} AND key = ${'look-code:' + v.code_hash}`
  assert.equal(row.failures, LOOKUP_TRIES.code.max)
  assert.ok(row.locked_until > new Date(Date.now() + 23 * 3600_000), 'locked for 24 hours')
  const r = await lookUp(v.code, 'remy.recipient@lookup.test')
  assert.equal(r.status, 429, 'the right email from a new address: this code is locked online')
  assert.equal((await sql`SELECT status FROM vouchers WHERE id = ${v.id}`)[0].status, 'active', 'the voucher itself is untouched')
  const other = await issue(owner, money, gift())
  assert.equal((await lookUp(other.code, 'remy.recipient@lookup.test')).status, 200)
  await clearTries()
})

test('tries: 200 an hour across the site (counted by any API process), then a 15 minute pause for everyone', async () => {
  await clearTries()
  const v = await issue(owner, money, gift())
  // Another process counted 199 already: the row is the one every process reads.
  await sql`INSERT INTO voucher_tries (tenant_id, key, failures, window_from) VALUES (${ids.a}, 'look-tenant', ${LOOKUP_TRIES.tenant.max - 1}, now())`
  assert.equal((await lookUp(v.code, 'remy.recipient@lookup.test')).status, 200, 'a right look-up doesn\'t count')
  assert.equal((await lookUp(v.code, 'nope@lookup.test')).status, 404)
  const [row] = await sql`SELECT * FROM voucher_tries WHERE tenant_id = ${ids.a} AND key = 'look-tenant'`
  assert.equal(row.failures, LOOKUP_TRIES.tenant.max)
  const left = new Date(row.locked_until).getTime() - Date.now()
  assert.ok(left > 13 * 60_000 && left <= 15 * 60_000 + 5000, 'a 15 minute pause, not the hour: ' + left)
  assert.equal((await lookUp(v.code, 'remy.recipient@lookup.test')).status, 429, 'paused for everyone')
  // B's site isn't paused: tries are each tenant's.
  const bv = await issue(bOwner, bMoney, gift())
  assert.equal((await lookUp(bv.code, 'remy.recipient@lookup.test', { slug: B_SLUG })).status, 200)
  // The pause over (as another process would find it): look-ups work again.
  await sql`UPDATE voucher_tries SET locked_until = now() - interval '1 second' WHERE tenant_id = ${ids.a} AND key = 'look-tenant'`
  assert.equal((await lookUp(v.code, 'remy.recipient@lookup.test')).status, 200)
  await clearTries()
})

test('tries: once the site\'s pause is over, the count starts again; one typo in the same hour doesn\'t pause everyone again (review fixes)', async () => {
  await clearTries()
  const v = await issue(owner, money, gift())
  // 200 failures 20 minutes ago, and the 15 minute pause they started ended 5 minutes ago.
  await sql`INSERT INTO voucher_tries (tenant_id, key, failures, window_from, locked_until)
            VALUES (${ids.a}, 'look-tenant', ${LOOKUP_TRIES.tenant.max}, now() - interval '20 minutes', now() - interval '5 minutes')`
  assert.equal((await lookUp(v.code, 'remy.recipient@lookup.test')).status, 200)
  assert.equal((await lookUp(v.code, 'typo@lookup.test')).status, 404)
  const [row] = await sql`SELECT * FROM voucher_tries WHERE tenant_id = ${ids.a} AND key = 'look-tenant'`
  assert.equal(row.failures, 1, 'a new window')
  assert.ok(!row.locked_until || new Date(row.locked_until) <= new Date(), 'not paused again')
  assert.equal((await lookUp(v.code, 'remy.recipient@lookup.test')).status, 200, 'everyone else carries on')
  await clearTries()
})

test('tries rows go once their window and lock are over: the minute job sweeps them (review fixes)', async () => {
  await clearTries()
  const spent = addressKey('look-ip', '10.99.0.1')
  const locked = addressKey('look-ip', '10.99.0.2')
  const fresh = addressKey('look-ip', '10.99.0.3')
  await sql`INSERT INTO voucher_tries (tenant_id, key, failures, window_from, locked_until) VALUES
            (${ids.a}, ${spent}, 10, now() - make_interval(hours => ${voucherSvc.TRIES_KEEP_HOURS + 1}), now() - make_interval(hours => ${voucherSvc.TRIES_KEEP_HOURS})),
            (${ids.a}, ${locked}, 5, now() - make_interval(hours => ${voucherSvc.TRIES_KEEP_HOURS + 1}), now() + interval '1 hour'),
            (${ids.a}, ${fresh}, 3, now() - interval '5 minutes', null)`
  const out = await voucherSvc.sweepTries()
  assert.ok(out.deleted >= 1)
  const keys = (await sql`SELECT key FROM voucher_tries WHERE tenant_id = ${ids.a} AND key = ANY(${[spent, locked, fresh]})`).map(r => r.key).sort()
  assert.deepEqual(keys, [locked, fresh].sort(), 'only the spent row goes')
  await clearTries()
})

test('a body that isn\'t JSON at all is refused before the look-up, uncounted (Docs says so)', async () => {
  await clearTries()
  const app = await getApp()
  const res = await app.inject({
    method: 'POST', url: `/voucher-api/t/${SLUG}/balance`,
    headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, 'x-forwarded-for': freshIp(), 'content-type': 'application/json' },
    payload: '{code:',
  })
  assert.equal(res.statusCode, 400)
  const [{ n: counted }] = await sql`SELECT count(*)::int AS n FROM voucher_tries WHERE tenant_id = ${ids.a} AND key LIKE 'look-%'`
  assert.equal(counted, 0, 'no code reached the look-up, so nothing is counted')
  await clearTries()
})

test('another tenant\'s code finds nothing on this site; Vouchers off answer not found', async () => {
  await clearTries()
  const bv = await issue(bOwner, bMoney, gift())
  const here = await lookUp(bv.code, 'remy.recipient@lookup.test')
  assert.deepEqual([here.status, here.json.error], [404, LOOKUP_WRONG], 'B\'s code on A\'s site')
  assert.equal((await lookUp(bv.code, 'remy.recipient@lookup.test', { slug: B_SLUG })).status, 200, 'on its own site')
  const av = await issue(owner, money, gift())
  assert.equal((await lookUp(av.code, 'remy.recipient@lookup.test', { slug: B_SLUG })).status, 404, 'A\'s code on B\'s site')
  // B's failure was counted in B's rows, A's site untouched.
  const rows = await sql`SELECT tenant_id FROM voucher_tries WHERE key = 'look-tenant'`
  assert.deepEqual(rows.map(r => r.tenant_id).sort(), [ids.a, ids.b].sort())
  assert.equal((await lookUp(av.code, 'remy.recipient@lookup.test', { slug: 'no-such-site' })).status, 404)
  // Vouchers switched off: not found, nothing counted.
  const settings = await ok(owner.get('/api/vouchers/settings'))
  await ok(owner.put('/api/vouchers/settings', { enabled: false, settings: settings.settings }))
  try {
    const off = await lookUp(av.code, 'remy.recipient@lookup.test')
    assert.equal(off.status, 404)
    assert.notEqual(off.json.error, LOOKUP_WRONG)
  } finally {
    await ok(owner.put('/api/vouchers/settings', { enabled: true, settings: settings.settings }))
  }
  await clearTries()
})

// ── The website steps' merge fixes (30 Nov 2026) ────────────────────────────

test('the site\'s count is exact for wrong tries sent at once from many addresses, each with a code of its own (web merge fixes)', async () => {
  await clearTries()
  const n2 = 30
  const guesses = Array.from({ length: n2 }, (_, i) => formatCode(codeFrom(Array.from({ length: 15 }, (_, j) => (i * 7 + j * 5 + 3) & 31))))
  const wrong = await Promise.all(guesses.map(g => lookUp(g, 'nobody@lookup.test')))
  assert.ok(wrong.every(r => r.status === 404), wrong.map(r => r.status).join())
  const [row] = await sql`SELECT failures, locked_until FROM voucher_tries WHERE tenant_id = ${ids.a} AND key = 'look-tenant'`
  assert.equal(row.failures, n2, 'every failure counted once')
  assert.equal(row.locked_until, null)
  await clearTries()
})

test('an untouched voucher reads as its page and its email word it: the balance, nothing under it (web merge fixes)', async () => {
  const v = await issue(owner, money, gift())
  const r = await lookUp(v.code, 'remy.recipient@lookup.test')
  assert.equal(r.status, 200, r.body)
  assert.deepEqual([r.json.value_words, r.json.left_words], ['£25', ''])
  await ok(owner.post(`/api/vouchers/${v.id}/adjust`, { amount_pence: -500, reason: 'Spent offline' }))
  const spent = await lookUp(v.code, 'remy.recipient@lookup.test')
  assert.deepEqual([spent.json.value_words, spent.json.left_words], ['£20', 'left of £25'])
  await clearTries()
})
