// The shell: a menu link hidden from the viewer role (made.viewerRole from
// dashboards.mjs), the usage record, pins, a dismissed suggestion and a team
// suggestion, the group's business details (Settings > Your business); last
// of all (fillLate), push notices and the task store.
import { sql } from '../app.mjs'

export const order = 110
// The Team signal (migration 283): a page suggested to a role.
export const kinds = { suggestionId: ['team_suggestions'] }
// After Pepper, where the push notices have always been made: the last rows.
export const lateOrder = 230

export async function fill(ctx) {
  const { V, mark, made, step, post, patch, put } = ctx
  const { viewerRole } = made
  const navItem = await step('nav item', () => post('/api/nav/items', { label: mark + ' Link', route: '/rota', parent_id: null }))
  if (navItem && viewerRole) await step('nav item roles', () => patch(`/api/nav/items/${navItem.id}`, { hidden_role_ids: [viewerRole.id] }))
  // ── The usage record (migration 270): a page and a menu search ──
  await step('usage record', () => post('/api/usage/events', { events: [
    { kind: 'page', path: '/rota' },
    { kind: 'search', query: mark + ' fridge', results: 2, pepper: true, picked: 'pepper', path: '/food-safety' },
  ] }))
  // ── Pins on Home (migration 272): a page at a venue and tab, and one plain ──
  await step('home pins', () => put('/api/pins', { pins: [
    { path: '/food-safety', venue_id: V, tab: 'holds', label: mark + ' holds' },
    { path: '/rota' },
  ] }))
  // ── A person's own reminder (migration 453), for tomorrow so it never goes
  // off while the tests run, its words changed once (the row before that is kept) ──
  const reminder = await step('reminder', () => post('/api/reminders', {
    words: mark + ' ring the gas man', date: new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10), time: '17:00', repeat: { every: 'day' }, venue_id: V,
  }))
  if (reminder) await step('reminder words', () => patch('/api/reminders/' + reminder.id, { words: mark + ' ring the gas man about the boiler' }))
  // ── Home's suggestions (migrations 282, 283): one dismissed, and a page
  // suggested to the viewer role with a venue and a tab ──
  await step('suggestion hide', () => post('/api/suggestions/hide', { key: '/bookings' }))
  if (viewerRole) {
    await step('team suggestion', () => post('/api/suggestions/team', {
      role_id: viewerRole.id, path: '/food-safety', venue_id: V, tab: 'holds', note: mark + ' the hold checks', sign_as: 'role',
    }))
  }
  // ── Settings > Your business (migration 337): the group's legal details
  // and its newsletter sentence, with both name placeholders ──
  await step('business details', () => put('/api/business-details', {
    legal_name: mark + ' Restaurants Ltd', privacy_email: 'privacy@example.com', company_number: '01234567',
    registered_office: '1 High Street, London', newsletter_text: 'News from {brand}, run by {legal_name}.',
  }))
}

// The Today feed reads every area at once, each on a connection of its own. On a
// database short of connections (the shared test server while other runs go) an
// area's read fails and its tasks drop out of that read (the feed's errors), and the
// task routes, which read the feed again, answer 503 (routes/ops.js findTask()).
// So the feed is read again while the fridge check is off it and an area failed,
// and a task call is tried again on a 503, a few times a moment apart. Any other
// refusal fails the step at once.
const TRIES = 5
async function again(fn, whole = () => true) {
  for (let i = 1; ; i++) {
    try {
      const res = await fn()
      if (whole(res) || i === TRIES) return res
    } catch (err) {
      if (i === TRIES || !/ failed: 503 /.test(err.message)) throw err
    }
    await new Promise(r => setTimeout(r, 400 * i))
  }
}

export async function fillLate(ctx) {
  const { V, mark, tenantId, ids, step, post, put, get } = ctx
  // ── The task store (migration 278): the fridge check (hs.mjs: a fridge and a
  // 09:00 check time, never logged on the real day) given to the person, and the
  // feed's record of it for the day (the notices sweep keeps it). Always that
  // task: another one is on the feed or not by what every other area made. Each
  // call names the feed's day (the venue's, as Home sends it), so all three find
  // the task on the same day's list ──
  const task = await step('today feed', async () => {
    const fridgeOf = f => f.tasks.find(t => t.kind === 'fridge_check')
    const feed = await again(() => get(`/api/ops/today?venue_id=${V}&time=10:00`), f => fridgeOf(f) || !f.errors?.length)
    const fridge = fridgeOf(feed)
    if (!fridge) throw new Error(`no fridge check on the Today feed for ${feed.date}${feed.errors?.length ? ': ' + JSON.stringify(feed.errors) : ''}`)
    return { ...fridge, date: feed.date }
  })
  if (task) {
    const at = `venue_id=${V}&date=${task.date}&key=${encodeURIComponent(task.key)}`
    const people = await step('task people', () => again(() => get(`/api/ops/tasks/people?${at}`)))
    const me = people?.people.find(p => p.me)
    if (me) await step('task owner', () => again(() => post('/api/ops/tasks', { venue_id: V, date: task.date, key: task.key, action: 'assign', owner_id: me.id })))
    await sql`INSERT INTO ops_task_days (tenant_id, venue_id, day, task_key, area, kind, title, compliance, late_at)
              VALUES (${tenantId}, ${V}, ${task.date}, ${task.key}, ${task.area}, ${task.kind}, ${task.title}, ${!!task.compliance}, now())
              ON CONFLICT DO NOTHING`
  }
  // ── Push notices (migration 262) ──
  await step('notice settings', () => put('/api/notices/settings', {
    enabled: true, venue_ids: [V], areas: ['food_safety', 'cash'], due_soon: true, late: true, quiet_from: '23:00', quiet_to: '06:00',
  }))
  const device = await step('notice device', () => post('/api/notices/devices', {
    kind: 'web', label: mark + ' browser',
    token: { endpoint: 'https://push.example.invalid/' + mark.toLowerCase() + '-' + tenantId.slice(0, 8), keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' } },
  }))
  if (device?.id) ids.push_device = device.id
  await sql`INSERT INTO task_notices (tenant_id, venue_id, task_key, day, kind, title)
            VALUES (${tenantId}, ${V}, ${'temps:' + mark}, current_date, 'late', ${mark + ' fridge checks'})
            ON CONFLICT DO NOTHING`
}
