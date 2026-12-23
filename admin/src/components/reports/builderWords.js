// Making a report, in words: the questions a report can start from, what each
// folded setting is set to, and what stands in the way of saving. Relative
// imports only: api/test reads this file.

import {
  addRow, addValue, compareProblem, limitOf, openChoices, pathUses, removeRow, removeValue, rowName, setLimit, sortChoices, startReport,
  updateRow, valueName, viewOptions,
} from '../../../../shared/reports/build.js'
import { COMPARE_LABELS, LIMITS, rowId } from '../../../../shared/reports/spec.js'
import { pathLabel, resolvePath } from '../../../../shared/reports/paths.js'
import { findReports } from './reportWords.js'

// Not a name (Pepper) or an abbreviation (VAT).
export const lowerFirst = s => (s && /^(?!Pepper)[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s || '')
const capital = s => (s ? s[0].toUpperCase() + s.slice(1) : '')
const count = (n, one, many = one + 's') => Number(n || 0).toLocaleString('en-GB') + ' ' + (n === 1 ? one : many)
const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])
const few = (names, max = 3) => (names.length > max ? names.slice(0, max).join(', ') + ' and ' + (names.length - max) + ' more' : list(names))

// ── What do you want to know? ────────────────────────────────

/**
 * Questions a report can start from: what it is about, what each row is and
 * its figures, with the top few where the answer is a ranking. The builder
 * opens on the answer, to be changed like any other report.
 */
export const QUESTIONS = [
  { key: 'dishes', ask: 'Which dishes sold best?', subject: 'till.lines', rows: ['name'], values: ['qty_sold', 'net_sales'], top: 20 },
  { key: 'takings', ask: 'How much did we take each day?', subject: 'till.checks', rows: ['date'], values: ['checks', 'net_sales', 'total_sales'] },
  { key: 'busiest', ask: 'Which days of the week are busiest?', subject: 'till.checks', rows: ['date:weekday'], values: ['checks', 'guests', 'net_sales'] },
  { key: 'paid', ask: 'How did people pay?', subject: 'till.payments', rows: ['tender'], values: ['payments', 'takings'] },
  { key: 'servers', ask: 'How much did each server sell?', subject: 'till.checks', rows: ['server.name'], values: ['checks', 'net_sales', 'average_check'] },
  { key: 'discounts', ask: 'What did we take off bills, and why?', subject: 'till.discounts', rows: ['name', 'reason'], values: ['times_given', 'amount_given'] },
  { key: 'bookings', ask: 'How many bookings did we have?', subject: 'bookings.bookings', rows: ['date'], values: ['bookings', 'guests', 'no_shows'] },
  { key: 'online', ask: 'How did online orders do?', subject: 'online.orders', rows: ['date'], values: ['orders', 'net_sales', 'average_order'] },
  { key: 'hours', ask: 'Who worked how many hours?', subject: 'rota.staff_weeks', rows: ['name'], values: ['days_worked_total', 'hours_total'] },
  { key: 'suppliers', ask: 'What did we spend with each supplier?', subject: 'purchasing.orders', rows: ['supplier.name'], values: ['orders', 'spend'] },
  { key: 'cash', ask: 'Was the cash short?', subject: 'cash.days', rows: ['date'], values: ['expected_total', 'counted_total', 'variance_total'] },
  { key: 'waste', ask: 'What did we throw away?', subject: 'stock.waste', rows: ['item_name'], values: ['entries', 'waste_value'] },
]

const refOf = r => { const [field, bucket] = r.split(':'); return { field, bucket } }

/** The report a question starts, made with the builder's own edits, or null when the role can't see all of it. */
export function questionReport(catalogue, q) {
  const subject = catalogue?.subjects?.[q.subject]
  if (!subject?.base) return null
  if (!q.rows.every(r => pathUses(catalogue, q.subject, refOf(r).field).group)) return null
  if (!q.values.every(m => pathUses(catalogue, q.subject, m).values?.length)) return null
  let spec = startReport(catalogue, q.subject)
  if (spec.kind !== 'summary') return null
  for (const r of spec.rows) spec = removeRow(spec, rowId(r))
  for (const v of spec.values) spec = removeValue(spec, v.key)
  for (const r of q.rows) {
    const { field, bucket } = refOf(r)
    spec = addRow(spec, { field })
    if (bucket) spec = updateRow(spec, 'rows', field, { bucket })
  }
  for (const measure of q.values) spec = addValue(spec, { measure })
  if (q.top) spec = setLimit(spec, { which: 'top', n: q.top })
  return spec
}

/** The questions this role can have answered, at most `max`: [{ key, ask, subject, spec }]. */
export const questionsFor = (catalogue, max = 8) => QUESTIONS
  .map(q => ({ key: q.key, ask: q.ask, subject: q.subject, spec: questionReport(catalogue, q) }))
  .filter(q => q.spec).slice(0, max)

