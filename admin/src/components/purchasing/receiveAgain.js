// A booking in whose answer never came: did it get there? Trying again must not make
// a delivery without an order twice (POST /venues/:id/deliveries makes a new one each
// time, and its stock with it). What was sent is looked for first. An order's own
// booking in needs no looking: the API knows it by its stamp (receive.jsx's body).
// No React here: api/test/purchasing-meanwhile.test.mjs.
//
//   sameDelivery(po, body)      does this order say what was sent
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
