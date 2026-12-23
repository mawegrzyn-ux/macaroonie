// The office's People pages, redrawn (Counter step 6): the sentences they
// open with and pay in words (admin/src/components/staff/rotaWords.js), and
// what a day on the rota is called (rotaExport.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as words from '../../admin/src/components/staff/rotaWords.js'

const shifts = [{ id: 'l', start_time: '11:00:00', end_time: '16:00:00' }, { id: 'd', start_time: '17:30:00', end_time: '01:00:00' }]
const on = (staff_id, work_date, shift_id, status = 'on') => ({ staff_id, work_date, shift_id, status })

test('the rota says who is on, for how long, who is away and the open days nobody is on', () => {
  assert.equal(words.rotaSentence({ shifts, entries: [], open_dates: ['2026-12-21'] }), 'Nobody is on this week yet.')
  assert.equal(words.rotaSentence({ shifts, entries: [on('a', '2026-12-21', 'l', 'sick')] }), 'Nobody is working this week.')
  // Lunch is 5 hours, dinner runs past midnight: 7.5.
  assert.equal(words.rotaSentence({ shifts, open_dates: ['2026-12-21', '2026-12-22', '2026-12-23'], entries: [
    on('a', '2026-12-21', 'l'), on('a', '2026-12-21', 'd'), on('b', '2026-12-22', 'l'), on('b', '2026-12-23', 'l', 'sick'), on('c', '2026-12-22', 'l', 'pto')] }),
  '2 people on, 17.5 hours. 1 sick and 1 on holiday. Nobody on Wednesday yet.')
  // Hours mode keeps its own times; a venue with no booking hours says nothing about empty days.
  assert.equal(words.rotaSentence({ entries: [{ staff_id: 'a', work_date: '2026-12-21', start_time: '09:00', end_time: '10:00' }] }), '1 person on, 1 hour.')
})

test('staff says how many, who is leaving and who is off now', () => {
  const today = '2026-12-23'
  assert.equal(words.staffSentence([], today), 'Nobody here yet.')
  assert.equal(words.staffSentence([{ name: 'Ana', left_on: '2026-12-01' }], today), 'Everyone here has left.')
  assert.equal(words.staffSentence([{ name: 'Ana', left_on: '2026-12-23' }, { name: 'Jin' }, { name: 'Tom', off_periods: [{ from_date: '2026-12-20', to_date: '2026-12-23' }] }], today),
    "3 people. Ana's last day is 23 Dec. 1 is off the rota now.")
  assert.equal(words.staffSentence([{ name: 'Ana', left_on: '2027-01-05' }, { name: 'Jin', left_on: '2026-12-31' }], today), '2 people. 2 are leaving, the first on 31 Dec.')
})

test('pay and tip points read as a sentence', () => {
  assert.equal(words.payWords({ pay_type: 'hourly', default_rate: 14.5, pay_method: 'bank' }), '£14.50 an hour, by bank transfer')
  assert.equal(words.payWords({ pay_type: 'fixed', pay_basis: 'week', default_rate: '620', pay_method: 'split', bank_amount: 400 }), '£620.00 a week, £400.00 of it to the bank')
  assert.equal(words.payWords({ pay_type: 'fixed', pay_basis: 'shift', default_rate: 55, shift_rates: { x: 60 } }), '£55.00 a shift, 1 shift at another rate')
  assert.equal(words.payWords({ pay_type: 'hourly', default_rate: null }), 'No pay set yet')
  assert.equal(words.pointsWords(1), 'The usual tip points')
  assert.equal(words.pointsWords('0'), 'No tip points')
  assert.equal(words.pointsWords(1.5), '1.5 times the tip points')
})
