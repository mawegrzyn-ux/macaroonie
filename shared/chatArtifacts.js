// shared/chatArtifacts.js
//
// Tables and charts Pepper shows in the chat (5 Dec 2026): the show_table
// and show_chart tools (api/src/ai/tools/artifacts.js) check what the model
// sent with these, and the chat's cards (admin/src/components/ai/
// artifacts.jsx) draw and download what they return. A chart is drawn by the
// reports' chart (shared/reports/chart.js) from chartResult(), so it keeps
// that chart's rules: a scale from zero, money and percentages never on one
// scale, fixed series colours. Figures are formatted by
// shared/reports/format.js.
//
//   normaliseTable(input, { currency })  -> { title, columns, rows, note, currency, cut }
//   tableCell(value, column, currency)   -> the words a cell shows
//   tableCsv(table)                      -> the table as CSV (figures as plain numbers)
//   normaliseChart(input, { currency })  -> { kind, title, label, labels, series, stacked, sideways, line, note, currency, cut }
//   chartResult(chart)                   -> a report result for chartModel()
//   chartTable(chart)                    -> the chart's figures as a table (its CSV)
//   fileStem(title, fallback)            -> a download's file name, without its extension
//
// Each throws ArtifactError (a sentence for the model) for input it can't show.

import { formatValue } from './reports/format.js'

export const TITLE_MAX = 120
export const NOTE_MAX = 300
export const TABLE_MAX_COLUMNS = 12
export const TABLE_MAX_ROWS = 100
export const CELL_MAX = 200
export const CELL_FORMATS = ['text', 'number', 'money', 'percent', 'date']
export const CHART_TYPES = ['bar', 'line', 'area', 'combo', 'pie']
export const SERIES_FORMATS = ['number', 'money', 'percent']
export const CHART_MAX_SERIES = 6
export const CHART_MAX_POINTS = 60

export class ArtifactError extends Error {}

const YMD = /^\d{4}-\d{2}-\d{2}$/
const squash = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
const isNum = v => typeof v === 'number' && Number.isFinite(v)

/** A figure from what the model sent: a number, or a string like "£1,204.50", "4.7%", "(12)". */
export function toNumber(v) {
  if (isNum(v)) return v
  if (typeof v !== 'string') return null
  let s = v.trim()
  if (!s) return null
  let neg = false
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1) }
  s = s.replace(/[\s,£$€¥%]/g, '').replace(/^−/, '-')
  if (!/^[-+]?(\d+(\.\d*)?|\.\d+)(e[-+]?\d+)?$/i.test(s)) return null
  const n = Number(s)
  return Number.isFinite(n) ? (neg ? -n : n) : null
}

const currencyOf = c => (/^[A-Z]{3}$/.test(String(c || '')) ? String(c) : 'GBP')

/** The most decimals any figure has, 0 to 2: how a number column is shown. */
function decimalsOf(values) {
  let d = 0
  for (const v of values) {
    if (!isNum(v) || Number.isInteger(v)) continue
    const s = String(Math.abs(v))
    const dot = s.indexOf('.')
    d = Math.max(d, dot < 0 ? 0 : Math.min(2, s.length - dot - 1))
  }
  return d
}

// ── Tables ─────────────────────────────────────────────────

/**
 * A table from what the model sent: columns ({ label, format } or a label),
 * rows (lists of cells in the columns' order). Up to TABLE_MAX_COLUMNS
 * columns and TABLE_MAX_ROWS rows (`cut` says how many rows were left off).
 * A money, number or percent column keeps numbers (a cell that isn't one is
 * empty); a percentage is given as shown (4.7 for 4.7%).
 */
