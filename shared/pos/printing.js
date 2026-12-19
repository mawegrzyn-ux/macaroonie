// shared/pos/printing.js
//
// The print jobs a till event makes (bills, receipts, the cash drawer) and
// the bill / receipt itself. ONE implementation for the sequencer and for the
// till's and kiosk's own browser printing.
//
// Kitchen tickets come from the kitchen flow: printer boxes in it
// (shared/pos/kitchenPrint.js, migration 191). This file makes the till's
// own jobs: bills, receipts and the cash drawer.
//
// A job: { printer_id, kind, title, ops, check_id }
//   kind: 'bill' | 'receipt' | 'drawer' here; 'kitchen' | 'fire' | 'void' from kitchenPrint.js
//   ops:  print operations (shared/pos/tickets.js), turned into ESC/POS by
//         the hub (hub/src/escpos.js) or into a page by the till.
// The cloud stores jobs (pos_print_jobs, status 'queued'); whoever prints for
// that printer collects them: the venue hub for a network printer, a till or
// kitchen screen for a printer plugged into it (pos_printers.connection).
// A device prints its own bills and receipts straight away, in its browser,
// when its receipt printer is plugged into it (or it has none): no job is
// queued for those (printsHere()).

import { receipt } from './tickets.js'
import { opsForPrinter } from './ticketGraphics.js'
import { checkTotals, isActiveLine, modifierText, groupModifiers } from './pricing.js'
import { countParts } from '../combos.js'
import { chargeLabel } from './charges.js'
import { TENDERS, checkLabel, soldVoucherText } from './checks.js'
import { tableLabel } from './tables.js'

function header(check, cfg, at) {
  // "4", or "4 + 5" with tables combined (shared/pos/tables.js).
  const table = tableLabel(check, cfg.tables)
  return {
    table,
    tab: table ? null : (check.order_no != null ? 'ORDER ' + check.order_no : (check.tab_name || 'TAB ' + checkLabel(check))),
    // Counter orders show their number big; the name taken goes under it.
    name: table || check.order_no == null ? null : (check.tab_name || null),
    // For designs that pick the order number, tent, table or name (ticketLayout.js).
    number: check.order_no ?? null,
    tabName: check.tab_name || null,
    type: cfg.order_types?.[check.order_type_id]?.name || null,
    tent: check.tent || null,
    covers: check.covers || null,
    server: cfg.staff?.[check.server_id]?.name || null,
    checkNo: checkLabel(check),
    sentAt: at ? new Date(at) : new Date(),
  }
}

/** A line's name with its base choice: "Pad Thai (Chicken)". */
export function lineName(l) {
  const bases = (l.modifiers || []).filter(m => m.base).map(m => m.label)
  return l.name + (bases.length ? ' (' + bases.join(', ') + ')' : '')
}

/**
 * The bill or receipt for a check, as print operations: the location's
 * receipt design (cfg.layouts.receipt), or `layout` (a kiosk's).
 * receiptLink: the order's receipt page, where it has one (a kiosk order's,
 * services/receiptSvc.js), for a QR code's {receipt_link}.
 */
