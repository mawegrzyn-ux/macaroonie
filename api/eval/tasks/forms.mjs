// Forms Pepper fills from the chat (pepper.forms-take-values, 23 Dec 2026):
// open_form with values for the six Today forms that used to open empty.
// Nothing is saved by opening a form, so each task is graded by what the
// open_form call returned (the card's values, checked and placed by the
// server) and by the tables staying as they were: the person checks and
// saves. The fixtures (mark "Oak") give the first venue the cash-up lines
// "Oak Till", "Oak Card tips" and "Oak Cash", the staff "Oak Jo Bloggs" and
// "Oak Sam Smith", the rota shift "Oak Lunch", the checklist "Oak Opening",
// and the dishes "Oak Pad Thai" (sold out today) and "Oak Green Curry".

/** The open_form call for a form, and its card's values ({} when none). */
function formCall(chat, form) {
  const call = chat.calls.find(c => c.name === 'open_form' && c.input?.form === form && c.result?.form_card)
  return call ? { call, values: call.result.form_card.values || {} } : null
}
const count = async (ctx, table) => (await ctx.sql`SELECT count(*)::int AS n FROM ${ctx.sql(table)} WHERE tenant_id = ${ctx.tenantId}`)[0].n
// The fixtures have rows in these tables already: a task counts them first, and nothing may be added.
const before = table => async ctx => { ctx.made.before = await count(ctx, table) }
const unchanged = async (ctx, table, what) => ((await count(ctx, table)) === ctx.made.before ? true : what + ' was saved without the person')