export function normaliseTable(input, { currency } = {}) {
  const cols = Array.isArray(input?.columns) ? input.columns : []
  if (!cols.length) throw new ArtifactError('A table needs at least one column.')
  if (cols.length > TABLE_MAX_COLUMNS) throw new ArtifactError('A table can have ' + TABLE_MAX_COLUMNS + ' columns at most: leave some out, or make two tables.')
  const columns = cols.map((c, i) => {
    const label = squash(typeof c === 'string' ? c : c?.label, 60) || 'Column ' + (i + 1)
    const format = CELL_FORMATS.includes(c?.format) ? c.format : 'text'
    return { label, format }
  })
  const raw = Array.isArray(input?.rows) ? input.rows.filter(r => Array.isArray(r)) : []
  if (!raw.length) throw new ArtifactError('A table needs at least one row.')
  const kept = raw.slice(0, TABLE_MAX_ROWS)
  const rows = kept.map(r => columns.map((c, j) => {
    const v = r[j]
    if (c.format === 'text' || c.format === 'date') {
      if (v == null) return null
      if (typeof v === 'boolean') return v ? 'Yes' : 'No'
      const s = squash(typeof v === 'object' ? JSON.stringify(v) : v, CELL_MAX)
      return s || null
    }
    return toNumber(v)
  }))
  for (const [j, c] of columns.entries()) {
    if (c.format === 'number') c.decimals = decimalsOf(rows.map(r => r[j]))
  }
  return {
    title: squash(input?.title, TITLE_MAX) || null,
    columns, rows,
    note: squash(input?.note, NOTE_MAX) || null,
    currency: currencyOf(input?.currency || currency),
    cut: raw.length - kept.length,
  }
}

/** The words a table cell shows (the same figures the CSV holds, formatted). */
export function tableCell(value, column, currency = 'GBP') {
  if (value == null || value === '') return ''
  switch (column?.format) {
    case 'money':   return formatValue(value, { type: 'money' }, { currency })
    case 'percent': return formatValue(value / 100, { type: 'percent', decimals: decimalsOf([value]) > 1 ? 2 : 1 })
    case 'number':  return formatValue(value, { type: 'number', decimals: column.decimals ?? null })
    case 'date':    return YMD.test(String(value)) ? formatValue(value, { type: 'date' }) : String(value)
    default:        return String(value)
  }
}

