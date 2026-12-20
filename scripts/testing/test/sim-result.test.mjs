// The simulator's result line (scripts/testing/sim-result.mjs) and the
// API's reader of it (api/src/testing/resultLine.js): what sim.yml prints is
// what the Testing page reads.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { simResult, resultLine, readReports, scenarioOf, MAX_BYTES } from '../sim-result.mjs'
import { readResult, findResultLine, findResultLines } from '../../../api/src/testing/resultLine.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const recorded = JSON.parse(fs.readFileSync(path.join(ROOT, 'sim/test/support/recorded-friday-small.json'), 'utf8'))

function failedReport() {
  return {
    run_id: 'r-2', ok: false, exit_code: 1, seed: 7, scenario: 'chain-small',
    checks: [{ id: 'A1', name: 'Set-up', ok: true, mismatches: 0 }, { id: 'C2', name: 'Group figures', ok: false, mismatches: 9 }],
    failed: ['C2 at v03'],
    mismatches: Array.from({ length: 9 }, (_, i) => ({ check: 'C2', what: 'net sales ' + i, expected: 100, actual: 99, venue: 'v03', ids: ['x'] })),
    mismatches_more: 40,
    timings: { set_up_ms: 1200, service_ms: 120000, total_ms: 130000 },
    load: { all: { p95: 91.24 } },
  }
}

test('a passing report becomes a scenario with its checks, and the reader says it passed', () => {
  const r = simResult([{ name: 's1-small', report: { ...recorded, ok: true, exit_code: 0, timings: { total_ms: 125000 } } }])
  assert.equal(r.kind, 'sim')
  assert.equal(r.scenarios.length, 1)
  const s = r.scenarios[0]
  assert.equal(s.ok, true)
  assert.ok(s.checks.length >= 9)
  assert.ok(s.checks.every(c => c.ok))
  assert.equal(s.p95_ms, 89.1)
  const read = readResult('2026-12-19T05:30:00.1234567Z ' + resultLine(r) + '\n', 'sim')
  assert.equal(read.error, undefined)
  assert.equal(read.line, '1 scenario: 1 passed')
})

test('a failed scenario keeps its first five mismatches and counts the rest', () => {
  const s = scenarioOf('chain-small', failedReport())
  assert.equal(s.ok, false)
  assert.equal(s.mismatches.length, 5)
  assert.equal(s.mismatches_total, 49)
  assert.deepEqual(s.failed, ['C2 at v03'])
  assert.equal(s.mismatches[0].venue, 'v03')
  assert.equal(s.mismatches[0].expected, '100')
  assert.equal('ids' in s.mismatches[0], false)
  assert.deepEqual(s.timings, { set_up_ms: 1200, service_ms: 120000, total_ms: 130000 })
  const read = readResult(resultLine(simResult([{ name: 's1-small', report: recorded }, { name: 'chain-small', report: failedReport() }])), 'sim')
  assert.match(read.line, /^2 scenarios: 1 passed, 1 failed: chain-small \(C2 at v03\)$/)
})

test('a run that could not start, and no reports at all, still print a line', () => {
  const r = simResult([{ name: 's1-small', report: { ok: false, exit_code: 2, error: 'the API did not answer' } }, { name: 'chain-small', report: null }])
  assert.equal(r.scenarios[0].error, 'the API did not answer')
  assert.match(r.scenarios[1].error, /no report/)
  assert.match(readResult(resultLine(r), 'sim').line, /0 passed, 2 failed: chain-small \(could not run\); s1-small \(could not run\)|0 passed, 2 failed: s1-small \(could not run\); chain-small \(could not run\)/)
  const none = simResult([])
  assert.match(none.error, /No scenario wrote a report/)
  assert.equal(readResult(resultLine(none), 'sim').line, none.error)
})

test('the line stays under 64 KB however long the report', () => {
  const big = failedReport()
  big.checks = Array.from({ length: 3000 }, (_, i) => ({ id: 'X' + i, name: 'check ' + 'n'.repeat(70), ok: i % 2 === 0, mismatches: 1 }))
  const line = resultLine(simResult([{ name: 'a', report: big }, { name: 'b', report: big }]))
  assert.ok(Buffer.byteLength(line) <= MAX_BYTES, 'line is ' + Buffer.byteLength(line))
  assert.equal(readResult(line, 'sim').error, undefined)
})

