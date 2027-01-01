// The office's Texts page: its sentence, what a text is counted as, and why one
// didn't go (admin/src/components/texts/textWords.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { STATUS, pageSays, preview, why, aboutPounds } from '../../admin/src/components/texts/textWords.js'

const src = f => fs.readFileSync(new URL('../src/services/' + f, import.meta.url), 'utf8')

test('the page says what goes out', () => {
  const on = { saved: true, is_on: true, problem: null }
  assert.match(pageSays({ saved: false }, null, 'Soho'), /connect an account/)
  assert.match(pageSays({ ...on, is_on: false }, {}, 'Soho'), /Switched off/)
  assert.match(pageSays({ ...on, problem: 'key' }, {}, 'Soho'), /Not working/)
  assert.equal(pageSays(on, { made_on: true, day_on: true, day_at: '10:00' }, 'Soho'), 'Soho texts guests when a booking is made and on the day at 10:00.')
  assert.equal(pageSays(on, { made_on: false, day_on: false }, 'Soho'), 'Soho sends no texts yet.')
})

test('a text is counted as it is charged', () => {
  assert.match(preview('{venue} {link}', 'Soho').counted, /charged as 1 text\.$/)
  assert.match(preview('{venue} ' + '\u0e44\u0e17\u0e22 '.repeat(5) + '{link}', 'Soho').counted, /charged as 2 texts\. A letter or sign/)
  assert.equal(aboutPounds(200, 4.5), '\u00a39.00')
})

test('every state and every reason the server writes has words', () => {
  const sql = fs.readFileSync(new URL('../../migrations/444_texts_sending_and_bookings.sql', import.meta.url), 'utf8')
  for (const s of sql.match(/status IN \(([^)]+)\)/)[1].match(/\w+/g)) assert.ok(STATUS[s], s)
  const reasons = [
    ...[...src('textSvc.js').matchAll(/skipIt\(tx, row, '(\w+)'\)/g)].map(m => m[1]),
    ...[...src('bookingTexts.js').split('export async function stillRight')[1].split('\n}')[0].matchAll(/'([a-z_]+)'/g)].map(m => m[1]).filter(r => !r.startsWith('booking_day')),
    ...[...src('textProviders/twilio.js').matchAll(/(?:: |\? )'([a-z_]+)'/g)].map(m => m[1]).filter(r => !['twilio', 'active', 'delivered', 'failed', 'application'].includes(r)),
  ]
  assert.ok(reasons.length > 15)
  const other = why({ status: 'failed', reason: 'provider' })
  for (const r of new Set(reasons)) if (r !== 'provider') assert.notEqual(why({ status: 'failed', reason: r }), other, r)
})
