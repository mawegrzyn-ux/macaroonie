// Rota rules apply from a week (RR1, migration 342): a tip or pay rule
// changed from a week changes that week and the weeks after it, and the
// weeks before it keep the rule they had (setRules() in
// services/rotaRules.js; each week read with its own rules by
// loadRuleBook() in services/rotaWeeks.js). Three weeks at Ware and one at
// Hertford (support/rotaWeek.mjs), each change held to the Rota page's own
// figures (GET .../weeks/:week/pay) before and after it:
//   1  the owner's case: rounding off with no week leaves past weeks as they were
//   2  rounding off from an earlier week; the carry stays
//   3  a shift's points        4  a role's multiplier, a person's role
//   5  which pot a source feeds  6  how a pot is shared
//   7  pay and a shift's own rate; filling wages
//   8  shifts switched off and made from a week; ticks and copies
//   9  deletes: what was used is switched off, what wasn't goes
//   10 one field's timeline: replace, undo, every week, back again, no later week
//   11 what a dry run reaches  12 the reports agree  13 permissions, other groups
//   14 who made a change on a shared device  15 this week in a dry run
//   16 a wage carried from Cash Recon, and 17 service charge in Cash Recon,
//      count as weeks on the rota  18 migration 342's seed
//   19 the same value from an earlier week moves a later change back; the
//      same value and weeks writes nothing  20 a dry run counts only weeks
//      whose value changes  21 deletes: made this week goes at once, what was
//      used says how, already off says since when; a shift counts hourly
//      periods only in weeks it is on  22 wage weeks are weeks the rota
//      holds, never wages typed in by hand  23 a pot switched off or deleted
//      takes its sources out of it from the week: one moved into it goes
//      back (never into a pot that is off then, so two pots binned in
//      either order end the same), one feeding it then feeds no pot, a
//      later move stays; already off with a source still feeding it says
//      what is left; shares typed by hand in a week it takes source money
//      out of refuse it  24 tip rounding reaches only weeks some pot holds
//      money in  25 the browser's Bar case: off from the week with typed
//      shares refused, from the week after allowed  26 a new group's pot
//      just made with a source ticked is deleted at once  27 pay type, paid
//      per and rate move together: a rate from an earlier week replaces a
//      later switch of pay type; a rate alone writes only the rate. Case 26
//      also has every pot off in a week: its pay says so (no_pots)
//   28 own shift rates are part of the pay: the office's whole pay body,
//      own rates included, from an earlier week replaces the later pay; an
//      own rate alone keeps that week's pay type; removing a week's pay
//      change takes the whole pay of that week, with a dry run
//   29 a pot's switch-off has no Remove (blocked in the dry run, 422,
//      nothing written, the words say how): the editor's On from that week
//      with its sources ticked puts it back in one save; a source's no-pot
//      row while the pot is off is refused and says how (the pot on again
//      from that week, then the Remove; or, the pot on again from a later
//      week, the source ticked from then); a pot on again this week takes
//      the bin from that week first
//   30 the bin's switch-off from last week put back by the editor, every
//      source and both weeks' pay as before the bin: a source moved in a
//      week after the Off by a second save from that week, one that fed
//      the pot and moved to another pot since left unticked and its no-pot
//      row removed once the pot is on, one ticked in from the Off week and
//      moved to another pot since ticked, then ticked in that pot again; a
//      pot's On has no Remove either, and the bin from its week switches a
//      pot never used off (it deletes one only from this week); took is gone
//   31 a pot with later On and Off rows: the words make each later one
//      again, and following them leaves the later weeks as they were; a
//      source's no-pot row another pot's bin wrote; a pot shared by hand
//      with a share typed in a week the bin reaches: cleared, the steps
//      followed, typed again where the pot is on again, and not where an
//      On was undone; an On with a later Off: the bin, then the Off's no-pot
//      change of the source it sends back removed; a pot made from a later
//      week, off and on again since: a source's no-pot row names each
//      stretch it is on in, and ticking and unticking as the words say puts
//      the source in it in exactly those weeks; a pot never used, on this
//      week: the bin from its switch-off's week switches it off (it deletes
//      only from this week), and following the words leaves it on in every
//      week, its source ticked this week again by a second save
//   32 a pot fed only by a source ticked into it from its Off's week, on
//      again since: today's rows show it never used (the switch-off took the
//      source out), but the bin from that earlier week switches it off, and
//      the On with its sources from the week puts the source back in every
//      week it was in before
//   33 the Off's words followed as an operator would (followSteps(): the pot
//      editor's save rule, and Help's: the sources ticked into the pot from
//      the Off's week ticked in its save, one ticked in only in a later week
//      by a second save from that week), for a source ticked in only in a
//      later week, one ticked back in this week by the later On, one ticked
//      in this week by its own save after an On without it, and a pot
//      switched off in its editor with a source ticked in this week: every
//      week's pot for each source, and the pot's On, as before the switch-off
//   34 the bin deletes a pot never used only from this week; from an earlier
//      week it switches it off (used 'none'), and the dry run says which
// Case 23 also has a source going back to a pot that is off from a later
// week (none_from), and case 25 the words for shares typed this week.
// A save writes only what it changes: a pot's whole source list sent back
// for every week leaves dated rows of the sources it doesn't change alone
// (case 5). A person's own shift rates are part of their pay: their whole
// list from a week sets the whole pay from it (cases 7 and 28).
// The clock: "this week" comes from the API's own answers, and is only
// checked (case 1) as a Monday after the seed's weeks.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { as, ok, closeApp, sql } from './support/app.mjs'
import { DEVICE_HEADER, ACT_HEADER } from '../src/middleware/sharedDevice.js'
import { resetAndSeed, A, B, PLATFORM } from './support/seed.mjs'
import { fillRotaWeeks, addDays } from './support/rotaWeek.mjs'
import { runner, rowsOf } from './support/reports.mjs'

const R = '/api/rota'
let ids, owner, V, W, seed, w1, w2, w3, thisWeek

const payOf = (week, venue = V) => ok(owner.get(`${R}/venues/${venue}/weeks/${week}/pay`), 'pay ' + week)
const weekOf = week => ok(owner.get(`${R}/venues/${V}/weeks/${week}`), 'week ' + week)
const snap = () => Promise.all([w1, w2, w3].map(w => payOf(w)))
const setup = () => ok(owner.get(R + '/setup'), 'setup')
const byName = (p, name) => p.rows.find(r => r.name === name)
const potOf = (p, name) => p.pots.find(x => x.name === name)
const isMonday = d => new Date(d + 'T00:00:00Z').getUTCDay() === 1
// "w/c 7 Dec 2026", as the API words a week.
const wc = monday => 'w/c ' + new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
  .format(new Date(monday + 'T12:00:00Z'))
// The words for an On with no later rows (potSwitchSteps() in
// shared/tipPots.js): the bin deletes a pot never used only from this week,
// where the panel starts, and that delete undoes the On too.
const onDelete = name => `If the panel offers Yes, delete instead, that deletes ${name}, which undoes it too: it is offered only from this week, for a pot that has never held money and that no source fed before this week.`
const reach = impact => impact.past_weeks.map(p => [p.venue_name, p.from, p.to, p.weeks])
const moves = impact => impact.changes.map(c => [c.rule, c.from, c.to])
const count = async (table, where) => (await sql`SELECT count(*)::int AS n FROM ${sql(table)} WHERE ${where}`)[0].n
const ruleRows = () => count('rota_rule_changes', sql`tenant_id = ${ids.a}`)
async function status(promise) {
  const res = await promise
  return { code: res.status, body: res.json }
}
// A week's entries as the whole-week PUT takes them back.
const bodies = entries => entries.map(({ staff_id, work_date, shift_id, start_time, end_time, status }) =>
  ({ staff_id, work_date, shift_id, start_time, end_time, status }))
const putEntries = (week, entries) => owner.put(`${R}/venues/${V}/weeks/${week}/entries`, { entries })

// The pot editor (PotForm), as an operator uses it: opened on the pot as it
// is this week, a tick or untick toggles against what is ticked now (a
// source already ticked can't be ticked again), and Save from a week sends
// is_active only when it differs from this week and source_ids only when a
// tick changed. Returns what it sent, or null when there was nothing to save.
async function potEditor(potId, { on, tick = [], untick = [] }, week) {
  const pot = (await setup()).pots.find(p => p.id === potId)
  const now = new Set(pot.source_ids)
  const added = tick.filter(id => !now.has(id))
  const taken = untick.filter(id => now.has(id))
  const body = {
    ...(on !== undefined && on !== pot.is_active ? { is_active: on } : {}),
    ...(added.length || taken.length ? { source_ids: [...new Set([...pot.source_ids.filter(id => !taken.includes(id)), ...added])] } : {}),
  }
  if (!Object.keys(body).length) return null
  await ok(owner.patch(`${R}/pots/${potId}`, { ...body, from_week: week }), 'pot editor from ' + week)
  return body
}

// Follows a pot's switch-back words (potSwitchSteps(), as the refusal and
// Rule changes give them) through the routes as an operator would: each bin
// step picks its week in the panel (the dry run must switch the pot off),
// each save is the pot editor's (potEditor()), and "its sources" are Help's:
// ticks[week] lists the sources to tick from that week. Those of the step's
// own week are ticked in its save; a later week's (a source ticked into the
// pot only in a later week) are a second save from that week, made in week
// order before any step from a later week. Returns the steps it read.
async function followSteps(potId, words, ticks = {}, weeks = []) {
  const steps = words.slice(words.indexOf('To undo it, ') + 'To undo it, '.length, -1).split('. ')
  const week = text => {
    const w = weeks.find(x => wc(x) === text)
    assert.ok(w, 'a week the test knows: ' + text)
    return w
  }
  const WC = '(w/c \\d{1,2} \\w+ \\d{4})'
  const extra = new Set()
  let sentBack = []
  const extrasBefore = async limit => {
    for (const y of [...extra].sort()) {
      if (limit != null && y >= limit) continue
      extra.delete(y)
      await potEditor(potId, { tick: ticks[y] }, y)
    }
  }
  const bin = async w => {
    await extrasBefore(w)
    const dry = await ok(owner.delete(`${R}/pots/${potId}?from_week=${w}&dry_run=true`))
    assert.equal(dry.action, 'switch_off', 'the bin from ' + w + ' switches it off')
    assert.equal(dry.blocked, null)
    sentBack = dry.changes.filter(c => c.rule === 'source.pot' && c.to).map(c => c.subj.source_id)
    assert.equal((await owner.delete(`${R}/pots/${potId}?from_week=${w}`)).status, 204)
  }
  for (const step of steps) {
    let m
    if ((m = step.match(new RegExp(`tap Delete tip pot and switch it off from ${WC}(, as it is on this week)?$`)))) {
      await bin(week(m[1]))
    } else if ((m = step.match(new RegExp(`^Then switch it off again from ${WC} with Delete tip pot$`)))) {
      await bin(week(m[1]))
    } else if ((m = step.match(new RegExp(`^(?:open .+ in Tip pots|Then open it again), tick On and its sources, and save from ${WC}$`)))) {
      const w = week(m[1])
      await potEditor(potId, { on: true, tick: ticks[w] ?? [] }, w)
      for (const y of Object.keys(ticks)) if (y > w) extra.add(y)
    } else if ((m = step.match(new RegExp(`^Then switch it on again from ${WC}: tick On and its sources, and save from that week$`)))) {
      const w = week(m[1])
      await extrasBefore(w)
      extra.delete(w)
      await potEditor(potId, { on: true, tick: ticks[w] ?? [] }, w)
    } else if ((m = step.match(new RegExp(`^Then, in Rule changes, remove the "no pot" change from ${WC} of each source Delete tip pot sends back to another pot, where it has one$`)))) {
      const w = week(m[1])
      for (const id of sentBack) {
        const row = (await setup()).changes.find(c => c.rule === 'source.pot' && c.source_id === id && c.from_week === w && c.value === null)
        if (row) await ok(owner.delete(`${R}/rule-changes/${row.id}`), 'no-pot row removed')
      }
    } else if (!step.startsWith('If the panel offers Yes, delete instead')) {
      assert.fail('a step the operator can follow: ' + step)
    }
  }
  await extrasBefore(null)
  return steps
}

// Each week: the pot that holds each source's money (the Rota page's own
// figures), and whether each pot is on (its pot.active rows, else its live
// On in every week).
async function potWeeksState(weeks, srcs, pots) {
  const s = await setup()
  const onIn = (potId, week) => {
    const rows = s.changes.filter(c => c.rule === 'pot.active' && c.pot_id === potId).sort((a, b) => (a.from_week < b.from_week ? -1 : 1))
    if (!rows.length) return s.pots.find(p => p.id === potId)?.is_active ?? null
    return rows.filter(c => c.from_week <= week).at(-1)?.value ?? null
  }
  return Promise.all(weeks.map(async week => {
    const p = await payOf(week)
    return [week, ...srcs.map(x => p.pots.find(y => (y.sources ?? []).some(z => z.id === x.id))?.name ?? null),
      ...pots.map(x => onIn(x.id, week))]
  }))
}

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  V = (await ok(owner.post('/api/venues', { name: 'Ware', slug: 'ware', timezone: 'Europe/London' }))).id
  W = (await ok(owner.post('/api/venues', { name: 'Hertford', slug: 'hertford', timezone: 'Europe/London' }))).id
  // Nothing on the rota yet: a change with no week is for every week, and
  // leaves no rows.
  const first = await ok(owner.patch(R + '/settings', { tip_round_to: 0.5 }), 'rounding before any week')
  assert.equal(first.every_week, true)
  assert.equal(first.from_week, first.this_week)
  assert.equal(first.tip_round_to, 0.5)
  assert.equal(await ruleRows(), 0)
  thisWeek = first.this_week
  seed = await fillRotaWeeks(owner, V, W)
  ;[w1, w2, w3] = seed.weeks
  // The seed sets each rule for every week ('start'): still no rows.
  assert.equal(await ruleRows(), 0)
})
after(closeApp)

test('the owner\'s case: rounding turned off with no week leaves the weeks on the rota exactly as they were', async () => {
  const was = await snap()
  assert.deepEqual(was[0].tip_rounding, { to: 0.1, mode: 'nearest' })
  const res = await ok(owner.patch(R + '/settings', { tip_round_to: null }))
  assert.equal(res.tip_round_to, null)
  assert.equal(res.every_week, false)
  assert.equal(res.from_week, res.this_week, 'from this week')
  assert.deepEqual(moves(res), [['tip_round_to', 0.1, null]])
  assert.deepEqual(res.past_weeks, [], 'no week before this one changes')

  const now = await snap()
  for (let i = 0; i < 3; i++) assert.deepEqual(now[i], was[i], 'week ' + (i + 1) + ' as it was')
  assert.deepEqual(now[0].tip_rounding, { to: 0.1, mode: 'nearest' })
  assert.equal(byName(now[1], 'Ana').pot_shares[seed.pot.floor.id], 20.1, 'rounded to 10p, as before')

  const s = await setup()
  assert.equal(s.settings.tip_round_to, null, 'set up now: no rounding')
  const rows = s.changes.filter(c => c.rule === 'tip_round_to')
  assert.deepEqual(rows.map(c => [c.value, c.before]), [[null, 0.1], [0.1, null]])
  assert.equal(rows[1].from_week, '-infinity')
  const from = rows[0].from_week
  assert.ok(isMonday(from) && from > w3, 'from a Monday after the seed\'s weeks: ' + from)
  assert.equal(from, res.this_week)
  // This week as the API takes it, for the admin's week pickers.
  assert.equal(s.this_week, thisWeek)
  const people = await ok(owner.get(`${R}/venues/${V}/staff`))
  assert.ok(people.length && people.every(p => p.this_week === thisWeek), 'on each person of the venue')
})

test('rounding off from an earlier week: that week and later ones change, the week before keeps it, the carry stays', async () => {
  const was = await snap()
  // No rounding is this week's rule already: asking for it from an earlier
  // week moves that change back to the week asked for (it replaces this
  // week's change), and the weeks from then on are reached.
  const same = await ok(owner.patch(R + '/settings', { tip_round_to: null, from_week: w2, dry_run: true }))
  assert.deepEqual(moves(same), [['tip_round_to', 0.1, null]])
  assert.deepEqual(same.replaces.map(r => [r.rule, r.from_week, r.value]), [['tip_round_to', thisWeek, null]])
  assert.deepEqual(reach(same), [['Ware', w2, w3, 2]])
  assert.equal(same.this_week_changes, false, 'this week has no rounding already')
  const every = await ok(owner.patch(R + '/settings', { tip_round_to: 0.1, from_week: 'start' }))
  assert.deepEqual([every.every_week, moves(every)], [true, [['tip_round_to', null, 0.1]]])
  assert.deepEqual((await setup()).changes.filter(c => c.rule === 'tip_round_to'), [], 'every week: no history left')
  assert.deepEqual(await snap(), was, 'the weeks on the rota had 10p already')

  const dry = await ok(owner.patch(R + '/settings', { tip_round_to: null, from_week: addDays(w2, 2), dry_run: true }))
  assert.equal(dry.from_week, w2, 'a day names its week')
  assert.equal(dry.every_week, false)
  assert.deepEqual(moves(dry), [['tip_round_to', 0.1, null]])
  assert.deepEqual(dry.replaces, [])
  assert.deepEqual(reach(dry), [['Ware', w2, w3, 2]])
  assert.deepEqual(dry.wage_weeks, [])
  assert.deepEqual(await snap(), was, 'a dry run changes nothing')

  await ok(owner.patch(R + '/settings', { tip_round_to: null, from_week: w2 }))
  const [a1, a2, a3] = await snap()
  assert.deepEqual(a1, was[0])
  const floor = seed.pot.floor.id
  for (const p of [a2, a3]) {
    assert.equal(p.tip_rounding, null)
    assert.equal(p.rules_changed_from, w2)
    for (const r of p.rows) assert.equal(r.pot_shares[floor], r.pot_shares_exact[floor], p.week_start + ' ' + r.name)
  }
  assert.deepEqual([byName(was[1], 'Ana').pot_shares[floor], byName(a2, 'Ana').pot_shares[floor]], [20.1, 20.11])
  assert.equal(a1.rules_changed_from, null)
  assert.equal(a2.totals.tips_carried_in, was[1].totals.tips_carried_in)
  assert.equal(a3.totals.tips_carried_in, was[2].totals.tips_carried_in)
  assert.deepEqual((await setup()).changes.filter(c => c.rule === 'tip_round_to').map(c => [c.from_week, c.value]),
    [[w2, null], ['-infinity', 0.1]])
})

test('a shift\'s points from a week: earlier weeks keep theirs, and the carry into the next week follows', async () => {
  const was = await snap()
  const dinner = seed.shift.dinner.id
  const res = await ok(owner.patch(`${R}/shifts/${dinner}`, { points: 3, from_week: w2 }))
  assert.deepEqual(moves(res), [['shift.points', 2, 3]])
  const [a1, a2, a3] = await snap()
  assert.deepEqual(a1, was[0])
  assert.equal(a1.totals.tips_carry_out, 4.43)
  for (const name of ['Cal', 'Fay']) assert.deepEqual([byName(was[1], name).base_points, byName(a2, name).base_points], [2, 3], name + '\'s dinner')
  assert.notDeepEqual(a2.rows.map(r => r.pot_shares), was[1].rows.map(r => r.pot_shares))
  assert.equal(a3.totals.tips_carried_in, a2.totals.tips_carry_out)
  assert.equal(byName(a3, 'Ben').base_points, 3, 'week 3\'s dinner too')
  // The grid shows each week's shifts as they were.
  const [g1, g2] = await Promise.all([weekOf(w1), weekOf(w2)])
  assert.equal(g1.shifts.find(s => s.id === dinner).points, 2)
  assert.equal(g2.shifts.find(s => s.id === dinner).points, 3)
  assert.equal((await setup()).shifts.find(s => s.id === dinner).points, 3, 'set up now')
})