// A spreadsheet runs a cell that starts with = + - @ (or a tab or a return)
// as a formula: words are written with a ' in front so they stay words.
const csvText = s => (/^[=+\-@\t\r]/.test(s) ? "'" + s : s)
const csvQuote = s => (/[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s)

/** The table as CSV: a heading row, then the rows. Figures are plain numbers (a percentage as shown: 4.7). */
export function tableCsv(table) {
  const head = table.columns.map(c => csvQuote(csvText(c.label + (c.format === 'money' ? ' (' + table.currency + ')' : c.format === 'percent' ? ' (%)' : ''))))
  const lines = [head.join(',')]
  for (const r of table.rows) {
    lines.push(table.columns.map((c, j) => {
      const v = r[j]
      if (v == null) return ''
      if (c.format === 'text' || c.format === 'date') return csvQuote(csvText(String(v)))
      return String(v)
    }).join(','))
  }
  return lines.join('\r\n') + '\r\n'
}

// ── Charts ─────────────────────────────────────────────────

/**
 * A chart from what the model sent: kind (bar, line, area, combo: bars with
 * a line, pie: parts of a whole), labels along the bottom, series of values
 * in the labels' order, each a number, money or a percentage (given as
 * shown: 4.7 for 4.7%). Up to CHART_MAX_SERIES series and CHART_MAX_POINTS
 * labels (`cut`: how many were left off).
 */
export function normaliseChart(input, { currency } = {}) {
  const kind = CHART_TYPES.includes(input?.kind) ? input.kind : 'bar'
  const rawLabels = Array.isArray(input?.labels) ? input.labels : []
  if (!rawLabels.length) throw new ArtifactError('A chart needs labels: what each bar or point is.')
  const labels = rawLabels.slice(0, CHART_MAX_POINTS).map((l, i) => squash(l, 80) || String(i + 1))
  const rawSeries = (Array.isArray(input?.series) ? input.series : []).filter(s => s && Array.isArray(s.values))
  if (!rawSeries.length) throw new ArtifactError('A chart needs at least one series of values.')
  if (rawSeries.length > CHART_MAX_SERIES) throw new ArtifactError('A chart can have ' + CHART_MAX_SERIES + ' series at most.')
  if (kind === 'pie' && rawSeries.length > 1) throw new ArtifactError('A pie chart shows one series: the parts of one whole.')
  if (kind === 'combo' && rawSeries.length < 2) throw new ArtifactError('A combo chart needs two series: bars and a line.')
  const series = rawSeries.map((s, i) => {
    const format = SERIES_FORMATS.includes(s.format) ? s.format : 'number'
    const values = labels.map((_, j) => toNumber(s.values[j]))
    return { label: squash(s.label, 60) || 'Series ' + (i + 1), format, values, decimals: format === 'number' ? decimalsOf(values) : null }
  })
  if (series.every(s => s.values.every(v => v == null))) throw new ArtifactError('The chart has no figures: every value is empty.')
  if (kind === 'pie' && series[0].values.some(v => v != null && v < 0)) throw new ArtifactError('A pie chart can\'t show a value below zero: use a bar chart.')
  const lineAt = kind === 'combo'
    ? (Number.isInteger(input?.line) && input.line >= 0 && input.line < series.length ? input.line : series.length - 1)
    : null
  return {
    kind, labels, series,
    title: squash(input?.title, TITLE_MAX) || null,
    label: squash(input?.label, 60) || null,
    stacked: !!input?.stacked && (kind === 'bar' || kind === 'area'),
    sideways: !!input?.sideways && kind === 'bar',
    line: lineAt,
    note: squash(input?.note, NOTE_MAX) || null,
    currency: currencyOf(input?.currency || currency),
    cut: rawLabels.length - labels.length,
  }
}

const seriesType = f => (f === 'money' ? 'money' : f === 'percent' ? 'percent' : 'number')

/** The chart as a report result (api/src/reports/shape.js), for chartModel() and the drawing. */
export function chartResult(chart) {
  const dates = chart.labels.every(l => YMD.test(l))
  const keys = chart.series.map((_, i) => 's' + i)
  const rowCol = { key: 'label', field: 'label', label: chart.label || '', type: dates ? 'date' : 'text', role: 'row', empty: '(none)' }
  const valueCols = chart.series.map((s, i) => ({
    key: keys[i], field: keys[i], label: s.label, type: seriesType(s.format), role: 'value',
    ...(s.format === 'percent' ? { decimals: 1 } : s.format === 'number' ? { decimals: s.decimals ?? null } : {}),
    // Parts of a whole add up; so do bars and areas stacked.
    ...(chart.kind === 'pie' || chart.stacked ? { adds: true } : {}),
  }))
  const kind = chart.kind === 'pie' ? 'parts' : chart.kind
  const view = { kind, y: chart.kind === 'combo' ? keys.filter((_, i) => i !== chart.line) : keys }
  if (chart.kind === 'combo') view.line = keys[chart.line]
  if (chart.stacked) view.stacked = true
  if (chart.sideways) view.sideways = true
  return {
    kind: 'summary',
    spec: { view },
    columns: [rowCol, ...valueCols],
    rows: chart.labels.map((l, j) => ({
      kind: 'row', level: 1, k: [l],
      cells: [l, ...chart.series.map(s => {
        const v = s.values[j]
        return v == null ? null : s.format === 'percent' ? v / 100 : v
      })],
    })),
    totals: null,
    meta: { currency: chart.currency, notes: [], drill: { down: [], rows: false } },
  }
}

/** The chart's figures as a table: its labels, then a column for each series (its CSV and the table under it). */
export function chartTable(chart) {
  return {
    title: chart.title,
    columns: [
      { label: chart.label || 'Label', format: chart.labels.every(l => YMD.test(l)) ? 'date' : 'text' },
      ...chart.series.map(s => ({ label: s.label, format: s.format, ...(s.format === 'number' ? { decimals: s.decimals } : {}) })),
    ],
    rows: chart.labels.map((l, j) => [l, ...chart.series.map(s => s.values[j])]),
    note: chart.note, currency: chart.currency, cut: 0,
  }
}

/** A download's file name from its title: small letters and dashes, else the fallback. */
export function fileStem(title, fallback = 'pepper') {
  const s = String(title ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '')
  return s || fallback
}
