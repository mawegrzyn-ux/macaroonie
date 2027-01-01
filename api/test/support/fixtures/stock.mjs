// Stock (migration 287; inventory phase 4a, migrations 305 to 307): an item
// with a unit of its own and a supplier pack, two storage areas (renamed,
// ordered, with their items), a key-item list, the stock settings and the
// venue's count day; a full count drafted, counted in two units in an
// area, the area done, submitted with zeros confirmed and approved; a quick
// count (Pepper's count_stock) and a key-item count from the list
// (cancelled); an adjustment and its reversal; the reads (on hand, an
// item's ledger, Today's tasks). Phase 4b (migrations 308 and 309): a waste
// reason (added, renamed, ordered) and an entry of the item, its preview,
// the day's list and the summary, a second entry undone; a transfer from the
// first venue to the second, received with a difference, and another sent
// and cancelled; the transfers lists. Phase 5 (migration 311), late, after the
// till's, kiosk's and online orders' sales: the venue's day of usage worked out
// by Recompute (stock_usage_days, dish_cost_days, the day's mark and the
// venue's run), the Usage tab and Menu margins' Sold tab read. Phase 6a
// (migration 312), late too: the variance band saved, a second full count
// approved (the period since the first: stock_periods), its variance, an
// item's evidence, key items and by venue read, the period closed, an item
// reviewed (stock_variance_reviews), reopened with a note and closed again;
// then a late sale on its last day (stock_usage_late and its items: written
// here, only the usage job makes them when a sale reaches a closed day late,
// as api/test/stock-variance.test.mjs does) read back through the current
// period's variance and the item's ledger. Phase 6b (migration 313), late:
// the week's food cost line, margin by menu, the newest period's variance,
// the dishes over target, Home's set-up gaps, the Overview tile, a stock widget, and the cost
// targets sweep with the targets low for a moment (cost_target_states). Phase 9a (migrations 319 and
// 320), late: the buffer saved as it is by default and the stock supplier's suggested order read (the
// order form's Suggest is purchasing's fixture: a draft's lines suggested and kept). Wave 11 (migrations 414
// and 415): a prep recipe of its own kept as stock, a batch of it logged and another undone, a second recipe
// kept, stopped and kept again; late, a kitchen label printed on the hub's printer (hub.mjs).
import { sql, getApp } from '../app.mjs'

export const order = 87
// Phase 5: usage from sales is worked out after the till's and online orders' sales (fillLate).
export const lateOrder = 175

// The tenant sweep's id kinds for this area's named id parameters.
export const kinds = {
  areaId: ['stock_areas'],
  reasonId: ['waste_reasons'],
  wasteId: ['stock_waste'],
  transferId: ['stock_transfers'],
  productionId: ['stock_production'],
  kitchenId: ['central_kitchens'],
  askId: ['kitchen_asks'],
  keepId: ['food_keeps'],
  readyId: ['work_ready'],
  levelId: ['work_levels'],
}