test('a role\'s multiplier and a person\'s role from a week: earlier weeks keep them', async () => {
  const was = await snap()
  const { chef, server } = seed.role
  const ana = seed.staff.ana.id
  const role = await ok(owner.patch(`${R}/roles/${chef.id}`, { points_multiplier: 2, from_week: w2 }))
  assert.deepEqual(moves(role), [['role.points_multiplier', 1.5, 2]])
  const res = await ok(owner.patch(`${R}/venues/${V}/staff/${ana}`, { role_id: server.id, from_week: w3 }))
  assert.equal(res.every_week, false)
  assert.deepEqual(moves(res), [['staff.role_id', chef.id, server.id]])
  assert.deepEqual(reach(res), [['Ware', w3, w3, 1]], 'only Ana\'s weeks')

  const [a1, a2, a3] = await snap()
  assert.deepEqual(a1, was[0])
  const roleOf = p => { const r = byName(p, 'Ana'); return [r.role_name, r.role_multiplier, r.base_points] }
  assert.deepEqual(roleOf(a1), ['Chef', 1.5, 6.56])
  assert.deepEqual(roleOf(a2), ['Chef', 2, 6.5], 'a dinner and a quarter of a lunch, doubled')
  assert.deepEqual(roleOf(a3), ['Server', 1, 1])
  // The week's own role on the grid, and Ana's own change from week 3 in
  // the week's rules line.
  const [g1, g3] = await Promise.all([weekOf(w1), weekOf(w3)])
  assert.deepEqual([g1.staff.find(s => s.id === ana).role_name, g3.staff.find(s => s.id === ana).role_name], ['Chef', 'Server'])
  assert.deepEqual([a1.rules_changed_from, a2.rules_changed_from, a3.rules_changed_from], [null, w2, w3])

  const me = (await ok(owner.get(`${R}/venues/${V}/staff`))).find(s => s.id === ana)
  assert.equal(me.role_id, server.id, 'the Staff page shows this week\'s role')
  assert.deepEqual(me.changes.filter(c => c.rule === 'staff.role_id').map(c => [c.from_week, c.value, c.before]),
    [[w3, server.id, chef.id], ['-infinity', chef.id, null]])
})

test('which pot a service charge source feeds, from a week', async () => {
  const was = await snap()
  const { bar, floor } = seed.pot
  const { tips, service } = seed.src
  const res = await ok(owner.patch(`${R}/pots/${bar.id}`, { source_ids: [service.id, tips.id], from_week: w2 }))
  assert.deepEqual(res.changes.map(c => [c.rule, c.subj.source_id, c.from, c.to]), [['source.pot', tips.id, floor.id, bar.id]],
    'the service charge feeds it already')
  const [a1, a2] = await snap()
  assert.deepEqual(a1, was[0])
  const f1 = potOf(a1, 'Floor tips')
  assert.deepEqual([f1.gross, f1.surcharge, f1.total], [126.72, 3.17, 123.55])
  assert.deepEqual(potOf(a2, 'Bar tips').sources.map(s => s.name).sort(), ['Card tips', 'Service charge'])
  assert.equal(potOf(a2, 'Bar tips').sources_total, 53.33)
  assert.deepEqual(potOf(a2, 'Floor tips').sources, [])
  const sources = await ok(owner.get(R + '/sc-sources'))
  assert.equal(sources.find(s => s.id === tips.id).tip_pot_id, bar.id, 'set up now')

  // The pot's whole list saved for every week with one more source: only
  // that source moves, and card tips keeps its move from week 2.
  const mid = await snap()
  const { house } = seed.src
  const all = await ok(owner.patch(`${R}/pots/${bar.id}`, { source_ids: [service.id, tips.id, house.id], from_week: 'start' }))
  assert.deepEqual(all.changes.map(c => [c.subj.source_id, c.from, c.to]), [[house.id, seed.pot.house.id, bar.id]])
  const f1b = potOf(await payOf(w1), 'Floor tips')
  assert.deepEqual([f1b.gross, f1b.total], [126.72, 123.55], 'week 1 keeps its card tips')
  assert.deepEqual((await setup()).changes.filter(c => c.rule === 'source.pot' && c.source_id === tips.id).map(c => [c.from_week, c.value]),
    [[w2, bar.id], ['-infinity', floor.id]])
  assert.equal((await ok(owner.get(R + '/sc-sources'))).find(s => s.id === house.id).tip_pot_id, bar.id)
  // Put back, for every week.
  await ok(owner.patch(`${R}/pots/${seed.pot.house.id}`, { source_ids: [house.id], from_week: 'start' }))
  assert.deepEqual(await snap(), mid)
})

test('how a pot is shared, from a week: the weeks before it are still shared by hand', async () => {
  const was = await snap()
  const bar = seed.pot.bar.id
  await ok(owner.patch(`${R}/pots/${bar}`, { distribution: 'points', from_week: w3 }))
  const m2 = await ok(owner.put(`${R}/venues/${V}/weeks/${w2}/pots/${bar}/manual`, { amounts: [{ staff_id: seed.staff.ana.id, amount: 10 }] }))
  assert.equal(potOf(m2, 'Bar tips').distribution, 'manual')
  const m3 = await status(owner.put(`${R}/venues/${V}/weeks/${w3}/pots/${bar}/manual`, { amounts: [{ staff_id: seed.staff.ivy.id, amount: 12 }] }))
  assert.equal(m3.code, 422)
  const [a1, a2, a3] = await snap()
  assert.deepEqual(a1, was[0])
  assert.deepEqual(a2, was[1])
  assert.equal(potOf(a3, 'Bar tips').distribution, 'points')
})

test('pay and a shift\'s own rate from a week: earlier weeks, and wages filled for them, keep the old rates', async () => {
  const was = await snap()
  const ana = seed.staff.ana.id, dinner = seed.shift.dinner.id
  const res = await ok(owner.patch(`${R}/venues/${V}/staff/${ana}`, { default_rate: 15, shift_rates: [{ shift_id: dinner, rate: 16 }], from_week: w2 }))
  assert.deepEqual(moves(res).sort(), [['staff.default_rate', 12, 15], ['staff.shift_rate', 14, 16]])
  const [a1, a2] = await snap()
  assert.deepEqual(a1, was[0])
  const ana1 = byName(a1, 'Ana')
  assert.deepEqual([ana1.hours, ana1.paid_hours, ana1.pay], [15.5, 21.5, 292])
  assert.equal(a1.totals.pay, 1023)

  await ok(owner.post(`${R}/venues/${V}/weeks/${w1}/fill-wages`, {}), 'fill week 1\'s wages')
  const [wage] = await sql`
    SELECT e.total::float8 AS total FROM cash_wage_entries e
      JOIN cash_wage_reports r ON r.id = e.wage_report_id AND r.tenant_id = e.tenant_id
     WHERE r.tenant_id = ${ids.a} AND r.venue_id = ${V} AND r.week_start = ${w1}::date AND e.staff_id = ${ana}
  `
  assert.equal(wage.total, 292, 'week 1\'s wage at week 1\'s rates')

  // Week 2 at the new rates: six hours of dinner at 16, a two hour period at 15.
  assert.deepEqual([byName(was[1], 'Ana').base_pay, byName(a2, 'Ana').base_pay], [108, 126])
  const me = (await ok(owner.get(`${R}/venues/${V}/staff`))).find(s => s.id === ana)
  assert.equal(me.default_rate, 15, 'set up now')
  const dated = me.changes.filter(c => c.from_week === w2).map(c => [c.rule, c.value, c.before]).sort()
  assert.deepEqual(dated, [['staff.default_rate', 15, 12], ['staff.shift_rate', 16, 14]])

  // Her own rates are part of her pay (RULE_GROUPS): her whole rate list
  // is her own rates from the week it is saved from. From week 3 with a new
  // Lunch rate: Dinner holds £16 there already and her rate £15, so only
  // Lunch is written, and week 1 pays £14 a Dinner hour still.
  const mid = await snap()
  const lunch = seed.shift.lunch.id
  const rateRows = async () => (await ok(owner.get(`${R}/venues/${V}/staff`))).find(s => s.id === ana).changes
    .filter(c => ['staff.shift_rate', 'staff.default_rate'].includes(c.rule))
    .map(c => [c.rule === 'staff.default_rate' ? 'rate' : c.shift_id === dinner ? 'dinner' : 'lunch', c.from_week, c.value]).sort()
  const list = [{ shift_id: dinner, rate: 16 }, { shift_id: lunch, rate: 12 }]
  const at3 = await ok(owner.patch(`${R}/venues/${V}/staff/${ana}`, { shift_rates: list, from_week: w3 }))
  assert.deepEqual(at3.changes.map(c => [c.subj.shift_id, c.from, c.to]), [[lunch, null, 12]])
  assert.equal(byName(await payOf(w1), 'Ana').pay, 292)
  assert.deepEqual(await rateRows(), [
    ['dinner', '-infinity', 14], ['dinner', w2, 16], ['lunch', '-infinity', null], ['lunch', w3, 12], ['rate', '-infinity', 12], ['rate', w2, 15],
  ])
  // The same list from week 1 sets her whole pay from week 1: Dinner £16
  // and Lunch £12 from it, and her rate as week 1 has it (£12, filled in),
  // replacing week 2's rate and Dinner rows and week 3's Lunch row.
  const from1 = await ok(owner.patch(`${R}/venues/${V}/staff/${ana}`, { shift_rates: list, from_week: w1, dry_run: true }))
  const named = c => c.rule === 'staff.default_rate' ? 'rate' : c.subj.shift_id === dinner ? 'dinner' : 'lunch'
  assert.deepEqual(from1.changes.map(c => [named(c), c.from, c.to, !!c.filled]).sort(), [
    ['dinner', 14, 16, false], ['lunch', null, 12, false], ['rate', 12, 12, true],
  ])
  assert.deepEqual(from1.replaces.map(r => [named(r), r.from_week, r.value]).sort(), [
    ['dinner', w2, 16], ['lunch', w3, 12], ['rate', w2, 15],
  ])
  assert.deepEqual(await rateRows(), [
    ['dinner', '-infinity', 14], ['dinner', w2, 16], ['lunch', '-infinity', null], ['lunch', w3, 12], ['rate', '-infinity', 12], ['rate', w2, 15],
  ], 'a dry run writes nothing')
  // Lunch left out of the list from week 3: Lunch has no own rate from it
  // again, as it was.
  const off = await ok(owner.patch(`${R}/venues/${V}/staff/${ana}`, { shift_rates: [{ shift_id: dinner, rate: 16 }], from_week: w3 }))
  assert.deepEqual(off.changes.map(c => [c.subj.shift_id, c.from, c.to]), [[lunch, 12, null]])
  assert.deepEqual(await rateRows(), [
    ['dinner', '-infinity', 14], ['dinner', w2, 16], ['rate', '-infinity', 12], ['rate', w2, 15],
  ])
  assert.deepEqual(await snap(), mid)
})

test('shifts by week: switched off from a week, made from a week; ticks and copies follow', async () => {
  const { late } = seed.shift
  const S = seed.staff
  // Week 2 first gets a late tick (Cal) and a period across the late shift (Fay).
  const kept = [
    ...bodies((await weekOf(w2)).entries),
    { staff_id: S.cal.id, work_date: addDays(w2, 5), shift_id: late.id, status: 'on' },
    { staff_id: S.fay.id, work_date: addDays(w2, 4), start_time: '21:00', end_time: '23:30', status: 'on' },
  ]
  await ok(putEntries(w2, kept), 'week 2 with a late tick and a late period')
  const [b1, b2] = await Promise.all([payOf(w1), payOf(w2)])
  assert.equal(byName(b2, 'Fay').shift_fractions[late.id], 0.375, 'an hour and a half of the late shift\'s four')

  // Late, used, is switched off from week 2 rather than deleted.
  const dry = await ok(owner.delete(`${R}/shifts/${late.id}?from_week=${w2}&dry_run=true`))
  assert.equal(dry.action, 'switch_off')
  assert.deepEqual(moves(dry), [['shift.active', true, false]])
  // Week 3 has no late tick and no hourly period, so nothing there changes.
  assert.deepEqual(reach(dry), [['Ware', w2, w2, 1]])
  assert.equal((await owner.delete(`${R}/shifts/${late.id}?from_week=${w2}`)).status, 204)
  assert.equal(await count('rota_shifts', sql`id = ${late.id}`), 1, 'kept')
  assert.equal((await setup()).shifts.find(s => s.id === late.id).is_active, false)

  const [a1, a2] = await Promise.all([payOf(w1), payOf(w2)])
  assert.deepEqual(a1, b1, 'week 1 keeps it')
  assert.equal(byName(a1, 'Ana').shift_fractions[late.id], 1.375, 'a late tick, and part of a period')
  assert.equal(byName(a2, 'Fay').shift_fractions[late.id], undefined, 'a period in week 2 no longer overlaps it')
  assert.equal(byName(a2, 'Fay').base_points, 4, 'a dinner and a third of one, at three points')
  assert.deepEqual(byName(a2, 'Cal').shift_fractions, byName(b2, 'Cal').shift_fractions, 'a tick already on the rota still counts')
  assert.equal(byName(a2, 'Cal').base_points, byName(b2, 'Cal').base_points)
  const [g1, g2] = await Promise.all([weekOf(w1), weekOf(w2)])
  assert.deepEqual([g1.shifts.find(s => s.id === late.id).is_active, g2.shifts.find(s => s.id === late.id).is_active], [true, false])

  // The late tick stored in week 2 saves again; a new one is refused.
  await ok(putEntries(w2, kept), 'week 2 saved again')
  const added = await status(putEntries(w2, [...kept, { staff_id: S.ben.id, work_date: addDays(w2, 2), shift_id: late.id, status: 'on' }]))
  assert.equal(added.code, 422)
  assert.match(added.body.error, /^Late is off the rota from w\/c 14 Sept? 2026 \(Rota setup\)$/)

  // A shift made from week 2: periods from then on overlap it; week 1 never had it.
  const [c1, c2] = await Promise.all([payOf(w1), payOf(w2)])
  const breakfast = await ok(owner.post(R + '/shifts', { name: 'Breakfast', start_time: '08:00', end_time: '11:00', points: 1, from_week: w2 }))
  assert.deepEqual([breakfast.from_week, breakfast.every_week], [w2, false])
  assert.deepEqual(moves(breakfast), [['shift.active', false, true]])
  const [d1, d2] = await Promise.all([payOf(w1), payOf(w2)])
  assert.deepEqual(d1, c1)
  const anaBreakfast = byName(d2, 'Ana').shift_fractions[breakfast.id]
  assert.ok(Math.abs(anaBreakfast - 1 / 3) < 1e-9, 'Ana\'s 10:00-12:00 has an hour of it: ' + anaBreakfast)
  assert.ok(byName(d2, 'Ana').base_points > byName(c2, 'Ana').base_points)
  const g1b = await weekOf(w1)
  assert.equal(g1b.shifts.find(s => s.id === breakfast.id).is_active, false)
  const early = await status(putEntries(w1, [...bodies(g1b.entries), { staff_id: S.ana.id, work_date: addDays(w1, 6), shift_id: breakfast.id, status: 'on' }]))
  assert.equal(early.code, 422)
  assert.match(early.body.error, /^Breakfast is on the rota from w\/c 14 Sept? 2026 \(Rota setup\)$/)

  // Copying week 1 into week 3 leaves its late tick out, and says so.
  const was3 = await weekOf(w3)
  const copy = await ok(owner.post(`${R}/venues/${V}/weeks/${w3}/copy`, { from_week: w1 }))
  assert.deepEqual(copy, { copied: 11, skipped: 1 })
  assert.ok(!(await weekOf(w3)).entries.some(e => e.shift_id === late.id))
  await ok(putEntries(w3, bodies(was3.entries)), 'week 3 put back')
})