/**
 * What reports can be about, an area at a time: [{ key, label, subjects }],
 * only what this role can report on. What happens on a day (checks, voids)
 * comes before what is set up once (order types, courses).
 */
export const areasOf = catalogue => (catalogue?.areas || []).map(a => {
  const own = Object.values(catalogue.subjects).filter(s => s.base && s.area === a.key)
  return { key: a.key, label: a.label, subjects: [...own.filter(s => s.dated), ...own.filter(s => !s.dated)] }
}).filter(a => a.subjects.length)

/** An area, folded: "Checks, dishes sold, voids, till payments and 16 more". */
export const areaSays = area => capital(few(area.subjects.map(s => lowerFirst(s.label)), 4))

/** What a report can be about, found by what somebody typed: its name, its area, its figures and what it is. */
export function findSubjects(catalogue, q) {
  const areaNames = Object.fromEntries((catalogue?.areas || []).map(a => [a.key, a.label]))
  const all = areasOf(catalogue).flatMap(a => a.subjects)
  const rows = all.map(s => ({
    id: s.key, name: s.label, area: s.area, description: s.about, runs: true,
    tags: Object.values(s.measures || {}).flatMap(m => [m.label, ...(m.synonyms || [])]),
  }))
  return findReports(rows, q, areaNames).found.map(r => catalogue.subjects[r.id])
}

// ── The report being made ────────────────────────────────────

/** A name for a report nobody has named: "Quantity sold and net sales by dish". */
export function suggestName(catalogue, spec) {
  const subject = catalogue?.subjects?.[spec?.subject]
  if (!subject) return ''
  if (spec.kind === 'list') return ('List of ' + lowerFirst(subject.label)).slice(0, LIMITS.name)
  const values = spec.values.filter(v => !v.hidden).map(v => valueName(catalogue, spec, v))
  const by = [...spec.rows, ...spec.columns].map(r => lowerFirst(rowName(catalogue, spec.subject, r)))
  const what = values.length ? few(values.map((v, i) => (i ? lowerFirst(v) : v))) : subject.label
  return (what + (by.length ? ' by ' + list(by) : '')).slice(0, LIMITS.name)
}

/** Whether the report is kept, under its name. `why` says what stops it from being saved. */
export function saveSays({ id, dirty, saving, why }) {
  if (saving) return 'Saving...'
  if (id && !dirty) return 'Saved.'
  return (id ? 'Your changes aren\'t saved yet.' : 'Not saved yet.') + (why ? ' ' + why : '')
}

