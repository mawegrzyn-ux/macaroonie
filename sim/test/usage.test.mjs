// The stack's sampler summed up (docs/SIMULATOR.md 9.5 story 6): usage.csv
// as stack.sh run writes it (every 5 s: each API process, Redis, Postgres
// with its backends, the runner and the machine), each process's CPU (from
// its ticks) and memory, peak and mean, an API process past 512 MB flagged by
// name, a process that restarted or went away, and the run's own window.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { RSS_FLAG_MB, USAGE_COLUMNS, parseUsage, usageOf, usageSummary } from '../lib/report.mjs'
import { loadNotes } from '../lib/load.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const T0 = 1797611486000
const MB = 1024
// Five samples 5 s apart. hz 100: 50 ticks in 5 s is 10% of one core.
// api-3155 grows past 512 MB; api-3156 restarts at the fourth sample (new
// pid, ticks start again); api-3157 is last seen at the second sample.
const rowsAt = (i, extra = []) => [
  `${T0 + i * 5000},api-3155,101,1,${1000 + i * 50},100,${[300, 420, 530, 610, 500][i] * MB}`,
  `${T0 + i * 5000},api-3156,102,1,${2000 + i * 100},100,${290 * MB}`,
  `${T0 + i * 5000},redis,103,1,${10 + i},100,${11 * MB}`,
  `${T0 + i * 5000},postgres,104,${12 + i},${500 + i * 200},100,${(1000 + i * 100) * MB}`,
  `${T0 + i * 5000},runner,105,1,${i * 25},100,${120 * MB}`,
  `${T0 + i * 5000},machine,0,4,${900000 + i * 1000},100,${2000 * MB}`,
  ...extra,
]
const csv = [
  USAGE_COLUMNS.join(','),
  ...rowsAt(0, [`${T0},api-3157,106,1,700,100,${280 * MB}`]),
  ...rowsAt(1, [`${T0 + 5000},api-3157,106,1,730,100,${282 * MB}`]),
  ...rowsAt(2),
  ...rowsAt(3).map(r => r.replace(',api-3156,102,1,2300,', ',api-3156,202,1,40,')),
  ...rowsAt(4).map(r => r.replace(',api-3156,102,1,2400,', ',api-3156,202,1,90,')),
  'not,a,row',
  '',
].join('\n')

test('usage.csv: its columns, and rows that are not samples are left out', () => {
  assert.deepEqual(USAGE_COLUMNS, ['at_ms', 'process', 'pid', 'pids', 'cpu_ticks', 'hz', 'rss_kb'])
  const rows = parseUsage(csv)
  assert.equal(rows.length, 5 * 6 + 2)
  assert.deepEqual(rows[0], { at_ms: T0, process: 'api-3155', pid: 101, pids: 1, cpu_ticks: 1000, hz: 100, rss_kb: 300 * MB })
  assert.deepEqual(parseUsage(''), [])
  assert.deepEqual(parseUsage('at_ms,process,pid,pids,cpu_ticks,hz,rss_kb\n1,api-1,x,1,1,100,1'), [], 'a number that is not one')
})

test('the summary: CPU peak and mean from ticks, memory peak and mean, per process', () => {
  const u = usageSummary(parseUsage(csv))
  assert.equal(u.sampled, true)
  assert.equal(u.samples, 5)
  assert.equal(u.interval_s, 5)
  assert.equal(u.from, new Date(T0).toISOString())
  assert.equal(u.to, new Date(T0 + 20000).toISOString())
  const a = u.processes['api-3155']
  assert.deepEqual([a.samples, a.pid, a.cpu_peak, a.cpu_mean], [5, 101, 10, 10])
  assert.deepEqual([a.rss_peak, a.rss_mean], [610, 472])
  assert.equal(u.processes.redis.cpu_peak, 0.2)
  assert.equal(u.processes.runner.cpu_mean, 5)
  const pg = u.processes.postgres
  assert.deepEqual([pg.pids_max, pg.cpu_peak, pg.rss_peak], [16, 40, 1400], 'Postgres with its backends, summed')
  assert.equal(u.processes.machine, undefined, 'the machine is its own line')
  assert.deepEqual(u.machine, { cores: 4, cpu_peak: 200, cpu_mean: 200, rss_peak: 2000, rss_mean: 2000 })
  // Every process but the machine together, at the busiest sample (the fourth).
  assert.equal(u.total_rss_peak, 610 + 290 + 11 + 1300 + 120)
})

