// Till reports in words, redrawn (Counter step 6):
// admin/src/components/pos/reportWords.js.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as words from '../../admin/src/components/pos/reportWords.js'

const money = p => '£' + (p / 100).toFixed(2)
const dayLabel = d => d.slice(8) + ' Dec'
const w = { money, dayLabel }
const day = (business_date, over = {}) => ({ business_date, closed_at: business_date + 'T22:00:00Z', checks: 12, total: 25825, z_number: 7, is_generated: false, ...over })

test('till reports: the open day first, then the last one closed; test sales never speak for a real day', () => {
  assert.equal(words.tillSentence([], w), 'No sales on a till yet.')
  assert.equal(words.tillSentence([day('2026-12-22', { is_generated: true })], w), 'Only test sales so far.')
  assert.equal(words.tillSentence([day('2026-12-23', { closed_at: null, checks: 1 }), day('2026-12-22', { is_generated: true }), day('2026-12-21')], w),
    'Open now with 1 check. 21 Dec took £258.25 on 12 checks.')
  assert.equal(words.dayWords(day('2026-12-21'), () => '22:00'), '12 checks, closed at 22:00. Z report 7')
  assert.equal(words.dayWords(day('2026-12-21', { closed_at: null }), () => ''), 'Open now, 12 checks')
})

test('every check and print status the server sends has words', () => {
  for (const s of ['open', 'closed', 'void', 'merged']) assert.ok(words.CHECK_STATUS[s]?.label, s)
  for (const s of ['queued', 'printing', 'printed', 'failed', 'cancelled']) assert.ok(words.PRINT_STATUS[s]?.label, s)
})
