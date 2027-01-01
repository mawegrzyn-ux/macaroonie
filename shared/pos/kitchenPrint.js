// shared/pos/kitchenPrint.js
//
// Kitchen printers in the kitchen flow (migration 191): a station of kind
// 'printer' (settings.printer_id = a pos_printers row) is a box in the flow
// like a kitchen screen. A printer prints a dish once for each way into it
// (each arrow in the designer), as the dish comes along that way: from Orders
// in (START) when it is fired (sent, its held course fired, or its time
// come); from another box when that box is done with it (a kitchen screen's
// bump, a Sleeper's wake, a pass-through box as soon as the dish reaches it).
// So a printer with arrows from Orders in and from the pass prints the dish
// when it is sent and again when the pass bumps it. Ways that have come by the
// same run print the dish once on that run's ticket. A dish voided after
// printing on any way prints one VOID ticket (a meal deal's with the parts
// that printed there). One ticket per order, printer and kind, by course,
// drawn with the printer box's own kitchen design (cfg.stations[sid]
// .ticket_layout, from settings.design_id, 28 Nov 2026), else the venue's
// (cfg.ticket_layout, shared/pos/ticketLayout.js). A design whose print_as
// is 'dish' or 'each' splits that ticket into slips (kitchenSlips() in
// tickets.js): a job per slip, titled "Order 12 · slip 2 of 5", the count
// being the slips of that order, printer, kind and run (a later run, such as
// a fired course or the pass's bump, counts its own from 1). HOLD, FIRE and
// VOID split the same way; an ALLERGY UPDATE stays one ticket. Nobody bumps a printer:
// the kitchen counts a dish as done there once every way has reached it (the
// join in flowTimes(), kitchen.js, unchanged: a box after a printer, the
// order's status and the board still wait for all of the printer's ways).
//
// A printer with a way from Orders in also lists a held course under HOLD on
// the ticket that goes when the order is sent (so the kitchen knows what's
// coming), then prints it again as FIRE when the course is fired, as kitchen
// printers always have. HOLD and FIRE are only ever on the Orders in way.
//
// Run by the sequencer after every kitchen change (and for the minute sweep's
// kitchen.print_due, for dishes whose time has come or whose Sleeper woke) and
// by the test bench. The item keeps what was printed:
//   item.printed      = { [stationId]: at }  the first print there (VOID reads it)
//   item.printed_via  = { [stationId]: { [way]: at } }  each way printed (way =
//                       START or the box id)
//   item.hold_printed / item.void_printed = { [stationId]: at }
// A dish printed before printed_via existed (printed[sid] set, no
// printed_via[sid]) counts as printed on every way, so open orders don't all
// print again when this ships (the minute sweep reads every open order).
//
// The order's allergy flag (o.allergy: the till's flag, shared/pos/allergy.js,
// or an online guest's note) prints on every ticket. When it changes after a
// printer printed the order, that printer prints an ALLERGY UPDATE ticket
// (kind 'allergy'). The order keeps what each printer last printed with it:
// o.allergy_printed = { [stationId]: allergy text ('' for none) }.

import { kitchenTicket, kitchenSlips } from './tickets.js'
import { isFired, flowTimes, START, isBumpKind, resolveBalances, routeOrder, skippedBy } from './kitchen.js'
import { skipWords } from './flowWords.js'

const SOURCE_NAMES = { online: 'ONLINE', gloriafood: 'GLORIAFOOD' }

const isPrinter = (cfg, id) => cfg.stations?.[id]?.kind === 'printer' && !!cfg.stations[id].settings?.printer_id

/**
 * The layout printer box `sid` draws its tickets with: its own design's
 * (cfg.stations[sid].ticket_layout, loadKitchenConfig()), else the venue's
 * kitchen design (cfg.ticket_layout), else null (the built-in one).
 */
export function printerLayout(cfg, sid) {
  return cfg?.stations?.[sid]?.ticket_layout || cfg?.ticket_layout || null
}

/** The printer stations on a way (a dish's or a meal part's). */
function printersOn(route, cfg) {
  return Object.keys(route || {}).filter(id => isPrinter(cfg, id))
}

/** Whether the kitchen config has a printer in it (nothing to do otherwise). */
export function hasPrinters(cfg) {
  return Object.keys(cfg?.stations || {}).some(id => isPrinter(cfg, id))
}