test('deleting something used switches it off from a week; something never used is deleted', async () => {
  const { bar, floor } = seed.pot
  const [b1, b2] = await Promise.all([payOf(w1), payOf(w2)])
  // Bar tips holds money: off from week 3, and its sources stop feeding it then.
  assert.equal((await owner.delete(`${R}/pots/${bar.id}?from_week=${w3}`)).status, 204)
  const [a1, a2] = await Promise.all([payOf(w1), payOf(w2)])
  assert.deepEqual(a1, b1)
  assert.deepEqual(a2, b2)
  assert.deepEqual([byName(a1, 'Ben').pot_shares[bar.id], byName(a1, 'Cal').pot_shares[bar.id], byName(a2, 'Ana').pot_shares[bar.id]], [20, 15, 10])
  assert.deepEqual(potOf(a2, 'Bar tips').sources.map(s => s.name).sort(), ['Card tips', 'Service charge'])
  const manual = await sql`
    SELECT week_start::text AS week, count(*)::int AS n FROM rota_week_pot_manual
     WHERE tenant_id = ${ids.a} AND pot_id = ${bar.id} GROUP BY week_start ORDER BY week_start
  `
  assert.deepEqual(manual.map(m => [m.week, m.n]), [[w1, 2], [w2, 1], [w3, 1]], 'amounts by hand kept')
  const s = await setup()
  assert.equal(s.pots.find(p => p.id === bar.id).is_active, false, 'kept, switched off')
  assert.deepEqual(s.changes.filter(c => c.from_week === w3 && c.rule === 'source.pot').map(c => [c.source_id, c.value]).sort(),
    [[seed.src.service.id, null], [seed.src.tips.id, null]].sort())
  const sources = await ok(owner.get(R + '/sc-sources'))
  for (const src of [seed.src.service, seed.src.tips]) assert.equal(sources.find(x => x.id === src.id).tip_pot_id, null, src.name)

  // A line with amounts is switched off and keeps them; its kind is fixed.
  const cash = seed.line.cash.id
  // The setup says so, for the admin's Switch off.
  assert.equal((await setup()).pots.find(p => p.id === floor.id).lines.find(l => l.id === cash).has_amounts, true, 'has_amounts')
  assert.equal((await owner.delete(`${R}/pot-lines/${cash}`)).status, 204)
  assert.equal((await setup()).pots.find(p => p.id === floor.id).lines.find(l => l.id === cash).is_active, false)
  assert.equal(await count('rota_week_pot_lines', sql`line_id = ${cash}`), 2)
  const f1 = potOf(await payOf(w1), 'Floor tips')
  assert.deepEqual([f1.gross, f1.surcharge, f1.total], [126.72, 3.17, 123.55], 'week 1 keeps its cash tips')
  const kind = await status(owner.patch(`${R}/pot-lines/${seed.line.bonus.id}`, { kind: 'amount' }))
  assert.equal(kind.code, 422)
  assert.match(kind.body.error, /^Bonus already has amounts entered/)

  // A role nobody has now, but someone had in a past week, stays.
  assert.equal(await count('cash_staff', sql`tenant_id = ${ids.a} AND role_id = ${seed.role.chef.id}`), 0)
  const chef = await status(owner.delete(`${R}/roles/${seed.role.chef.id}`))
  assert.equal(chef.code, 422)
  assert.match(chef.body.error, /had it in an earlier week, so it can't be deleted\. Take its In use tick off/)

  // Never used: deleted.
  const spare = await ok(owner.post(R + '/pots', { name: 'Spare', from_week: 'start' }))
  assert.equal((await ok(owner.delete(`${R}/pots/${spare.id}?dry_run=true`))).action, 'delete')
  assert.equal((await owner.delete(`${R}/pots/${spare.id}`)).status, 204)
  assert.equal(await count('tip_pots', sql`id = ${spare.id}`), 0)
  const runnerRole = await ok(owner.post(R + '/roles', { name: 'Runner' }))
  assert.equal((await owner.delete(`${R}/roles/${runnerRole.id}`)).status, 204)
  assert.equal(await count('staff_roles', sql`id = ${runnerRole.id}`), 0)
  // A shift on in a week with an hourly period is used (it may have
  // overlapped it): here, even a new one made for every week; in a group
  // with none, it goes.
  const early = await ok(owner.post(R + '/shifts', { name: 'Early', start_time: '06:00', end_time: '07:00', from_week: 'start' }))
  assert.equal((await ok(owner.delete(`${R}/shifts/${early.id}?dry_run=true`))).action, 'switch_off')
  const ownerB = as(B.owner, ids.b)
  const brunch = await ok(ownerB.post(R + '/shifts', { name: 'Brunch', start_time: '10:00', end_time: '12:00', from_week: 'start' }))
  assert.equal((await ok(ownerB.delete(`${R}/shifts/${brunch.id}?dry_run=true`))).action, 'delete')
  assert.equal((await ownerB.delete(`${R}/shifts/${brunch.id}`)).status, 204)
  assert.equal(await count('rota_shifts', sql`id = ${brunch.id}`), 0)

  // Someone who only received tips in a week is switched off, not deleted.
  const kit = await ok(owner.post(`${R}/venues/${V}/staff`, { name: 'Kit', pay_type: 'hourly', default_rate: 10 }))
  await ok(owner.post(`${R}/venues/${V}/weeks/${w3}/tip-moves`, { kind: 'money', action: 'add', lines: [{ to_staff_id: kit.id, amount: 2 }], note: 'Covered the bar' }))
  assert.equal((await owner.delete(`${R}/venues/${V}/staff/${kit.id}`)).status, 204)
  assert.equal((await ok(owner.get(`${R}/venues/${V}/staff`))).find(p => p.id === kit.id)?.is_active, false)
  assert.equal(byName(await payOf(w3), 'Kit').tip_share, 2, 'week 3 still pays them')
})

test('one field\'s timeline: a change replaces later ones, undo, every week, back to how it was, never a later week', async () => {
  const server = seed.role.server.id
  const multiplier = async week => byName(await payOf(week), 'Ben').role_multiplier
  const rows = async () => (await setup()).changes.filter(c => c.rule === 'role.points_multiplier' && c.role_id === server)
    .map(c => [c.from_week, c.value])
  assert.deepEqual(await rows(), [], 'never changed')

  await ok(owner.patch(`${R}/roles/${server}`, { points_multiplier: 2, from_week: w3 }))
  const dry = await ok(owner.patch(`${R}/roles/${server}`, { points_multiplier: 1.5, from_week: w2, dry_run: true }))
  assert.deepEqual(moves(dry), [['role.points_multiplier', 1, 1.5]])
  assert.deepEqual(dry.replaces.map(r => [r.rule, r.from_week, r.value]), [['role.points_multiplier', w3, 2]])
  await ok(owner.patch(`${R}/roles/${server}`, { points_multiplier: 1.5, from_week: w2 }))
  assert.deepEqual(await rows(), [[w2, 1.5], ['-infinity', 1]], 'week 3\'s change replaced')
  assert.deepEqual([await multiplier(w1), await multiplier(w2), await multiplier(w3)], [1, 1.5, 1.5])

  // Undo: the weeks it covered take the value before it.
  const [change] = (await setup()).changes.filter(c => c.rule === 'role.points_multiplier' && c.role_id === server && c.from_week === w2)
  const undone = await ok(owner.delete(`${R}/rule-changes/${change.id}`))
  assert.deepEqual([undone.id, undone.from_week, undone.value, undone.now], [change.id, w2, 1.5, 1])
  assert.deepEqual(await rows(), [], 'nothing left but how it always was')
  assert.deepEqual([await multiplier(w2), await multiplier(w3)], [1, 1])
  assert.equal((await setup()).roles.find(r => r.id === server).points_multiplier, 1)

  // Changed and changed back from the same week: no rows.
  await ok(owner.patch(`${R}/roles/${server}`, { points_multiplier: 2, from_week: w2 }))
  await ok(owner.patch(`${R}/roles/${server}`, { points_multiplier: 1, from_week: w2 }))
  assert.deepEqual(await rows(), [])

  // How it was before the first change can't be removed.
  const [first] = (await setup()).changes.filter(c => c.rule === 'tip_round_to' && c.from_week === '-infinity')
  const refused = await status(owner.delete(`${R}/rule-changes/${first.id}`))
  assert.equal(refused.code, 422)
  assert.match(refused.body.error, /before the first change/)

  // Every week: the field's history goes, and week 1 changes too.
  const all = await ok(owner.patch(R + '/settings', { tip_round_to: null, from_week: 'start' }))
  assert.deepEqual([all.every_week, all.from_week], [true, null])
  assert.deepEqual((await setup()).changes.filter(c => c.rule === 'tip_round_to'), [])
  assert.equal((await payOf(w1)).tip_rounding, null)

  // Never a later week.
  const later = await status(owner.patch(`${R}/roles/${server}`, { points_multiplier: 3, from_week: addDays(thisWeek, 14) }))
  assert.equal(later.code, 422)
  assert.match(later.body.error, /Pick this week or an earlier one/)
  assert.equal((await setup()).roles.find(r => r.id === server).points_multiplier, 1)
})

test('a dry run says which weeks on the rota and which filled wages a change reaches, and changes nothing', async () => {
  const [was, before] = [await snap(), await setup()]
  const dry = await ok(owner.patch(R + '/settings', { tip_round_to: 0.5, from_week: w1, dry_run: true }))
  assert.equal(dry.every_week, true, 'nothing is on the rota before week 1')
  assert.equal(dry.from_week, w1)
  assert.deepEqual(moves(dry), [['tip_round_to', null, 0.5]])
  // Rounding reaches only the venues whose tips go into pots, and never
  // the wages (tips aren't in them).
  assert.deepEqual(reach(dry), [['Ware', w1, w3, 3]])
  assert.deepEqual(dry.wage_weeks, [])
  // A shift is the group's: the venue weeks with a tick of it or an hourly
  // period (every period is split by the shifts on its week).
  const shift = await ok(owner.patch(`${R}/shifts/${seed.shift.lunch.id}`, { points: 2, from_week: w1, dry_run: true }))
  assert.deepEqual(reach(shift), [['Hertford', w1, w1, 1], ['Ware', w1, w3, 3]])
  assert.deepEqual(shift.wage_weeks, [], 'points are tips')
  // Nobody at Hertford worked Dinner, and it has no hourly periods.
  const dinner = await ok(owner.patch(`${R}/shifts/${seed.shift.dinner.id}`, { points: 5, from_week: w1, dry_run: true }))
  assert.deepEqual(reach(dinner), [['Ware', w1, w3, 3]])
  // Pay reaches the wages filled for its weeks.
  const pay = await ok(owner.patch(`${R}/venues/${V}/staff/${seed.staff.ana.id}`, { default_rate: 13, from_week: w1, dry_run: true }))
  assert.deepEqual(pay.wage_weeks.map(x => [x.venue_id, x.week_start]), [[V, w1]], 'week 1\'s wages')
  // A source reaches its own venue; a role's multiplier the venues of the
  // people holding it (nobody at Hertford is a server).
  const source = await ok(owner.patch(`${R}/pots/${seed.pot.bar.id}`, { source_ids: [seed.src.service.id], from_week: w1, dry_run: true }))
  assert.deepEqual(source.changes.map(c => [c.rule, c.subj.source_id]), [['source.pot', seed.src.service.id]])
  // It fed the bar until week 3 (case 9), so only week 3 changes.
  assert.deepEqual(reach(source), [['Ware', w3, w3, 1]])
  const server = await ok(owner.patch(`${R}/roles/${seed.role.server.id}`, { points_multiplier: 3, from_week: w1, dry_run: true }))
  assert.deepEqual([reach(server), server.wage_weeks], [[['Ware', w1, w3, 3]], []])
  assert.deepEqual(await setup(), before)
  assert.deepEqual(await snap(), was)
})

test('the reports agree with the Rota page week by week, each week with its own rules', async () => {
  // Dinner ends an hour earlier from week 2.
  await ok(owner.patch(`${R}/shifts/${seed.shift.dinner.id}`, { end_time: '22:00', from_week: w2 }))
  const weeks = [w1, w2, w3]
  const page = Object.fromEntries(await Promise.all(weeks.map(async w => [w, await payOf(w)])))
  const run = runner(ids.a)
  const filters = [{ field: 'date', op: 'in_period', value: { from: w1, to: addDays(w3, 6) } }, { field: 'venue', op: 'in', value: [V] }]
  const list = async (subject, fields) => rowsOf(await run({ kind: 'list', subject, rows: fields.map(field => ({ field })), filters }))
  const same = (got, want, what) => (typeof want === 'number'
    ? assert.ok(typeof got === 'number' && Math.abs(got - want) < 0.005, what + ': ' + got + ', the page says ' + want)
    : assert.equal(got, want ?? null, what))
  const round2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100
  const busy = r => r.entry_count > 0 || r.pay_override != null || (r.adjustments || []).length > 0
    || ['hours', 'pay', 'computed_pay', 'carried_owed', 'points', 'tip_share', 'tip_cash', 'tip_bank', 'tip_unallocated'].some(k => Number(r[k] || 0) !== 0)

  // Each person's week.
  const PERSON = ['hours', 'paid_hours', 'computed_pay', 'base_pay', 'pay', 'base_points', 'points', 'tip_share', 'tip_cash']
  const people = await list('rota.staff_weeks', ['date', 'name', 'role', ...PERSON])
  for (const w of weeks) {
    for (const r of page[w].rows.filter(busy)) {
      const got = people.find(x => x.date === w && x.name === r.name)
      assert.ok(got, r.name + ' has a row in the week of ' + w)
      same(got.role, r.role_name, w + ' ' + r.name + ' role')
      for (const k of PERSON) same(got[k], r[k], w + ' ' + r.name + ' ' + k)
    }
  }
  const ana = w => people.find(x => x.date === w && x.name === 'Ana')
  assert.deepEqual([ana(w1).pay, ana(w1).role, ana(w3).role], [292, 'Chef', 'Server'])

  // Each venue's week.
  const TOTALS = ['hours', 'pay', 'points', 'tips_in', 'tips_shared', 'tips_carried_in', 'tips_carry_out']
  const venueWeeks = await list('rota.weeks', ['date', ...TOTALS])
  for (const w of weeks) for (const k of TOTALS) same(venueWeeks.find(x => x.date === w)[k], page[w].totals[k], w + ' ' + k)
  assert.equal(venueWeeks.find(x => x.date === w1).pay, 1023)

  // Each pot's week, with the sources feeding it that week.
  const POT = ['gross', 'surcharge', 'total', 'distributed', 'distribution']
  const pots = await list('rota.pot_weeks', ['date', 'name', ...POT])
  for (const p of pots) {
    const want = potOf(page[p.date], p.name)
    assert.ok(want, p.name + ' in the week of ' + p.date)
    for (const k of POT) same(p[k], want[k], p.date + ' ' + p.name + ' ' + k)
  }
  const potWeek = (w, name) => pots.find(p => p.date === w && p.name === name)
  assert.deepEqual([potWeek(w1, 'Floor tips').gross, potWeek(w1, 'Floor tips').total], [126.72, 123.55])
  assert.equal(potWeek(w2, 'Bar tips').gross, 53.33, 'card tips feed the bar from week 2')

  // Each person's share of each pot.
  const shares = await list('rota.tip_shares', ['date', 'person.name', 'pot.name', 'share'])
  const got = shares.map(s => [s.date, s['person.name'], s['pot.name'], round2(s.share)].join('|')).sort()
  const want = []
  for (const w of weeks) {
    const potName = Object.fromEntries(page[w].pots.map(p => [p.id, p.name]))
    for (const r of page[w].rows) {
      for (const [potId, share] of Object.entries(r.pot_shares || {})) if (Number(share)) want.push([w, r.name, potName[potId], round2(share)].join('|'))
    }
  }
  assert.deepEqual(got, want.sort())

  // Each person's days add up to their week, each week with its own dinner.
  const days = await list('rota.days', ['date', 'person.name', 'week_start', 'hours'])
  for (const w of weeks) {
    for (const r of page[w].rows.filter(r => r.entry_count > 0)) {
      const hours = days.filter(d => d.week_start === w && d['person.name'] === r.name).reduce((s, d) => s + d.hours, 0)
      same(round2(hours), r.hours, w + ' ' + r.name + ' hours by day')
    }
  }
  const day = (date, name) => days.find(d => d.date === date && d['person.name'] === name).hours
  assert.equal(day(w1, 'Ben'), 6, 'week 1: dinner 17:00-23:00')
  assert.equal(day(addDays(w2, 1), 'Cal'), 5, 'week 2: dinner 17:00-22:00')
})

test('a change by week needs Staff manage; a person\'s changes stay off the setup; another group sees none', async () => {
  const operator = as(A.operator, ids.a)   // Staff & rota setup: view
  assert.equal((await as(A.viewer, ids.a).get(R + '/setup')).status, 403, 'no Staff access, no setup')
  const s = await ok(operator.get(R + '/setup'))
  assert.ok(s.changes.length > 0)
  assert.ok(s.changes.every(c => !c.rule.startsWith('staff.') && c.staff_id == null), 'nobody\'s pay or role on the setup')
  assert.equal((await operator.patch(R + '/settings', { tip_round_to: 1, from_week: w2 })).status, 403)
  assert.equal((await operator.patch(`${R}/venues/${V}/staff/${seed.staff.ana.id}`, { default_rate: 20, from_week: w2 })).status, 403)
  const change = s.changes.find(c => c.from_week !== '-infinity')
  assert.equal((await operator.delete(`${R}/rule-changes/${change.id}`)).status, 403)

  const ownerB = as(B.owner, ids.b)
  assert.equal((await ownerB.delete(`${R}/rule-changes/${change.id}`)).status, 404)
  assert.deepEqual((await ok(ownerB.get(R + '/setup'))).changes, [])
  assert.equal((await owner.delete(`${R}/rule-changes/not-a-change`)).status, 404)
  assert.equal(await count('rota_rule_changes', sql`id = ${change.id}`), 1, 'still there')
})

test('a change made on a shared device is recorded under the person switched in', async () => {
  const admin = as(A.admin, ids.a)
  await ok(admin.put('/api/shared-devices/my-pin', { pin: '7391' }), 'admin office PIN')
  const device = await ok(owner.post('/api/shared-devices', { venue_id: V, name: 'Office tablet' }), 'mark shared')
  const [row] = await sql`SELECT id, email FROM users WHERE tenant_id = ${ids.a} AND auth0_user_id = ${A.admin}`
  const on = { [DEVICE_HEADER]: device.token }
  const sw = await ok(owner.post('/api/shared-devices/act', { person: 'user:' + row.id, pin: '7391' }, on), 'switch in')
  const server = seed.role.server.id
  await ok(owner.patch(`${R}/roles/${server}`, { points_multiplier: 1.25, from_week: w2 }, { ...on, [ACT_HEADER]: sw.token }))
  const mine = (await setup()).changes.filter(c => c.rule === 'role.points_multiplier' && c.role_id === server)
  assert.deepEqual(mine.map(c => [c.from_week, c.value]), [[w2, 1.25], ['-infinity', 1]])
  assert.ok(mine.every(c => c.changed_by === sw.person.name), 'by ' + sw.person.name + ', not the account signed in')
  const [ownerRow] = await sql`SELECT email FROM users WHERE tenant_id = ${ids.a} AND auth0_user_id = ${A.owner}`
  assert.notEqual(sw.person.name, ownerRow.email)
  // Put back for every week.
  await ok(owner.patch(`${R}/roles/${server}`, { points_multiplier: 1, from_week: 'start' }))
})

test('a dry run says whether this week also has rota data the change reaches', async () => {
  const { ana, ben } = seed.staff
  await ok(putEntries(thisWeek, [{ staff_id: ana.id, work_date: thisWeek, shift_id: seed.shift.lunch.id, status: 'on' }]), 'Ana this week')
  const a = await ok(owner.patch(`${R}/venues/${V}/staff/${ana.id}`, { default_rate: 18, from_week: w2, dry_run: true }))
  assert.equal(a.this_week_changes, true)
  const b = await ok(owner.patch(`${R}/venues/${V}/staff/${ben.id}`, { default_rate: 310, from_week: w2, dry_run: true }))
  assert.deepEqual([b.this_week_changes, b.past_weeks.length > 0], [false, true])
})

test('a wage left part paid in Cash Recon counts as a week on the rota: a pay change with no week keeps it', async () => {
  const sam = await ok(owner.post(`${R}/venues/${V}/staff`, { name: 'Sam', pay_type: 'hourly', default_rate: 10, pay_method: 'cash' }))
  const wageWeek = addDays(thisWeek, -14), carryWeek = addDays(thisWeek, -7)
  await ok(owner.put(`/api/venues/${V}/cash-recon/wages/${wageWeek}`, { entries: [{ staff_id: sam.id, name: 'Sam', total: 300, cash_amount: 200 }] }), 'Sam part paid')
  const was = byName(await payOf(carryWeek), 'Sam')
  assert.deepEqual([was.carried_owed, was.cash_pay, was.bank_pay], [100, 100, 0])
  const res = await ok(owner.patch(`${R}/venues/${V}/staff/${sam.id}`, { pay_method: 'bank' }))
  assert.deepEqual([res.every_week, res.from_week], [false, thisWeek], 'the carry is a week on the rota')
  const now = byName(await payOf(carryWeek), 'Sam')
  assert.deepEqual([now.cash_pay, now.bank_pay], [100, 0], 'paid in cash, as it was')
})

test('service charge recorded in Cash Recon counts as a week on the rota for a pot\'s rules', async () => {
  const ownerB = as(B.owner, ids.b)
  const VB = (await ok(ownerB.post('/api/venues', { name: 'Bramley', slug: 'bramley', timezone: 'Europe/London' }))).id
  const src = await ok(ownerB.post(`/api/venues/${VB}/cash-recon/config/sc-sources`, { name: 'Service', type: 'service_charge' }))
  const pot = await ok(ownerB.post(R + '/pots', { name: 'House', distribution: 'house', surcharges: [{ name: 'Fees', pct: 10 }], source_ids: [src.id] }))
  assert.equal(pot.every_week, true, 'nothing in Cash Recon or on the rota yet')
  const day = addDays(thisWeek, -14)
  await ok(ownerB.put(`/api/venues/${VB}/cash-recon/daily/${day}`, { sc: [{ source_id: src.id, amount: 100 }] }), 'service charge')
  const potThen = async () => (await ok(ownerB.get(`${R}/venues/${VB}/weeks/${day}/pay`))).pots.find(p => p.name === 'House')
  const was = await potThen()
  assert.deepEqual([was.gross, was.surcharge], [100, 10])
  // A dry run from an earlier week names it.
  const dry = await ok(ownerB.patch(`${R}/pots/${pot.id}`, { surcharges: [], from_week: addDays(thisWeek, -21), dry_run: true }))
  assert.deepEqual(reach(dry), [['Bramley', day, day, 1]])
  // No week: from this week, and the week with service charge keeps its fee.
  const res = await ok(ownerB.patch(`${R}/pots/${pot.id}`, { surcharges: [] }))
  assert.deepEqual([res.every_week, res.from_week], [false, thisWeek])
  assert.deepEqual(await potThen(), was)
})

test('migration 342\'s seed: a shift switched off before it keeps its past weeks where there are hourly periods, and stays off in a group with day parts only', async () => {
  const ownerB = as(B.owner, ids.b)
  const [{ id: VB }] = await sql`SELECT id FROM venues WHERE tenant_id = ${ids.b} AND slug = 'bramley'`
  const past = addDays(thisWeek, -14)
  const supper = await ok(ownerB.post(R + '/shifts', { name: 'Supper', start_time: '18:00', end_time: '21:00', from_week: 'start' }))
  const zoe = await ok(ownerB.post(`${R}/venues/${VB}/staff`, { name: 'Zoe', pay_type: 'hourly', default_rate: 10 }))
  await ok(ownerB.put(`${R}/venues/${VB}/weeks/${past}/entries`, { entries: [{ staff_id: zoe.id, work_date: past, shift_id: supper.id, status: 'on' }] }), 'Zoe on Supper')
  const night = await ok(owner.post(R + '/shifts', { name: 'Night', start_time: '04:00', end_time: '05:00', from_week: 'start' }))
  // Switched off the way it was before migration 342: the column alone.
  await sql`UPDATE rota_shifts SET is_active = false WHERE id = ANY(${[supper.id, night.id]}::uuid[])`
  const file = readFileSync(new URL('../../migrations/342_rota_rule_changes.sql', import.meta.url), 'utf8')
  const head = 'INSERT INTO rota_rule_changes (tenant_id, rule, shift_id, from_week, value, changed_by)'
  const start = file.indexOf(head)
  const end = file.indexOf('ON CONFLICT DO NOTHING;', start)
  assert.ok(start > 0 && end > start, 'the seed in the migration')
  const seedSql = file.slice(start, end) + 'ON CONFLICT DO NOTHING'
  assert.ok(seedSql.includes('WHERE NOT s.is_active'))
  await sql.unsafe(seedSql.replace('WHERE NOT s.is_active', `WHERE NOT s.is_active AND s.id IN ('${supper.id}', '${night.id}')`))

  const rows = await sql`
    SELECT shift_id, from_week::text AS from_week, value, changed_by FROM rota_rule_changes
     WHERE shift_id = ANY(${[supper.id, night.id]}::uuid[]) ORDER BY rota_rule_changes.from_week
  `
  assert.deepEqual(rows.map(r => [r.shift_id, r.from_week, r.value, r.changed_by]),
    [[night.id, '-infinity', true, null], [night.id, thisWeek, false, null]], 'only the group with hourly periods, by nobody')
  assert.equal((await weekOf(w1)).shifts.find(s => s.id === night.id).is_active, true, 'on in the weeks before')
  const bWeek = await ok(ownerB.get(`${R}/venues/${VB}/weeks/${past}`))
  assert.equal(bWeek.shifts.find(s => s.id === supper.id).is_active, false, 'off in its past weeks, as it was')
  assert.deepEqual(bWeek.entries.map(e => e.shift_id), [supper.id], 'its tick kept')
})

test('the same value from an earlier week moves a later change back; the same value and weeks writes nothing', async () => {
  const ben = seed.staff.ben.id
  const path = `${R}/venues/${V}/staff/${ben}`
  const rateRows = async () => (await ok(owner.get(`${R}/venues/${V}/staff`))).find(s => s.id === ben).changes
    .filter(c => c.rule === 'staff.default_rate').map(c => [c.from_week, c.value])
  const was = await snap()
  // A rise this week (no week given): the weeks on the rota keep £300.
  const rise = await ok(owner.patch(path, { default_rate: 330 }))
  assert.deepEqual([rise.from_week, rise.every_week, moves(rise)], [thisWeek, false, [['staff.default_rate', 300, 330]]])
  assert.deepEqual(await rateRows(), [[thisWeek, 330], ['-infinity', 300]])
  assert.deepEqual(await snap(), was)

  // The same rate from week 2: written from week 2, in place of this week's change.
  const dry = await ok(owner.patch(path, { default_rate: 330, from_week: addDays(w2, 4), dry_run: true }))
  assert.deepEqual([dry.from_week, dry.every_week], [w2, false])
  assert.deepEqual(dry.changes.map(c => [c.rule, c.from, c.to, c.kept]), [['staff.default_rate', 300, 330, 300]])
  assert.deepEqual(dry.replaces.map(r => [r.rule, r.from_week, r.value]), [['staff.default_rate', thisWeek, 330]])
  assert.deepEqual(reach(dry), [['Ware', w2, w3, 2]])
  assert.equal(dry.this_week_changes, false, 'this week is £330 already')
  await ok(owner.patch(path, { default_rate: 330, from_week: w2 }))
  assert.deepEqual(await rateRows(), [[w2, 330], ['-infinity', 300]])
  const [a1, a2, a3] = await snap()
  assert.deepEqual(a1, was[0], 'week 1 keeps £300')
  assert.deepEqual([byName(was[1], 'Ben').base_pay, byName(a2, 'Ben').base_pay, byName(a3, 'Ben').base_pay], [300, 330, 330])

  // The same rate and weeks again, or from a later week that has it already: nothing.
  const rows = await ruleRows()
  for (const from of [w2, w3, undefined]) {
    const again = await ok(owner.patch(path, { default_rate: 330, from_week: from, dry_run: true }))
    assert.deepEqual([again.changes, again.replaces, again.past_weeks, again.wage_weeks, again.this_week_changes],
      [[], [], [], [], false], 'from ' + (from || 'this week'))
  }
  await ok(owner.patch(path, { default_rate: 330, from_week: w2 }))
  assert.equal(await ruleRows(), rows, 'nothing written')
  // Put back for every week.
  await ok(owner.patch(path, { default_rate: 300, from_week: 'start' }))
  assert.deepEqual(await rateRows(), [])
  assert.deepEqual(await snap(), was)
})

test('a dry run counts only the weeks whose value it changes', async () => {
  const lunch = seed.shift.lunch.id
  const lastWeek = addDays(thisWeek, -7)
  // Ben on Lunch last week; Ana is on Lunch this week (case 15).
  await ok(putEntries(lastWeek, [{ staff_id: seed.staff.ben.id, work_date: lastWeek, shift_id: lunch, status: 'on' }]), 'Ben last week')
  const off = await ok(owner.patch(`${R}/shifts/${lunch}`, { is_active: false }))
  assert.deepEqual([off.from_week, moves(off)], [thisWeek, [['shift.active', true, false]]])
  // On again from last week: last week has Lunch on already, so only this
  // week changes.
  const dry = await ok(owner.patch(`${R}/shifts/${lunch}`, { is_active: true, from_week: lastWeek, dry_run: true }))
  assert.equal(dry.from_week, lastWeek)
  assert.deepEqual(moves(dry), [['shift.active', true, true]])
  assert.deepEqual(dry.replaces.map(r => [r.from_week, r.value]), [[thisWeek, false]])
  assert.deepEqual([dry.past_weeks, dry.wage_weeks, dry.this_week_changes], [[], [], true])
  // Off from last week instead would change it.
  const earlier = await ok(owner.patch(`${R}/shifts/${lunch}`, { is_active: false, from_week: lastWeek, dry_run: true }))
  assert.deepEqual(reach(earlier), [['Ware', lastWeek, lastWeek, 1]])
  await ok(owner.patch(`${R}/shifts/${lunch}`, { is_active: true, from_week: lastWeek }))
  assert.deepEqual((await setup()).changes.filter(c => c.rule === 'shift.active' && c.shift_id === lunch), [], 'on in every week, as before')
})

test('deletes: a shift or pot made this week goes at once with its rows; what was used says how; already off says since when', async () => {
  // A group with weeks on the rota (Zoe, and service charge in Cash Recon)
  // and no hourly periods.
  const ownerB = as(B.owner, ids.b)
  const brunch = await ok(ownerB.post(R + '/shifts', { name: 'Brunch 2', start_time: '10:00', end_time: '12:00' }))
  const oops = await ok(ownerB.post(R + '/pots', { name: 'Oops' }))
  for (const made of [brunch, oops]) assert.deepEqual([made.from_week, made.every_week], [thisWeek, false])
  const own = () => count('rota_rule_changes', sql`shift_id = ${brunch.id} OR pot_id = ${oops.id}`)
  assert.equal(await own(), 4, 'each: off before this week, on from it')
  assert.deepEqual(await ok(ownerB.delete(`${R}/shifts/${brunch.id}?dry_run=true`)), { action: 'delete' })
  assert.deepEqual(await ok(ownerB.delete(`${R}/pots/${oops.id}?dry_run=true`)), { action: 'delete', changes: [], every_week: false })
  assert.equal((await ownerB.delete(`${R}/shifts/${brunch.id}`)).status, 204)
  assert.equal((await ownerB.delete(`${R}/pots/${oops.id}`)).status, 204)
  assert.equal(await count('rota_shifts', sql`id = ${brunch.id}`), 0)
  assert.equal(await count('tip_pots', sql`id = ${oops.id}`), 0)
  assert.equal(await own(), 0, 'their rows went with them')
  // In a group with hourly periods, all in earlier weeks: a shift made this
  // week was off in those weeks, so no period counted it.
  const periods = await sql`
    SELECT DISTINCT (work_date - (EXTRACT(ISODOW FROM work_date)::int - 1))::date::text AS monday
      FROM rota_entries WHERE tenant_id = ${ids.a} AND shift_id IS NULL ORDER BY 1
  `
  assert.ok(periods.length && periods.every(p => p.monday < thisWeek), 'periods only before this week')
  const brunchA = await ok(owner.post(R + '/shifts', { name: 'Brunch X', start_time: '10:00', end_time: '12:00' }))
  assert.deepEqual([brunchA.from_week, brunchA.every_week], [thisWeek, false])
  assert.deepEqual(await ok(owner.delete(`${R}/shifts/${brunchA.id}?dry_run=true`)), { action: 'delete' })
  assert.equal((await owner.delete(`${R}/shifts/${brunchA.id}`)).status, 204)
  assert.equal(await count('rota_shifts', sql`id = ${brunchA.id}`), 0)
  assert.equal(await count('rota_rule_changes', sql`shift_id = ${brunchA.id}`), 0)

  // What was used says how: a pot fed by a source, a pot that held money, a shift on a rota.
  const house = (await ok(ownerB.get(R + '/setup'))).pots.find(p => p.name === 'House')
  const fed = await ok(ownerB.delete(`${R}/pots/${house.id}?dry_run=true`))
  assert.deepEqual([fed.action, fed.used, fed.already_off, fed.off_from], ['switch_off', 'source', false, null])
  const floor = await ok(owner.delete(`${R}/pots/${seed.pot.floor.id}?dry_run=true`))
  assert.deepEqual([floor.action, floor.used], ['switch_off', 'money'])

  // Late is off from week 2: already off this week, since week 2.
  const late = seed.shift.late.id
  const again = await ok(owner.delete(`${R}/shifts/${late}?dry_run=true`))
  assert.deepEqual([again.action, again.used, again.changes, again.already_off, again.off_from], ['switch_off', 'rota', [], true, w2])
  // From week 1 (nothing on the rota before it: every week) it moves the
  // switch-off back, in place of week 2's; only week 1 changes.
  const back = await ok(owner.delete(`${R}/shifts/${late}?from_week=${w1}&dry_run=true`))
  assert.deepEqual([back.every_week, back.changes.map(c => [c.rule, c.to]), back.replaces.map(r => r.from_week), back.already_off, back.off_from],
    [true, [['shift.active', false]], [w2], false, null])
  assert.deepEqual(reach(back), [['Ware', w1, w1, 1]], 'Hertford never had Late or an hourly period')
  // Early, on in the weeks with hourly periods (case 9), is switched off;
  // off for every week it splits no period, so it is deleted next time.
  const early = (await setup()).shifts.find(s => s.name === 'Early')
  const on = await ok(owner.delete(`${R}/shifts/${early.id}?dry_run=true`))
  assert.deepEqual([on.action, on.used], ['switch_off', 'rota'])
  assert.equal((await owner.delete(`${R}/shifts/${early.id}?from_week=start`)).status, 204)
  assert.equal(await count('rota_rule_changes', sql`shift_id = ${early.id}`), 0)
  assert.equal(await count('rota_shifts', sql`id = ${early.id}`), 1, 'switched off, kept')
  assert.deepEqual(await ok(owner.delete(`${R}/shifts/${early.id}?dry_run=true`)), { action: 'delete' })
  assert.equal((await owner.delete(`${R}/shifts/${early.id}`)).status, 204)
  assert.equal(await count('rota_shifts', sql`id = ${early.id}`), 0)
  // A ticked shift off in every week (Supper, case 18): nothing to do, with
  // no week it went off in.
  const supper = (await ok(ownerB.get(R + '/setup'))).shifts.find(s => s.name === 'Supper')
  const every = await ok(ownerB.delete(`${R}/shifts/${supper.id}?dry_run=true`))
  assert.deepEqual([every.action, every.used, every.changes, every.already_off, every.off_from], ['switch_off', 'rota', [], true, null])
})

test('wage weeks are weeks the rota holds, never wages typed in by hand', async () => {
  // Yan has never been on the rota; two of his weeks were typed into Cash Recon.
  const yan = await ok(owner.post(`${R}/venues/${V}/staff`, { name: 'Yan', pay_type: 'hourly', default_rate: 10 }))
  for (const w of [addDays(thisWeek, -28), addDays(thisWeek, -21)]) {
    await ok(owner.put(`/api/venues/${V}/cash-recon/wages/${w}`, { entries: [{ staff_id: yan.id, name: 'Yan', total: 300 }] }), 'Yan typed in ' + w)
  }
  for (const from_week of [undefined, addDays(thisWeek, -28)]) {
    const res = await ok(owner.patch(`${R}/venues/${V}/staff/${yan.id}`, { default_rate: 11, from_week, dry_run: true }))
    assert.equal(res.every_week, true, 'nothing of his on the rota')
    assert.deepEqual([res.past_weeks, res.wage_weeks, res.this_week_changes], [[], [], false], 'no weeks to confirm')
  }
  // Zed: on the rota at Hertford in week 1, a wage typed in for week 2.
  const zed = seed.staff.zed.id
  await ok(owner.put(`/api/venues/${W}/cash-recon/wages/${w2}`, { entries: [{ staff_id: zed, name: 'Zed', total: 50 }] }), 'Zed typed in')
  const dry = () => ok(owner.patch(`${R}/venues/${W}/staff/${zed}`, { default_rate: 12, from_week: w1, dry_run: true }))
  const first = await dry()
  assert.deepEqual([reach(first), first.wage_weeks], [[['Hertford', w1, w1, 1]], []])
  await ok(owner.post(`${R}/venues/${W}/weeks/${w1}/fill-wages`, {}), 'fill Hertford week 1')
  assert.deepEqual((await dry()).wage_weeks.map(x => [x.venue_id, x.week_start]), [[W, w1]], 'the week filled from the rota')
})

test('a pot switched off or deleted takes its sources out of it from the week: one moved into it goes back, one feeding it then feeds no pot, a later move stays', async () => {
  const { bar, floor } = seed.pot
  const { service, tips } = seed.src
  const C = `/api/venues/${V}/cash-recon`
  const sources = () => ok(owner.get(R + '/sc-sources'))
  const potNow = async id => (await sources()).find(s => s.id === id).tip_pot_id
  const srcRows = async id => (await setup()).changes.filter(c => c.rule === 'source.pot' && c.source_id === id).map(c => [c.from_week, c.value])
  const fedBy = async (week, name) => (potOf(await payOf(week), name)?.sources ?? []).map(s => s.name).sort()
  const source = name => ok(owner.post(`${C}/config/sc-sources`, { name, type: 'tips' }), 'source ' + name)
  const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100
  const byRule = list => list.map(c => [c.rule, c.subj.source_id ?? null, c.from, c.to]).sort()

  // (a) Tap feeds Floor tips in every week, with £30 this week. A pot made
  // this week with Tap ticked takes it from this week: never used, so it
  // is deleted, and Tap goes back to Floor tips.
  const tap = await source('Tap')
  const onFloor = (await sources()).filter(s => s.tip_pot_id === floor.id).map(s => s.id)
  await ok(owner.patch(`${R}/pots/${floor.id}`, { source_ids: [...onFloor, tap.id], from_week: 'start' }), 'Tap to Floor tips')
  assert.deepEqual(await srcRows(tap.id), [])
  await ok(owner.put(`${C}/daily/${thisWeek}`, { sc: [{ source_id: tap.id, amount: 30 }] }), 'Tap this week')
  const floorNow = async () => potOf(await payOf(thisWeek), 'Floor tips')
  const f0 = await floorNow()
  assert.ok(f0.sources.some(s => s.name === 'Tap'))
  const fresh = await ok(owner.post(R + '/pots', { name: 'Fresh', source_ids: [tap.id] }))
  assert.deepEqual([fresh.from_week, fresh.every_week], [thisWeek, false])
  assert.deepEqual(await fedBy(thisWeek, 'Fresh'), ['Tap'])
  assert.equal((await floorNow()).sources_total, round2(f0.sources_total - 30))
  const dryA = await ok(owner.delete(`${R}/pots/${fresh.id}?dry_run=true`))
  assert.deepEqual([dryA.action, dryA.changes.map(c => [c.rule, c.subj.source_id, c.from, c.to])],
    ['delete', [['source.pot', tap.id, fresh.id, floor.id]]])
  assert.equal((await owner.delete(`${R}/pots/${fresh.id}`)).status, 204)
  assert.equal(await count('tip_pots', sql`id = ${fresh.id}`), 0)
  assert.deepEqual([await potNow(tap.id), await srcRows(tap.id)], [floor.id, []], 'Floor tips in every week again')
  assert.deepEqual(await floorNow(), f0, 'Floor tips this week holds Tap again')

  // (d) The browser's case: a pot made this week with a source ticked that
  // has no amounts is deleted at once, and the source feeds no pot again.
  const online = await source('Online tips')
  const fed = await ok(owner.post(R + '/pots', { name: 'Fed', source_ids: [online.id] }))
  const dryD = await ok(owner.delete(`${R}/pots/${fed.id}?dry_run=true`))
  assert.deepEqual([dryD.action, dryD.changes.map(c => [c.subj.source_id, c.from, c.to])], ['delete', [[online.id, fed.id, null]]])
  assert.equal((await owner.delete(`${R}/pots/${fed.id}`)).status, 204)
  assert.equal(await count('tip_pots', sql`id = ${fed.id}`), 0)
  assert.deepEqual([await potNow(online.id), await srcRows(online.id)], [null, []])

  // (e) Two pots in turn, in either order, end the same: a source never
  // falls back into a pot that is off. Kitchen is fed by Pass in every week
  // (so it is used: switched off, never deleted); Pass is ticked into a pot
  // made this week, with £40 this week. Kitchen binned then the new pot
  // deleted, or the new pot deleted then Kitchen binned: Pass feeds Kitchen
  // before this week and no pot from this week, and Kitchen holds nothing
  // this week. Undoing the move (Rota setup's history) in place of deleting
  // the new pot ends the same too (removeRuleChange()).
  const [pass1, pass2, pass3] = [await source('Pass 1'), await source('Pass 2'), await source('Pass 3')]
  await ok(owner.put(`${C}/daily/${thisWeek}`, { sc: [tap, pass1, pass2, pass3].map(s => ({ source_id: s.id, amount: s === tap ? 30 : 40 })) }), 'Pass this week')
  const ends = []
  for (const [n, pass, binFirst, undo] of [[1, pass1, true, false], [2, pass2, false, false], [3, pass3, true, true]]) {
    const kitchen = await ok(owner.post(R + '/pots', { name: 'Kitchen ' + n, source_ids: [pass.id], from_week: 'start' }))
    const made = await ok(owner.post(R + '/pots', { name: 'New ' + n, source_ids: [pass.id] }))
    assert.deepEqual(await srcRows(pass.id), [[thisWeek, made.id], ['-infinity', kitchen.id]])
    const bin = async () => {
      const d = await ok(owner.delete(`${R}/pots/${kitchen.id}?dry_run=true`))
      assert.deepEqual([d.action, d.used, d.typed_weeks, d.blocked], ['switch_off', 'source', [], null])
      assert.deepEqual(byRule(d.changes), binFirst
        ? [['pot.active', null, true, false]]
        : [['pot.active', null, true, false], ['source.pot', pass.id, kitchen.id, null]])
      assert.equal((await owner.delete(`${R}/pots/${kitchen.id}`)).status, 204)
    }
    const drop = async () => {
      const d = await ok(owner.delete(`${R}/pots/${made.id}?dry_run=true`))
      assert.deepEqual([d.action, d.changes.map(c => [c.subj.source_id, c.from, c.to])],
        ['delete', [[pass.id, made.id, binFirst ? null : kitchen.id]]], binFirst ? 'Kitchen is off this week' : 'back to Kitchen')
      assert.equal((await owner.delete(`${R}/pots/${made.id}`)).status, 204)
    }
    const back = async () => {
      const row = (await setup()).changes.find(c => c.rule === 'source.pot' && c.source_id === pass.id && c.from_week === thisWeek)
      const undone = await ok(owner.delete(`${R}/rule-changes/${row.id}`))
      assert.equal(undone.now, null, 'Kitchen is off this week')
    }
    if (undo) { await bin(); await back() } else if (binFirst) { await bin(); await drop() } else { await drop(); await bin() }
    const k = potOf(await payOf(thisWeek), 'Kitchen ' + n)
    ends.push({
      rows: (await srcRows(pass.id)).map(([w, v]) => [w, v === kitchen.id ? 'Kitchen' : v]),
      now: await potNow(pass.id),
      on: (await setup()).pots.find(p => p.id === kitchen.id).is_active,
      held: k?.sources_total ?? 0,
    })
  }
  assert.deepEqual(ends[0], { rows: [[thisWeek, null], ['-infinity', 'Kitchen']], now: null, on: false, held: 0 })
  assert.deepEqual(ends[1], ends[0], 'either order ends the same')
  assert.deepEqual(ends[2], ends[0], 'the move undone ends the same')

  // (b) and (c) Bar tips is off from week 3 (case 9): Service charge feeds
  // it until then and no pot from week 3, and Card tips was moved into it
  // in week 2 (case 5). Tab feeds it in every week and was moved to Floor
  // tips from week 3. Switched off again from week 2: Service charge feeds
  // no pot from week 2, Card tips goes back to Floor tips in week 2, and Tab
  // feeds no pot in week 2 and Floor tips from week 3 on.
  const tab = await source('Tab')
  await ok(owner.patch(`${R}/pots/${bar.id}`, { source_ids: [tab.id], from_week: 'start' }), 'Tab to Bar tips')
  const floorList = (await sources()).filter(s => s.tip_pot_id === floor.id).map(s => s.id)
  await ok(owner.patch(`${R}/pots/${floor.id}`, { source_ids: [...floorList, tab.id], from_week: w3 }), 'Tab to Floor tips from week 3')
  assert.deepEqual(await srcRows(tab.id), [[w3, floor.id], ['-infinity', bar.id]])
  await ok(owner.put(`${C}/daily/${addDays(w2, 2)}`, { sc: [{ source_id: tab.id, amount: 12 }] }), 'Tab in week 2')
  const was = await snap()
  assert.deepEqual(await fedBy(w2, 'Bar tips'), ['Card tips', 'Service charge', 'Tab'])
  const dry = await ok(owner.delete(`${R}/pots/${bar.id}?from_week=${w2}&dry_run=true`))
  assert.deepEqual([dry.action, dry.used, dry.every_week, dry.already_off, dry.off_from], ['switch_off', 'money', false, false, null])
  assert.deepEqual(byRule(dry.changes), [
    ['pot.active', null, true, false],
    ['source.pot', service.id, bar.id, null],
    ['source.pot', tips.id, bar.id, floor.id],
    ['source.pot', tab.id, bar.id, null],
  ].sort())
  assert.deepEqual(reach(dry), [['Ware', w2, w2, 1]], 'only week 2 changes')
  // Ana's £10 of Bar tips in week 2 was typed by hand, and the switch-off
  // takes week 2's service charge out of it: it would pay out more than it
  // holds, so it is refused until her share is cleared. Week 3's share by
  // hand (Ivy) has no source money the switch-off takes out.
  assert.deepEqual(dry.typed_weeks, [{ venue_id: V, venue: 'Ware', monday: w2 }])
  assert.equal(dry.blocked, `Bar tips has shares typed by hand in ${wc(w2)} at Ware. Switch it off from ${wc(w3)} or later, or clear those shares on the Rota page first.`)
  assert.deepEqual(await snap(), was, 'a dry run changes nothing')
  const refused = await status(owner.delete(`${R}/pots/${bar.id}?from_week=${w2}`))
  assert.deepEqual([refused.code, refused.body.error], [422, dry.blocked])
  assert.deepEqual(await snap(), was, 'refused: nothing written')
  await ok(owner.put(`${R}/venues/${V}/weeks/${w2}/pots/${bar.id}/manual`, { amounts: [] }), 'Ana\'s share cleared')
  const cleared = await snap()
  assert.deepEqual([cleared[0], cleared[2]], [was[0], was[2]])
  const clear = await ok(owner.delete(`${R}/pots/${bar.id}?from_week=${w2}&dry_run=true`))
  assert.deepEqual([clear.typed_weeks, clear.blocked, byRule(clear.changes)], [[], null, byRule(dry.changes)])
  assert.equal((await owner.delete(`${R}/pots/${bar.id}?from_week=${w2}`)).status, 204)
  const now = await snap()
  assert.deepEqual([now[0], now[2]], [was[0], was[2]], 'weeks 1 and 3 as they were')
  assert.notDeepEqual(now[1], cleared[1], 'week 2 moves')
  assert.deepEqual(await fedBy(w2, 'Bar tips'), [], 'nothing feeds Bar tips in week 2')
  assert.equal(potOf(now[1], 'Bar tips')?.sources_total ?? 0, 0)
  assert.deepEqual(await fedBy(w2, 'Floor tips'), ['Card tips', 'Tap'], 'Card tips back in Floor tips')
  assert.equal(byName(now[1], 'Ana').pot_shares[bar.id] ?? 0, 0, 'no share of Bar tips in week 2')
  assert.equal(byName(now[2], 'Ivy').pot_shares[bar.id], byName(was[2], 'Ivy').pot_shares[bar.id], 'week 3\'s share by hand kept')
  assert.deepEqual(await srcRows(service.id), [[w2, null], ['-infinity', bar.id]])
  assert.deepEqual(await srcRows(tips.id), [[w3, null], ['-infinity', floor.id]])
  assert.deepEqual(await srcRows(tab.id), [[w3, floor.id], [w2, null], ['-infinity', bar.id]])
  assert.equal(await potNow(tab.id), floor.id)
  assert.deepEqual((await setup()).changes.filter(c => c.rule === 'pot.active' && c.pot_id === bar.id).map(c => [c.from_week, c.value]),
    [[w2, false], ['-infinity', true]])
  // Off from week 2 already, but Tab moved into it again from week 3: its
  // On has nothing to do, Tab has (read at week 3, the week it changes).
  await ok(owner.patch(`${R}/pots/${bar.id}`, { source_ids: [tab.id], from_week: w3 }), 'Tab to Bar tips from week 3')
  const fedAgain = await ok(owner.delete(`${R}/pots/${bar.id}?from_week=${w2}&dry_run=true`))
  assert.deepEqual([byRule(fedAgain.changes), fedAgain.already_off, fedAgain.off_from],
    [[['source.pot', tab.id, bar.id, null]], false, w2])
  assert.equal((await owner.delete(`${R}/pots/${bar.id}?from_week=${w2}`)).status, 204)
  assert.deepEqual([await srcRows(tab.id), await potNow(tab.id)], [[[w2, null], ['-infinity', bar.id]], null])
  // Nothing more to do from week 2.
  const more = await ok(owner.delete(`${R}/pots/${bar.id}?from_week=${w2}&dry_run=true`))
  assert.deepEqual([more.changes, more.already_off, more.off_from], [[], true, w2])

  // (f) A source going back to a pot that is off from a later week feeds no
  // pot from then, and the dry run says from which week (none_from). Jar
  // feeds Home in every week and Mid from week 2; Home is off from week 3.
  // Mid binned from week 2: Jar goes back to Home in week 2, and feeds no
  // pot from week 3.
  const jar = await source('Jar')
  const home = await ok(owner.post(R + '/pots', { name: 'Home', source_ids: [jar.id], from_week: 'start' }))
  const mid = await ok(owner.post(R + '/pots', { name: 'Mid', source_ids: [jar.id], from_week: w2 }))
  assert.equal((await owner.delete(`${R}/pots/${home.id}?from_week=${w3}`)).status, 204)
  assert.deepEqual(await srcRows(jar.id), [[w2, mid.id], ['-infinity', home.id]])
  // Removing Jar's move into Mid (Rota setup's history) says the same.
  const jarRow = (await setup()).changes.find(c => c.rule === 'source.pot' && c.source_id === jar.id && c.from_week === w2)
  const unmove = await ok(owner.delete(`${R}/rule-changes/${jarRow.id}?dry_run=true`))
  assert.deepEqual(unmove.changes.map(c => [c.rule, c.week, c.was, c.to, c.now, c.none_from ?? null, c.off_pot ?? null]),
    [['source.pot', w2, mid.id, home.id, null, w3, home.id]], 'Home is the pot off from week 3')
  const dryF = await ok(owner.delete(`${R}/pots/${mid.id}?from_week=${w2}&dry_run=true`))
  assert.deepEqual(dryF.changes.map(c => [c.rule, c.from, c.to, c.none_from ?? null]).sort(), [
    ['pot.active', true, false, null], ['source.pot', mid.id, home.id, w3],
  ].sort())
  assert.deepEqual(await srcRows(jar.id), [[w2, mid.id], ['-infinity', home.id]], 'a dry run writes nothing')
  assert.equal((await owner.delete(`${R}/pots/${mid.id}?from_week=${w2}`)).status, 204)
  assert.deepEqual([await srcRows(jar.id), await potNow(jar.id)], [[[w3, null], ['-infinity', home.id]], null])
})

test('tip rounding reaches only the weeks some pot holds money in', async () => {
  // Ware's weeks after week 3 hold a wage carried (case 16) and Ben on
  // Lunch last week (case 20), with £0 on a pot line here: no pot holds
  // money. Hertford's week 1 has Zed and no pot money.
  const lastWeek = addDays(thisWeek, -7), from = addDays(thisWeek, -21)
  await ok(owner.put(`${R}/venues/${V}/weeks/${lastWeek}/pot-lines`, { amounts: [{ line_id: seed.line.house.id, amount: 0 }] }), '£0 last week')
  const late = await ok(owner.patch(R + '/settings', { tip_round_to: 0.25, from_week: from, dry_run: true }))
  assert.deepEqual([late.every_week, moves(late)], [false, [['tip_round_to', null, 0.25]]])
  assert.deepEqual(late.past_weeks, [], 'no pot holds money in them')
  assert.equal(late.this_week_changes, true, 'Tap\'s £30 is in Floor tips this week (case 23)')
  // The weeks are on the rota: a shift's points from then reach last week.
  const points = await ok(owner.patch(`${R}/shifts/${seed.shift.lunch.id}`, { points: 7, from_week: from, dry_run: true }))
  assert.deepEqual(reach(points), [['Ware', lastWeek, lastWeek, 1]])
  const all = await ok(owner.patch(R + '/settings', { tip_round_mode: 'up', from_week: w1, dry_run: true }))
  assert.deepEqual(reach(all), [['Ware', w1, w3, 3]], 'week 3 has a share by hand; no later week or Hertford')
})

test('a pot shared by hand can\'t be switched off from a week whose typed shares would lose their source money', async () => {
  // The browser's case, two and one weeks back: Bar 2 is shared by hand and
  // fed by Bar card, with money in both weeks; shares were typed only in
  // the first. Off from the first week would leave those shares paid with
  // nothing in the pot; off from the second is fine.
  const C = `/api/venues/${V}/cash-recon`
  const [b1, b2] = [addDays(thisWeek, -14), addDays(thisWeek, -7)]
  const card = await ok(owner.post(`${C}/config/sc-sources`, { name: 'Bar card', type: 'tips' }))
  const bar2 = await ok(owner.post(R + '/pots', { name: 'Bar 2', distribution: 'manual', payout_method: 'bank', payout_to: 'people', source_ids: [card.id], from_week: 'start' }))
  for (const [day, amount] of [[b1, 50], [b2, 30]]) {
    await ok(owner.put(`${C}/daily/${addDays(day, 3)}`, { sc: [{ source_id: card.id, amount }] }), 'Bar card ' + day)
  }
  await ok(owner.put(`${R}/venues/${V}/weeks/${b1}/pots/${bar2.id}/manual`, { amounts: [{ staff_id: seed.staff.ben.id, amount: 50 }] }), 'Ben by hand')
  const weeks = () => Promise.all([b1, b2].map(w => payOf(w)))
  const was = await weeks()
  assert.equal(byName(was[0], 'Ben').pot_shares[bar2.id], 50)
  assert.equal(potOf(was[1], 'Bar 2').sources_total, 30)

  const early = await ok(owner.delete(`${R}/pots/${bar2.id}?from_week=${b1}&dry_run=true`))
  assert.deepEqual([early.action, early.used, early.typed_weeks], ['switch_off', 'money', [{ venue_id: V, venue: 'Ware', monday: b1 }]])
  const words = `Bar 2 has shares typed by hand in ${wc(b1)} at Ware. Switch it off from ${wc(b2)} or later, or clear those shares on the Rota page first.`
  assert.equal(early.blocked, words)
  const refused = await status(owner.delete(`${R}/pots/${bar2.id}?from_week=${b1}`))
  assert.deepEqual([refused.code, refused.body.error], [422, words])
  assert.deepEqual(await weeks(), was, 'nothing written')
  assert.equal((await setup()).pots.find(p => p.id === bar2.id).is_active, true)

  const later = await ok(owner.delete(`${R}/pots/${bar2.id}?from_week=${b2}&dry_run=true`))
  assert.deepEqual([later.typed_weeks, later.blocked], [[], null])
  assert.equal((await owner.delete(`${R}/pots/${bar2.id}?from_week=${b2}`)).status, 204)
  const now = await weeks()
  assert.deepEqual(now[0], was[0], 'the week with typed shares as it was')
  assert.equal(potOf(now[1], 'Bar 2')?.sources_total ?? 0, 0, 'no money in it from the week it is off')
  assert.equal(await count('rota_rule_changes', sql`source_id = ${card.id} AND rule = 'source.pot' AND from_week = ${b2}::date AND value = 'null'::jsonb`), 1)

  // Shares typed this week: no later week to switch it off from, so they
  // are cleared first, from whichever week it is switched off.
  const card3 = await ok(owner.post(`${C}/config/sc-sources`, { name: 'Bar card 3', type: 'tips' }))
  const bar3 = await ok(owner.post(R + '/pots', { name: 'Bar 3', distribution: 'manual', payout_method: 'bank', payout_to: 'people', source_ids: [card3.id], from_week: 'start' }))
  const today = await ok(owner.get(`${C}/daily/${thisWeek}`))
  const sc = (today?.sc_entries ?? []).map(e => ({ source_id: e.source_id, amount: Number(e.amount) }))
  await ok(owner.put(`${C}/daily/${thisWeek}`, { sc: [...sc, { source_id: card3.id, amount: 40 }] }), 'Bar card 3 this week')
  await ok(owner.put(`${R}/venues/${V}/weeks/${thisWeek}/pots/${bar3.id}/manual`, { amounts: [{ staff_id: seed.staff.ben.id, amount: 40 }] }), 'Ben by hand this week')
  const thisWords = `Bar 3 has shares typed by hand in ${wc(thisWeek)} at Ware. Clear those shares on the Rota page first, then switch it off.`
  for (const q of ['', `from_week=${b2}&`, 'from_week=start&']) {
    const d = await ok(owner.delete(`${R}/pots/${bar3.id}?${q}dry_run=true`))
    assert.deepEqual([d.typed_weeks, d.blocked], [[{ venue_id: V, venue: 'Ware', monday: thisWeek }], thisWords], q || 'this week')
  }
  const refused3 = await status(owner.delete(`${R}/pots/${bar3.id}`))
  assert.deepEqual([refused3.code, refused3.body.error], [422, thisWords])
})

test('a new group: a pot just made with a source ticked is deleted at once, and the source feeds no pot', async () => {
  // A group with nothing on the rota: every save is for every week, so a
  // source ticked into a new pot leaves no week before it to keep.
  const pa = as(PLATFORM, null)
  const made = await ok(pa.post('/api/platform/tenants', { name: 'New Co', slug: 'new-co', auto_provision: false }), 'new group')
  const tid = (made.tenant || made).id
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id) VALUES (${tid}, 'c-owner@test.local', 'owner', 'c-owner')`
  const ownerC = as('c-owner', tid)
  const VC = (await ok(ownerC.post('/api/venues', { name: 'Cove', slug: 'cove', timezone: 'Europe/London' }))).id
  const card = await ok(ownerC.post(`/api/venues/${VC}/cash-recon/config/sc-sources`, { name: 'Card', type: 'tips' }))
  const main = await ok(ownerC.post(R + '/pots', { name: 'Main', source_ids: [card.id] }))
  const oops = await ok(ownerC.post(R + '/pots', { name: 'Oops', source_ids: [card.id] }))
  assert.deepEqual([main.every_week, oops.every_week], [true, true])
  const live = async () => (await ok(ownerC.get(R + '/sc-sources'))).find(s => s.id === card.id).tip_pot_id
  assert.equal(await live(), oops.id)
  const dry = await ok(ownerC.delete(`${R}/pots/${oops.id}?dry_run=true`))
  assert.deepEqual([dry.action, dry.changes.map(c => [c.rule, c.subj.source_id, c.from, c.to])], ['delete', [['source.pot', card.id, oops.id, null]]])
  assert.equal((await ownerC.delete(`${R}/pots/${oops.id}`)).status, 204)
  assert.equal(await count('tip_pots', sql`id = ${oops.id}`), 0)
  assert.equal(await live(), null, 'feeds no pot: the every-week save kept no earlier pot')
  assert.equal(await count('rota_rule_changes', sql`tenant_id = ${tid}`), 0)

  // Every pot off this week: the week's pay has no pot, and says how many
  // pots are off and the service charge that feeds no pot (the Tips panel).
  const payC = async () => ok(ownerC.get(`${R}/venues/${VC}/weeks/${thisWeek}/pay`))
  const on = await payC()
  assert.deepEqual([on.pots.map(p => p.name), on.no_pots], [['Main'], undefined])
  await ok(ownerC.patch(`${R}/pots/${main.id}`, { is_active: false }), 'Main off')
  await ok(ownerC.put(`/api/venues/${VC}/cash-recon/daily/${thisWeek}`, { sc: [{ source_id: card.id, amount: 40 }] }), 'card tips')
  const off = await payC()
  assert.deepEqual([off.pots, off.no_pots], [[], { pots: 1, sc_total: 40 }])
})

test('pay type, paid per and rate move together: a rate from an earlier week replaces a later switch of pay type', async () => {
  // Kim at Hertford: hourly £10, on Lunch three and two weeks back and last
  // week, on a weekly wage of £500 from last week.
  const [k1, k2, k3] = [-21, -14, -7].map(n => addDays(thisWeek, n))
  const lunch = seed.shift.lunch.id
  const kim = await ok(owner.post(`${R}/venues/${W}/staff`, { name: 'Kim', pay_type: 'hourly', default_rate: 10 }))
  for (const w of [k1, k2, k3]) {
    await ok(owner.put(`${R}/venues/${W}/weeks/${w}/entries`, { entries: [{ staff_id: kim.id, work_date: addDays(w, 1), shift_id: lunch, status: 'on' }] }), 'Kim ' + w)
  }
  const path = `${R}/venues/${W}/staff/${kim.id}`
  await ok(owner.patch(path, { pay_type: 'fixed', pay_basis: 'week', default_rate: 500, from_week: k3 }))
  const pays = async () => Promise.all([k1, k2, k3].map(async w => byName(await payOf(w, W), 'Kim').pay))
  const payRows = async () => (await ok(owner.get(`${R}/venues/${W}/staff`))).find(s => s.id === kim.id).changes
    .filter(c => ['staff.pay_type', 'staff.pay_basis', 'staff.default_rate'].includes(c.rule)).map(c => [c.rule, c.from_week, c.value]).sort()
  assert.deepEqual(await pays(), [40, 40, 500])

  // A rate alone from two weeks back: the pay type in force then (hourly)
  // goes with it, so last week's switch to a weekly wage is replaced too.
  const alone = await ok(owner.patch(path, { default_rate: 12, from_week: k2, dry_run: true }))
  assert.deepEqual(alone.changes.map(c => [c.rule, c.from, c.to, !!c.filled]).sort(),
    [['staff.default_rate', 10, 12, false], ['staff.pay_type', 'hourly', 'hourly', true]])
  assert.deepEqual(alone.replaces.map(r => [r.rule, r.from_week, r.value]).sort(),
    [['staff.default_rate', k3, 500], ['staff.pay_type', k3, 'fixed']])

  // The office form sends all three as they stand (a weekly wage) with the
  // new rate, from two weeks back: a weekly wage of £550 from then, last
  // week's switch replaced.
  const all = { pay_type: 'fixed', pay_basis: 'week', default_rate: 550, from_week: k2 }
  const dry = await ok(owner.patch(path, { ...all, dry_run: true }))
  assert.deepEqual(dry.changes.map(c => [c.rule, c.from, c.to, !!c.filled]).sort(),
    [['staff.default_rate', 10, 550, false], ['staff.pay_type', 'hourly', 'fixed', false]])
  assert.deepEqual(dry.replaces.map(r => [r.rule, r.from_week, r.value]).sort(),
    [['staff.default_rate', k3, 500], ['staff.pay_type', k3, 'fixed']])
  assert.deepEqual(reach(dry), [['Hertford', k2, k3, 2]])
  await ok(owner.patch(path, all))
  assert.deepEqual(await pays(), [40, 550, 550])
  assert.deepEqual(await payRows(), [
    ['staff.default_rate', '-infinity', 10], ['staff.default_rate', k2, 550],
    ['staff.pay_type', '-infinity', 'hourly'], ['staff.pay_type', k2, 'fixed'],
  ])

  // A rate alone with no later pay change writes only the rate.
  const rows = await ruleRows()
  const rate = await ok(owner.patch(path, { default_rate: 600, from_week: k3 }))
  assert.deepEqual(rate.changes.map(c => [c.rule, c.from, c.to]), [['staff.default_rate', 550, 600]])
  assert.deepEqual(rate.replaces, [])
  assert.equal(await ruleRows(), rows + 1, 'one row: the rate')
  assert.deepEqual(await pays(), [40, 550, 600])
})

test('own shift rates are part of the pay: a pay change from a week sets the whole pay; removing it takes the week\'s whole pay', async () => {
  // At Hertford, on Lunch (four hours) three, two and one weeks back and
  // this week.
  const [k1, k2, k3] = [-21, -14, -7].map(n => addDays(thisWeek, n))
  const lunch = seed.shift.lunch.id
  const weeks = [k1, k2, k3, thisWeek]
  const person = async (name, body = {}) => {
    const p = await ok(owner.post(`${R}/venues/${W}/staff`, { name, pay_type: 'hourly', default_rate: 10, ...body }), name)
    for (const w of weeks) {
      const cur = await ok(owner.get(`${R}/venues/${W}/weeks/${w}`))
      await ok(owner.put(`${R}/venues/${W}/weeks/${w}/entries`, {
        entries: [...bodies(cur.entries ?? []).map(e => ({ ...e, work_date: String(e.work_date).slice(0, 10) })),
          { staff_id: p.id, work_date: addDays(w, 1), shift_id: lunch, status: 'on' }],
      }), name + ' ' + w)
    }
    return p
  }
  const pays = async name => Promise.all(weeks.map(async w => byName(await payOf(w, W), name).pay))
  const me = async id => (await ok(owner.get(`${R}/venues/${W}/staff`))).find(s => s.id === id)
  const PAY = ['staff.pay_type', 'staff.pay_basis', 'staff.default_rate', 'staff.shift_rate']
  const later = async (id, from) => (await me(id)).changes
    .filter(c => PAY.includes(c.rule) && c.from_week !== '-infinity' && c.from_week > from).map(c => [c.rule, c.from_week, c.value])
  const ownRate = [{ shift_id: lunch, rate: 11 }]
  const perShift = from => ({ pay_type: 'fixed', pay_basis: 'shift', default_rate: 60, shift_rates: [{ shift_id: lunch, rate: 70 }], from_week: from })

  // (a) The office's body: Nia is hourly with her own Lunch rate of £11,
  // then fixed £60 a shift with Lunch £70 a shift from last week. The form
  // sends the whole pay, own rates too, from two weeks back with £65 a
  // shift: Lunch pays £70 a shift from then, and last week's changes,
  // her own Lunch rate's among them, are replaced.
  const nia = await person('Nia', { shift_rates: ownRate })
  await ok(owner.patch(`${R}/venues/${W}/staff/${nia.id}`, perShift(k3)))
  assert.deepEqual(await pays('Nia'), [44, 44, 70, 70])
  const body = { pay_type: 'fixed', pay_basis: 'shift', default_rate: 65, shift_rates: [{ shift_id: lunch, rate: 70 }], from_week: k2 }
  const dryA = await ok(owner.patch(`${R}/venues/${W}/staff/${nia.id}`, { ...body, dry_run: true }))
  assert.deepEqual(moves(dryA).sort(), [
    ['staff.default_rate', 10, 65], ['staff.pay_basis', 'week', 'shift'], ['staff.pay_type', 'hourly', 'fixed'], ['staff.shift_rate', 11, 70],
  ])
  assert.deepEqual(dryA.replaces.map(r => [r.rule, r.from_week, r.value]).sort(), [
    ['staff.default_rate', k3, 60], ['staff.pay_basis', k3, 'shift'], ['staff.pay_type', k3, 'fixed'], ['staff.shift_rate', k3, 70],
  ])
  await ok(owner.patch(`${R}/venues/${W}/staff/${nia.id}`, body))
  assert.deepEqual(await pays('Nia'), [44, 70, 70, 70], 'two weeks back pays the Lunch at £70 a shift')
  assert.deepEqual(await later(nia.id, k2), [], 'no pay change after two weeks back')

  // (b) An own rate alone, from before a later switch to fixed pay by the
  // shift: it keeps that week's pay type, so the switch is replaced and the
  // weeks from it stay hourly, at the new own rate.
  const oz = await person('Oz', { shift_rates: ownRate })
  await ok(owner.patch(`${R}/venues/${W}/staff/${oz.id}`, perShift(k3)))
  assert.deepEqual(await pays('Oz'), [44, 44, 70, 70])
  const own = await ok(owner.patch(`${R}/venues/${W}/staff/${oz.id}`, { shift_rates: [{ shift_id: lunch, rate: 12 }], from_week: k2 }))
  assert.deepEqual(own.changes.map(c => [c.rule, c.from, c.to, !!c.filled]).sort(), [
    ['staff.default_rate', 10, 10, true], ['staff.pay_basis', 'week', 'week', true],
    ['staff.pay_type', 'hourly', 'hourly', true], ['staff.shift_rate', 11, 12, false],
  ])
  assert.deepEqual(await pays('Oz'), [44, 48, 48, 48], 'four hours at £12')
  const ozNow = await me(oz.id)
  assert.deepEqual([ozNow.pay_type, ozNow.default_rate, ozNow.shift_rates], ['hourly', 10, { [lunch]: 12 }])
  assert.deepEqual(await later(oz.id, k2), [])

  // (c) Removing a week's pay change takes the whole pay of that week: Pia
  // switched to a weekly wage of £500 last week; removing its pay type, or
  // its rate, takes both, and the weeks from it are hourly at £10 again.
  // The dry run lists both and changes nothing.
  const pia = await person('Pia')
  for (const rule of ['staff.pay_type', 'staff.default_rate']) {
    await ok(owner.patch(`${R}/venues/${W}/staff/${pia.id}`, { pay_type: 'fixed', pay_basis: 'week', default_rate: 500, from_week: k3 }))
    assert.deepEqual(await pays('Pia'), [40, 40, 500, 500])
    const row = (await me(pia.id)).changes.find(c => c.rule === rule && c.from_week === k3)
    const dry = await ok(owner.delete(`${R}/rule-changes/${row.id}?dry_run=true`))
    assert.deepEqual(dry.removed.map(r => [r.rule, r.from_week, r.value, r.before]).sort(), [
      ['staff.default_rate', k3, 500, 10], ['staff.pay_type', k3, 'fixed', 'hourly'],
    ], rule)
    assert.deepEqual(dry.changes.map(c => [c.rule, c.from, c.to, c.now]).sort(), [
      ['staff.default_rate', 500, 10, 10], ['staff.pay_type', 'fixed', 'hourly', 'hourly'],
    ])
    assert.deepEqual([reach(dry), dry.this_week_changes], [[['Hertford', k3, k3, 1]], true])
    assert.deepEqual(await pays('Pia'), [40, 40, 500, 500], 'a dry run changes nothing')
    const done = await ok(owner.delete(`${R}/rule-changes/${row.id}`))
    assert.deepEqual(done.removed.map(r => r.id).sort(), dry.removed.map(r => r.id).sort())
    assert.deepEqual(await pays('Pia'), [40, 40, 40, 40], rule + ' removed')
    const piaNow = await me(pia.id)
    assert.deepEqual([piaNow.pay_type, piaNow.default_rate], ['hourly', 10])
    assert.deepEqual(await later(pia.id, k1), [])
  }
})

test('a pot\'s switch-off has no Remove: switching it on again from that week with its sources ticked puts it back; a source\'s no-pot row while the pot is off is refused and says how', async () => {
  const C = `/api/venues/${V}/cash-recon`
  const t7 = addDays(thisWeek, -7)
  const srcRows = async id => (await setup()).changes.filter(c => c.rule === 'source.pot' && c.source_id === id)
  const potRows = async id => (await setup()).changes.filter(c => c.rule === 'pot.active' && c.pot_id === id)
  const weeksOf = list => list.map(c => [c.from_week, c.value])
  const sourceNow = async id => (await ok(owner.get(R + '/sc-sources'))).find(s => s.id === id).tip_pot_id
  const held = async (name, week) => potOf(await payOf(week), name)?.sources_total ?? 0
  const fromTo = c => [c.rule, c.subj.source_id ?? null, c.from, c.to]
  const addSc = async (day, source, amount) => {
    const had = await ok(owner.get(`${C}/daily/${day}`))
    const sc = (had?.sc_entries ?? []).map(e => ({ source_id: e.source_id, amount: Number(e.amount) }))
    await ok(owner.put(`${C}/daily/${day}`, { sc: [...sc, { source_id: source.id, amount }] }), 'sc ' + day)
  }

  // (a) The verifier's House case: Keep share feeds Keep in every week, with
  // £50 last week and this week. The bin switches Keep off from last week
  // (it was fed before this week), which takes Keep share out of it from
  // then. The Off row has no Remove: the dry run says how, the Remove is
  // refused with the same words and writes nothing. Saving Keep On from last
  // week with Keep share ticked, as the words say, puts both back, both
  // weeks, in one save.
  const share = await ok(owner.post(`${C}/config/sc-sources`, { name: 'Keep share', type: 'service_charge' }))
  const keep = await ok(owner.post(R + '/pots', { name: 'Keep', distribution: 'house', source_ids: [share.id], from_week: 'start' }))
  for (const d of [t7, thisWeek]) await addSc(d, share, 50)
  assert.deepEqual([await held('Keep', t7), await held('Keep', thisWeek)], [50, 50])
  const binDry = await ok(owner.delete(`${R}/pots/${keep.id}?from_week=${t7}&dry_run=true`))
  assert.deepEqual([binDry.action, binDry.blocked], ['switch_off', null])
  assert.equal((await owner.delete(`${R}/pots/${keep.id}?from_week=${t7}`)).status, 204)
  assert.deepEqual(weeksOf(await srcRows(share.id)), [[t7, null], ['-infinity', keep.id]])
  assert.deepEqual([await held('Keep', t7), await held('Keep', thisWeek)], [0, 0])
  const off = (await potRows(keep.id)).find(c => c.from_week === t7)
  const offWords = `Switching Keep off from ${wc(t7)} can't be removed. To undo it, open Keep in Tip pots, tick On and its sources, and save from ${wc(t7)}.`
  const binned = [await potRows(keep.id), await srcRows(share.id)]
  const dry = await ok(owner.delete(`${R}/rule-changes/${off.id}?dry_run=true`))
  assert.deepEqual([dry.blocked, dry.removed, dry.changes, dry.past_weeks, dry.this_week_changes, dry.now, dry.value],
    [offWords, [], [], [], false, false, false])
  assert.equal('left' in dry, false, 'no left any more')
  const offRefused = await status(owner.delete(`${R}/rule-changes/${off.id}`))
  assert.deepEqual([offRefused.code, offRefused.body.error], [422, offWords])
  assert.deepEqual([await potRows(keep.id), await srcRows(share.id)], binned, 'nothing written')
  const back = { is_active: true, source_ids: [share.id], from_week: t7 }
  const dryBack = await ok(owner.patch(`${R}/pots/${keep.id}`, { ...back, dry_run: true }))
  assert.deepEqual(dryBack.changes.map(fromTo).sort(), [['pot.active', null, false, true], ['source.pot', share.id, null, keep.id]])
  await ok(owner.patch(`${R}/pots/${keep.id}`, back))
  assert.deepEqual([await potRows(keep.id), await srcRows(share.id)], [[], []], 'on and fed in every week again')
  assert.equal(await sourceNow(share.id), keep.id)
  assert.equal((await setup()).pots.find(p => p.id === keep.id).is_active, true)
  assert.deepEqual([await held('Keep', t7), await held('Keep', thisWeek)], [50, 50], 'its money in both weeks')

  // (b) The Bar case: Lounge charge feeds Lounge tips in every week, and the
  // bin switches Lounge tips off this week. Removing Lounge charge's no-pot
  // row while Lounge tips is still off would write the same row again: the
  // dry run says why and how to put it back, the Remove is refused with the
  // same words, and no row is rewritten. As the words say: Lounge tips on
  // again from this week (its sources left as they are), then the Remove.
  const charge = await ok(owner.post(`${C}/config/sc-sources`, { name: 'Lounge charge', type: 'service_charge' }))
  const lounge = await ok(owner.post(R + '/pots', { name: 'Lounge tips', distribution: 'points', source_ids: [charge.id], from_week: 'start' }))
  assert.equal((await owner.delete(`${R}/pots/${lounge.id}`)).status, 204)
  const rows = await srcRows(charge.id)
  assert.deepEqual(weeksOf(rows), [[thisWeek, null], ['-infinity', lounge.id]])
  const stuck = rows.find(c => c.from_week === thisWeek)
  const words = `Lounge charge (Ware) stays in no pot while Lounge tips is off from ${wc(thisWeek)}. To put it back, switch Lounge tips on again from ${wc(thisWeek)} in Tip pots, then remove this change.`
  const dryB = await ok(owner.delete(`${R}/rule-changes/${stuck.id}?dry_run=true`))
  assert.deepEqual([dryB.blocked, dryB.removed, dryB.changes, dryB.past_weeks, dryB.this_week_changes, dryB.now],
    [words, [], [], [], false, null])
  const refused = await status(owner.delete(`${R}/rule-changes/${stuck.id}`))
  assert.deepEqual([refused.code, refused.body.error], [422, words])
  assert.deepEqual(await srcRows(charge.id), rows, 'the same rows, the same ids')
  const loungeOff = (await potRows(lounge.id)).find(c => c.from_week === thisWeek)
  assert.equal((await status(owner.delete(`${R}/rule-changes/${loungeOff.id}`))).code, 422, 'the switch-off has no Remove either')
  await ok(owner.patch(`${R}/pots/${lounge.id}`, { is_active: true }), 'Lounge tips on again this week')
  assert.deepEqual([await potRows(lounge.id), await srcRows(charge.id)], [[], rows], 'on again, Lounge charge still in no pot')
  const doneB = await ok(owner.delete(`${R}/rule-changes/${stuck.id}`))
  assert.deepEqual(doneB.changes.map(c => [c.rule, c.week, c.was, c.to]), [['source.pot', thisWeek, null, lounge.id]])
  assert.deepEqual([await srcRows(charge.id), await sourceNow(charge.id)], [[], lounge.id])

  // (c) The pot on again from a later week: Bay charge feeds Bay tips in
  // every week; the bin switches Bay tips off from last week and its editor
  // switches it on again this week, nothing ticked. Bay charge's no-pot row
  // from last week is still refused (it would go back into Bay tips while
  // that is off), and the words say to tick it from the week Bay tips is on
  // again. The switch-off's own words: Bay tips is on this week, so the bin
  // from last week first, then its editor's On with its sources ticked.
  const bayCharge = await ok(owner.post(`${C}/config/sc-sources`, { name: 'Bay charge', type: 'service_charge' }))
  const bay = await ok(owner.post(R + '/pots', { name: 'Bay tips', distribution: 'points', source_ids: [bayCharge.id], from_week: 'start' }))
  assert.equal((await owner.delete(`${R}/pots/${bay.id}?from_week=${t7}`)).status, 204)
  await ok(owner.patch(`${R}/pots/${bay.id}`, { is_active: true }), 'Bay tips on again this week')
  const bayRows = await srcRows(bayCharge.id)
  assert.deepEqual(weeksOf(bayRows), [[t7, null], ['-infinity', bay.id]])
  const bayStuck = bayRows.find(c => c.from_week === t7)
  const bayWords = `Bay charge (Ware) stays in no pot while Bay tips is off from ${wc(t7)}. Bay tips is on again from ${wc(thisWeek)}: to put it back from then, open Bay tips in Tip pots, tick Bay charge (Ware) and save from ${wc(thisWeek)}.`
  assert.equal((await ok(owner.delete(`${R}/rule-changes/${bayStuck.id}?dry_run=true`))).blocked, bayWords)
  const bayRefused = await status(owner.delete(`${R}/rule-changes/${bayStuck.id}`))
  assert.deepEqual([bayRefused.code, bayRefused.body.error], [422, bayWords])
  await ok(owner.patch(`${R}/pots/${bay.id}`, { source_ids: [bayCharge.id] }), 'Bay charge ticked this week')
  assert.deepEqual(weeksOf(await srcRows(bayCharge.id)), [[thisWeek, bay.id], [t7, null], ['-infinity', bay.id]])
  const bayOff = (await potRows(bay.id)).find(c => c.from_week === t7)
  const bayOffWords = `Switching Bay tips off from ${wc(t7)} can't be removed. To undo it, open Bay tips in Tip pots, tap Delete tip pot and switch it off from ${wc(t7)}, as it is on this week. Then open it again, tick On and its sources, and save from ${wc(t7)}.`
  assert.equal((await ok(owner.delete(`${R}/rule-changes/${bayOff.id}?dry_run=true`))).blocked, bayOffWords)
  assert.equal((await owner.delete(`${R}/pots/${bay.id}?from_week=${t7}`)).status, 204)
  assert.deepEqual(weeksOf(await potRows(bay.id)), [[t7, false], ['-infinity', true]], 'its On this week replaced')
  await ok(owner.patch(`${R}/pots/${bay.id}`, { is_active: true, source_ids: [bayCharge.id], from_week: t7 }))
  assert.deepEqual([await potRows(bay.id), await srcRows(bayCharge.id), await sourceNow(bayCharge.id)], [[], [], bay.id], 'on and fed in every week')
})

