// src/routes/stockTransfers.js
//
// Transfers between venues of the group (inventory phase 4b, migration 309;
// docs/INVENTORY.md 6.4), mounted at /api/stock by src/areas/stock.js. Two
// steps: sent (Stock use at the sender; it leaves the sender), received
// (Stock use at the receiver; the quantities can differ, and what didn't
// arrive stays on the transfer as lost in transit). A sent transfer can be
// cancelled (Stock use at the sender, or Manage): the stock comes back to the
// sender. Valued at the sender's average cost when it was sent (each line's
// cost_per_base), shown with Costing view. On hand at both venues reads each
// line's moves (transferLineMoves() in shared/stock.js, MOVE_SOURCES in
// services/stockSvc.js).
//
// Both venues are the group's (the URL's by requireOwnVenue(), the body's by
// refuseOtherTenantsVenues and the route's own check), and on a shared device
// a person acts only at the device's venue (venueProblem() in routes/stock.js):
// sending there, or receiving there.
//
//   GET  /venues/:venueId/transfers        the venue's transfers, out and in: in transit
//                                          first, then the latest 50
//   GET  /transfers/:transferId            one transfer with its lines (each item's units)
//   POST /venues/:venueId/transfers        TransferBody: sent from this venue (save_key: sent again after
//                                          a lost answer, 200 with the transfer already made, `again`;
//                                          changed since, 409 saved_before)
//   PUT  /transfers/:transferId            TransferBody (wave 6): a sent transfer nothing has arrived
//                                          of, changed at the sender (its lines replaced whole)
//   POST /transfers/:transferId/receive    ReceiveBody: what arrived; final (the default) closes it,
//                                          and what never came is lost in transit; final: false
//                                          takes in part and leaves the rest in transit (wave 6)
//   POST /transfers/:transferId/cancel     CancelBody: a sent one, back to the sender (what hadn't
//                                          arrived yet), or as a mistake (it never left: no moves)

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { wholeGroup, everyVenue } from '../config/venueLimit.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { requireOwnVenue } from '../middleware/venue.js'
import { entriesToBase, entriesText, lostInTransit, stillToCome, transitAge, TRANSFER_STATUSES, COUNT_BACK_DAYS } from '../../../shared/stock.js'
import { loadCountItems, transferVenueNames, itemCostsAt, saveMark, savedBefore, changedSince } from '../services/stockSvc.js'
import { changedMeanwhile, lockAsk, settleAsk } from '../services/stockKitchenSvc.js'
import { stockAccess, stockPerson, venueProblem } from './stock.js'
import { formatBase } from '../../../shared/procurement.js'

const canView = requirePermission('stock', 'view')
const canUse = requirePermission('stock', 'use')
const Id = z.string().uuid()
const Qty = z.number().positive().max(100000000)
const Unit = z.string().trim().min(1).max(80)
const Note = z.string().trim().max(500).nullable().optional()
const MAX_LINES = 200
const LIST = 50

const TransferLine = z.object({ item_id: Id, qty: Qty, unit: Unit.optional() }).strict()
// A transfer from the URL's venue to another of the group's: its lines, or one item (item_id,
// qty, unit: the plain form "Send stock", api/src/forms/stock.js), a note, and the moment it
// was sent (now, or up to COUNT_BACK_DAYS back). save_key: the window's own key for this save,
// the same on every try (savedBefore()); a change (PUT) replaces the transfer whole, so it needs none.
export const TransferBody = z.object({
  to_venue_id: Id,
  lines: z.array(TransferLine).min(1).max(MAX_LINES).optional(),
  item_id: Id.optional(),
  qty: Qty.optional(),
  unit: Unit.optional(),
  note: Note,
  sent_at: z.string().datetime({ offset: true }).optional(),
  // Sent for what a venue asked the central kitchen for (migration 420): the request as it was seen
  // (version), and whether the rest of a short line comes later or this is all.
  ask: z.object({ id: Id, version: z.number().int().positive(), rest: z.enum(['later', 'none']) }).strict().optional(),
  save_key: Id.optional(),
}).strict()
// What arrived, each line's quantity in one of the item's units (0: none came). The first and
// only receipt names every line once; after a part receipt (final: false), the lines that came.
// final (the default): nothing more is coming, and what didn't arrive is lost in transit.
// of: how much of the line had arrived, in the item's base unit, when the window or the card was
// opened (0: none). A receipt adds to it, so one sent again would count twice (assertAsOpened()).
export const ReceiveBody = z.object({
  lines: z.array(z.object({
    line_id: Id, qty: z.number().min(0).max(100000000), unit: Unit.optional(), of: z.number().min(0).max(1000000000000).optional(),
  }).strict()).min(1).max(MAX_LINES),
  note: Note,
  final: z.boolean().optional(),
}).strict()
// Cancelling: mistake (wave 6) when it was never sent at all (no moves); otherwise it comes back.
export const CancelBody = z.object({ mistake: z.boolean().optional() }).strict()

