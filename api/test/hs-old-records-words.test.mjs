// Import old records, redrawn (Counter step 8):
// admin/src/components/foodSafety/oldRecordsWords.js.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as w from '../../admin/src/components/foodSafety/oldRecordsWords.js'

const report = {
  FridgeFreezerChecks: { read: 210, imported: 412, skippedExisting: 20, skippedFuture: 1, skippedBlank: 0, unmatched: [], createdEquipment: ['Bar fridge'], createdCaptureTimes: ['AM', 'PM'] },
  KitchenDayChecklist: { read: 0, imported: 0, noConfidentTemplate: true, candidates: ['Opening', 'Closing'], unmatched: [] },
  HotFoodCheck: { read: 0, imported: 0, missingSheet: true, unmatched: [] },
}

test('what would be added is counted before anything is', () => {
  assert.equal(w.recordsIn(report), 412)
  assert.equal(w.recordsIn(null), 0)
  const say = o => w.importSentence({ venue: 'Soho', file: {}, report, done: false, ...o })
  assert.equal(say(), '412 records to add to Soho. Nothing is added yet.')
  assert.equal(say({ done: true }), '412 old records added to Soho.')
  assert.equal(say({ report: null }), 'Nothing is added until you say so.')
  assert.equal(say({ adding: true }), 'Adding 412 records to Soho.', 'while they are being added, never that nothing is')
  assert.match(say({ report: { HotFoodCheck: report.HotFoodCheck } }), /nothing new/)
  assert.deepEqual([w.newEquipment(report), w.newTimes(report)], [['Bar fridge'], ['AM', 'PM']])
})

test('a sheet says what comes in, what is left out and why', () => {
  assert.deepEqual(w.sheetWords(report.FridgeFreezerChecks, false), { skipped: false, lines: ['412 records to add, from 210 rows.', 'Left out: 20 already here and 1 with no date or a date to come.'] })
  assert.equal(w.sheetWords(report.FridgeFreezerChecks, true).lines[0], '412 records were added, from 210 rows.')
  const none = w.sheetWords(report.KitchenDayChecklist, false)
  assert.equal(none.skipped, true)
  assert.match(none.lines[0], /Looked at Opening and Closing\./)
  assert.equal(w.missingWords(report), 'Not in this spreadsheet: Hot food checks.')
  assert.equal(w.missingWords({ FridgeFreezerChecks: report.FridgeFreezerChecks }), null)
})
