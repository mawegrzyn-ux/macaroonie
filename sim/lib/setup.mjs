// The set-up, through the admin API only, as an owner would (docs/SIMULATOR.md
// D9, 9.3 set-up for a chain): the tenant once (with the one tenant-wide menu,
// saved whole and published, and the till roles and order types read), then
// each venue in two passes: every office write first (setupVenueOffice), then
// every device paired (pairVenue, D3), so the pos.config signal a menu write
// sends to every venue with devices reaches none during set-up. A
// single-venue scenario is a chain of one and runs the same steps.

import { menuSaveBody } from '../../shared/menuSave.js'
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

const listOf = (answer, key) => (Array.isArray(answer) ? answer : answer?.[key] || [])

/**
 * The tenant, once (no tenant header): it seeds till roles, courses, tax
 * rates and order types. Then the menu, tenant-wide (no venue), saved whole
 * and published; the till roles and order types read. who: the chain's own
 * office actor (block 0).
 */
export async function setupTenant({ http, name, slug, menu, log, who }) {
  const office = makeOffice(http, who)
  const call = office.call
  log('set-up: tenant ' + slug)
  const tenant = await call('POST', '/api/platform/tenants', { name, slug, auto_provision: false }, { noTenant: true })
  office.tenant = tenant.id

  log('set-up: the menu, tenant-wide')
  const made = await call('POST', '/api/menus', { name: menu.name, slug: 'sim-menu' })
  const full = await call('GET', `/api/menus/${made.id}`)
  full.sections = menu.sections.map(sec => ({
    title: sec.title,
    items: sec.items.map(d => ({ name: d.name, price_pence: d.price_pence, is_orderable: true })),
  }))
  await call('PATCH', `/api/menus/${made.id}`, menuSaveBody(full))
  await call('POST', `/api/menus/${made.id}/publish`, {})

  const roles = listOf(await call('GET', '/api/pos/roles'), 'roles')
  const serverRole = roles.find(x => x.name === 'Server')
  const managerRole = roles.find(x => x.name === 'Manager')
  if (!serverRole || !managerRole) throw new Error('The tenant has no Server or Manager till role')
  const types = listOf(await call('GET', '/api/order-types'), 'order_types')
  const eatIn = types.find(t => t.name === 'Eat in')
  const takeOut = types.find(t => t.name === 'Take out')
  if (!eatIn || !takeOut) throw new Error('The tenant has no Eat in or Take out order type')
  // Online collection orders' type (S3a), named as an owner's set-up names it.
  const collection = types.find(t => t.name === 'Collection')

  return {
    office, tenantId: tenant.id, tenantSlug: slug, menuId: made.id,
    serverRole: serverRole.id, managerRole: managerRole.id, eatIn: eatIn.id, takeOut: takeOut.id,
    collection: collection?.id || null,
  }
}

/** Whether a venue's scenario has online orders (S3a): only then is ordering set up. */
export const hasOnline = s => (s?.guests?.online || 0) > 0

/** Whether a venue's scenario has kiosk orders (S3a): only then are kiosks and their card machines made. */
export const hasKiosk = s => (s?.guests?.kiosk || 0) > 0

/** How many kiosks a venue has: the template's devices.kiosks, one by default when it has kiosk orders, else none. */
export const kioskCount = s => (hasKiosk(s) ? (s.devices?.kiosks || 1) : 0)

/** The payment methods an online venue offers (9.4 story 1). */
export const ONLINE_METHODS = ['pay_at_venue', 'demo']

/**
 * The ordering settings body, every key (orders.js SettingsBody). Hours: on
 * a scenario clock the scenario's ordering windows on that weekday (Friday
 * is day 5; days are 0 Sunday to 6 Saturday), else 00:00 to 23:59 every day,
 * so asap is open at any hour on the real clock.
 */
export function orderingBody(s, { clock = null, streamId, collectionId }) {
  const o = s.ordering || {}
  const windows = (o.hours || [['00:00', '23:59']]).map(([open, close]) => ({ open, close }))
  const hours = clock && o.hours
    ? [{ day: clock.weekday % 7, windows }]
    : [0, 1, 2, 3, 4, 5, 6].map(day => ({ day, windows: [{ open: '00:00', close: '23:59' }] }))
  return {
    is_enabled: true,
    is_paused: false,
    pause_message: null,
    hours,
    allow_asap: true,
    lead_time_mins: o.lead_time_mins ?? 15,
    slot_interval_mins: o.slot_interval_mins ?? 15,
    max_orders_per_slot: null,
    max_days_ahead: 0,
    min_order_pence: 0,
    auto_accept: true,
    order_type_ids: { collection: collectionId, delivery: null, eat_in: null },
    revenue_stream_id: streamId,
    tips_enabled: false,
    tip_percents: [10, 12, 15],
    payment_methods: ONLINE_METHODS,
    collection_instructions: null,
    confirmation_note: null,
  }
}

