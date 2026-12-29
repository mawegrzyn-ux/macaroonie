// The Platform page in words: the restaurant groups, a saved key, a month's
// Pepper use, how the platform is running. Relative imports only: api/test
// reads this file (core-platform-words.test.mjs).

const nf = n => Number(n || 0).toLocaleString('en-GB')
const count = (n, one, many = one + 's') => nf(n) + ' ' + (Number(n) === 1 ? one : many)

/** "3 Dec 2026", with `time` "3 Dec 2026, 14:05". */
export const dayWords = (at, time = false) => (at
  ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', ...(time ? { hour: '2-digit', minute: '2-digit' } : {}) }).format(new Date(at)) : '')

// ── Groups ───────────────────────────────────────────────────

export const PLANS = [{ value: 'starter', label: 'Starter' }, { value: 'pro', label: 'Pro' }, { value: 'enterprise', label: 'Enterprise' }]
export const planWord = p => PLANS.find(x => x.value === p)?.label ?? p

const total = (groups, k) => groups.reduce((s, g) => s + Number(g[k] || 0), 0)
/** The sentence under the page's name. groups: GET /platform/tenants. */
export function platformSentence(groups) {
  const on = groups.filter(g => g.is_active)
  const paid = groups.filter(g => g.plan !== 'starter').length
  return count(on.length, 'restaurant group') + ' switched on, with ' + count(total(groups, 'venue_count'), 'venue') + ' and ' + count(total(groups, 'user_count'), 'login')
    + ' in all. ' + (paid ? nf(paid) + ' on Pro or Enterprise.' : 'All on Starter.')
}
export const groupLine = g => count(g.venue_count, 'venue') + ', ' + count(g.user_count, 'login')

/** A platform fee as typed: a number from 0 to 20, or null when it isn't one. */
export function feeOf(text) {
  const t = String(text).trim().replace(',', '.')
  const n = Number(t)
  return t !== '' && Number.isFinite(n) && n >= 0 && n <= 20 ? n : null
}

// ── Keys ─────────────────────────────────────────────────────

/** "Saved here, ending ab12, by jo@example.com on 3 Dec 2026, 14:05." saved: { hint, updated_by, updated_at }. */
export const savedWords = s => 'Saved here' + (s.hint ? ', ending ' + s.hint : '') + (s.updated_by ? ', by ' + s.updated_by : '') + (s.updated_at ? ' on ' + dayWords(s.updated_at, true) : '') + '.'

/** An image maker's key in a line. maker: one of GET /ai/images/platform/:tenantId. */
export const makerLine = m => (!m.has_key ? 'No key.'
  : 'Key ending ' + m.key_hint + (m.updated_at ? ', saved ' + (m.updated_by ? 'by ' + m.updated_by + ' ' : '') + 'on ' + dayWords(m.updated_at) : '') + '.' + (m.is_default ? ' Pepper\'s first choice.' : ''))

// ── Pepper's use ─────────────────────────────────────────────

/** "December 2026" from a month's first day. */
export const monthWords = month => (month ? new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(month.slice(0, 7) + '-01T12:00:00Z')) : '')

export const usedPct = t => (t.monthly_token_limit ? Math.min(100, Math.round((t.chat_units / t.monthly_token_limit) * 100)) : 100)

export function usageLine(t) {
  const on = [t.staff_enabled && 'staff', t.guest_mcp_enabled && 'guest apps', t.guest_chat_enabled && 'website chat', t.staff_enabled && t.web_search && 'web search'].filter(Boolean)
  return (t.monthly_token_limit ? usedPct(t) + '% of the limit used: ' : 'The limit is 0, so chats are stopped: ') + count(t.chat_units, 'chat unit') + '. ' + count(t.mcp_calls, 'call') + ' from AI apps. ' + (t.whatsapp_units ? count(t.whatsapp_units, 'WhatsApp unit') + ' for guests, on an allowance of their own. ' : '')
    + (on.length ? 'On for ' + on.join(', ') + '.' : 'Everything is off.')
}
/** A monthly limit as typed: a whole number of units up to a billion, or null. */
export function limitOf(text) {
  const t = String(text).replace(/[\s,]/g, '')
  return /^\d+$/.test(t) && Number(t) <= 1_000_000_000 ? Number(t) : null
}

// ── Enquiries from macaroonie.com ────────────────────────────

export const INTEREST_STATUS = [{ value: 'new', label: 'New' }, { value: 'contacted', label: 'Contacted' }, { value: 'closed', label: 'Closed' }]
export const interestLine = r => (r.sites ? r.sites + (String(r.sites) === '1' ? ' site. ' : ' sites. ') : '') + 'Sent ' + dayWords(r.created_at, true) + '.'

// ── How the platform is running ──────────────────────────────

export const STATE_WORDS = {
  up:       { label: 'Everything is running',   tone: 'done' },
  degraded: { label: 'Running, with a problem', tone: 'due' },
  down:     { label: 'Down',                    tone: 'late' },
}
/** How often a background job runs, from its seconds. */
export const everyWords = s => (s == null ? 'When asked'
  : s < 120 ? 'Every ' + count(s, 'second') : s < 7200 ? 'Every ' + count(Math.round(s / 60), 'minute') : 'Every ' + count(Math.round(s / 3600), 'hour'))
/** Megabytes from bytes. */
export const mb = bytes => (bytes / 1048576).toFixed(bytes < 10 * 1048576 ? 1 : 0) + ' MB'