test('a pot\'s On or Off has no Remove; the bin\'s switch-off is put back by its editor from that week, a later move in by a second save, a source moved out since by its own Remove, one ticked in and moved on since by a save in each pot', async () => {
  const C = `/api/venues/${V}/cash-recon`
  const t7 = addDays(thisWeek, -7)
  const { floor } = seed.pot
  const sources = () => ok(owner.get(R + '/sc-sources'))
  const srcRows = async id => (await setup()).changes.filter(c => c.rule === 'source.pot' && c.source_id === id).map(c => [c.from_week, c.value])
  const potRows = async id => (await setup()).changes.filter(c => c.rule === 'pot.active' && c.pot_id === id)
  const sourceNow = async id => (await sources()).find(s => s.id === id).tip_pot_id
  const held = async (name, week) => potOf(await payOf(week), name)?.sources_total ?? 0
  const fromTo = c => [c.rule, c.subj.source_id ?? null, c.from, c.to]
  const addSc = async (day, source, amount) => {
    const had = await ok(owner.get(`${C}/daily/${day}`))
    const sc = (had?.sc_entries ?? []).map(e => ({ source_id: e.source_id, amount: Number(e.amount) }))
    await ok(owner.put(`${C}/daily/${day}`, { sc: [...sc, { source_id: source.id, amount }] }), 'sc ' + day)
  }
  const toFloor = async name => {
    const s = await ok(owner.post(`${C}/config/sc-sources`, { name, type: 'tips' }))
    const onFloor = (await sources()).filter(x => x.tip_pot_id === floor.id).map(x => x.id)
    await ok(owner.patch(`${R}/pots/${floor.id}`, { source_ids: [...onFloor, s.id], from_week: 'start' }), name + ' to Floor tips')
    return s
  }

  // The browser's case and more. Cellar charge and Cellar jar feed Cellar
  // tips in every week. Web tips, App tips and Deck tips fed Floor tips in
  // every week; Web tips and Deck tips moved into Cellar tips from last week
  // and App tips this week, Cellar jar moved to Floor tips this week, and
  // Deck tips moved on to Yard tips this week.
  const charge = await ok(owner.post(`${C}/config/sc-sources`, { name: 'Cellar charge', type: 'service_charge' }))
  const jar = await ok(owner.post(`${C}/config/sc-sources`, { name: 'Cellar jar', type: 'tips' }))
  const cellar = await ok(owner.post(R + '/pots', { name: 'Cellar tips', distribution: 'points', source_ids: [charge.id, jar.id], from_week: 'start' }))
  const yard = await ok(owner.post(R + '/pots', { name: 'Yard tips', distribution: 'points', source_ids: [], from_week: 'start' }))
  const web = await toFloor('Web tips')
  const app = await toFloor('App tips')
  const deck = await toFloor('Deck tips')
  for (const [day, s, amount] of [[t7, charge, 25], [thisWeek, charge, 40], [t7, jar, 5], [thisWeek, jar, 6], [t7, web, 15], [thisWeek, web, 12],
    [thisWeek, app, 8], [t7, deck, 9], [thisWeek, deck, 4]]) {
    await addSc(day, s, amount)
  }
  await ok(owner.patch(`${R}/pots/${cellar.id}`, { source_ids: [charge.id, jar.id, web.id, deck.id], from_week: t7 }), 'Web tips and Deck tips to Cellar tips from last week')
  await ok(owner.patch(`${R}/pots/${cellar.id}`, { source_ids: [charge.id, jar.id, web.id, deck.id, app.id] }), 'App tips to Cellar tips this week')
  const onFloor = (await sources()).filter(x => x.tip_pot_id === floor.id).map(x => x.id)
  await ok(owner.patch(`${R}/pots/${floor.id}`, { source_ids: [...onFloor, jar.id] }), 'Cellar jar to Floor tips this week')
  await ok(owner.patch(`${R}/pots/${yard.id}`, { source_ids: [deck.id] }), 'Deck tips to Yard tips this week')
  const strip = ({ rules_changed_from, ...rest }) => rest
  const pay = async () => [strip(await payOf(t7)), strip(await payOf(thisWeek))]
  const rowsNow = () => Promise.all([charge, jar, web, app, deck].map(s => srcRows(s.id)))
  const liveNow = () => Promise.all([charge, jar, web, app, deck].map(s => sourceNow(s.id)))
  const before = { pay: await pay(), rows: await rowsNow(), live: await liveNow() }
  assert.deepEqual(before.rows, [
    [], [[thisWeek, floor.id], ['-infinity', cellar.id]], [[t7, cellar.id], ['-infinity', floor.id]], [[thisWeek, cellar.id], ['-infinity', floor.id]],
    [[thisWeek, yard.id], [t7, cellar.id], ['-infinity', floor.id]],
  ])
  assert.deepEqual(before.live, [cellar.id, floor.id, cellar.id, cellar.id, yard.id])
  assert.deepEqual([await held('Cellar tips', t7), await held('Cellar tips', thisWeek)], [54, 60])

  // The bin switches Cellar tips off from last week: Cellar charge feeds no
  // pot from then, Cellar jar too until its move to Floor tips this week,
  // and the moves of Web tips, Deck tips and App tips into it go, so Web
  // tips and App tips are back in Floor tips, and Deck tips is in Floor tips
  // last week and Yard tips this week.
  assert.equal((await owner.delete(`${R}/pots/${cellar.id}?from_week=${t7}`)).status, 204)
  const binned = await rowsNow()
  assert.deepEqual(binned, [[[t7, null], ['-infinity', cellar.id]], [[thisWeek, floor.id], [t7, null], ['-infinity', cellar.id]], [], [],
    [[thisWeek, yard.id], ['-infinity', floor.id]]])
  assert.deepEqual(await liveNow(), [null, floor.id, floor.id, floor.id, yard.id])
  assert.deepEqual([await held('Cellar tips', t7), await held('Cellar tips', thisWeek)], [0, 0])

  // The Off row has no Remove: the dry run says how, the Remove is refused
  // with the same words and writes nothing.
  const off = (await potRows(cellar.id)).find(c => c.from_week === t7)
  const offWords = `Switching Cellar tips off from ${wc(t7)} can't be removed. To undo it, open Cellar tips in Tip pots, tick On and its sources, and save from ${wc(t7)}.`
  const dry = await ok(owner.delete(`${R}/rule-changes/${off.id}?dry_run=true`))
  assert.deepEqual([dry.blocked, dry.removed, dry.changes, dry.past_weeks, dry.wage_weeks, dry.this_week_changes, dry.now],
    [offWords, [], [], [], [], false, false])
  const offRefused = await status(owner.delete(`${R}/rule-changes/${off.id}`))
  assert.deepEqual([offRefused.code, offRefused.body.error], [422, offWords])
  assert.deepEqual(await rowsNow(), binned, 'nothing written')
  // Cellar jar's no-pot row while Cellar tips is off: the pot on again from
  // that week first, then the Remove (which keeps its move to Floor tips).
  const jarRow = (await setup()).changes.find(c => c.rule === 'source.pot' && c.source_id === jar.id && c.from_week === t7)
  const jarWords = `Cellar jar (Ware) stays in no pot while Cellar tips is off from ${wc(t7)}. To put it back, switch Cellar tips on again from ${wc(t7)} in Tip pots, then remove this change.`
  assert.equal((await ok(owner.delete(`${R}/rule-changes/${jarRow.id}?dry_run=true`))).blocked, jarWords)

  // Save 1, from last week: On, with Cellar charge, Web tips and Deck tips
  // ticked (Deck tips shows in Yard tips: ticked in from that week, then
  // moved on, so this save replaces its move to Yard tips, as its confirm
  // says). App tips is left unticked (it moved in only this week), and so
  // is Cellar jar (it fed the pot before last week and moved on: ticking it
  // would replace its move).
  const one = { is_active: true, source_ids: [charge.id, web.id, deck.id], from_week: t7 }
  const d1 = await ok(owner.patch(`${R}/pots/${cellar.id}`, { ...one, dry_run: true }))
  assert.deepEqual(d1.changes.map(fromTo).sort(), [
    ['pot.active', null, false, true], ['source.pot', charge.id, null, cellar.id], ['source.pot', deck.id, floor.id, cellar.id],
    ['source.pot', web.id, floor.id, cellar.id],
  ].sort())
  assert.deepEqual(d1.replaces.map(r => [r.rule, r.subj.source_id ?? null, r.from_week, r.value]).sort(), [
    ['pot.active', null, t7, false], ['source.pot', charge.id, t7, null], ['source.pot', deck.id, thisWeek, yard.id],
  ].sort())
  await ok(owner.patch(`${R}/pots/${cellar.id}`, one))
  // Save 2, from this week: App tips ticked too (Deck tips still ticked, as
  // the editor shows it); only App tips moves.
  const two = { source_ids: [charge.id, web.id, deck.id, app.id] }
  const d2 = await ok(owner.patch(`${R}/pots/${cellar.id}`, { ...two, dry_run: true }))
  assert.deepEqual(d2.changes.map(fromTo), [['source.pot', app.id, floor.id, cellar.id]])
  await ok(owner.patch(`${R}/pots/${cellar.id}`, two))
  // Save 3, Yard tips from this week: Deck tips ticked there again.
  await ok(owner.patch(`${R}/pots/${yard.id}`, { source_ids: [deck.id] }), 'Deck tips to Yard tips again this week')
  // Then Cellar jar's no-pot row, now that Cellar tips is on.
  const jarDry = await ok(owner.delete(`${R}/rule-changes/${jarRow.id}?dry_run=true`))
  assert.deepEqual([jarDry.blocked, jarDry.changes.map(c => [c.rule, c.week, c.was, c.to])], [null, [['source.pot', t7, null, cellar.id]]])
  await ok(owner.delete(`${R}/rule-changes/${jarRow.id}`))

  // Every source and both weeks' pay and tips as before the bin.
  assert.deepEqual(await rowsNow(), before.rows)
  assert.deepEqual(await liveNow(), before.live)
  assert.deepEqual([await potRows(cellar.id), (await setup()).pots.find(p => p.id === cellar.id).is_active], [[], true])
  assert.deepEqual(await pay(), before.pay, 'both weeks as before the bin')

  // A pot made from a week: its On has no Remove either, and the words name
  // the bin from that week. The pot has never been used, but the bin deletes
  // only from this week: from last week it switches it off, which undoes the
  // On; from this week (where the panel starts) it deletes it, which the
  // words say undoes it too.
  const nook = await ok(owner.post(R + '/pots', { name: 'Nook tips', distribution: 'points', source_ids: [], from_week: t7 }))
  const onRow = (await potRows(nook.id)).find(c => c.from_week === t7)
  assert.equal(onRow.value, true)
  const onWords = `Switching Nook tips on from ${wc(t7)} can't be removed. To undo it, open Nook tips in Tip pots, tap Delete tip pot and switch it off from ${wc(t7)}. ${onDelete('Nook tips')}`
  assert.equal((await ok(owner.delete(`${R}/rule-changes/${onRow.id}?dry_run=true`))).blocked, onWords)
  const onRefused = await status(owner.delete(`${R}/rule-changes/${onRow.id}`))
  assert.deepEqual([onRefused.code, onRefused.body.error], [422, onWords])
  assert.equal((await potRows(nook.id)).length, 2, 'its Off before it and its On stay')
  const nookDry = await ok(owner.delete(`${R}/pots/${nook.id}?from_week=${t7}&dry_run=true`))
  assert.deepEqual([nookDry.action, nookDry.used], ['switch_off', 'none'], 'from last week: switched off, never deleted')
  assert.equal((await ok(owner.delete(`${R}/pots/${nook.id}?dry_run=true`))).action, 'delete', 'from this week the panel offers Yes, delete')
  assert.equal((await owner.delete(`${R}/pots/${nook.id}?from_week=${t7}`)).status, 204)
  const nookNow = (await setup()).pots.find(p => p.id === nook.id)
  assert.equal(nookNow?.is_active, false, 'kept, off as before its On')
  assert.deepEqual((await potRows(nook.id)).filter(c => c.value === true), [], 'on in no week')

  // Migration 343 dropped the switch-off's record of its sources.
  assert.equal(await count('information_schema.columns', sql`table_name = 'rota_rule_changes' AND column_name = 'took'`), 0)
})

