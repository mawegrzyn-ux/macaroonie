// The Emails page in words: whose words each email has, what stops one going
// out, and the sentence under the page's name. Relative imports only:
// api/test/emails-page-words.test.mjs reads this file.

export const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])

/** The services that can send a venue's emails (venue_email_settings.email_provider). */
export const SERVICES = [
  { value: 'sendgrid', label: 'SendGrid', about: "The usual one. With no key of your own, Macaroonie's account sends them for you." },
  { value: 'postmark', label: 'Postmark', about: 'Good at getting booking emails into the inbox.' },
  { value: 'mailgun', label: 'Mailgun', about: 'Good for a lot of emails. Needs a key and a domain for each venue.' },
  { value: 'ses', label: 'Amazon SES', about: 'The cheapest for a lot of emails. Amazon asks you to apply before the first one.' },
  { value: 'smtp', label: 'Your own mail server', about: 'Any mail account that gives you a server name and a password: Outlook, Gmail or your own.' },
]
export const serviceName = v => SERVICES.find(s => s.value === v)?.label || v || ''

// What a group's emails are about, and the module that has to be on for them.
const GROUP_MODULE = { bookings: 'bookings', ordering: 'web_orders', vouchers: 'vouchers', loyalty: 'loyalty', pepper: 'ai_assistant' }
/** Whether what these emails are about is switched off for the group (GET /api/me enabled_modules). */
export const switchedOff = (area, enabled) => !!enabled && !!GROUP_MODULE[area] && !enabled.includes(GROUP_MODULE[area])

/**
 * Whose words an email goes out in, as chips. venueRow and groupRow: the
 * saved designs; atVenue: one venue is picked; ownAt: the venues with words
 * of their own, when none is.
 */
export function whoseWords({ groupRow, venueRow, atVenue = false, ownAt = [] }) {
  if (atVenue && venueRow) return [{ label: "This venue's own words", tone: 'info' }]
  const out = [groupRow ? { label: atVenue ? "Your group's words" : 'Your own words', tone: 'info' } : { label: 'Standard words', tone: 'plain' }]
  if (!atVenue && ownAt.length) out.push({ label: ownAt.length > 2 ? 'Own words at ' + ownAt.length + ' venues' : 'Own words at ' + list(ownAt), tone: 'info' })
  return out
}

/** The same, said in the designer above the words. */
export function sourceWords({ groupRow, venueRow, own = false, venueName = null, groupOnly = false }) {
  if (groupOnly) return 'The same at every venue. ' + (groupRow ? 'These are your own words.' : 'These are the standard words: change them and save, and they are yours.')
  if (!venueName) {
    return groupRow ? 'Your own words. Every venue sends these, unless it has its own.'
      : 'The standard words. Change them and save, and they are yours: every venue sends them, unless it has its own.'
  }
  if (venueRow) return venueName + "'s own words. The other venues don't send these."
  if (own) return venueName + "'s own words, not saved yet."
  return venueName + (groupRow ? " sends your group's words." : ' sends the standard words.')
}

/** What a venue's own email service still needs before anything goes out, or null. s: GET /email-templates/settings/:venueId. */
export function serviceNeeds(s) {
  // Someone who can only look isn't told whether a key is saved.
  if (!s?.email_provider || s.secrets_hidden) return null
  const key = !!s.provider_api_key_hint
  if (s.email_provider === 'postmark' && !key) return 'Postmark needs its server token'
  if (s.email_provider === 'mailgun' && !(key && s.provider_domain)) return 'Mailgun needs its key and domain'
  if (s.email_provider === 'smtp' && !s.smtp_host) return "its mail server isn't filled in"
  return null
}

/** What isn't going out: { [kind id]: [venue names] } for one email, and `all`: [{ id, venue, why }] for every email of a venue. rows: [{ id, venue, settings }]. */
export function notSent(rows) {
  const known = rows.filter(r => r.settings)
  return {
    all: known.map(r => ({ id: r.id, venue: r.venue, why: serviceNeeds(r.settings) })).filter(r => r.why),
    byKind: { 'booking.reminder': known.filter(r => r.settings.reminder_enabled === false).map(r => r.venue) },
  }
}

/** The chip on an email that isn't sent somewhere, or null. venues: how many there are. */
export function offChip(names, venues, atVenue = false) {
  if (!names?.length) return null
  if (atVenue || names.length >= venues) return 'Not being sent'
  return names.length > 2 ? 'Not sent at ' + names.length + ' venues' : 'Not sent at ' + list(names)
}

/** The sentence under Emails. own: how many are in the group's (or that venue's) own words; at: the venues with words of their own, when none is picked; off: the reminder's venues. */
export function emailsSentence({ total, own, venue = null, at = [], off = [], venues = 1 }) {
  const head = total + ' emails go to ' + (venue ? "guests at " + venue : 'your guests')
  const words = own === 0 ? (at.length ? ', in the standard words.' : ', all in the standard words.') : own >= total ? ', all in your own words.'
    : '. ' + own + (own === 1 ? ' has' : ' have') + ' your own words, the rest are standard.'
  const theirs = at.length ? ' ' + (at.length > 2 ? at.length + ' venues' : list(at)) + (at.length === 1 ? ' has some words of its own.' : ' have some words of their own.') : ''
  const reminder = off.length ? ' Booking reminders are switched off' + (venue || off.length >= venues ? '.' : ' at ' + (off.length > 2 ? off.length + ' venues' : list(off)) + '.') : ''
  return head + words + theirs + reminder
}

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/
/** What stops the settings being saved: { [field]: words }. */
export function settingsProblems(s) {
  const out = {}
  for (const k of ['from_email', 'reply_to']) if (s[k] && !EMAIL.test(s[k].trim())) out[k] = "That isn't an email address. It should look like hello@yourplace.com."
  if (s.reminder_enabled && s.reminder_hours_before == null) out.reminder_hours_before = 'Say how many hours before.'
  if (s.allow_guest_cancel && s.cancel_cutoff_hours == null) out.cancel_cutoff_hours = 'Say how many hours before, or 0 for right up to the booking.'
  return out
}

/** The sentence under a venue's settings heading: who its emails come from and through what. */
export function senderSentence(s) {
  const from = s.from_name || s.from_email
  const needs = serviceNeeds(s)
  if (needs) return "Nothing can go out from here yet: " + needs + '.'
  const through = !s.email_provider || (s.email_provider === 'sendgrid' && !s.provider_api_key_hint) ? "Macaroonie's account" : s.email_provider === 'smtp' ? 'your own mail server' : 'your ' + serviceName(s.email_provider) + ' account'
  return (from ? 'Guests see them come from ' + from + '. ' : '') + 'Sent through ' + through + '.'
}
