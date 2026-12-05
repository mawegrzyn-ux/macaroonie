import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ArtifactError, toNumber, normaliseTable, tableCell, tableCsv, normaliseChart, chartResult, chartTable, fileStem, dateBucket, isDay,
  TABLE_MAX_ROWS, TABLE_MAX_COLUMNS, CHART_MAX_POINTS,
} from '../chatArtifacts.js'
import { chartModel, renderChart } from '../reports/chart.js'

test('figures read from what the model sent', () => {
  assert.equal(toNumber(12.5), 12.5)
  assert.equal(toNumber('£1,204.50'), 1204.5)
  assert.equal(toNumber('4.7%'), 4.7)
  assert.equal(toNumber('(12)'), -12)
  assert.equal(toNumber('−3'), -3)
  assert.equal(toNumber('twelve'), null)
  assert.equal(toNumber(''), null)
  assert.equal(toNumber(Infinity), null)
})

test('a table: columns, rows cut to size, figures kept as numbers', () => {
  const t = normaliseTable({
    title: '  Sales   by venue ', note: 'Last week',
    columns: [{ label: 'Venue' }, { label: 'Net', format: 'money' }, { label: 'Growth', format: 'percent' }, 'Covers', { label: 'Open', format: 'text' }],
    rows: [['Soho', '£1,204.50', '4.7%', 120, true], ['Leeds', 980, -2.25, '98.5', false], ['x']],
  }, { currency: 'EUR' })
  assert.equal(t.title, 'Sales by venue')
  assert.deepEqual(t.columns.map(c => c.format), ['text', 'money', 'percent', 'text', 'text'])
  assert.deepEqual(t.rows[0], ['Soho', 1204.5, 4.7, '120', 'Yes'])
  assert.deepEqual(t.rows[2], ['x', null, null, null, null], 'short rows are filled with empty cells')
  assert.equal(t.currency, 'EUR')
  assert.equal(tableCell(1204.5, t.columns[1], 'GBP'), '£1,204.50')
  assert.equal(tableCell(4.7, t.columns[2]), '4.7%')
  assert.equal(tableCell(null, t.columns[2]), '')

  const many = normaliseTable({ columns: ['n'], rows: Array.from({ length: TABLE_MAX_ROWS + 5 }, (_, i) => [i]) })
  assert.equal(many.rows.length, TABLE_MAX_ROWS)
  assert.equal(many.cut, 5)
  const numbers = normaliseTable({ columns: [{ label: 'n', format: 'number' }], rows: [[1], [2.25]] })
  assert.equal(numbers.columns[0].decimals, 2)

  assert.throws(() => normaliseTable({ columns: [], rows: [[1]] }), ArtifactError)
  assert.throws(() => normaliseTable({ columns: ['a'], rows: [] }), ArtifactError)
  assert.throws(() => normaliseTable({ columns: Array.from({ length: TABLE_MAX_COLUMNS + 1 }, (_, i) => 'c' + i), rows: [[1]] }), /12 columns at most/)
})

test('a table as CSV: quoted where it must be, no formulas, figures plain', () => {
  const t = normaliseTable({
    columns: [{ label: 'Name' }, { label: 'Net', format: 'money' }, { label: 'Rate', format: 'percent' }],
    rows: [['=HYPERLINK("http://x")', 10, 4.5], ['Soho, "W1"\nnew line', null, -1], ['-5 dishes', 3, 0], ['@home', 1, 1]],
  })
  assert.equal(tableCsv(t), [
    'Name,Net (GBP),Rate (%)',
    '"\'=HYPERLINK(""http://x"")",10,4.5',
    '"Soho, ""W1"" new line",,-1',
    "'-5 dishes,3,0",
    "'@home,1,1",
    '',
  ].join('\r\n'))
})