test('a pot with later On and Off rows: the words make each later one again; a source\'s no-pot row another pot\'s bin wrote; shares typed by hand in a week the bin reaches are cleared and typed again where the pot is on again; an On undone takes a later Off\'s no-pot rows with it', async () => {
  const C = `/api/venues/${V}/cash-recon`
  const t7 = addDays(thisWeek, -7)
  const t14 = addDays(thisWeek, -14)
  const srcRows = async id => (await setup()).changes.filter(c => c.rule === 'source.pot' && c.source_id === id).map(c => [c.from_week, c.value])
  const potRows = async id => (await setup()).changes.filter(c => c.rule === 'pot.active' && c.pot_id === id)
  const potWeeks = async id => (await potRows(id)).map(c => [c.from_week, c.value])
  const sourceNow = async id => (await ok(owner.get(R + '/sc-sources'))).find(s => s.id === id).tip_pot_id
  const blockedOf = async id => (await ok(owner.delete(`${R}/rule-changes/${id}?dry_run=true`))).blocked
  const rowAt = async (rule, key, id, week) => (await setup()).changes.find(c => c.rule === rule && c[key] === id && c.from_week === week)
  const addSc = async (day, source, amount) => {
    const had = await ok(owner.get(`${C}/daily/${day}`))
    const sc = (had?.sc_entries ?? []).map(e => ({ source_id: e.source_id, amount: Number(e.amount) }))
    await ok(owner.put(`${C}/daily/${day}`, { sc: [...sc, { source_id: source.id, amount }] }), 'sc ' + day)
  }

  // (a) Two pots: Card32 feeds Patio32, and Quay32 from last week. Patio32 is
  // binned this week (Card32 is in Quay32 then); Quay32 is binned from last
  // week, which sends Card32 back to Patio32, off this week, so no pot from
  // this week. That no-pot row is refused while Patio32 is off; as the words
  // say, Patio32 on again from this week, then the Remove, puts it back.
  const card = await ok(owner.post(`${C}/config/sc-sources`, { name: 'Card32', type: 'tips' }))
  const patio = await ok(owner.post(R + '/pots', { name: 'Patio32', distribution: 'points', source_ids: [card.id], from_week: 'start' }))
  const quay = await ok(owner.post(R + '/pots', { name: 'Quay32', distribution: 'points', from_week: 'start' }))
  await ok(owner.patch(`${R}/pots/${quay.id}`, { source_ids: [card.id], from_week: t7 }))
  assert.equal((await owner.delete(`${R}/pots/${patio.id}`)).status, 204)
  assert.equal((await owner.delete(`${R}/pots/${quay.id}?from_week=${t7}`)).status, 204)
  assert.deepEqual(await srcRows(card.id), [[thisWeek, null], ['-infinity', patio.id]])
  const stuck = await rowAt('source.pot', 'source_id', card.id, thisWeek)
  assert.equal(await blockedOf(stuck.id), `Card32 (Ware) stays in no pot while Patio32 is off from ${wc(thisWeek)}. To put it back, switch Patio32 on again from ${wc(thisWeek)} in Tip pots, then remove this change.`)
  await ok(owner.patch(`${R}/pots/${patio.id}`, { is_active: true }))
  await ok(owner.delete(`${R}/rule-changes/${stuck.id}`))
  assert.deepEqual([await potRows(patio.id), await srcRows(card.id), await sourceNow(card.id)], [[], [], patio.id])

  // (b) One pot with later rows: Card32b feeds Porch32 in every week.
  // Porch32 is binned from two weeks back, switched on again in its editor
  // from last week (its sources left alone), and binned this week. Each
  // row's words make every later row after the first again; Card32b's
  // no-pot row says to undo the switch-off first.
  const card2 = await ok(owner.post(`${C}/config/sc-sources`, { name: 'Card32b', type: 'tips' }))
  const porch = await ok(owner.post(R + '/pots', { name: 'Porch32', distribution: 'points', source_ids: [card2.id], from_week: 'start' }))
  assert.equal((await owner.delete(`${R}/pots/${porch.id}?from_week=${t14}`)).status, 204)
  await ok(owner.patch(`${R}/pots/${porch.id}`, { is_active: true, from_week: t7 }))
  assert.equal((await owner.delete(`${R}/pots/${porch.id}`)).status, 204)
  assert.deepEqual(await potWeeks(porch.id), [[thisWeek, false], [t7, true], [t14, false], ['-infinity', true]])
  assert.deepEqual(await srcRows(card2.id), [[t14, null], ['-infinity', porch.id]])
  const [off14, on7, off0] = await Promise.all([t14, t7, thisWeek].map(w => rowAt('pot.active', 'pot_id', porch.id, w)))
  assert.equal(await blockedOf(off14.id), `Switching Porch32 off from ${wc(t14)} can't be removed. To undo it, open Porch32 in Tip pots, tick On and its sources, and save from ${wc(t14)}. Then switch it off again from ${wc(thisWeek)} with Delete tip pot.`)
  assert.equal(await blockedOf(on7.id), `Switching Porch32 on from ${wc(t7)} can't be removed. To undo it, open Porch32 in Tip pots, tap Delete tip pot and switch it off from ${wc(t7)}. Then, in Rule changes, remove the "no pot" change from ${wc(thisWeek)} of each source Delete tip pot sends back to another pot, where it has one.`)
  assert.equal(await blockedOf(off0.id), `Switching Porch32 off from ${wc(thisWeek)} can't be removed. To undo it, open Porch32 in Tip pots, tick On and its sources, and save from ${wc(thisWeek)}.`)
  const stuck2 = await rowAt('source.pot', 'source_id', card2.id, t14)
  assert.equal(await blockedOf(stuck2.id), `Card32b (Ware) stays in no pot while Porch32 is off from ${wc(t14)}. To put it back, undo that switch-off first (the line under it in Rule changes says how), then remove this change.`)
  // The Off of two weeks back undone as its words say: On with Card32b
  // ticked from then (which replaces the later On and Off), then off again
  // this week. Porch32 is off this week as before, and on with Card32b in
  // every week before it.
  await ok(owner.patch(`${R}/pots/${porch.id}`, { is_active: true, source_ids: [card2.id], from_week: t14 }))
  assert.deepEqual([await potRows(porch.id), await srcRows(card2.id)], [[], []], 'the later On and Off replaced')
  assert.equal((await owner.delete(`${R}/pots/${porch.id}`)).status, 204)
  assert.deepEqual([await potWeeks(porch.id), await srcRows(card2.id), await sourceNow(card2.id)],
    [[[thisWeek, false], ['-infinity', true]], [[thisWeek, null], ['-infinity', porch.id]], null])

  // (c) A pot shared by hand: Snug card feeds Snug tips in every week. The
  // bin switches Snug tips off from two weeks back; its editor switches it on
  // again this week with Snug card ticked, which has £30 this week, and
  // Ben's share is typed by hand. Snug tips is on this week, so its
  // switch-off's words start with the bin from two weeks back, and the bin
  // refuses while a share is typed in a week it takes Snug card's money out
  // of: the share is cleared, the steps followed, and the share typed again.
  const snugCard = await ok(owner.post(`${C}/config/sc-sources`, { name: 'Snug card', type: 'tips' }))
  const snug = await ok(owner.post(R + '/pots', { name: 'Snug tips', distribution: 'manual', payout_method: 'bank', payout_to: 'people', source_ids: [snugCard.id], from_week: 'start' }))
  assert.equal((await owner.delete(`${R}/pots/${snug.id}?from_week=${t14}`)).status, 204)
  await ok(owner.patch(`${R}/pots/${snug.id}`, { is_active: true, source_ids: [snugCard.id] }), 'Snug tips on again this week')
  await addSc(thisWeek, snugCard, 30)
  const typeShare = amount => ok(owner.put(`${R}/venues/${V}/weeks/${thisWeek}/pots/${snug.id}/manual`,
    { amounts: amount ? [{ staff_id: seed.staff.ben.id, amount }] : [] }), 'Ben by hand: ' + amount)
  await typeShare(30)
  const snugOff = await rowAt('pot.active', 'pot_id', snug.id, t14)
  assert.equal(await blockedOf(snugOff.id), `Switching Snug tips off from ${wc(t14)} can't be removed. To undo it, open Snug tips in Tip pots, tap Delete tip pot and switch it off from ${wc(t14)}, as it is on this week. Then open it again, tick On and its sources, and save from ${wc(t14)}.`)
  const typedWords = `Snug tips has shares typed by hand in ${wc(thisWeek)} at Ware. Clear those shares on the Rota page first, then switch it off.`
  const binRefused = await status(owner.delete(`${R}/pots/${snug.id}?from_week=${t14}`))
  assert.deepEqual([binRefused.code, binRefused.body.error], [422, typedWords])
  await typeShare(0)
  assert.equal((await owner.delete(`${R}/pots/${snug.id}?from_week=${t14}`)).status, 204)
  await ok(owner.patch(`${R}/pots/${snug.id}`, { is_active: true, source_ids: [snugCard.id], from_week: t14 }))
  await typeShare(30)
  assert.deepEqual([await potRows(snug.id), await srcRows(snugCard.id), await sourceNow(snugCard.id)], [[], [], snug.id], 'on and fed in every week')
  const snugWeek = await payOf(thisWeek)
  assert.equal(potOf(snugWeek, 'Snug tips').sources_total, 30)
  assert.equal(await count('rota_week_pot_manual', sql`pot_id = ${snug.id} AND week_start = ${thisWeek}::date AND amount = 30`), 1, 'the share typed again')

  // (d) An On undone on a pot shared by hand: Den card feeds Den tips in
  // every week; the bin switches Den tips off from two weeks back, and its
  // editor switches it on again from last week with Den card ticked. Last
  // week has £30 of Den card and Ben's share typed by hand. Undoing that On
  // is the bin from last week, which refuses for the typed share; its other
  // way out (switching off from this week) wouldn't undo the On, so the
  // share is cleared and the bin run. Den tips is then off last week with
  // nothing in it, so the share isn't typed again.
  const denCard = await ok(owner.post(`${C}/config/sc-sources`, { name: 'Den card', type: 'tips' }))
  const den = await ok(owner.post(R + '/pots', { name: 'Den tips', distribution: 'manual', payout_method: 'bank', payout_to: 'people', source_ids: [denCard.id], from_week: 'start' }))
  assert.equal((await owner.delete(`${R}/pots/${den.id}?from_week=${t14}`)).status, 204)
  await ok(owner.patch(`${R}/pots/${den.id}`, { is_active: true, source_ids: [denCard.id], from_week: t7 }), 'Den tips on again from last week')
  await addSc(t7, denCard, 30)
  const denShare = amount => ok(owner.put(`${R}/venues/${V}/weeks/${t7}/pots/${den.id}/manual`,
    { amounts: amount ? [{ staff_id: seed.staff.ben.id, amount }] : [] }), 'Ben by hand last week: ' + amount)
  await denShare(30)
  const denOn = await rowAt('pot.active', 'pot_id', den.id, t7)
  assert.equal(await blockedOf(denOn.id), `Switching Den tips on from ${wc(t7)} can't be removed. To undo it, open Den tips in Tip pots, tap Delete tip pot and switch it off from ${wc(t7)}. ${onDelete('Den tips')}`)
  const denRefused = await status(owner.delete(`${R}/pots/${den.id}?from_week=${t7}`))
  assert.deepEqual([denRefused.code, denRefused.body.error],
    [422, `Den tips has shares typed by hand in ${wc(t7)} at Ware. Switch it off from ${wc(thisWeek)} or later, or clear those shares on the Rota page first.`])
  await denShare(0)
  assert.equal((await owner.delete(`${R}/pots/${den.id}?from_week=${t7}`)).status, 204)
  assert.deepEqual([await potWeeks(den.id), await srcRows(denCard.id)], [[[t14, false], ['-infinity', true]], [[t14, null], ['-infinity', den.id]]])
  assert.equal(potOf(await payOf(t7), 'Den tips'), undefined, 'off last week with nothing in it: no share to type again')

  // (e) An On with a later Off: Attic card feeds Floor tips in every week;
  // Attic tips is made from two weeks back with Attic card ticked, and the
  // bin switches it off from last week, which leaves Attic card in no pot
  // from then. The On's words: the bin from two weeks back, which sends
  // Attic card back to Floor tips but leaves the Off's "no pot" change from
  // last week, then that change removed. Attic card is then in Floor tips in
  // every week, as before Attic tips was made.
  const { floor } = seed.pot
  const atticCard = await ok(owner.post(`${C}/config/sc-sources`, { name: 'Attic card', type: 'tips' }))
  const onFloor = (await ok(owner.get(R + '/sc-sources'))).filter(x => x.tip_pot_id === floor.id).map(x => x.id)
  await ok(owner.patch(`${R}/pots/${floor.id}`, { source_ids: [...onFloor, atticCard.id], from_week: 'start' }), 'Attic card to Floor tips')
  for (const [day, amount] of [[t14, 9], [t7, 7], [thisWeek, 4]]) await addSc(day, atticCard, amount)
  const attic = await ok(owner.post(R + '/pots', { name: 'Attic tips', distribution: 'points', source_ids: [atticCard.id], from_week: t14 }))
  assert.equal((await owner.delete(`${R}/pots/${attic.id}?from_week=${t7}`)).status, 204)
  assert.deepEqual([await potWeeks(attic.id), await srcRows(atticCard.id)],
    [[[t7, false], [t14, true], ['-infinity', false]], [[t7, null], [t14, attic.id], ['-infinity', floor.id]]])
  const atticOn = await rowAt('pot.active', 'pot_id', attic.id, t14)
  assert.equal(await blockedOf(atticOn.id), `Switching Attic tips on from ${wc(t14)} can't be removed. To undo it, open Attic tips in Tip pots, tap Delete tip pot and switch it off from ${wc(t14)}. Then, in Rule changes, remove the "no pot" change from ${wc(t7)} of each source Delete tip pot sends back to another pot, where it has one.`)
  const atticDry = await ok(owner.delete(`${R}/pots/${attic.id}?from_week=${t14}&dry_run=true`))
  assert.deepEqual(atticDry.changes.filter(c => c.rule === 'source.pot').map(c => [c.subj.source_id, c.from, c.to, c.none_from ?? null]),
    [[atticCard.id, attic.id, floor.id, null]], 'the bin says Attic card goes back to Floor tips')
  assert.equal((await owner.delete(`${R}/pots/${attic.id}?from_week=${t14}`)).status, 204)
  assert.deepEqual([await potWeeks(attic.id), await srcRows(atticCard.id)], [[], [[t7, null], ['-infinity', floor.id]]], 'the Off\'s no pot stays')
  const atticLeft = await rowAt('source.pot', 'source_id', atticCard.id, t7)
  assert.equal(await blockedOf(atticLeft.id), null)
  await ok(owner.delete(`${R}/rule-changes/${atticLeft.id}`))
  assert.deepEqual([await srcRows(atticCard.id), await sourceNow(atticCard.id)], [[], floor.id], 'in Floor tips in every week')
  const inFloor = async week => (potOf(await payOf(week), 'Floor tips')?.sources ?? []).some(s => s.id === atticCard.id)
  assert.deepEqual([await inFloor(t14), await inFloor(t7), await inFloor(thisWeek)], [true, true, true])

  // (f) A pot made from a later week and switched off and on again since,
  // on this week, with a source that fed it before it was made and was left
  // in no pot by another pot's bin. The source's no-pot row names every
  // stretch the pot is on in, never "nothing to put it back into", and
  // following the words puts the source in it in exactly those weeks.
  const t21 = addDays(thisWeek, -21)
  const t28 = addDays(thisWeek, -28)
  const hall = await ok(owner.post(`${C}/config/sc-sources`, { name: 'Hall card', type: 'tips' }))
  for (const [day, amount] of [[t28, 5], [t21, 6], [t14, 7], [t7, 8], [thisWeek, 9]]) await addSc(day, hall, amount)
  const bar = await ok(owner.post(R + '/pots', { name: 'Bar32', distribution: 'points', from_week: t21 }))
  await ok(owner.patch(`${R}/pots/${bar.id}`, { source_ids: [hall.id], from_week: 'start' }), 'Hall card in Bar32 in every week')
  const gate = await ok(owner.post(R + '/pots', { name: 'Gate32', distribution: 'points', from_week: 'start' }))
  await ok(owner.patch(`${R}/pots/${gate.id}`, { source_ids: [hall.id], from_week: t28 }), 'Hall card to Gate32')
  assert.equal((await owner.delete(`${R}/pots/${gate.id}?from_week=${t28}`)).status, 204)
  assert.equal((await owner.delete(`${R}/pots/${bar.id}?from_week=${t14}`)).status, 204)
  await ok(owner.patch(`${R}/pots/${bar.id}`, { is_active: true, from_week: t7 }), 'Bar32 on again from last week')
  assert.deepEqual([await potWeeks(bar.id), await srcRows(hall.id)], [
    [[t7, true], [t14, false], [t21, true], ['-infinity', false]],
    [[t28, null], ['-infinity', bar.id]],
  ], 'Gate32\'s bin sent Hall card back to Bar32, off then, so no pot')
  const hallStuck = await rowAt('source.pot', 'source_id', hall.id, t28)
  assert.equal(await blockedOf(hallStuck.id), `Hall card (Ware) stays in no pot while Bar32 is off. Bar32 is on from ${wc(t21)} until ${wc(t14)} and from ${wc(t7)}: `
    + `to put it back in those weeks, open Bar32 in Tip pots, tick Hall card (Ware) and save from ${wc(t21)}, then untick it and save from ${wc(t14)}, `
    + `then tick it again and save from ${wc(t7)}.`)
  for (const [ids, week] of [[[hall.id], t21], [[], t14], [[hall.id], t7]]) {
    await ok(owner.patch(`${R}/pots/${bar.id}`, { source_ids: ids, from_week: week }), 'Bar32 sources from ' + week)
  }
  assert.deepEqual([await potWeeks(bar.id), await srcRows(hall.id)], [
    [[t7, true], [t14, false], [t21, true], ['-infinity', false]],
    [[t7, bar.id], [t14, null], [t21, bar.id], [t28, null], ['-infinity', bar.id]],
  ], 'the pot\'s On and Off as they were')
  const inBar = async week => (potOf(await payOf(week), 'Bar32')?.sources ?? []).some(x => x.id === hall.id)
  assert.deepEqual([await inBar(t28), await inBar(t21), await inBar(t14), await inBar(t7), await inBar(thisWeek)],
    [false, true, false, true, true], 'in Bar32 in exactly the weeks it is on')

  // (g) A pot never used: made for every week, switched off from two weeks
  // back and on again from last week in its editor, with a source ticked only
  // this week. Its switch-off's words start with the bin, as it is on this
  // week. Today's rows show it never used, but the bin deletes only from this
  // week: from two weeks back it switches it off, and following the words
  // (Yard card, ticked in only this week, by a second save from this week)
  // leaves it on in every week with Yard card in it this week, as before.
  const yard = await ok(owner.post(R + '/pots', { name: 'Yard32', distribution: 'points', from_week: 'start' }))
  await ok(owner.patch(`${R}/pots/${yard.id}`, { is_active: false, from_week: t14 }))
  await ok(owner.patch(`${R}/pots/${yard.id}`, { is_active: true, from_week: t7 }))
  const yardCard = await ok(owner.post(`${C}/config/sc-sources`, { name: 'Yard card', type: 'tips' }))
  await ok(owner.patch(`${R}/pots/${yard.id}`, { source_ids: [yardCard.id] }), 'Yard card ticked this week')
  assert.deepEqual(await potWeeks(yard.id), [[t7, true], [t14, false], ['-infinity', true]])
  const yardOff = await rowAt('pot.active', 'pot_id', yard.id, t14)
  const yardWords = await blockedOf(yardOff.id)
  assert.equal(yardWords, `Switching Yard32 off from ${wc(t14)} can't be removed. To undo it, open Yard32 in Tip pots, tap Delete tip pot and switch it off from ${wc(t14)}, as it is on this week. `
    + `Then open it again, tick On and its sources, and save from ${wc(t14)}.`)
  const yardDry = await ok(owner.delete(`${R}/pots/${yard.id}?from_week=${t14}&dry_run=true`))
  assert.deepEqual([yardDry.action, yardDry.used], ['switch_off', 'none'], 'from two weeks back: switched off, never deleted')
  assert.equal((await ok(owner.delete(`${R}/pots/${yard.id}?dry_run=true`))).action, 'delete', 'from this week it would be deleted')
  await followSteps(yard.id, yardWords, { [thisWeek]: [yardCard.id] }, [t28, t21, t14, t7, thisWeek])
  assert.deepEqual([await potWeeks(yard.id), (await setup()).pots.find(p => p.id === yard.id)?.is_active], [[], true], 'on in every week, as before its switch-off')
  assert.deepEqual([await srcRows(yardCard.id), await sourceNow(yardCard.id)], [[[thisWeek, yard.id], ['-infinity', null]], yard.id], 'Yard card in it this week only, as before')
})

