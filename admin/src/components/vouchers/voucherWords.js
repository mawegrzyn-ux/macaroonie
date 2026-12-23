// The Gift vouchers page in words: what is still to be spent, what one
// voucher is worth and how it stands, a sale, a design, a batch of cards.
// Relative imports only: api/test reads this file. The rules and the plain
// status words are shared/vouchers.js.

import {
  moneyShort, leftWords, neverSold, dayWords, NEVER_SOLD_WORDS, SELL_WORDS, SALE_STATUS_WORDS, EMAIL_HELD,
} from '../../../../shared/vouchers.js'

export const pounds = moneyShort
export const plural = (n, one, many = one + 's') => Number(n || 0).toLocaleString('en-GB') + ' ' + (n === 1 ? one : many)

/** A moment: "3 Dec 2026, 14:05". */
export function when(at) {
  try {
    return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(at))
  } catch { return String(at) }
}

/** No answer came back (the line dropped, or the server took too long), so what was asked may have been done all the same. */
export const lostAnswer = error => !!error && (!error.status || [502, 504].includes(error.status))

/** The kit's tone for a voucher's state and a sale's. */
export const STATE_TONE = { active: 'done', frozen: 'due', pending: 'info', inactive: 'plain', used: 'plain', expired: 'plain', cancelled: 'plain' }
export const SALE_TONE = { pending: 'info', paid: 'done', failed: 'plain', expired: 'plain', refunded: 'plain', partially_refunded: 'due', disputed: 'due' }
/** The states whose expiry date means something: until when it can be spent, or when it lapsed. */
export const LIVE = ['active', 'frozen', 'expired']

/** The sentence under the page's name. summary: GET /vouchers/summary. */
export function vouchersSentence(summary, enabled) {
  const { outstanding: o, expiring: e } = summary
  const left = o.count ? plural(o.count, 'voucher') + ' still to be spent, worth ' + pounds(o.gross) + '.' : null
  if (!enabled) return 'Gift vouchers are off: nothing reaches guests yet.' + (left ? ' ' + left : '')
  if (!left) return 'No vouchers are waiting to be spent.'
  return left + (e.count ? ' ' + (e.count === o.count ? (e.count === 1 ? 'It runs' : 'All of them run') : plural(e.count, 'runs', 'run')) + ' out in the next ' + e.days + ' days.' : '')
}

/** The four figures over the list: [{ key, value, label, more }]. */
export function voucherFigures({ outstanding: o, sold, redeemed, expiring }) {
  const on = (words, tail) => words + (tail ? ', ' + tail : '')
  return [
    { key: 'outstanding', value: pounds(o.gross), label: on('still to be spent', o.count && 'on ' + plural(o.count, 'voucher')), more: o.spv_vat ? pounds(o.spv_vat) + ' of it is VAT already paid on item vouchers' : null },
    { key: 'sold', value: pounds(sold.pence), label: on('sold this month', sold.count && plural(sold.count, 'voucher')) },
    { key: 'redeemed', value: pounds(redeemed.pence), label: on('spent this month', redeemed.count === 1 ? 'once' : redeemed.count && plural(redeemed.count, 'time')) },
    { key: 'expiring', value: pounds(expiring.pence), label: on('runs out in the next ' + expiring.days + ' days', expiring.count && 'on ' + plural(expiring.count, 'voucher')) },
  ]
}

/**
 * What is left on a voucher, in a line: "£30 left of £50", "£30 left (sold
 * for £25)" once an adjust added more than it sold for (leftWords(), the
 * drawer's rule too), "Unused, £45", "Used". An item voucher cancelled or
 * expired shows its value only: nothing on the row says whether it was used
 * before, and its status says what happened. A sale not paid yet (pending:
 * a till's, V6) has nothing on it: "£25 when paid", never "£0 left of £25"
 * (wave 3 merge fixes). One cancelled before it was ever sold (neverSold():
 * a website purchase given up, a till's sale taken off, a printed card
 * cancelled with its batch) is "Never sold", whatever its form (website
 * steps' merge fixes: a given-up website purchase read "£0 left of £50").
 */
