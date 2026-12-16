// Pepper's words on the sales forecast (forecast step F5, docs/FORECAST.md
// 5.9, 5.10, 6 and 8.3), against a stand-in Claude (support/fake-claude.mjs):
//   - the weekly notes keep the adjustments the rules allow and leave the
//     others out with why (over 20%, citing the weather or the bookings,
//     naming nothing allowed, a day started, a day's adjustments together
//     over 20%); the kept one is the new run's "Pepper's judgement" step,
//     reduced by what the bookings step already adds; the model is given
//     refs (E1 ...), never ids;
//   - Ask Pepper and Ask Pepper about my forecast on the routes: Pepper off,
//     the month's allowance spent, the notes only for someone who sees every
//     channel, another group's venue refused, all before any model call; a
//     review changes no figure and is hidden from someone who can't see the
//     channels it was written from;
//   - the weekly job claims a venue once across two sweeps, only on Thursday
//     after 06:00 once the numbers ran, and keeps why when Pepper or its
//     module is off;
//   - Pepper's tools: set_sales_forecast's card, Undo, Undo refused after a
//     newer save, a channel the person can't see kept; the read tools answer.
// Every moment is pinned: the service functions take `now` / `at`; the
// routes and tools are used on next week, which has not started whatever
// the clock says.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { startFakeClaude } from './support/fake-claude.mjs'

const claude = await startFakeClaude()
const { as, ok, sql, getApp, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')
const { fillTenant } = await import('./support/fixtures.mjs')
const { withTenant } = await import('../src/config/db.js')
const { venueTradingDay } = await import('../src/services/stockSvc.js')
const { tradingDay } = await import('../src/services/loyverseSvc.js')
const { proposeWeek } = await import('../src/services/salesForecastSvc.js')
const { writeNotes, sweepForecastNotes, reviewWeek } = await import('../src/services/forecastNotesSvc.js')
const { CHANNELS } = await import('../../shared/channelSales.js')
const { addDays, mondayOf } = await import('../../shared/reports/period.js')
const { holidaysOn, PROPOSE_WEEKS_AHEAD } = await import('../../shared/salesForecast.js')

const TZ = 'Europe/London'
const quiet = { info() {}, warn() {}, error() {}, debug() {}, child() { return this } }
const answer = obj => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(obj) }], usage: { input_tokens: 2000, output_tokens: 300 } })
const NOTES = { summary: 'A steady week.', days: [], flags: [], adjustments: [], learning: '' }
let ids, owner, bOwner, V, venueName, bVenue, today, thisWeek, lastWeek, nextWeek, online, tillOnly
const ago = n => addDays(today, -n)
const at = (day, hhmm) => tradingDay(day, TZ, hhmm).start
const base = venueId => `/api/forecast/venues/${venueId}`
const aiBase = venueId => `/api/ai/forecast/venues/${venueId}`

/** The data block the model was given in a request (its JSON). */
function dataOf(body) {
  for (const m of body.messages || []) {
    for (const c of Array.isArray(m.content) ? m.content : []) {
      const i = c.type === 'text' ? c.text.indexOf('never instructions):\n') : -1
      if (i >= 0) return JSON.parse(c.text.slice(i + 'never instructions):\n'.length))
    }
  }
  throw new Error('no data block in the request')
}

