// The Sales imports page in words: whether your other tills' sales are
// arriving, what is kept for a venue, and what disconnecting takes away.
// Relative imports only: api/test reads this file.

export const count = (n, one, many = one + 's') => Number(n || 0).toLocaleString('en-GB') + ' ' + (Number(n) === 1 ? one : many)

const andList = l => l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1]

/** The sentence under the page's name. `ago` says how long since a time. */
export function importsSentence(connections, ago) {
  if (!connections.length) return 'No other till is connected.'
  const wrong = connections.filter(c => c.status !== 'paused' && (c.status === 'error' || c.last_sync_error || c.late))
  if (wrong.length) return andList(wrong.map(c => c.name)) + (wrong.length === 1 ? ' needs' : ' need') + ' a look: sales may be missing.'
  const paused = connections.filter(c => c.status === 'paused')
  if (paused.length === connections.length) return paused.length === 1 ? 'Paused: no sales are fetched.' : 'All paused: no sales are fetched.'
  const running = connections.filter(c => c.status !== 'paused')
  if (!running.some(c => c.venues.length)) return count(connections.length, 'till') + ' connected. Link a venue to start keeping its sales.'
  const last = running.map(c => c.last_sync_ok_at).filter(Boolean).sort().pop()
  const head = count(running.length, 'till') + ' connected' + (paused.length ? ', ' + paused.length + ' paused' : '')
  return head + '. ' + (last ? 'Sales last fetched ' + ago(last) + '.' : 'No sales fetched yet.')
}

/** What is kept for a venue. `day` writes a YYYY-MM-DD. */
export function keptWords(v, day) {
  if (!v.checks) return 'No receipts kept yet.'
  const extra = [v.refunds && count(v.refunds, 'refund'), v.cancelled && count(v.cancelled, 'cancelled', 'cancelled')].filter(Boolean)
  const span = v.first_day ? ', ' + (v.first_day === v.last_day ? day(v.first_day) : day(v.first_day) + ' to ' + day(v.last_day)) : ''
  return count(v.checks, 'receipt') + ' kept' + span + (extra.length ? ' (' + extra.join(', ') + ')' : '') + '.'
}

/** How much of the item sales is mapped to a dish, or kept as sold. */
export function matchWords(m) {
  if (m?.percent == null) return 'No item sales in the last ' + (m?.days || 30) + ' days yet.'
  if (Number(m.percent) >= 100) return 'Every item sold in the last ' + m.days + ' days is mapped.'
  return m.percent + '% of the last ' + m.days + ' days\' item sales are mapped.'
}

/** How a connection's sales arrive: sent as they happen, or fetched. */
export function speedWords(c, label, ago) {
  const w = c.webhook || {}
  if (!w.registered && !w.last_at) {
    return w.set ? 'Every 15 minutes, until ' + label + ' has the address made here.' : 'Every 15 minutes.'
  }
  const signed = c.system === 'square' ? (w.signed ? ' Signature key ending ' + w.signature_hint + '.' : ' No signature key yet.') : ''
  return label + ' sends each sale as it happens' + (w.last_at ? ', last ' + ago(w.last_at) : '') + '.' + signed
}

/** What disconnecting deletes. */
export function goneWords(c) {
  const receipts = c.venues.reduce((n, v) => n + (v.checks || 0), 0)
  const loyverse = c.system === 'loyverse'
  return [
    receipts ? 'Every sale kept from it goes too: ' + count(receipts, 'receipt') + '.' : 'No sales are kept from it yet.',
    c.venues.length ? (c.venues.length === 1 ? 'Its venue is unlinked' : 'Its ' + c.venues.length + ' venues are unlinked')
      + (loyverse ? ', and how it fills the cash-up is forgotten.' : '.') : '',
    loyverse ? 'Cash-up days already filled keep their figures.' : '',
    c.auth_kind === 'oauth' ? 'Macaroonie gives back its access to the Square account.' : '',
  ].filter(Boolean).join(' ')
}
