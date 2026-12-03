// Vouchers on the guest's account (gift vouchers step W3, no migration;
// docs/VOUCHERS.md section 3 THE GUEST ACCOUNT, 10, 13, D15, D18, D21):
// GET /voucher-api/t/<slug>/me/vouchers attaches the unclaimed vouchers sent
// to the account's email (a gift once it has gone, never early; a voucher
// bought for themselves; never a gift to its buyer) and lists the vouchers it
// holds in full and the gifts it bought for others without their balance;
// POST .../me/vouchers adds a voucher with its code and the holder's email
// only (a buyer can't take a gift over), counted as the look-up's tries;
// GET .../me/vouchers/<id>/code shows the code of a voucher the account
// holds, while it can be spent. Signed out, accounts closed, another tenant's
// session or voucher: refused. Deleting the account (and staff erasing it)
// forgets that person's details only, by role (eraseMember() calls
// forgetVoucherPerson()), and the gift still works for the other person.
// Website purchases go through the stand-in Stripe.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B, PLATFORM } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { startFakeStripe, PLATFORM_KEY } from './support/fake-stripe-connect.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { withTenant } from '../src/config/db.js'
import { env } from '../src/config/env.js'
import { unseal } from '../src/services/vault.js'
import { ensureProgramme, joinMember, newSession, setAccountsOpen } from '../src/services/loyaltySvc.js'
import { ATTACHED_NOTE, ADDED_NOTE } from '../src/services/voucherLookup.js'
import { formatCode, localDay, LOOKUP_WRONG } from '../../shared/vouchers.js'

const SLUG = 'zqx-site'
const B_SLUG = 'yyc-site'
let ids, owner, bOwner, fake, money, bMoney
let n = 0
const freshIp = () => '10.6.' + Math.floor(n / 200) + '.' + ((n++ % 200) + 1)

