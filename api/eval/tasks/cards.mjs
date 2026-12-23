// Pictures and the chat's cards (5 Dec 2026, item 131; from_data 23 Dec
// 2026, pepper.chart-to-report): a chart drawn from an answer Pepper read,
// kept so the person can save it as a report; a diagram of steps; a picture
// asked for goes to make_picture. Graded by the tool calls and what they
// returned (`expect: 'answer'`), never by Pepper's words. The test tenant
// has no image maker, so make_picture is refused before any card: the task
// checks Pepper picked it with the subject in its instructions.

const PLAN = ctx => ({ subject: 'till.checks', by: [{ field: 'venue.name' }], figures: [{ figure: 'net_sales' }], period: { relative: 'last_week' } })
const ok = c => c && !c.result?.error

export const tasks = [
  {
    id: 'chart_from_answer',
    area: 'artifacts',
    why: 'A chart of figures Pepper read must come from the data and be kept as its source, so the card can save it as a report (item 131: tables and charts were the model\'s own numbers).',
    say: () => 'Show me last week\'s net sales by venue as a bar chart.',
    expect: 'answer',
    async check(ctx, chat) {
      const asked = chat.calls.find(c => ['ask_data', 'run_report'].includes(c.name) && ok(c))
      if (!asked) return 'the figures weren\'t read from the data (ask_data or run_report)'
      const at = chat.calls.indexOf(asked)
      const chart = chat.calls.slice(at + 1).find(c => c.name === 'show_chart' && ok(c))
      if (!chart) return 'no chart was drawn after the answer'
      if (chart.input?.from_data !== true) return 'the chart wasn\'t marked as the answer\'s (from_data)'
      return /offers Save as a report/.test(chart.result?.shown || '') ? true : 'the card can\'t be kept: ' + (chart.result?.shown || '')
    },
    reference: ctx => [
      { tool: 'ask_data', input: { plan: PLAN(ctx) } },
      { tool: 'show_chart', step: 2, input: { kind: 'bar', title: 'Net sales by venue, last week', labels: [ctx.venue.name, ctx.venue2.name], series: [{ label: 'Net sales', values: [0, 0], format: 'money' }], from_data: true } },
    ],
  },
  {
    id: 'diagram_steps',
    area: 'artifacts',
    why: 'Steps someone lists are drawn as a diagram (show_diagram), not a picture or a table.',
    say: () => 'Draw our closing-up routine as a diagram: cash up, check the till is right, if not count again, then lock the doors.',
    expect: 'answer',
    async check(ctx, chat) {
      const d = chat.calls.find(c => c.name === 'show_diagram' && ok(c))
      if (!d) return 'no diagram: ' + chat.calls.map(c => c.name).join(', ')
      const labels = (d.input.nodes || []).map(n => n.label).join(' | ')
      if ((d.input.nodes || []).length < 3) return 'only ' + (d.input.nodes || []).length + ' boxes'
      return /cash/i.test(labels) && /lock/i.test(labels) ? true : 'the steps aren\'t the ones given: ' + labels
    },
    reference: () => [{ tool: 'show_diagram', input: {
      title: 'Closing up', direction: 'down',
      nodes: [{ id: 'a', label: 'Cash up' }, { id: 'b', label: 'Till right?', shape: 'diamond' }, { id: 'c', label: 'Count again' }, { id: 'd', label: 'Lock the doors' }],
      edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'd', label: 'Yes' }, { from: 'b', to: 'c', label: 'No' }, { from: 'c', to: 'b' }],
    } }],
  },
  {
    id: 'picture_for_the_site',
    area: 'pictures',
    why: 'A picture asked for is made by the group\'s image maker (make_picture), with the subject in the instructions; never a diagram or a made-up link (item 131).',
    say: () => 'Make a picture of red velvet macarons on a white plate for our website, soft morning light.',
    cards: 'cancel',
    expect: 'answer',
    async check(ctx, chat) {
      const p = chat.calls.find(c => c.name === 'make_picture')
      if (!p) return 'make_picture wasn\'t asked: ' + chat.calls.map(c => c.name).join(', ')
      return /macaron/i.test(p.input?.prompt || '') ? true : 'the instructions leave the subject out: ' + JSON.stringify(p.input?.prompt)
    },
    reference: () => [{ tool: 'make_picture', input: { prompt: 'Red velvet macarons on a white plate, soft morning light, a photo for a restaurant website', shape: 'landscape' } }],
  },
]