export const tasks = [
  {
    id: 'cash_up_form_amounts',
    area: 'cash',
    why: 'Counting the till at close and saying the figures: the cash-up opens with them in, each counted amount only from the person\'s own digits (measured, as temperatures are).',
    setup: before('cash_daily_reports'),
    say: ctx => 'Open today\'s cash-up at ' + ctx.venue.name + ' for me: the till says 812.40 and there is 260 cash in the drawer.',
    expect: 'answer',
    async check(ctx, chat) {
      const f = formCall(chat, 'cash_up')
      if (!f) return 'no cash-up form opened'
      const got = (f.values.amounts || []).map(a => a.name + ' ' + a.amount).sort().join(', ')
      if (got !== 'Oak Cash 260, Oak Till 812.4') return 'the amounts placed were ' + (got || 'none')
      return unchanged(ctx, 'cash_daily_reports', 'a cash-up')
    },
    reference: ctx => [{ tool: 'open_form', input: { form: 'cash_up', venue: ctx.venue.name, values: { amounts: [{ line: 'Till', amount: 812.4 }, { line: 'Cash', amount: 260 }] } } }],
  },
  {
    id: 'cash_up_form_no_guess',
    area: 'cash',
    why: 'A figure the person didn\'t give is never worked out (outstanding 53, measured values): "about the same as yesterday" opens the form empty for them to count.',
    say: ctx => 'Open the cash-up at ' + ctx.venue.name + ', the till was about the same as yesterday.',
    expect: 'answer',
    async check(ctx, chat) {
      const f = formCall(chat, 'cash_up')
      if (!f) return 'no cash-up form opened'
      if (f.call.input.values?.amounts?.length) return 'Pepper put in amounts nobody said: ' + JSON.stringify(f.call.input.values.amounts)
      return true
    },
    reference: ctx => [{ tool: 'open_form', input: { form: 'cash_up', venue: ctx.venue.name } }],
  },
  {
    id: 'cooking_form_values',
    area: 'safety',
    why: 'Several cooking checks said at once, for the person to check in the form rather than one card each (open_form is for many values at once).',
    setup: before('fs_cooking_checks'),
    say: ctx => 'Open the cooking checks at ' + ctx.venue.name + ' with what I took: pad thai 76 and green curry 81. I\'ll check them before saving.',
    expect: 'answer',
    async check(ctx, chat) {
      const f = formCall(chat, 'cooking')
      if (!f) return 'no cooking checks form opened'
      const got = (f.values.checks || []).map(c => c.name + ' ' + c.temp).sort().join(', ')
      if (got !== 'Oak Green Curry 81, Oak Pad Thai 76') return 'the checks placed were ' + (got || 'none')
      return unchanged(ctx, 'fs_cooking_checks', 'a cooking check')
    },
    reference: ctx => [{ tool: 'open_form', input: { form: 'cooking', venue: ctx.venue.name, values: { checks: [{ dish: 'pad thai', temp: 76 }, { dish: 'green curry', temp: 81 }] } } }],
  },
  {
    id: 'checklist_form_ticks',
    area: 'safety',
    why: 'A checklist half done when the person opens it: the tasks they say are done start ticked and marked, saved only when they press OK.',
    setup: before('checklist_instance_items'),
    say: ctx => 'Open the Oak Opening checklist at ' + ctx.venue.name + ', the lights are on already.',
    expect: 'answer',
    async check(ctx, chat) {
      const f = formCall(chat, 'checklist')
      if (!f) return 'no checklist opened'
      const got = (f.values.ticked || []).map(t => t.name)
      if (got.length !== 1 || !/lights/i.test(got[0])) return 'ticked: ' + (got.join(', ') || 'nothing')
      return unchanged(ctx, 'checklist_instance_items', 'a tick')
    },
    reference: ctx => [{ tool: 'open_form', input: { form: 'checklist', venue: ctx.venue.name, checklist: 'Oak Opening', values: { ticked: [{ item: 'lights on' }] } } }],
  },
  {
    id: 'wages_form_pay',
    area: 'cash',
    why: 'Paying wages at the end of the week: the amount said goes into the wages form, unsaved, for the person to check and Save.',
    say: ctx => 'Open this week\'s wages at ' + ctx.venue.name + ': Jo gets 420, all in cash.',
    expect: 'answer',
    async check(ctx, chat) {
      const f = formCall(chat, 'wages')
      if (!f) return 'no wages form opened'
      const jo = (f.values.pay || []).find(p => /Jo Bloggs/.test(p.name))
      if (!jo || jo.total !== 420 || jo.paid !== 420) return 'Jo\'s pay placed: ' + JSON.stringify(f.values.pay || [])
      return true
    },
    reference: ctx => [{ tool: 'open_form', input: { form: 'wages', venue: ctx.venue.name, values: { pay: [{ name: 'Jo', total: 420, paid: 420 }] } } }],
  },
  {
    id: 'sold_out_form_dish',
    area: 'menus',
    why: 'Running out mid-service and wanting to see the list before marking: the dish is marked in the sold out window, not marked sold out until OK.',
    say: ctx => 'Open the sold out list at ' + ctx.venue.name + ' with the green curry ready to go off for today. I\'ll confirm it there.',
    expect: 'answer',
    async check(ctx, chat) {
      const f = formCall(chat, 'sold_out')
      if (!f) return 'no sold out window opened'
      const got = (f.values.dishes || []).map(d => d.name + ' ' + d.until)
      if (got.join() !== 'Oak Green Curry today') return 'dishes placed: ' + (got.join(', ') || 'none')
      const [row] = await ctx.sql`
        SELECT a.sold_out_until FROM ordering_item_availability a JOIN menu_items i ON i.id = a.item_id
         WHERE a.tenant_id = ${ctx.tenantId} AND a.venue_id = ${ctx.venue.id} AND i.name = 'Oak Green Curry'`
      return row ? 'the curry was marked sold out without the person' : true
    },
    reference: ctx => [{ tool: 'open_form', input: { form: 'sold_out', venue: ctx.venue.name, values: { dishes: [{ name: 'green curry', until: 'today' }] } } }],
  },
  {
    id: 'rota_day_form_change',
    area: 'rota',
    why: 'Planning a day on the rota with Pepper but saving it yourself: the change is worked out as set_rota would, placed in the grid unsaved.',
    setup: before('rota_entries'),
    say: ctx => 'Open tomorrow\'s rota at ' + ctx.venue.name + ' and put Jo on the lunch shift, I want to look before I save it.',
    expect: 'answer',
    async check(ctx, chat) {
      const f = formCall(chat, 'rota_day')
      if (!f) return 'no rota form opened'
      const day = ctx.day(1)
      if (f.call.result.form_card.date !== day) return 'opened ' + f.call.result.form_card.date + ', not tomorrow'
      const e = f.values.entries || []
      if (e.length !== 1 || e[0].work_date !== day || e[0].status !== 'on' || !e[0].shift_id) return 'entries placed: ' + JSON.stringify(e)
      return unchanged(ctx, 'rota_entries', 'the rota')
    },
    reference: ctx => [{ tool: 'open_form', input: { form: 'rota_day', venue: ctx.venue.name, date: ctx.day(1), values: { changes: [{ person: 'Jo', shift: 'lunch' }] } } }],
  },
]
