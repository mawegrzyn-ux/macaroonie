// Import old records in words: what a check of the spreadsheet found, a
// sheet at a time. Relative imports only: api/test reads this file
// (hs-old-records-words.test.mjs).

const nf = n => Number(n || 0).toLocaleString('en-GB')
const plural = (n, one, many = one + 's') => nf(n) + ' ' + (Number(n) === 1 ? one : many)
const listed = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1))

/** The workbook's sheets, by the names staff know them by. */
export const SHEETS = {
  KitchenDayChecklist: 'Kitchen day checklist',
  KitchenDayClosingChecklist: 'Kitchen closing checklist',
  KitchenWeekChecklist: 'Kitchen week checklist',
  KitchenMonthChecklist: 'Kitchen month checklist',
  MonthlyAudit: 'Monthly health and safety audit',
  FridgeFreezerChecks: 'Fridge and freezer checks',
  HotFoodCheck: 'Hot food checks',
  DeliveryCheck: 'Delivery checks',
}
export const sheetName = key => SHEETS[key] ?? key

/** How many records a check found to add, or an import added. */
export const recordsIn = report => Object.values(report || {}).reduce((n, s) => n + (Number(s.imported) || 0), 0)
/** Everything it makes beside the records: [equipment], [times]. */
const made = (report, k) => [...new Set(Object.values(report || {}).flatMap(s => s[k] || []))]
export const newEquipment = report => made(report, 'createdEquipment')
export const newTimes = report => made(report, 'createdCaptureTimes')

/** The sheets this spreadsheet hasn't got: "Not in this spreadsheet: ...", or null. */
export function missingWords(report) {
  const names = Object.entries(report || {}).filter(([, s]) => s.missingSheet).map(([k]) => sheetName(k))
  return names.length ? 'Not in this spreadsheet: ' + listed(names) + '.' : null
}

/** A sheet in words: { skipped, lines }. skipped: nothing of it comes in. done: it has been added. */
export function sheetWords(s, done) {
  if (s.noConfidentTemplate) {
    return { skipped: true, lines: ['No checklist here is close enough to it.' + (s.candidates?.length ? ' Looked at ' + listed(s.candidates) + '.' : ''), 'Make a checklist with the same tasks on Checklists, then check the spreadsheet again.'] }
  }
  const left = [
    s.skippedExisting && nf(s.skippedExisting) + ' already here',
    s.skippedFuture && nf(s.skippedFuture) + ' with no date or a date to come',
    s.skippedBlank && nf(s.skippedBlank) + ' blank',
  ].filter(Boolean)
  return {
    skipped: !s.imported,
    lines: [
      (s.imported ? plural(s.imported, 'record') + (done ? (s.imported === 1 ? ' was' : ' were') + ' added' : ' to add') : done ? 'Nothing was added' : 'Nothing to add') + ', from ' + plural(s.read, 'row') + '.',
      ...(left.length ? ['Left out: ' + listed(left) + '.'] : []),
      ...(s.matchedTemplate ? ['It goes in the checklist "' + s.matchedTemplate + '".'] : []),
      ...(s.unmatched?.length ? ['Left out, because the checklist has no task with the same words: ' + s.unmatched.join(', ') + '.'] : []),
    ],
  }
}

/** The line under the page's name. */
export function importSentence({ venue, file, report, done, adding = false }) {
  if (!file) return 'Bring checklists and food safety records in from the old spreadsheet, once.'
  if (!report) return 'Nothing is added until you say so.'
  const n = recordsIn(report)
  if (done) return plural(n, 'old record') + ' added to ' + venue + '.'
  if (adding) return 'Adding ' + (n ? plural(n, 'record') : 'them') + ' to ' + venue + '.'
  return n ? plural(n, 'record') + ' to add to ' + venue + '. Nothing is added yet.' : 'There is nothing new in this spreadsheet for ' + venue + '.'
}