/**
 * Pass 1's online set-up for one venue (9.4 story 1): the ordering settings,
 * the menu put online by Menus > Menu times (the only route that does), then
 * the settings read back (the PUT drops a payment method it does not know
 * without an error, so A1 checks both were kept, and that the menu is online).
 */
export async function setupOnline({ office, venueId, scenario: s, clock, streamId, collectionId, menuId }) {
  if (!collectionId) throw new Error('The tenant has no Collection order type')
  const body = orderingBody(s, { clock, streamId, collectionId })
  await office.call('PUT', `/api/orders/settings/${venueId}`, body)
  await office.call('PUT', `/api/menu-times/venues/${venueId}`, { rows: [{ menu_id: menuId, web: { use: 'menu' } }] })
  const read = await office.call('GET', `/api/orders/settings/${venueId}`)
  return { sent: body, settings: read?.settings || null, online_menus: (read?.online_menus || []).map(m => m.id) }
}

/**
 * Pass 1 for one venue: S1's steps 2 to 10 by the venue's own office (who),
 * in the tenant. The venue (on its template's zone, so venue time differs
 * from the API's UTC); a section, the tables, one combination; open every
 * day; the booking rules; the till set-up page read (it makes the till's
 * settings); a revenue stream naming the shared menu; staff with till roles
 * (no PINs: D3); a kitchen station linked from the start in the venue's own
 * flow. Returns the venue's ids for the actors.
 */
export async function setupVenueOffice({ http, tenant, scenario: s, name, slug, log, who, clock = null }) {
  const office = makeOffice(http, who)
  office.tenant = tenant.tenantId
  const call = office.call

  log(`set-up: ${name}: venue, tables, schedule, rules`)
  const venue = await call('POST', '/api/venues', { name, slug, timezone: s.venue.timezone, currency: s.venue.currency || 'GBP' })
  const V = venue.id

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
  const unallocated = listOf(await call('GET', `/api/venues/${V}/tables`), 'tables').filter(t => t.is_unallocated).map(t => t.id)
  const combos = {}
  for (const c of listOf(await call('GET', `/api/venues/${V}/combinations`), 'combinations')) {
    combos[c.id] = c.table_ids || (c.members || []).map(m => m.table_id || m.id)
  }

  // Open every day: the template first, then its sitting.
  const S = `/api/venues/${V}/schedule`
  for (let dow = 0; dow < 7; dow++) {
    await call('PUT', `${S}/template/${dow}`, { is_open: true, slot_interval_mins: s.service.slot_mins })
    await call('POST', `${S}/template/${dow}/sittings`, { opens_at: s.service.opens, closes_at: s.service.closes, name: 'Dinner', default_max_covers: s.service.max_covers || 200 })
  }

  // Booking rules, all fourteen fields: no deposits, no unconfirmed flow, no buffer.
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

  log(`set-up: ${name}: till`)
  await call('GET', `/api/pos/venues/${V}/setup`)
  // A revenue stream selling the chain's one menu (no venue has one by default).
  const stream = await call('POST', `/api/pos/venues/${V}/revenue-streams`, { name: 'Restaurant', menu_ids: [tenant.menuId], covers: 'ask', courses: false })

  const staff = { servers: [], manager: null }
  for (const person of s.staff.servers) {
    const p = await call('POST', `/api/rota/venues/${V}/staff`, { name: person })
    await call('PUT', `/api/pos/venues/${V}/staff/${p.id}/pos`, { pos_role_id: tenant.serverRole })
    staff.servers.push(p.id)
  }
  const boss = await call('POST', `/api/rota/venues/${V}/staff`, { name: s.staff.manager })
  await call('PUT', `/api/pos/venues/${V}/staff/${boss.id}/pos`, { pos_role_id: tenant.managerRole })
  staff.manager = boss.id

  const station = await call('POST', `/api/pos/venues/${V}/kds-stations`, { name: 'Kitchen', kind: 'prep' })
  const withFlows = await call('GET', `/api/pos/venues/${V}/setup`)
  const flowId = withFlows.kds_active_flow_id || withFlows.kds_flows?.[0]?.id
  if (!flowId) throw new Error('The venue has no kitchen flow')
  await call('PUT', `/api/pos/kds-flows/${flowId}`, {
    links: [{ from: null, to: station.id, targets: [] }],
    layout: { start: { x: 28, y: 28 }, [station.id]: { x: 378, y: 28 } },
  })

  // A test card machine per kiosk (S3a, 9.4 story 5), only for a venue whose
  // scenario has kiosk orders: each kiosk names its own in pass 2.
  const cardReaders = []
  for (let i = 0; i < kioskCount(s); i++) {
    if (i === 0) log(`set-up: ${name}: kiosk card machines`)
    const r = await call('POST', `/api/pos/venues/${V}/card-readers`, { provider: 'test', name: i ? 'Kiosk card machine ' + (i + 1) : 'Kiosk card machine' })
    cardReaders.push(r.id)
  }

  // Online collection orders (S3a), only for a venue whose scenario has them.
  let ordering = null
  if (hasOnline(s)) {
    log(`set-up: ${name}: online ordering`)
    ordering = await setupOnline({ office, venueId: V, scenario: s, clock, streamId: stream.id, collectionId: tenant.collection, menuId: tenant.menuId })
  }

  return {
    office, name, slug, tenantId: tenant.tenantId, tenantSlug: tenant.tenantSlug, venueId: V, timezone: s.venue.timezone,
    tables, unallocated, combos, menuId: tenant.menuId, streamId: stream.id,
    eatIn: tenant.eatIn, takeOut: tenant.takeOut, collection: tenant.collection, staff, stationId: station.id, flowId, ordering, cardReaders,
  }
}

