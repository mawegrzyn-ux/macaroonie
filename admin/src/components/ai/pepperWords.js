// src/components/ai/pepperWords.js
//
// The Pepper pages in words: the Pepper page's opening line and what the
// month has used, what waits on For review and how an answer went, and what
// Pepper changed. Relative imports only: api/test reads this file.

import { ASSISTANT_NAME } from '../../../../shared/assistant.js'
import { CHANNEL_LABELS } from '../../../../shared/pepperActions.js'

export const plural = (n, one, many = one + 's') => Number(n).toLocaleString('en-GB') + ' ' + (Number(n) === 1 ? one : many)
const listed = w => (w.length < 2 ? w.join('') : w.slice(0, -1).join(', ') + ' and ' + w[w.length - 1])
const date = v => (v instanceof Date ? v : new Date(String(v).length === 10 ? v + 'T12:00:00' : v))
const words = (v, o) => new Intl.DateTimeFormat('en-GB', o).format(date(v))
export const clock = v => words(v, { hour: '2-digit', minute: '2-digit' })
/** "Tue 23 Dec", as the kit's dates. */
export const dayWords = v => words(v, { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '')

/** "just now", "20 minutes ago", "3 hours ago", else the day and time. */
export function agoWords(at, now = new Date()) {
  const mins = Math.round((date(now) - date(at)) / 60_000)
  if (mins < 2) return 'just now'
  if (mins < 60) return mins + ' minutes ago'
  if (mins < 12 * 60) return plural(Math.round(mins / 60), 'hour') + ' ago'
  return dayWords(at) + ' at ' + clock(at)
}

// ── The Pepper page ─────────────────────────────────────────────

/** Why there is no chat, or null when there is one: { title, text, settings } (settings: the switch is on this page's Settings). */
export function noChat(status) {
  if (!status || status.can_chat) return null
  if (!status.configured) return { title: ASSISTANT_NAME + ' isn\'t set up yet', text: 'Macaroonie sets it up for you. Ask Macaroonie support.' }
  if (!status.enabled) return { title: ASSISTANT_NAME + ' is switched off', text: 'It answers nobody here until it is switched on in Settings.', settings: true }
  return { title: ASSISTANT_NAME + ' isn\'t in your role', text: 'Ask an owner or admin if you need it.' }
}

/** Why nothing can be asked just now, in a sentence or two, or null: no chat, or an allowance used up (GET /ai/status units_left, share_left). */
export function cantAsk(status) {
  const none = noChat(status)
  if (none) return none.title + '. ' + none.text
  if (status?.units_left === 0) return 'This month\'s allowance is used up.'
  if (status?.share_left === 0) return 'You\'ve used your share for today. It starts again tomorrow.'
  return null
}

/** How much of the month's allowance is used, as a whole percentage: none left at all is 100. */
export const usedPct = (units, limit) => (limit ? Math.min(100, Math.round((units / limit) * 100)) : 100)
/** The day the allowance starts again: "1 January" for '2026-12-01'. */
export function startsAgain(month) {
  const [y, m] = String(month).split('-').map(Number)
  return words(new Date(y, m, 1, 12), { day: 'numeric', month: 'long' })
}

/**
 * Under the page's name: what the month has used, and on the chat what it may
 * do (an AI app asks nobody before a change, so the other tabs don't say it).
 * info: GET /ai/settings.
 */
export function pepperSentence(status, info, { chat = true } = {}) {
  const none = noChat(status)
  if (none) return none.title + '.'
  const does = 'Ask it anything, or tell it what to do. It asks you before it changes anything.'
  if (!info) return chat ? does : null
  const pct = usedPct(info.usage.chat_units, info.settings.monthly_token_limit)
  if (pct >= 100) return 'This month\'s allowance is used up, so the chat is paused until ' + startsAgain(info.usage.month) + '.'
  return (chat ? does + ' ' : '') + (pct ? pct + '% of this month\'s allowance is used.' : 'None of this month\'s allowance is used yet.')
}

// ── For review ──────────────────────────────────────────────────

const KIND = { card: ['change from ' + ASSISTANT_NAME, 'changes from ' + ASSISTANT_NAME], supplier_order: ['supplier order'], invoice: ['invoice'], capture: ['photo or note', 'photos and notes'] }

/** Under the page's name: how much waits, and of what. */
export function reviewSentence(data) {
  if (!data) return null
  const items = data.items || []
  if (!items.length) return 'Nothing is waiting for you.'
  const parts = Object.entries(KIND).map(([k, w]) => [items.filter(i => i.kind === k).length, w]).filter(([n]) => n)
  return listed(parts.map(([n, w]) => plural(n, ...w))) + (items.length === 1 ? ' waits for you.' : ' wait for you.')
}

/**
 * What a yes to a card means: { label, tone }. Not every change of the first
 * kind has an Undo (a logged reading is put right by logging it again), so the
 * outcome says when there is one, never this.
 */
export const RISK = {
  reversible: { label: 'Easy to put right', tone: 'done' },
  consequential: { label: 'Check it first', tone: 'info' },
  destructive: { label: 'Can\'t be taken back', tone: 'late' },
}

/** "Waits until Tue 30 Dec" for a card, which goes by itself then. */
export const waitsWords = item => (item.waits_until ? 'It waits until ' + dayWords(item.waits_until) + ' at ' + clock(item.waits_until) + '.' : '')

/**
 * How a Confirm went, from what the server sends back (the chat's items): a
 * card that failed comes back as failed, not as an error, so it is read here.
 */
export function outcomeOf(id, items) {
  const card = (items || []).find(i => i.type === 'action' && i.id === id)
  if (card?.status === 'failed') return { ok: false, text: 'It didn\'t go through. ' + (card.error || 'Ask ' + ASSISTANT_NAME + ' again.') }
  return {
    ok: true,
    text: 'Approved. ' + (card?.result || 'Done.') + (card?.undo_until ? ' You can undo it until ' + clock(card.undo_until) + ', under Done by ' + ASSISTANT_NAME + '.' : ''),
  }
}

/** After Approve all: "3 approved." or "2 approved. One didn't go through: it says why below." */
export function togetherWords(outcomes) {
  const bad = outcomes.filter(o => !o.ok).length
  return (outcomes.length - bad) + ' approved.' + (!bad ? '' : bad === 1 ? ' One didn\'t go through: it says why below.' : ' ' + bad + ' didn\'t go through: each says why below.')
}

// ── Done by Pepper ──────────────────────────────────────────────

/** Under the page's name, or the list's: how many changes, and any that didn't go through. */
export function doneSentence(rows, { everyone = false, day = '', today = '', venue = '' } = {}) {
  if (!rows) return null
  const when = !day ? 'yet' : day === today ? 'today' : 'on ' + dayWords(day)
  if (!rows.length) return ASSISTANT_NAME + ' has changed nothing ' + (everyone ? '' : 'for you ') + when + (venue ? ' at ' + venue : '') + '.'
  const bad = rows.filter(r => !r.ok).length
  return ASSISTANT_NAME + ' made ' + plural(rows.length, 'change') + (everyone ? '' : ' for you') + (day ? ' ' + when : '') + (venue ? ' at ' + venue : '') + '.'
    + (bad ? ' ' + (bad === 1 ? 'One' : bad) + ' didn\'t go through.' : '')
}

/** How a change stands now: { label, tone }. */
export function doneState(row) {
  if (row.undone) return { label: 'Undone', tone: 'plain' }
  return row.ok ? { label: 'Done', tone: 'done' } : { label: 'Didn\'t go through', tone: 'late' }
}

/** "14:05. You in the chat, at Soho." With no one day picked the day is said too. */
export function doneWho(row, { day = '' } = {}) {
  const who = row.mine ? 'You' : row.who || 'Someone'
  return (day ? clock(row.at) : dayWords(row.at) + ' at ' + clock(row.at)) + '. ' + who
    + ({ staff_chat: ' in the chat', staff_mcp: ' from an AI app' }[row.channel] || '') + (row.venue ? ', at ' + row.venue : '') + '.'
    // Only a card asks for its word: an AI app's change has no card.
    + (row.class === 'destructive' && !row.undo && row.channel === 'staff_chat' ? ' Signed off with a typed word.' : '')
}

// ── Activity ────────────────────────────────────────────────────

/** Where a change on the Activity tab came from: "The website chat", "A staff AI app". */
export const fromWords = channel => ({ staff_chat: 'the chat', staff_mcp: 'a staff AI app', guest_chat: 'the website chat', guest_mcp: 'a guest\'s AI app' }[channel] || CHANNEL_LABELS[channel] || channel)