/** A ticket's header from a kitchen order (as printing.js does for till checks). */
function sendHeader(o, at) {
  const counterNo = o.counter && o.number ? 'ORDER ' + o.number : null
  const outside = SOURCE_NAMES[o.source]
  const tab = o.table ? null : outside ? outside + ' ' + o.number : (counterNo || o.tab || 'TAB')
  return {
    table: o.table || null,
    tab,
    // Counter and online orders show their number big; the name taken goes under it.
    name: o.table ? null : (outside ? o.guest : counterNo ? o.tab : null) || null,
    tabName: o.tab || o.guest || null,
    number: o.number || null,
    type: o.type_name || null,
    tent: o.tent || null,
    covers: o.covers || null,
    server: o.server || null,
    checkNo: o.number || null,
    allergy: o.allergy || null,
    sentAt: at ? new Date(at) : new Date(),
  }
}

const modLine = (m, depth = 0) => ({ kind: m.kind === 'remove' ? 'remove' : 'add', text: m.text || m.label, depth: (m.depth || 0) + depth })

/** The meal parts that come to printer `sid` along any of `ways` (all ways: null). */
function partsTo(item, sid, ways = null) {
  if (!item.parts) return null
  return item.parts.filter(p => {
    const preds = p.route?.[sid]
    return !!preds && (!ways || preds.some(w => ways.includes(w)))
  })
}

/**
 * The ways a dish has printed on at printer `sid`: the ways in printed_via,
 * and Orders in once its HOLD printed. null = every way (a dish printed
 * before printed_via was kept).
 */
function printedWays(item, sid) {
  const via = item.printed_via?.[sid]
  if (item.printed?.[sid] && !via) return null
  const ways = Object.keys(via || {})
  if (item.hold_printed?.[sid] && !ways.includes(START)) ways.push(START)
  return ways
}

/**
 * One dish as a ticket line; with `parts`, only the meal parts going to this
 * printer. cfg (not on a VOID): says which closed stations it skipped.
 */
function ticketLine(item, parts, cfg = null) {
  const mods = (item.mods || []).filter(m => m.kind !== 'base' || m.label).map(m => modLine(m))
  const groups = []
  for (const p of parts || []) {
    const words = cfg ? skipWords(skippedBy(p, cfg, item, item.parts.indexOf(p))) : ''
    const key = p.name + '|' + (p.mods || []).map(m => m.text).join(',') + '|' + words
    const g = groups.find(x => x.key === key)
    if (g) g.count++
    else groups.push({ key, part: p, count: 1, words })
  }
  for (const { part, count, words } of groups) {
    mods.push({ kind: 'part', text: (count > 1 ? count + ' x ' : '') + part.name })
    if (words) mods.push({ kind: 'skipped', text: words, depth: 1 })
    for (const m of part.mods || []) mods.push(modLine(m, 1))
  }
  const skipped = cfg && !item.parts ? skipWords(skippedBy(item, cfg)) : ''
  return { qty: item.qty, name: item.name, seat: item.seat ?? null, note: item.note || null, allergies: item.allergies || [], modifiers: mods, ...(skipped ? { skipped } : {}) }
}

/** Ticket courses from [{ item, line, hold }], in course order. */
function courses(entries, fire) {
  const byCourse = new Map()
  for (const { item, line, hold } of entries) {
    const key = (item.course || '') + '|' + (hold ? 'hold' : '')
    if (!byCourse.has(key)) byCourse.set(key, { name: item.course || '', sort: item.course_sort ?? -1, hold: !!hold, fire: fire && !!item.course, lines: [] })
    byCourse.get(key).lines.push(line)
  }
  return [...byCourse.values()]
    .sort((a, b) => a.sort - b.sort || Number(a.hold) - Number(b.hold))
    .map(({ name, hold, fire: f, lines }) => ({ name, hold, fire: f, lines }))
}

// A dish waiting for its course to be fired (not one waiting for its time).
const isHeld = item => !item.fired_at && !item.fire_at

/**
 * Print jobs for the kitchen printers, marking what they print on the items
 * (the orders are changed in place). orders: { [id]: kitchen order }.
 * -> { jobs: [{ printer_id, station_id, kind: 'kitchen' | 'fire' | 'void' | 'allergy', title, ops, check_id, kitchen_order_id }], changed: [orderId] }
 * (a job per ticket, or per slip when the box's layout prints slips: printerLayout(), kitchenSlips())
 */