test('the command line reads report files, skips an unexpanded glob and always exits 0', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sim-result-'))
  try {
    fs.writeFileSync(path.join(dir, 's1-small.json'), JSON.stringify({ ...recorded, ok: true }))
    fs.writeFileSync(path.join(dir, 'chain-small.json'), '{ not json')
    const script = path.join(ROOT, 'scripts/testing/sim-result.mjs')
    const out = execFileSync(process.execPath, [script, path.join(dir, 's1-small.json'), path.join(dir, 'chain-small.json')], { encoding: 'utf8' })
    const read = readResult(out, 'sim')
    assert.equal(read.result.scenarios.length, 2)
    assert.equal(read.result.scenarios.find(s => s.name === 's1-small').ok, true)
    assert.match(read.result.scenarios.find(s => s.name === 'chain-small').error, /no report/)
    const empty = execFileSync(process.execPath, [script, path.join(dir, 'none', '*.json')], { encoding: 'utf8' })
    assert.match(readResult(empty, 'sim').line, /No scenario wrote a report/)
    assert.deepEqual(readReports([path.join(dir, '*.json')]), [])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('the reader keeps the last line, refuses a long or strange one, and ignores the marker mid-line', () => {
  const good = resultLine(simResult([{ name: 's1-small', report: recorded }]))
  const older = resultLine(simResult([]))
  assert.equal(readResult(older + '\n' + good + '\nPost job cleanup.\n', 'sim').line, '1 scenario: 1 passed')
  assert.match(readResult('echo "TESTPLAT-RESULT {}"\n', 'sim').error, /No result line/)
  assert.match(readResult('TESTPLAT-RESULT ' + 'x'.repeat(70_000), 'sim').error, /64 KB/)
  assert.match(readResult('TESTPLAT-RESULT {not json', 'sim').error, /not JSON/)
  assert.match(readResult('TESTPLAT-RESULT {"kind":"tests","files":[]}', 'sim').error, /shape/)
  assert.match(readResult('TESTPLAT-RESULT {"kind":"sim","scenarios":[{"ok":true}]}', 'sim').error, /shape/)
  assert.match(readResult(good, 'nothing').error, /no result line/)
  assert.equal(findResultLine('a\nb').error, 'No result line in the log.')
  // Strings are cut and control characters dropped; unknown fields go.
  const odd = { kind: 'sim', v: 1, extra: 'x', scenarios: [{ name: 'n\u0007ame', ok: true, failed: ['y'.repeat(900)], timings: { 'Bad key': 1, ok_ms: '12.34' }, html: '<b>' }] }
  const r = readResult('TESTPLAT-RESULT ' + JSON.stringify(odd), 'sim').result
  assert.equal(r.scenarios[0].name, 'n ame')
  assert.equal(r.scenarios[0].failed[0].length, 200)
  assert.deepEqual(r.scenarios[0].timings, { ok_ms: 12.3 })
  assert.equal('html' in r.scenarios[0], false)
  assert.equal('extra' in r, false)
})

test('a long line of spaces after the mark is read in one pass, not by backtracking', () => {
  const spaces = ' '.repeat(120_000)
  const good = resultLine(simResult([{ name: 's1-small', report: recorded }]))
  const began = performance.now()
  const bad = '2026-12-19T05:20:00.1234567Z TESTPLAT-RESULT ' + spaces + 'x\n'
  const many = findResultLines(bad.repeat(20) + 'TESTPLAT-CHECK ' + spaces + '{}\n')
  assert.deepEqual([many.lines.length, many.tooLong], [0, 20])
  const r = readResult(bad + 'TESTPLAT-CHECK ' + spaces + '{}\n' + good + ' '.repeat(50_000) + '\n', 'sim')
  assert.equal(r.line, '1 scenario: 1 passed', 'trailing spaces are trimmed off the last line')
  assert.match(findResultLine('TESTPLAT-RESULT ' + spaces + spaces + 'x').error, /64 KB/)
  assert.ok(performance.now() - began < 1_000, 'read in well under a second')
})