test('a pot fed only by a source ticked into it from its switch-off\'s week looks never used by today\'s rows: the bin from that week still switches it off, and following the Off\'s words puts the source back in every week', async () => {
  const C = `/api/venues/${V}/cash-recon`
  const t7 = addDays(thisWeek, -7)
  const t14 = addDays(thisWeek, -14)
  const t21 = addDays(thisWeek, -21)
  const srcRows = async id => (await setup()).changes.filter(c => c.rule === 'source.pot' && c.source_id === id).map(c => [c.from_week, c.value])
  const potRows = async id => (await setup()).changes.filter(c => c.rule === 'pot.active' && c.pot_id === id)
  const potWeeks = async id => (await potRows(id)).map(c => [c.from_week, c.value])
  const bin = (id, week, dry) => owner.delete(`${R}/pots/${id}?from_week=${week}${dry ? '&dry_run=true' : ''}`)
  const addSc = async (day, source, amount) => {
    const had = await ok(owner.get(`${C}/daily/${day}`))
    const sc = (had?.sc_entries ?? []).map(e => ({ source_id: e.source_id, amount: Number(e.amount) }))
    await ok(owner.put(`${C}/daily/${day}`, { sc: [...sc, { source_id: source.id, amount }] }), 'sc ' + day)
  }
  // Which pot holds Loft card's money each week, and how much each holds.
  const weeks = [t21, t14, t7, thisWeek]
  const where = async () => Promise.all(weeks.map(async week => {
    const p = await payOf(week)
    const holder = p.pots.find(x => (x.sources ?? []).some(s => s.id === loft.id))
    return [week, holder?.name ?? null, potOf(p, 'Bar33')?.sources_total ?? 0, potOf(p, 'Fold33')?.sources_total ?? 0]
  }))

  // Loft card feeds Fold33 in every week; Bar33 is made from three weeks back
  // and Loft card is ticked into it from two weeks back.
  const loft = await ok(owner.post(`${C}/config/sc-sources`, { name: 'Loft card', type: 'tips' }))
  for (const [day, amount] of [[t21, 6], [t14, 7], [t7, 8], [thisWeek, 9]]) await addSc(day, loft, amount)
  const fold = await ok(owner.post(R + '/pots', { name: 'Fold33', distribution: 'points', source_ids: [loft.id], from_week: 'start' }))
  const bar = await ok(owner.post(R + '/pots', { name: 'Bar33', distribution: 'points', from_week: t21 }))
  await ok(owner.patch(`${R}/pots/${bar.id}`, { source_ids: [loft.id], from_week: t14 }), 'Loft card into Bar33 from two weeks back')
  const before = await where()
  assert.deepEqual(before.map(([week, holder]) => [week, holder]), [[t21, 'Fold33'], [t14, 'Bar33'], [t7, 'Bar33'], [thisWeek, 'Bar33']])

  // The bin switches Bar33 off from two weeks back (Loft card's row naming it
  // goes: back to Fold33), and its editor switches it on again from last week.
  assert.equal((await ok(bin(bar.id, t14, true))).action, 'switch_off')
  assert.equal((await bin(bar.id, t14)).status, 204)
  await ok(owner.patch(`${R}/pots/${bar.id}`, { is_active: true, from_week: t7 }), 'Bar33 on again from last week')
  assert.deepEqual([await potWeeks(bar.id), await srcRows(loft.id)], [[[t7, true], [t14, false], [t21, true], ['-infinity', false]], []])

  // The Off's words: Bar33 is on this week, so the bin first. Bar33 now holds
  // no money and no source names it before this week, so from this week the
  // bin would delete it; from two weeks back, the week the words name, it
  // switches it off (it deletes only from this week).
  const off = (await potRows(bar.id)).find(c => c.from_week === t14)
  const words = `Switching Bar33 off from ${wc(t14)} can't be removed. To undo it, open Bar33 in Tip pots, tap Delete tip pot and switch it off from ${wc(t14)}, as it is on this week. `
    + `Then open it again, tick On and its sources, and save from ${wc(t14)}.`
  assert.equal((await ok(owner.delete(`${R}/rule-changes/${off.id}?dry_run=true`))).blocked, words)
  const refused = await status(owner.delete(`${R}/rule-changes/${off.id}`))
  assert.deepEqual([refused.code, refused.body.error], [422, words])
  assert.equal((await ok(bin(bar.id, thisWeek, true))).action, 'delete', 'from this week the bin would delete it')
  const dry = await ok(bin(bar.id, t14, true))
  assert.deepEqual([dry.action, dry.used], ['switch_off', 'none'], 'from two weeks back it switches it off')

  // Following the words: the bin from two weeks back, then Bar33 opened
  // again, On and Loft card (ticked into it from that week) ticked, saved
  // from two weeks back.
  assert.equal((await bin(bar.id, t14)).status, 204)
  await ok(owner.patch(`${R}/pots/${bar.id}`, { is_active: true, source_ids: [loft.id], from_week: t14 }), 'Bar33 on with Loft card from two weeks back')
  assert.deepEqual([await potWeeks(bar.id), await srcRows(loft.id)], [[[t21, true], ['-infinity', false]], [[t14, bar.id], ['-infinity', fold.id]]])
  assert.deepEqual(await where(), before, 'Loft card in Bar33 in every week it was before the switch-off, with the same money')
  assert.equal((await setup()).pots.find(p => p.id === bar.id)?.is_active, true)
})

