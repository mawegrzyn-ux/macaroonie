// Gift vouchers in reports, Today and Pepper (gift vouchers steps P1 and P2,
// no migration; docs/VOUCHERS.md 11). P1: the liability work
// (voucher_balances, from balancesAt(), liabilityAt()'s rows) equals GET
// /api/vouchers/summary's outstanding, and a period that ended before the
// vouchers were sold has none; the movements' figures add up to the change
// in what is owed; the vouchers subject counts sold vouchers only; the
// expiring starter lists a voucher expiring in 30 days; another tenant's
// vouchers never show. P2: Today's vouchers source at the home venue lists
// the vouchers expiring this week, an email given up, a voucher on hold for
// a card dispute and an Other voucher payment naming one of ours; a role
// without Gift vouchers doesn't get it; another tenant's venue is refused.
// Pepper's tools find a voucher by number and by the last 4 with a name,
// refuse a whole code, give the totals, extend and cancel through the
// routes (the cancel card asks for the typed word), and keep to the page's
// permissions.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { startFakeClaude } from './support/fake-claude.mjs'

await startFakeClaude()
const { as, getApp, sql, ok, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')
const { fillTenant } = await import('./support/fixtures.mjs')
const { linkDevice } = await import('./support/devices.mjs')
const { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } = await import('../src/middleware/auth.js')
const { withTenant } = await import('../src/config/db.js')
const { ulid } = await import('../../shared/pos/ids.js')
const { freezeVoucher, homeVenue } = await import('../src/services/voucherSvc.js')
const { makeContext } = await import('../src/ai/context.js')
const { findTool } = await import('../src/ai/tools/index.js')
const { normaliseCode, formatCode } = await import('../../shared/vouchers.js')
// A valid code with no digit (codeFrom([10, 15, 20, 25, 30, 13, 18, 23, 28, 11, 16, 21, 26, 31, 14])).
const NO_DIGIT_CODE = 'AFMSYDJQWBGNTZEB'
const { CANCEL_WORD } = await import('../../shared/vouchers.js')

let ids, mine, owner, viewer, operator, bOwner, money, issued, codes, home, bVenue

async function call(method, url, { body, headers = {} } = {}) {
  const app = await getApp()
  const res = await app.inject({
    method, url,
    headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    payload: body !== undefined ? JSON.stringify(body) : undefined,
  })
  let json = null
  try { json = res.json() } catch { json = null }
  return { status: res.statusCode, json, body: res.body }
}

const run = (who, key, params = {}) => ok(who.post('/api/reports/starter:' + key + '/run', { params, fresh: true }), 'starter ' + key)
const preview = (who, spec) => ok(who.post('/api/reports/preview', { spec: { version: 1, ...spec } }), 'preview ' + spec.subject)
const quiet = { info() {}, warn() {}, error() {}, debug() {} }
async function ctxFor(sub) {
  return makeContext({
    app: await getApp(), channel: 'staff_chat', tenantId: ids.a, log: quiet,
    auth: { authorization: 'Bearer test:' + sub }, principal: { sub, email: sub + '@test.local' }, actor: sub,
  })
}
async function tool(sub, name, input, step = 'run') {
  const ctx = await ctxFor(sub)
  const t = findTool(ctx, name)
  assert.ok(t, name)
  const parsed = t.input.parse(input)
  try { return { ok: true, out: await t[step](ctx, parsed) } } catch (e) { return { ok: false, status: e.status, error: e.message } }
}

before(async () => {
  ids = await resetAndSeed()
  mine = await fillTenant(A.owner, ids.a)
  assert.deepEqual(mine.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  viewer = as(A.viewer, ids.a)
  operator = as(A.operator, ids.a)
  bOwner = as(B.owner, ids.b)
  const designs = await ok(owner.get('/api/vouchers/designs'))
  money = designs.find(d => d.kind === 'money' && d.status === 'on_sale')
  assert.ok(money, 'the fixtures\' money design')
  const two = await ok(owner.post('/api/vouchers/issue', {
    design_id: money.id, amount_pence: 5000, count: 2, paid_by: 'bank_transfer', buyer: { name: 'Pat Buyer', email: 'pat@buyer.test' },
  }), 'issue')
  const gift = await ok(owner.post('/api/vouchers/issue', {
    design_id: money.id, amount_pence: 5000, count: 1, paid_by: 'bank_transfer',
    buyer: { name: 'Pat Buyer', email: 'pat@buyer.test' }, recipient: { name: 'Robin Gift', email: 'robin@gift.test' },
  }), 'issue a gift')
  issued = [...two.vouchers, ...gift.vouchers]
  codes = issued.map(v => v.code).filter(Boolean)
  home = await withTenant(ids.a, tx => homeVenue(tx, ids.a))
  // Tenant B: a venue, vouchers on and a voucher of its own, which A's reports must never count.
  bVenue = await ok(bOwner.post('/api/venues', { name: 'Their place', slug: 'their-place-p1', timezone: 'Europe/London', currency: 'GBP' }))
  await ok(bOwner.patch('/api/website/tenant-site', { subdomain_slug: 'bqx-vouchers-p1' }))
  const bs = await ok(bOwner.get('/api/vouchers/settings'))
  await ok(bOwner.put('/api/vouchers/settings', { enabled: true, settings: { ...bs.settings, accounts: false } }))
  const bDesign = await ok(bOwner.post('/api/vouchers/designs', { name: 'Theirs', kind: 'money', status: 'on_sale', product: { amounts: [1000] }, layout: {} }))
  await ok(bOwner.post('/api/vouchers/issue', { design_id: bDesign.id, amount_pence: 1000, count: 2, paid_by: 'cash' }))
})
after(closeApp)

test('P1: the liability as at today is the summary\'s outstanding; a period that ended before the sale has none', async () => {
  // A spend-like adjust on one, so the balances differ from the face values.
  await ok(owner.post('/api/vouchers/' + issued[0].id + '/adjust', { amount_pence: -1200, reason: 'Paid on paper' }), 'adjust')
  const summary = await ok(owner.get('/api/vouchers/summary'))
  const r = await run(owner, 'vouchers_outstanding')
  const [count, liability, vat, net] = r.totals.cells.slice(1)
  assert.equal(count, summary.outstanding.count)
  assert.equal(Math.round(liability * 100), summary.outstanding.gross)
  assert.equal(Math.round(vat * 100), summary.outstanding.spv_vat)
  assert.equal(Math.round(net * 100), summary.outstanding.net)
  const [own] = await sql`SELECT COALESCE(sum(balance_pence), 0)::int AS p FROM vouchers WHERE tenant_id = ${ids.a}`
  assert.equal(Math.round(liability * 100), own.p, 'only this tenant\'s vouchers')
  const before = await run(owner, 'vouchers_outstanding', { period: { relative: 'last_month' } })
  assert.equal(before.rows.length, 0, 'nothing was owed at the end of last month')
  // A venue picked leaves out Head office's (the office sold these).
  const atVenue = await run(owner, 'vouchers_outstanding', { venues: [mine.ids.venue] })
  assert.equal(atVenue.rows.length, 0)
})

test('P1: movements add up to the change in what is owed, and the vouchers subject counts sold vouchers', async () => {
  const summary = await ok(owner.get('/api/vouchers/summary'))
  const h = await preview(owner, {
    subject: 'vouchers.history', kind: 'summary',
    values: ['sold_count', 'sold', 'adjusted', 'change'].map(measure => ({ measure })),
  })
  const [soldCount, sold, adjusted, change] = h.rows[0].cells
  const [x] = await sql`SELECT count(*) FILTER (WHERE kind = 'issue')::int AS n, COALESCE(sum(amount_pence) FILTER (WHERE kind = 'issue'), 0)::int AS sold,
                               COALESCE(sum(amount_pence) FILTER (WHERE kind = 'adjust'), 0)::int AS adjusted
                          FROM voucher_history WHERE tenant_id = ${ids.a}`
  assert.equal(soldCount, x.n)
  assert.equal(Math.round(sold * 100), x.sold)
  assert.equal(Math.round(adjusted * 100), x.adjusted)
  assert.ok(x.adjusted <= -1200)
  assert.equal(Math.round(change * 100), summary.outstanding.gross)
  const v = await preview(owner, { subject: 'vouchers.vouchers', kind: 'summary', values: [{ measure: 'vouchers' }, { measure: 'outstanding' }] })
  const [soldRows] = await sql`SELECT count(*)::int AS n FROM vouchers WHERE tenant_id = ${ids.a} AND activated_at IS NOT NULL`
  assert.equal(v.rows[0].cells[0], soldRows.n, 'sold vouchers only')
  assert.equal(Math.round(v.rows[0].cells[1] * 100), summary.outstanding.gross)
  const list = await preview(owner, { subject: 'vouchers.vouchers', kind: 'list', rows: ['voucher_no', 'sold_place', 'balance'] })
  const mineRows = list.rows.filter(x => issued.some(i => i.voucher_no === x.cells[0]))
  assert.equal(mineRows.length, 3)
  assert.ok(mineRows.every(x => x.cells[1] === 'Head office'), 'an office sale is Head office')
  const text = JSON.stringify(list) + JSON.stringify(h)
  for (const c of codes) assert.ok(!text.includes(c.replace(/\s/g, '')) && !text.includes(c), 'no code in a report')
})

test('P1: the expiring starter lists a voucher that expires in the next 30 days', async () => {
  await sql`UPDATE vouchers SET expires_at = now() + interval '3 days' WHERE id = ${issued[1].id}`
  const r = await run(owner, 'vouchers_expiring')
  const nos = r.rows.map(x => x.cells[1])
  assert.deepEqual(nos, [issued[1].voucher_no])
})

test('P2: Today at the home venue lists expiring vouchers, emails not sent, disputes and Other voucher payments naming ours', async () => {
  assert.equal(home.id, mine.ids.venue, 'the fixtures\' venue is the home venue')
  // An email given up on voucher 3, and voucher 2 put on hold by a card dispute.
  await sql`INSERT INTO voucher_emails (tenant_id, voucher_id, kind, to_role, to_hint, tries, failed_at, last_error)
            VALUES (${ids.a}, ${issued[2].id}, 'recipient', 'recipient', 'r***@gift.test', 5, now(), 'Bounced')`
  await withTenant(ids.a, tx => freezeVoucher(tx, ids.a, issued[1].id, { reason: 'Card dispute', source: { source_kind: 'dispute', source_id: 'du_test_1' } }))
  // A till's Other voucher payment naming voucher 1 by its number.
  const till = await linkDevice(owner, mine.ids.venue, { kind: 'terminal', name: 'Voucher till' })
  const checkId = ulid()
  const paymentId = ulid()
  const line = { id: ulid(), item_id: mine.made?.dish?.id || null, name: 'Pad Thai', qty: 1, unit_price: 800, modifiers: [], vat_rate: 20 }
  const events = [
    ['check.opened', { mode: 'counter' }],
    ['line.added', { line }],
    ['payment.added', { payment: { id: paymentId, tender: 'voucher', amount: 800, voucher_no: issued[0].voucher_no } }],
    ['check.closed', {}],
  ]
  const res = await call('POST', '/pos-api/events', {
    body: { events: events.map(([type, payload]) => ({ id: ulid(), type, payload, check_id: checkId, staff_id: mine.ids.staff, client_at: new Date().toISOString() })) },
    headers: { authorization: `Device ${till.device_id}.${till.secret}` },
  })
  assert.equal(res.status, 200, JSON.stringify(res.json))
  assert.ok(res.json.results.every(r => r.ok), JSON.stringify(res.json.results))

  const feed = await ok(owner.get('/api/ops/today?venue_id=' + mine.ids.venue))
  const cards = feed.tasks.filter(t => t.area === 'vouchers')
  const kinds = cards.map(t => t.kind).sort()
  assert.deepEqual(kinds, ['voucher_dispute', 'voucher_emails_failed', 'voucher_payment_to_settle', 'vouchers_expiring'], JSON.stringify(cards))
  const byKind = Object.fromEntries(cards.map(t => [t.kind, t]))
  assert.match(byKind.vouchers_expiring.title, /^1 gift voucher expiring this week$/)
  assert.equal(byKind.vouchers_expiring.action.path, '/vouchers?voucher=' + issued[1].id)
  assert.match(byKind.voucher_emails_failed.detail, new RegExp(issued[2].voucher_no))
  assert.equal(byKind.voucher_dispute.action.path, '/vouchers?voucher=' + issued[1].id)
  assert.match(byKind.voucher_payment_to_settle.detail, /£8\.00/)
  assert.equal(byKind.voucher_payment_to_settle.action.path, '/vouchers?voucher=' + issued[0].id)
  assert.equal(byKind.voucher_payment_to_settle.can_act, true)
  // Settled by an adjust that names it: the card goes.
  await ok(owner.post('/api/vouchers/' + issued[0].id + '/adjust', { reason: 'The till took it', payment_id: paymentId }), 'settle')
  const again = await ok(owner.get('/api/ops/today?venue_id=' + mine.ids.venue))
  assert.ok(!again.tasks.some(t => t.kind === 'voucher_payment_to_settle'), 'settled')
  // The route: the tenant's own venue only; View is enough to read.
  assert.equal((await owner.get('/api/vouchers/today?venue_id=' + bVenue.id)).status, 404)
  assert.equal((await owner.get('/api/vouchers/today')).status, 400)
  assert.equal((await bOwner.get('/api/vouchers/today?venue_id=' + mine.ids.venue)).status, 404)
})

test('P2: a role without Gift vouchers gets no vouchers part of Today', async () => {
  const role = await ok(owner.post('/api/access/roles', { key: 'nov', label: 'No vouchers', permissions: { food_safety: 'manage' } }), 'role')
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id)
            VALUES (${ids.a}, 'a-no-vouchers@test.local', 'operator', 'a-no-vouchers', ${role.id})`
  const feed = await ok(as('a-no-vouchers', ids.a).get('/api/ops/today?venue_id=' + mine.ids.venue))
  assert.ok((feed.not_included || []).includes('vouchers'), JSON.stringify(feed.not_included))
  assert.ok(!feed.tasks.some(t => t.area === 'vouchers'))
})

test('P2: Pepper finds a voucher by number or last 4 with a name, never takes a code, and gives the totals', async () => {
  const byNo = await tool(A.owner, 'find_voucher', { number: issued[2].voucher_no })
  assert.ok(byNo.ok, byNo.error)
  assert.equal(byNo.out.vouchers[0].voucher, issued[2].voucher_no)
  assert.equal(byNo.out.vouchers[0].for, 'Robin Gift')
  assert.ok(!JSON.stringify(byNo.out).includes(issued[2].code_hint), 'no code, not even its last 4')
  const four = await tool(A.owner, 'find_voucher', { last4: issued[2].code_hint, name: 'Robin' })
  assert.deepEqual(four.out.vouchers.map(v => v.voucher), [issued[2].voucher_no])
  const alone = await tool(A.owner, 'find_voucher', { last4: issued[2].code_hint })
  assert.equal(alone.status, 422)
  const code = await tool(A.owner, 'find_voucher', { number: codes[0] })
  assert.equal(code.status, 422)
  assert.match(code.error, /never typed to Pepper/)
  const byName = await tool(A.owner, 'find_voucher', { name: codes[0] })
  assert.equal(byName.status, 422, 'a code typed as a name is refused too')
  const sum = await tool(A.owner, 'voucher_summary', {})
  assert.ok(sum.ok, sum.error)
  assert.match(sum.out.owed_now, /^£\d/)
})

test('P2: Pepper extends and cancels through the routes, with the page\'s permissions', async () => {
  const v = issued[2]
  const day = new Date(Date.now() + 400 * 86400_000).toISOString().slice(0, 10)
  const card = await tool(A.owner, 'extend_voucher', { voucher: v.voucher_no, expires_on: day, reason: 'Asked nicely' }, 'describe')
  assert.ok(card.ok, card.error)
  assert.equal(card.out.pin.voucher_id, v.id)
  const done = await tool(A.owner, 'extend_voucher', { voucher: v.voucher_no, expires_on: day, reason: 'Asked nicely', voucher_id: v.id })
  assert.ok(done.ok, done.error)
  assert.equal((await ok(owner.get('/api/vouchers/' + v.id))).expires_on, day)
  // Another voucher's id pinned with this number is refused.
  const swapped = await tool(A.owner, 'extend_voucher', { voucher: v.voucher_no, expires_on: day, reason: 'x', voucher_id: issued[0].id })
  assert.equal(swapped.status, 409)
  // Viewer can't extend; operator (Use) can't cancel.
  assert.equal((await tool(A.viewer, 'extend_voucher', { voucher: v.voucher_no, expires_on: day, reason: 'x' }, 'describe')).status, 403)
  assert.equal((await tool(A.operator, 'cancel_voucher', { voucher: v.voucher_no, reason: 'x' }, 'describe')).status, 403)
  const cancelCard = await tool(A.owner, 'cancel_voucher', { voucher: v.voucher_no, reason: 'Sold by mistake' }, 'describe')
  assert.ok(cancelCard.ok, cancelCard.error)
  assert.equal(cancelCard.out.confirm_word, CANCEL_WORD)
  const cancelled = await tool(A.owner, 'cancel_voucher', { voucher: v.voucher_no, reason: 'Sold by mistake', voucher_id: v.id })
  assert.ok(cancelled.ok, cancelled.error)
  assert.equal((await ok(owner.get('/api/vouchers/' + v.id))).status, 'cancelled')
  const [row] = await sql`SELECT input FROM ai_actions WHERE tenant_id = ${ids.a} AND tool = 'cancel_voucher' ORDER BY created_at DESC LIMIT 1`
  assert.ok(row, 'audited')
  for (const c of codes) assert.ok(!JSON.stringify(row.input).includes(c), 'no code in the audit')
})

// Review fixes (22 Dec 2026).
test('P1 fixes: the liability beside a weekly subject is at the period\'s end, never widened, and a past day counts up to its last moment', async () => {
  const { runner } = await import('./support/reports.mjs')
  const run = runner(ids.a)
  const figure = (res, key) => { const i = res.columns.findIndex(c => c.key === key); return (res.totals || res.rows[0])?.cells[i] ?? res.rows[0]?.cells[i] }
  const out = await ok(owner.post('/api/vouchers/issue', { design_id: money.id, amount_pence: 5000, count: 1, paid_by: 'cash' }), 'issue')
  const id = out.vouchers[0].id
  // Sold at the last microsecond of Tuesday 15 Dec in London.
  await sql`UPDATE voucher_history SET created_at = '2026-12-15T23:59:59.999Z' WHERE voucher_id = ${id}`
  const P = { field: 'date', op: 'in_period', value: { from: '2026-12-14', to: '2026-12-20' } }
  const day = { field: 'date', op: 'in_period', value: { from: '2026-12-15', to: '2026-12-15' } }
  const mineOnly = { field: 'voucher.voucher_no', op: 'is', value: out.vouchers[0].voucher_no }
  const alone = await run({ subject: 'vouchers.balances', rows: [], values: [{ key: 'liab', measure: 'liability' }], filters: [P, mineOnly] })
  assert.equal(figure(alone, 'liab'), 50, JSON.stringify(alone.rows))
  const onTheDay = await run({ subject: 'vouchers.balances', rows: [], values: [{ key: 'liab', measure: 'liability' }], filters: [day, mineOnly] })
  assert.equal(figure(onTheDay, 'liab'), 50, 'a movement in the day\'s last second counts that day')
  const beside = await run({
    subject: 'rota.staff_weeks', rows: [], filters: [P],
    also: [{ key: 'v', subject: 'vouchers.balances', filters: [mineOnly] }],
    values: [{ key: 'pay', measure: 'pay_total' }, { key: 'liab', measure: 'liability', from: 'v' }],
  })
  assert.equal(figure(beside, 'liab'), 50, 'beside the rota\'s weeks: as at Sunday 20 Dec, not six days on')
  await sql`DELETE FROM voucher_history WHERE voucher_id = ${id}`
  await sql`UPDATE vouchers SET balance_pence = 0, status = 'cancelled' WHERE id = ${id}`
})

test('P2 fixes: owner or admin only for the dispute and payment cards and Pepper\'s cancel; codes and names', async () => {
  const role = await ok(owner.post('/api/access/roles', { key: 'vmgr', label: 'Voucher manager', permissions: { vouchers: 'manage' } }), 'role')
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id)
            VALUES (${ids.a}, 'a-vmgr@test.local', 'operator', 'a-vmgr', ${role.id})`
  const feed = await ok(as('a-vmgr', ids.a).get('/api/ops/today?venue_id=' + mine.ids.venue))
  const dispute = feed.tasks.find(t => t.kind === 'voucher_dispute')
  assert.ok(dispute, 'a Manage role sees the dispute')
  assert.equal(dispute.can_act, false, 'but taking it off hold is owner or admin')
  const own = await ok(owner.get('/api/ops/today?venue_id=' + mine.ids.venue))
  assert.equal(own.tasks.find(t => t.kind === 'voucher_dispute').can_act, true)
  const card = await tool('a-vmgr', 'cancel_voucher', { voucher: issued[0].voucher_no, reason: 'x' }, 'describe')
  assert.equal(card.status, 403)
  assert.match(card.error, /owners and admins/)
  // A code in a reason is refused before anything is looked up or kept.
  const withCode = await tool(A.owner, 'extend_voucher', { voucher: issued[0].voucher_no, expires_on: '2030-01-01', reason: 'It says ' + codes[0] }, 'describe')
  assert.equal(withCode.status, 422)
  // A code with no digit (about 1 in 400 are) is pinned, so the case never rests on chance.
  assert.ok(!/\d/.test(NO_DIGIT_CODE) && normaliseCode(NO_DIGIT_CODE) === NO_DIGIT_CODE)
  for (const reason of ['It says ' + formatCode(NO_DIGIT_CODE), 'Guest read out ' + NO_DIGIT_CODE.toLowerCase() + '.', 'It says ' + formatCode(NO_DIGIT_CODE.slice(0, 15))]) {
    const refused = await tool(A.owner, 'extend_voucher', { voucher: issued[0].voucher_no, expires_on: '2030-01-01', reason }, 'describe')
    assert.equal(refused.status, 422, reason)
  }
  // Ordinary reasons with numbers and dates are not codes.
  for (const reason of ['Extended by 30 days', 'Guest asked on 12 Dec', 'Lost in post 2026']) {
    const card = await tool(A.owner, 'extend_voucher', { voucher: issued[0].voucher_no, expires_on: '2030-01-01', reason }, 'describe')
    assert.notEqual(card.status, 422, reason + ': ' + card.error)
  }
  // A name of 4 characters that is a voucher's last 4 finds nothing by the code.
  const four = await tool(A.owner, 'find_voucher', { name: issued[2].code_hint })
  assert.ok(four.ok, four.error)
  assert.ok(!four.out.vouchers.some(v => v.voucher === issued[2].voucher_no), 'the last 4 alone never finds a voucher')
})