export async function fill(ctx) {
  const { V, mark, ids, step, post, put, patch, get } = ctx
  const item = await step('stock item', () => post('/api/inventory/items', { name: mark + ' Chicken thighs', base_unit: 'g', storage: 'chilled' }))
  if (!item) return
  await step('stock item unit', () => post(`/api/inventory/items/${item.id}/units`, { name: 'tray', base_qty: 2500 }))
  const supplier = await step('stock supplier', () => post('/api/suppliers', { name: mark + ' Poultry Co', send_method: 'print' }))
  if (supplier) await step('stock item price', () => post(`/api/inventory/items/${item.id}/quotes`, { supplier_id: supplier.id, pack_name: 'Case', pack_count: 4, pack_qty: 2.5, pack_unit: 'kg', price: 38 }))
  if (supplier) ids.stockSupplier = supplier.id
  ids.stockItem = item.id

  // Storage areas, ordered, with their items (an item may be in two).
  const walkIn = await step('stock area', () => post(`/api/stock/venues/${V}/areas`, { name: mark + ' Walk-in' }))
  const dry = await step('stock second area', () => post(`/api/stock/venues/${V}/areas`, { name: mark + ' Dry store' }))
  if (!walkIn || !dry) return
  ids.stockArea = walkIn.id
  await step('stock area rename', () => patch('/api/stock/areas/' + walkIn.id, { name: mark + ' Walk-in fridge' }))
  await step('stock areas order', () => put(`/api/stock/venues/${V}/areas/order`, { ids: [dry.id, walkIn.id] }))
  await step('stock area items', () => put(`/api/stock/areas/${walkIn.id}/items`, { item_ids: [item.id] }))
  await step('stock second area items', () => put(`/api/stock/areas/${dry.id}/items`, { item_ids: [item.id] }))

  // A key-item list, the settings, the venue's count day.
  const list = await step('stock key list', () => post('/api/stock/key-lists', { name: mark + ' Proteins', item_ids: [item.id], venue_id: null }))
  if (list) {
    ids.stockKeyList = list.id
    await step('stock key list save', () => put('/api/stock/key-lists/' + list.id, { name: mark + ' Proteins', item_ids: [item.id], venue_id: null }))
  }
  await step('stock settings', () => put('/api/stock/settings', { second_person_approves: false, blind_count: false, refunds_return_stock: false }))
  await step('stock venue settings', () => put(`/api/stock/venues/${V}/settings`, { rota: [{ weekday: 1, kind: list ? 'key' : 'full', key_list_id: list?.id ?? null }], par_mode: null }))

  // A full count: drafted, a line in two units in an area, the area done, submitted (zeros confirmed), approved.
  const count = await step('stock count start', () => post(`/api/stock/venues/${V}/counts`, { kind: 'full', note: mark + ' Monday count' }))
  if (count) {
    ids.stockCount = count.id
    await step('stock count note', () => patch('/api/stock/counts/' + count.id, { note: mark + ' Monday close' }))
    const line = await step('stock count line', () => put(`/api/stock/counts/${count.id}/lines`, {
      item_id: item.id, area_id: walkIn.id, entries: [{ qty: 2, unit: 'tray' }, { qty: 400, unit: 'g' }],
    }))
    if (line?.line) ids.stockCountLine = line.line.id
    await step('stock count area done', () => post(`/api/stock/counts/${count.id}/areas/${walkIn.id}`, { done: true }))
    await step('stock count read', () => get('/api/stock/counts/' + count.id))
    await step('stock count submit', () => post(`/api/stock/counts/${count.id}/submit`, { all_zero: true }))
    await step('stock count approve', () => post(`/api/stock/counts/${count.id}/approve`, {}))
  }
  // A quick count of one item (Pepper's count_stock, the old count sheet), approved at once by the owner.
  const quick = await step('stock quick count', () => post(`/api/stock/venues/${V}/counts`, { lines: [{ item_id: item.id, qty: 5.5, unit: 'kg' }], note: mark + ' spot check' }))
  // Wave 6 (inventory.count-undo): its approval undone, then approved again.
  if (quick?.id) {
    await step('stock count undo approval', () => post(`/api/stock/counts/${quick.id}/undo-approval`, { note: mark + ' approved too soon' }))
    await step('stock count approve again', () => post(`/api/stock/counts/${quick.id}/approve`, {}))
  }
  // A key-item count from the list (the plain form's save), then cancelled.
  if (list) {
    const key = await step('stock key count', () => post(`/api/stock/venues/${V}/key-counts`, { key_list_id: list.id, note: mark + ' proteins' }))
    if (key) await step('stock key count cancel', () => post(`/api/stock/counts/${key.id}/cancel`, {}))
  }
  // An adjustment and its reversal.
  const adj = await step('stock adjustment', () => post(`/api/stock/venues/${V}/adjustments`, { item_id: item.id, qty: -500, unit: 'g', reason: mark + ' dropped tray', note: null }))
  if (adj) {
    ids.stockAdjustment = adj.id
    await step('stock adjustment reverse', () => post(`/api/stock/adjustments/${adj.id}/reverse`, {}))
  }
  // Waste (phase 4b): a reason of the group's, an entry of the item and its preview, one undone.
  const reason = await step('waste reason', () => post('/api/stock/waste-reasons', { name: mark + ' Fridge failed', kind: 'spoilage' }))
  if (reason) {
    ids.wasteReason = reason.id
    await step('waste reason save', () => put('/api/stock/waste-reasons/' + reason.id, { name: mark + ' Fridge failed', kind: 'spoilage', is_active: true }))
    const all = await step('waste reasons', () => get('/api/stock/waste-reasons'))
    if (all) await step('waste reasons order', () => put('/api/stock/waste-reasons/order', { ids: all.map(r => r.id).reverse() }))
    const body = { what: 'item', item_id: item.id, qty: 1, unit: 'tray', reason_id: reason.id, note: mark + ' fridge at 9C' }
    await step('waste preview', () => post(`/api/stock/venues/${V}/waste/preview`, body))
    const w = await step('waste entry', () => post(`/api/stock/venues/${V}/waste`, body))
    if (w) {
      ids.stockWaste = w.id
      ids.stockWasteItem = w.items?.[0]?.item_id
    }
    const undone = await step('waste entry to undo', () => post(`/api/stock/venues/${V}/waste`, { ...body, qty: 200, unit: 'g' }))
    if (undone) await step('waste undo', () => post(`/api/stock/waste/${undone.id}/undo`, {}))
  }
  await step('waste pickers', () => get(`/api/stock/venues/${V}/waste/pickers`))
  await step('waste day', () => get(`/api/stock/venues/${V}/waste`))
  await step('waste summary', () => get(`/api/stock/venues/${V}/waste/summary?by=item`))

  // Transfers (phase 4b): to the second venue, received a little short; another sent and cancelled.
  if (ids.venue2) {
    const t = await step('stock transfer', () => post(`/api/stock/venues/${V}/transfers`, { to_venue_id: ids.venue2, lines: [{ item_id: item.id, qty: 2, unit: 'tray' }], note: mark + ' for the weekend' }))
    if (t) {
      ids.stockTransfer = t.id
      await step('stock transfer read', () => get('/api/stock/transfers/' + t.id))
      await step('stock transfer receive', () => post(`/api/stock/transfers/${t.id}/receive`, { lines: [{ line_id: t.lines[0].id, qty: 4.5, unit: 'kg' }], note: mark + ' half a kilo short' }))
    }
    const c = await step('stock transfer to cancel', () => post(`/api/stock/venues/${V}/transfers`, { to_venue_id: ids.venue2, item_id: item.id, qty: 1, unit: 'kg' }))
    if (c) await step('stock transfer cancel', () => post(`/api/stock/transfers/${c.id}/cancel`, {}))
    // Wave 6: a transfer changed once sent, received in two goes; another cancelled as a mistake.
    const p = await step('stock transfer in parts', () => post(`/api/stock/venues/${V}/transfers`, { to_venue_id: ids.venue2, item_id: item.id, qty: 2, unit: 'kg' }))
    if (p) {
      const e = await step('stock transfer change', () => put('/api/stock/transfers/' + p.id, { to_venue_id: ids.venue2, lines: [{ item_id: item.id, qty: 3, unit: 'kg' }], note: mark + ' three now' }))
      const line = e?.lines?.[0]?.id || p.lines[0].id
      await step('stock transfer part', () => post(`/api/stock/transfers/${p.id}/receive`, { lines: [{ line_id: line, qty: 1, unit: 'kg' }], final: false }))
      await step('stock transfer rest', () => post(`/api/stock/transfers/${p.id}/receive`, { lines: [{ line_id: line, qty: 2, unit: 'kg' }] }))
    }
    const m = await step('stock transfer by mistake', () => post(`/api/stock/venues/${V}/transfers`, { to_venue_id: ids.venue2, item_id: item.id, qty: 1, unit: 'kg' }))
    if (m) await step('stock transfer mistake', () => post(`/api/stock/transfers/${m.id}/cancel`, { mistake: true }))
    await step('stock transfers', () => get(`/api/stock/venues/${V}/transfers`))
  }

  // Wave 11 (inventory.production): a prep recipe kept as stock, a batch made, one undone; another kept and stopped.
  const prep = name => post('/api/recipes', { name: ctx.mark + ' ' + name, kind: 'prep', status: 'live', yield_qty: 1, yield_unit: 'kg', shelf_life_hours: 72, lines: [{ item_id: item.id, qty: 1.2, unit: 'kg' }] })
  const base = await step('stock prep recipe', () => prep('Chicken base'))
  if (base) {
    ids.stockBatchRecipe = base.id
    await step('stock prep keep', () => put('/api/stock/production/recipes/' + base.id, { keep: true }))
    await step('stock prep preview', () => post(`/api/stock/venues/${V}/production/preview`, { recipe_id: base.id, qty: 1, unit: 'batch' }))
    const made = await step('stock prep batch', () => post(`/api/stock/venues/${V}/production`, { recipe_id: base.id, qty: 1, unit: 'batch', note: mark + ' for the weekend' }))
    if (made) ids.stockProduction = made.id
    const wrong = await step('stock prep batch to undo', () => post(`/api/stock/venues/${V}/production`, { recipe_id: base.id, qty: 500, unit: 'g' }))
    if (wrong) await step('stock prep undo', () => post(`/api/stock/production/${wrong.id}/undo`, {}))
    const second = await step('stock second prep recipe', () => prep('Chicken stock'))
    if (second) {
      await step('stock second prep keep', () => put('/api/stock/production/recipes/' + second.id, { keep: true }))
      await step('stock second prep stop', () => put('/api/stock/production/recipes/' + second.id, { keep: false }))
      // Kept again, so no stock item is left switched off for a later test to count.
      await step('stock second prep keep again', () => put('/api/stock/production/recipes/' + second.id, { keep: true }))
    }
    await step('stock prep read', () => get(`/api/stock/venues/${V}/production`))
  }

  // The reads: on hand, the item's ledger, Today's tasks, the counts.
  await step('stock on hand', () => get('/api/stock/venues/' + V))
  await step('stock ledger', () => get(`/api/stock/venues/${V}/items/${item.id}/moves`))
  await step('stock today', () => get(`/api/stock/venues/${V}/today?date=2026-10-19`))
  await step('stock counts', () => get(`/api/stock/venues/${V}/counts`))
}