const r2 = n => (n == null ? null : Math.round(n * 100) / 100)
const r4 = n => Math.round(Number(n) * 10000) / 10000
const T_COLS = 'id, number, from_venue_id, to_venue_id, status, note, sent_at, sent_by, received_at, received_by, receive_note, cancelled_at, cancelled_by, cancel_mistake, edited_at, edited_by, created_at, ask_id'

/** One unit's quantity in the item's base unit, its size from the item's own choices (422 when it doesn't fit). */
function inBase(item, qty, unit) {
  const r = entriesToBase([{ qty, unit: unit || item.default_unit }], item.count_units, item)
  if (r.problem) throw httpError(422, r.problem, { code: 'unit' })
  return { qty_base: r.qty_base ?? 0, label: r.entries[0]?.label || unit || item.base_unit, typed: entriesText(r.entries) }
}

/** The request a transfer was sent for, locked: always before the transfer itself. -> its id, or null */
async function lockAskOf(tx, tenantId, transferId) {
  const [t] = await tx`SELECT ask_id FROM stock_transfers WHERE id = ${transferId} AND tenant_id = ${tenantId}`
  if (t?.ask_id) await lockAsk(tx, tenantId, t.ask_id)
  return t?.ask_id ?? null
}

async function loadTransfer(tx, tenantId, id, lock = false) {
  const rows = lock
    ? await tx`SELECT ${tx.unsafe(T_COLS)} FROM stock_transfers WHERE id = ${id} AND tenant_id = ${tenantId} FOR UPDATE`
    : await tx`SELECT ${tx.unsafe(T_COLS)} FROM stock_transfers WHERE id = ${id} AND tenant_id = ${tenantId}`
  if (!rows[0]) throw httpError(404, 'Transfer not found')
  return rows[0]
}

/** Transfers with their venues' names and their lines (item names, units). */
async function withLines(tx, tenantId, transfers) {
  if (!transfers.length) return []
  const tids = transfers.map(t => t.id)
  const [lines, venues, receipts] = await Promise.all([
    tx`SELECT l.id, l.transfer_id, l.item_id, i.name, i.base_unit, l.sort_order, l.qty::float8 AS qty, l.unit, l.qty_base::float8 AS qty_base,
              l.received_qty::float8 AS received_qty, l.received_unit, l.received_base::float8 AS received_base, l.cost_per_base::float8 AS cost_per_base
         FROM stock_transfer_lines l JOIN inv_items i ON i.id = l.item_id AND i.tenant_id = l.tenant_id
        WHERE l.tenant_id = ${tenantId} AND l.transfer_id = ANY(${tids}::uuid[])
        ORDER BY l.sort_order, lower(i.name)`,
    transferVenueNames(tx, tenantId, tids),
    tx`SELECT r.id, r.transfer_id, r.received_at, r.received_by, r.note, r.final,
              COALESCE(json_agg(json_build_object('line_id', rl.line_id, 'qty', rl.qty::float8, 'unit', rl.unit, 'qty_base', rl.qty_base::float8))
                FILTER (WHERE rl.id IS NOT NULL), '[]'::json) AS lines
         FROM stock_transfer_receipts r
         LEFT JOIN stock_transfer_receipt_lines rl ON rl.receipt_id = r.id AND rl.tenant_id = r.tenant_id
        WHERE r.tenant_id = ${tenantId} AND r.transfer_id = ANY(${tids}::uuid[])
        GROUP BY r.id ORDER BY r.received_at`,
  ])
  const name = new Map(venues.map(v => [v.id, v.name]))
  return transfers.map(t => ({
    ...t, from_name: name.get(t.from_venue_id), to_name: name.get(t.to_venue_id),
    lines: lines.filter(l => l.transfer_id === t.id), receipts: receipts.filter(r => r.transfer_id === t.id),
  }))
}

