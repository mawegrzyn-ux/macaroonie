// A delivery being booked in, kept on this device until it is saved: a phone put to
// sleep, a page loaded again, a dropped connection or a wrong tap loses nothing that
// was typed at the back door (receive.jsx). Kept in localStorage, one for each order,
// or for each supplier at a venue for a delivery that came without one, for a week.
// Of its lines only the ones somebody ticked or changed are kept, with what the
// delivery was then (po.stamp, the API's: 'open:…' before it is booked in,
// 'received:…' after). Once somebody else has booked it in or corrected it, theirs
// stays and what was typed here is no use any more; an order only changed since is
// still to be booked in, and what was typed goes over it as it is now.
// It is also how a save whose answer never came is settled: what was sent is kept
// with it, and beforeAgain() finds whether it got there, so trying again never books
// a delivery in twice. No React here: api/test/purchasing-delivery-words.test.mjs.
//
//   keepKey(po)                       which delivery it is
//   readKept(key) / keep(key, what) / dropKept(key)
//   keptFor(po)                       what was typed for it, while it still is what it was typed on
//   formToKeep(form, start) / formFromKept(kept, start, po)
//   keptNew(venueId)                  deliveries with no order, started here and not saved (sent: a try with no answer)
//   sameDelivery(po, body)            does this order say what was sent
//   beforeAgain(api, po, sent)        the order as saved, when the last try got there after all
//   takenSays(taken, now, tz)         who booked it in, or corrected it, meanwhile

import { nearTime } from './deliveryWords.js'

const PREFIX = 'maca_booking_in:'
const KEEP_MS = 7 * 86_400_000
// A device's clock may be off by some minutes from the server's.
const CLOCK_MS = 30 * 60_000

const store = () => { try { return globalThis.localStorage ?? null } catch { return null } }

export const keepKey = po => po.id || 'new:' + po.venue_id + ':' + po.supplier_id

export function readKept(key) {
  try {
    const x = JSON.parse(store()?.getItem(PREFIX + key) || 'null')
    if (!x?.at || !x.form) return null
    if (Date.now() - x.at > KEEP_MS) { dropKept(key); return null }
    return x
  } catch { return null }
}

/** Whether it could be kept (a private window may refuse, or be full): when not, leaving the page asks. */
export function keep(key, what) {
  try {
    const s = store()
    if (!s) return false
    s.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), ...what }))
    return true
  } catch { return false }
}

export function dropKept(key) {
  try { store()?.removeItem(PREFIX + key) } catch { /* nothing kept */ }
}

/** [{ key, at, supplier: { id, name }, sent }], the last one first. */
export function keptNew(venueId) {
  const s = store()
  const out = []
  try {
    for (const k of Object.keys(s || {}).filter(k => k.startsWith(PREFIX + 'new:' + venueId + ':'))) {
      const key = k.slice(PREFIX.length)
      const x = readKept(key)
      if (x?.supplier) out.push({ key, at: x.at, supplier: x.supplier, sent: x.sent || null })
    }
  } catch { /* nothing kept */ }
  return out.sort((a, b) => b.at - a.at)
}

const notIn = stamp => String(stamp).startsWith('open')

/** What was typed for this delivery here, or null: also when somebody else booked it in, or corrected it, since. */
export function keptFor(po) {
  const k = readKept(keepKey(po))
  return k && (!po.id || k.stamp === po.stamp || (notIn(k.stamp) && notIn(po.stamp))) ? k : null
}

const alike = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** The form as it is kept. start, po: the form and the order as they were when it opened. `of`: how many were ordered then. */
export function formToKeep(form, start, po) {
  const ordered = new Map(po.lines.map(l => [l.id, l.qty]))
  const rows = Object.entries(form.rows).filter(([id, r]) => !alike(r, start.rows[id])).map(([id, r]) => [id, { ...r, of: ordered.get(id) }])
  return { ...form, rows: Object.fromEntries(rows) }
}

/** What was kept over the delivery as it is now: a line ordered in another quantity since is ticked again, unless it was counted. */
export function formFromKept(kept, start, po) {
  const rows = { ...start.rows }
  for (const l of po.lines) {
    const { of, ...r } = kept.rows?.[l.id] || {}
    if ('ticked' in r && (r.changed || of === l.qty)) rows[l.id] = r
  }
  return { ...start, ...kept, rows }
}

// To the three decimals a quantity is kept with: 2.3456 typed comes back as 2.346, and is the same delivery.
const same = (a, b) => Math.abs(Number(a || 0) - Number(b || 0)) < 0.00051
const text = s => String(s ?? '').trim()

/** Does an order booked in say what `body` (POST /pos/:id/receive) sent: every line, every extra and the notes. */
export function sameDelivery(po, body) {
  if (po?.status !== 'received' || !body) return false
  const lines = new Map(po.lines.map(l => [l.id, l]))
  for (const l of body.lines || []) {
    const saved = lines.get(l.id)
    // A line taken off (nothing came of one that wasn't ordered) is gone.
    if (!saved) { if (same(l.received_qty, 0)) continue; return false }
    if (!same(saved.received_qty, l.received_qty) || saved.receive_status !== l.status || text(saved.receive_note) !== text(l.note)) return false
    lines.delete(l.id)
  }
  const extras = [...lines.values()]
  const add = body.add || []
  if (extras.length !== add.length || text(po.receive_notes) !== text(body.notes)) return false
  return add.every(a => {
    const i = extras.findIndex(l => l.item_id === a.item_id && same(l.received_qty, a.received_qty))
    if (i < 0) return false
    extras.splice(i, 1)
    return true
  })
}

/** sent: { at, body }, the last try with no answer. The order it made or booked in, or null when it never got there. */
export async function beforeAgain(api, po, sent) {
  if (!sent) return null
  if (po.id) {
    const now = await api.get('/purchasing/pos/' + po.id)
    return sameDelivery(now, sent.body) ? now : null
  }
  const day = sent.body.received_date
  const found = await api.get(`/purchasing/pos?venue_id=${po.venue_id}&supplier_id=${po.supplier_id}&status=received&from=${day}&to=${day}&limit=50`)
  for (const p of found.filter(p => p.no_order && new Date(p.created_at).getTime() >= sent.at - CLOCK_MS)) {
    const made = await api.get('/purchasing/pos/' + p.id)
    if (sameDelivery(made, { lines: [], add: sent.body.lines, notes: sent.body.notes })) return made
  }
  return null
}

/** Said when somebody else got to a delivery first. taken: { by, at, corrected }, or { changed } while it isn't booked in; kept: whether what was typed is on this device, null when nothing was. */
export function takenSays({ by, at, corrected, changed }, now, tz, kept = true) {
  if (changed) return 'This order was changed while you had it open, so nothing is booked in yet. See what it says now, then '
    + (kept ? 'carry on: what you typed is kept here.' : kept === null ? 'book it in.' : 'book it in: what you typed couldn\'t be kept on this device.')
  const who = by || 'Somebody'
  return (corrected ? who + ' corrected this delivery ' : who + ' booked this delivery in ') + (at ? nearTime(at, now, tz) : 'meanwhile')
    + ', while you had it open. Theirs stays, and what you typed here isn\'t saved.'
}
