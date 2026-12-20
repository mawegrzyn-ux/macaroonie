// The CI test steps' reporter and result line (scripts/testing/jsonl-reporter.mjs,
// scripts/testing/tests-result.mjs) and the API's reader of them
// (api/src/testing/resultLine.js): fixture test files run with the reporter
// beside spec, exactly as a ci.yml step runs them, then read back as the
// Testing page reads a job's log. Also the Windows installers' check lines.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { readLines, testsResult, resultLine, firstLines, MAX_BYTES, readArgs, momentFrom } from '../tests-result.mjs'
import { readJobResults, readResult, combineResults, shellOf, countsLine, KINDS } from '../../../api/src/testing/resultLine.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPORTER = path.join(HERE, '../jsonl-reporter.mjs')
const RESULT = path.join(HERE, '../tests-result.mjs')
const stamp = '2026-12-19T05:30:00.1234567Z '

const FIXTURES = {
  'fx/a.test.mjs': `import { test, describe, it } from 'node:test'
import assert from 'node:assert/strict'
test('passes', () => {})
test('fails', () => { assert.equal(1, 2) })
test('skipped', { skip: 'not on this machine' }, () => {})
test('to do', { todo: true }, () => {})
test('to do that fails', { todo: 'later' }, () => { throw new Error('not yet') })
for (const n of [1, 2, 3]) test('loop ' + n, () => { assert.ok(n !== 2, 'two is out') })
describe('group A', () => {
  it('inner pass', () => {})
  describe('inner', () => { it('deep fail', () => { throw new Error('deep') }) })
})
test('with subtests', async t => {
  await t.test('sub ok', () => {})
  await t.test('sub bad', () => { throw new Error('sub broke') })
})
`,
  'fx/b.test.mjs': `import { test } from 'node:test'
throw new Error('boom at load')
test('never runs', () => {})
`,
  'fx/c.test.mjs': `import { describe, it, before } from 'node:test'
describe('needs a database', () => {
  before(() => { throw new Error('no database here') })
  it('c1', () => {})
  it('c2', () => {})
})
`,
}

// A teardown that fails after its file's tests passed, a repeated name, and a skipped describe.
const MORE = {
  'fx/d.test.mjs': `import { test, after, describe, it } from 'node:test'
test('same', () => {})
test('same', () => { throw new Error('the second') })
after(() => { throw new Error('teardown broke') })
describe.skip('later', () => {
  it('l1', () => {})
  it('l2', () => {})
})
`,
}

/** Runs the fixtures as a CI step does: spec to stdout, the reporter to a file. */
function runFixtures(fixtures = FIXTURES) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'testplat-'))
  for (const [f, src] of Object.entries(fixtures)) {
    fs.mkdirSync(path.join(dir, path.dirname(f)), { recursive: true })
    fs.writeFileSync(path.join(dir, f), src)
  }
  const out = path.join(dir, 'tests.jsonl')
  const env = { ...process.env, TESTPLAT_ROOT: dir }
  delete env.NODE_TEST_CONTEXT // run as a step does, not as a subtest of this run
  const r = spawnSync(process.execPath, ['--test', '--test-concurrency=1',
    '--test-reporter=spec', '--test-reporter-destination=stdout',
    '--test-reporter=' + REPORTER, '--test-reporter-destination=' + out,
    ...Object.keys(fixtures)], { cwd: dir, env, encoding: 'utf8' })
  return { dir, out, status: r.status, stdout: r.stdout }
}

