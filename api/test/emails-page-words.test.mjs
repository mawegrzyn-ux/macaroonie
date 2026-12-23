// The office's Emails and Emails sent pages, redrawn (Counter step 8). The
// words are plain modules in admin/src/components/emails.
//   1  whose words an email has, and what stops one going out (emailWords.js)
//   2  the settings' own checks (emailWords.js)
//   3  the log: what each one was and why it failed (sentWords.js)
//   4  what failed, once for each email
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as emails from '../../admin/src/components/emails/emailWords.js'
import * as sent from '../../admin/src/components/emails/sentWords.js'
import { KIND_LIST } from '../../shared/emails/index.js'
import { KIND_OF_JOB } from '../../shared/emails/ordering.js'

const labels = chips => chips.map(c => c.label)

test('1: an email says whose words it has', () => {
  assert.deepEqual(labels(emails.whoseWords({})), ['Standard words'])
  assert.deepEqual(labels(emails.whoseWords({ groupRow: {}, ownAt: ['Soho'] })), ['Your own words', 'Own words at Soho'])
  assert.deepEqual(labels(emails.whoseWords({ ownAt: ['A', 'B', 'C'] })), ['Standard words', 'Own words at 3 venues'])
  assert.deepEqual(labels(emails.whoseWords({ groupRow: {}, venueRow: {}, atVenue: true })), ["This venue's own words"])
  assert.deepEqual(labels(emails.whoseWords({ groupRow: {}, atVenue: true })), ["Your group's words"])
  assert.match(emails.sourceWords({ groupRow: null }), /^The standard words\./)
  assert.equal(emails.sourceWords({ groupRow: {}, venueName: 'Soho' }), "Soho sends your group's words.")
  assert.equal(emails.sourceWords({ venueName: 'Soho', own: true }), "Soho's own words, not saved yet.")
  assert.match(emails.sourceWords({ groupOnly: true, groupRow: {} }), /same at every venue. These are your own words/)
})

test('1: what isn\'t being sent is said, and only what is known', () => {
  const ok = { email_provider: 'sendgrid', reminder_enabled: true }
  const off = emails.notSent([
    { id: 1, venue: 'Soho', settings: { ...ok, reminder_enabled: false } },
    { id: 2, venue: 'Bath', settings: {} },              // nothing saved: the platform's sender, reminders on
    { id: 3, venue: 'Ware', settings: { email_provider: 'smtp', smtp_host: null, reminder_enabled: true } },
    { id: 4, venue: 'York', settings: undefined },       // not read yet
  ])
  assert.deepEqual(off.byKind['booking.reminder'], ['Soho'])
  assert.deepEqual(off.all, [{ id: 3, venue: 'Ware', why: "its mail server isn't filled in" }])
  assert.equal(emails.serviceNeeds({ email_provider: 'postmark', provider_api_key_hint: '1a2b' }), null)
  assert.equal(emails.serviceNeeds({ email_provider: 'postmark' }), 'Postmark needs its server token')
  assert.equal(emails.serviceNeeds({ email_provider: 'postmark', secrets_hidden: true }), null, 'someone who can only look isn\'t told there is no key')
  assert.equal(emails.serviceNeeds({ email_provider: 'mailgun', provider_api_key_hint: 'x', provider_domain: null }), 'Mailgun needs its key and domain')
  assert.equal(emails.offChip([], 3), null)
  assert.equal(emails.offChip(['Soho'], 3), 'Not sent at Soho')
  assert.equal(emails.offChip(['Soho', 'Bath'], 2), 'Not being sent')
  assert.equal(emails.offChip(['Soho'], 3, true), 'Not being sent')
  assert.equal(emails.emailsSentence({ total: 14, own: 1, off: ['Soho'], venues: 3 }), '14 emails go to your guests. 1 has your own words, the rest are standard. Booking reminders are switched off at Soho.')
  assert.equal(emails.emailsSentence({ total: 14, own: 0, venue: 'Soho', off: ['Soho'] }), '14 emails go to guests at Soho, all in the standard words. Booking reminders are switched off.')
  assert.equal(emails.emailsSentence({ total: 14, own: 1, at: ['Soho', 'Bath'], venues: 3 }), '14 emails go to your guests. 1 has your own words, the rest are standard. Soho and Bath have some words of their own.')
  assert.equal(emails.emailsSentence({ total: 14, own: 0, at: ['Soho'], venues: 3 }), '14 emails go to your guests, in the standard words. Soho has some words of its own.')
  assert.equal(emails.switchedOff('vouchers', ['bookings']), true)
  assert.equal(emails.switchedOff('kiosk', ['bookings']), false, 'no module of its own')
  assert.equal(emails.switchedOff('vouchers', undefined), false, 'not known yet')
})

test('2: a venue\'s settings are checked before they are sent', () => {
  const good = { from_email: 'hello@soho.com', reply_to: '', reminder_enabled: true, reminder_hours_before: 24, allow_guest_cancel: true, cancel_cutoff_hours: 0 }
  assert.deepEqual(emails.settingsProblems(good), {})
  assert.deepEqual(Object.keys(emails.settingsProblems({ ...good, from_email: 'hello@soho', reminder_hours_before: null, cancel_cutoff_hours: null })), ['from_email', 'reminder_hours_before', 'cancel_cutoff_hours'])
  assert.deepEqual(emails.settingsProblems({ ...good, reminder_enabled: false, reminder_hours_before: null }), {})
  assert.equal(emails.senderSentence({}), "Sent through Macaroonie's account.")
  assert.equal(emails.senderSentence({ email_provider: 'sendgrid', provider_api_key_hint: '1a2b', from_name: 'Soho' }), 'Guests see them come from Soho. Sent through your SendGrid account.')
  assert.equal(emails.senderSentence({ email_provider: 'smtp' }), "Nothing can go out from here yet: its mail server isn't filled in.")
})