test('a chart: checked, and drawn by the reports\' chart', () => {
  const bar = normaliseChart({ kind: 'bar', title: 'Sales', labels: ['Mon', 'Tue', 3], series: [{ label: 'Net', values: [300, '400', null], format: 'money' }, { label: 'Margin', values: [4.5, 5, 6], format: 'percent' }] }, { currency: 'GBP' })
  assert.deepEqual(bar.labels, ['Mon', 'Tue', '3'])
  assert.deepEqual(bar.series[0].values, [300, 400, null])
  const r = chartResult(bar)
  assert.deepEqual(r.spec.view, { kind: 'bar', y: ['s0', 's1'] })
  assert.deepEqual(r.rows[0].cells, ['Mon', 300, 0.045], 'a percentage is a fraction in a report result')
  assert.deepEqual(r.columns.map(c => c.type), ['text', 'money', 'percent'])
  const drawn = renderChart(r, { width: 600 })
  assert.equal(drawn.ok, true)
  assert.match(drawn.svg, /^<svg/)

  const combo = normaliseChart({ kind: 'combo', labels: ['2026-11-30', '2026-12-01'], series: [{ label: 'Covers', values: [1, 2] }, { label: 'Spend', values: [3, 4], format: 'money' }, { label: 'Rate', values: [5, 6], format: 'percent' }], line: 0 })
  const cr = chartResult(combo)
  assert.deepEqual(cr.spec.view, { kind: 'combo', y: ['s1', 's2'], line: 's0' })
  assert.equal(cr.columns[0].type, 'date', 'dates along the bottom')
  assert.equal(chartModel(cr).ok, true)

  const pie = normaliseChart({ kind: 'pie', labels: ['Food', 'Drink'], series: [{ label: 'Sales', values: [70, 30] }] })
  assert.equal(chartResult(pie).spec.view.kind, 'parts')
  assert.equal(renderChart(chartResult(pie), { width: 400 }).ok, true)

  const stacked = normaliseChart({ kind: 'line', stacked: true, sideways: true, labels: ['a'], series: [{ label: 'x', values: [1] }] })
  assert.equal(stacked.stacked, false, 'only bars and areas stack')
  assert.equal(stacked.sideways, false, 'only bars go sideways')

  const long = normaliseChart({ kind: 'line', labels: Array.from({ length: CHART_MAX_POINTS + 3 }, (_, i) => 'd' + i), series: [{ label: 'x', values: [1] }] })
  assert.equal(long.cut, 3)

  assert.throws(() => normaliseChart({ kind: 'pie', labels: ['a'], series: [{ label: 'x', values: [1] }, { label: 'y', values: [2] }] }), /one series/)
  assert.throws(() => normaliseChart({ kind: 'pie', labels: ['a', 'b'], series: [{ label: 'x', values: [1, -2] }] }), /below zero/)
  assert.throws(() => normaliseChart({ kind: 'combo', labels: ['a'], series: [{ label: 'x', values: [1] }] }), /two series/)
  assert.throws(() => normaliseChart({ kind: 'bar', labels: ['a'], series: [{ label: 'x', values: [null] }] }), /no figures/)
  assert.throws(() => normaliseChart({ kind: 'bar', labels: [], series: [{ label: 'x', values: [1] }] }), ArtifactError)
})

test('a chart\'s figures as a table, and a download\'s name', () => {
  const c = normaliseChart({ kind: 'bar', title: 'Sales', label: 'Day', labels: ['Mon'], series: [{ label: 'Net', values: [3], format: 'money' }] })
  const t = chartTable(c)
  assert.deepEqual(t.columns.map(x => x.label), ['Day', 'Net'])
  assert.deepEqual(t.rows, [['Mon', 3]])
  assert.match(tableCsv(t), /^Day,Net \(GBP\)\r\nMon,3\r\n$/)
  assert.equal(fileStem('Sales by venue: week 48!'), 'sales-by-venue-week-48')
  assert.equal(fileStem('', 'chart'), 'chart')
  assert.equal(fileStem('Crème brûlée'), 'creme-brulee')
})

test('dates along a chart step by month, week or day; uneven dates are words', () => {
  const months = ['2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01', '2026-05-01', '2026-06-01']
  assert.equal(dateBucket(months), 'month')
  const line = normaliseChart({ kind: 'line', labels: months, series: [{ label: 'Covers', values: [1, 2, 3, 4, 5, 6] }] })
  const m = chartModel(chartResult(line))
  assert.equal(m.ok, true)
  assert.equal(m.cats.length, 6, 'six months, not every day between them')
  assert.deepEqual(m.cats.map(c => c.short), ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'])
  // A missing month is a gap, still one slot a month.
  assert.equal(chartModel(chartResult(normaliseChart({ kind: 'bar', labels: ['2026-01-01', '2026-03-01'], series: [{ label: 'x', values: [1, 2] }] }))).cats.length, 3)
  assert.equal(dateBucket(['2026-11-02', '2026-11-09', '2026-11-16']), 'week')
  assert.equal(dateBucket(['2026-01-01', '2026-04-01', '2026-07-01']), 'quarter')
  assert.equal(dateBucket(['2025-01-01', '2026-01-01']), 'year')
  assert.equal(dateBucket(['2026-11-30', '2026-12-01', '2026-12-02']), 'day')
  // Three days spread over two months: not a mostly empty timeline.
  const uneven = ['2026-01-15', '2026-02-03', '2026-03-20']
  assert.equal(dateBucket(uneven), null)
  const u = chartModel(chartResult(normaliseChart({ kind: 'line', labels: uneven, series: [{ label: 'x', values: [1, 2, 3] }] })))
  assert.equal(u.cats.length, 3)
  assert.deepEqual(u.cats.map(c => c.label), ['15 Jan', '3 Feb', '20 Mar'])
  // Not a day at all.
  assert.equal(isDay('2026-13-45'), false)
  assert.equal(isDay('2026-02-29'), false)
  assert.equal(isDay('2028-02-29'), true)
  assert.equal(tableCell('2026-13-45', { format: 'date' }), '2026-13-45')
})
