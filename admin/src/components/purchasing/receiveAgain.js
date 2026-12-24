// A booking in whose answer never came: did it get there? Trying again must not make
// a delivery without an order twice (POST /venues/:id/deliveries makes a new one each
// time, and its stock with it). What was sent is looked for first. An order's own
// booking in, or its correction, is told by the order's stamp: while that is still the
// one the body was sent on, nothing arrived and it is sent again.
// No React here: api/test/purchasing-{meanwhile,delivery-words}.test.mjs.
//
//   sameDelivery(po, body)      does this order say the lines and notes that were sent
//   sameCheck(po, body)         and the food safety check that was sent
//   gotIn(po, body)             the order as read now is what `body` (receive) made of it
//   tempsOf(po)                 { chilled, frozen }: the temperatures its check has, or null
//   madeAlready(api, po, sent)  sent: { at, body }, the last try with no answer -> the
//                               delivery it made, or null when it never got there

// A device's clock may be off by some minutes from the server's.
const CLOCK_MS = 30 * 60_000
// To the three decimals a quantity is kept with: 2.3456 typed comes back as 2.346, and is the same delivery.
const same = (a, b) => Math.abs(Number(a || 0) - Number(b || 0)) < 0.00051
const text = s => String(s ?? '').trim()

/** Does an order booked in say what `body` ({ lines, add, notes }) sent: every line, every extra and the notes. */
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

/** The temperatures of an order's delivery check: its items carry them, by how each is stored. */
export function tempsOf(po) {
  const of = storage => po.delivery_check?.items?.find(i => i.temp_c != null && po.lines.find(l => l.item_name === i.name)?.storage === storage)?.temp_c ?? null
  return { chilled: of('chilled'), frozen: of('frozen') }
}

export function sameCheck(po, body) {
  const now = po?.delivery_check, was = body?.check
  if (!now || !was) return false
  const temps = tempsOf(po)
  const temp = (a, b) => (a == null) === (b == null) && same(a, b)
  return ['packaging_ok', 'damage_ok', 'quality_ok', 'accepted'].every(k => !!now[k] === !!was[k])
    && text(now.corrective_action) === text(was.corrective_action) && temp(temps.chilled, was.chilled_temp_c) && temp(temps.frozen, was.frozen_temp_c)
}

/**
 * Did a booking in, or a correction, get there? Not while the order's stamp is the one it was sent on:
 * a correction of a temperature only leaves every line as it was, so the lines alone can't tell. (One that
 * changed nothing the stamp is made of, an invoice's prices, may have: sending it again only saves the same.)
 * With another stamp it is ours when all it sent is there; anything else is the API's to refuse (409).
 */
export function gotIn(po, body) {
  if (!po || !body || (body.stamp && po.stamp === body.stamp)) return false
  return sameDelivery(po, body) && sameCheck(po, body)
    && (!body.invoice_id || (po.invoices || []).some(i => i.id === body.invoice_id))
    && (!body.received_date || po.delivery_date === body.received_date)
}

export async function madeAlready(api, po, sent) {
  if (!sent) return null
  const day = sent.body.received_date
  const found = await api.get(`/purchasing/pos?venue_id=${po.venue_id}&supplier_id=${po.supplier_id}&status=received&from=${day}&to=${day}&limit=50`)
  for (const p of found.filter(p => p.no_order && new Date(p.created_at).getTime() >= sent.at - CLOCK_MS)) {
    const made = await api.get('/purchasing/pos/' + p.id)
    if (sameDelivery(made, { lines: [], add: sent.body.lines, notes: sent.body.notes })) return made
  }
  return null
}
