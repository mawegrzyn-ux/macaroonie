// The log of emails sent, in words: what each one was, how it went, and why
// one failed. Relative imports only: api/test/emails-page-words.test.mjs
// reads this file, and checks the names are the designer's own.

// An email's name in the designer (shared/emails/<area>.js). A copy, so that
// Emails sent doesn't load every email's design; the test compares the two.
const NAMES = {
  'booking.confirmation': 'Booking confirmed', 'booking.reminder': 'Booking reminder', 'booking.modification': 'Booking changed',
  'booking.deposit_request': 'Deposit request', 'booking.cancellation': 'Booking cancelled',
  'order.confirmation': 'Order confirmed', 'order.delivery': 'Delivery confirmed', 'order.ready': 'Order ready', 'order.sent': 'Order on its way', 'order.cancelled': 'Order cancelled',
  'voucher.gift': 'Voucher sent as a gift', 'voucher.own': 'Voucher to its holder', 'voucher.receipt': "Buyer's receipt for a gift",
  'loyalty.code': 'Sign-in code', 'kiosk.receipt': 'Kiosk receipt', 'pepper.booking_code': 'Booking change code',
}
// What the senders write in email_log.template_type where it isn't the kind's id.
const LOGGED_AS = {
  confirmation: 'booking.confirmation', reminder: 'booking.reminder', modification: 'booking.modification', cancellation: 'booking.cancellation',
  deposit_request: 'booking.deposit_request', order_confirmation: 'order.confirmation', order_ready: 'order.ready', order_sent: 'order.sent', order_cancelled: 'order.cancelled',
  ai_access_code: 'pepper.booking_code',
}

/** What an email was, by its log row's type: "Booking confirmed", "Order ready, a test". */
export function typeWords(type) {
  const t = String(type || '')
  const test = t.endsWith('_test')
  const base = test ? t.slice(0, -5) : t
  const name = NAMES[LOGGED_AS[base] || base]
    || (base ? (base.charAt(0).toUpperCase() + base.slice(1)).replace(/[._]+/g, ' ') : 'Email')
  return name + (test ? ', a test' : '')
}

const STATUS = {
  sent: { label: 'Sent', tone: 'done' },
  queued: { label: 'Waiting', tone: 'plain' },
  retry: { label: 'Trying again', tone: 'due' },
  failed: { label: 'Failed', tone: 'late' },
  bounced: { label: 'Bounced', tone: 'late' },
  skipped: { label: 'Not sent', tone: 'plain' },
}
/** How it went: { label, tone } for a chip. */
export const statusWords = status => STATUS[status] || { label: String(status || 'Unknown'), tone: 'plain' }

export const PROVIDER_NAMES = { sendgrid: 'SendGrid', postmark: 'Postmark', mailgun: 'Mailgun', ses: 'Amazon SES', smtp: 'your mail server' }

// Not something a service said: it was never reached.
const NOT_REACHED = /ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|timed? ?out|fetch failed|socket|network/i
// Something this app said before any service was asked.
const OURS = /not configured|token required|key and domain required|missing credentials|unknown email provider/i
const WHY = [
  [/inactive|suppress/i, "This address is blocked, because an earlier email to it bounced or was marked as spam."],
  [/credits|quota|rate limit|too many|exceeded|\b429\b/i, "The email service's limit was reached. It takes more later, or on a bigger plan."],
  [/sender (identity|signature)|from address|not verified|unverified|sender.*(verif|allow|authori[sz])/i, "The email service hasn't approved the address your emails come from. Approve it there, or change it in Emails, Settings."],
  [OURS, "The email service has no key. Add it in Emails, Settings."],
  [/\b40[13]\b|unauthori[sz]ed|forbidden|invalid login|EAUTH|authenticat|(invalid|valid|wrong).*(key|token|password)/i, "The email service didn't accept the key or password. Check it in Emails, Settings."],
  [/(valid|invalid|malformed|unknown|no such|bad).*(address|recipient|mailbox|user|email)|(address|recipient|mailbox|user).*(invalid|not found|unknown|does not exist)|\b550\b/i, "That isn't an address that gets email. Check the spelling with the guest."],
  [NOT_REACHED, "The email service couldn't be reached."],
  [/\b5\d\d\b/, 'The email service had a problem of its own.'],
]
/** Why an email failed, in words, from what the service said. */
export function whyFailed(row) {
  if (row.status === 'bounced') return "The guest's mailbox sent it back. The address may be wrong, or the mailbox full."
  const said = String(row.error || '')
  if (!said) return "The email service didn't say why."
  return WHY.find(([test]) => test.test(said))?.[1] || 'The email service refused it.'
}