export function billOps(check, cfg, { preBill = false, at = null, drawer = false, layout = null, receiptLink = null } = {}) {
  const t = checkTotals(check)
  const s = cfg.settings || {}
  // The dish price on its own row; priced add-ons and meal-deal parts under it.
  const partPrice = c => (Number(c.upcharge) || 0) + (c.modifiers || []).reduce((y, m) => y + (m.base ? 0 : Number(m.price) || 0), 0)
  const lines = (check.lines || []).filter(isActiveLine).map(l => ({
    qty: l.qty, name: lineName(l), total: (Number(l.unit_price) || 0) * l.qty,
    modifiers: [
      ...groupModifiers(l.modifiers).filter(m => !m.base).map(m => ({ text: modifierText(m), price: (Number(m.price) || 0) * l.qty })),
      ...countParts(l.combo).map(({ part: c, count }) => ({ text: (count > 1 ? count + ' x ' : '') + c.name, price: partPrice(c) * count * l.qty })),
    ],
  }))
  const tender = k => TENDERS.find(x => x.key === k)?.label || k
  const payments = (check.payments || []).filter(p => !p.voided).map(p => ({ tender: p.label || tender(p.tender), amount: p.amount + (p.tip || 0) }))
  const change = (check.payments || []).filter(p => !p.voided).reduce((x, p) => x + (p.change || 0), 0)
  const h = header(check, cfg, at || check.closed_at || check.updated_at)
  return receipt({
    venue: { name: s.receipt_name || cfg.venue?.name || '', address: s.receipt_address || [], vatNumber: s.vat_number || null },
    table: h.table, tab: h.tab, name: h.name, tabName: h.tabName, number: h.number, type: h.type, tent: h.tent,
    checkNo: h.checkNo, server: h.server, covers: h.covers, at: h.sentAt, preBill,
    lines,
    discounts: t.discounts.filter(d => d.amount > 0).map(d => ({ name: d.name, amount: d.amount })),
    // Each charge that counts (shared/pos/charges.js): "Service charge 12.5%".
    charges: t.charges.filter(x => x.amount > 0).map(x => ({ label: chargeLabel(x), amount: x.amount })),
    // Gift vouchers sold (docs/VOUCHERS.md 6.1): "Gift voucher, card ...8RWC",
    // added to what is paid; an item voucher's VAT joins the dishes' VAT.
    // The day in words on the venue's clock (cfg.timezone: the till's and
    // the server's print config both carry it).
    vouchers: (check.vouchers || []).map(v => ({ label: soldVoucherText(v, cfg.timezone || cfg.venue?.timezone), amount: Number(v.amount) || 0 })),
    total: t.due,
    vat: vatRows([...t.vat, ...t.vouchers.vat]),
    payments: preBill ? [] : payments,
    change: preBill ? 0 : change,
    drawer,
    receiptLink,
  }, layout || cfg.layouts?.receipt)
}

/** VAT rows by rate, rows of one rate added together (the dishes' and item vouchers'). */
function vatRows(rows) {
  const by = new Map()
  for (const r of rows) {
    const x = by.get(r.rate) || { rate: r.rate, net: 0, vat: 0 }
    x.net += r.net
    x.vat += r.vat
    by.set(r.rate, x)
  }
  return [...by.values()].sort((a, b) => a.rate - b.rate)
}

/** The printer a device's bills and receipts go to (its receipt printer), or null for its own browser's. */
export function receiptPrinterOf(cfg, deviceId) {
  const id = cfg.devices?.[deviceId]?.receipt_printer_id || null
  return (id && cfg.printers?.[id]) || null
}

// The devices that collect the tickets queued for printers plugged into them
// (POST /pos-api/print-jobs/claim): the venue hub (its USB printers, and every
// network printer), tills and kitchen screens. A kiosk prints only its own
// receipts, in its browser, and collects none.
export const JOB_DEVICE_KINDS = ['hub', 'terminal', 'kds']

// What to do about a printer plugged into a kiosk, by the kind of design a
// test print is for: a kiosk prints its receipts (its kiosk receipt design)
// in its browser, so a receipt design is seen there by using it for kiosk
// receipts; a kitchen design never prints there.
const ON_KIOSK = {
  receipt: ' (in its browser): use this design for kiosk receipts and place an order on the kiosk to see it printed',
  kitchen: ', so a kitchen design never prints on it',
}

/**
 * Why a ticket queued for `printer` would never print, or null when something
 * collects it: a network printer needs a venue hub at its venue, a plugged-in
 * one a linked hub, till or kitchen screen. devices: the venue's linked
 * devices, [{ id, kind }]; kind: the design's kind ('receipt' or 'kitchen')
 * when the ticket is a design's test print, for what to do instead. (The test
 * print refuses these, 29 Nov 2026.)
 */
