// The venue from nothing, through the admin API only, as an owner would
// (docs/SIMULATOR.md D9), then the devices paired (D3). Returns what the
// actors need: ids, the tables and combinations, the devices.

import { menuSaveBody } from '../../shared/menuSave.js'
import { actor } from './http.mjs'
import { pairDevice } from './devices.mjs'

export const SIM_AUTH = 'Bearer test:sim-platform'

/** An office client: the sim platform admin, in the tenant once it exists. */
export function makeOffice(http, who) {
  const office = {
    who, tenant: null, auth: SIM_AUTH,
    call: async (method, path, body, opts = {}) =>
      (await http.call(who, method, path, { auth: SIM_AUTH, tenant: opts.noTenant ? null : office.tenant, body, ...opts })).data,
  }
  return office
}

/**
 * pin(role) gives the base (an index into the client's bases) an actor of
 * this venue is pinned to (pinOf() in http.mjs); with one base, all on 0.
 */
export async function setupVenue({ http, scenario: s, tag, log, pin = () => 0 }) {
  const office = makeOffice(http, actor('office', 1, pin('office')))
  const call = office.call

  // 1. The tenant (no tenant header): seeds till roles, courses, tax rates and order types.
  log('set-up: tenant')
  const tenant = await call('POST', '/api/platform/tenants', { name: 'Sim ' + tag, slug: tag, auto_provision: false }, { noTenant: true })
  office.tenant = tenant.id

  // 2. The venue, on London time so venue time differs from the API's UTC.
  log('set-up: venue, tables, schedule, rules')
  const venue = await call('POST', '/api/venues', { name: s.venue.name, slug: 'sim-venue', timezone: s.venue.timezone, currency: s.venue.currency || 'GBP' })
  const V = venue.id

  // 3. One venue section, the tables, one combination.
  const section = await call('POST', `/api/venues/${V}/sections`, { name: s.venue.section || 'Main room' })
  const tables = {}
  for (const t of s.tables) {
    const row = await call('POST', `/api/venues/${V}/tables`, { label: t.label, min_covers: t.min, max_covers: t.max, section_id: section.id })
    tables[t.label] = row.id
  }
  if (s.combination) {
    await call('POST', `/api/venues/${V}/combinations`, {
      name: s.combination.name, table_ids: s.combination.tables.map(l => tables[l]),
      min_covers: s.combination.min, max_covers: s.combination.max,
    })
  }
  const allTables = await call('GET', `/api/venues/${V}/tables`)
  const unallocated = (Array.isArray(allTables) ? allTables : allTables.tables || []).filter(t => t.is_unallocated).map(t => t.id)
  const comboRows = await call('GET', `/api/venues/${V}/combinations`)
  const combos = {}
  for (const c of Array.isArray(comboRows) ? comboRows : comboRows.combinations || []) {
    combos[c.id] = c.table_ids || (c.members || []).map(m => m.table_id || m.id)
  }

  // 4. Open every day: the template first, then its sitting.
  const S = `/api/venues/${V}/schedule`
  for (let dow = 0; dow < 7; dow++) {
    await call('PUT', `${S}/template/${dow}`, { is_open: true, slot_interval_mins: s.service.slot_mins })
    await call('POST', `${S}/template/${dow}/sittings`, { opens_at: s.service.opens, closes_at: s.service.closes, name: 'Dinner', default_max_covers: s.service.max_covers || 200 })
  }

  // 5. Booking rules, all fourteen fields: no deposits, no unconfirmed flow, no buffer.
  const r = s.rules || {}
  await call('POST', `/api/venues/${V}/rules`, {
    slot_duration_mins: s.service.table_mins, buffer_after_mins: 0,
    min_covers: r.min_covers ?? 1, max_covers: r.max_covers ?? 8,
    book_from_days: 0, book_until_days: r.book_until_days ?? 60,
    cutoff_before_mins: r.cutoff_before_mins ?? 0, hold_ttl_secs: r.hold_ttl_secs ?? 600,
    allow_cross_section_combo: false, allow_non_adjacent_combo: true,
    allow_widget_bookings_after_doors_close: false, enable_unconfirmed_flow: false,
    enable_reconfirmed_status: false, enable_arrived_status: true,
  })

  // 6. The menu: three menu sections of plain dishes, saved whole, published.
  log('set-up: menu')
  const made = await call('POST', '/api/menus', { name: s.menu.name, slug: 'sim-menu' })
  const full = await call('GET', `/api/menus/${made.id}`)
  full.sections = s.menu.sections.map(sec => ({
    title: sec.title,
    items: sec.items.map(d => ({ name: d.name, price_pence: d.price_pence, is_orderable: true })),
  }))
  await call('PATCH', `/api/menus/${made.id}`, menuSaveBody(full))
  await call('POST', `/api/menus/${made.id}/publish`, {})

  // 7. The till set-up page makes the till's settings; read order types, roles, the flow.
  log('set-up: till')
  const first = await call('GET', `/api/pos/venues/${V}/setup`)
  const orderTypes = first.order_types || []
  const eatIn = orderTypes.find(t => t.name === 'Eat in')
  const takeOut = orderTypes.find(t => t.name === 'Take out')
  if (!eatIn || !takeOut) throw new Error('The tenant has no Eat in or Take out order type')

  // 8. A revenue stream selling the menu (no venue has one by default).
  const stream = await call('POST', `/api/pos/venues/${V}/revenue-streams`, { name: 'Restaurant', menu_ids: [made.id], covers: 'ask', courses: false })

  // 9. Staff with till roles (no PINs: D3). Two servers and a manager who can close the day.
  const roles = await call('GET', '/api/pos/roles')
  const roleList = Array.isArray(roles) ? roles : roles.roles || []
  const serverRole = roleList.find(x => x.name === 'Server')
  const managerRole = roleList.find(x => x.name === 'Manager')
  if (!serverRole || !managerRole) throw new Error('The tenant has no Server or Manager till role')
  const staff = { servers: [], manager: null }
  for (const name of s.staff.servers) {
    const p = await call('POST', `/api/rota/venues/${V}/staff`, { name })
    await call('PUT', `/api/pos/venues/${V}/staff/${p.id}/pos`, { pos_role_id: serverRole.id })
    staff.servers.push(p.id)
  }
  const boss = await call('POST', `/api/rota/venues/${V}/staff`, { name: s.staff.manager })
  await call('PUT', `/api/pos/venues/${V}/staff/${boss.id}/pos`, { pos_role_id: managerRole.id })
  staff.manager = boss.id

  // 10. A kitchen station, linked from the start in the flow in use.
  const station = await call('POST', `/api/pos/venues/${V}/kds-stations`, { name: 'Kitchen', kind: 'prep' })
  const withFlows = await call('GET', `/api/pos/venues/${V}/setup`)
  const flowId = withFlows.kds_active_flow_id || withFlows.kds_flows?.[0]?.id
  if (!flowId) throw new Error('The venue has no kitchen flow')
  await call('PUT', `/api/pos/kds-flows/${flowId}`, {
    links: [{ from: null, to: station.id, targets: [] }],
    layout: { start: { x: 28, y: 28 }, [station.id]: { x: 378, y: 28 } },
  })

  // 11. The devices: settings given at link, never changed.
  log('set-up: pairing the till, the counter and the kitchen screen')
  // Each device on its own base (9.3, set-up step 5); its socket opens there.
  const till = await pairDevice({ http, office, venueId: V, app: 'terminal', name: 'Till', settings: { mode: 'table', revenue_stream_id: stream.id }, who: actor('till', 10, pin('till')) })
  const counter = await pairDevice({ http, office, venueId: V, app: 'terminal', name: 'Counter', settings: { mode: 'counter', revenue_stream_id: stream.id }, who: actor('counter', 11, pin('counter')) })
  const kitchen = await pairDevice({ http, office, venueId: V, app: 'kds', name: 'Kitchen', settings: { station_ids: [station.id] }, who: actor('kitchen', 12, pin('kitchen')) })
  for (const d of [till, counter, kitchen]) await d.loadConfig()
  for (const d of [till, counter, kitchen]) await d.openSocket(http.baseOf(d.who))

  // 12. The snapshot for A1.
  const snapshot = await call('GET', `/api/pos/venues/${V}/setup`)

  return {
    office, tenantId: tenant.id, tenantSlug: tag, venueId: V, timezone: s.venue.timezone,
    tables, unallocated, combos, menuId: made.id, streamId: stream.id,
    eatIn: eatIn.id, takeOut: takeOut.id, staff, stationId: station.id, flowId,
    devices: { till, counter, kitchen }, snapshot,
  }
}
