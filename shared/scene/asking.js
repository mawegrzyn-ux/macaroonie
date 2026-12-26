// Customers who walk up to a till a person has taken in a practice group's
// live restaurant (docs/RESTAURANT_SCENE.md 6), and whether they got what they
// asked for. A customer is { id, device_id, came_at, name, type, pays, lines:
// [{ key, name, qty, mods }] }; a check is the till's own (shared/pos/checks.js)
// with put_at, when the server had it sent: a tablet's clock may be wrong.
// Pure: no database and no clock.

import { groupModifiers, modifierText } from '../pos/pricing.js'

const picks = mods => (mods || []).map(m => [m.prefix || '', m.group_id, m.option_id].join('.')).sort().join(',')
const words = mods => groupModifiers(mods || []).map(modifierText).filter(Boolean)

/** A check's line as a customer says it. key: the same dish with the same choices has the same one. */
export function asked(line) {
  const parts = line.combo || []
  return {
    key: [line.item_id, picks(line.modifiers), parts.map(p => p.item_id + ':' + picks(p.modifiers)).sort().join('+')].join('|'),
    name: line.name, qty: line.qty,
    mods: [...words(line.modifiers), ...parts.map(p => [p.name, ...words(p.modifiers)].join(', '))],
  }
}

/** The same thing asked for twice, said once: 2 x it. */
export const together = lines => [...lines.reduce((m, l) => m.set(l.key, m.has(l.key) ? { ...m.get(l.key), qty: m.get(l.key).qty + l.qty } : l), new Map()).values()]

const inWords = (l, qty) => (qty > 1 ? qty + ' x ' : '') + l.name + (l.mods.length ? ' (' + l.mods.join(', ') + ')' : '')

/** What is not on the order that was asked for, and what is that wasn't: { missing, extra }, in words. */
export function compared(wanted, got) {
  const [a, b] = [wanted, got].map(list => new Map(together(list).map(l => [l.key, l])))
  const less = (x, y) => [...x].flatMap(([k, l]) => { const left = l.qty - (y.get(k)?.qty || 0); return left > 0 ? [inWords(l, left)] : [] })
  return { missing: less(a, b), extra: less(b, a) }
}

const sentAt = c => new Date(c.put_at).getTime()
const isPutThrough = c => c.mode !== 'table' && !c.cancelled && !!c.put_at

/**
 * The customers with who has been served: the first in a till's line has the
 * first order put through there since they came. Each comes back with
 * served: null | { check_id, missing, extra }.
 */
export function served(guests, checks) {
  const taken = new Set(guests.map(g => g.served?.check_id).filter(Boolean))
  const free = checks.filter(c => isPutThrough(c) && !taken.has(c.id)).sort((a, b) => sentAt(a) - sentAt(b))
  return [...guests].sort((a, b) => new Date(a.came_at) - new Date(b.came_at)).map(g => {
    if (g.served) return g
    const n = free.findIndex(c => c.opened_device_id === g.device_id && sentAt(c) >= new Date(g.came_at).getTime())
    if (n < 0) return { ...g, served: null }
    const [c] = free.splice(n, 1)
    return { ...g, served: { check_id: c.id, ...compared(g.lines, c.lines.filter(l => l.status !== 'voided').map(asked)) } }
  })
}