// The shared rules' sentences, in this page's own words.
const PROBLEMS = [
  [/^Add a value to add up, or something to group by$/, 'Add a figure, or a row for each of something'],
  [/^A matrix needs a value in its cells$/, 'Add a figure: with columns across the top there is nothing in the boxes yet'],
  [/^A top or bottom N needs a value to rank by$/, 'The top few need a figure to go by'],
  [/^Add a value first$/, 'Add a figure first'],
  [/^Group the report by something first$/, 'Add a row for each of something first'],
  [/^A heat table needs two groupings, or a column across the top$/, 'A heat table needs two kinds of row, or a column for each of something'],
  [/^Parts of a whole need one grouping$/, 'Parts of a whole need just one kind of row'],
  [/^Bars with a line need one grouping$/, 'Bars with a line need just one kind of row'],
  [/^Bars with a line need two values: one for the bars, one for the line$/, 'Bars with a line need two figures: one for the bars, one for the line'],
  [/^(Bars with a line|Parts of a whole) are for a summary with one grouping$/, '$1 are for a summary with one kind of row and no columns across the top'],
  [/^Comparing needs the report's period: add the filter .*$/, 'Comparing needs days to compare: choose the days first'],
  [/^A table across can't be compared with an earlier period: take its columns off first$/, 'With columns across the top it can\'t be compared: take those off first'],
]
/** A sentence of the shared rules as this page says it. */
export function plainly(text) {
  const hit = PROBLEMS.find(([re]) => re.test(text))
  return hit ? text.replace(hit[0], hit[1]) : text
}

/** The two filters that are the report's days and its venues, apart from the ones that pick which rows count. */
export function isWhenOrWhere(spec, f, catalogue) {
  const type = f.param ? spec.params.find(p => p.key === f.param)?.type : null
  if (type === 'period' || type === 'venues') return true
  if (!f.field || f.param) return false
  if (f.op === 'in_period') return f.field === 'date'
  const found = resolvePath(catalogue, spec.subject, f.field)
  return found.ok && found.kind === 'link' && found.def.to === 'venue'
}

// ── What each folded setting is set to ───────────────────────

/** What low to high means for what a report is put in order by: { asc, desc }. */
export function orderWords(catalogue, spec, by) {
  const row = spec.rows.find(r => (spec.kind === 'list' ? r.field === by : rowId(r) === by))
  const found = row ? resolvePath(catalogue, spec.subject, row.field) : null
  const type = found?.ok && found.kind === 'field' ? found.def.type : null
  if (type === 'text') return { asc: 'A to Z', desc: 'Z to A' }
  if ((type === 'date' || type === 'moment') && !['weekday', 'hour'].includes(row.bucket)) return { asc: 'Oldest first', desc: 'Newest first' }
  return { asc: 'Low to high', desc: 'High to low' }
}

const nameOfSort = (catalogue, spec, by) => sortChoices(catalogue, spec).find(c => c.by === by)?.label || pathLabel(catalogue, spec.subject, by)

export function sortSays(catalogue, spec) {
  if (!spec.sort.length) return spec.kind === 'list' ? 'Newest first, where they have a date' : spec.rows.length ? 'By ' + lowerFirst(rowName(catalogue, spec.subject, spec.rows[0])) : 'As it comes'
  return spec.sort.slice(0, 3).map(s => nameOfSort(catalogue, spec, s.by) + ', ' + lowerFirst(orderWords(catalogue, spec, s.by)[s.dir === 'desc' ? 'desc' : 'asc'])).join(', then ')
}

export function limitSays(catalogue, spec) {
  const l = limitOf(spec)
  if (!l) return 'Every row'
  const by = spec.values.find(v => v.key === l.by)
  return 'The ' + l.which + ' ' + l.n + (by ? ' by ' + lowerFirst(valueName(catalogue, spec, by)) : '') + (l.rest ? ', the rest together as "' + l.rest + '"' : '')
}

export function totalsSays(catalogue, spec) {
  const after = spec.rows.filter(r => spec.totals.subtotals.includes(rowId(r))).map(r => lowerFirst(rowName(catalogue, spec.subject, r)))
  return (spec.totals.grand ? 'A total at the bottom' : 'No total at the bottom') + (after.length ? ', and one after each ' + list(after) : '')
}

export function columnsSays(catalogue, spec) {
  return spec.columns.length ? 'A column for each ' + list(spec.columns.map(r => lowerFirst(rowName(catalogue, spec.subject, r)))) : 'Nothing across the top'
}

export const compareSays = (catalogue, spec) => (spec.compare?.with
  ? 'With ' + lowerFirst(COMPARE_LABELS[spec.compare.with]) + (compareProblem(catalogue, spec) ? ', once it can be' : '')
  : 'Not compared')

export function chartSays(catalogue, spec) {
  const o = viewOptions(catalogue, spec)
  if (o.kind === 'table') return 'The table only'
  const name = o.kinds.find(k => k.kind === o.kind)?.label || 'A chart'
  return o.why ? name + ', once it fits: ' + lowerFirst(plainly(o.why)) : name + (o.tableBelow ? ', with the table under it' : ', without the table')
}

export function calcSays(catalogue, spec) {
  const names = spec.values.filter(v => v.calc).map(v => valueName(catalogue, spec, v))
  return names.length ? few(names) : 'None. A share, a difference, a running total'
}

const alsoLabel = (catalogue, a) => a.label || catalogue.subjects[a.subject]?.label || a.subject
export const alsoSays = (catalogue, spec) => ((spec.also || []).length ? list(spec.also.map(a => alsoLabel(catalogue, a))) : 'None. Sales beside the rota, or the weather')

/** What tapping a row of the finished report does. */
export function tapSays(catalogue, spec) {
  if (spec.kind === 'list') {
    const { value, choices, usual } = openChoices(catalogue, spec)
    const label = choices.find(c => c.value === value)?.label || ''
    if (!choices.length || value === 'none' || (!value && !usual)) return 'Does nothing'
    return value && /can't open/.test(label) ? 'Opens a page your role can\'t open' : 'Opens ' + lowerFirst((value ? label : usual.label))
  }
  const down = (spec.drill?.down || []).map(r => lowerFirst(rowName(catalogue, spec.subject, r)))
  const what = lowerFirst(catalogue.subjects[spec.subject]?.label || 'rows')
  return 'Lists the ' + what + ' behind it' + (down.length ? ', or splits it by ' + few(down) : '')
}

// ── Layouts and pages of reports ─────────────────────────────

/** A layout's words as the server gives them, as one line to read. */
export const layoutSays = words => String(words || '').split(' · ').join(', ')

/** The sentence under Report layouts. */
export function layoutsSentence(layouts) {
  if (!layouts.length) return 'No layouts yet, so reports print as they come.'
  const usual = layouts.find(l => l.is_default)
  return count(layouts.length, 'layout') + '. ' + (usual ? 'Reports print with ' + usual.name + ' unless they pick another.' : 'None is the usual one, so a report prints as it comes unless it picks one.')
}

/** The sentence under a page of reports being made. blocks: its parts. */
export function pageSentence(blocks) {
  const reports = blocks.filter(b => b.type === 'report').length
  const words = blocks.filter(b => b.type === 'text').length
  if (!reports) return 'Several reports to read or print as one. Add the first report.'
  return count(reports, 'report') + (words ? ' and ' + count(words, 'note') : '') + ' on the page.'
}
