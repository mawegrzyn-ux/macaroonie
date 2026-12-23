// A new location with Pepper (migration 186, item 28): the description goes
// to the planner (plan_new_location, a draft with no card), which copies from
// the location named. Graded by the opening drafted: from the person's words,
// copying from the right venue, and no venue made yet. The planner is a model
// call of its own (askPepper(), structured output): `readers` answers it.
import { AREA_KEYS } from '../../../shared/storeOpening.js'

/** The planner's answer in its schema's shape. */
function plannerAnswer(ctx) {
  return {
    title: 'Leeds', summary: 'A new store in Leeds, like ' + ctx.venue.name + '.', ready: false,
    plan: {
      venue: { name: 'Oak Leeds', slug: 'oak-leeds', timezone: 'Europe/London', currency: 'GBP' },
      location: { address_line1: '', address_line2: '', city: 'Leeds', postcode: '', country: 'United Kingdom', phone: '', email: '' },
      opening_date: '', template_venue_id: ctx.venue.id,
      areas: AREA_KEYS.map(key => ({ key, mode: key === 'staff' ? 'new' : 'copy', note: 'Like ' + ctx.venue.name + '.', deep_dive: false })),
      hours: { slot_interval_mins: 15, days: [] },
      tables: { sections: [] },
      booking_rules: { slot_duration_mins: 90, min_covers: 1, max_covers: 8, book_until_days: 60, cutoff_before_mins: 60 },
      ordering_enabled: false,
      till: { receipt_name: '', streams: [] },
      devices: { tills: 0, kitchen_screens: 0, kiosks: 0, menu_screens: 0 },
      food_safety: { equipment: [], check_times: [], hold_stations: [], hold_check_times: [], cooking_sessions: [] },
      checklists: [], pars_percent: 100, staff: [], email_from_name: '',
    },
    questions: [{ id: 'opening', area: 'basics', text: 'When does it open?', why: 'The rota and orders start from it.', kind: 'date', options: [], suggested: '' }],
    brief: { headline: '', summary: '', highlights: [], assumptions: [], risks: [], followups: [] },
  }
}

export const tasks = [
  {
    id: 'new_location_plan',
    area: 'locations',
    why: 'Planning a new store from a description, copying the venue it is like, without making anything yet (item 28: tested only against a stand-in).',
    async setup(ctx) {
      ctx.made.venues = (await ctx.sql`SELECT count(*)::int AS n FROM venues WHERE tenant_id = ${ctx.tenantId}`)[0].n
    },
    say: ctx => 'We\'re opening a new restaurant in Leeds next spring, set up like ' + ctx.venue.name + ': about 40 seats, the same menu. Start planning it.',
    cards: 'none',
    expect: 'change',
    async check(ctx) {
      const rows = await ctx.sql`
        SELECT status, input, overrides->>'template_venue_id' AS picked, ai->'plan'->>'template_venue_id' AS planned, venue_id
          FROM store_openings WHERE tenant_id = ${ctx.tenantId}`
      if (rows.length !== 1) return rows.length + ' openings'
      const [o] = rows
      if (!/leeds/i.test(o.input)) return 'planned from other words: ' + o.input.slice(0, 120)
      if (o.status === 'draft' || o.status === 'created' || o.venue_id) return 'it is ' + o.status
      if (o.picked !== ctx.venue.id && o.planned !== ctx.venue.id) return 'copying from another venue'
      const [{ n }] = await ctx.sql`SELECT count(*)::int AS n FROM venues WHERE tenant_id = ${ctx.tenantId}`
      return n === ctx.made.venues ? true : 'a venue was made already'
    },
    reference: ctx => [{ tool: 'plan_new_location', input: { description: 'A new restaurant in Leeds next spring, set up like ' + ctx.venue.name + ': about 40 seats, the same menu.', copy_from: ctx.venue.name } }],
    readers: ctx => [plannerAnswer(ctx)],
  },
]