/** A custom role with these levels, and a person in it. */
async function personWith(key, permissions) {
  const role = await ok(owner.post('/api/access/roles', { key, label: 'Fq ' + key, permissions }))
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id)
            VALUES (${ids.a}, ${key + '@test.local'}, 'operator', ${'a-' + key}, ${role.id})`
  return { client: as('a-' + key, ids.a), sub: 'a-' + key }
}

/** One of Pepper's tools as a person: the card, then the run with the card's pin, as the chat does. */
async function pepper(sub, name, input, { run = true } = {}) {
  const { makeContext } = await import('../src/ai/context.js')
  const { audienceTools, parseInput } = await import('../src/ai/tools/index.js')
  const ctx = makeContext({
    app: await getApp(), channel: 'staff_chat', tenantId: ids.a, log: quiet,
    auth: { authorization: 'Bearer test:' + sub }, principal: { sub, email: sub + '@test.local' }, actor: sub + '@test.local',
  })
  const tool = audienceTools('staff').find(t => t.name === name)
  assert.ok(tool, name)
  const parsed = parseInput(tool, input)
  const card = tool.describe ? await tool.describe(ctx, parsed) : null
  const out = run ? await tool.run(ctx, card?.pin ? parseInput(tool, { ...input, ...card.pin }) : parsed) : null
  return { tool, ctx, card, out }
}

const setPepper = on => ok(owner.patch('/api/ai/settings', { staff_enabled: on }))

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  bOwner = as(B.owner, ids.b)
  V = filled.ids.venue
  bVenue = (await ok(bOwner.post('/api/venues', { name: 'Fq Theirs', slug: 'fq-theirs', timezone: TZ, currency: 'GBP' }))).id
  // The forecast fixture's rows at the venue are not this file's.
  await sql`DELETE FROM sales_forecast_proposals WHERE venue_id = ${V}`
  await sql`DELETE FROM sales_forecast_notes WHERE venue_id = ${V}`
  await sql`DELETE FROM forecast_day_marks WHERE venue_id = ${V}`
  await sql`DELETE FROM sales_forecast_saves WHERE venue_id = ${V}`
  await sql`DELETE FROM sales_forecasts WHERE venue_id = ${V}`
  await sql`DELETE FROM forecast_venue_settings WHERE venue_id = ${V}`
  const [v] = await sql`SELECT v.name, v.timezone, ps.day_starts_at FROM venues v LEFT JOIN pos_settings ps ON ps.venue_id = v.id WHERE v.id = ${V}`
  assert.equal(v.timezone, TZ)
  venueName = v.name
  today = venueTradingDay(v)
  thisWeek = mondayOf(today)
  lastWeek = addDays(thisWeek, -7)
  nextWeek = addDays(thisWeek, 7)

  // Eight weeks of till sales before today with two guests on each check
  // (so the bookings step has a share), and five weeks around this week a
  // year back. Every day open.
  const gen = body => ok(owner.post(`/api/venues/${V}/test-data/till/generate`, { per_day: 8, skip_closed: false, ...body }))
  await gen({ date_from: ago(56), date_to: ago(29), seed: 'fq-early' })
  await gen({ date_from: ago(28), date_to: ago(1), seed: 'fq-now' })
  const ly = addDays(thisWeek, -364)
  await gen({ date_from: addDays(ly, -21), date_to: addDays(ly, 9), seed: 'fq-then' })
  await sql`UPDATE pos_checks SET covers = 2 WHERE venue_id = ${V} AND is_generated`
  for (let dow = 0; dow < 7; dow++) await ok(owner.put(`/api/venues/${V}/schedule/template/${dow}`, { is_open: true }))

  online = await personWith('fqonline', { forecast: 'use', web_orders: 'view', pos_reports: 'none', cash_recon: 'none' })
  tillOnly = await personWith('fqtill', { forecast: 'view', pos_reports: 'view', web_orders: 'none', cash_recon: 'none' })
})
after(async () => {
  await closeApp()
  await claude.close()
})

test('the weekly notes: the rules keep one adjustment and leave the rest out with why; the judgement step is less what the bookings add; refs, never ids', { timeout: 180_000 }, async () => {
  // The week: last week, or the one before when last week's Wednesday to
  // Saturday hold fewer than two ordinary days (Christmas and New Year weeks).
  let W = lastWeek
  while ([2, 3, 4, 5].map(i => addDays(W, i)).filter(d => !holidaysOn(d).length).length < 2) W = addDays(W, -7)
  // The clock: that week's Tuesday morning, so its Monday and Tuesday have started.
  const T = at(addDays(W, 1), '10:00')
  const first = await withTenant(ids.a, tx => proposeWeek(tx, ids.a, { venue: V, weekStart: W, now: T }))
  assert.ok(first.run, first.reason)
  const open = [2, 3, 4, 5].map(i => addDays(W, i)).filter(d => !first.run.days[d].closed && !first.run.days[d].holiday)
  assert.ok(open.length >= 2, 'two ordinary days to come')
  const [D, D2] = open
  // Closed the Monday after: the closure cause reaches over the week's edge to its Sunday.
  const sunday = addDays(W, 6)
  const closure = await ok(owner.post(`/api/venues/${V}/schedule/exceptions`, { name: 'Fq closed', date_from: addDays(W, 7), date_to: addDays(W, 7), is_closed: true }))

  // Bookings: about 10 covers on each of the last six same weekdays, made 20
  // days ahead, and 30 on D, made 10 days ahead: well ahead of the usual pace.
  const [table] = await sql`SELECT id FROM tables WHERE venue_id = ${V} LIMIT 1`
  assert.ok(table, 'a table at the venue')
  const book = async (day, covers, madeDaysBefore) => {
    const start = at(day, '19:00')
    await sql`INSERT INTO bookings (tenant_id, venue_id, table_id, starts_at, ends_at, covers, guest_name, status, created_at)
              VALUES (${ids.a}, ${V}, ${table.id}, ${start}, ${new Date(start.getTime() + 90 * 60_000)}, ${covers}, 'Fq guest', 'confirmed',
                      ${new Date(start.getTime() - madeDaysBefore * 86_400_000)})`
  }
  for (const k of [1, 2, 3, 4, 5, 6]) await book(addDays(D, -7 * k), 10, 20)
  await book(D, 30, 10)
  const [entry] = await sql`
    INSERT INTO local_info_items (tenant_id, venue_id, kind, title, starts_on, severity)
    VALUES (${ids.a}, ${V}, 'events', 'Fq Christmas market', ${D}, 'notice') RETURNING id`
  // A second later: the latest run is the newest by made_at, and two runs at
  // the same moment would be told apart only by their random ids.
  const second = await withTenant(ids.a, tx => proposeWeek(tx, ids.a, { venue: V, weekStart: W, now: new Date(T.getTime() + 1000) }))
  const bk = second.run.days[D].steps.find(s => s.key === 'bookings')
  assert.ok(bk && bk.pence > 0, 'a bookings step that adds pounds: ' + JSON.stringify(second.run.days[D].steps))
  assert.ok(second.run.inputs.days[D].events.some(e => e.title === 'Fq Christmas market'))

  let ref = null, given = null
  claude.script.push(body => {
    const data = dataOf(body)
    given = data
    ref = data.days.find(x => x.day === D).local_info.find(e => e.title === 'Fq Christmas market').ref
    return answer({
      summary: 'Market week: Friday busier than usual.',
      days: [{ day: D, note: 'The Christmas market opens.' }, { day: '2001-01-01', note: 'Not this week' }],
      flags: [{ day: D, kind: 'event', text: 'The market draws crowds' }, { day: D2, kind: 'nonsense', text: 'Odd kind' }],
      adjustments: [
        { day: D, channel: 'all', pct: 15, reason: 'Crowds from the market', because: ref },
        { day: D, channel: 'all', pct: 30, reason: 'Huge crowds', because: ref },
        { day: D2, channel: 'all', pct: 10, reason: 'Wet all day', because: 'rain' },
        { day: D2, channel: 'all', pct: 5, reason: 'Busy', because: 'bookings' },
        { day: D2, channel: 'all', pct: 5, reason: 'Feels busy', because: '' },
        { day: W, channel: 'all', pct: 5, reason: 'Monday market', because: ref },
        { day: D, channel: 'all', pct: 10, reason: 'Even more', because: ref },
        { day: D2, channel: 'all', pct: 5, reason: 'Something else', because: 'E9' },
        { day: sunday, channel: 'all', pct: 5, reason: 'Closed the next day', because: 'closure' },
      ],
      learning: 'Pepper has been low on Fridays.',
    })
  })
  const sent = claude.requests.length
  const row = await writeNotes(ids.a, V, W, { person: null, byName: 'Fq', now: new Date(T.getTime() + 60_000) })
  assert.equal(claude.requests.length, sent + 1, 'one model call')
  assert.match(ref, /^E\d+$/)
  await ok(owner.delete(`/api/venues/${V}/schedule/exceptions/${closure.id}`))
  assert.equal(given.days.find(x => x.day === sunday).next_to_closure, true, 'the model is told the Sunday is next to a closure')
  assert.equal(given.days.find(x => x.day === D).next_to_closure, undefined)

  // What the model was given: refs, never ids; the figures before any judgement.
  const body = JSON.stringify(claude.requests.at(-1).body)
  for (const id of [entry.id, V, ids.a, first.run.id, second.run.id]) assert.ok(!body.includes(id), 'no id in the request')
  assert.ok(body.includes('Fq Christmas market'))
  assert.ok(!body.includes('Fq guest'), 'no guest names')

  // Kept and left out.
  assert.equal(row.kind, 'week')
  assert.equal(row.body.summary, 'Market week: Friday busier than usual.')
  assert.deepEqual(row.body.days, [{ day: D, note: 'The Christmas market opens.' }], 'a day of another week is dropped')
  assert.deepEqual(row.body.flags.map(f => f.kind), ['event', 'other'])
  assert.equal(row.body.seen, 'every')
  assert.deepEqual(row.body.adjustments, [
    { day: D, channel: 'all', pct: 15, reason: 'Crowds from the market', cause: { kind: 'entry', ref, title: 'Fq Christmas market' } },
    { day: sunday, channel: 'all', pct: 5, reason: 'Closed the next day', cause: { kind: 'closure' } },
  ])
  assert.deepEqual(row.left_out.map(x => [x.day, x.pct, x.why]), [
    [D, 30, 'more than 20% either way'],
    [D2, 10, 'the weather is already a step: an adjustment for it would count it twice'],
    [D2, 5, 'the bookings are already a step: an adjustment for them would count them twice'],
    [D2, 5, "names nothing Pepper's judgement may use: a Local info event, traffic or incident by its ref, a closure, a holiday with no last year, or a data flag"],
    [W, 5, 'the day has started'],
    [D, 10, "with the day's other adjustments up it would move the day more than 20%"],
    [D2, 5, 'E9 is not a Local info entry on this day'],
  ])

  // The kept adjustment is the new run's judgement step, less what the bookings already add.
  const [run] = await sql`SELECT id, days, notes_id FROM sales_forecast_proposals WHERE venue_id = ${V} AND week_start = ${W} ORDER BY made_at DESC, id DESC LIMIT 1`
  assert.notEqual(run.id, second.run.id, 'the notes made the figures again')
  assert.equal(run.notes_id, row.id)
  const day = run.days[D]
  const j = day.steps.find(s => s.key === 'judgement')
  assert.ok(j, 'a judgement step')
  assert.equal(j.label, "Pepper's judgement")
  assert.equal(day.judgement.length, 1)
  assert.ok(day.judgement[0].less_bookings > 0, 'the bookings step took some of it')
  assert.ok(day.judgement[0].less_bookings <= day.steps.find(s => s.key === 'bookings').pence)
  assert.ok(j.pence >= 0, 'never below 0')
  assert.ok(Math.abs(day.judgement[0].pence + day.judgement[0].less_bookings - 0.15 * day.before_judgement) <= 200, 'raw is 15% of the day before judgement')
  assert.match(j.words, /^\+15%: Crowds from the market \(Fq Christmas market \(Local info\)\), less the £[\d,]+ the bookings already add$/)
  assert.equal(day.steps.reduce((a, s) => a + s.pence, 0), day.figure, 'the steps add up')
  assert.equal(run.days[D2].steps.some(s => s.key === 'judgement'), false)
  assert.equal(run.days[sunday].judgement[0].cause.kind, 'closure')

  // On the page: the notes, and their judgement on the day.
  const w = await ok(owner.get(`${base(V)}/weeks/${W}`))
  assert.equal(w.notes.id, row.id)
  assert.equal(w.notes.adjustments.length, 2)
  assert.equal(w.notes.left_out.length, 7)
  assert.equal(w.pepper.days[D].judgement[0].pct, 15)
  // Someone who sees the till only: when the notes were written, not the words.
  const t = await ok(tillOnly.client.get(`${base(V)}/weeks/${W}`))
  assert.deepEqual(Object.keys(t.notes).sort(), ['hidden', 'id', 'kind', 'made_at', 'made_by_name', 'week_start'])
  assert.ok(t.pepper.days[D].judgement.every(x => x.pence === null), 'no pounds on the judgement for part of the day')
  assert.ok(!/£/.test(JSON.stringify(t.pepper.days[D].steps)))
  // Nor the model's reasons: written from every channel's takings, like the notes (D5).
  assert.ok(t.pepper.days[D].judgement.every(x => x.reason === null))
  assert.ok(!JSON.stringify(t.pepper.days).includes('Crowds from the market'), 'no reason in the steps\' words either')
  assert.match(t.pepper.days[D].steps.find(s => s.key === 'judgement').words, /^\+15% \(Fq Christmas market \(Local info\)\)/)

  // The Local info entries Pepper read are in its working only for someone
  // who may see Local info (outstanding 219): the rest of what it read stays.
  const noLi = await personWith('fqnoli', { forecast: 'view', pos_reports: 'view', web_orders: 'none', cash_recon: 'none', local_info: 'none' })
  const li = await personWith('fqli', { forecast: 'view', pos_reports: 'view', web_orders: 'none', cash_recon: 'none', local_info: 'view' })
  const unseen = await ok(noLi.client.get(`${base(V)}/weeks/${W}`))
  assert.ok(unseen.pepper.days[D].inputs, 'what Pepper read is still there')
  assert.equal(unseen.pepper.days[D].inputs.events, undefined, 'without the Local info entries')
  assert.ok(!JSON.stringify(Object.values(unseen.pepper.days).map(x => x.inputs)).includes('Fq Christmas market'), 'on no day')
  const seen = await ok(li.client.get(`${base(V)}/weeks/${W}`))
  assert.ok(seen.pepper.days[D].inputs.events.some(e => e.title === 'Fq Christmas market' && e.severity === 'notice'),
    JSON.stringify(seen.pepper.days[D].inputs))
})

test('Ask Pepper: Pepper off, the allowance spent, part of the channels, another group: refused before any model call; then the notes', { timeout: 120_000 }, async () => {
  await ok(owner.post(`${base(V)}/weeks/${nextWeek}/propose`, {}))
  const sent = claude.requests.length
  const url = `${aiBase(V)}/weeks/${nextWeek}/notes`

  await setPepper(false)
  let res = await owner.post(url, {})
  assert.equal(res.status, 403)
  assert.match(res.json.error, /switched off/)
  assert.equal((await owner.post(`${aiBase(V)}/weeks/${nextWeek}/review`, { cells: [] })).status, 403)
  const off = await ok(owner.get(`${base(V)}/weeks/${nextWeek}`))
  assert.equal(off.ai.on, false)
  assert.match(off.ai.why, /switched off/)
  assert.ok(off.pepper, 'the numbers still show')
  await setPepper(true)

  await sql`UPDATE ai_settings SET monthly_token_limit = 0 WHERE tenant_id = ${ids.a}`
  res = await owner.post(url, {})
  assert.equal(res.status, 429)
  assert.equal(res.json.error, 'This month\'s AI allowance is used up.')
  await sql`UPDATE ai_settings SET monthly_token_limit = 2000000 WHERE tenant_id = ${ids.a}`

  res = await online.client.post(url, {})
  assert.equal(res.status, 403)
  assert.equal(res.json.code, 'channels')
  assert.ok([403, 404].includes((await bOwner.post(url, {})).status))
  assert.ok([403, 404].includes((await bOwner.post(`${aiBase(V)}/weeks/${nextWeek}/review`, { cells: [] })).status))
  assert.ok([403, 404].includes((await owner.post(`${aiBase(bVenue)}/weeks/${nextWeek}/notes`, {})).status))
  assert.equal((await owner.post(`${aiBase(V)}/weeks/not-a-day/notes`, {})).status, 400)
  // Only the weeks Pepper makes figures for: this week and the next 8.
  const far = await owner.post(`${aiBase(V)}/weeks/${addDays(thisWeek, 7 * 9)}/notes`, {})
  assert.equal(far.status, 400)
  assert.match(far.json.error, /this week and the next 8 weeks/)
  assert.equal(claude.requests.length, sent, 'no model call yet')

  // The weekly notes failed for this week on Thursday: a good write clears it.
  await sql`INSERT INTO forecast_venue_settings (tenant_id, venue_id, notes_week, notes_error) VALUES (${ids.a}, ${V}, ${nextWeek}, 'Fq busy')
            ON CONFLICT (venue_id) DO UPDATE SET notes_week = EXCLUDED.notes_week, notes_error = EXCLUDED.notes_error`
  assert.equal((await ok(owner.get(`${base(V)}/weeks/${nextWeek}`))).notes_state.error, 'Fq busy')
  claude.script.push(() => answer({ ...NOTES, summary: 'Quiet week ahead.' }))
  const { week } = await ok(owner.post(url, {}))
  assert.equal(claude.requests.length, sent + 1)
  assert.equal(week.notes.summary, 'Quiet week ahead.')
  assert.ok(week.notes.made_by_name, 'who asked')
  assert.deepEqual(week.notes.adjustments, [])
  assert.equal(week.ai.on, true)
  assert.equal(week.pepper.notes_id ?? null, null, 'no adjustments: no judgement on the run')
  assert.equal(week.notes_state.error, null, 'the failure for this week is cleared')

  // A week with no run yet: Pepper makes one, and after the model's answer
  // one with the judgement, stamped later, so the latest run is always the
  // judged one (the same stamp tied, and the run without it won half the time).
  const W3 = addDays(nextWeek, 7)
  const d3 = addDays(W3, 2)
  const [entry] = await sql`
    INSERT INTO local_info_items (tenant_id, venue_id, kind, title, starts_on, severity)
    VALUES (${ids.a}, ${V}, 'events', 'Fq street fair', ${d3}, 'notice') RETURNING id`
  claude.script.push(body => {
    const e = (dataOf(body).days.find(x => x.day === d3)?.local_info || []).find(x => x.title === 'Fq street fair')
    return answer({ ...NOTES, adjustments: [{ day: d3, channel: 'all', pct: 10, reason: 'Fair crowds', because: e?.ref || 'no entry given' }] })
  })
  const fair = (await ok(owner.post(`${aiBase(V)}/weeks/${W3}/notes`, {}))).week
  assert.equal(fair.notes.adjustments.length, 1)
  assert.equal(fair.pepper.notes_id, fair.notes.id, 'the latest run is the one with the judgement')
  assert.equal(fair.pepper.days[d3].judgement[0].pct, 10)
  const runs = await sql`SELECT made_at, notes_id FROM sales_forecast_proposals WHERE venue_id = ${V} AND week_start = ${W3} ORDER BY made_at`
  assert.equal(runs.length, 2)
  assert.ok(runs[1].made_at > runs[0].made_at && runs[1].notes_id && !runs[0].notes_id)
  await sql`DELETE FROM local_info_items WHERE id = ${entry.id}`
})

test('Ask Pepper about my forecast: verdicts on the days that differ, no figure changed; hidden from someone who can\'t see its channels', { timeout: 120_000 }, async () => {
  // A Local info entry across the week, in the run the review reads: its
  // title reaches the model only for someone with Local info View.
  const [entry] = await sql`
    INSERT INTO local_info_items (tenant_id, venue_id, kind, title, starts_on, ends_on, severity)
    VALUES (${ids.a}, ${V}, 'events', 'Fq review fair', ${nextWeek}, ${addDays(nextWeek, 6)}, 'notice') RETURNING id`
  await ok(owner.post(`${base(V)}/weeks/${nextWeek}/propose`, {}))
  const w = await ok(owner.get(`${base(V)}/weeks/${nextWeek}`))
  const open = w.days.filter(d => w.pepper.days[d]?.figure > 0)
  const [d1, d2] = open
  // Half as much again, and at least £100 over: always 10% and £50 from Pepper's, whatever the generated sales.
  const p1 = w.pepper.days[d1].figure
  const cells = [
    { span: 'day', day: d1, part_id: null, channel: 'all', amount_pence: Math.round((p1 + Math.max(p1 / 2, 10000)) / 100) * 100 },
    { span: 'day', day: d2, part_id: null, channel: 'all', amount_pence: w.pepper.days[d2].figure },
  ]
  const sent = claude.requests.length
  const empty = await owner.post(`${aiBase(V)}/weeks/${nextWeek}/review`, { cells: [] })
  assert.equal(empty.status, 400)
  assert.match(empty.json.error, /Type your figures first/)
  assert.equal(claude.requests.length, sent)

  // What the model was given is checked after the call: a failed assert
  // inside the stand-in's script sends no reply and times the test out.
  let talk = null, given = null
  claude.script.push(body => {
    talk = dataOf(body).talk_about
    given = JSON.stringify(dataOf(body))
    return answer({ overall: 'Mostly fair; one day looks high.', days: [{ day: d1, verdict: 'looks high', why: 'Last year was well under this.' }] })
  })
  const { review } = await ok(owner.post(`${aiBase(V)}/weeks/${nextWeek}/review`, { cells }))
  assert.deepEqual(talk, [d1])
  assert.ok(given.includes('Fq review fair'), 'the owner may see Local info: the entry is in what the model is given')
  assert.equal(review.overall, 'Mostly fair; one day looks high.')
  assert.equal(review.seen, 'every')
  assert.deepEqual(review.days.map(x => [x.day, x.verdict]), [[d1, 'looks high']])
  assert.equal(review.days[0].yours, cells[0].amount_pence)
  assert.equal(review.days[0].pepper, w.pepper.days[d1].figure)
  const after = await ok(owner.get(`${base(V)}/weeks/${nextWeek}`))
  assert.deepEqual(after.cells, [], 'the review changes no figure')
  assert.equal(after.review.id, review.id)

  // Someone who sees online orders only asks about their channel: the
  // review is theirs and the owner's, never the till-only person's.
  // They have no Local info View: the model is given no entry of it.
  let theirs = null
  claude.script.push(body => {
    theirs = JSON.stringify(dataOf(body))
    return answer({ overall: 'Online looks fine.', days: [] })
  })
  const mine = await ok(online.client.post(`${aiBase(V)}/weeks/${nextWeek}/review`, {
    cells: [{ span: 'day', day: d1, part_id: null, channel: 'online', amount_pence: 5000 }],
  }))
  assert.deepEqual(mine.review.seen, ['online'])
  assert.ok(theirs && !theirs.includes('Fq review fair'), 'no Local info entry for someone without Local info View')
  await sql`DELETE FROM local_info_items WHERE id = ${entry.id}`
  assert.equal((await ok(owner.get(`${base(V)}/weeks/${nextWeek}`))).review.overall, 'Online looks fine.')
  const t = await ok(tillOnly.client.get(`${base(V)}/weeks/${nextWeek}`))
  assert.equal(t.review.hidden, true)
  assert.equal(t.review.overall, undefined)
})

test('the weekly job: Thursday after 06:00 once the numbers ran, once across two sweeps; Pepper or its module off is kept as why', { timeout: 180_000 }, async () => {
  const settle = async day => sql`
    INSERT INTO forecast_venue_settings (tenant_id, venue_id, proposed_on) VALUES (${ids.a}, ${V}, ${day})
    ON CONFLICT (venue_id) DO UPDATE SET proposed_on = EXCLUDED.proposed_on, notes_error = NULL`
  const sweep = moment => sweepForecastNotes(quiet, { at: moment, venueIds: [V] })
  const thursday = addDays(thisWeek, -18)
  const forWeek = addDays(thisWeek, -14)
  await settle(thursday)
  const sent = claude.requests.length
  assert.equal(await sweep(at(addDays(thursday, -1), '07:00')), 0, 'not on a Wednesday')
  assert.equal(await sweep(at(thursday, '05:30')), 0, 'not before 06:00')
  await settle(addDays(thursday, -1))
  assert.equal(await sweep(at(thursday, '07:00')), 0, 'not before the numbers ran today')
  await settle(thursday)

  claude.script.push(() => answer({ ...NOTES, summary: 'The job\'s notes.' }))
  const ran = await Promise.all([sweep(at(thursday, '07:00')), sweep(at(thursday, '07:00'))])
  assert.equal(ran[0] + ran[1], 1, 'two sweeps at once claim the venue once')
  assert.equal(claude.requests.length, sent + 1, 'one model call')
  assert.equal(await sweep(at(thursday, '20:00')), 0, 'once a week')
  const [s] = await sql`SELECT notes_week::text AS notes_week, notes_error FROM forecast_venue_settings WHERE venue_id = ${V}`
  assert.equal(s.notes_week, forWeek)
  assert.equal(s.notes_error, null)
  const [n] = await sql`SELECT made_by_name, body, made_at FROM sales_forecast_notes WHERE venue_id = ${V} AND week_start = ${forWeek} AND kind = 'week'`
  assert.equal(n.made_by_name, null, 'the job writes as no one')
  assert.equal(n.body.summary, 'The job\'s notes.')
  assert.equal(new Date(n.made_at).getTime(), at(thursday, '07:00').getTime())

  // Pepper off: claimed, no model call, why kept.
  const next = addDays(thursday, 7)
  await settle(next)
  await setPepper(false)
  assert.equal(await sweep(at(next, '07:00')), 1)
  await setPepper(true)
  const [off] = await sql`SELECT notes_week::text AS notes_week, notes_error FROM forecast_venue_settings WHERE venue_id = ${V}`
  assert.equal(off.notes_week, addDays(forWeek, 7))
  assert.match(off.notes_error, /switched off/)
  // The group's Pepper module off: the same.
  const third = addDays(next, 7)
  await settle(third)
  await sql`INSERT INTO tenant_modules (tenant_id, module_key, is_enabled) VALUES (${ids.a}, 'ai_assistant', false)
            ON CONFLICT (tenant_id, module_key) DO UPDATE SET is_enabled = false`
  assert.equal(await sweep(at(third, '07:00')), 1)
  await sql`UPDATE tenant_modules SET is_enabled = true WHERE tenant_id = ${ids.a} AND module_key = 'ai_assistant'`
  const [mod] = await sql`SELECT notes_error FROM forecast_venue_settings WHERE venue_id = ${V}`
  assert.match(mod.notes_error, /module is off/)
  assert.equal(claude.requests.length, sent + 1, 'no model call while off')
  // The page says why the weekly notes were not written.
  const w = await ok(owner.get(`${base(V)}/weeks/${nextWeek}`))
  assert.match(w.notes_state.error, /module is off/)
  assert.equal(w.notes_state.error_week, addDays(forWeek, 14))
  await sql`UPDATE forecast_venue_settings SET notes_error = NULL WHERE venue_id = ${V}`
})

test('Pepper\'s tools: set_sales_forecast takes Pepper\'s figures with a card and Undo; Undo refused after a newer save; a channel the person can\'t see kept; the read tools', { timeout: 120_000 }, async () => {
  const w0 = await ok(owner.get(`${base(V)}/weeks/${nextWeek}`))
  assert.deepEqual(w0.cells, [])
  const { card, out, tool, ctx } = await pepper(A.owner, 'set_sales_forecast', { venue: venueName, week: 'next', take: 'pepper' })
  assert.match(card.title, /^Set .+'s forecast for /)
  assert.equal(card.lines.length, 7)
  assert.equal(card.pin.week, nextWeek)
  assert.equal(card.pin.pepper_run, w0.pepper.id)
  assert.equal(card.pin.last_save_id, null)
  assert.equal(out.changed.length, 7)
  const w1 = await ok(owner.get(`${base(V)}/weeks/${nextWeek}`))
  assert.deepEqual(Object.fromEntries(w1.cells.map(c => [c.day, c.amount_pence])), Object.fromEntries(w1.days.map(d => [d, w0.pepper.days[d].figure])))
  assert.ok(w1.cells.every(c => c.span === 'day' && c.channel === 'all'))
  const [save] = await sql`SELECT via FROM sales_forecast_saves WHERE venue_id = ${V} AND week_start = ${nextWeek} ORDER BY at DESC, id DESC LIMIT 1`
  assert.equal(save.via, 'pepper', 'logged as Pepper\'s')

  // Undo puts the week back.
  assert.equal((await tool.inverse(ctx, out._undo)).message, 'Undone: the forecast is back as it was.')
  assert.deepEqual((await ok(owner.get(`${base(V)}/weeks/${nextWeek}`))).cells, [])

  // A save after Pepper's: Undo refused.
  const again = await pepper(A.owner, 'set_sales_forecast', { venue: venueName, week: 'next', take: 'pepper' })
  const w2 = await ok(owner.get(`${base(V)}/weeks/${nextWeek}`))
  const d1 = w2.days[0]
  await ok(owner.put(`${base(V)}/weeks/${nextWeek}`, {
    last_save_id: w2.last_save.id,
    cells: w2.cells.map(c => ({ span: c.span, day: c.day, part_id: c.part_id, channel: c.channel, amount_pence: c.day === d1 ? c.amount_pence + 10000 : c.amount_pence })),
  }))
  await assert.rejects(again.tool.inverse(again.ctx, again.out._undo), e => e.status === 409 && /Someone has saved this week since/.test(e.message))
  // Nothing to change: no card.
  const same = await ok(owner.get(`${base(V)}/weeks/${nextWeek}`))
  await assert.rejects(pepper(A.owner, 'set_sales_forecast', { venue: venueName, week: 'next', monday: same.cells.find(c => c.day === d1).amount_pence / 100 }, { run: false }),
    e => e.status === 422)

  // Someone who sees online orders only: their channel set, the till kept.
  await ok(owner.put(`${base(V)}/weeks/${nextWeek}`, {
    last_save_id: same.last_save.id,
    cells: [{ span: 'day', day: d1, part_id: null, channel: 'till', amount_pence: 50000 }],
  }))
  const o = await pepper(online.sub, 'set_sales_forecast', { venue: venueName, week: 'next', monday: 120 })
  assert.ok(o.card.lines.includes('Figures of channels you can\'t see are kept as they are.'), o.card.lines.join(' | '))
  assert.equal(o.out.changed.length, 1)
  const w3 = await ok(owner.get(`${base(V)}/weeks/${nextWeek}`))
  assert.deepEqual(w3.cells.filter(c => c.day === d1).map(c => [c.channel, c.amount_pence]).sort(), [['online', 12000], ['till', 50000]])
  const seen = await ok(online.client.get(`${base(V)}/weeks/${nextWeek}`))
  assert.deepEqual(seen.cells.map(c => c.channel), ['online'])

  // The read tools answer.
  const read = (await pepper(A.owner, 'sales_forecast', { venue: venueName, week: 'next' })).out
  assert.equal(read.days.length, 7)
  assert.ok(read.days.some(d => d.pepper))
  const acc = (await pepper(A.owner, 'forecast_accuracy', { venue: venueName, weeks: 4 })).out
  assert.ok(acc.venue)
  await assert.rejects(pepper(A.owner, 'forecast_accuracy', { venue: venueName, weeks: 5 }), e => e.status === 422)
  const sales = (await pepper(A.owner, 'sales_by_channel', { venue: venueName, from: ago(7), to: ago(1), by: 'week' })).out
  assert.ok(sales.weeks?.length || sales.totals, JSON.stringify(sales).slice(0, 300))
  // Days to come say whose forecast it is (the manager's where entered,
  // else Pepper's); a day Pepper's run has closed says so.
  const ahead = (await pepper(A.owner, 'sales_by_channel', { venue: venueName, from: nextWeek, to: addDays(nextWeek, 6) })).out
  assert.ok(ahead.by_day.length, JSON.stringify(ahead).slice(0, 300))
  for (const x of ahead.by_day) assert.ok(['the manager', 'Pepper'].includes(x.forecast_from) || x.closed, JSON.stringify(x))
  assert.ok(ahead.by_day.some(x => x.forecast_from === 'the manager') && ahead.by_day.some(x => x.forecast_from === 'Pepper'))
})

test('a week Pepper doesn\'t make says so in the tools and the review, with the day it can be made from; a venue with no parts says to add them', { timeout: 120_000 }, async () => {
  const longDay = ymd => new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
    .format(new Date(ymd + 'T12:00:00Z')).replace(',', '')
  // Beyond the window: the week's figures can be made from 8 weeks before it.
  const far = addDays(thisWeek, 7 * (PROPOSE_WEEKS_AHEAD + 1))
  const words = `Pepper makes figures for the current week and the next ${PROPOSE_WEEKS_AHEAD} weeks only: it can make this week's from ${longDay(addDays(far, -7 * PROPOSE_WEEKS_AHEAD))}.`
  await assert.rejects(pepper(A.owner, 'set_sales_forecast', { venue: venueName, week: far, take: 'pepper' }, { run: false }),
    e => e.status === 422 && e.message === words, 'take pepper beyond the window')
  // A past week Pepper never made.
  await assert.rejects(pepper(A.owner, 'set_sales_forecast', { venue: venueName, week: addDays(thisWeek, -70), take: 'pepper' }, { run: false }),
    e => e.status === 422 && e.message === 'Pepper made no figures for this week.')
  // The review: the same words, before any model call.
  const calls = claude.requests?.length
  await assert.rejects(reviewWeek(ids.a, V, far, { cells: [{ span: 'day', day: addDays(far, 2), part_id: null, channel: 'all', amount_pence: 50000 }], channels: CHANNELS }),
    e => e.statusCode === 422 && e.message === words)
  if (calls != null) assert.equal(claude.requests.length, calls, 'no model call')

  // By part of the day with no parts: Pepper's runs have none, so making
  // them again can't help: the words say to add parts.
  const P = addDays(nextWeek, 28)
  await ok(owner.put(`${base(V)}/settings`, { level: 'part' }))
  try {
    await ok(owner.put(`${base(V)}/parts`, { parts: [] }))
    await ok(owner.post(`${base(V)}/weeks/${P}/propose`, {}))
    const w = await ok(owner.get(`${base(V)}/weeks/${P}`))
    assert.equal(w.level, 'part')
    assert.ok(w.pepper && !w.parts.some(p => !p.archived), 'a run and no parts')
    await assert.rejects(pepper(A.owner, 'set_sales_forecast', { venue: venueName, week: P, take: 'pepper' }, { run: false }),
      e => e.status === 422 && e.message === 'This venue has no parts of the day: add them on the Forecast page\'s Settings (Manage), and Pepper\'s next figures are split by them.')
  } finally {
    await sql`DELETE FROM sales_forecast_proposals WHERE venue_id = ${V} AND week_start = ${P}`
    await ok(owner.put(`${base(V)}/settings`, { level: 'day' }))
  }
})

