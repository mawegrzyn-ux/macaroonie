// The central kitchen in words (docs/INVENTORY.md 6.5): its list, and what a
// venue asked it for. Every figure is the API's. Relative imports only:
// api/test reads this file.

import { formatBase } from '../../../../shared/procurement.js'
import { count, dayName, names } from './stockWords.js'

/** data: GET /stock/venues/:id/kitchen. */
export function kitchenSays(data) {
  if (!data) return ''
  if (!data.days.length) return data.is_kitchen ? 'Nothing is waiting to be sent.' : 'This venue isn\'t set up as a central kitchen.'
  const late = data.days.filter(d => d.late).reduce((n, d) => n + d.count, 0)
  const all = data.days.reduce((n, d) => n + d.count, 0)
  return count(all, 'request') + ' to send, the first for ' + dayName(data.days[0].day) + (late ? '. ' + count(late, 'is', 'are') + ' late.' : '.')
}

/** What a figure to make is made of: "8 kg asked for, 2 kg kept back, 3 kg on hand". */
export function needWords(r) {
  const base = n => formatBase(n, r.base_unit)
  return [
    r.asked_base > 0 && base(r.asked_base) + ' asked for',
    r.for_batches_base > 0 && base(r.for_batches_base) + ' for other batches',
    r.keep_base > 0 && base(r.keep_base) + ' to keep here',
    r.on_hand == null ? 'not counted yet' : r.on_hand < 0 ? 'below zero on stock' : base(r.on_hand) + ' on hand',
  ].filter(Boolean).join(', ')
}

/** Where a line of a request is: "5 kg asked for", "5 kg asked for, 4 kg sent, 3 kg arrived". */
export function lineWords(l) {
  const base = n => formatBase(n, l.base_unit)
  return base(l.qty_base) + ' asked for' + (l.sent_base > 0 ? ', ' + base(l.sent_base) + ' sent' : '') + (l.arrived_base > 0 ? ', ' + base(l.arrived_base) + ' arrived' : '')
}

/** A request's items in a few words: "5 kg House sauce, 10 kg Chicken". */
export const itemsWords = (lines, most = 4) => names(lines.map(l => formatBase(l.qty_base, l.base_unit) + ' ' + l.name), most)

/** What didn't, or won't, come of a request that is over, else ''. */
export function shortWords(a) {
  if (!['on_way', 'arrived', 'not_coming'].includes(a.state)) return ''
  const missing = a.lines.map(l => ({ l, n: l.qty_base - (a.state === 'arrived' ? l.arrived_base : l.sent_base) })).filter(x => x.n > 0.001)
  return missing.length ? 'Short: ' + names(missing.map(({ l, n }) => formatBase(n, l.base_unit) + ' ' + l.name), 6) : ''
}

export const STATE_TONE = { asked: 'due', part_sent: 'due', on_way: 'info', arrived: 'done', not_coming: 'late', cancelled: 'plain' }

/** A base quantity in the unit a person would type it in: whole tens of grams in kg, else the base unit. */
export function typedFrom(base, item) {
  const units = item?.units || [], u = units.find(x => x.key === item?.default_unit) || units[0]
  return u ? { qty: Math.round((base / u.base_qty) * 1000) / 1000, unit: u.key } : { qty: base, unit: item?.base_unit }
}
