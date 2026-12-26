// Loyalty (migration 211): the programme and its switches, rewards and stamp
// cards (another tenant's dishes dropped), the web app's emailed code
// sign-in and join (welcome points), a till earning points and stamps when a
// check closes and spending a reward the server reserved (used once, put back
// when its discount comes off, refunds taking points back), a kiosk finding
// a member by card only and seeing a first name, online orders spending a
// reward and earning when completed, staff adjustments and gifts, export and
// erasure, and other tenants, viewers and signed-out guests refused.
// Guest accounts (migration 325): with the programme off and accounts open
// for gift vouchers, guests sign in and make an account only (no card, no
// points, the account page on loyalty.<root>/<slug>); with it on, an account
// only is found at the till and asked to join, earns nothing until it joins
// and nothing for a sale before, and gets the welcome points on joining; the
// till's and staff's join keep the form's phone, name and newsletter yes; a
// closed membership back on the account words is an account only whose
// earlier sales keep what they gave, less refunds; the report's Members and
// the Loyalty page count alike, and the members starter drills to the day
// each joined the programme.
// Names (docs/BUSINESS_NAMES.md, pull request 5): the joining words take
// {brand} and {legal_name}, are checked before they are saved and refused in
// words, and are shown and recorded with the group's names filled in by the
// names rule (the web app, the till's join form, the ordering page, the
// member's consent); the newsletter box left empty is the group's sentence;
// the join forms link to the group's privacy policy and record it; the
// card's brand follows a rename at once.
// The sign-in code email (the email designer's PR 4): the guest email
// designer's loyalty.code kind, with the programme's words or, for a gift
// voucher account, the account's; the code in the subject, the HTML and the
// plain-text part; the group's own design and Reset; the venue with email
// settings sends (mailVenue()).
import { test, before, after } from 'node:test'
import crypto from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join as joinPath, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { linkDevice } from './support/devices.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { ulid } from '../../shared/pos/ids.js'
import { tillDiscount, parseCardCode, normaliseReward, cardCode } from '../../shared/loyalty.js'
import { menuSaveBody } from '../src/routes/menus.js'
import { checkTotals } from '../../shared/pos/pricing.js'
import { settleCheck, settleOrder, sweepLoyalty, setAccountsOpen, linkNetworkIdentity } from '../src/services/loyaltySvc.js'
import { withTenant } from '../src/config/db.js'
import { env } from '../src/config/env.js'
import { runner, rowsOf, measures, LEVELS } from './support/reports.mjs'
import { STARTERS } from '../src/reports/starters/index.js'
import { CATALOGUE, listColumns } from '../src/reports/catalogue/index.js'
import { drillSpec } from '../../shared/reports/drill.js'

let ids, owner, mine, till, kiosk, staffId, dish, menuDish2
const sent = []
const realFetch = globalThis.fetch
const SLUG = 'zqx-site'

async function call(method, url, { body, headers = {} } = {}) {
  const app = await getApp()
  const res = await app.inject({
    method, url,
    headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    payload: body !== undefined ? JSON.stringify(body) : undefined,
  })
  let json = null
  try { json = res.json() } catch { json = null }
  return { status: res.statusCode, json, body: res.body, headers: res.headers, raw: res.rawPayload }
}
const device = (d, method, url, body) => call(method, url, { body, headers: { authorization: `Device ${d.device_id}.${d.secret}` } })
const guest = (session, method, path, body) => call(method, '/loyalty-api/t/' + SLUG + path, { body, headers: session ? { authorization: 'Loyalty ' + session } : {} })

const mailsTo = email => sent.filter(x => x.body.personalizations[0].to[0].email === email.toLowerCase())
/**
 * Asks for a code by email and gives the one that request sent. The email goes
 * after the answer, so the last one there may still be an earlier request's.
 */
async function askCode(email) {
  const before = mailsTo(email).length
  assert.equal((await guest(null, 'POST', '/code', { email })).status, 200)
  const end = Date.now() + 4000
  while (Date.now() < end) {
    const m = mailsTo(email)[before]
    if (m) return /(\d{6})/.exec(m.body.content[0].value.replace(/<[^>]+>/g, ' '))?.[1]
    await new Promise(r => setTimeout(r, 30))
  }
  return null
}

/** Join through the web app: code, verify, join (loyalty: the programme tick; left out = the programme's words; extra: more body keys). */
async function joinByWeb(email, name, { marketing = false, loyalty, extra = {} } = {}) {
  const code = await askCode(email)
  assert.ok(code, 'a code was emailed')
  const v = await guest(null, 'POST', '/verify', { email, code })
  assert.equal(v.status, 200, JSON.stringify(v.json))
  assert.ok(v.json.join_ticket, 'not a member yet: a join ticket')
  const j = await guest(null, 'POST', '/join', { ...extra, join_ticket: v.json.join_ticket, email, name, agreed: true, marketing, ...(loyalty === undefined ? {} : { loyalty }) })
  assert.equal(j.status, 201, JSON.stringify(j.json))
  return j.json
}

async function tillDoes(checkId, events) {
  const res = await device(till, 'POST', '/pos-api/events', { events: events.map(([type, payload]) => ({
    id: ulid(), type, payload, check_id: checkId, staff_id: staffId, client_at: new Date().toISOString(),
  })) })
  assert.equal(res.status, 200, JSON.stringify(res.json))
  return res.json
}
const allOk = r => assert.ok(r.results.every(x => x.ok), JSON.stringify(r.results))
const line = (item, qty = 1, price = 1250) => ({ id: ulid(), item_id: item.id, section_id: item.section_id, name: item.name, qty, unit_price: price, modifiers: [], vat_rate: 20 })
const memberRow = id => sql`SELECT * FROM loyalty_members WHERE id = ${id}`.then(r => r[0])
const ledgerOf = id => sql`SELECT kind, points, source_kind, source_id FROM loyalty_ledger WHERE member_id = ${id} ORDER BY created_at`.then(r => [...r])
const accounts = on => withTenant(ids.a, tx => setAccountsOpen(tx, ids.a, on))
const onHost = (hostname, url) => call('GET', url, { headers: { host: hostname + '.' + env.PUBLIC_ROOT_DOMAIN, 'x-forwarded-proto': 'https' } })
/** A till check with `member` on it, paid and closed: its id. */
async function paidCheck(member, pence = 2000, item = menuDish2) {
  const id = ulid()
  allOk(await tillDoes(id, [
    ['check.opened', { mode: 'counter' }],
    ['line.added', { line: line(item, 1, pence) }],
    ...(member ? [['check.member_set', { member: { id: member.id, no: member.member_no, name: member.name } }]] : []),
    ['payment.added', { payment: { id: ulid(), tender: 'cash', amount: pence, tendered: pence } }],
    ['check.closed', {}],
  ]))
  await settleCheck(ids.a, mine.ids.venue, id)
  return id
}
const redemption = id => sql`SELECT * FROM loyalty_redemptions WHERE id = ${id}`.then(r => r[0])
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 86400_000).toISOString().slice(0, 10)