export async function fillLate(ctx) {
  await fillUsageAndVariance(ctx)
  await fillFoodCost(ctx)
  await fillForecast(ctx)
  await fillLabels(ctx)
  await fillReady(ctx)
  await fillPrepList(ctx)
  await fillKitchen(ctx)
}

// A central kitchen (inventory.central-kitchen, migration 420), late: the second venue supplies the first with an
// item of its own, so nothing another test orders or counts changes. Asked, changed, part sent, closed; one left
// waiting; one cancelled.
async function fillKitchen(ctx) {
  const { V, mark, ids, step, get, post, put } = ctx
  const item = await step('kitchen item', () => post('/api/inventory/items', { name: mark + ' Roast base', base_unit: 'g', storage: 'chilled' }))
  if (!item) return
  await step('kitchen set-up', () => put(`/api/stock/venues/${ids.venue2}/kitchen/setup`, { is_active: true, delivery_days: [], lead_days: 1, cutoff_time: null, items: [{ item_id: item.id, keep_base: 500 }], venue_ids: [V] }))
  const seen = await step('kitchens', () => get(`/api/purchasing/venues/${V}/kitchens`))
  const kitchen = seen?.kitchens[0]
  if (!kitchen) return
  const url = `/api/purchasing/venues/${V}/kitchens/${kitchen.id}`
  const form = await step('kitchen form', () => get(url))
  const days = (form?.days || []).map(d => d.day)
  const ask = (n, qty) => step('kitchen ask ' + n, () => post(url + '/asks', { day: days[n], lines: [{ item_id: item.id, qty, unit: 'kg' }], note: mark + ' ask ' + n }))
  const a = await ask(1, 5)
  const b = a && await step('kitchen ask change', () => put('/api/purchasing/kitchen-asks/' + a.id, { day: days[1], lines: [{ item_id: item.id, qty: 4, unit: 'kg' }], note: mark + ' four now', version: a.version }))
  if (b) await step('kitchen send', () => post(`/api/stock/venues/${ids.venue2}/transfers`, { to_venue_id: V, lines: [{ item_id: item.id, qty: 3, unit: 'kg' }], note: mark + ' from the kitchen', ask: { id: b.id, version: b.version, rest: 'none' } }))
  await ask(2, 2)
  const c = await ask(3, 1)
  if (c) await step('kitchen ask cancel', () => post(`/api/purchasing/kitchen-asks/${c.id}/cancel`, { version: c.version }))
  const list = await step('kitchen list', () => get(`/api/stock/venues/${ids.venue2}/kitchen`))
  const open = list?.asks.find(x => x.state === 'asked')
  if (open) await step('kitchen close', () => post(`/api/stock/venues/${ids.venue2}/kitchen/asks/${open.id}/close`, { version: open.version, note: mark + ' none left' }))
  await ask(2, 2)
  await step('kitchen suggest', () => get(url + '/suggest'))
  await step('kitchen set-up read', () => get(`/api/stock/venues/${ids.venue2}/kitchen/setup`))
}