export function valueLine(v) {
  // A printed card not sold yet (V4): nothing on it; its batch's value, if it has one, comes with the sale.
  if (v.status === 'inactive') return v.kind !== 'item' && v.face_value_pence ? pounds(v.face_value_pence) + ' when sold' : 'Not sold yet'
  // Being sold: the value goes on when the sale is paid (a card with no value printed has none until then).
  if (v.status === 'pending') return v.face_value_pence ? pounds(v.face_value_pence) + ' when paid' : 'Not paid yet'
  if (neverSold(v)) return NEVER_SOLD_WORDS
  if (v.kind === 'item') {
    if (Number(v.uses_left) > 0) return 'Unused, ' + pounds(v.face_value_pence)
    return v.state === 'used' ? 'Used' : pounds(v.face_value_pence)
  }
  return pounds(v.balance_pence) + ' ' + leftWords(v.balance_pence, v.face_value_pence)
}

/** Where it was sold: "Office", "Till at Ware", "Website". */
export function soldLine(v) {
  if (!v.sold_channel) return 'Not sold yet'
  return SELL_WORDS[v.sold_channel] + (v.sold_venue_name ? ' at ' + v.sold_venue_name : '')
}

const SOLD_BY = { web: 'sold on the website', office: 'sold from the office', till: 'sold by a till' }
/** Under a voucher in the list, to be sure it is the one: whose it is, what it is, where it was sold. */
export function whoseLine(v) {
  const people = [v.recipient_name ? 'For ' + v.recipient_name : null, v.buyer_name ? 'bought by ' + v.buyer_name : null].filter(Boolean).join(', ')
  const sold = !v.sold_channel ? 'not sold yet' : (v.status === 'pending' ? 'being ' : '') + SOLD_BY[v.sold_channel] + (v.sold_venue_name ? ' at ' + v.sold_venue_name : '')
  return [people ? people[0].toUpperCase() + people.slice(1) : null, [v.design_name, sold].filter(Boolean).join(', ')].filter(Boolean).join('. ')
}

/** Until when it can be spent, or when it lapsed; '' where the date means nothing. */
export const untilLine = v => (v.expires_on && LIVE.includes(v.state) ? (v.state === 'expired' ? 'Ran out on ' : 'Until ') + dayWords(v.expires_on) : '')

/** What a design sells for, in a line: "£25, £50 or £10 to £200", "Afternoon tea for two, £45". */
export function priceLine(d) {
  const p = d.product
  if (d.kind === 'item') {
    const what = p.item?.label || 'Item voucher'
    return p.amounts.length ? what + ', ' + pounds(p.amounts[0]) : what
  }
  const parts = []
  if (p.amounts.length) parts.push(p.amounts.map(pounds).join(', '))
  if (p.open) parts.push(pounds(p.open.min) + ' to ' + pounds(p.open.max))
  return parts.length ? parts.join(' or ') : 'No amounts yet'
}

/** What each card of a batch is worth: the batch's value, what an item card buys, or set at the sale. */
export const cardValueWords = b => (b.kind === 'item' ? 'what it buys' : b.value_pence ? pounds(b.value_pence) + ' each' : 'value set at the sale')

export const saleState = s => SALE_STATUS_WORDS[s] || s

/** Where one of a voucher's emails is up to: { words, tone, held }. now: a Date. */
export function emailState(e, now) {
  // Held back while the voucher is on hold (the job's EMAIL_HELD): it goes once it is taken off hold.
  const held = e.state === 'due' && e.last_error === EMAIL_HELD
  const words = e.state === 'sent' ? 'Sent ' + when(e.sent_at)
    : e.state === 'failed' ? 'Not sent'
    : held ? 'Not sent yet'
    : e.tries > 0 ? 'Not sent yet: tries again ' + when(e.due_at)
    : new Date(e.due_at) > new Date(now.getTime() + 60_000) ? 'Goes ' + when(e.due_at) : 'Going now'
  return { words, tone: e.state === 'failed' ? 'late' : 'plain', held }
}