/** A transfer as the page and Pepper read it: values only with Costing view, what this person may do. */
function transferView(t, req, access, units = null) {
  const values = access.sees_values
  const v = (q, per) => (per == null || q == null ? null : r2(q * per))
  const toCome = stillToCome(t.lines)
  const lines = t.lines.map(l => {
    const lost = lostInTransit(l.qty_base, l.received_base)
    return {
      id: l.id, item_id: l.item_id, name: l.name, base_unit: l.base_unit, qty: l.qty, unit: l.unit, qty_base: l.qty_base,
      received_qty: l.received_qty, received_unit: l.received_unit, received_base: l.received_base,
      to_come_base: t.status === 'sent' ? toCome.get(l.id) : null,
      lost_base: t.status === 'received' ? lost : null,
      ...(units ? { units: units.get(l.item_id)?.count_units || [], default_unit: units.get(l.item_id)?.default_unit || l.base_unit } : {}),
      ...(values ? { cost_per_base: l.cost_per_base, value: v(l.qty_base, l.cost_per_base), lost_value: t.status === 'received' ? v(lost, l.cost_per_base) : null } : {}),
    }
  })
  const sum = k => (lines.some(l => l[k] != null) ? r2(lines.reduce((s, l) => s + (l[k] || 0), 0)) : null)
  const open = t.status === 'sent'
  const atSender = !venueProblem(req, t.from_venue_id)
  const atReceiver = !venueProblem(req, t.to_venue_id)
  const receipts = (t.receipts || []).map(r => ({ id: r.id, received_at: r.received_at, received_by: r.received_by, note: r.note, final: r.final, lines: r.lines }))
  const age = transitAge(t)
  return {
    id: t.id, number: t.number, label: 'Transfer ' + t.number, status: t.status, status_label: TRANSFER_STATUSES[t.status],
    from_venue_id: t.from_venue_id, from_name: t.from_name, to_venue_id: t.to_venue_id, to_name: t.to_name,
    ask_id: t.ask_id, note: t.note, sent_at: t.sent_at, sent_by: t.sent_by, received_at: t.received_at, received_by: t.received_by,
    receive_note: t.receive_note, cancelled_at: t.cancelled_at, cancelled_by: t.cancelled_by,
    cancel_mistake: t.cancel_mistake, edited_at: t.edited_at, edited_by: t.edited_by,
    receipts, part_received: open && receipts.length > 0, transit_hours: age.hours, transit_late: age.late,
    lines, lost: t.status === 'received' && lines.some(l => l.lost_base > 0),
    ...(values ? { value: sum('value'), lost_value: t.status === 'received' ? sum('lost_value') : null } : {}),
    can_receive: open && access.can_count && atReceiver,
    can_cancel: open && access.can_count && atSender,
    can_edit: open && !receipts.length && access.can_count && atSender,
    can_cancel_mistake: open && !receipts.length && access.can_count && atSender,
  }
}

/** The lines a TransferBody sends, checked: one item once each, each with a quantity. */
function bodyLines(b, from) {
  const lines = b.lines || (b.item_id ? [{ item_id: b.item_id, qty: b.qty, unit: b.unit }] : [])
  if (!lines.length) throw httpError(422, 'Say what is sent', { code: 'lines' })
  if (b.lines && b.item_id) throw httpError(422, 'Send lines, or one item, not both', { code: 'lines' })
  if (lines.some(l => !(l.qty > 0))) throw httpError(422, 'Give each item a quantity', { code: 'qty' })
  if (new Set(lines.map(l => l.item_id)).size !== lines.length) throw httpError(422, 'An item is on the transfer twice', { code: 'twice' })
  if (b.to_venue_id === from) throw httpError(422, 'A transfer goes to another venue', { code: 'same_venue' })
  return lines
}

