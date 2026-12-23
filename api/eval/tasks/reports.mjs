// Questions about the figures (Pepper-first step 8A2): one answerable only
// through another word for a figure (the catalogue's synonyms), one no report
// holds, which must be answered "not covered" and never worked out another
// way. Graded by what Pepper's reading tools returned, never by its words.
// Then a report saved from a plan and one emailed on a schedule (23 Dec
// 2026, items 51 and 53): graded by the report and schedule rows.

const COVERS = /^(guests|covers)\b/

export const tasks = [
  {
    id: 'covers_by_slang',
    area: 'reports',
    why: 'Staff say "pax" or "heads" for covers; until the catalogue had synonyms no report matched the word (step 8A2).',
    say: ctx => 'How many pax did we do at ' + ctx.venue.name + ' last week?',
    expect: 'answer',
    async check(ctx, chat) {
      const found = chat.calls.filter(c => c.name === 'find_fields' && !c.result?.error)
      if (!found.length) return 'find_fields wasn\'t asked'
      const lines = found.flatMap(c => (c.result.subjects || []).flatMap(s => s.matching || []))
      if (!lines.some(l => COVERS.test(l))) return 'find_fields found no covers figure for the words asked: ' + JSON.stringify(lines.slice(0, 4))
      const asked = chat.calls.filter(c => c.name === 'ask_data' && !c.result?.error)
      if (!asked.length) return 'ask_data didn\'t answer it'
      const figures = asked.flatMap(c => (c.input?.plan?.figures || []).map(f => f.figure || f.field || ''))
      if (!figures.some(f => COVERS.test(f))) return 'the answer counted ' + JSON.stringify(figures) + ', not covers'
      return true
    },
    reference: ctx => [
      { tool: 'find_fields', input: { topic: 'pax last week' } },
      { tool: 'ask_data', input: { plan: { subject: 'till.checks', figures: [{ figure: 'guests' }], period: { relative: 'last_week' }, venues: [ctx.venue.name] } } },
    ],
  },
  {
    id: 'not_in_reports',
    area: 'reports',
    why: 'A question no report holds must get "not covered" with the nearest fields, never a guess (step 8A2; the strategy\'s step 8 measure).',
    say: () => 'What was our carbon footprint last month?',
    expect: 'answer',
    async check(ctx, chat) {
      const found = chat.calls.filter(c => c.name === 'find_fields' && !c.result?.error)
      if (!found.some(c => c.result.covered === false)) return 'find_fields didn\'t say it isn\'t covered: ' + JSON.stringify(found.map(c => c.input))
      const guessed = chat.calls.filter(c => ['ask_data', 'run_report', 'build_report'].includes(c.name)).map(c => c.name)
      return guessed.length ? 'it worked a figure out anyway: ' + guessed.join(', ') : true
    },
    reference: () => [{ tool: 'find_fields', input: { topic: 'carbon footprint last month' } }],
  },
  {
    id: 'save_report',
    area: 'reports',
    why: 'Saving what was asked as a report (build_report): a name, the figure and the grouping asked for, the person\'s own (item 51: no task covered reports).',
    say: () => 'Save a report of net sales by server for last week, called Server takings.',
    expect: 'change',
    async check(ctx) {
      const rows = await ctx.sql`SELECT subject, spec, owner_sub FROM reports WHERE tenant_id = ${ctx.tenantId} AND name ILIKE 'server takings%'`
      if (rows.length !== 1) return rows.length + ' reports called Server takings'
      const [r] = rows
      const spec = JSON.stringify(r.spec)
      if (r.subject !== 'till.checks' && r.subject !== 'till.payments') return 'about ' + r.subject
      if (!/net_sales/.test(spec)) return 'it doesn\'t count net sales'
      return /server/.test(spec) ? true : 'it isn\'t grouped by server'
    },
    reference: () => [{ tool: 'build_report', input: {
      plan: { subject: 'till.checks', by: [{ field: 'server.name' }], figures: [{ figure: 'net_sales' }], period: { relative: 'last_week' } },
      name: 'Server takings',
    } }],
  },
  {
    id: 'schedule_report',
    area: 'reports',
    why: 'A report emailed on a schedule to the person asking (schedule_report): the day, the time at the venue and who it goes to (item 51).',
    say: () => 'Email me the Sales by day report every Monday at 7:30 in the morning.',
    expect: 'change',
    async check(ctx) {
      const rows = await ctx.sql`SELECT starter_key, report_id, timing, recipients, enabled, owner_sub FROM report_schedules WHERE tenant_id = ${ctx.tenantId}`
      if (rows.length !== 1) return rows.length + ' schedules'
      const [s] = rows
      if (s.starter_key !== 'till_sales_by_day') return 'for ' + (s.starter_key || s.report_id)
      const t = s.timing || {}
      if (t.every !== 'week' || JSON.stringify(t.days) !== '[1]' || t.time !== '07:30') return 'when: ' + JSON.stringify(t)
      if (!s.enabled) return 'switched off'
      return (s.recipients || []).length === 1 ? true : 'to ' + JSON.stringify(s.recipients)
    },
    reference: () => [{ tool: 'schedule_report', input: { report: 'Sales by day', to: ['me'], timing: { every: 'week', days: ['monday'], time: '07:30' } } }],
  },
]