test('an API process past 512 MB is flagged by name; others are not', () => {
  const u = usageSummary(parseUsage(csv))
  assert.equal(RSS_FLAG_MB, 512)
  assert.deepEqual(u.over_512mb, ['api-3155'])
  assert.equal(u.rss_flag_mb, 512)
  assert.equal(u.processes['api-3155'].over_512mb, true)
  assert.equal(u.processes['api-3156'].over_512mb, false)
  assert.equal(u.processes.postgres.over_512mb, undefined, 'only API processes: PM2 restarts those')
  const notes = loadNotes({ usage: u })
  assert.match(notes[0], /^usage \(peaks\): api-3155 610 MB, cpu 10%;/)
  assert.match(notes[0], /past 512 MB: api-3155 \(PM2 would restart it on the server\)$/)
  const calm = usageSummary(parseUsage(csv).filter(r => !(r.process === 'api-3155' && r.rss_kb > 512 * MB)))
  assert.deepEqual(calm.over_512mb, [])
  assert.match(loadNotes({ usage: calm })[0], /no API process past 512 MB$/)
})

test('a restarted process: CPU only across samples of the same pid; one gone is marked', () => {
  const u = usageSummary(parseUsage(csv))
  const b = u.processes['api-3156']
  assert.equal(b.restarted, true)
  assert.equal(b.pid, 202)
  assert.equal(b.cpu_peak, 20, 'not the drop from 2200 to 40 ticks')
  assert.equal(b.cpu_mean, 16.7, '2.5 s busy over the 15 s of same-pid pairs')
  const c = u.processes['api-3157']
  assert.equal(c.gone, true)
  assert.equal(c.samples, 2)
  assert.equal(u.processes['api-3155'].gone, undefined)
})

test('the run\'s window: samples outside it are left out', () => {
  const u = usageSummary(parseUsage(csv), { from: T0 + 5000, to: T0 + 15000 })
  assert.equal(u.samples, 3)
  assert.equal(u.processes['api-3155'].rss_peak, 610)
  assert.equal(u.processes['api-3155'].samples, 3)
  assert.equal(u.processes['api-3157'].samples, 1)
  assert.equal(u.processes['api-3157'].cpu_peak, null, 'one sample has no CPU')
})

test('usageOf: off a stack, an unreadable file, a file with nothing in the run', () => {
  assert.deepEqual(usageOf(null), { sampled: false, why: 'not run under stack.sh run: the sampler is the stack\'s' })
  const runs = path.join(here, '..', '.runs')
  fs.mkdirSync(runs, { recursive: true })
  const dir = fs.mkdtempSync(path.join(runs, 'test-usage-'))
  try {
    const missing = usageOf(path.join(dir, 'none.csv'))
    assert.equal(missing.sampled, false)
    assert.match(missing.why, /could not read .*ENOENT/)
    const file = path.join(dir, 'usage.csv')
    fs.writeFileSync(file, csv)
    const before = usageOf(file, { to: T0 - 1 })
    assert.equal(before.sampled, false)
    assert.match(before.why, /^no sample in .* during the run$/)
    const u = usageOf(file, { from: T0, to: T0 + 20000 })
    assert.equal(u.sampled, true)
    assert.equal(u.file, file)
    assert.deepEqual(u.over_512mb, ['api-3155'])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