/** What a transfer holds, in words: "4 kg of Chicken thighs", "4 kg of Chicken thighs and 2 more items". */
function linesText([first, ...more]) {
  return entriesText([first]) + ' of ' + first.name + (more.length ? ' and ' + (more.length === 1 ? entriesText(more) + ' of ' + more[0].name : more.length + ' more items') : '')
}

/** Writes a transfer's lines, sized from the items' own units and valued at the sender's average at `at`. */
async function writeLines(tx, tenantId, transferId, from, lines, at) {
  const items = await loadCountItems(tx, tenantId, lines.map(l => l.item_id))
  if (items.size !== lines.length) throw httpError(404, 'Item not found')
  const sized = lines.map(l => ({ ...l, item: items.get(l.item_id), ...inBase(items.get(l.item_id), l.qty, l.unit) }))
  // Valued at the sender's average when it is sent.
  const costs = await itemCostsAt(tx, tenantId, from, sized.map(l => l.item_id), at)
  await tx`INSERT INTO stock_transfer_lines ${tx(sized.map((l, i) => ({
    tenant_id: tenantId, transfer_id: transferId, item_id: l.item_id, sort_order: i, qty: r4(l.qty), unit: l.label.slice(0, 80),
    qty_base: l.qty_base, cost_per_base: costs.get(l.item_id) ?? null,
  })), 'tenant_id', 'transfer_id', 'item_id', 'sort_order', 'qty', 'unit', 'qty_base', 'cost_per_base')}`
}

/**
 * Refuses a receipt made from a transfer that isn't as it was then (given: ReceiveBody's lines; a line without `of`,
 * anything goes): the last try got there though its answer never came, somebody else received some of it, or the
 * sender changed its lines. Under loadTransfer()'s lock, so of two at once the second is refused.
 */
function assertAsOpened(given, lines) {
  const again = why => httpError(409, why + ' Look at the transfer again first.', { code: 'changed_meanwhile' })
  const byId = new Map(lines.map(l => [l.id, l]))
  for (const g of given) {
    if (g.of == null) continue
    const l = byId.get(g.line_id)
    if (!l) throw again('This transfer was changed while you had it open.')
    const now = l.received_base || 0
    if (Math.abs(now - g.of) >= 0.0001) {
      throw again(`${formatBase(now, l.base_unit)} of ${l.name} has arrived so far, not ${formatBase(g.of, l.base_unit)}: somebody received some of it while you had it open, or your last try did get there.`)
    }
  }
}

const checkToVenue = async (tx, tenantId, id) => {
  // Any venue of the group, for someone limited too: goods may go where they can't look.
  const [to] = await wholeGroup(tx, () => tx`SELECT id FROM venues WHERE id = ${id} AND tenant_id = ${tenantId}`)
  if (!to) throw httpError(404, 'Venue not found')
  return to
}