async function call(method, url, { body, session, ip = freshIp() } = {}) {
  const app = await getApp()
  const res = await app.inject({
    method, url,
    headers: {
      [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, 'x-forwarded-for': ip,
      ...(session ? { authorization: 'Loyalty ' + session } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    payload: body !== undefined ? JSON.stringify(body) : undefined,
  })
  let json = null
  try { json = res.json() } catch { json = null }
  return { status: res.statusCode, json, body: res.body }
}
const mine = (session, slug = SLUG) => call('GET', `/voucher-api/t/${slug}/me/vouchers`, { session })
const add = (session, code, email, slug = SLUG) => call('POST', `/voucher-api/t/${slug}/me/vouchers`, { session, body: { code, email } })
const showCode = (session, id, slug = SLUG) => call('GET', `/voucher-api/t/${slug}/me/vouchers/${id}/code`, { session })
const lookUp = (code, email) => call('POST', `/voucher-api/t/${SLUG}/balance`, { body: { code, email } })
const laterDay = (day, d) => new Date(Date.parse(day + 'T12:00:00Z') + d * 86_400_000).toISOString().slice(0, 10)
const voucherRow = id => sql`SELECT * FROM vouchers WHERE id = ${id}`.then(r => r[0])
const historyOf = id => sql`SELECT kind, created_by, note FROM voucher_history WHERE voucher_id = ${id} ORDER BY created_at, id`

/** A guest account and a session for it, made as the account's sign-in would (tenant A unless told). */
async function account(email, name = 'Guest', tenantId = ids.a) {
  return withTenant(tenantId, async tx => {
    const programme = await ensureProgramme(tx, tenantId)
    const { member } = await joinMember(tx, { tenantId, programme, name, email, channel: 'web', loyalty: false })
    return { id: member.id, session: await newSession(tx, member), email }
  })
}
/** An office-issued voucher and its code (read sealed from its row: only its holder would have it). */
async function issue(body = {}, client = owner, design = money) {
  const out = await ok(client.post('/api/vouchers/issue', { design_id: design.id, amount_pence: 2500, count: 1, paid_by: 'bank_transfer', ...body }))
  const row = await voucherRow(out.vouchers[0].id)
  return { ...row, code: formatCode(unseal(row.code_secret)) }
}
/** A website purchase, signed in as `session` (or a guest), paid through the stand-in Stripe: the voucher row with its code. */
async function webBuy(body, session = null) {
  const r = await call('POST', `/voucher-api/t/${SLUG}/purchases`, { body, session })
  assert.equal(r.status, 201, r.body)
  fake.succeed(r.json.payment.payment_intent)
  const c = await call('POST', `/voucher-api/t/${SLUG}/purchases/${r.json.sale_id}/confirm`, { body: { k: r.json.k } })
  assert.equal(c.json?.status, 'paid', c.body)
  const [row] = await sql`SELECT * FROM vouchers WHERE sale_id = ${r.json.sale_id}`
  return { ...row, code: formatCode(unseal(row.code_secret)) }
}
const purchase = over => ({
  design_id: money.id, amount_pence: 5000, for_me: false, recipient: { name: 'Remy Recipient', email: 'remy@account.test' },
  from_name: 'Bea', message: 'For you', buyer: { name: 'Bea Buyer', email: 'bea@account.test' }, consent: { terms: true, marketing: false }, ...over,
})

before(async () => {
  fake = await startFakeStripe()
  env.STRIPE_API_URL = fake.base
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures A')
  const fb = await fillTenant(B.owner, ids.b, { mark: 'Yyc', slug: 'yyc' })
  assert.deepEqual(fb.failed, [], 'fixtures B')
  owner = as(A.owner, ids.a)
  bOwner = as(B.owner, ids.b)
  await ok(as(PLATFORM, null).put('/api/platform/stripe', { secret: PLATFORM_KEY, publishable: 'pk_test_pub_9012', webhook: 'whsec_test_vouchers_account' }))
  const link = await ok(owner.post('/api/stripe/connect', { return_url: 'https://office.macaroonie.com/vouchers' }))
  fake.enable(link.url.split('/').at(-1))
  await ok(owner.post('/api/stripe/refresh', {}))
  money = (await ok(owner.get('/api/vouchers/designs'))).find(d => d.kind === 'money' && d.status === 'on_sale')
  bMoney = (await ok(bOwner.get('/api/vouchers/designs'))).find(d => d.kind === 'money' && d.status === 'on_sale')
  assert.ok(money && bMoney, 'the fixtures\' designs')
  // Guest accounts open on both (the fixtures leave them as the loyalty fixture has them).
  await withTenant(ids.a, tx => setAccountsOpen(tx, ids.a, true))
  await withTenant(ids.b, tx => setAccountsOpen(tx, ids.b, true))
})
after(async () => { await closeApp(); await fake?.close() })

test('signed out, another tenant\'s session, accounts closed: refused', async () => {
  assert.equal((await mine(null)).status, 401)
  assert.equal((await mine('ls_' + 'x'.repeat(32))).json?.code, 'signed_out')
  const bGuest = await account('bee@account.test', 'Bee', ids.b)
  assert.equal((await mine(bGuest.session)).status, 401, 'B\'s session on A\'s site')
  assert.equal((await mine(bGuest.session, B_SLUG)).status, 200)
  // B with the programme off and Vouchers' guest accounts off: closed.
  await withTenant(ids.b, async tx => {
    await tx`UPDATE loyalty_programmes SET enabled = false WHERE tenant_id = ${ids.b}`
    await setAccountsOpen(tx, ids.b, false)
  })
  const closed = await mine(bGuest.session, B_SLUG)
  assert.deepEqual([closed.status, closed.json?.code], [404, 'accounts'])
  // Open for vouchers with the programme off: the account says so (the balance block shows the account's own page then).
  await withTenant(ids.b, tx => setAccountsOpen(tx, ids.b, true))
  const open = await mine(bGuest.session, B_SLUG)
  assert.equal(open.status, 200, open.body)
  assert.deepEqual(open.json.account, { loyalty: false })
})

test('the attach rule: a gift attaches to its recipient\'s account once it has gone, never early, never to its buyer', async () => {
  const remy = await account('remy.attach@account.test', 'Remy')
  const bea = await account('bea.attach@account.test', 'Bea')
  const now = await issue({ buyer: { name: 'Bea', email: bea.email }, recipient: { name: 'Remy', email: remy.email } })
  const today = localDay(new Date(), 'Europe/London')
  const later = await issue({ buyer: { name: 'Bea', email: bea.email }, recipient: { name: 'Remy', email: remy.email }, deliver_on: laterDay(today, 20) })
  // Listed twice at the same moment (two tabs): both answer, one attaches it.
  const [r, r2] = await Promise.all([mine(remy.session), mine(remy.session)])
  assert.equal(r.status, 200, r.body)
  assert.equal(r2.status, 200, r2.body)
  assert.deepEqual([...r.json.attached, ...r2.json.attached], [now.id], 'attached once')
  // The other list sees it once the first has committed (or skipped the row it was attaching).
  const first = r.json.attached.length ? r : r2
  assert.deepEqual(first.json.held.map(v => v.id), [now.id], 'the gift that has gone; the birthday one waits')
  assert.equal(first.json.held[0].attached, true)
  assert.deepEqual((await mine(remy.session)).json.held.map(v => v.id), [now.id])
  assert.equal((await voucherRow(now.id)).holder_account_id, remy.id)
  assert.equal((await voucherRow(later.id)).holder_account_id, null)
  assert.deepEqual((await historyOf(now.id)).filter(h => h.kind === 'recipient').map(h => [h.created_by, h.note]), [['Guest account', ATTACHED_NOTE]])
  // Listed again: nothing more attached, no second history row.
  const again = await mine(remy.session)
  assert.deepEqual(again.json.attached, [])
  assert.equal((await historyOf(now.id)).filter(h => h.kind === 'recipient').length, 1)
  // The buyer's account: the gifts are never theirs (and office sales name no buyer account, so no gifts sent either).
  const b = await mine(bea.session)
  assert.deepEqual([b.json.held, b.json.gifts], [[], []])
  // Its send time passes: it attaches then.
  await sql`UPDATE vouchers SET deliver_at = now() - interval '1 minute' WHERE id = ${later.id}`
  assert.deepEqual((await mine(remy.session)).json.attached, [later.id])
  // Bought for themselves (no recipient email): the buyer's email is the holder's.
  const self = await issue({ buyer: { name: 'Bea', email: bea.email } })
  assert.deepEqual((await mine(bea.session)).json.held.map(v => v.id), [self.id])
  // A gift that went to its recipient, whose email the office took off since: never the buyer's.
  const sent = await issue({ buyer: { name: 'Bea', email: 'bea.second@account.test' }, recipient: { name: 'Kit', email: 'kit@account.test' } })
  await sql`UPDATE voucher_emails SET sent_at = now() WHERE voucher_id = ${sent.id} AND to_role = 'recipient'`
  await ok(owner.patch(`/api/vouchers/${sent.id}/recipient`, { email: null }))
  const second = await account('bea.second@account.test', 'Bea Two')
  assert.deepEqual((await mine(second.session)).json.held, [], 'the buyer never takes it over')
  // A voucher not sold (a website purchase not paid yet) never attaches.
  const pending = await call('POST', `/voucher-api/t/${SLUG}/purchases`, { body: purchase({ for_me: true, recipient: null, from_name: null, message: null, buyer: { name: 'Pat', email: 'pat@account.test' } }) })
  assert.equal(pending.status, 201, pending.body)
  const pat = await account('pat@account.test', 'Pat')
  assert.deepEqual((await mine(pat.session)).json.held, [])
})

test('held vouchers in full; gifts sent with the delivery, status and expiry, never the balance', async () => {
  const bea = await account('bea.web@account.test', 'Bea')
  const remy = await account('remy.web@account.test', 'Remy')
  const today = localDay(new Date(), 'Europe/London')
  // Bea, signed in, buys a gift for Remy (sent now) and one for later, and one for herself.
  const g = await webBuy(purchase({ recipient: { name: 'Remy Web', email: remy.email }, buyer: { name: 'Bea', email: bea.email } }), bea.session)
  const later = await webBuy(purchase({ recipient: { name: 'Sky Later', email: 'sky@account.test' }, deliver_on: laterDay(today, 9), buyer: { name: 'Bea', email: bea.email } }), bea.session)
  const own = await webBuy(purchase({ for_me: true, recipient: null, from_name: null, message: null, buyer: { name: 'Bea', email: bea.email } }), bea.session)
  await ok(owner.post(`/api/vouchers/${g.id}/adjust`, { amount_pence: -1200, reason: 'Spent offline' }))
  const b = await mine(bea.session)
  assert.equal(b.status, 200, b.body)
  assert.deepEqual(b.json.held.map(v => v.id), [own.id], 'her own voucher')
  assert.equal(b.json.held[0].balance_pence, 5000)
  assert.equal(b.json.held[0].can_show_code, true)
  const gifts = Object.fromEntries(b.json.gifts.map(x => [x.id, x]))
  assert.deepEqual(Object.keys(gifts).sort(), [g.id, later.id].sort())
  assert.equal(gifts[g.id].recipient_first_name, 'Remy')
  assert.equal(gifts[g.id].value_words, '£50')
  assert.equal(gifts[g.id].status_words, 'Active')
  assert.match(gifts[g.id].expiry_words, /^Can be spent until /)
  assert.equal(gifts[later.id].delivery, 'waiting')
  assert.match(gifts[later.id].delivery_words, /^Sending on /)
  for (const x of b.json.gifts) {
    for (const k of ['balance_pence', 'uses_left', 'history', 'code', 'code_hint', 'left_words']) assert.ok(!(k in x), k)
    assert.ok(!JSON.stringify(x).includes('@'), 'no email')
  }
  // Remy holds the gift in full: what is left, the history, where and how.
  const r = await mine(remy.session)
  const held = r.json.held.find(v => v.id === g.id)
  assert.ok(held, 'attached to Remy')
  assert.equal(held.balance_pence, 3800)
  assert.equal(held.left_words, 'left of £50')
  assert.deepEqual(held.history.map(h => h.words), ['Adjusted', 'Bought'])
  assert.equal(held.valid_at, 'all our venues')
  assert.ok(!JSON.stringify(held).includes('For you') && !JSON.stringify(held).includes('Bea'), 'no message, no buyer')
})

test('Add a voucher: the holder\'s email only; a buyer can\'t take a gift over; tries are counted', async () => {
  await sql`DELETE FROM voucher_tries WHERE key LIKE 'look-%'`
  const v = await issue({ buyer: { name: 'Bea', email: 'bea.add@account.test' }, recipient: { name: 'Rio', email: 'rio.work@account.test' } })
  // Rio signs in with another email of theirs and adds it with the code and the email it was sent to.
  const rio = await account('rio.home@account.test', 'Rio')
  assert.deepEqual((await mine(rio.session)).json.held, [], 'not sent to this email: not attached')
  const bea = await account('bea.add@account.test', 'Bea')
  const refused = await add(bea.session, v.code, 'bea.add@account.test')
  assert.deepEqual([refused.status, refused.json?.error], [404, LOOKUP_WRONG], 'the buyer\'s email on a gift')
  assert.equal((await voucherRow(v.id)).holder_account_id, null)
  assert.equal((await add(rio.session, v.code, 'someone@account.test')).status, 404, 'a wrong email')
  assert.equal((await add(rio.session, 'NOT-A-CODE', 'rio.work@account.test')).status, 404)
  const [{ n: counted }] = await sql`SELECT count(*)::int AS n FROM voucher_tries WHERE tenant_id = ${ids.a} AND key = ${'look-code:' + v.code_hash} AND failures = 2`
  assert.equal(counted, 1, 'the code\'s failures counted, as the look-up\'s')
  const added = await add(rio.session, v.code, 'Rio.Work@account.test')
  assert.equal(added.status, 200, added.body)
  assert.equal(added.json.added, v.id)
  assert.deepEqual(added.json.held.map(x => x.id), [v.id])
  assert.equal((await voucherRow(v.id)).holder_account_id, rio.id)
  assert.deepEqual((await historyOf(v.id)).filter(h => h.kind === 'recipient').map(h => h.note), [ADDED_NOTE])
  // Added again: nothing new.
  await add(rio.session, v.code, 'rio.work@account.test')
  assert.equal((await historyOf(v.id)).filter(h => h.kind === 'recipient').length, 1)
  // Another account with the holder's email moves it (the code and the holder's email are the proof).
  const other = await account('rio.phone@account.test', 'Rio phone')
  assert.equal((await add(other.session, v.code, 'rio.work@account.test')).status, 200)
  assert.deepEqual((await mine(rio.session)).json.held, [], 'moved')
  // Another tenant's code on this site: one answer.
  const bv = await issue({ recipient: { name: 'Rio', email: 'rio.work@account.test' } }, bOwner, bMoney)
  assert.equal((await add(rio.session, bv.code, 'rio.work@account.test')).status, 404)
  await sql`DELETE FROM voucher_tries WHERE key LIKE 'look-%'`
})

test('Show code: a voucher this account holds, while it can be spent', async () => {
  const sam = await account('sam.code@account.test', 'Sam')
  const v = await issue({ recipient: { name: 'Sam', email: sam.email } })
  await mine(sam.session)
  const c = await showCode(sam.session, v.id)
  assert.equal(c.status, 200, c.body)
  assert.equal(c.json.code, v.code)
  assert.equal(c.json.qr, 'MV1.' + v.code.replace(/-/g, ''))
  assert.match(c.json.page_url, /^\/v\/[A-Za-z0-9_-]{32}$/)
  const other = await account('other.code@account.test', 'Other')
  assert.equal((await showCode(other.session, v.id)).status, 404, 'another account\'s voucher')
  assert.equal((await showCode(sam.session, 'not-an-id')).status, 404)
  const bGuest = await account('sam.code@account.test', 'Sam B', ids.b)
  assert.equal((await showCode(bGuest.session, v.id, B_SLUG)).status, 404, 'A\'s voucher on B\'s site')
  await ok(owner.post(`/api/vouchers/${v.id}/freeze`, { reason: 'Checking' }))
  assert.equal((await showCode(sam.session, v.id)).status, 404, 'on hold: no code to spend')
  const listed = (await mine(sam.session)).json.held.find(x => x.id === v.id)
  assert.deepEqual([listed.status_words, listed.can_show_code], ['On hold', false])
})

test('deleting the account forgets only that person\'s details, by role, and the gift still works', async () => {
  const bea = await account('bea.gone@account.test', 'Bea Gone')
  const remy = await account('remy.stays@account.test', 'Remy Stays')
  const today = localDay(new Date(), 'Europe/London')
  // Bea, signed in, buys a gift for Remy sent later (its email still waiting), and Remy holds an older one from her.
  const g = await webBuy(purchase({ recipient: { name: 'Remy Stays', email: remy.email }, deliver_on: laterDay(today, 5), buyer: { name: 'Bea Gone', email: bea.email }, message: 'Love, Bea' }), bea.session)
  assert.equal((await voucherRow(g.id)).buyer_account_id, bea.id)
  const del = await call('POST', `/loyalty-api/t/${SLUG}/me/delete`, { session: bea.session, body: { confirm: 'DELETE' } })
  assert.equal(del.status, 200, del.body)
  const after = await voucherRow(g.id)
  assert.equal(after.buyer_account_id, null, 'the account link')
  assert.equal(after.buyer_name, null)
  assert.equal(after.buyer_email_hash, null)
  assert.equal(after.from_name, null)
  assert.equal(after.message, null, 'the message is both people\'s')
  assert.equal(after.recipient_name, 'Remy Stays', 'the recipient keeps theirs')
  assert.equal(unseal(after.recipient_email_secret), remy.email)
  assert.equal(after.status, 'active')
  const [sale] = await sql`SELECT * FROM voucher_sales WHERE id = ${g.sale_id}`
  assert.deepEqual([sale.buyer_name, sale.account_id, sale.buyer_email_hash], [null, null, null], 'the buyer on the sale')
  // The gift still reaches Remy, and Remy's email still opens it.
  const [email] = await sql`SELECT * FROM voucher_emails WHERE voucher_id = ${g.id} AND to_role = 'recipient'`
  assert.ok(email.to_secret && !email.failed_at, 'the recipient\'s email still waits')
  assert.equal((await lookUp(g.code, remy.email)).json?.level, 'holder')
  assert.ok((await historyOf(g.id)).some(h => h.kind === 'forgotten'))
  // Remy deletes theirs: the recipient's details go, the figures stay.
  const own = await issue({ recipient: { name: 'Remy Stays', email: remy.email }, buyer: { name: 'Kai', email: 'kai.keeps@account.test' } })
  await mine(remy.session)
  assert.equal((await voucherRow(own.id)).holder_account_id, remy.id)
  assert.equal((await call('POST', `/loyalty-api/t/${SLUG}/me/delete`, { session: remy.session, body: { confirm: 'DELETE' } })).status, 200)
  const r = await voucherRow(own.id)
  assert.deepEqual([r.holder_account_id, r.recipient_name, r.recipient_email_hash], [null, null, null])
  assert.equal(r.buyer_name, 'Kai', 'the buyer keeps theirs')
  assert.equal(r.balance_pence, 2500)
})

test('staff erasing an account forgets its voucher people too', async () => {
  const ana = await account('ana.erased@account.test', 'Ana')
  const v = await issue({ recipient: { name: 'Ana', email: ana.email }, buyer: { name: 'Lou', email: 'lou.keeps@account.test' } })
  await mine(ana.session)
  await ok(owner.post(`/api/loyalty/members/${ana.id}/erase`, { confirm: 'ERASE' }))
  const r = await voucherRow(v.id)
  assert.deepEqual([r.holder_account_id, r.recipient_name, r.recipient_email_hash], [null, null, null])
  assert.equal(r.buyer_name, 'Lou')
})

// ── Review fixes (30 Nov 2026) ───────────────────────────────────────────────

/** The gift's email to its recipient has gone (the email job's sent row and delivered_at, as sendOne() leaves them). */
async function sentToRecipient(id) {
  await sql`UPDATE voucher_emails SET sent_at = now() WHERE voucher_id = ${id} AND to_role = 'recipient' AND sent_at IS NULL`
  await sql`UPDATE vouchers SET delivered_at = now() WHERE id = ${id}`
}

test('a new code takes the voucher off an account that added it with another email; the holder\'s own account keeps it', async () => {
  await sql`DELETE FROM voucher_tries WHERE key LIKE 'look-%'`
  const remy = await account('remy.exposed@account.test', 'Remy')
  const eve = await account('eve.exposed@account.test', 'Eve')
  const v = await issue({ buyer: { name: 'Kai', email: 'kai.exposed@account.test' }, recipient: { name: 'Remy', email: remy.email } })
  await sentToRecipient(v.id)
  // The email with Remy's code is forwarded and Eve sees it: she adds it with the code and Remy's email.
  assert.equal((await add(eve.session, v.code, remy.email)).status, 200)
  assert.equal((await voucherRow(v.id)).holder_account_id, eve.id)
  // Remy reports the code exposed and the office taps New code: emailed to Remy, never shown.
  const re = await ok(owner.post(`/api/vouchers/${v.id}/reissue`, {}))
  assert.equal(re.code, null)
  const row = await voucherRow(v.id)
  assert.equal(row.holder_account_id, null, 'off the account that took it with the old code')
  assert.equal((await showCode(eve.session, v.id)).status, 404, 'the new code never reaches that account')
  assert.deepEqual((await mine(eve.session)).json.held, [])
  assert.match((await historyOf(v.id)).find(h => h.kind === 'reissue').note, /guest account/)
  // Remy's own account (its email is the holder's) takes it and shows the new code.
  const r = await mine(remy.session)
  assert.deepEqual(r.json.attached, [v.id])
  const c = await showCode(remy.session, v.id)
  assert.equal(c.status, 200, c.body)
  assert.equal(c.json.code, formatCode(unseal(row.code_secret)))
  // Another new code: the holder's own account keeps it.
  await ok(owner.post(`/api/vouchers/${v.id}/reissue`, {}))
  assert.equal((await voucherRow(v.id)).holder_account_id, remy.id)
  assert.equal((await showCode(remy.session, v.id)).status, 200)
  // An account that bought a voucher for itself keeps it too, whatever email it was bought with.
  const pia = await account('pia.self@account.test', 'Pia')
  const own = await webBuy(purchase({ for_me: true, recipient: null, from_name: null, message: null, buyer: { name: 'Pia', email: 'pia.other@account.test' } }), pia.session)
  assert.equal((await voucherRow(own.id)).holder_account_id, pia.id)
  await ok(owner.post(`/api/vouchers/${own.id}/reissue`, {}))
  assert.equal((await voucherRow(own.id)).holder_account_id, pia.id)
  await sql`DELETE FROM voucher_tries WHERE key LIKE 'look-%'`
})

test('deleting an account that added someone else\'s voucher takes it off the account only: the person it is for keeps their details (D21)', async () => {
  await sql`DELETE FROM voucher_tries WHERE key LIKE 'look-%'`
  const v = await issue({ buyer: { name: 'Kai', email: 'kai.two@account.test' }, recipient: { name: 'Remy Two', email: 'remy2@account.test' }, message: 'Happy birthday' })
  await sentToRecipient(v.id)
  assert.equal((await lookUp(v.code, 'remy2@account.test')).json?.level, 'holder')
  const carol = await account('carol.adds@account.test', 'Carol')
  assert.equal((await add(carol.session, v.code, 'remy2@account.test')).status, 200)
  const del = await call('POST', `/loyalty-api/t/${SLUG}/me/delete`, { session: carol.session, body: { confirm: 'DELETE' } })
  assert.equal(del.status, 200, del.body)
  const after = await voucherRow(v.id)
  assert.equal(after.holder_account_id, null, 'the account link goes with the account')
  assert.deepEqual([after.recipient_name, after.message, after.buyer_name], ['Remy Two', 'Happy birthday', 'Kai'], 'nobody\'s details but the account\'s')
  assert.ok(after.recipient_email_hash)
  assert.ok(!(await historyOf(v.id)).some(h => h.kind === 'forgotten'), 'nobody was forgotten on it')
  assert.equal((await lookUp(v.code, 'remy2@account.test')).json?.level, 'holder', 'Remy still checks it with his email')
  // His own account takes it now.
  const remy = await account('remy2@account.test', 'Remy Two')
  assert.deepEqual((await mine(remy.session)).json.attached, [v.id])
  await sql`DELETE FROM voucher_tries WHERE key LIKE 'look-%'`
})

test('forgetting the person a voucher is for leaves the account that added it, and that account\'s own vouchers, alone', async () => {
  await sql`DELETE FROM voucher_tries WHERE key LIKE 'look-%'`
  const v = await issue({ buyer: { name: 'Kai', email: 'kai.three@account.test' }, recipient: { name: 'Rory', email: 'rory@account.test' } })
  await sentToRecipient(v.id)
  const cleo = await account('cleo.adds@account.test', 'Cleo')
  const hers = await issue({ buyer: { name: 'Cleo', email: cleo.email } })
  assert.deepEqual((await mine(cleo.session)).json.held.map(x => x.id), [hers.id])
  assert.equal((await add(cleo.session, v.code, 'rory@account.test')).status, 200)
  // The office forgets Rory as the recipient on this voucher.
  const f = await ok(owner.post(`/api/vouchers/${v.id}/forget`, { role: 'recipient', confirm: 'FORGET' }))
  assert.deepEqual([f.recipient_name, f.recipient_email_hint, f.buyer_name], [null, null, 'Kai'])
  assert.equal((await voucherRow(v.id)).holder_account_id, cleo.id, 'the account that holds it isn\'t Rory\'s')
  const h = await voucherRow(hers.id)
  assert.deepEqual([h.buyer_name, h.holder_account_id], ['Cleo', cleo.id], 'Cleo\'s own voucher isn\'t Rory\'s to forget')
  // A gift Bea bought signed in, then added with its recipient's email: not one person, so forgetting Bea leaves the recipient.
  const bea = await account('bea.adds@account.test', 'Bea')
  const g = await webBuy(purchase({ recipient: { name: 'Remy Three', email: 'remy3@account.test' }, buyer: { name: 'Bea', email: bea.email } }), bea.session)
  assert.equal((await add(bea.session, g.code, 'remy3@account.test')).status, 200)
  const d = await ok(owner.get(`/api/vouchers/${g.id}`))
  assert.equal(d.same_person, false, 'the buyer\'s account holds it, but the email is the recipient\'s')
  const fb = await ok(owner.post(`/api/vouchers/${g.id}/forget`, { role: 'buyer', confirm: 'FORGET' }))
  assert.deepEqual([fb.buyer_name, fb.recipient_name], [null, 'Remy Three'])
  assert.equal((await voucherRow(g.id)).holder_account_id, null, 'Bea\'s account link goes with her')
  await sql`DELETE FROM voucher_tries WHERE key LIKE 'look-%'`
})

test('a gift cancelled before it went never attaches to its recipient; one cancelled after it went does', async () => {
  const rae = await account('rae.cancel@account.test', 'Rae')
  const today = localDay(new Date(), 'Europe/London')
  const people = { buyer: { name: 'Bo', email: 'bo.cancel@account.test' }, recipient: { name: 'Rae', email: rae.email } }
  // For a later day, refunded before it: its day then passes.
  const later = await issue({ ...people, deliver_on: laterDay(today, 10) })
  await ok(owner.post(`/api/vouchers/${later.id}/cancel`, { reason: 'Refunded', confirm: 'CANCEL' }))
  await sql`UPDATE vouchers SET deliver_at = now() - interval '1 minute' WHERE id = ${later.id}`
  // For now, cancelled before the email job sent it.
  const now = await issue(people)
  await ok(owner.post(`/api/vouchers/${now.id}/cancel`, { reason: 'Refunded', confirm: 'CANCEL' }))
  const r = await mine(rae.session)
  assert.deepEqual([r.json.attached, r.json.held], [[], []], 'never sent to Rae, so never hers')
  assert.equal((await voucherRow(later.id)).holder_account_id, null)
  assert.ok(!(await historyOf(now.id)).some(h => h.kind === 'recipient'))
  // Sent, then cancelled: it reached Rae, so it is hers, cancelled.
  const went = await issue(people)
  await sentToRecipient(went.id)
  await ok(owner.post(`/api/vouchers/${went.id}/cancel`, { reason: 'Refunded', confirm: 'CANCEL' }))
  const r2 = await mine(rae.session)
  assert.deepEqual(r2.json.attached, [went.id])
  assert.equal(r2.json.held[0].status_words, 'Cancelled')
  assert.equal(r2.json.held[0].expiry_words, '', 'a cancelled voucher is never "can be spent until"')
})

test('gifts sent: where each is on its way, cancelled ones and emails that never arrived too', async () => {
  const una = await account('una.gifts@account.test', 'Una')
  const today = localDay(new Date(), 'Europe/London')
  const buyer = { name: 'Una', email: una.email }
  const later = await webBuy(purchase({ recipient: { name: 'Lee Later', email: 'lee@account.test' }, deliver_on: laterDay(today, 10), buyer }), una.session)
  const now = await webBuy(purchase({ recipient: { name: 'Max Now', email: 'max@account.test' }, buyer }), una.session)
  const gifts = async () => Object.fromEntries((await mine(una.session)).json.gifts.map(g => [g.id, [g.delivery, g.delivery_words, g.status_words]]))
  let g = await gifts()
  assert.equal(g[later.id][0], 'waiting')
  assert.match(g[later.id][1], /^Sending on /)
  assert.deepEqual(g[now.id], ['sending', 'On its way', 'Active'])
  // Refunded before its day: it will never go.
  await ok(owner.post(`/api/vouchers/${later.id}/cancel`, { reason: 'Refunded', confirm: 'CANCEL' }))
  // The provider refused the other's email every try.
  await sql`UPDATE voucher_emails SET failed_at = now(), last_error = 'Refused' WHERE voucher_id = ${now.id} AND to_role = 'recipient'`
  g = await gifts()
  assert.deepEqual(g[later.id], ['not_sent', 'Not sent: it was cancelled', 'Cancelled'])
  assert.equal(g[now.id][0], 'not_sent')
  assert.match(g[now.id][1], /didn't go through/)
  // Sent again by the office, and gone this time.
  await ok(owner.post(`/api/vouchers/${now.id}/resend`, {}))
  assert.equal((await gifts())[now.id][0], 'sending', 'a new email is on its way')
  await sentToRecipient(now.id)
  assert.equal((await gifts())[now.id][0], 'sent')
})

test('a voucher never sold is nobody\'s: the office\'s cancel while it waited for its payment leaves nothing to attach or look up (web merge fixes)', async () => {
  const email = 'nia.never@account.test'
  const r = await call('POST', `/voucher-api/t/${SLUG}/purchases`, {
    body: purchase({ for_me: true, recipient: null, from_name: null, message: null, buyer: { name: 'Nia Never', email } }),
  })
  assert.equal(r.status, 201, r.body)
  const [v] = await sql`SELECT * FROM vouchers WHERE sale_id = ${r.json.sale_id}`
  const code = formatCode(unseal(v.code_secret))
  await ok(owner.post(`/api/vouchers/${v.id}/cancel`, { reason: 'Asked us to stop it', confirm: 'CANCEL' }))
  // The guest makes an account with the email they bought with: nothing attaches, nothing is held.
  const nia = await account(email, 'Nia')
  const m = await mine(nia.session)
  assert.equal(m.status, 200, m.body)
  assert.deepEqual([m.json.attached, m.json.held, m.json.gifts], [[], [], []])
  assert.equal((await voucherRow(v.id)).holder_account_id, null)
  // The look-up with its code and that email: the one answer.
  const look = await lookUp(code, email)
  assert.deepEqual([look.status, look.json?.error], [404, LOOKUP_WRONG])
  // Nor can it be added to the account with them.
  assert.equal((await add(nia.session, code, email)).status, 404)
})

test('Add a voucher waiting on that voucher (the office\'s refund holds it through Stripe) never holds up another guest\'s look-up (web merge fixes)', async () => {
  const held = await issue({ buyer: { name: 'Hal Held', email: 'hal.held@account.test' } })
  const other = await issue({ buyer: { name: 'Oli Other', email: 'oli.other@account.test' } })
  const hal = await account('hal.held@account.test', 'Hal')
  // The voucher's row held for 3 s, as refundSale() holds it while Stripe answers.
  let locked
  const gotLock = new Promise(r => { locked = r })
  const holding = sql.begin(async tx => {
    await tx`SELECT id FROM vouchers WHERE id = ${held.id} FOR UPDATE`
    locked()
    await new Promise(r => setTimeout(r, 3000))
  })
  await gotLock
  const adding = add(hal.session, held.code, 'hal.held@account.test')
  await new Promise(r => setTimeout(r, 300))
  const t0 = Date.now()
  const look = await lookUp(other.code, 'oli.other@account.test')
  const took = Date.now() - t0
  await holding
  const added = await adding
  assert.equal(look.status, 200, look.body)
  assert.ok(took < 1500, 'another guest\'s look-up of another voucher waited ' + took + ' ms')
  assert.equal(added.status, 200, added.body)
  assert.deepEqual(added.json.held.map(v => v.id), [held.id], 'the add went through once the row was free')
})