// How long food keeps and the containers of it (migration 450), late, for its label's printer: a thawed tray on
// the list, one used and put back, one thrown away; a figure for a prep recipe set and taken away.
async function fillReady(ctx) {
  const { V, step, get, post, put, c, ids, made } = ctx
  if (!ids.stockItem) return
  await step('keep', () => put('/api/stock/keeps', { item_id: ids.stockItem, state: 'thawed', ready_after_mins: 1440, keeps_mins: 2880, counted_from: 'ready', top_up: 'never' }))
  if (ids.stockBatchRecipe) {
    const k = await step('keep for a prep', () => put('/api/stock/keeps', { recipe_id: ids.stockBatchRecipe, state: 'out', keeps_mins: 120 }))
    if (k) await step('keep removed', () => c.delete('/api/stock/keeps/' + k.id))
  }
  await step('keeps read', () => get('/api/stock/keeps'))
  const url = `/api/stock/venues/${V}/ready`
  await step('ready pickers', () => get(url + '/pickers'))
  await step('ready preview', () => post(url + '/preview', { item_id: ids.stockItem, state: 'thawed' }))
  const logged = await step('ready log', () => post(url, { item_id: ids.stockItem, state: 'thawed', containers: 3, holds_qty: 2.5, holds_unit: 'kg' }))
  if (!logged) return
  const [a, b, thrown] = logged.rows
  ids.ready = a.id
  await step('ready used', () => post(url + '/end', { ids: [b.id], how: 'used' }))
  await step('ready put back', () => post(url + '/reopen', { ids: [b.id] }))
  await step('ready sooner', () => post(url + '/sooner', { ids: [b.id], use_by: new Date(new Date(b.ready_at).getTime() + 3600_000).toISOString() }))
  await step('ready thrown', () => post(url + '/end', { ids: [thrown.id], how: 'thrown' }))
  await step('ready read', () => get(url))
  if (!made.printer) return
  const job = await step('ready label', () => post(`${url}/${a.id}/label`, { printer_id: made.printer.id }))
  if (job) await step('ready label printed', () => sql`UPDATE pos_print_jobs SET status = 'printed', printed_at = now() WHERE id = ${job.id} AND tenant_id = ${ctx.tenantId} RETURNING id`)
}