test('the reporter runs beside spec: the log is unchanged, the step fails as before, and each test names its file', () => {
  const { dir, out, status, stdout } = runFixtures()
  try {
    assert.equal(status, 1, 'a failing test still fails the step')
    assert.match(stdout, /✖ fails/)
    assert.match(stdout, /ℹ tests \d+/)
    assert.doesNotMatch(stdout, /"t":"pass"/, 'the reporter writes only to its own file')
    const lines = readLines(fs.readFileSync(out, 'utf8'))
    assert.ok(lines.length > 10)
    assert.deepEqual([...new Set(lines.map(l => l.file))].sort(), ['fx/a.test.mjs', 'fx/b.test.mjs', 'fx/c.test.mjs'])
    const fails = lines.find(l => l.name === 'fails')
    assert.equal(fails.t, 'fail')
    assert.equal(fails.line, 4)
    assert.equal(fails.at, 4, 'the line the error came from')
    assert.match(fails.error, /^AssertionError: Expected values to be strictly equal/)
    assert.equal(lines.find(l => l.name === 'skipped').skip, 'not on this machine')
    assert.equal(lines.find(l => l.name === 'group A').type, 'suite')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('the step result: pass, fail, skip, todo, a loop, nested describe, subtests, a hook and a file that throws at load', () => {
  const { dir, out } = runFixtures()
  try {
    const r = testsResult(readLines(fs.readFileSync(out, 'utf8')), { step: 'shared', root: dir })
    // a: passes, loop 1, loop 3, inner pass; fails, loop 2, deep fail, with subtests;
    // skipped; to do, to do that fails (never a failure). c: c1, c2 failed in its hook.
    assert.deepEqual(r.counts, { tests: 13, passed: 4, failed: 6, skipped: 1, todo: 2, files: 3, files_failed: 1 })
    const byFile = Object.fromEntries(r.files.map(f => [f.f, f]))
    assert.deepEqual([byFile['fx/a.test.mjs'].p, byFile['fx/a.test.mjs'].x, byFile['fx/a.test.mjs'].k, byFile['fx/a.test.mjs'].t, byFile['fx/a.test.mjs'].l], [4, 4, 1, 2, 11], 'as many reported as the lister lists')
    assert.equal(byFile['fx/b.test.mjs'].e, 1)
    assert.equal(byFile['fx/c.test.mjs'].l, 2)
    const f = n => r.failures.find(x => x.n === n)
    assert.equal(f('fails').k, 'test')
    assert.equal(f('loop 2').e.split('\n')[0], 'AssertionError: two is out')
    assert.equal(f('deep fail').path, 'group A > inner > deep fail')
    assert.equal(f('with subtests').e, 'sub bad: sub broke', 'the first failing subtest, with its error')
    assert.equal(f('fx/b.test.mjs').k, 'file')
    assert.equal(f('fx/b.test.mjs').e, 'Error: boom at load')
    assert.equal(f('fx/b.test.mjs').at, 2)
    // A describe's before() hook failed: its tests were cancelled, and each carries the hook's own error.
    assert.deepEqual([f('c1').k, f('c1').e, f('c1').at, f('c2').k], ['hook', 'no database here', 3, 'hook'])
    assert.ok(!r.failures.some(x => x.n === 'needs a database'), 'the describe is not listed again')
    assert.ok(!r.failures.some(x => x.n === 'to do that fails'), 'a todo is never a failure')
    assert.deepEqual(r.skips.map(s => [s.n, s.k, s.r || null]), [['skipped', 'skipped', 'not on this machine'], ['to do', 'todo', null], ['to do that fails', 'todo', 'later']])

    // What the Testing page reads from the job's log, timestamps and all.
    const log = ['some spec output', ...resultLine(r).split('\n')].map(l => stamp + l).join('\n')
    const read = readJobResults(log, 'tests')
    assert.equal(read.error, undefined)
    const run = combineResults('tests', [{ job: 'Shared unit tests', ...read }, { job: 'API tests (part 1 of 4)', error: 'No result line in the log.' }])
    assert.equal(run.line, '4 passed, 6 failed, 3 skipped, 1 file failed outside its tests; no results from API tests (part 1 of 4)')
    assert.equal(run.result.failures.length, 7)
    assert.ok(run.result.failures.every(x => x.step === 'shared'))
    assert.equal(run.result.short.length, 0, 'no file is short of the list')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a teardown after passing tests fails the file only; a repeated name keeps its line; a skipped describe counts its tests', () => {
  const { dir, out } = runFixtures(MORE)
  try {
    const events = readLines(fs.readFileSync(out, 'utf8'))
    const teardown = events.find(e => e.fileLevel)
    assert.equal(teardown.t, 'fail', 'Node names the teardown\'s failure after the file\'s whole path')
    const r = testsResult(events, { step: 'shared', root: dir })
    const d = r.files[0]
    assert.deepEqual([d.f, d.p, d.x, d.k, d.e, d.l, d.c], ['fx/d.test.mjs', 1, 1, 2, 1, 4, undefined])
    assert.deepEqual(r.failures.map(f => [f.n, f.k, f.at, f.d ?? null]), [['same', 'test', 3, 3], ['fx/d.test.mjs', 'file', 4, null]])
    assert.match(r.failures[1].e, /teardown broke/)
    assert.deepEqual(r.skips.map(x => [x.n, x.path, x.k, x.d]), [['l1', 'later > l1', 'skipped', 6], ['l2', 'later > l2', 'skipped', 7]], 'Node reports the describe alone: its tests are the lister\'s inside it')
    assert.deepEqual(r.counts, { tests: 4, passed: 1, failed: 1, skipped: 2, todo: 0, files: 1, files_failed: 1 })
    // Read back as the Testing page does: the same rows, nothing marked incomplete.
    const back = readJobResults(stamp + resultLine(r), 'tests').results[0]
    assert.equal(back.files[0].c, 0)
    assert.deepEqual(back.failures.map(f => [f.n, f.d ?? null]), [['same', 3], ['fx/d.test.mjs', null]])
    assert.deepEqual(back.skips.map(x => [x.n, x.d, x.m]), [['l1', 6, 1], ['l2', 7, 1]], 'a row stands for one test unless it says more')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('the result line is printed by the script after the step, and says so when the reporter wrote nothing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'testplat-'))
  try {
    const none = spawnSync(process.execPath, [RESULT, '--step', 'api-2', path.join(dir, 'missing.jsonl')], { encoding: 'utf8', env: { ...process.env, GITHUB_SHA: 'a'.repeat(40) } })
    assert.equal(none.status, 0, 'the line never changes the step\'s exit code')
    const read = readJobResults(none.stdout, 'tests')
    assert.equal(read.results[0].sha, 'a'.repeat(40))
    assert.match(read.results[0].error, /reporter wrote nothing/)
    const bad = spawnSync(process.execPath, [RESULT, '--step', 'Not A Label', path.join(dir, 'missing.jsonl')], { encoding: 'utf8' })
    assert.equal(bad.status, 0)
    assert.match(bad.stdout, /TESTPLAT-RESULT .*--step <label> is needed/)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('the line stays under 64 KB: errors shortened, then skips and failures dropped, with the totals kept', () => {
  const files = Array.from({ length: 1500 }, (_, i) => ({ f: 'api/test/file-' + i + '.test.mjs', s: 'api', p: 10, x: 1, k: 0, t: 0, l: 11, ms: 1234 }))
  const failures = Array.from({ length: 100 }, (_, i) => ({ f: files[i].f, n: 'test number ' + i + ' '.repeat(20), k: 'test', at: 10, e: 'Error: ' + 'x'.repeat(3000) }))
  const skips = Array.from({ length: 50 }, (_, i) => ({ f: files[i].f, n: 'skip ' + i, k: 'skipped', r: 'why '.repeat(25) }))
  const r = { kind: 'tests', v: 1, step: 'api-1', sha: null, counts: { tests: 16500, passed: 15000, failed: 1500, skipped: 0, todo: 0, files: 1500, files_failed: 0 }, ms: 9, files, failures, failures_total: 1500, skips, skips_total: 50 }
  const line = resultLine(r)
  assert.ok(Buffer.byteLength(line, 'utf8') <= MAX_BYTES)
  const back = readJobResults(stamp + line, 'tests').results[0]
  assert.equal(back.cut, true)
  assert.equal(back.failures_total, 1500)
  assert.ok(back.failures.length >= 10)
  assert.ok(back.failures.every(f => f.e.length <= 200))
  // A file whose failure rows were dropped says its rows are incomplete.
  const sent = JSON.parse(line.slice('TESTPLAT-RESULT '.length))
  const kept = new Set(sent.failures.map(f => f.f))
  const keptSkip = new Set(sent.skips.map(x => x.f))
  const dropped = new Set([...failures.filter(f => !kept.has(f.f)), ...skips.filter(x => !keptSkip.has(x.f))].map(x => x.f))
  assert.ok(dropped.size > 0)
  assert.ok(sent.files.every(f => !!f.c === dropped.has(f.f)), 'marked exactly when one of its rows was dropped')
  assert.ok(back.files.filter(f => !kept.has(f.f)).every(f => f.c === 1), 'the reader marks every file short of its rows')
  assert.equal(firstLines('a\n\n\nb\nc', 3), 'a\n\nb', 'a run of blank lines folds to one')
})

test('a job with several steps gives one result each, and a step re-run in the same log keeps its last line', () => {
  const line = (step, passed, failed) => 'TESTPLAT-RESULT ' + JSON.stringify({ kind: 'tests', v: 1, step, counts: { tests: passed + failed, passed, failed, skipped: 0, todo: 0, files: 1, files_failed: 0 }, files: [{ f: 'hub/test/a.test.mjs', s: 'hub', p: passed, x: failed, k: 0, t: 0, l: passed + failed + 1 }], failures: [], skips: [] })
  const log = [line('shared', 10, 1), line('hub', 3, 0), line('shared', 11, 0)].map(l => stamp + l).join('\n')
  const read = readJobResults(log, 'tests')
  assert.deepEqual(read.results.map(r => [r.step, r.counts.passed]), [['shared', 11], ['hub', 3]])
  const run = combineResults('tests', [{ job: 'Shared unit tests', ...read }])
  assert.equal(run.line, '14 passed; 2 files\' results incomplete')
  assert.equal(countsLine({ passed: 1912, failed: 2, skipped: 1, todo: 2, files_failed: 0 }), '1,912 passed, 2 failed, 3 skipped')
})

test('the Windows installers\' checks: the script\'s result line, else its TESTPLAT-CHECK lines when it stopped', () => {
  // What install-test.ps1 prints (ConvertTo-Json -Compress), as GitHub logs it.
  const checks = [
    { step: '1. Install: the hub runs as the Windows service', text: 'the installer finished', ok: true, line: 99 },
    { step: '1. Install: the hub runs as the Windows service', text: 'it asked the cloud for a code', ok: false, line: 117 },
  ]
  const printed = checks.map(c => 'TESTPLAT-CHECK ' + JSON.stringify(c) + '\r')
  const ended = [...printed, '', 'TESTPLAT-RESULT ' + JSON.stringify({ kind: 'checks', v: 1, script: 'hub/test/windows/install-test.ps1', shell: 'powershell', checks })]
  const whole = readJobResults(ended.map(l => stamp + l).join('\n'), 'checks')
  assert.equal(whole.results[0].ended, true)
  assert.deepEqual([whole.results[0].passed, whole.results[0].failed], [1, 1])
  const stopped = readJobResults([...printed, 'Exception: the hub did not answer'].map(l => stamp + l).join('\n'), 'checks')
  assert.equal(stopped.results[0].ended, false)
  assert.equal(stopped.results[0].checks[1].line, 117)
  assert.equal(shellOf('Windows installer (pwsh)'), 'pwsh')
  const run = combineResults('checks', [{ job: 'Windows installer (powershell)', ...whole }, { job: 'Windows installer (pwsh)', ...stopped }])
  assert.equal(run.line, 'powershell: 1 of 2 passed (it asked the cloud for a code); pwsh: 1 of 2 passed (it asked the cloud for a code), stopped before its end')
  assert.equal(readJobResults(stamp + 'nothing here', 'checks').error, 'No result line in the log.')
  // A result line that can't be read (cut by the log, say): the check lines, as a script that ended.
  const cut = readJobResults([...printed, '', 'TESTPLAT-RESULT {"kind":"checks","v":1,"checks":[{"st'].map(l => stamp + l).join('\n'), 'checks')
  assert.equal(cut.results[0].ended, true)
  assert.deepEqual([cut.results[0].passed, cut.results[0].failed], [1, 1])
  assert.match(cut.results[0].error, /could not be read/)
  assert.equal(readJobResults(stamp + 'TESTPLAT-RESULT {"kind":"checks"', 'checks').error, 'The result line was not JSON.')
})

test('readResult words one result of every kind: one PowerShell\'s checks no longer throw', () => {
  const checks = [{ step: 'Install', text: 'the installer finished', ok: true, line: 9 }, { step: 'Install', text: 'it asked the cloud for a code', ok: false, line: 17 }]
  const line = 'TESTPLAT-RESULT ' + JSON.stringify({ kind: 'checks', v: 1, script: 'hub/test/windows/install-test.ps1', shell: 'pwsh', checks })
  const one = readResult(stamp + line, 'checks')
  assert.equal(one.error, undefined)
  assert.equal(one.line, 'pwsh: 1 of 2 passed (it asked the cloud for a code)')
  // Each kind's line takes what its reader gives, and the run's line what its combine makes.
  for (const [kind, k] of Object.entries(KINDS)) {
    assert.equal(typeof k.line, 'function', kind)
    if (k.combine) assert.equal(typeof k.runLine, 'function', kind + ' has a run line for its combined result')
  }
  const tests = 'TESTPLAT-RESULT ' + JSON.stringify({ kind: 'tests', v: 1, step: 'api-1', counts: { tests: 3, passed: 2, failed: 1, skipped: 0, todo: 0, files: 1, files_failed: 0 }, files: [], failures: [], skips: [] })
  assert.equal(readResult(stamp + tests, 'tests').line, '2 passed, 1 failed')
})

test('the fake-clock flags: all four or none, each in its pattern; the line carries the moment', () => {
  const ok = ['--step', 'clock-early-2', '--moment-id', 'early', '--moment-at', '2027-01-14 03:30:00', '--moment-label', '03:30', '--part', '2/4', 'out.jsonl']
  const { flags, file } = readArgs(ok)
  assert.equal(file, 'out.jsonl')
  assert.equal(flags.step, 'clock-early-2')
  assert.deepEqual(momentFrom(flags), { id: 'early', at: '2027-01-14 03:30:00', label: '03:30', part: 2, parts: 4 })
  assert.equal(momentFrom(readArgs(['--step', 'api-1', 'x']).flags), null, 'CI\'s steps name no moment')
  assert.throws(() => momentFrom({ 'moment-id': 'early' }), /needs all of/)
  assert.throws(() => momentFrom({ ...flags, 'moment-at': '2027-01-14T03:30:00Z' }), /--moment-at/)
  assert.throws(() => momentFrom({ ...flags, 'moment-at': '2027-02-31 25:00:00' }), /--moment-at/)
  assert.throws(() => momentFrom({ ...flags, 'moment-label': '$(rm -rf /)' }), /--moment-label/)
  assert.throws(() => momentFrom({ ...flags, part: '5/4' }), /--part/)
  assert.throws(() => momentFrom({ ...flags, 'moment-id': 'Early' }), /--moment-id/)

  const { dir, out } = runFixtures()
  try {
    const r = spawnSync(process.execPath, [RESULT, ...ok.slice(0, -1), out], { encoding: 'utf8' })
    assert.equal(r.status, 0)
    const read = readJobResults(r.stdout, 'clock')
    assert.equal(read.error, undefined)
    assert.deepEqual(read.results[0].moment, { id: 'early', at: '2027-01-14 03:30:00', label: '03:30', part: 2, parts: 4 })
    assert.equal(read.results[0].counts.failed, 6)
    assert.equal(readResult(r.stdout, 'clock').line, '03:30, part 2 of 4: 4 passed, 6 failed, 3 skipped, 1 file failed outside its tests')
    // A bad flag still prints a line, with the error, and never changes the step's exit code.
    const bad = spawnSync(process.execPath, [RESULT, ...ok.slice(0, -3), '--part', '9/4', out], { encoding: 'utf8' })
    assert.equal(bad.status, 0)
    assert.match(bad.stdout, /TESTPLAT-RESULT .*"error":"--part: <part>\/<parts>/)
    // CI's own lines (no moment) are not the sweep's.
    const ci = spawnSync(process.execPath, [RESULT, '--step', 'api-2', out], { encoding: 'utf8' })
    assert.match(readJobResults(ci.stdout, 'clock').error, /not the shape expected/)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

/** A sweep job's line: one part at one moment. */
function clockLine(id, at, label, part, { passed = 10, failed = [], filesFailed = 0, error = null } = {}) {
  return 'TESTPLAT-RESULT ' + JSON.stringify({
    kind: 'tests', v: 1, step: 'clock-' + id + '-' + part, moment: { id, at, label, part, parts: 2 },
    counts: { tests: passed + failed.length, passed, failed: failed.length, skipped: 0, todo: 0, files: 2, files_failed: filesFailed },
    files: [{ f: 'api/test/a.test.mjs', s: 'api', p: passed, x: failed.length, k: 0, t: 0, l: passed + failed.length }],
    failures: failed.map(n => ({ f: 'api/test/a.test.mjs', n, k: 'test', at: 12, e: 'AssertionError: the day moved' })),
    failures_total: failed.length, skips: [], ...(error ? { error } : {}),
  })
}
const job = (label, part) => 'Risky hours (' + label + ', part ' + part + ' of 2)'

test('the fake-clock sweep: matrix jobs combined per moment into one run result and line', () => {
  const M = [['midnight', '2027-01-01 00:02:00', 'after midnight'], ['early', '2027-01-14 03:30:00', '03:30']]
  const entries = []
  for (const [id, at, label] of M) for (const part of [1, 2]) {
    const failed = id === 'early' && part === 2 ? ['the trading day is yesterday\'s', 'a week starts on Monday'] : []
    const read = readJobResults(stamp + 'spec output\n' + stamp + clockLine(id, at, label, part, { failed }), 'clock')
    entries.push({ job: job(label, part), conclusion: failed.length ? 'failure' : 'success', ...read })
  }
  const run = combineResults('clock', entries)
  assert.equal(run.error, undefined)
  assert.equal(run.line, '2 moments: 1 passed, 03:30 had 2 failing tests')
  const [mid, early] = run.result.moments
  assert.deepEqual([mid.id, mid.status, mid.parts_read, mid.counts.passed], ['midnight', 'passed', [1, 2], 20])
  assert.deepEqual([early.id, early.status, early.counts.failed, early.failures_total], ['early', 'failed', 2, 2])
  assert.deepEqual(early.failures.map(f => [f.n, f.part, f.step]), [['the trading day is yesterday\'s', 2, 'clock-early-2'], ['a week starts on Monday', 2, 'clock-early-2']])
  assert.deepEqual(run.result.counts, { tests: 42, passed: 40, failed: 2, skipped: 0, todo: 0, files: 8, files_failed: 0 })
})

test('the fake-clock sweep: a moment whose job failed before its tests, and a part that printed nothing', () => {
  const at = '2027-03-28 01:05:00'
  const entries = [
    { job: job('clock change', 1), conclusion: 'success', ...readJobResults(stamp + clockLine('clock-change', at, 'clock change', 1), 'clock') },
    // The cluster did not start at that hour: the step failed, its line has no tests and says why.
    { job: job('clock change', 2), conclusion: 'failure', ...readJobResults(stamp + clockLine('clock-change', at, 'clock change', 2, { passed: 0, error: 'The reporter wrote nothing: the tests did not start.' }), 'clock') },
    { job: job('Monday 00:05', 1), conclusion: 'success', ...readJobResults(stamp + clockLine('monday', '2027-01-11 00:05:00', 'Monday 00:05', 1), 'clock') },
    // Its other part was cancelled before printing anything.
    { job: job('Monday 00:05', 2), conclusion: 'cancelled', error: 'No result line in the log.' },
  ]
  const run = combineResults('clock', entries)
  assert.equal(run.line, '2 moments: 0 passed, Monday 00:05 incomplete, clock change failed outside its tests')
  const byId = Object.fromEntries(run.result.moments.map(m => [m.id, m]))
  assert.equal(byId['clock-change'].status, 'failed')
  assert.equal(byId['clock-change'].job_failed, true)
  assert.equal(byId.monday.status, 'incomplete')
  assert.deepEqual(byId.monday.missing.map(m => [m.part, m.job]), [[2, job('Monday 00:05', 2)]])
  assert.deepEqual(run.result.moments.map(m => m.id), ['monday', 'clock-change'], 'in the order of their moments')
  // No line at all from any job: the run says so.
  assert.match(combineResults('clock', [{ job: job('03:30', 1), conclusion: 'failure', error: 'No result line in the log.' }]).line, /^1 moment: 0 passed, 03:30 failed outside its tests$/)
  assert.match(combineResults('clock', [{ job: 'Something else', error: 'No result line in the log.' }]).error, /Something else: No result line/)
})