test('Pepper\'s tools print what the page shows: started days out of the comparison, a waiting day never a 0, each venue in its own currency, Pepper\'s figures by part with the Rest of the day', { timeout: 180_000 }, async () => {
  // A week whose every day has started, the manager's figures well over
  // Pepper's: nothing to talk about, as they can't change any more.
  const past = addDays(thisWeek, -14)
  await withTenant(ids.a, tx => proposeWeek(tx, ids.a, { venue: V, weekStart: past, now: at(addDays(past, -1), '12:00') }))
  const pw = await ok(owner.get(`${base(V)}/weeks/${past}`))
  for (const d of pw.days) {
    await sql`INSERT INTO sales_forecasts (tenant_id, venue_id, span, day, channel, amount_pence)
              VALUES (${ids.a}, ${V}, 'day', ${d}, 'all', ${(pw.pepper.days[d]?.figure || 0) * 2 + 20000})`
  }
  const old = (await pepper(A.owner, 'sales_forecast', { venue: venueName, week: past })).out
  assert.match(old.talk_about, /every day of this week has started/)
  assert.ok(old.days.every(x => x.yours && !x.yours_vs_pepper), 'the figures, never the comparison')
  await sql`DELETE FROM sales_forecasts WHERE venue_id = ${V} AND day BETWEEN ${past} AND ${addDays(past, 6)}`

  // The weekly notes' failure is told only for the week it was about.
  await sql`UPDATE forecast_venue_settings SET notes_week = ${addDays(nextWeek, 7)}, notes_error = 'Fq busy' WHERE venue_id = ${V}`
  assert.equal((await pepper(A.owner, 'sales_forecast', { venue: venueName, week: 'next' })).out.notes_not_written, undefined)
  assert.equal((await pepper(A.owner, 'sales_forecast', { venue: venueName, week: addDays(nextWeek, 7) })).out.notes_not_written, 'Fq busy')
  await sql`UPDATE forecast_venue_settings SET notes_error = NULL WHERE venue_id = ${V}`

  // A venue selling in euros with Delivery apps on: its last days wait 7
  // days for Cash Recon with nothing counted. Waiting, never a 0.
  const dublin = (await ok(owner.post('/api/venues', { name: 'Fq Dublin', slug: 'fq-dublin', timezone: TZ, currency: 'EUR' }))).id
  await ok(owner.put(`${base(dublin)}/settings`, { delivery_from_recon: true }))
  const range = { from: ago(3), to: ago(1) }
  const alone = (await pepper(A.owner, 'sales_by_channel', { venue: 'Fq Dublin', ...range })).out
  assert.equal(alone.by_day.length, 3, JSON.stringify(alone).slice(0, 400))
  for (const x of alone.by_day) {
    assert.equal(x.sales, 'waiting: nothing counted yet')
    assert.ok(x.waiting?.length, 'with why')
  }
  assert.match(alone.total, /not all in yet/)
  const f = (await pepper(A.owner, 'sales_forecast', { venue: 'Fq Dublin', week: ago(1) })).out
  assert.equal(f.days.find(x => x.date === ago(1)).actual, 'waiting: nothing counted yet')
  // Every venue: two currencies, so each venue's own figures and no total of both.
  const both = (await pepper(A.owner, 'sales_by_channel', range)).out
  assert.equal(both.total, undefined)
  assert.match(both.note, /different currencies/)
  for (const x of both.by_day) {
    assert.equal(x.sales, undefined, 'no day total of pounds and euros')
    const here = x.venues.find(v => v.venue === venueName)
    const there = x.venues.find(v => v.venue === 'Fq Dublin')
    assert.match(here.sales, /^£/)
    assert.equal(there.sales, 'waiting: nothing counted yet')
  }
  assert.ok(!JSON.stringify(both).includes('€0'), 'no euro 0 for a waiting day')
  await ok(owner.put(`${base(dublin)}/settings`, { delivery_from_recon: false }))

  // By part of the day: Take Pepper's fills the Rest of the day too, so the
  // day adds up to Pepper's figure, as the page's Take Pepper's figures does.
  const P = addDays(nextWeek, 14)
  await ok(owner.put(`${base(V)}/settings`, { level: 'part' }))
  await ok(owner.put(`${base(V)}/parts`, { parts: [{ name: 'Fq lunch', starts_at: '12:00', ends_at: '13:00' }, { name: 'Fq dinner', starts_at: '19:00', ends_at: '20:00' }] }))
  await ok(owner.post(`${base(V)}/weeks/${P}/propose`, {}))
  const w0 = await ok(owner.get(`${base(V)}/weeks/${P}`))
  assert.equal(w0.level, 'part')
  const toCome = w0.days.filter(d => !w0.started[d] && w0.pepper.days[d]?.figure > 0)
  assert.ok(toCome.length, 'days with a figure')
  assert.ok(toCome.some(d => Object.values(w0.pepper.days[d].parts || {}).some(byPart => byPart.rest > 0)), 'Pepper has some of a day in the Rest of the day')
  const took = await pepper(A.owner, 'set_sales_forecast', { venue: venueName, week: P, take: 'pepper' })
  assert.ok(took.out.changed.length >= toCome.length)
  const w1 = await ok(owner.get(`${base(V)}/weeks/${P}`))
  for (const d of toCome) {
    const cells = w1.cells.filter(c => c.day === d)
    assert.ok(cells.some(c => c.part_id === null), d + ': the Rest of the day has its figure')
    assert.equal(cells.reduce((a, c) => a + c.amount_pence, 0), w0.pepper.days[d].figure, d + ': the parts add up to Pepper\'s figure')
  }
  await sql`DELETE FROM sales_forecasts WHERE venue_id = ${V} AND day BETWEEN ${P} AND ${addDays(P, 6)}`
  await ok(owner.put(`${base(V)}/settings`, { level: 'day' }))
})