export function kitchenPrintJobs(orders, cfg, at) {
  const jobs = []
  const changed = new Set()
  if (!hasPrinters(cfg)) return { jobs, changed: [] }
  const mark = (item, key, sid) => { item[key] = { ...(item[key] || {}), [sid]: at } }
  for (const o of Object.values(orders || {})) {
    if (!o || o.status === 'merged') continue
    // station -> kind -> [{ item, line, hold }]
    const groups = new Map()
    const add = (sid, kind, entry) => {
      const g = groups.get(sid) || new Map()
      g.set(kind, [...(g.get(kind) || []), entry])
      groups.set(sid, g)
    }
    const holds = []
    for (const item of o.items || []) {
      const stations = new Set([...printersOn(item.route, cfg), ...(item.parts || []).flatMap(p => printersOn(p.route, cfg))])
      if (!stations.size) continue
      const times = flowTimes(item, cfg, at)
      for (const sid of stations) {
        if (item.voided_at) {
          if ((item.printed?.[sid] || item.hold_printed?.[sid]) && !item.void_printed?.[sid]) {
            // A meal deal's VOID lists the parts that printed here: a part
            // still to come along its way never printed, so it isn't voided.
            add(sid, 'void', { item, line: ticketLine(item, partsTo(item, sid, printedWays(item, sid))) })
            mark(item, 'void_printed', sid)
            changed.add(o.id)
          }
          continue
        }
        // Printed before printed_via was kept (28 Nov 2026): count every way
        // as printed. Deliberate, so open orders don't all print again on
        // the minute sweep after the change ships.
        if (item.printed?.[sid] && !item.printed_via?.[sid]) continue
        const ways = item.route?.[sid] || []
        const via = item.printed_via?.[sid] || {}
        if (isHeld(item)) {
          // HOLD only on the Orders in way, before the course is fired.
          if (ways.includes(START) && !via[START] && !item.hold_printed?.[sid]) {
            holds.push({ sid, entry: { item, line: ticketLine(item, partsTo(item, sid, [START]), cfg), hold: true } })
          }
          continue
        }
        if (!isFired(item, at)) continue
        // Each way into the printer prints once, when the dish comes along
        // it; the ways that have come by now share this run's ticket.
        const due = ways.filter(w => !via[w] && times.arrivedVia(sid, w))
        if (!due.length) continue
        // A held course fired later prints as FIRE on the Orders in way
        // (only where the hold was printed); any other way is a plain ticket.
        add(sid, due.includes(START) && item.hold_printed?.[sid] ? 'fire' : 'kitchen', { item, line: ticketLine(item, partsTo(item, sid, due), cfg) })
        if (!item.printed?.[sid]) mark(item, 'printed', sid)
        item.printed_via = { ...(item.printed_via || {}), [sid]: { ...via, ...Object.fromEntries(due.map(w => [w, at])) } }
        changed.add(o.id)
      }
    }
    // Held courses go on the order's ticket for that printer, or a ticket of
    // their own when only held courses were sent.
    for (const { sid, entry } of holds) {
      add(sid, 'kitchen', entry)
      mark(entry.item, 'hold_printed', sid)
      changed.add(o.id)
    }
    const where = (o.table ? 'Table ' + o.table : 'Order ' + (o.number || '')).trim()
    const allergyNow = o.allergy || ''
    for (const [sid, kinds] of groups) {
      const st = cfg.stations[sid]
      const layout = printerLayout(cfg, sid)
      for (const [kind, entries] of kinds) {
        const send = { ...sendHeader(o, at), station: st.name, void: kind === 'void', courses: courses(entries, kind === 'fire') }
        const title = (kind === 'void' ? 'Void ' : kind === 'fire' ? 'Fire ' : '') + where
        // One job per slip when the design prints slips (one job otherwise).
        for (const slip of kitchenSlips(send, layout)) {
          jobs.push({
            printer_id: st.settings.printer_id, station_id: sid, kind,
            title: slip.slip ? title + ' · slip ' + slip.slip.n + ' of ' + slip.slip.of : title,
            ops: kitchenTicket(slip, layout),
            check_id: o.check_id || null, kitchen_order_id: o.id,
          })
        }
      }
      // This ticket carries the flag as it is now.
      if ((o.allergy_printed?.[sid] ?? null) !== allergyNow) {
        o.allergy_printed = { ...(o.allergy_printed || {}), [sid]: allergyNow }
        changed.add(o.id)
      }
    }
    // The flag changed since a printer printed this order (and nothing is
    // printing there now to carry it): an ALLERGY UPDATE ticket there.
    for (const [sid, last] of Object.entries(o.allergy_printed || {})) {
      if (groups.has(sid) || last === allergyNow || !isPrinter(cfg, sid) || o.status === 'merged') continue
      const st = cfg.stations[sid]
      const send = { ...sendHeader(o, at), station: st.name, allergyUpdate: true, courses: [] }
      jobs.push({
        printer_id: st.settings.printer_id, station_id: sid, kind: 'allergy',
        title: 'Allergy ' + where,
        // One ticket for the order, never slips.
        ops: kitchenTicket(send, printerLayout(cfg, sid)),
        check_id: o.check_id || null, kitchen_order_id: o.id,
      })
      o.allergy_printed = { ...o.allergy_printed, [sid]: allergyNow }
      changed.add(o.id)
    }
  }
  return { jobs, changed: [...changed] }
}