before(async () => {
  ids = await resetAndSeed()
  mine = await fillTenant(A.owner, ids.a, { loyalty: false })
  assert.deepEqual(mine.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  await ok(as(B.owner, ids.b).patch('/api/website/tenant-site', { subdomain_slug: 'bqx-site' }))
  till = await linkDevice(owner, mine.ids.venue, { kind: 'terminal', name: 'Loyalty till' })
  kiosk = await linkDevice(owner, mine.ids.venue, { kind: 'kiosk', name: 'Loyalty kiosk' })
  staffId = mine.ids.staff
  const role = await ok(owner.post('/api/pos/roles', { name: 'Loyalty server', permissions: { refund: true, void: true } }))
  await ok(owner.put(`/api/pos/venues/${mine.ids.venue}/staff/${staffId}/pos`, { pos_role_id: role.id, pin: '5937' }))
  const items = await sql`SELECT id, section_id, name FROM menu_items WHERE tenant_id = ${ids.a} AND kind <> 'combo' ORDER BY name`
  dish = items[0]
  menuDish2 = items[1] || items[0]
  await ok(owner.post(`/api/email-templates/settings/${mine.ids.venue}`, { email_provider: 'sendgrid', provider_api_key: 'SG.loyalty-test', from_name: 'Ware', from_email: 'hello@ware.example' }))
  globalThis.fetch = async (url, opts) => {
    if (String(url).startsWith('https://api.sendgrid.com/')) {
      sent.push({ body: JSON.parse(opts.body) })
      return new Response('', { status: 202, headers: { 'x-message-id': 'sg' + sent.length } })
    }
    return realFetch(url, opts)
  }
})
after(async () => { globalThis.fetch = realFetch; await closeApp() })

let points100, freeDish, card
let alex, alexCheckOff

test('accounts with the programme off: sign in and make an account only, the account page; no card, no earning, no till look-ups', async () => {
  assert.equal((await guest(null, 'GET', '')).status, 404, 'the programme off and accounts closed')
  assert.equal((await guest(null, 'POST', '/code', { email: 'alex@zqx.test' })).status, 404)
  assert.equal((await onHost('loyalty', '/' + SLUG)).status, 404, 'no account page yet')
  const opened = await accounts(true)
  assert.equal(opened.enabled, false)
  assert.equal(opened.accounts_open, true)
  const info = await guest(null, 'GET', '')
  assert.equal(info.status, 200, JSON.stringify(info.json))
  assert.deepEqual(info.json.account, { loyalty: false, vouchers: true })
  assert.equal(info.json.points, null, 'nothing of the programme is shown')
  assert.deepEqual([info.json.rewards, info.json.stamp_cards, info.json.wallet], [[], [], { apple: false, google: false }])
  // The names rule: no Brand name, so the Account name ("Thai House").
  assert.equal(info.json.signup.account_terms_text,
    'I agree to make an account with Thai House. My name and email are used to keep my vouchers. I can delete my account at any time.')
  assert.equal(info.json.brand.name, 'Thai House')
  assert.equal(info.json.signup.privacy_url, null, 'no published Privacy page: no link')
  // The code email speaks of the account, not loyalty.
  sent.length = 0
  // The programme's tick is sent (a form loaded earlier): with it off, an account only all the same.
  const made = await joinByWeb('alex@zqx.test', 'Alex Kim', { loyalty: true })
  assert.match(sent[0].body.subject, /account code/)
  alex = made.member
  assert.equal(alex.account_only, true)
  assert.deepEqual(alex.parts, { card: false, points: false, stamps: false, rewards: false, wallet: false, join: false, vouchers: true })
  assert.equal(alex.card_code, undefined, 'no card')
  assert.equal(alex.points, undefined, 'no points')
  assert.equal(alex.member_no, undefined)
  assert.deepEqual(alex.history, [])
  const row = await memberRow(alex.id)
  assert.equal(row.loyalty_joined_at, null, 'an account only')
  assert.equal(row.points, 0)
  assert.match(row.consent.account.text, /make an account with/)
  assert.equal(row.consent.terms, undefined, 'the programme\'s words weren\'t agreed to')
  assert.deepEqual(await ledgerOf(alex.id), [], 'no welcome points while the programme is off')
  const me = await guest(made.session, 'GET', '/me')
  assert.equal(me.status, 200)
  assert.equal(me.json.account_only, true)
  assert.equal(me.json.name, 'Alex Kim')
  assert.equal((await guest(made.session, 'POST', '/me/join-loyalty', { agreed: true })).status, 422, 'no programme to join')
  assert.equal((await guest(made.session, 'POST', '/me/wallet/apple')).status, 404)
  const forOrder = await guest(made.session, 'GET', '/me/rewards')
  assert.deepEqual([forOrder.json.rewards, forOrder.json.member.in_programme], [[], false])
  const exp = await guest(made.session, 'GET', '/me/export')
  assert.equal(exp.json.account.in_programme, false)
  assert.match(exp.json.account.account_consent.text, /make an account with/)
  // The account page: loyalty.<root>/<slug> without a published site; the site's own /loyalty stays the programme's.
  const page = await onHost('loyalty', '/' + SLUG)
  assert.equal(page.status, 200, page.body.slice(0, 200))
  assert.match(page.body, /<title>Your account/)
  assert.match(page.body, /mountLoyalty\(/)
  const manifest = await onHost('loyalty', '/' + SLUG + '/manifest.webmanifest')
  assert.equal(JSON.parse(manifest.body).short_name, 'Your account')
  assert.equal((await onHost(SLUG, '/loyalty/manifest.webmanifest')).status, 404, 'the site\'s /loyalty is the programme\'s only')
  // The till looks nobody up while the programme is off, and a check earns nothing.
  assert.equal((await device(till, 'POST', '/pos-api/loyalty/lookup', { q: 'alex@zqx.test' })).status, 422)
  assert.equal((await device(till, 'POST', '/pos-api/loyalty/members', { name: 'Till Guest', email: 'till.guest@zqx.test', agreed: true })).status, 422, 'and joins nobody')
  alexCheckOff = await paidCheck(alex)
  assert.equal((await memberRow(alex.id)).points, 0)
  assert.deepEqual(await ledgerOf(alex.id), [])
  // Staff see an account only in the list, and can't join them while the programme is off.
  const list = await ok(owner.get('/api/loyalty/members?programme=account'))
  assert.deepEqual(list.members.map(m => [m.id, m.in_programme]), [[alex.id, false]])
  assert.equal((await ok(owner.get('/api/loyalty/members?programme=in'))).total, 0)
  assert.equal((await owner.post(`/api/loyalty/members/${alex.id}/join-loyalty`, { agreed: true })).status, 422)
  assert.equal((await owner.post(`/api/loyalty/members/${alex.id}/adjust`, { points: 10, note: 'x' })).status, 409, 'no points for an account only')
  // Closed again: signed out of everything.
  await accounts(false)
  assert.equal((await guest(null, 'GET', '')).status, 404)
  assert.equal((await guest(made.session, 'GET', '/me')).status, 404)
  assert.equal((await onHost('loyalty', '/' + SLUG)).status, 404)
})

test('the programme: off at first, switched on with its settings; who may see and change it', async () => {
  const first = await ok(owner.get('/api/loyalty/programme'))
  assert.equal(first.programme.enabled, false)
  assert.equal((await guest(null, 'GET', '')).status, 404, 'closed while off')
  const put = await ok(owner.put('/api/loyalty/programme', { enabled: true, settings: {
    name: 'Zqx Club', points: { per_pound: 10, welcome: 50 },
    features: { points: true, stamps: true, rewards: true, web_app: true, network: true },
    venue_ids: [mine.ids.venue, '00000000-0000-4000-8000-000000000000'],
  } }))
  assert.equal(put.enabled, true)
  assert.equal(put.settings.features.network, false, 'the Macaroonie-wide programme isn\'t open yet')
  assert.deepEqual(put.settings.venue_ids, [mine.ids.venue], 'unknown venue ids dropped')
  // Every venue takes part again.
  await ok(owner.put('/api/loyalty/programme', { enabled: true, settings: { ...put.settings, venue_ids: null } }))
  assert.equal((await as(A.viewer, ids.a).get('/api/loyalty/programme')).status, 403)
  assert.equal((await as(A.operator, ids.a).get('/api/loyalty/programme')).status, 200)
  assert.equal((await as(A.operator, ids.a).put('/api/loyalty/programme', { enabled: false, settings: {} })).status, 403)
  const b = await ok(as(B.owner, ids.b).get('/api/loyalty/programme'))
  assert.equal(b.programme.enabled, false, 'tenant B has its own programme')
})

test('rewards and stamp cards: another tenant\'s dishes are dropped; a used reward can\'t be deleted', async () => {
  // A dish of tenant B's to try to sneak onto A's reward and card.
  const theirs = as(B.owner, ids.b)
  const bMenu = await ok(theirs.post('/api/menus', { name: 'Their menu', slug: 'their-loyalty-menu' }))
  const bBody = menuSaveBody(await ok(theirs.get(`/api/menus/${bMenu.id}`)))
  bBody.sections = [{ id: crypto.randomUUID(), title: 'Mains', items: [{ id: crypto.randomUUID(), name: 'Their curry', price_pence: 900 }] }]
  await ok(theirs.patch(`/api/menus/${bMenu.id}`, bBody))
  const [otherDish] = await sql`SELECT id FROM menu_items WHERE tenant_id = ${ids.b} LIMIT 1`
  assert.ok(otherDish, 'tenant B has a dish')
  points100 = await ok(owner.post('/api/loyalty/rewards', { name: '£3 off', kind: 'amount_off', value: 300, points_cost: 100 }))
  assert.equal(points100.points_cost, 100)
  freeDish = await ok(owner.post('/api/loyalty/rewards', { name: 'Free dish', kind: 'free_item', item_ids: [dish.id, otherDish.id] }))
  assert.deepEqual(freeDish.item_ids, [dish.id])
  card = await ok(owner.post('/api/loyalty/stamp-cards', { name: 'Dish card', stamps_needed: 3, reward_id: freeDish.id, earn: { per: 'item', item_ids: [dish.id, otherDish.id] } }))
  assert.equal(card.reward_id, freeDish.id)
  assert.deepEqual(card.earn.item_ids, [dish.id], 'another tenant\'s dish doesn\'t earn stamps')
  const bReward = await ok(as(B.owner, ids.b).post('/api/loyalty/rewards', { name: 'Theirs', kind: 'percent_off', value: 10 }))
  const sneaky = await ok(owner.post('/api/loyalty/stamp-cards', { name: 'Sneaky', reward_id: bReward.id, earn: { per: 'visit' } }))
  assert.equal(sneaky.reward_id, null, 'another tenant\'s reward isn\'t taken')
  await ok(owner.delete('/api/loyalty/stamp-cards/' + sneaky.id))
  const blocked = await owner.delete('/api/loyalty/rewards/' + freeDish.id)
  assert.equal(blocked.status, 409, 'a stamp card gives it')
  assert.equal((await as(B.owner, ids.b).put('/api/loyalty/rewards/' + points100.id, { name: 'x' })).status, 404)
})

let sam, samSession
test('the web app: a code by email, join with consent, welcome points; signing in again', async () => {
  const info = await guest(null, 'GET', '')
  assert.equal(info.status, 200)
  assert.equal(info.json.name, 'Zqx Club')
  assert.equal(info.json.rewards.length, 1, 'only rewards on offer for points are listed')
  assert.equal(info.json.stamp_cards[0].stamps_needed, 3)
  const bad = await guest(null, 'POST', '/code', { email: 'not-an-email' })
  assert.equal(bad.status, 400)
  const wrong = await guest(null, 'POST', '/verify', { email: 'sam@zqx.test', code: '000000' })
  assert.equal(wrong.status, 422)
  const noAgree = await guest(null, 'POST', '/join', { join_ticket: 'x', email: 'sam@zqx.test', name: 'Sam', agreed: false })
  assert.equal(noAgree.status, 400)
  const joined = await joinByWeb('sam@zqx.test', 'Sam Lee', { marketing: true })
  samSession = joined.session
  sam = joined.member
  assert.equal(sam.points, 50, 'welcome points')
  assert.match(sam.member_no, /^\d{9}$/)
  assert.deepEqual(parseCardCode(sam.card_code), { token: sam.card_code.slice(4) })
  const row = await memberRow(sam.id)
  assert.equal(row.marketing_opt_in, true)
  assert.match(row.consent.terms.text, /loyalty programme/)
  // The newsletter box left empty: the group's sentence (Settings > Your business), names filled in.
  assert.equal(row.consent.marketing.text, 'News from Thai House, run by Zqx Restaurants Ltd.')
  assert.equal(row.consent.terms.policy_url, undefined, 'no Privacy page was linked')
  assert.ok(row.customer_id, 'linked to a customer')
  assert.equal(row.email_hash.length, 64)
  // Signing in again: no join, a session.
  assert.ok(await askCode('Sam@ZQX.test'))
  const code = await askCode('sam@zqx.test')
  const again = await guest(null, 'POST', '/verify', { email: 'sam@zqx.test', code })
  assert.ok(again.json.session && !again.json.join_ticket)
  const me = await guest(again.json.session, 'GET', '/me')
  assert.equal(me.json.points, 50)
  assert.equal(me.json.history[0].kind, 'welcome')
  // The ordering page's loyalty box fills the guest's details from it.
  const forOrder = await guest(again.json.session, 'GET', '/me/rewards')
  assert.equal(forOrder.json.member.email, 'sam@zqx.test')
  assert.equal(forOrder.json.member.name, 'Sam Lee')
  assert.ok('phone' in forOrder.json.member)
  assert.equal((await guest('ls_' + 'x'.repeat(32), 'GET', '/me')).status, 401)
  // Another tenant's slug doesn't know the session.
  const other = await call('GET', '/loyalty-api/t/bqx-site/me', { headers: { authorization: 'Loyalty ' + samSession } })
  assert.equal(other.status, 404, 'B\'s loyalty is off')
})

test('the till: find a member by card, earn on a closed check, stamps fill a card and give its reward', async () => {
  const look = await device(till, 'POST', '/pos-api/loyalty/lookup', { code: sam.card_code })
  assert.equal(look.status, 200, JSON.stringify(look.json))
  assert.equal(look.json.members[0].id, sam.id)
  assert.equal(look.json.members[0].email, 'sam@zqx.test', 'staff see the email')
  const search = await device(till, 'POST', '/pos-api/loyalty/lookup', { q: 'sam@zqx.test' })
  assert.equal(search.json.members[0].id, sam.id)
  const cfg = await device(till, 'GET', '/pos-api/config')
  assert.equal(cfg.json.loyalty.name, 'Zqx Club')
  assert.equal(cfg.json.loyalty.earn, true)

  const id = ulid()
  const l = line(dish, 3, 1000)
  allOk(await tillDoes(id, [
    ['check.opened', { mode: 'counter' }],
    ['line.added', { line: l }],
    ['check.member_set', { member: { id: sam.id, no: sam.member_no, name: sam.name } }],
    ['payment.added', { payment: { id: ulid(), tender: 'cash', amount: 3000, tendered: 3000 } }],
    ['check.closed', {}],
  ]))
  await settleCheck(ids.a, mine.ids.venue, id)
  let m = await memberRow(sam.id)
  assert.equal(m.points, 50 + 300, '£30 at 10 points a pound')
  assert.equal(m.visits, 1)
  // 3 dishes = a full card: a free dish reward, the card back to 0.
  const held = await sql`SELECT * FROM loyalty_member_rewards WHERE member_id = ${sam.id}`
  assert.equal(held.length, 1)
  assert.equal(held[0].reward_id, freeDish.id)
  // Settling again changes nothing.
  await settleCheck(ids.a, mine.ids.venue, id)
  assert.equal((await memberRow(sam.id)).points, 350)
  assert.equal((await sql`SELECT count(*)::int AS n FROM loyalty_member_rewards WHERE member_id = ${sam.id}`)[0].n, 1)
  // A refund takes points back.
  allOk(await tillDoes(id, [['refund.added', { refund: { id: ulid(), tender: 'cash', amount: 1000, reason: 'Cold' } }]]))
  await settleCheck(ids.a, mine.ids.venue, id)
  m = await memberRow(sam.id)
  assert.equal(m.points, 350 - 100)
})

test('an account only with the programme on: asked to join; nothing earned until then, nor for a sale before; welcome points on joining', async () => {
  const venue = mine.ids.venue
  // Signing in again: the Join prompt, and still no card.
  sent.length = 0
  const v = await guest(null, 'POST', '/verify', { email: 'alex@zqx.test', code: await askCode('alex@zqx.test') })
  assert.ok(v.json.session, JSON.stringify(v.json))
  const session = v.json.session
  assert.equal(v.json.member.parts.join, true)
  assert.equal(v.json.member.parts.card, false)
  assert.equal(v.json.member.card_code, undefined)
  // The till finds them as an account only; a kiosk doesn't find them at all.
  const found = await device(till, 'POST', '/pos-api/loyalty/lookup', { q: 'alex@zqx.test' })
  assert.equal(found.status, 200, JSON.stringify(found.json))
  assert.deepEqual([found.json.members[0].id, found.json.members[0].in_programme, found.json.members[0].points], [alex.id, false, undefined])
  const [{ card_token: token }] = await sql`SELECT card_token FROM loyalty_members WHERE id = ${alex.id}`
  assert.equal((await device(kiosk, 'POST', '/pos-api/loyalty/lookup', { code: cardCode(token) })).json.members.length, 0)
  const red = await device(till, 'POST', '/pos-api/loyalty/redemptions', { member_id: alex.id, reward_id: points100.id, check_id: ulid() })
  assert.equal(red.status, 422, 'an account only takes no rewards')
  // A check closed while they are an account only earns nothing.
  const before = await paidCheck(alex)
  let m = await memberRow(alex.id)
  assert.deepEqual([m.points, m.visits], [0, 0])
  assert.deepEqual(await ledgerOf(alex.id), [])
  // They join: the programme's words recorded, the welcome points, the card.
  const joined = await guest(session, 'POST', '/me/join-loyalty', { agreed: true })
  assert.equal(joined.status, 200, JSON.stringify(joined.json))
  assert.equal(joined.json.points, 50, 'welcome points on joining')
  assert.equal(joined.json.parts.card, true)
  assert.ok(joined.json.card_code)
  m = await memberRow(alex.id)
  assert.ok(m.loyalty_joined_at)
  assert.match(m.consent.terms.text, /loyalty programme/)
  assert.ok(m.consent.account, 'the account\'s words stay recorded')
  // Sales before joining, settled again (a refund, the sweep), give nothing for then.
  allOk(await tillDoes(before, [['refund.added', { refund: { id: ulid(), tender: 'cash', amount: 500, reason: 'Cold' } }]]))
  await settleCheck(ids.a, venue, before)
  await settleCheck(ids.a, venue, alexCheckOff)
  await sweepLoyalty()
  assert.equal((await memberRow(alex.id)).points, 50, 'nothing for sales before joining')
  assert.deepEqual((await ledgerOf(alex.id)).map(l => l.kind), ['welcome'])
  // A sale after joining earns; so does one they are put on after paying.
  await paidCheck(alex, 2000)
  assert.equal((await memberRow(alex.id)).points, 50 + 200)
  const late = await paidCheck(null, 1000)
  allOk(await tillDoes(late, [['check.member_set', { member: { id: alex.id, no: m.member_no, name: m.name } }]]))
  await settleCheck(ids.a, venue, late)
  assert.equal((await memberRow(alex.id)).points, 250 + 100, 'shown their card after paying')
  // Joining again gives no second welcome.
  assert.equal((await guest(session, 'POST', '/me/join-loyalty', { agreed: true })).json.points, 350)
  // An account only joined at the till by its email: joined, not a new member, welcome points then.
  const jo = await joinByWeb('jo@zqx.test', 'Jo Park', { loyalty: false })
  assert.equal(jo.member.account_only, true, 'the account\'s words only: an account only, even with the programme on')
  assert.deepEqual(await ledgerOf(jo.member.id), [], 'no welcome points without joining')
  // What the till's Join form gave is kept: the newsletter yes (with its words), the phone and the name typed.
  const tillJoin = await device(till, 'POST', '/pos-api/loyalty/members', { name: 'Jo Parker', email: 'jo@zqx.test', phone: '07700 900111', marketing: true, agreed: true })
  assert.equal(tillJoin.status, 200, JSON.stringify(tillJoin.json))
  assert.deepEqual([tillJoin.json.created, tillJoin.json.joined, tillJoin.json.member.id, tillJoin.json.member.in_programme], [false, true, jo.member.id, true])
  const joRow = await memberRow(jo.member.id)
  assert.equal(joRow.points, 50)
  assert.deepEqual([joRow.marketing_opt_in, joRow.phone, joRow.name], [true, '07700 900111', 'Jo Parker'])
  assert.ok(joRow.marketing_opt_in_at)
  assert.match(joRow.consent.marketing?.text || '', /\S/, 'the newsletter words agreed to are recorded')
  assert.ok(joRow.consent.terms && joRow.consent.account, 'the programme\'s words and the account\'s')
  const [joCustomer] = await sql`SELECT name, phone, marketing_opt_in FROM customers WHERE id = ${joRow.customer_id}`
  assert.deepEqual([joCustomer.name, joCustomer.phone, joCustomer.marketing_opt_in], ['Jo Parker', '07700 900111', true])
  // Staff's Add a member for an account only: joined, the phone kept; a newsletter no leaves the guest's earlier yes alone.
  const kim = await joinByWeb('kim.acc@zqx.test', 'Kim Acc', { loyalty: false, marketing: true })
  const added = await owner.post('/api/loyalty/members', { name: 'Kim Acc', email: 'kim.acc@zqx.test', phone: '07700 900222', marketing: false, agreed: true })
  assert.equal(added.status, 201, added.body)
  assert.equal(added.json.in_programme, true)
  const kimRow = await memberRow(kim.member.id)
  assert.deepEqual([kimRow.points, kimRow.phone, kimRow.marketing_opt_in], [50, '07700 900222', true])
  assert.ok(kimRow.consent.marketing, 'the yes given on the web stays')
  // Staff join an account only, the guest agreeing in person.
  const lee = await joinByWeb('lee@zqx.test', 'Lee Ross', { loyalty: false })
  assert.equal((await owner.post(`/api/loyalty/members/${lee.member.id}/join-loyalty`, {})).status, 400, 'the guest must agree')
  assert.equal((await as(A.viewer, ids.a).post(`/api/loyalty/members/${lee.member.id}/join-loyalty`, { agreed: true })).status, 403)
  assert.equal((await as(B.owner, ids.b).post(`/api/loyalty/members/${lee.member.id}/join-loyalty`, { agreed: true })).status, 404)
  const staffJoin = await ok(owner.post(`/api/loyalty/members/${lee.member.id}/join-loyalty`, { agreed: true }))
  assert.equal(staffJoin.in_programme, true)
  const leeRow = await memberRow(lee.member.id)
  assert.equal(leeRow.consent.terms.channel, 'staff')
  assert.equal(leeRow.points, 50)
  // The figures count programme members; the list tells them apart.
  const prog = await ok(owner.get('/api/loyalty/programme'))
  assert.equal(prog.figures.accounts_only, 0)
  assert.equal((await ok(owner.get('/api/loyalty/members?programme=account'))).total, 0)
})

test('a closed membership coming back on the account words is an account only, the programme on or off; its earlier sales keep what they gave, less refunds', async () => {
  const venue = mine.ids.venue
  // Pat: in the programme, earns, then staff close the membership.
  const pat = await joinByWeb('pat.back@zqx.test', 'Pat Back')
  const patOld = await paidCheck(pat.member, 3000)
  assert.equal((await memberRow(pat.member.id)).points, 50 + 300)
  await ok(owner.patch('/api/loyalty/members/' + pat.member.id, { status: 'closed' }))
  // The programme on, back on the account words only (the programme's tick off).
  const back = await joinByWeb('pat.back@zqx.test', 'Pat Back', { loyalty: false })
  assert.equal(back.member.id, pat.member.id, 'the same account')
  assert.equal(back.member.account_only, true, 'not in the programme: they didn\'t agree to it this time')
  assert.deepEqual([back.member.parts.card, back.member.parts.join], [false, true])
  let row = await memberRow(pat.member.id)
  assert.equal(row.loyalty_joined_at, null)
  assert.equal(row.consent.terms, undefined, 'the earlier membership\'s words don\'t count now')
  assert.match(row.consent.account.text, /make an account with/)
  // The till finds an account only; a check earns nothing and counts no visit.
  const found = await device(till, 'POST', '/pos-api/loyalty/lookup', { q: 'pat.back@zqx.test' })
  assert.deepEqual([found.json.members[0].in_programme, found.json.members[0].points], [false, undefined])
  const patNew = await paidCheck(back.member, 2000)
  row = await memberRow(pat.member.id)
  assert.deepEqual([row.points, row.visits], [350, 1], 'nothing for the check as an account only; the earlier points wait')
  // The earlier membership's check refunded in part: its points come down, never up.
  allOk(await tillDoes(patOld, [['refund.added', { refund: { id: ulid(), tender: 'cash', amount: 1000, reason: 'Cold' } }]]))
  await settleCheck(ids.a, venue, patOld)
  await sweepLoyalty()
  assert.equal((await memberRow(pat.member.id)).points, 350 - 100)
  // The Loyalty page and a report on the members count the programme's members only.
  const prog = await ok(owner.get('/api/loyalty/programme'))
  assert.equal(prog.figures.accounts_only, 1)
  const [report] = rowsOf(await runner(ids.a)({ subject: 'loyalty.members', values: measures(['members', 'accounts_only', 'points_balance']) }))
  assert.deepEqual([report.members, report.accounts_only, report.points_balance],
    [prog.figures.members, prog.figures.accounts_only, prog.figures.points_out], 'the report\'s Members is the page\'s')
  const list = await ok(owner.get('/api/loyalty/members'))
  assert.equal(list.accounts_only, 1, 'the list says how many of its people have an account only')
  // Joining again: no second welcome, the earlier membership's points back, nothing for the check as an account only.
  const again = await guest(back.session, 'POST', '/me/join-loyalty', { agreed: true })
  assert.equal(again.status, 200, JSON.stringify(again.json))
  assert.equal(again.json.points, 250)
  await settleCheck(ids.a, venue, patNew)
  assert.equal((await memberRow(pat.member.id)).points, 250)
  assert.equal((await ledgerOf(pat.member.id)).filter(l => l.kind === 'welcome').length, 1)

  // The programme off and accounts open (Vouchers): Kay, closed, makes an account for gift vouchers.
  const kay = await joinByWeb('kay.back@zqx.test', 'Kay Back')
  await ok(owner.patch('/api/loyalty/members/' + kay.member.id, { status: 'closed' }))
  const { programme } = await ok(owner.get('/api/loyalty/programme'))
  await ok(owner.put('/api/loyalty/programme', { enabled: false, settings: programme.settings }))
  await accounts(true)
  const kayBack = await joinByWeb('kay.back@zqx.test', 'Kay Back')
  assert.equal(kayBack.member.account_only, true)
  row = await memberRow(kay.member.id)
  assert.deepEqual([row.loyalty_joined_at, row.consent.terms], [null, undefined])
  // The programme on again: Kay is asked to join, like any account only, and earns nothing until then.
  await ok(owner.put('/api/loyalty/programme', { enabled: true, settings: programme.settings }))
  await accounts(false)
  const me = await guest(kayBack.session, 'GET', '/me')
  assert.equal(me.status, 200)
  assert.deepEqual([me.json.parts.card, me.json.parts.points, me.json.parts.join], [false, false, true])
  await paidCheck(kayBack.member, 3000)
  assert.equal((await memberRow(kay.member.id)).points, 50, 'nothing earned without joining again')
  assert.equal((await guest(kayBack.session, 'POST', '/me/join-loyalty', { agreed: true })).status, 200)
})

test('Members joined by week: a bar\'s rows show when each joined the programme, the day the bar counts them by', async () => {
  // Dee made an account a month before staff joined them to the programme
  // (the account's date set back by hand: no route makes one in the past).
  const dee = await joinByWeb('dee.drill@zqx.test', 'Dee Drill', { loyalty: false })
  await sql`UPDATE loyalty_members SET joined_at = joined_at - interval '30 days' WHERE id = ${dee.member.id}`
  await ok(owner.post(`/api/loyalty/members/${dee.member.id}/join-loyalty`, { agreed: true }))
  // The report sends a moment as the group's wall time with no offset (every
  // venue here is in London), so Dee's join is read on that clock to compare.
  const [deeRow] = await sql`
    SELECT id, member_no, joined_at, loyalty_joined_at,
           to_char(loyalty_joined_at AT TIME ZONE 'Europe/London', 'YYYY-MM-DD"T"HH24:MI:SS') AS joined_programme_wall
      FROM loyalty_members WHERE id = ${dee.member.id}`
  assert.ok(deeRow.loyalty_joined_at - deeRow.joined_at > 20 * 86400_000, 'the account is older than the membership')
  const starter = STARTERS.find(s => s.key === 'loyalty_members_joined')
  const run = runner(ids.a)
  const today = new Date().toISOString().slice(0, 10)
  const given = { period: { from: addDays(today, -60), to: addDays(today, 14) } }
  const weeks = rowsOf(await run(starter.spec, given))
  const week = weeks.find(w => w['date:week'] && w.joined > 0)
  assert.ok(week, 'a week with joins: ' + JSON.stringify(weeks))
  const drilled = drillSpec(starter.spec, { at: [{ field: 'date', bucket: 'week', value: week['date:week'] }], to: 'rows' },
    { catalogue: CATALOGUE, listColumns: subject => listColumns(subject, LEVELS) })
  assert.equal(drilled.problem, undefined, drilled.problem)
  const rows = rowsOf(await run(drilled.spec, given))
  const found = rows.find(r => r.member_no === deeRow.member_no)
  assert.ok(found, 'Dee counts in the week they joined the programme')
  const first = Object.keys(found)[0]
  assert.equal(first, 'joined_programme_at')
  // A moment comes to the second, as the venue's wall time: never read it
  // with new Date(), which takes it as the computer's zone (UTC on CI) and
  // is an hour out all summer.
  assert.equal(found[first], deeRow.joined_programme_wall, 'the programme\'s join, not the account\'s, on the group\'s clock')
})

test('the till spends a reward: reserved, used once, put back when its discount comes off', async () => {
  const id = ulid()
  const l = line(dish, 2, 900)
  allOk(await tillDoes(id, [
    ['check.opened', { mode: 'counter' }],
    ['line.added', { line: l }],
    ['check.member_set', { member: { id: sam.id, no: sam.member_no, name: sam.name } }],
  ]))
  const before = (await memberRow(sam.id)).points
  const res = await device(till, 'POST', '/pos-api/loyalty/redemptions', { member_id: sam.id, reward_id: points100.id, check_id: id, staff_id: staffId })
  assert.equal(res.status, 201, JSON.stringify(res.json))
  assert.equal(res.json.points, before - 100, 'points taken when reserved')
  const red = res.json.redemption
  // The discount the till makes from the reward (shared tillDiscount()).
  const check = { lines: [{ ...l, status: 'new' }] }
  const made = tillDiscount(normaliseReward(res.json.reward), check, checkTotals(check))
  assert.ok(made.ok)
  const discount = { id: ulid(), ...made.discount, loyalty_redemption_id: red.id }
  // Too much is refused by the sequencer.
  const greedy = await tillDoes(id, [['discount.applied', { discount: { ...discount, id: ulid(), value: 500 } }]])
  assert.equal(greedy.results[0].ok, false)
  assert.match(greedy.results[0].error, /at most £3.00/)
  allOk(await tillDoes(id, [['discount.applied', { discount }]]))
  assert.equal((await redemption(red.id)).status, 'used')
  // A second check can't use it.
  const other = ulid()
  const twice = await tillDoes(other, [
    ['check.opened', { mode: 'counter' }], ['line.added', { line: line(dish) }],
    ['check.member_set', { member: { id: sam.id, no: sam.member_no, name: sam.name } }],
    ['discount.applied', { discount: { ...discount, id: ulid() } }],
  ])
  assert.equal(twice.results[3].ok, false)
  assert.match(twice.results[3].error, /already been used/)
  // Taken off the check: put back, points returned.
  allOk(await tillDoes(id, [['discount.removed', { discount_id: discount.id }]]))
  await settleCheck(ids.a, mine.ids.venue, id)
  assert.equal((await redemption(red.id)).status, 'released')
  assert.equal((await memberRow(sam.id)).points, before)
  // The held free dish: on a line, at most the dish's price.
  const me = await device(till, 'POST', '/pos-api/loyalty/lookup', { code: sam.card_code })
  const freeOne = me.json.members[0].rewards.find(r => r.member_reward_id)
  assert.ok(freeOne, 'the free dish from the stamp card')
  const r2 = await device(till, 'POST', '/pos-api/loyalty/redemptions', { member_id: sam.id, member_reward_id: freeOne.member_reward_id, check_id: id })
  assert.equal(r2.status, 201, JSON.stringify(r2.json))
  const free = tillDiscount(normaliseReward(r2.json.reward), check, checkTotals(check))
  assert.deepEqual(free.discount.line_ids, [l.id])
  allOk(await tillDoes(id, [['discount.applied', { discount: { id: ulid(), ...free.discount, loyalty_redemption_id: r2.json.redemption.id } }]]))
  assert.equal((await sql`SELECT status FROM loyalty_member_rewards WHERE id = ${freeOne.member_reward_id}`)[0].status, 'used')
  // Not enough points: refused, nothing taken.
  await sql`UPDATE loyalty_members SET points = 10 WHERE id = ${sam.id}`
  const poor = await device(till, 'POST', '/pos-api/loyalty/redemptions', { member_id: sam.id, reward_id: points100.id, check_id: other })
  assert.equal(poor.status, 409)
  assert.equal((await memberRow(sam.id)).points, 10)
  await sql`UPDATE loyalty_members SET points = 500 WHERE id = ${sam.id}`
  // An unused reservation is put back by the sweep once its time is up.
  const r3 = await device(till, 'POST', '/pos-api/loyalty/redemptions', { member_id: sam.id, reward_id: points100.id, check_id: ulid() })
  assert.equal((await memberRow(sam.id)).points, 400)
  await sql`UPDATE loyalty_redemptions SET expires_at = now() - interval '1 minute' WHERE id = ${r3.json.redemption.id}`
  await sweepLoyalty()
  assert.equal((await redemption(r3.json.redemption.id)).status, 'released')
  assert.equal((await memberRow(sam.id)).points, 500)
})

test('a kiosk finds members by their card only and sees a first name, no email', async () => {
  const byQ = await device(kiosk, 'POST', '/pos-api/loyalty/lookup', { q: 'sam@zqx.test' })
  assert.equal(byQ.status, 403)
  const byCard = await device(kiosk, 'POST', '/pos-api/loyalty/lookup', { code: sam.card_code })
  assert.equal(byCard.status, 200, JSON.stringify(byCard.json))
  assert.equal(byCard.json.members[0].name, 'Sam')
  assert.equal(byCard.json.members[0].email, undefined)
  assert.equal((await device(kiosk, 'POST', '/pos-api/loyalty/members', { name: 'X', email: 'x@x.test', agreed: true })).status, 403)
  const cfg = await device(kiosk, 'GET', '/pos-api/config')
  assert.equal(cfg.json.loyalty.redeem, true)
})

test('online: a quote with a reward, an order spending it, points when completed, given back when cancelled', async () => {
  const venue = mine.ids.venue
  const slots = await call('GET', `/order-api/venues/${venue}/slots?date=` + new Date(Date.now() + 86400_000).toISOString().slice(0, 10))
  const at = (slots.json?.slots || []).find(s => s.available)?.at
  assert.ok(at, 'a collection slot tomorrow: ' + JSON.stringify(slots.json).slice(0, 200))
  // A dish online ordering sells with no choices to make.
  const menu = await call('GET', `/order-api/venues/${venue}`)
  const plain = menu.json.menus.flatMap(m => m.sections.flatMap(s => s.items)).find(it => !it.sold_out && it.kind !== 'combo')
  assert.ok(plain, 'a dish to order')
  const choices = Object.fromEntries((plain.choices || []).filter(c => c.min > 0).map(c => [c.key, c.options.slice(0, c.min).map(o => o.id)]))
  const lines = [{ item_id: plain.id, qty: 2, choices }]
  const before = (await memberRow(sam.id)).points
  const quote = await call('POST', `/order-api/venues/${venue}/quote`, { body: { lines, loyalty: { session: samSession, rewards: [{ reward_id: points100.id }] } } })
  assert.equal(quote.status, 200, JSON.stringify(quote.json))
  assert.ok(quote.json.rewards?.length, JSON.stringify(quote.json).slice(0, 600))
  assert.equal(quote.json.rewards[0].discount_pence, 300)
  assert.equal(quote.json.loyalty_error, null)
  const signedOut = await call('POST', `/order-api/venues/${venue}/quote`, { body: { lines, loyalty: { session: 'ls_' + 'y'.repeat(32), rewards: [] } } })
  assert.equal(signedOut.json.loyalty_error.code, 'loyalty_signed_out')
  const body = {
    lines, when: at, customer: { name: 'Sam Lee', email: 'sam@zqx.test', phone: '07700900333' }, data_consent: true,
    payment_method: 'pay_at_venue', loyalty: { session: samSession, rewards: [{ reward_id: points100.id }] },
  }
  const placed = await call('POST', `/order-api/venues/${venue}/orders`, { body })
  assert.equal(placed.status, 201, JSON.stringify(placed.json))
  const [order] = await sql`SELECT * FROM orders WHERE public_token = ${placed.json.token}`
  assert.equal(order.loyalty_member_id, sam.id)
  const [red] = await sql`SELECT * FROM loyalty_redemptions WHERE order_id = ${order.id}`
  assert.equal(red.discount_pence, 300)
  assert.equal((await memberRow(sam.id)).points, before - 100)
  await settleOrder(ids.a, order.id)
  assert.equal((await redemption(red.id)).status, 'used', 'the order is placed')
  // Completed: points for what was paid for the dishes.
  for (const to of ['accepted', 'ready', 'completed']) await ok(owner.post(`/api/orders/${order.id}/status`, { to, prep_minutes: 10 }), 'status ' + to)
  await settleOrder(ids.a, order.id)
  const [o2] = await sql`SELECT subtotal_pence, discount_pence FROM orders WHERE id = ${order.id}`
  const earned = Math.floor((o2.subtotal_pence - o2.discount_pence) * 10 / 100)
  assert.equal((await memberRow(sam.id)).points, before - 100 + earned)
  // A second order cancelled: its reward comes back.
  const placed2 = await call('POST', `/order-api/venues/${venue}/orders`, { body })
  assert.equal(placed2.status, 201, JSON.stringify(placed2.json))
  const [order2] = await sql`SELECT id FROM orders WHERE public_token = ${placed2.json.token}`
  const mid = (await memberRow(sam.id)).points
  await ok(owner.post(`/api/orders/${order2.id}/status`, { to: 'cancelled', reason: 'Closed early' }))
  await settleOrder(ids.a, order2.id)
  assert.equal((await memberRow(sam.id)).points, mid + 100)
  // An account only's order earns nothing, and nothing once they join after placing it.
  const kit = await joinByWeb('kit@zqx.test', 'Kit Moss', { loyalty: false })
  const kitBody = { ...body, customer: { name: 'Kit Moss', email: 'kit@zqx.test', phone: '07700900334' }, loyalty: { session: kit.session, rewards: [] } }
  const placed3 = await call('POST', `/order-api/venues/${venue}/orders`, { body: kitBody })
  assert.equal(placed3.status, 201, JSON.stringify(placed3.json))
  const [order3] = await sql`SELECT id, loyalty_member_id FROM orders WHERE public_token = ${placed3.json.token}`
  assert.equal(order3.loyalty_member_id, kit.member.id)
  assert.equal((await guest(kit.session, 'POST', '/me/join-loyalty', { agreed: true })).status, 200)
  for (const to of ['accepted', 'ready', 'completed']) await ok(owner.post(`/api/orders/${order3.id}/status`, { to, prep_minutes: 10 }), 'status ' + to)
  await settleOrder(ids.a, order3.id)
  assert.deepEqual((await ledgerOf(kit.member.id)).map(l => l.kind), ['welcome'], 'the order was placed before they joined')
})

test('staff: the members list, adjust points, give a reward, a new card, export; viewers and other tenants refused', async () => {
  const list = await ok(owner.get('/api/loyalty/members?q=sam'))
  assert.equal(list.total, 1)
  assert.equal(list.members[0].id, sam.id)
  const detail = await ok(owner.get('/api/loyalty/members/' + sam.id))
  assert.ok(detail.ledger.length > 3)
  const p0 = detail.member.points
  const adj = await ok(owner.post(`/api/loyalty/members/${sam.id}/adjust`, { points: 25, note: 'Sorry for the wait' }))
  assert.equal(adj.points, p0 + 25)
  assert.equal((await owner.post(`/api/loyalty/members/${sam.id}/adjust`, { points: -1_000_000, note: 'x' })).status, 422)
  const gift = await owner.post(`/api/loyalty/members/${sam.id}/rewards`, { reward_id: freeDish.id, note: 'Birthday' })
  assert.equal(gift.status, 201)
  // A closed membership: the card stops on tills, and comes back when opened again.
  const kim = await ok(owner.post('/api/loyalty/members', { name: 'Kim Closed', email: 'kim.closed@zqx.test', agreed: true }))
  const [{ card_token: kimToken }] = await sql`SELECT card_token FROM loyalty_members WHERE id = ${kim.id}`
  const kimLook = () => device(till, 'POST', '/pos-api/loyalty/lookup', { code: cardCode(kimToken) }).then(r => r.json.members.length)
  assert.equal(await kimLook(), 1)
  await ok(owner.patch('/api/loyalty/members/' + kim.id, { status: 'closed' }))
  assert.equal(await kimLook(), 0, 'a closed membership\'s card doesn\'t work')
  assert.equal((await device(till, 'POST', '/pos-api/loyalty/lookup', { code: kim.member_no })).json.members.length, 0, 'nor its number')
  await ok(owner.patch('/api/loyalty/members/' + kim.id, { status: 'active' }))
  assert.equal(await kimLook(), 1, 'open again')
  // A closed membership joining again on the web comes back, with no second welcome.
  await ok(owner.patch('/api/loyalty/members/' + kim.id, { status: 'closed' }))
  const kimBack = await joinByWeb('kim.closed@zqx.test', 'Kim Again')
  assert.equal(kimBack.member.id, kim.id, 'the same membership')
  assert.equal((await ledgerOf(kim.id)).filter(l => l.kind === 'welcome').length, 1, 'one welcome only')
  assert.ok((await memberRow(kim.id)).loyalty_joined_at, 'still in the programme')
  const oldCode = sam.card_code
  await ok(owner.post(`/api/loyalty/members/${sam.id}/new-card`, {}))
  assert.equal((await device(till, 'POST', '/pos-api/loyalty/lookup', { code: oldCode })).json.members.length, 0, 'the old card stops working')
  const csv = await owner.get('/api/loyalty/members.csv')
  assert.equal(csv.status, 200)
  assert.match(csv.body, /sam@zqx\.test/)
  assert.equal((await as(A.operator, ids.a).get('/api/loyalty/members.csv')).status, 403, 'operators view, not export')
  assert.equal((await as(A.viewer, ids.a).get('/api/loyalty/members')).status, 403)
  assert.equal((await as(B.owner, ids.b).get('/api/loyalty/members/' + sam.id)).status, 404)
  assert.equal((await as(B.owner, ids.b).post(`/api/loyalty/members/${sam.id}/adjust`, { points: 5, note: 'x' })).status, 404)
  const exp = await owner.get(`/api/loyalty/members/${sam.id}/export`)
  assert.equal(exp.status, 200)
  assert.equal(JSON.parse(exp.body).member.email, 'sam@zqx.test')
  // Another tenant's device can't take Sam's rewards out.
  const bOwner = as(B.owner, ids.b)
  const venueB = await ok(bOwner.post('/api/venues', { name: 'Elsewhere', slug: 'elsewhere-loyalty', timezone: 'Europe/London' }))
  const tillB = await linkDevice(bOwner, venueB.id, { kind: 'terminal', name: 'Their till' })
  const theirs = await device(tillB, 'POST', '/pos-api/loyalty/redemptions', { member_id: sam.id, reward_id: points100.id, check_id: ulid() })
  assert.ok([404, 422].includes(theirs.status), String(theirs.status))
})

test('GDPR: the guest downloads their data and deletes their account; staff erase; the card stops', async () => {
  const exp = await guest(samSession, 'GET', '/me/export')
  assert.equal(exp.status, 200)
  assert.equal(exp.json.member.name, 'Sam Lee')
  assert.ok(exp.json.points_history.length)
  const noConfirm = await guest(samSession, 'POST', '/me/delete', { confirm: 'yes' })
  assert.equal(noConfirm.status, 400)
  const del = await guest(samSession, 'POST', '/me/delete', { confirm: 'DELETE' })
  assert.equal(del.status, 200)
  const m = await memberRow(sam.id)
  assert.equal(m.status, 'erased')
  assert.equal(m.email, null)
  assert.equal(m.name, null)
  assert.equal(m.email_hash, null)
  assert.equal((await guest(samSession, 'GET', '/me')).status, 401, 'signed out')
  assert.equal((await sql`SELECT count(*)::int AS n FROM loyalty_sessions WHERE member_id = ${sam.id}`)[0].n, 0)
  assert.ok((await sql`SELECT count(*)::int AS n FROM loyalty_ledger WHERE member_id = ${sam.id}`)[0].n > 0, 'the numbers stay')
  // The same email can join again as a new member.
  const back = await joinByWeb('sam@zqx.test', 'Sam Again')
  assert.notEqual(back.member.id, sam.id)
  // Staff erase needs owner / admin and the typed word.
  assert.equal((await as(A.operator, ids.a).post(`/api/loyalty/members/${back.member.id}/erase`, { confirm: 'ERASE' })).status, 403)
  assert.equal((await owner.post(`/api/loyalty/members/${back.member.id}/erase`, { confirm: 'no' })).status, 400)
  await ok(owner.post(`/api/loyalty/members/${back.member.id}/erase`, { confirm: 'ERASE' }))
  assert.equal((await memberRow(back.member.id)).status, 'erased')
  // Anonymising the customer erases their membership too.
  const third = await joinByWeb('pat@zqx.test', 'Pat')
  const row = await memberRow(third.member.id)
  assert.equal((await owner.post(`/api/customers/${row.customer_id}/anonymise`, {})).status, 204)
  assert.equal((await memberRow(third.member.id)).status, 'erased')
})

test('joining words on the names rule: checked before Save, filled in wherever guests see them and as recorded; the privacy link; a rename shows at once', async () => {
  const before = await ok(owner.get('/api/loyalty/programme'))
  const settings = before.programme.settings
  assert.deepEqual([settings.signup.terms_text, settings.signup.marketing_text], ['', ''], 'empty boxes: the defaults')
  assert.deepEqual(before.names.values, { brand: 'Thai House', legal_name: 'Zqx Restaurants Ltd' })
  assert.equal(before.names.newsletter.filled, 'News from Thai House, run by Zqx Restaurants Ltd.')
  const put = signup => owner.put('/api/loyalty/programme', { enabled: true, settings: { ...settings, signup: { ...settings.signup, ...signup } } })
  // A misspelt placeholder and text over a box's limit: refused in words, under their boxes, nothing saved or cut.
  const typo = await put({ terms_text: 'I agree that {brnad} keeps my points.', marketing_text: 'n'.repeat(401) })
  assert.equal(typo.status, 400, typo.body)
  assert.equal(typo.json.code, 'signup_words')
  assert.deepEqual(typo.json.problems.terms_text, ['{brnad} isn\'t a name we can fill in: use {brand} or {legal_name}'])
  assert.deepEqual(typo.json.problems.marketing_text, ['The newsletter sentence is 401 characters long: the most is 400. Take 1 out.'])
  assert.equal(typo.json.problems.account_terms_text, undefined)
  assert.equal((await ok(owner.get('/api/loyalty/programme'))).programme.settings.signup.terms_text, '', 'nothing saved')
  // Their own words with both names.
  const saved = await ok(put({
    terms_text: '  I agree that {legal_name} keeps my points for {brand}.  ',
    account_terms_text: 'An account with {brand}, kept by {legal_name}.',
  }))
  assert.equal(saved.settings.signup.terms_text, 'I agree that {legal_name} keeps my points for {brand}.', 'stored as typed, trimmed')
  const terms = 'I agree that Zqx Restaurants Ltd keeps my points for Thai House.'
  const news = 'News from Thai House, run by Zqx Restaurants Ltd.'
  // The web app, the till's join form and the ordering page show them filled in.
  const info = await guest(null, 'GET', '')
  assert.deepEqual([info.json.signup.terms_text, info.json.signup.marketing_text, info.json.signup.account_terms_text],
    [terms, news, 'An account with Thai House, kept by Zqx Restaurants Ltd.'])
  const config = await device(till, 'GET', '/pos-api/config')
  assert.equal(config.status, 200)
  assert.deepEqual([config.json.loyalty.signup.terms_text, config.json.loyalty.signup.marketing_text], [terms, news])
  const ordering = await call('GET', `/order-api/venues/${mine.ids.venue}`)
  assert.deepEqual([ordering.json.loyalty?.terms_text, ordering.json.loyalty?.marketing_text], [terms, news])
  // The group's privacy policy: linked on the join forms, on the site's own address, and recorded with the words.
  // Only once the live site serves it (privacyPagePath(): the live History row, while the site is switched on).
  const [siteWas] = await sql`SELECT is_published, live_publish_id FROM tenant_site WHERE tenant_id = ${ids.a}`
  const publishesWas = (await sql`SELECT id FROM website_publishes WHERE tenant_id = ${ids.a}`).map(r => r.id)
  await sql`INSERT INTO website_pages (tenant_id, venue_id, slug, title, content, is_published, is_legal)
            VALUES (${ids.a}, NULL, 'privacy', 'Privacy Policy', '<p>Privacy</p>', true, true)`
  assert.equal((await guest(null, 'GET', '')).json.signup.privacy_url, null, 'a draft page the live site doesn\'t serve: no link')
  await ok(owner.patch('/api/website/tenant-site', { is_published: true }))
  await ok(owner.post('/api/website/tenant-site/publish', { accept_errors: true }))
  const policy = `${env.PUBLIC_SITE_SCHEME}://${SLUG}.${env.PUBLIC_ROOT_DOMAIN}/p/privacy`
  assert.equal((await guest(null, 'GET', '')).json.signup.privacy_url, policy)
  const web = await joinByWeb('words@zqx.test', 'Wen Words', { marketing: true })
  const webRow = await memberRow(web.member.id)
  assert.deepEqual(webRow.consent.terms, { text: terms, at: webRow.consent.terms.at, policy_url: policy })
  assert.equal(webRow.consent.marketing.text, news)
  const acct = await joinByWeb('words.acc@zqx.test', 'Ash Words', { loyalty: false })
  assert.deepEqual((await memberRow(acct.member.id)).consent.account,
    { text: 'An account with Thai House, kept by Zqx Restaurants Ltd.', at: (await memberRow(acct.member.id)).consent.account.at, policy_url: policy })
  const later = await guest(acct.session, 'POST', '/me/join-loyalty', { agreed: true })
  assert.equal(later.status, 200, later.body)
  const laterRow = await memberRow(acct.member.id)
  assert.deepEqual([laterRow.consent.terms.text, laterRow.consent.terms.policy_url], [terms, policy], 'joining later records the link too')
  // The till's join records the same words, with no link (the guest saw none).
  const atTill = await device(till, 'POST', '/pos-api/loyalty/members', { name: 'Tia Till', email: 'words.till@zqx.test', marketing: true, agreed: true })
  assert.equal(atTill.status, 201, atTill.body)
  const tillRow = await memberRow(atTill.json.member.id)
  assert.deepEqual([tillRow.consent.terms.text, tillRow.consent.terms.policy_url, tillRow.consent.marketing.text], [terms, undefined, news])
  // The newsletter box's own words win over the group's sentence; a yes given later records them filled in.
  await ok(put({ terms_text: '', marketing_text: 'Offers from {brand} by email.' }))
  assert.equal((await guest(null, 'GET', '')).json.signup.marketing_text, 'Offers from Thai House by email.')
  const ash = await guest(acct.session, 'PATCH', '/me', { marketing: true })
  assert.equal(ash.status, 200, ash.body)
  assert.equal((await memberRow(acct.member.id)).consent.marketing.text, 'Offers from Thai House by email.')
  // A Brand name, read live (no Publish): the card's brand and the words follow at once.
  await ok(owner.patch('/api/website/tenant-site', { brand_name: 'Zqx Thai' }))
  const renamed = await guest(null, 'GET', '')
  assert.equal(renamed.json.brand.name, 'Zqx Thai')
  assert.equal(renamed.json.signup.marketing_text, 'Offers from Zqx Thai by email.')
  assert.equal((await device(till, 'GET', '/pos-api/config')).json.loyalty.signup.marketing_text, 'Offers from Zqx Thai by email.')
  const page = await onHost('loyalty', '/' + SLUG)
  assert.match(page.body, /<title>Zqx Club \u2013 Zqx Thai<\/title>/, 'the web app names the brand')
  // Put the shared rows back.
  await ok(owner.patch('/api/website/tenant-site', { brand_name: null }))
  await ok(put({ terms_text: '', marketing_text: '', account_terms_text: '' }))
  await sql`DELETE FROM website_pages WHERE tenant_id = ${ids.a} AND slug = 'privacy' AND venue_id IS NULL`
  await sql`UPDATE tenant_site SET is_published = ${siteWas.is_published}, live_publish_id = ${siteWas.live_publish_id}
             WHERE tenant_id = ${ids.a}`
  await sql`DELETE FROM website_publishes WHERE tenant_id = ${ids.a} AND NOT (id = ANY(${publishesWas}::uuid[]))`
})

test('the sign-in code email on the guest email designer: the programme\'s or the account\'s words, the code in the subject, the HTML and the plain text; the group\'s design; the venue with email settings sends', async () => {
  /** The code email last sent to `email`, once it has gone (it is drawn after the reply). */
  async function codeMail(email) {
    sent.length = 0
    assert.equal((await guest(null, 'POST', '/code', { email })).status, 200)
    const end = Date.now() + 4000
    while (Date.now() < end) {
      const m = sent.find(x => x.body.personalizations[0].to[0].email === email)
      if (m) {
        const part = type => m.body.content.find(c => c.type === type)?.value || ''
        return { subject: m.body.subject, from: m.body.from, types: m.body.content.map(c => c.type), text: part('text/plain'), html: part('text/html') }
      }
      await new Promise(r => setTimeout(r, 30))
    }
    assert.fail('no code email to ' + email)
  }
  const prog = (await ok(owner.get('/api/loyalty/programme'))).programme
  assert.equal(prog.enabled, true, 'the programme is on here')

  // From the loyalty card: the programme's name, the code in the subject as before, the plain-text part first.
  const on = await codeMail('code.mail@zqx.test')
  const code = /^Your Zqx Club code: (\d{6})$/.exec(on.subject)?.[1]
  assert.ok(code, on.subject)
  assert.deepEqual(on.types, ['text/plain', 'text/html'])
  assert.deepEqual(on.from, { email: 'hello@ware.example', name: 'Ware' }, 'the email settings\' sender')
  assert.match(on.text, new RegExp('Your code for Zqx Club at Thai House:\\n\\n' + code + '\\n\\nIt works for 15 minutes\\. If you didn\'t ask for it, ignore this email'))
  assert.match(on.html, /^<!doctype html>/i, 'drawn by the designer (MJML)')
  assert.ok(on.html.includes('Your code for Zqx Club at Thai House:'))
  assert.ok(on.html.includes('>' + code + '</p>'), 'the code in the details block')
  const v = await guest(null, 'POST', '/verify', { email: 'code.mail@zqx.test', code })
  assert.ok(v.json.join_ticket, 'the code in the email signs in')

  // From a gift voucher account (the programme off, accounts open): the account at the brand.
  await ok(owner.put('/api/loyalty/programme', { enabled: false, settings: prog.settings }))
  await accounts(true)
  try {
    const off = await codeMail('code.account@zqx.test')
    const acode = /^Your Thai House account code: (\d{6})$/.exec(off.subject)?.[1]
    assert.ok(acode, off.subject)
    assert.match(off.text, new RegExp('Your code for your account at Thai House:\\n\\n' + acode + '\\n'))
    assert.ok(!off.text.includes('Zqx Club') && !off.html.includes('Zqx Club'), 'nothing of the programme')
  } finally {
    await accounts(false)
    await ok(owner.put('/api/loyalty/programme', { enabled: true, settings: prog.settings }))
  }

  // The group's own design is sent; a location's copy is refused (one design for the group); Reset goes back to the built-in.
  const design = {
    v: 1,
    blocks: [
      { id: 'lch1', type: 'heading', data: { text: 'Here is your {account_name} code', size: 26, align: 'left', colour: 'text' } },
      { id: 'lcd1', type: 'details', data: { heading: '', options: {} } },
    ],
  }
  const draft = { kind: 'loyalty.code', subject: 'Sign in to {brand}: {code}', preheader: 'For {account_name}', design }
  assert.equal((await owner.put('/api/email-templates/designs', { ...draft, venue_id: mine.ids.venue })).status, 422, 'group-only')
  const saved = await ok(owner.put('/api/email-templates/designs', { ...draft, venue_id: null }))
  const designed = await codeMail('code.mail@zqx.test')
  assert.match(designed.subject, /^Sign in to Thai House: \d{6}$/)
  assert.ok(designed.html.includes('Here is your Zqx Club code'))
  assert.ok(!designed.text.includes('Your code for'), 'the built-in\'s words are gone')
  await ok(owner.delete('/api/email-templates/designs/' + saved.id))
  assert.match((await codeMail('code.later@zqx.test')).subject, /^Your Zqx Club code: \d{6}$/, 'back to the built-in')

  // Which email settings send (guestEmails.js mailVenue()): a venue that can send wins over the booking widget's that can't.
  const [siteWas] = await sql`SELECT default_widget_venue_id FROM tenant_site WHERE tenant_id = ${ids.a}`
  const widget = await ok(owner.post('/api/venues', { name: 'Zqx Widget', slug: 'zqx-widget-loyalty', timezone: 'Europe/London' }))
  await ok(owner.patch('/api/website/tenant-site', { default_widget_venue_id: widget.id }))
  try {
    const viaWidget = await codeMail('code.widget@zqx.test')
    assert.deepEqual(viaWidget.from, { email: 'hello@ware.example', name: 'Ware' }, 'sent with the settings of the venue that has them')
  } finally {
    await ok(owner.patch('/api/website/tenant-site', { default_widget_venue_id: siteWas?.default_widget_venue_id ?? null }))
  }
})

// ── Cross-group loyalty switched off (migration 369, outstanding 439) ───────
// Last in the file: the network row and the groups' network switches are set
// here by SQL, standing in for a future platform switch, and put back after.
// The second and third tests are the off-state guards: the network step
// replaces them as outstanding 439 says (the CHECK's refusals become the
// guard's, and the writers test allows linkNetworkIdentity() only), never
// deletes them.

const linkedCount = () => sql`SELECT count(*)::int AS n FROM loyalty_members WHERE identity_id IS NOT NULL`.then(r => r[0].n)
const networkConsents = () => sql`SELECT count(*)::int AS n FROM loyalty_members WHERE consent ? 'network'`.then(r => r[0].n)
const groupIn = (tenantId, on) => sql`
  UPDATE loyalty_programmes SET settings = jsonb_set(settings, '{features,network}', ${on ? sql`'true'::jsonb` : sql`'false'::jsonb`})
   WHERE tenant_id = ${tenantId} AND scope = 'tenant'`
const randomHex = () => crypto.randomBytes(32).toString('hex')

test('cross-group loyalty is off: no join or edit links a member or records a network consent, even with the network row on and both groups in', async () => {
  const [{ t0 }] = await sql`SELECT now() AS t0`
  const bOwner = as(B.owner, ids.b)
  const { programme } = await ok(owner.get('/api/loyalty/programme'))
  try {
    await ok(owner.put('/api/loyalty/programme', { enabled: true, settings: { ...programme.settings, features: { ...programme.settings.features, web_app: true, network: true } } }))
    const bPut = await ok(bOwner.put('/api/loyalty/programme', { enabled: true, settings: { features: { points: true, network: true } } }))
    assert.equal(bPut.settings.features.network, false, 'no group takes part: the Save stores false')
    // The test stands in for the platform: the network row on, both groups in.
    await sql`DELETE FROM loyalty_programmes WHERE scope = 'network'`
    await sql`INSERT INTO loyalty_programmes (tenant_id, scope, enabled, settings) VALUES (NULL, 'network', true, ${sql.json({ name: 'Macaroonie loyalty' })})`
    await groupIn(ids.a, true)
    await groupIn(ids.b, true)
    // Every body also claims the network and a guest's consent to it (the routes don't take them).
    const extra = { network: true, consent: { network: { text: 'Link my memberships', at: new Date().toISOString(), channel: 'web' } } }

    // The web app: a join in the programme, an account only, its Join, the guest's own edits.
    const one = await joinByWeb('net.one@zqx.test', 'Net One', { extra })
    assert.deepEqual([one.member.in_programme, one.member.account_only], [true, false], 'joined the programme')
    const two = await joinByWeb('net.two@zqx.test', 'Net Two', { loyalty: false, extra })
    assert.equal(two.member.account_only, true)
    const twoJoin = await guest(two.session, 'POST', '/me/join-loyalty', { agreed: true, ...extra })
    assert.equal(twoJoin.status, 200, JSON.stringify(twoJoin.json))
    assert.ok((await memberRow(two.member.id)).loyalty_joined_at, 'the account joined the programme')
    const mePatch = await guest(one.session, 'PATCH', '/me', { name: 'Net Uno', marketing: true, ...extra })
    assert.equal(mePatch.status, 200, JSON.stringify(mePatch.json))
    assert.deepEqual([(await memberRow(one.member.id)).name, (await memberRow(one.member.id)).marketing_opt_in], ['Net Uno', true])

    // The till and staff: a join each, and staff's Join of an account only.
    const tillJoin = await device(till, 'POST', '/pos-api/loyalty/members', { name: 'Net Till', email: 'net.till@zqx.test', agreed: true, ...extra })
    assert.equal(tillJoin.status, 201, JSON.stringify(tillJoin.json))
    const added = await owner.post('/api/loyalty/members', { name: 'Net Staff', email: 'net.staff@zqx.test', agreed: true, ...extra })
    assert.equal(added.status, 201, added.body)
    const three = await joinByWeb('net.three@zqx.test', 'Net Three', { loyalty: false })
    const staffJoin = await owner.post(`/api/loyalty/members/${three.member.id}/join-loyalty`, { agreed: true, ...extra })
    assert.equal(staffJoin.status, 200, staffJoin.body)
    assert.equal(staffJoin.json.in_programme, true)

    // Staff edits: a name, then the email.
    await ok(owner.patch('/api/loyalty/members/' + added.json.id, { name: 'Net Staffer', ...extra }))
    await ok(owner.patch('/api/loyalty/members/' + added.json.id, { email: 'net.staff2@zqx.test', ...extra }))
    const staffRow = await memberRow(added.json.id)
    assert.deepEqual([staffRow.name, staffRow.email], ['Net Staffer', 'net.staff2@zqx.test'])

    // A closed membership coming back through a join.
    await ok(owner.patch('/api/loyalty/members/' + tillJoin.json.member.id, { status: 'closed' }))
    const tillBack = await joinByWeb('net.till@zqx.test', 'Net Till', { extra })
    assert.equal(tillBack.member.id, tillJoin.json.member.id, 'the same membership')

    // The same guest in the other group: two memberships, nothing between them.
    const inB = await bOwner.post('/api/loyalty/members', { name: 'Net One', email: 'net.one@zqx.test', agreed: true, ...extra })
    assert.equal(inB.status, 201, inB.body)
    const [rowA, rowB] = [await memberRow(one.member.id), await memberRow(inB.json.id)]
    assert.equal(rowA.email_hash, rowB.email_hash, 'each group\'s own look-up key')
    assert.deepEqual([rowA.identity_id, rowB.identity_id], [null, null], 'not linked')

    assert.equal(await linkedCount(), 0, 'no member anywhere is linked across groups')
    assert.equal((await sql`SELECT count(*)::int AS n FROM loyalty_identities WHERE created_at >= ${t0}`)[0].n, 0, 'no identity made')
    assert.equal(await networkConsents(), 0, 'no consent to the network recorded')
  } finally {
    await sql`DELETE FROM loyalty_programmes WHERE scope = 'network'`
    await groupIn(ids.a, false)
    await groupIn(ids.b, false)
    await sql`UPDATE loyalty_programmes SET enabled = false WHERE tenant_id = ${ids.b} AND scope = 'tenant'`
  }
})

test('cross-group loyalty is off in the schema: a link is refused in a tenant transaction and in system mode, tenants never see identities, linkNetworkIdentity() links nothing, the sweep deletes unused identities', async () => {
  try {
    const [m] = await sql`SELECT id FROM loyalty_members WHERE tenant_id = ${ids.a} AND status = 'active' ORDER BY joined_at LIMIT 1`
    assert.ok(m, 'a member of A')
    // An identity, made in system mode (nothing in the app makes one).
    const [idn] = await sql`INSERT INTO loyalty_identities (email_hmac) VALUES (${randomHex()}) RETURNING id`
    // The link is refused by the CHECK, whoever writes it.
    await assert.rejects(
      withTenant(ids.a, tx => tx`UPDATE loyalty_members SET identity_id = ${idn.id} WHERE tenant_id = ${ids.a} AND id = ${m.id}`),
      e => e.code === '23514' && /loyalty_members_network_off/.test(e.constraint_name || e.message), 'a tenant transaction can\'t link')
    await assert.rejects(
      sql`UPDATE loyalty_members SET identity_id = ${idn.id} WHERE id = ${m.id}`,
      e => e.code === '23514', 'nor system mode')
    // Clearing is allowed.
    await withTenant(ids.a, tx => tx`UPDATE loyalty_members SET identity_id = NULL WHERE tenant_id = ${ids.a} AND id = ${m.id}`)
    // The seam links nothing.
    assert.deepEqual(await linkNetworkIdentity(ids.a, m.id), { linked: false, reason: 'off' })
    assert.equal((await memberRow(m.id)).identity_id, null)
    // RLS: a tenant transaction sees no identity and can't make one; system mode sees it.
    assert.equal(await withTenant(ids.a, tx => tx`SELECT count(*)::int AS n FROM loyalty_identities`.then(r => r[0].n)), 0)
    await assert.rejects(
      withTenant(ids.a, tx => tx`INSERT INTO loyalty_identities (email_hmac) VALUES (${randomHex()})`),
      e => e.code === '42501', 'a tenant transaction can\'t write one')
    assert.equal((await sql`SELECT count(*)::int AS n FROM loyalty_identities WHERE id = ${idn.id}`)[0].n, 1)
    // The sweep skips an identity a linking transaction holds (its foreign-key
    // check's key share lock), then deletes it once no member uses it.
    await sql.begin(async tx => {
      await tx`SELECT id FROM loyalty_identities WHERE id = ${idn.id} FOR KEY SHARE`
      await sweepLoyalty()
      assert.equal((await sql`SELECT count(*)::int AS n FROM loyalty_identities WHERE id = ${idn.id}`)[0].n, 1, 'held by a transaction: kept')
    })
    await sweepLoyalty()
    assert.equal((await sql`SELECT count(*)::int AS n FROM loyalty_identities`)[0].n, 0, 'the sweep deleted it')
    assert.equal(await linkedCount(), 0)
  } finally {
    // Nothing else writes identities: none is left for a later run on this database.
    await sql`DELETE FROM loyalty_identities`
  }
})

test('nothing in the API writes loyalty_identities; only the loyalty service and the reports catalogue name it', () => {
  const root = fileURLToPath(new URL('../src/', import.meta.url))
  const files = []
  const walk = dir => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = joinPath(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (/\.(js|mjs)$/.test(e.name)) files.push(p)
    }
  }
  walk(root)
  assert.ok(files.length > 100, 'the API\'s source was read')
  const naming = files.filter(p => readFileSync(p, 'utf8').includes('loyalty_identities')).map(p => relative(root, p).split('\\').join('/')).sort()
  assert.deepEqual(naming, ['reports/catalogue/loyalty.js', 'services/loyaltySvc.js'])
  const writers = files.filter(p => /insert\s+into\s+loyalty_identities|update\s+loyalty_identities/i.test(readFileSync(p, 'utf8')))
  assert.deepEqual(writers, [], 'no INSERT or UPDATE of loyalty_identities')
})
