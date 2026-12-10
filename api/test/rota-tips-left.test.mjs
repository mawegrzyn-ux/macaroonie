// What stays in the cash or bank after paying tips out (RR2, no migration),
// through the real pay route and Pepper's rota_tips: the reports fixture's
// three weeks (support/rotaWeek.mjs: a points pot with a fee paid in cash as
// shares, a manual pot paid by bank to two people, a house pot, moves, taps
// and a point tap) and the empty week after them. Each week's totals hold the
// identity and the row sums, and tipsLeftText() (shared/tipPots.js) says
// exactly what the Tips panel shows; Pepper gives the same sentence. Last,
// the £0 floor reached through the routes: shares typed by hand lowered after
// a move (that route has no balance check), with both channels short and a
// hand-on.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { fillRotaWeeks, addDays } from './support/rotaWeek.mjs'
import { makeContext } from '../src/ai/context.js'
import { audienceTools, parseInput } from '../src/ai/tools/index.js'
import { money } from '../src/ai/tools/util.js'
import { tipsLeftText } from '../../shared/tipPots.js'

const pn = n => Math.round(Number(n || 0) * 100)
const quiet = { info() {}, warn() {}, error() {}, debug() {} }
let ids, owner, V, seed, weeks

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  V = (await ok(owner.post('/api/venues', { name: 'Ware', slug: 'ware', timezone: 'Europe/London' }))).id
  const W = (await ok(owner.post('/api/venues', { name: 'Hertford', slug: 'hertford', timezone: 'Europe/London' }))).id
  seed = await fillRotaWeeks(owner, V, W)
  // The fixture's three weeks and the week after them, which it leaves empty.
  weeks = [...seed.weeks, addDays(seed.weeks[2], 7)]
})
after(closeApp)

/** The pay route's week, after checking the identity and that each channel's left is its pots less the rows. */
async function payWeek(week, label) {
  const page = await ok(owner.get(`/api/rota/venues/${V}/weeks/${week}/pay`), 'pay ' + label)
  const t = page.totals
  const lhs = pn(t.tips_cash_left) + pn(t.tips_bank_left)
  const common = pn(t.tips_left_over) - pn(t.tips_paid_over) + pn(t.tips_not_shared) - pn(t.tips_typed_over)
    + pn(t.tips_taken_out) - pn(t.tips_added) - pn(t.tips_floored)
  assert.equal(lhs, common + pn(t.tips_set_aside) + pn(t.tips_unallocated_points), label + ': identity')
  assert.equal(lhs, common + pn(t.tips_carry_out) - pn(t.tips_carried_in), label + ': identity with the carry')
  const shared = page.pots.filter(p => p.distribution !== 'house')
  for (const m of ['cash', 'bank']) {
    const held = shared.filter(p => p.payout_method === m).reduce((s, p) => s + pn(p.total), 0)
    assert.equal(pn(t[`tips_${m}_in`]), held, label + ': ' + m + ' in')
    assert.equal(pn(t[`tips_${m}_left`]), held - page.rows.reduce((s, r) => s + pn(r[`tip_${m}`]), 0), label + ': ' + m + ' left')
  }
  return page
}

const WORDS = [
  '£1.45 stays in the cash and £25.00 in the bank: £25.00 still to share in Bar tips, £3.43 held by spare points, £2.00 taken out, ' +
    '£1.00 more taken off with − than given out with +, £0.02 left over from sharing, £5.00 added.',
  '£0.55 more paid in cash than the cash pots hold and £10.00 stays in the bank: £10.00 still to share in Bar tips, ' +
    '£0.50 more given out with + than taken off with −, rounding paid out £0.05 more than the pots.',
  // Ben and Cal are paid £6.00 each by bank and hand it on in cash to Ivy.
  '£12.00 more paid by bank than the bank pots hold (the cash comes out even once £12.00 is handed on): ' +
    'shares typed for Bar tips come to £12.00 more than the pot.',
  // Every pot is £0.00 and only the carry is non-zero: carried money alone makes no line.
  null,
]

test('each week says what stays in the cash or bank, and why', async () => {
  for (const [i, week] of weeks.entries()) {
    const page = await payWeek(week, 'w' + (i + 1))
    assert.equal(tipsLeftText(page), WORDS[i], 'w' + (i + 1))
  }
  const w4 = await payWeek(weeks[3], 'w4')
  assert.equal(w4.totals.tips_carried_in, 3.93)
  assert.ok(w4.pots.every(p => p.total === 0))
})

async function rotaTips(week) {
  const ctx = makeContext({
    app: await getApp(), channel: 'staff_chat', tenantId: ids.a, log: quiet,
    auth: { authorization: 'Bearer test:' + A.owner }, principal: { sub: A.owner, email: A.owner + '@test.local' }, actor: A.owner + '@test.local',
  })
  const tool = audienceTools('staff').find(x => x.name === 'rota_tips')
  assert.ok(tool, 'rota_tips')
  return tool.run(ctx, parseInput(tool, { venue: 'Ware', week }))
}

test('Pepper\'s rota_tips gives the same sentence, and none for a week where nothing stays', async () => {
  await ok(owner.patch('/api/ai/settings', { staff_enabled: true }))
  const page = await payWeek(weeks[0], 'w1')
  const w1 = await rotaTips(weeks[0])
  assert.equal(w1.totals.left_after_paying_out, tipsLeftText(page, n => money(n, 'GBP')))
  assert.equal(w1.totals.left_after_paying_out, WORDS[0])
  const w4 = await rotaTips(weeks[3])
  assert.equal('left_after_paying_out' in w4.totals, false)
})

test('the £0 floor through the routes: typed shares lowered after a move', async () => {
  const w3 = weeks[2]
  const base = `/api/rota/venues/${V}/weeks/${w3}`
  // Allowed: Ivy has £12.00 typed in Bar tips.
  await ok(owner.post(`${base}/tip-moves`, { kind: 'money', action: 'move', from_staff_id: seed.staff.ivy.id,
    lines: [{ to_staff_id: seed.staff.ana.id, amount: 10 }] }), 'move from Ivy to Ana')
  // No balance check where shares are typed.
  await ok(owner.put(`${base}/pots/${seed.pot.bar.id}/manual`, { amounts: [{ staff_id: seed.staff.ivy.id, amount: 5 }] }), 'Ivy typed down to £5')
  const page = await payWeek(w3, 'w3 after')
  const row = name => page.rows.find(r => r.name === name)
  assert.equal(row('Ivy')?.tip_share ?? 0, 0)
  assert.equal(row('Ana').tip_cash, 10)
  for (const name of ['Ben', 'Cal']) {
    assert.equal(row(name).tip_bank, 2.5, name)
    assert.equal(row(name).tip_cash, -2.5, name)
  }
  assert.equal(page.totals.tips_floored, 5)
  assert.equal(page.totals.tips_handed_on, 5)
  assert.equal(tipsLeftText(page), '£5.00 more paid in cash (once £5.00 is handed on) and £5.00 more by bank than their pots hold: ' +
    'shares typed for Bar tips come to £5.00 more than the pot, £5.00 not taken off because nobody\'s tips go below £0.00.')
})