/** The devices a template asks for: tills and counters (one each by default), one kitchen screen and its kiosks (S3a). */
export function deviceList(s) {
  const tills = s.devices?.tills || 1
  const counters = s.devices?.counters || 1
  const out = []
  for (let i = 0; i < tills; i++) out.push({ key: i ? 'till-' + (i + 1) : 'till', role: 'till', name: i ? 'Till ' + (i + 1) : 'Till', app: 'terminal', mode: 'table' })
  for (let i = 0; i < counters; i++) out.push({ key: i ? 'counter-' + (i + 1) : 'counter', role: 'counter', name: i ? 'Counter ' + (i + 1) : 'Counter', app: 'terminal', mode: 'counter' })
  out.push({ key: 'kitchen', role: 'kitchen', name: 'Kitchen', app: 'kds' })
  for (let i = 0; i < kioskCount(s); i++) out.push({ key: i ? 'kiosk-' + (i + 1) : 'kiosk', role: 'kiosk', name: i ? 'Kiosk ' + (i + 1) : 'Kiosk', app: 'kiosk', reader: i })
  return out
}

/**
 * Pass 2 for one venue: its devices paired (settings given at link, never
 * changed), each on its own actor and base (whoOf(key, role)), their configs
 * loaded and sockets opened on their bases; then the snapshot for A1 (S1's
 * step 12). Fills v.devices (by key), v.tills, v.counters and v.kiosks. A
 * kiosk's settings name the venue's stream and its own test card machine
 * (9.4 story 5); its config (read here, once) is the kiosk's.
 */
export async function pairVenue({ http, v, scenario: s, log, whoOf }) {
  log(`set-up: ${v.name}: pairing ` + deviceList(s).map(d => d.name).join(', '))
  const devices = {}
  for (const d of deviceList(s)) {
    const settings = d.app === 'kds' ? { station_ids: [v.stationId] }
      : d.app === 'kiosk' ? { revenue_stream_id: v.streamId, card_reader: v.cardReaders[d.reader] }
        : { mode: d.mode, revenue_stream_id: v.streamId }
    devices[d.key] = await pairDevice({ http, office: v.office, venueId: v.venueId, app: d.app, name: d.name, settings, who: whoOf(d.key, d.role) })
    if (d.app === 'kiosk') Object.assign(devices[d.key], { key: d.key, reader: v.cardReaders[d.reader] })
  }
  for (const d of Object.values(devices)) await d.loadConfig()
  for (const d of Object.values(devices)) await d.openSocket(http.baseOf(d.who))
  v.devices = devices
  v.tills = deviceList(s).filter(d => d.role === 'till').map(d => devices[d.key])
  v.counters = deviceList(s).filter(d => d.role === 'counter').map(d => devices[d.key])
  v.kiosks = deviceList(s).filter(d => d.role === 'kiosk').map(d => devices[d.key])
  v.snapshot = await v.office.call('GET', `/api/pos/venues/${v.venueId}/setup`)
  return v
}