test('the Off\'s words followed as an operator would: a source ticked in later, one ticked back in by the later On, one ticked in this week, a pot switched off in its editor: every week as before the switch-off', async () => {
  const C = `/api/venues/${V}/cash-recon`
  const t7 = addDays(thisWeek, -7)
  const t14 = addDays(thisWeek, -14)
  const t21 = addDays(thisWeek, -21)
  const weeks = [t21, t14, t7, thisWeek]
  const potRows = async id => (await setup()).changes.filter(c => c.rule === 'pot.active' && c.pot_id === id)
  const addSc = async (day, source, amount) => {
    const had = await ok(owner.get(`${C}/daily/${day}`))
    const sc = (had?.sc_entries ?? []).map(e => ({ source_id: e.source_id, amount: Number(e.amount) }))
    await ok(owner.put(`${C}/daily/${day}`, { sc: [...sc, { source_id: source.id, amount }] }), 'sc ' + day)
  }
  // A source with money in each of the four weeks.
  const source = async name => {
    const s = await ok(owner.post(`${C}/config/sc-sources`, { name, type: 'tips' }))
    for (const [day, amount] of [[t21, 6], [t14, 7], [t7, 8], [thisWeek, 9]]) await addSc(day, s, amount)
    return s
  }
  // The Off's words, from its Remove's dry run.
  const offWords = async (potId, week) => {
    const off = (await potRows(potId)).find(c => c.from_week === week && c.value === false)
    return (await ok(owner.delete(`${R}/rule-changes/${off.id}?dry_run=true`))).blocked
  }
  const head = (name, week) => `Switching ${name} off from ${wc(week)} can't be removed. To undo it, open ${name} in Tip pots, tap Delete tip pot and switch it off from ${wc(week)}, as it is on this week. `
    + `Then open it again, tick On and its sources, and save from ${wc(week)}.`

  // S4: Hall card feeds Fold in every week; Bar, made three weeks back, has
  // Hall card ticked in from last week only. The bin switches Bar off from
  // two weeks back (Hall card back in Fold), and its editor on again from
  // last week. The words: the bin from two weeks back, then On from then;
  // Hall card was ticked in only in a later week, so a second save ticks it
  // from last week.
  {
    const hall = await source('S4 hall')
    const fold = await ok(owner.post(R + '/pots', { name: 'S4 Fold', distribution: 'points', source_ids: [hall.id], from_week: 'start' }))
    const bar = await ok(owner.post(R + '/pots', { name: 'S4 Bar', distribution: 'points', from_week: t21 }))
    await potEditor(bar.id, { tick: [hall.id] }, t7)
    const before = await potWeeksState(weeks, [hall], [bar, fold])
    assert.deepEqual(before.map(r => r.slice(0, 2)), [[t21, 'S4 Fold'], [t14, 'S4 Fold'], [t7, 'S4 Bar'], [thisWeek, 'S4 Bar']])
    assert.equal((await owner.delete(`${R}/pots/${bar.id}?from_week=${t14}`)).status, 204)
    await potEditor(bar.id, { on: true }, t7)
    const words = await offWords(bar.id, t14)
    assert.equal(words, head('S4 Bar', t14))
    await followSteps(bar.id, words, { [t7]: [hall.id] }, weeks)
    assert.deepEqual(await potWeeksState(weeks, [hall], [bar, fold]), before, 'S4: every week as before the switch-off')
  }

  // S5: Hall card ticked into Bar from two weeks back; the bin switches Bar
  // off from then (Hall card back in Fold), and its editor on again this week
  // with Hall card ticked. The bin from two weeks back takes that tick out
  // again; the save from then ticks Hall card, ticked into it from that week.
  {
    const hall = await source('S5 hall')
    const fold = await ok(owner.post(R + '/pots', { name: 'S5 Fold', distribution: 'points', source_ids: [hall.id], from_week: 'start' }))
    const bar = await ok(owner.post(R + '/pots', { name: 'S5 Bar', distribution: 'points', from_week: t21 }))
    await potEditor(bar.id, { tick: [hall.id] }, t14)
    const before = await potWeeksState(weeks, [hall], [bar, fold])
    assert.deepEqual(before.map(r => r.slice(0, 2)), [[t21, 'S5 Fold'], [t14, 'S5 Bar'], [t7, 'S5 Bar'], [thisWeek, 'S5 Bar']])
    assert.equal((await owner.delete(`${R}/pots/${bar.id}?from_week=${t14}`)).status, 204)
    await potEditor(bar.id, { on: true, tick: [hall.id] }, thisWeek)
    const words = await offWords(bar.id, t14)
    assert.equal(words, head('S5 Bar', t14))
    await followSteps(bar.id, words, { [t14]: [hall.id] }, weeks)
    assert.deepEqual(await potWeeksState(weeks, [hall], [bar, fold]), before, 'S5: every week as before the switch-off')
  }

  // S5b: as S5, but Bar on again from last week without Hall card, which is
  // ticked this week by a save of its own.
  {
    const hall = await source('S5b hall')
    const fold = await ok(owner.post(R + '/pots', { name: 'S5b Fold', distribution: 'points', source_ids: [hall.id], from_week: 'start' }))
    const bar = await ok(owner.post(R + '/pots', { name: 'S5b Bar', distribution: 'points', from_week: t21 }))
    await potEditor(bar.id, { tick: [hall.id] }, t14)
    const before = await potWeeksState(weeks, [hall], [bar, fold])
    assert.equal((await owner.delete(`${R}/pots/${bar.id}?from_week=${t14}`)).status, 204)
    await potEditor(bar.id, { on: true }, t7)
    await potEditor(bar.id, { tick: [hall.id] }, thisWeek)
    const words = await offWords(bar.id, t14)
    assert.equal(words, head('S5b Bar', t14))
    await followSteps(bar.id, words, { [t14]: [hall.id] }, weeks)
    assert.deepEqual(await potWeeksState(weeks, [hall], [bar, fold]), before, 'S5b: every week as before the switch-off')
  }

  // S6: Bar is on in every week with Yard card ticked this week only, then
  // switched off from two weeks back in its editor (which leaves its
  // sources alone) and on again from last week. The bin from two weeks back
  // takes Yard card out; a second save ticks it again from this week.
  {
    const yard = await source('S6 yard')
    const bar = await ok(owner.post(R + '/pots', { name: 'S6 Bar', distribution: 'points', from_week: 'start' }))
    await potEditor(bar.id, { tick: [yard.id] }, thisWeek)
    const before = await potWeeksState(weeks, [yard], [bar])
    assert.deepEqual(before, [[t21, null, true], [t14, null, true], [t7, null, true], [thisWeek, 'S6 Bar', true]])
    await potEditor(bar.id, { on: false }, t14)
    await potEditor(bar.id, { on: true }, t7)
    const words = await offWords(bar.id, t14)
    assert.equal(words, head('S6 Bar', t14))
    await followSteps(bar.id, words, { [thisWeek]: [yard.id] }, weeks)
    assert.deepEqual(await potWeeksState(weeks, [yard], [bar]), before, 'S6: every week as before the switch-off')
  }
})