export function jobPrinterProblem(printer, devices = [], { kind = null } = {}) {
  const name = printer?.name || 'This printer'
  if (printer?.connection === 'device') {
    const d = printer.device_id ? devices.find(x => x.id === printer.device_id) : null
    if (!d) return name + ' isn\'t plugged into a linked device: pick its till, kitchen screen or hub in Store tech > Printers'
    if (!JOB_DEVICE_KINDS.includes(d.kind)) return name + ' is plugged into a kiosk, which prints only its own receipts' + (ON_KIOSK[kind] || ', in its browser, and collects no tickets')
    return null
  }
  return devices.some(d => d.kind === 'hub') ? null : 'No venue hub is linked at this venue, so nothing prints ' + name + '\'s tickets: link one in Store tech > Venue hub'
}

/**
 * Whether a device prints this printer's tickets itself: the printer is
 * plugged into it (connection 'device'). A device with no receipt printer
 * prints its bills in its browser too (receiptHere()).
 */
export function printsHere(cfg, deviceId, printerId) {
  const pr = cfg.printers?.[printerId]
  return !!(pr && deviceId && pr.connection === 'device' && pr.device_id === deviceId)
}

/** Whether a device prints its own bills and receipts (in its browser). */
export function receiptHere(cfg, deviceId) {
  const pid = cfg.devices?.[deviceId]?.receipt_printer_id || null
  return !pid || printsHere(cfg, deviceId, pid)
}

/**
 * The print jobs one sequenced event makes.
 *   e       the event
 *   before  { [id]: check } as they were
 *   after   { [id]: check } the checks the event changed
 *   cfg     { printers, tables, staff, courses, settings, venue, devices, layouts: { receipt, kiosk_receipt } }
 */
export function jobsForEvent(e, before = {}, after = {}, cfg = {}) {
  const p = e.payload || {}
  const check = after[e.check_id] || before[e.check_id]
  const jobs = []
  const picked = p.printer_id || cfg.devices?.[e.device_id]?.receipt_printer_id || null
  // Printed by the device itself, in its browser (no job).
  const receiptPrinter = picked && !printsHere(cfg, e.device_id, picked) ? picked : null
  // A kiosk's receipts print in the kiosk receipt design.
  const receiptLayout = cfg.devices?.[e.device_id]?.kiosk ? cfg.layouts?.kiosk_receipt || null : null

  // An impact (dot-matrix) receipt printer gets no logo or QR code (shared/pos/ticketGraphics.js).
  const forPrinter = ops => opsForPrinter(ops, cfg.printers?.[receiptPrinter])

  if (e.type === 'bill.printed' && check && receiptPrinter) {
    const preBill = check.status === 'open'
    jobs.push({
      printer_id: receiptPrinter, kind: preBill ? 'bill' : 'receipt', check_id: check.id,
      title: (preBill ? 'Bill ' : 'Receipt ') + checkLabel(check),
      ops: forPrinter(billOps(check, cfg, { preBill, at: e.client_at, layout: receiptLayout })),
    })
  }

  if (e.type === 'check.closed' && check && receiptPrinter && p.print_receipt) {
    jobs.push({ printer_id: receiptPrinter, kind: 'receipt', check_id: check.id, title: 'Receipt ' + checkLabel(check), ops: forPrinter(billOps(check, cfg, { at: e.client_at, layout: receiptLayout })) })
  }

  const cashIn = e.type === 'payment.added' && p.payment?.tender === 'cash'
  if ((cashIn || e.type === 'drawer.opened') && receiptPrinter) {
    jobs.push({ printer_id: receiptPrinter, kind: 'drawer', check_id: e.check_id || null, title: 'Open drawer', ops: [{ t: 'drawer' }] })
  }

  return jobs
}

/**
 * What says one print job is another's, whoever made it (29 Nov 2026): its
 * printer, kind, station, kitchen order or check, and title (which names the
 * slip, shared/pos/tickets.js kitchenSlips()). The venue hub sends the keys of
 * the jobs it printed for an event (hub_jobs, mirror.js); the cloud deciding
 * that event again marks printed only its jobs with those keys and queues the
 * rest (the dish went another way at the cloud: another station's printer).
 */
export function printJobKey(j) {
  return [j.printer_id || '', j.kind || '', j.station_id || '', j.kitchen_order_id || '', j.check_id || '', j.title || ''].join('|')
}