/** Whether any of these orders has something for a printer now (the minute sweep asks before sending kitchen.print_due). */
export function printsDue(orders, cfg, at) {
  if (!hasPrinters(cfg)) return false
  return kitchenPrintJobs(structuredClone(orders || {}), cfg, at).jobs.length > 0
}

/**
 * When printer `sid` prints a dish whose way is `route` (itemRoute()'s, with
 * its Splitters not decided yet): the rule kitchenPrintJobs() follows, worked
 * out from the flow alone, for the designer's Check a dish. A dish prints once
 * for each way in, as it comes along it, and ways that come at the same moment
 * print once: Orders in comes when the dish is fired, a kitchen screen when it
 * bumps, a Sleeper when it wakes, and a box nobody bumps (a Setter, another
 * printer) when the dish reached it, so a way through a Setter comes with the
 * way into the Setter. A Splitter's stations are one or the other: the kitchen
 * keeps the one it picks (balanceTicket()), so they are worked out one pick
 * at a time.
 *   kindOf(id)  a node's station kind
 * -> [{ if: { [splitterId]: [stationId] } | null, prints: [[[id]]] }], one
 *    entry per way the Splitters can send the dish that prints differently
 *    here (if: null when they make no difference). prints: the tickets in
 *    order, each the moments it waits for (more than one: it prints once the
 *    last of them comes), each moment [START] or the stations whose bump or
 *    wake it is (more than one: whichever a Splitter picks). No prints: the
 *    dish doesn't reach the printer that way.
 */
export function printerPrints(route, sid, kindOf) {
  route = route || {}
  const nodes = Object.keys(route)
  const cfg = { stations: Object.fromEntries(nodes.map(id => [id, { kind: kindOf(id) }])) }
  const outsOf = Object.fromEntries(nodes.filter(id => kindOf(id) === 'balance')
    .map(b => [b, nodes.filter(n => route[n].includes(b))]))
  // Every way the Splitters can pick (a few at most in a real flow).
  let combos = [{}]
  for (const [b, outs] of Object.entries(outsOf)) {
    combos = combos.flatMap(c => (outs.length ? outs : [null]).map(o => ({ ...c, [b]: o }))).slice(0, 64)
  }
  const groups = new Map()
  for (const combo of combos) {
    const asked = {}
    const r = resolveBalances(route, cfg, b => (asked[b] = combo[b] ?? null))
    const pickOf = Object.fromEntries(Object.entries(asked).filter(([, s]) => s).map(([b, s]) => [s, b]))
    const order = routeOrder(r)
    const depth = id => order.indexOf(id)
    // What a way into the printer waits for: Orders in, bumps, wakes.
    const waits = (w, n = 0) => {
      if (w === START) return [START]
      const kind = kindOf(w)
      if (isBumpKind(kind) || kind === 'sleeper') return [w]
      if (n > 60) return []
      return [...new Set((r[w] || []).flatMap(p => waits(p, n + 1)))]
    }
    const prints = new Map()
    for (const w of r[sid] || []) {
      let at = waits(w)
      // Every bump comes after the dish is fired.
      if (at.length > 1) at = at.filter(x => x !== START)
      at.sort((a, b) => depth(a) - depth(b))
      // A Splitter's station stands for whichever one it picks.
      const key = at.map(x => (pickOf[x] ? 'pick:' + pickOf[x] : x)).join('+')
      if (key && !prints.has(key)) prints.set(key, at)
    }
    const list = [...prints.entries()].sort(([, a], [, b]) => Math.max(...a.map(depth)) - Math.max(...b.map(depth)))
    const sig = list.map(([k]) => k).join('|')
    const g = groups.get(sig) || { picks: {}, prints: list.map(([, at]) => at.map(() => [])) }
    list.forEach(([, at], i) => at.forEach((x, j) => { if (!g.prints[i][j].includes(x)) g.prints[i][j].push(x) }))
    for (const [b, s] of Object.entries(asked)) {
      if (!g.picks[b]) g.picks[b] = []
      if (s && !g.picks[b].includes(s)) g.picks[b].push(s)
    }
    groups.set(sig, g)
  }
  return [...groups.values()].map(({ picks, prints }) => {
    // Name only the Splitters whose pick makes a difference here.
    const when = Object.entries(picks).filter(([b, ss]) => ss.length && ss.length < outsOf[b].length)
    return { if: groups.size > 1 && when.length ? Object.fromEntries(when) : null, prints }
  })
}