test('the bin deletes a pot never used only from this week; from an earlier week it switches it off', async () => {
  const t7 = addDays(thisWeek, -7)
  const t14 = addDays(thisWeek, -14)
  const potRows = async id => (await setup()).changes.filter(c => c.rule === 'pot.active' && c.pot_id === id)
  const spare = await ok(owner.post(R + '/pots', { name: 'Spare34', distribution: 'points', from_week: t14 }))
  // From an earlier week: a switch-off from then, which finds neither money
  // nor a source (used 'none'), and writes its Off.
  const early = await ok(owner.delete(`${R}/pots/${spare.id}?from_week=${t7}&dry_run=true`))
  assert.deepEqual([early.action, early.used, early.blocked, early.changes.map(c => [c.rule, c.from, c.to])],
    ['switch_off', 'none', null, [['pot.active', true, false]]])
  // From this week, named or not: a delete.
  for (const q of ['', `from_week=${thisWeek}&`]) {
    assert.deepEqual(await ok(owner.delete(`${R}/pots/${spare.id}?${q}dry_run=true`)), { action: 'delete', changes: [], every_week: false }, q || 'no week')
  }
  assert.equal((await owner.delete(`${R}/pots/${spare.id}?from_week=${t7}`)).status, 204)
  assert.deepEqual((await potRows(spare.id)).map(c => [c.from_week, c.value]), [[t7, false], [t14, true], ['-infinity', false]], 'switched off from last week, kept')
  // Still never used: from this week the bin deletes it, with its rows.
  assert.equal((await ok(owner.delete(`${R}/pots/${spare.id}?dry_run=true`))).action, 'delete')
  assert.equal((await owner.delete(`${R}/pots/${spare.id}?from_week=${thisWeek}`)).status, 204)
  assert.equal(await count('tip_pots', sql`id = ${spare.id}`), 0)
  assert.equal(await count('rota_rule_changes', sql`pot_id = ${spare.id}`), 0)
})