// The prep and thaw list (migration 451), late: trays to have thawed, this venue's own amount and a count of what is
// there; one of a prep recipe changed and taken away.
async function fillPrepList(ctx) {
  const { V, step, get, post, put, c, ids } = ctx
  if (!ids.stockItem) return
  const every = n => [n, n, n, n, n, n, n]
  const level = await step('prep level', () => post('/api/stock/prep-levels', { item_id: ids.stockItem, state: 'thawed', amounts: every(4), need_at: '11:00', each_qty: 2.5, each_unit: 'kg' }))
  if (!level) return
  ids.prepLevel = level.id
  const own = `/api/stock/venues/${V}/prep-levels/${level.id}`
  await step('prep level of the venue', () => put(own, { amounts: every(6), need_at: '10:00' }))
  const list = await step('prep list', () => get(`/api/stock/venues/${V}/prep-list`))
  const line = list?.lines.find(l => l.level_id === level.id)
  if (line) await step('prep count', () => put(`/api/stock/venues/${V}/prep-list/${level.id}/count`, { day: line.day, left: 1 }))
  await step('prep levels read', () => get(`/api/stock/venues/${V}/prep-levels`))
  if (!ids.stockBatchRecipe) return
  const made = { recipe_id: ids.stockBatchRecipe, state: 'made', amounts: every(2), need_at: '11:00' }
  const second = await step('prep level of a recipe', () => post('/api/stock/prep-levels', made))
  if (!second) return
  await step('prep level changed', () => put('/api/stock/prep-levels/' + second.id, { ...made, amounts: every(3) }))
  await step('prep level removed', () => c.delete('/api/stock/prep-levels/' + second.id))
}

