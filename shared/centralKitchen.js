// shared/centralKitchen.js
//
// A central kitchen that supplies the venues (docs/INVENTORY.md 6.5): what
// became of a request, and what the kitchen has to make. Pure; the API and the
// pages read the same.
//
//   askLines(lines, transfers)   each line with what was sent and arrived, from the request's transfers
//   askState(ask, lines, transfers)   ASK_STATES' key
//   anySent(lines, transfers)    whether anything went for it, a substitute too
//   isOpen(ask)                  whether the kitchen still has something to send
//   changeProblem(ask, sent, settings, now, name)   why the venue can't change it any more, or null
//   askEntry(line, on_hand)      what Send starts a line at: { qty, unit }
//   kitchenNeeds({ need, keep, hand, partsOf })   what to make or get in, batches in batches too
//   supplyProblem({ kitchens, items, venues })   why a set-up can't be: an item from two kitchens, or round in a circle

import { deliveryDayProblem } from './procurement.js'

export const ASK_STATES = {
  asked: 'Asked for',
  part_sent: 'Part sent',
  on_way: 'On its way',
  arrived: 'Arrived',
  not_coming: 'Not coming',
  cancelled: 'Cancelled',
}
/** How long the venue is told that something came short, in hours. */
export const SHORT_TOLD_HOURS = 48

const EPS = 0.0001
const r4 = n => Math.round(n * 10000) / 10000

/**
 * lines = [{ item_id, qty_base, ... }]; transfers = [{ status, lines: [{ item_id, qty_base,
 * received_base }] }], every one sent for the request. Of a cancelled transfer only what had
 * arrived was sent: the rest came back, or never left.
 */
export function askLines(lines, transfers) {
  const sent = new Map(), got = new Map()
  for (const t of transfers || []) {
    for (const l of t.lines) {
      const came = l.received_base || 0
      sent.set(l.item_id, (sent.get(l.item_id) || 0) + (t.status === 'cancelled' ? came : l.qty_base))
      got.set(l.item_id, (got.get(l.item_id) || 0) + came)
    }
  }
  return lines.map(l => {
    const s = r4(sent.get(l.item_id) || 0)
    const left = r4(l.qty_base - s)
    return { ...l, sent_base: s, arrived_base: r4(got.get(l.item_id) || 0), to_send_base: left > EPS ? left : 0 }
  })
}

/** Whether anything went for it: a line's food, or a transfer still on its way with something else in its place. */
export const anySent = (lines, transfers) => lines.some(l => l.sent_base > 0) || (transfers || []).some(t => t.status !== 'cancelled')

export const isOpen = a => !a.cancelled_at && !a.closed_at && !a.settled_at

/** lines: askLines()'s. A request is over when all of it is sent or somebody said nothing more is coming. */
export function askState(ask, lines, transfers) {
  if (ask.cancelled_at) return 'cancelled'
  const sent = anySent(lines, transfers)
  const over = !!ask.closed_at || lines.every(l => l.to_send_base <= 0)
  if (!sent) return over ? 'not_coming' : 'asked'
  if (!over) return 'part_sent'
  return (transfers || []).some(t => t.status === 'sent') ? 'on_way' : 'arrived'
}

/** ask with its transfers (loadAsks()); now: { date, time } at the kitchen. */
export function changeProblem(ask, lines, settings, now, name = 'The kitchen') {
  if (ask.cancelled_at) return 'This request was cancelled.'
  if (anySent(lines, ask.transfers)) return name + ' has sent some of it already. Ring them about the rest.'
  if (ask.closed_at) return name + ' said nothing more is coming.'
  const why = deliveryDayProblem({ ...settings, delivery_days: [] }, ask.day, now, name)
  return why ? 'The time to change it has passed. Ring ' + name + ', and they send what you agree.' : null
}

/** What Send starts a line at, in base units: what is still to send, no more than there is where that is known. */
export const askEntry = (line, onHand) => (onHand == null ? line.to_send_base : r4(Math.min(line.to_send_base, Math.max(0, onHand))))

/**
 * What the kitchen has to make or get in, by item. need: Map item -> asked for and not sent (base);
 * keep: Map item -> what it keeps back for itself; hand: Map item -> on hand (null: never counted);
 * partsOf(item, qty): the other kept batches a batch of it takes, [{ item_id, qty_base }].
 * An item never counted, or below zero, has no figure (`count_first`): the sum would be wrong either
 * way. What it would take of others is then worked out from all that is wanted of it.
 * -> [{ item_id, asked_base, keep_base, for_batches_base, on_hand, count_first, to_make_base }], what is wanted only
 */
export function kitchenNeeds({ need, keep = new Map(), hand = new Map(), partsOf = () => [] }) {
  let inner = new Map(), rows = []
  for (let round = 0; round < 12; round++) {
    const ids = new Set([...need.keys(), ...keep.keys(), ...inner.keys()])
    rows = [...ids].map(id => {
      const on = hand.get(id) ?? null
      const first = on == null || on < -EPS
      const wanted = r4((need.get(id) || 0) + (keep.get(id) || 0) + (inner.get(id) || 0))
      const make = Math.max(0, r4(wanted - (first ? 0 : on)))
      return {
        item_id: id, asked_base: r4(need.get(id) || 0), keep_base: r4(keep.get(id) || 0), for_batches_base: r4(inner.get(id) || 0),
        on_hand: on, count_first: first, to_make_base: first ? null : make, _make: make,
      }
    })
    const next = new Map()
    for (const r of rows) if (r._make > EPS) for (const p of partsOf(r.item_id, r._make)) next.set(p.item_id, r4((next.get(p.item_id) || 0) + p.qty_base))
    const same = next.size === inner.size && [...next].every(([k, v]) => Math.abs((inner.get(k) || 0) - v) <= EPS)
    inner = next
    if (same) break
  }
  return rows.filter(r => r.asked_base > 0 || r.for_batches_base > 0 || (r.to_make_base ?? 0) > 0 || (r.count_first && r.keep_base > 0)).map(({ _make, ...r }) => r)
}

/**
 * kitchens = every one that is on, as it would be saved: [{ venue_id, name, items: [item id], venues: [venue id] }].
 * nameOf(id): an item's or a venue's name. -> why it can't be so, or null.
 */
export function supplyProblem(kitchens, nameOf = id => id) {
  const from = new Map() // item|venue -> the kitchen venue it comes from
  for (const k of kitchens) {
    for (const v of k.venues) {
      if (v === k.venue_id) return k.name + ' can\'t supply itself.'
      for (const i of k.items) {
        const other = from.get(i + '|' + v)
        if (other) return nameOf(v) + ' gets ' + nameOf(i) + ' from ' + nameOf(other) + ' already. An item comes to a venue from one kitchen.'
        from.set(i + '|' + v, k.venue_id)
      }
    }
  }
  for (const k of kitchens) for (const i of k.items) {
    const seen = new Set([k.venue_id])
    for (let at = from.get(i + '|' + k.venue_id); at; at = from.get(i + '|' + at)) {
      if (at === k.venue_id) return nameOf(i) + ' would go round in a circle: ' + k.name + ' supplies it and is supplied with it, so nobody makes or buys it.'
      if (seen.has(at)) break
      seen.add(at)
    }
  }
  return null
}