test('3: every email has the designer\'s own name in the log, however its sender logs it', () => {
  for (const k of KIND_LIST) {
    assert.equal(sent.typeWords(k.id), k.label, k.id)
    assert.equal(sent.typeWords(k.id + '_test'), k.label + ', a test')
  }
  const label = id => KIND_LIST.find(k => k.id === id).label
  for (const [job, id] of Object.entries(KIND_OF_JOB)) assert.equal(sent.typeWords(job), label(id))
  for (const t of ['confirmation', 'reminder', 'modification', 'cancellation', 'deposit_request']) assert.equal(sent.typeWords(t), label('booking.' + t))
  assert.equal(sent.typeWords('ai_access_code'), label('pepper.booking_code'))
  assert.equal(sent.typeWords('something_new'), 'Something new')
  assert.equal(sent.statusWords('skipped').label, 'Not sent')
  assert.equal(sent.sentSentence({ local: { sent: 40, retry: 2, failed: 3, bounced: 1 }, days: 30 }), '42 emails sent in the last 30 days. 3 failed and 1 bounced.')
  assert.equal(sent.sentSentence({ local: { sent: 1 }, days: 7, venue: 'Soho' }), '1 email sent in the last 7 days at Soho. None failed.')
  assert.equal(sent.sentSentence({ local: { skipped: 1 }, days: 7 }), 'No emails sent in the last 7 days.')
})

test('3: a failure says why in words, from what each service answers', () => {
  const why = (error, status = 'failed') => sent.whyFailed({ status, error })
  const json = message => '{"errors":[{"message":"' + message + '","field":null}]}'
  assert.match(why('SendGrid API key not configured'), /has no key/)
  assert.match(why('SendGrid 401: ' + json('The provided authorization grant is invalid, expired, or revoked')), /didn't accept the key/)
  assert.match(why('SendGrid 401: ' + json('Maximum credits exceeded')), /limit was reached/)
  assert.match(why('SendGrid 403: ' + json('The from address does not match a verified Sender Identity.')), /hasn't approved the address your emails come from/)
  assert.match(why('SendGrid 400: ' + json('Does not contain a valid address.')), /isn't an address that gets email/)
  assert.match(why('Postmark 422 (406): You tried to send to recipient(s) that have been marked as inactive.'), /is blocked/)
  assert.match(why("Postmark 422 (300): Invalid 'To' address: 'bob@'."), /isn't an address/)
  assert.match(why('Invalid login: 535 5.7.8 Username and Password not accepted'), /didn't accept the key or password/)
  assert.match(why('connect ECONNREFUSED 127.0.0.1:587'), /couldn't be reached/)
  assert.match(why('Mailgun 502: Bad gateway'), /problem of its own/)
  assert.match(why('', 'bounced'), /mailbox sent it back/)
  assert.equal(why(null), "The email service didn't say why.")
  assert.equal(sent.theySaid({ error: 'SendGrid 400: ' + json('Does not contain a valid address.') }), 'Does not contain a valid address.')
  assert.equal(sent.theySaid({ error: 'fetch failed' }), '', 'nothing was said: it was never reached')
  assert.equal(sent.theySaid({ error: 'x'.repeat(500) }).length, 200)
  assert.equal(sent.theySaid({ error: 'Test email failed: SendGrid API key not configured' }), '', 'this app said it, not the service')
})

test('3: a test that isn\'t sent says why in the same words', () => {
  const why = error => sent.testFailed({ body: { error } })
  assert.equal(why('Test email failed: SendGrid API key not configured'), 'The test wasn\'t sent. The email service has no key. Add it in Emails, Settings.')
  assert.match(why('Test email failed: Invalid login: 535 5.7.8 Username and Password not accepted'), /didn't accept the key or password.* It said: Invalid login/)
  // This app's own refusals are words already, and aren't the service's limit.
  const own = 'That is 20 test emails in the last hour: try again later.'
  assert.equal(why(own), own)
})

test('4: an email tried three times is one failure, and a later try that went says so', () => {
  const at = m => new Date(Date.UTC(2026, 11, 20, 12, m)).toISOString()
  const row = (id, o) => ({ id, template_type: 'confirmation', recipient: 'amy@example.com', booking_id: 'b1', status: 'failed', created_at: at(0), ...o })
  const rows = [
    row('5', { status: 'sent', created_at: at(9) }),
    row('4', { booking_id: 'b2', created_at: at(8) }), row('3', { booking_id: 'b2', created_at: at(7) }),
    row('2', { created_at: at(5) }),
    row('1', { booking_id: null, status: 'bounced', created_at: at(4) }),
    row('0', { booking_id: 'b3', status: 'sent', created_at: at(3) }),
  ]
  const out = sent.failures(rows)
  assert.deepEqual(out.map(f => [f.row.id, f.tries, !!f.sentAfter]), [['4', 2, false], ['1', 1, false], ['2', 1, true]])
  assert.deepEqual(sent.failures(rows, Date.parse(at(6))).map(f => f.row.id), ['4'], 'only the days asked for')
  // Sent first and failed after: nothing went out since.
  assert.equal(sent.failures([row('b', { created_at: at(2) }), row('a', { status: 'sent', created_at: at(1) })])[0].sentAfter, null)
})