// A guest's food label (inventory.labels, migration 415), late: what is missing on one of a dish on a live menu.
// (A label that prints is fillReady()'s.)
async function fillLabels(ctx) {
  const { V, step, get, post } = ctx
  const pickers = await step('label pickers', () => get(`/api/stock/venues/${V}/labels/pickers`))
  const [dish] = pickers?.dishes || []
  if (dish) await step('label preview', () => post(`/api/stock/venues/${V}/labels/preview`, { dish_id: dish.id, options: [] }))
}

// The forecast and the suggested order (phase 9a, migrations 319 and 320), late: after usage from sales
// is worked out. The buffer saved as it is by default (10%, so nothing later reads another figure), the
// group's buffer read, and the stock supplier's suggestion at the venue (what Pepper's suggested_order reads).
async function fillForecast(ctx) {
  const { V, step, get, put, ids } = ctx
  await step('stock forecast settings', () => put('/api/stock/forecast-settings', { buffer_pct: 10 }))
  await step('stock forecast settings read', () => get('/api/stock/forecast-settings'))
  if (ids.stockSupplier) await step('stock suggested order', () => get(`/api/stock/venues/${V}/suggested-order?supplier_id=${ids.stockSupplier}`))
}

async function fillUsageAndVariance(ctx) {
  const { V, step, post, get } = ctx
  // Usage from sales (phase 5): the venue's last days worked out now from what the fixtures sold, then read.
  const u = await step('stock usage', () => get(`/api/stock/venues/${V}/usage`))
  if (!u) return
  const from = new Date(Date.parse(u.today) - 6 * 86400000).toISOString().slice(0, 10)
  await step('stock usage recompute', () => post(`/api/stock/venues/${V}/usage/recompute`, { from, to: u.today }))
  await step('stock usage read', () => get(`/api/stock/venues/${V}/usage?from=${from}&to=${u.today}`))
  await step('menu margins sold', () => get(`/api/menu-margins/sold?venue_id=${V}&from=${from}&to=${u.today}`))

  // Variance (phase 6a, migration 312): a second full count approved makes the period since the first;
  // its variance, an item's evidence, key items, by venue; the band; closed, reviewed, reopened with a
  // note and closed again (so its figures are frozen for the reports).
  await step('stock variance band', () => ctx.put('/api/stock/variance-settings', { band_pct: 1, item_pct: 3, item_pounds: 50 }))
  const count = await step('stock closing count', () => post(`/api/stock/venues/${V}/counts`, { kind: 'full', note: ctx.mark + ' month end' }))
  if (!count) return
  const sheet = await step('stock closing count read', () => get('/api/stock/counts/' + count.id))
  const itemId = sheet && Object.keys(sheet.items || {})[0]
  if (itemId) await step('stock closing count line', () => ctx.put(`/api/stock/counts/${count.id}/lines`, { item_id: itemId, area_id: null, entries: [{ qty: 4, unit: 'kg' }] }))
  await step('stock closing count submit', () => post(`/api/stock/counts/${count.id}/submit`, { all_zero: true }))
  const approved = await step('stock closing count approve', () => post(`/api/stock/counts/${count.id}/approve`, {}))
  const periodId = approved?.periods_made?.[0]
  await step('stock periods', () => get(`/api/stock/venues/${V}/periods`))
  await step('stock variance current', () => get(`/api/stock/venues/${V}/variance?period=current`))
  await step('stock variance key', () => get(`/api/stock/venues/${V}/variance/key`))
  if (!periodId) return
  ctx.ids.stockPeriod = periodId
  await step('stock variance', () => get(`/api/stock/venues/${V}/variance?period=${periodId}`))
  if (itemId) {
    await step('stock variance item', () => get(`/api/stock/venues/${V}/variance/items/${itemId}?period=${periodId}`))
    await step('stock variance by venue', () => get(`/api/stock/variance/by-venue?item=${itemId}`))
  }
  await step('stock period close', () => post(`/api/stock/periods/${periodId}/close`, {}))
  if (itemId) await step('stock variance review', () => post(`/api/stock/periods/${periodId}/items/${itemId}/review`, { reviewed: true, note: ctx.mark + ' checked the shelf' }))
  await step('stock period reopen', () => post(`/api/stock/periods/${periodId}/reopen`, { note: ctx.mark + ' a delivery was booked in late' }))
  await step('stock period close again', () => post(`/api/stock/periods/${periodId}/close`, {}))
  // A late sale on the closed period's last day, landing in the period running since the latest full count.
  if (itemId) {
    const late = await step('stock late sale', async () => {
      const [p] = await sql`SELECT COALESCE(days_to, to_at::date)::text AS day, to_at FROM stock_periods WHERE id = ${periodId} AND tenant_id = ${ctx.tenantId}`
      const [l] = await sql`
        INSERT INTO stock_usage_late (tenant_id, venue_id, day, closed_period_id, period_id, at, lines, net_pence, net_food_pence, cost)
        VALUES (${ctx.tenantId}, ${V}, ${p.day}::date, ${periodId}, NULL, ${p.to_at}, 1, 900, 900, 1.2)
        RETURNING id`
      await sql`
        INSERT INTO stock_usage_late_items (tenant_id, late_id, item_id, qty_base, cost_per_base)
        VALUES (${ctx.tenantId}, ${l.id}, ${itemId}, 200, 0.006)`
      return l
    })
    if (late) {
      ctx.ids.stockUsageLate = late.id
      await step('stock variance late sales', () => get(`/api/stock/venues/${V}/variance?period=current`))
      await step('stock ledger late sales', () => get(`/api/stock/venues/${V}/items/${itemId}/moves`))
    }
  }
}

