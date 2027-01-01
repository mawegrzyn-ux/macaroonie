// Phone orders on the till (docs/TEXT_MESSAGES.md 5): today's list, kept up to
// date while someone is signed in, and the words for each. Taken, priced and
// paid in the cloud (api/src/services/phoneOrderSvc.js): nothing works offline.

import { useEffect, useSyncExternalStore } from 'react'
import { phoneCall, toast } from './store.js'

const EVERY_MS = 10000
let list = null
const subs = new Set()
const put = next => { list = next; for (const f of subs) f() }

export const money = p => '\u00a3' + ((Number(p) || 0) / 100).toFixed(2)
export const usePhoneOrders = () => useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f) }, () => list)

/** Asks for the list; an order that was waiting and is paid now is said, whatever page the till is on. */
export async function loadPhoneOrders() {
  const r = await phoneCall('get', '')
  if (!r.ok) return
  for (const o of paidSince(list, r.orders)) toast(o.guest_name + ' paid ' + money(o.total_pence) + (o.is_asap ? ': it is in the kitchen' : ''), 'ok', 8000)
  for (const o of changedSince(list, r.orders)) toast(o.guest_name + ' changed their order: now ' + money(o.total_pence), 'ok', 8000)
  put(r.orders)
}

/** The orders paid between two lists. */
export const paidSince = (before, now) => (before ? now.filter(o => o.state === 'paid' && before.some(b => b.state === 'waiting' && (b.id === o.id || b.id === o.replaces_id))) : [])

/** The orders a guest changed between two lists: each change is a new order. */
export const changedSince = (before, now) => (before ? now.filter(o => o.guest_change && o.state === 'waiting' && !before.some(b => b.id === o.id)) : [])

const WHAT = { dishes: 'the dishes', time: 'the time', address: 'the address', notes: 'the note', allergies: 'the allergies' }
/** "Changed by the guest: the dishes and the time. It was £23.50." */
export function changeText(o) {
  if (!o.guest_change) return null
  const w = o.guest_change.what.map(k => WHAT[k] || k)
  return 'Changed by the guest: ' + (w.length > 1 ? w.slice(0, -1).join(', ') + ' and ' + w.at(-1) : w[0]) + '. It was ' + money(o.guest_change.from_pence) + '.'
}

export function usePhoneWatch(on) {
  useEffect(() => {
    if (!on) { put(null); return undefined }
    loadPhoneOrders()
    const t = setInterval(loadPhoneOrders, EVERY_MS)
    return () => clearInterval(t)
  }, [on])
}

export const clock = (at, tz) => new Intl.DateTimeFormat('en-GB', { timeZone: tz || undefined, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(at))
const dayOf = (at, tz) => new Intl.DateTimeFormat('en-GB', { timeZone: tz || undefined, weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(at))

/** "Delivery to SG12 9DP, about 19:15" */
export function whenText(o, tz, now = new Date()) {
  const day = dayOf(o.promised_at, tz)
  return (o.fulfilment === 'delivery' ? 'Delivery' + (o.delivery?.postcode ? ' to ' + o.delivery.postcode : '') : 'Collection')
    + (day === dayOf(now, tz) ? '' : ', ' + day) + (o.is_asap ? ', about ' : ', ') + clock(o.promised_at, tz)
}

/** What became of the text: { text, bad }. */
export function textWords(o) {
  const s = o.text_status
  if (s === 'delivered') return { text: 'Text arrived' }
  if (s === 'sent') return { text: 'Text sent' }
  if (s === 'queued' || s === 'sending') return { text: 'Sending the text' }
  if (s === 'unsure') return { text: 'We can\'t tell if the text went. Ask the guest.', bad: true }
  if (o.text_reason === 'day_limit') return { text: 'Not sent: your limit of texts for today is reached (Texts, Set up)', bad: true }
  if (o.text_reason === 'number_limit') return { text: 'Not sent: this number had too many texts today', bad: true }
  return { text: 'The text didn\'t arrive. Check the number and change the order.', bad: true }
}

/** { label, tone: 'warn' | 'ok' | 'bad' | 'plain' } */
export function stateWords(o, tz, now = Date.now()) {
  if (o.state === 'waiting') return { tone: 'warn', label: 'Waiting, ' + Math.max(1, Math.ceil((new Date(o.pay_by) - now) / 60000)) + ' min left' }
  if (o.state === 'paid') return { tone: 'ok', label: 'Paid' + (o.placed_at ? ' ' + clock(o.placed_at, tz) : '') + (o.refunded_pence > 0 ? ', refunded ' + money(o.refunded_pence) : '') }
  if (o.paid_pence > o.refunded_pence) return { tone: 'bad', label: 'Money to give back: see Online orders' }
  if (o.refunded_pence > 0) return { tone: 'bad', label: o.placed_at ? 'Cancelled, money given back' : 'Paid too late: money given back' }
  return o.state === 'over' ? { tone: 'bad', label: 'Not paid in time' } : { tone: 'plain', label: 'Cancelled' }
}

/** What still has to be filled in, in the order staff are asked; null when nothing. */
export function missing(f, menu, quote) {
  if (!f.lines.length) return 'Add a dish'
  if (quote?.errors?.length) return quote.errors[0].error
  if (!f.how) return 'Collection or delivery?'
  if (!f.name.trim()) return 'Type the guest\'s name'
  if (!f.phone.trim()) return 'Type their mobile number'
  if (f.how === 'delivery') {
    if (!f.postcode.trim()) return 'Type the postcode'
    if (quote?.delivery?.error) return quote.delivery.error
    if (!f.line1.trim()) return 'Type the address'
  }
  if (!f.when) return 'Pick a time'
  if (!f.no_allergies && !f.allergy.trim()) return 'Ask about allergies'
  if (quote?.short_pence > 0) return money(quote.short_pence) + ' more to reach the smallest order'
  return null
}

export const EMPTY = { lines: [], how: null, day: null, when: null, name: '', phone: '', postcode: '', line1: '', line2: '', town: '', driver: '', notes: '', allergy: '', no_allergies: false, replaces: null }

/** An order that isn't paid, back in the form to change it (or to send again once it ran out). */
export const formOf = o => ({
  ...EMPTY, lines: (o.basket || []).map((l, i) => ({ ...l, key: i + 1 })), how: o.fulfilment, name: o.guest_name || '', phone: o.guest_phone || '',
  // Its time is asked again: the old one may have gone.
  postcode: o.delivery?.postcode || '', line1: o.delivery?.line1 || '', line2: o.delivery?.line2 || '', town: o.delivery?.town || '', driver: o.delivery?.instructions || '',
  notes: o.notes || '', allergy: o.allergy_note || '', no_allergies: !o.allergy_note, replaces: o.id,
})

/** The form as POST /pos-api/phone-orders takes it. */
export const toBody = (f, { staff_id, approved_by = null, key }) => ({
  staff_id, approved_by, key, lines: f.lines.map(({ key: _k, ...l }) => l), fulfilment: f.how, when: f.when, name: f.name.trim(), phone: f.phone.trim(),
  delivery: f.how === 'delivery' ? { line1: f.line1.trim(), line2: f.line2, town: f.town, postcode: f.postcode.trim(), instructions: f.driver } : null,
  notes: f.notes, allergies_asked: true, allergy_note: f.no_allergies ? null : f.allergy, replaces: f.replaces,
})