export default async function stockTransferRoutes(app) {
  app.addHook('preHandler', requireAuth)
  app.addHook('preHandler', requireOwnVenue('venueId'))

  app.get('/venues/:venueId/transfers', { preHandler: canView }, async req => {
    const access = await stockAccess(req)
    return withTenant(req.tenantId, async tx => {
      const venueId = req.params.venueId
      const rows = await tx`
        (SELECT ${tx.unsafe(T_COLS)} FROM stock_transfers
          WHERE tenant_id = ${req.tenantId} AND status = 'sent' AND (from_venue_id = ${venueId} OR to_venue_id = ${venueId}))
        UNION
        (SELECT ${tx.unsafe(T_COLS)} FROM stock_transfers
          WHERE tenant_id = ${req.tenantId} AND (from_venue_id = ${venueId} OR to_venue_id = ${venueId})
          ORDER BY sent_at DESC LIMIT ${LIST})`
      const list = (await withLines(tx, req.tenantId, rows)).map(t => ({ ...transferView(t, req, access), direction: t.from_venue_id === venueId ? 'out' : 'in' }))
      list.sort((a, b) => (a.status === 'sent' ? 0 : 1) - (b.status === 'sent' ? 0 : 1) || new Date(b.sent_at) - new Date(a.sent_at))
      return {
        // Where it may go: every open venue of the group, by name only.
        venues: await wholeGroup(tx, () => tx`SELECT id, name FROM venues WHERE tenant_id = ${req.tenantId} AND is_active AND id <> ${venueId} ORDER BY name`),
        sees_values: access.sees_values, can_send: access.can_count && !venueProblem(req, venueId),
        incoming: list.filter(t => t.direction === 'in' && t.status === 'sent'),
        outgoing: list.filter(t => t.direction === 'out' && t.status === 'sent'),
        history: list.filter(t => t.status !== 'sent'),
      }
    })
  })

  app.get('/transfers/:transferId', { preHandler: canView }, async req => {
    const access = await stockAccess(req)
    return withTenant(req.tenantId, async tx => {
      const t = (await withLines(tx, req.tenantId, [await loadTransfer(tx, req.tenantId, req.params.transferId)]))[0]
      const units = await loadCountItems(tx, req.tenantId, t.lines.map(l => l.item_id))
      return transferView(t, req, access, units)
    })
  })

  app.post('/venues/:venueId/transfers', { preHandler: canUse }, async (req, reply) => {
    const b = TransferBody.parse(req.body || {})
    const access = await stockAccess(req)
    const { by } = await stockPerson(req)
    const from = req.params.venueId
    const lines = bodyLines(b, from)
    const why = venueProblem(req, from)
    if (why) throw httpError(403, why, { code: 'venue' })
    const at = b.sent_at ? new Date(b.sent_at) : new Date()
    if (at.getTime() > Date.now() + 5 * 60_000 || at.getTime() < Date.now() - COUNT_BACK_DAYS * 86400_000) {
      throw httpError(422, 'A transfer is sent now or up to ' + COUNT_BACK_DAYS + ' days back', { code: 'sent_at' })
    }
    const mark = saveMark(b)
    const row = await withTenant(req.tenantId, async tx => {
      const made = await savedBefore(tx, req.tenantId, 'stock_transfers', from, mark)
      if (made) {
        const [t] = await withLines(tx, req.tenantId, [await loadTransfer(tx, req.tenantId, made.id)])
        if (!made.same) throw changedSince(t.id, 'Transfer ' + t.number + ' to ' + t.to_name + ' is saved, with ' + linesText(t.lines), 'change or cancel that one, or send this as well')
        return { ...transferView(t, req, access), again: true }
      }
      const to = await checkToVenue(tx, req.tenantId, b.to_venue_id)
      if (b.ask) {
        const ask = await lockAsk(tx, req.tenantId, b.ask.id)
        if (ask.from_venue_id !== from || ask.to_venue_id !== to.id) throw httpError(422, 'That request isn\'t between these two venues', { code: 'ask' })
        // Two cooks, one request: the second is told, and nothing goes twice.
        if (ask.version !== b.ask.version) throw changedMeanwhile('This request')
        if (ask.cancelled_at || ask.closed_at) throw httpError(409, 'This request is ' + (ask.cancelled_at ? 'cancelled' : 'closed') + ' already', { code: 'ask_over' })
      }
      await tx`SELECT pg_advisory_xact_lock(hashtext(${'stock_transfer:' + req.tenantId}))`
      const [{ next }] = await everyVenue(tx, () => tx`SELECT COALESCE(max(number), 0)::int + 1 AS next FROM stock_transfers WHERE tenant_id = ${req.tenantId}`)
      const [t] = await tx`
        INSERT INTO stock_transfers (tenant_id, number, from_venue_id, to_venue_id, status, note, sent_at, sent_by, ask_id, save_key, save_hash)
        VALUES (${req.tenantId}, ${next}, ${from}, ${to.id}, 'sent', ${b.note || null}, ${at}, ${by}, ${b.ask?.id ?? null}, ${mark.save_key}, ${mark.save_hash})
        RETURNING ${tx.unsafe(T_COLS)}`
      await writeLines(tx, req.tenantId, t.id, from, lines, at)
      if (b.ask) await settleAsk(tx, req.tenantId, b.ask.id, { close: b.ask.rest === 'none' ? { by, transferId: t.id } : null })
      return transferView((await withLines(tx, req.tenantId, [t]))[0], req, access)
    })
    return reply.code(row.again ? 200 : 201).send(row)
  })

  // Wave 6 (inventory.transfers-more): a transfer nothing has arrived of yet, changed at the
  // sender: where it goes, its lines (replaced whole, valued again at the sender's average when it
  // was sent) and its note. It keeps its number and the moment it was sent.
  app.put('/transfers/:transferId', { preHandler: canUse }, async req => {
    const b = TransferBody.parse(req.body || {})
    if (b.sent_at) throw httpError(422, 'A sent transfer keeps the moment it was sent', { code: 'sent_at' })
    const access = await stockAccess(req)
    const { by } = await stockPerson(req)
    return withTenant(req.tenantId, async tx => {
      const askId = await lockAskOf(tx, req.tenantId, req.params.transferId)
      const t = await loadTransfer(tx, req.tenantId, req.params.transferId, true)
      if (t.status !== 'sent') throw httpError(409, 'Only a transfer in transit can be changed: this one is ' + TRANSFER_STATUSES[t.status].toLowerCase(), { code: 'transfer_status', status: t.status })
      const why = venueProblem(req, t.from_venue_id)
      if (why) throw httpError(403, why, { code: 'venue' })
      const [got] = await tx`SELECT count(*)::int AS n FROM stock_transfer_receipts WHERE transfer_id = ${t.id} AND tenant_id = ${req.tenantId}`
      if (got.n) throw httpError(409, 'Some of this transfer has arrived already: it can\'t be changed, only received or cancelled', { code: 'part_received' })
      const lines = bodyLines(b, t.from_venue_id)
      if (askId && b.to_venue_id !== t.to_venue_id) throw httpError(422, 'This was sent for what that venue asked for, so it can\'t go to another. Cancel it and send a new one.', { code: 'ask' })
      const to = await checkToVenue(tx, req.tenantId, b.to_venue_id)
      await tx`DELETE FROM stock_transfer_lines WHERE transfer_id = ${t.id} AND tenant_id = ${req.tenantId}`
      await writeLines(tx, req.tenantId, t.id, t.from_venue_id, lines, t.sent_at)
      if (askId) await settleAsk(tx, req.tenantId, askId)
      const [done] = await tx`
        UPDATE stock_transfers SET to_venue_id = ${to.id}, note = ${b.note || null}, edited_at = now(), edited_by = ${by}, updated_at = now()
         WHERE id = ${t.id} AND tenant_id = ${req.tenantId} RETURNING ${tx.unsafe(T_COLS)}`
      return transferView((await withLines(tx, req.tenantId, [done]))[0], req, access)
    })
  })

  app.post('/transfers/:transferId/receive', { preHandler: canUse }, async req => {
    const b = ReceiveBody.parse(req.body || {})
    const final = b.final !== false
    const access = await stockAccess(req)
    const { by } = await stockPerson(req)
    return withTenant(req.tenantId, async tx => {
      const t = await loadTransfer(tx, req.tenantId, req.params.transferId, true)
      if (t.status !== 'sent') throw httpError(409, 'This transfer is ' + TRANSFER_STATUSES[t.status].toLowerCase() + ' already', { code: 'transfer_status', status: t.status })
      const why = venueProblem(req, t.to_venue_id)
      if (why) throw httpError(403, why, { code: 'venue' })
      const [full] = await withLines(tx, req.tenantId, [t])
      assertAsOpened(b.lines, full.lines)
      const given = new Map(b.lines.map(l => [l.line_id, l]))
      const known = new Set(full.lines.map(l => l.id))
      if (given.size !== b.lines.length || [...given.keys()].some(id => !known.has(id))) {
        throw httpError(422, 'Say what arrived of each line once', { code: 'lines' })
      }
      // The first receipt that closes the transfer names every line (0 when none of it came), as
      // before; after a part receipt, or for a part receipt, the lines that came are enough.
      if (final && !full.receipts.length && given.size !== full.lines.length) {
        throw httpError(422, 'Say what arrived of every line, once (0 when none of it came)', { code: 'lines' })
      }
      if (!final && !b.lines.some(l => l.qty > 0)) throw httpError(422, 'Say what has arrived so far', { code: 'qty' })
      const items = await loadCountItems(tx, req.tenantId, full.lines.map(l => l.item_id))
      const [r] = await tx`
        INSERT INTO stock_transfer_receipts (tenant_id, transfer_id, received_at, received_by, note, final)
        VALUES (${req.tenantId}, ${t.id}, now(), ${by}, ${b.note || null}, ${final}) RETURNING id`
      for (const l of full.lines) {
        const g = given.get(l.id)
        if (!g) continue
        const x = inBase(items.get(l.item_id), g.qty, g.unit)
        await tx`INSERT INTO stock_transfer_receipt_lines (tenant_id, receipt_id, line_id, qty, unit, qty_base)
                 VALUES (${req.tenantId}, ${r.id}, ${l.id}, ${r4(g.qty)}, ${x.label.slice(0, 80)}, ${x.qty_base})`
        // The line keeps the sum of its receipts; as typed while it came in one go, else in its base unit.
        const first = l.received_base == null
        const sum = r4((l.received_base || 0) + x.qty_base)
        await tx`UPDATE stock_transfer_lines
                    SET received_base = ${sum},
                        received_qty = ${first ? r4(g.qty) : sum}, received_unit = ${first ? x.label.slice(0, 80) : l.base_unit}
                  WHERE id = ${l.id} AND tenant_id = ${req.tenantId}`
      }
      // A line nothing has arrived of is 0 once the transfer is closed (lost in transit).
      if (final) await tx`UPDATE stock_transfer_lines SET received_base = 0, received_qty = 0, received_unit = (SELECT i.base_unit FROM inv_items i WHERE i.id = stock_transfer_lines.item_id AND i.tenant_id = stock_transfer_lines.tenant_id)
                           WHERE transfer_id = ${t.id} AND tenant_id = ${req.tenantId} AND received_base IS NULL`
      const [done] = final
        ? await tx`
            UPDATE stock_transfers SET status = 'received', received_at = now(), received_by = ${by}, receive_note = ${b.note || null}, updated_at = now()
             WHERE id = ${t.id} AND tenant_id = ${req.tenantId} RETURNING ${tx.unsafe(T_COLS)}`
        : await tx`UPDATE stock_transfers SET updated_at = now() WHERE id = ${t.id} AND tenant_id = ${req.tenantId} RETURNING ${tx.unsafe(T_COLS)}`
      return transferView((await withLines(tx, req.tenantId, [done]))[0], req, access)
    })
  })

  app.post('/transfers/:transferId/cancel', { preHandler: canUse }, async req => {
    const b = CancelBody.parse(req.body || {})
    const access = await stockAccess(req)
    const { by } = await stockPerson(req)
    return withTenant(req.tenantId, async tx => {
      const askId = await lockAskOf(tx, req.tenantId, req.params.transferId)
      const t = await loadTransfer(tx, req.tenantId, req.params.transferId, true)
      if (t.status !== 'sent') throw httpError(409, 'Only a transfer in transit can be cancelled: this one is ' + TRANSFER_STATUSES[t.status].toLowerCase(), { code: 'transfer_status', status: t.status })
      const why = venueProblem(req, t.from_venue_id)
      if (why) throw httpError(403, why, { code: 'venue' })
      if (b.mistake) {
        const [got] = await tx`SELECT count(*)::int AS n FROM stock_transfer_receipts WHERE transfer_id = ${t.id} AND tenant_id = ${req.tenantId}`
        if (got.n) throw httpError(409, 'Some of this transfer has arrived: it was sent, so cancel it as it is (the rest comes back)', { code: 'part_received' })
      }
      const [done] = await tx`
        UPDATE stock_transfers SET status = 'cancelled', cancelled_at = now(), cancelled_by = ${by}, cancel_mistake = ${!!b.mistake}, save_key = NULL, updated_at = now()
         WHERE id = ${t.id} AND tenant_id = ${req.tenantId} RETURNING ${tx.unsafe(T_COLS)}`
      // What the venue asked for is owed again, and with this transfer goes the word that it was all.
      if (askId) await settleAsk(tx, req.tenantId, askId, { reopen: t.id })
      return transferView((await withLines(tx, req.tenantId, [done]))[0], req, access)
    })
  })
}