// Food cost beyond the period (phase 6b, migration 313): Cash Recon's week line, the widgets' reads
// (margin by menu, the newest period's variance), Today's dishes over target, the Overview tile, a
// stock widget on a dashboard; the cost targets sweep run with the targets set low for a moment, so
// cost_target_states has a row (only the sweep writes it), then the targets put back as they were.
async function fillFoodCost(ctx) {
  const { V, step, get, post, put } = ctx
  await step('stock food cost week', () => get(`/api/stock/venues/${V}/food-cost/week`))
  await step('stock margins by menu', () => get(`/api/stock/venues/${V}/margins-by-menu`))
  await step('stock variance latest', () => get(`/api/stock/venues/${V}/variance?period=latest`))
  await step('stock cost targets', () => get(`/api/stock/venues/${V}/cost-targets`))
  await step('stock setup gaps', () => get(`/api/stock/venues/${V}/setup-gaps`))
  await step('stock overview', () => get('/api/stock/overview'))
  const dash = await step('stock widget dashboard', () => post('/api/custom-dashboards/dashboards', { venue_id: V, name: ctx.mark + ' Food cost' }))
  if (dash) await step('stock widget', () => post(`/api/custom-dashboards/dashboards/${dash.id}/widgets`, { widget_type: 'stock_food_cost' }))
  const was = await step('costing targets read', () => get('/api/menu-margins/settings'))
  if (!was) return
  await step('costing targets low', () => put('/api/menu-margins/settings', { target_pct: 1, limit_pct: 2, sections: [], dishes: [], alerts_basis: 'standard' }))
  await step('stock cost targets sweep', async () => {
    const { sweepCostTargets } = await import('../../../src/services/stockFoodCostSvc.js')
    return sweepCostTargets(await getApp(), null, { tenantIds: [ctx.tenantId] })
  })
  await step('costing targets back', () => put('/api/menu-margins/settings', {
    target_pct: was.target_pct, limit_pct: was.limit_pct,
    sections: (was.sections || []).map(x => ({ section_id: x.section_id, target_pct: x.target_pct, limit_pct: x.limit_pct })),
    dishes: (was.dishes || []).map(x => ({ dish_id: x.dish_id, target_pct: x.target_pct, limit_pct: x.limit_pct })), alerts_basis: was.alerts_basis || 'standard',
  }))
}