// What the API puts before a refused test's reason (routes/emailTemplates.js).
const TEST_FAILED = /^Test email failed: /

/** What the service itself said, short enough to read out to it: '' when it said nothing. */
export function theySaid(row) {
  let said = String(row.error || '').replace(/\s+/g, ' ').trim().replace(TEST_FAILED, '')
  if (NOT_REACHED.test(said) || OURS.test(said)) return ''
  // SendGrid's and Mailgun's answers come as JSON after the number.
  const m = /"message"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(said)
  if (m) said = m[1].replace(/\\"/g, '"')
  return said.length > 200 ? said.slice(0, 199).trimEnd() + '…' : said
}

/** Why a test wasn't sent, in the log's words, with what the service said. A refusal of this app's own (too many tests, a problem in the email) is said as it is. */
export function testFailed(error) {
  const said = String(error?.body?.error || error?.message || '')
  if (!TEST_FAILED.test(said)) return said || 'The test wasn\'t sent. Try again.'
  const row = { status: 'failed', error: said }, theirs = theySaid(row)
  return 'The test wasn\'t sent. ' + whyFailed(row) + (theirs ? ' It said: ' + theirs : '')
}

/**
 * What failed among the rows of the log (newest first), once for each email:
 * a sender that tries again writes a row for each try. [{ row (the last try),
 * tries, sentAfter (when a later try went) }], what still failed first.
 */
export function failures(rows, since = 0) {
  const byEmail = new Map()
  for (const r of rows) {
    const about = r.booking_id || r.order_id
    const key = about ? about + '|' + r.template_type + '|' + r.recipient : r.id
    if (!byEmail.has(key)) byEmail.set(key, { row: null, tries: 0, sentAfter: null })
    const e = byEmail.get(key)
    if (r.status === 'sent' && !e.row) e.sentAfter = r.sent_at || r.created_at
    if (['failed', 'bounced'].includes(r.status) && new Date(r.created_at).getTime() >= since) {
      if (!e.row) e.row = r
      e.tries++
    }
  }
  const out = [...byEmail.values()].filter(e => e.row)
  return [...out.filter(e => !e.sentAfter), ...out.filter(e => e.sentAfter)]
}

const n = (c, one, many = one + 's') => c + ' ' + (c === 1 ? one : many)
/** The sentence under Emails sent, from the log's own counts. */
export function sentSentence({ local = {}, days, venue = null }) {
  const sent = (local.sent ?? 0) + (local.retry ?? 0), failed = local.failed ?? 0, bounced = local.bounced ?? 0
  const when = ' in the last ' + days + ' days' + (venue ? ' at ' + venue : '')
  if (!sent && !failed && !bounced) return 'No emails sent' + when + '.'
  const bad = [failed && failed + ' failed', bounced && bounced + ' bounced'].filter(Boolean).join(' and ')
  return n(sent, 'email') + ' sent' + when + '. ' + (bad ? bad + '.' : 'None failed.')
}

/** The addresses SendGrid sends nothing to, by why (GET /email-monitoring/summary suppressions). */
export const BLOCKED = [
  { type: 'bounces', label: 'Bounced', about: 'The mailbox sent an email back.' },
  { type: 'blocks', label: 'Refused', about: "The guest's mail company turned an email away." },
  { type: 'spam_reports', label: 'Marked as spam', about: 'The guest said an email was spam. Ask before you unblock.' },
  { type: 'invalid_emails', label: 'Not an address', about: 'There is no such address. Check the spelling with the guest.' },
]

/** One day of SendGrid's figures, as a sentence's worth of numbers. */
export const pct = (part, whole) => (whole > 0 ? ((part / whole) * 100).toFixed(1) + '%' : null)
