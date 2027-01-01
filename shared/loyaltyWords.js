// The Loyalty page in words: how the programme stands, and what a member has.
// The office's page and Pepper's loyalty_member read it.

import { formatMemberNo } from './loyalty.js'

const count = (n, one, many = one + 's') => Number(n || 0).toLocaleString('en-GB') + ' ' + (n === 1 ? one : many)
/** "points" at the start of a line. */
export const capital = s => (s ? s[0].toUpperCase() + s.slice(1) : s)

/** A moment or a day as "3 Dec 2026"; `time` adds the time of day. tz: whose clock, the browser's when left out (Pepper gives the venue's). */
export function dayWords(v, time = false, tz = undefined) {
  if (!v) return ''
  const d = new Date(typeof v === 'string' && v.length === 10 ? v + 'T12:00:00' : v)
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', ...(time ? { hour: '2-digit', minute: '2-digit' } : {}), ...(tz ? { timeZone: tz } : {}) }).format(d)
}

export const pounds = p => '£' + ((Number(p) || 0) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** No answer came back (the line dropped, or the server took too long), so what was asked may have been done all the same. */
export const lostAnswer = error => !!error && (!error.status || [502, 504].includes(error.status))

/** The sentence under the page's name. data: GET /loyalty/programme. */
export function loyaltySentence({ programme, figures }) {
  const n = figures.members || 0
  if (!programme.enabled) return 'Loyalty is off: nobody can join, earn or spend.' + (n ? ' Your ' + count(n, 'member') + (n === 1 ? ' is' : ' are') + ' kept.' : '')
  if (!n) return 'Loyalty is on. Nobody has joined yet.'
  return count(n, 'member') + '. ' + (figures.joined_30d ? count(figures.joined_30d, 'person', 'people') + ' joined in the last 30 days.' : 'Nobody joined in the last 30 days.')
}

/** The figures on the Overview: [{ key, value, label }]. label: what the group calls its points. */
export function loyaltyFigures(figures, label) {
  return [
    { key: 'members', value: count(figures.members, 'member'), label: 'in the programme' },
    { key: 'joined', value: count(figures.joined_30d, 'person', 'people'), label: 'joined in the last 30 days' },
    { key: 'held', value: Number(figures.points_out || 0).toLocaleString('en-GB'), label: label + ' waiting to be spent' },
    { key: 'earned', value: Number(figures.earned_30d || 0).toLocaleString('en-GB'), label: label + ' earned in the last 30 days' },
    { key: 'used', value: count(figures.redeemed_30d, 'reward'), label: 'used in the last 30 days' },
  ]
}

/** What stops the programme working as it is set: [{ what, text, tab }], tab where it is put right. */
export function toSortOut({ programme, rewards, stamp_cards: cards, wallet }) {
  const f = programme.settings.features
  const label = programme.settings.points.label
  const out = [
    ...rewards.filter(r => r.is_active && r.problems.length).map(r => ({ what: 'The reward "' + r.name + '"', text: r.problems.join('. ') + '.', tab: 'rewards' })),
    ...cards.filter(c => c.is_active && c.problems.length).map(c => ({ what: 'The stamp card "' + c.name + '"', text: c.problems.join('. ') + '.', tab: 'stamps' })),
  ]
  if (f.points && f.rewards && !rewards.some(r => r.is_active && r.points_cost)) {
    out.push({ what: 'Rewards', text: 'No reward can be bought with ' + label + ' yet, so guests collect them with nothing to spend them on.', tab: 'rewards' })
  }
  if ((f.wallet_apple && !wallet.apple.available) || (f.wallet_google && !wallet.google.available)) {
    out.push({ what: 'Phone wallets', text: 'A wallet is switched on but has no account behind it, so guests can\'t add their card.', tab: 'wallet' })
  }
  return out
}

/** Where a reward can be had: "£5 off, for 100 points", "A free dish, from a stamp card or staff". */
export const rewardLine = (r, label) => r.summary + (r.points_cost ? ', for ' + r.points_cost.toLocaleString('en-GB') + ' ' + label : ', from a stamp card or staff only')

/** A stamp card in a line: "5 stamps, one for each dish. Gives a free coffee." */
export const stampCardLine = (c, rewardName) => count(c.stamps_needed, 'stamp') + ', ' + (c.earn.per === 'visit' ? 'one for each visit' : 'one for each dish') + '. '
  + (rewardName ? 'A full card gives ' + rewardName + '.' : 'A full card gives nothing yet.')

/** Whether a member can use their card: { label, tone }. */
export function memberState(m) {
  if (m.status === 'erased') return { label: 'Erased', tone: 'plain' }
  if (m.status === 'closed') return { label: 'Closed', tone: 'plain' }
  return m.in_programme ? { label: 'Active', tone: 'done' } : { label: 'Account only', tone: 'due' }
}

/** What a member has, first thing in the list: "300 points". An account only earns nothing. */
export const balanceLine = (m, label) => (m.in_programme ? Number(m.points || 0).toLocaleString('en-GB') + ' ' + label : 'Not in the programme')

/** Under a member's name: how to be sure it is them. */
export const whoLine = m => [m.email, m.phone, 'member ' + formatMemberNo(m.member_no)].filter(Boolean).join(', ')

/** When they were last here: "3 visits, last here 2 Dec 2026". */
export const visitLine = (m, tz) => (m.visits ? count(m.visits, 'visit') : 'No visits yet')
  + (m.last_visit_at ? ', last here ' + dayWords(m.last_visit_at, false, tz) : ', joined ' + dayWords(m.joined_at, false, tz))

/** What the list holds, members and accounts only told apart (an account only isn't a member; the API counts them among the matches). */
export function membersCount(total, accounts, programme) {
  const acc = k => count(k, 'guest with an account only', 'guests with an account only')
  if (programme === 'account') return acc(total)
  if (programme === 'in' || !accounts) return count(total, 'member')
  return count(total - accounts, 'member') + ' and ' + acc(accounts)
}

export const LEDGER_WORDS = {
  earn: 'Earned', redeem: 'Spent on a reward', release: 'Reward put back', adjust: 'Changed by staff', welcome: 'Welcome gift',
  expire: 'Ran out', stamps: 'Stamps', card_full: 'Card filled',
}
export const JOINED_WORDS = {
  web: 'on the loyalty web app', till: 'at a till', kiosk: 'at a kiosk', online: 'when ordering online', staff: 'added by staff', voucher: 'when buying a gift voucher',
}
export const CHANNEL_WORDS = { till: 'at the till', kiosk: 'at the kiosk', online: 'online', web: 'on the web app', staff: 'by staff' }

/** One line of a member's history: { what, change, where }. */
export function ledgerLine(l, tz) {
  return {
    what: (LEDGER_WORDS[l.kind] || l.kind) + (l.card_name ? ': ' + l.card_name : '') + (l.stamps ? ', ' + (l.stamps > 0 ? '' : 'minus ') + count(Math.abs(l.stamps), 'stamp') : ''),
    change: l.points ? (l.points > 0 ? '+' : '−') + Math.abs(l.points).toLocaleString('en-GB') : '',
    where: [dayWords(l.created_at, true, tz), l.venue_name, CHANNEL_WORDS[l.channel], l.spend_pence ? 'spent ' + pounds(l.spend_pence) : null, l.note].filter(Boolean).join(', '),
  }
}

/** A reward they hold: where it came from and until when. */
export const heldLine = (r, tz) => (r.source === 'stamp_card' ? 'From a stamp card, ' : r.source === 'staff' ? 'Given by staff, ' : 'Bought ') + dayWords(r.issued_at, false, tz)
  + (r.expires_at ? '. Can be used until ' + dayWords(r.expires_at, false, tz) : '') + (r.status === 'reserved' ? '. Being used now' : '') + (r.note ? '. ' + r.note : '')

const USED_WORDS = { reserved: 'Waiting to be used', used: 'Used', released: 'Put back' }
/** A reward used, or put back. label: what the group calls its points. */
export const usedLine = (r, label = 'points', tz = undefined) => [
  (USED_WORDS[r.status] || r.status) + ' ' + (CHANNEL_WORDS[r.channel] || r.channel), dayWords(r.used_at || r.released_at || r.reserved_at, true, tz),
  r.points ? r.points.toLocaleString('en-GB') + ' ' + label : null, r.release_reason,
].filter(Boolean).join(', ')
