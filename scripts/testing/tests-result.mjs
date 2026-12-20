#!/usr/bin/env node
// scripts/testing/tests-result.mjs: a CI test step's result line for the
// Testing page (docs/TESTING.md Part 2, C4). Plain Node, no dependencies.
//
// Each test step in .github/workflows/ci.yml runs Node's tests with
// scripts/testing/jsonl-reporter.mjs beside its usual reporter, then
//
//   node scripts/testing/tests-result.mjs --step <label> "$RUNNER_TEMP/tests-<label>.jsonl"
//
// which reads the reporter's lines back and prints one line at the end of
// the step:
//
//   TESTPLAT-RESULT {"kind":"tests","v":1,"step":"api-1",...}
//
// with the step's counts, each file's passed, failed, skipped and todo next
// to how many tests the Tests list's lister reads in it at this commit
// (scripts/testing/catalogue.mjs readTests: a file short of it was cut off,
// often by --test-force-exit), its suite from the registry, and up to 100
// failing tests with file, name and the first lines of the error, then the
// skipped ones. The line is kept under MAX_BYTES (64 KB): error texts are
// shortened first, then skips and failures dropped from the end (counted in
// failures_total, skips_total). The test-runs job reads it from the job's
// log (api/src/testing/resultLine.js, kind 'tests'). It always exits 0: the
// tests' own exit code decides the step, which the workflow keeps.
//
// What counts as a test is what the lister lists: each test() or it() call,
// at the top or inside describe(). A describe() is not a test; t.test()
// subtests are folded into their test (one failing makes it fail, and its
// error is shown). A todo is never a failure, as in Node's own count. A
// skipped describe() is reported by Node alone, without its tests: the
// lister's tests inside it (catalogue.mjs testsUnder) are counted skipped,
// one skip each (m when one row stands for a loop's many). A file that fails
// outside its tests (on import, or in a top-level hook such as an after()
// teardown, the reporter's fileLevel) comes as a failure of kind 'file' with
// its error; the tests it reported before keep their own results.
//
// The fake-clock sweep (.github/workflows/fake-clock.yml, wave 2) runs the
// API tests at a moment of the clock, a part at a time, and names the moment
// in the line, so the Testing page can tell the moments apart (resultLine.js,
// kind 'clock'):
//
//   node scripts/testing/tests-result.mjs --step clock-early-2 --moment-id early \
//     --moment-at '2027-01-01 03:30:00' --moment-label '03:30' --part 2/4 "$RUNNER_TEMP/clock.jsonl"
//
// Its shape (short keys, as the files list is long):
//   step, sha, moment? { id, at, label, part, parts }, counts { tests, passed, failed, skipped, todo, files, files_failed }, ms,
//   files    [{ f: file, s: suite|null, p, x: failed, k: skipped, t: todo, l: listed|null, ms,
//               e?: 1 (failed outside its tests), c?: 1 (some of its failures or skips left out of the line) }]
//   failures [{ f, n: name, path?: 'describe > name', k: 'test'|'hook'|'suite'|'file', at?: line thrown at,
//               d?: line the test is written on (Node's), e: error }]
//   skips    [{ f, n, k: 'skipped'|'todo', r?: reason, d?: line, m?: how many tests the row stands for }]
//   failures_total, skips_total, cut?: true

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { globRe, readTests, testsUnder, countOf, REGISTRY } from './catalogue.mjs'

export const MARK = 'TESTPLAT-RESULT'
export const MAX_BYTES = 64 * 1024
export const MAX_FAILURES = 100
export const MAX_SKIPS = 50
const LIMIT = MAX_BYTES - MARK.length - 64
const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(process.env.TESTPLAT_ROOT || path.join(HERE, '../..'))

/** The first `lines` lines of an error, at most `max` characters, with no colour codes. */
export function firstLines(text, lines = 6, max = 400) {
  if (text == null) return null
  const t = String(text).replace(/\u001b\[[0-9;]*[A-Za-z]/g, '').split('\n').map(l => l.replace(/\s+$/, '')).filter((l, i, a) => l || (i > 0 && a[i - 1]))
  const s = t.slice(0, lines).join('\n').trim()
  return s.length > max ? s.slice(0, max - 1) + '\u2026' : s
}

/** A file's own error from what it wrote to stderr: from its "...Error: ..." line, and the line it was thrown at. */
export function stderrError(text, file) {
  if (!text) return { error: null, at: null }
  const lines = String(text).split('\n')
  let at = null
  const name = file ? path.basename(file) : null
  for (const l of lines) {
    const m = name && l.includes(name) ? /:(\d+)(?::\d+)?\)?\s*$/.exec(l) : null
    if (m) { at = Number(m[1]); break }
  }
  const from = lines.findIndex(l => /^\s*([A-Z][A-Za-z]*)?(Error|Exception)\b/.test(l) || /^\s*\[?[A-Z][A-Za-z]*Error\]?:/.test(l))
  const rest = (from >= 0 ? lines.slice(from) : lines).filter(l => !/^\s+at /.test(l) && !/^Node\.js v\d/.test(l))
  return { error: firstLines(rest.join('\n')), at }
}

/** The reporter's lines, read back; a line that isn't JSON (a write cut short) is skipped. */
export function readLines(text) {
  const out = []
  for (const l of String(text || '').split('\n')) {
    if (!l.trim()) continue
    try { const o = JSON.parse(l); if (o && (o.t === 'pass' || o.t === 'fail')) out.push(o) } catch { /* cut short */ }
  }
  return out
}

/** Each file's events as a tree: a test or describe ends after its children, so they are the deeper ones before it. */
function treeOf(events) {
  const stack = []
  for (const e of events) {
    const n = e.nesting || 0
    const children = []
    while (stack.length && (stack[stack.length - 1].nesting || 0) > n) children.unshift(stack.pop())
    stack.push({ ...e, children })
  }
  return stack
}

/** An event of the file itself, not a test of it: the reporter says so, or its name is the file's (as given, or absolute). */
const isFileItself = (e, file) => (e.nesting || 0) === 0 && (e.fileLevel === true || e.name === path.basename(file) || e.name === file
  || file.endsWith('/' + e.name) || String(e.name || '').endsWith('/' + file))

/** A line number as the line keeps it: 1 to a million, else left out. */
const lineNo = v => (Number.isInteger(v) && v > 0 && v <= 1_000_000 ? v : undefined)

/** One file's counts, failures and skips from its events; `src` is the file's text (for a skipped describe's tests). */
export function fileResult(file, events, src = null) {
  const r = { passed: 0, failed: 0, skipped: 0, todo: 0, ms: 0, fileFailed: false, failures: [], skips: [] }
  const firstFailing = node => {
    for (const c of node.children || []) {
      if (c.t === 'fail' && !c.todo) return c.failure === 'subtestsFailed' ? firstFailing(c) || c : c
    }
    return null
  }
  // A describe()'s failed before() hook cancels its tests ("cancelledByParent",
  // with no error of their own): each is a hook failure with the hook's error,
  // and the describe is not listed again.
  const visit = (node, parents, hook = null) => {
    if (node.type === 'suite' && (node.skip || node.todo) && !(node.children || []).length) {
      // Node reports a skipped describe alone: its tests are the lister's inside it.
      const k = node.todo ? 'todo' : 'skipped'
      const why = typeof (node.todo || node.skip) === 'string' ? String(node.todo || node.skip).slice(0, 100) : undefined
      for (const t of src != null && node.line ? testsUnder(src, node.line) : []) {
        const n = countOf(t)
        if (k === 'todo') r.todo += n; else r.skipped += n
        r.skips.push({ f: file, n: t.name, path: [...parents, node.name, t.name].join(' > '), k, r: why, d: lineNo(t.line), m: n > 1 ? n : undefined })
      }
      return
    }
    if (node.type === 'suite') {
      const own = node.t === 'fail' && node.failure === 'hookFailed' ? node : null
      const handedOn = own && (node.children || []).some(c => c.failure === 'cancelledByParent')
      if (node.t === 'fail' && node.failure !== 'subtestsFailed' && !node.todo && !handedOn) {
        r.failures.push({ f: file, n: node.name, path: parents.length ? [...parents, node.name].join(' > ') : undefined, k: node.failure === 'hookFailed' ? 'hook' : 'suite', at: lineNo(node.at), d: lineNo(node.line), e: firstLines(node.error) })
      }
      for (const c of node.children || []) visit(c, [...parents, node.name], own || hook)
      return
    }
    if (!parents.length && isFileItself(node, file)) {
      if (node.t !== 'fail') return
      r.fileFailed = true
      const own = stderrError(node.stderr, file)
      r.failures.push({ f: file, n: file, k: 'file', at: lineNo(own.at || node.at), e: own.error || firstLines(node.error) })
      return
    }
    r.ms += node.ms || 0
    const where = parents.length ? [...parents, node.name].join(' > ') : undefined
    if (node.todo) { r.todo++; r.skips.push({ f: file, n: node.name, path: where, k: 'todo', r: typeof node.todo === 'string' ? node.todo.slice(0, 100) : undefined, d: lineNo(node.line) }); return }
    if (node.skip) { r.skipped++; r.skips.push({ f: file, n: node.name, path: where, k: 'skipped', r: typeof node.skip === 'string' ? node.skip.slice(0, 100) : undefined, d: lineNo(node.line) }); return }
    if (node.t === 'pass') { r.passed++; return }
    r.failed++
    let e = firstLines(node.error)
    let at = node.at
    if (node.failure === 'subtestsFailed') {
      const sub = firstFailing(node)
      if (sub) { e = firstLines(sub.name + ': ' + (sub.error || 'failed')); at = sub.at || at }
    }
    let k = node.failure === 'hookFailed' ? 'hook' : 'test'
    if (node.failure === 'cancelledByParent' && hook) { k = 'hook'; e = firstLines(hook.error); at = hook.at }
    r.failures.push({ f: file, n: node.name, path: where, k, at: lineNo(at), d: lineNo(node.line), e })
  }
  // What is left on the stack deeper than the top came without its parent
  // (the run stopped first): counted as if under a describe().
  for (const node of treeOf(events)) visit(node, [])
  return r
}

/** The registry's node suites, to name each file's suite. */
function suitesOf(root) {
  const file = [path.join(root, REGISTRY), path.join(HERE, 'suites.json')].find(f => fs.existsSync(f))
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')).suites.filter(s => s.kind === 'node').map(s => ({ id: s.id, res: (s.globs || []).map(globRe) }))
  } catch { return [] }
}

/** A test file's text at this commit, or null. */
const sourceOf = (root, file) => { try { return fs.readFileSync(path.join(root, file), 'utf8') } catch { return null } }

/** How many tests the lister reads in a file's text; null when it can't say (a loop of unknown length, no file). */
export function listedOf(src) {
  if (src == null) return null
  try {
    const { tests } = readTests(src)
    if (tests.some(t => t.loop && t.made == null)) return null
    return tests.reduce((n, t) => n + countOf(t), 0)
  } catch { return null }
}

/** How many tests the lister reads in a file at this commit (listedOf on its text). */
export const listedIn = (root, file) => listedOf(sourceOf(root, file))

/** The step's result from the reporter's lines. */
export function testsResult(lines, { step, sha = null, root = ROOT } = {}) {
  const byFile = new Map()
  for (const e of lines) {
    if (!e.file) continue
    if (!byFile.has(e.file)) byFile.set(e.file, [])
    byFile.get(e.file).push(e)
  }
  const suites = suitesOf(root)
  const files = []
  const failures = []
  const skips = []
  const counts = { tests: 0, passed: 0, failed: 0, skipped: 0, todo: 0, files: 0, files_failed: 0 }
  let ms = 0
  for (const file of [...byFile.keys()].sort()) {
    const src = sourceOf(root, file)
    const r = fileResult(file, byFile.get(file), src)
    const suite = suites.find(s => s.res.some(re => re.test(file)))?.id || null
    const row = { f: file, s: suite, p: r.passed, x: r.failed, k: r.skipped, t: r.todo, l: listedOf(src), ms: Math.round(r.ms) }
    if (r.fileFailed) row.e = 1
    files.push(row)
    failures.push(...r.failures)
    skips.push(...r.skips)
    counts.passed += r.passed; counts.failed += r.failed; counts.skipped += r.skipped; counts.todo += r.todo
    counts.files_failed += r.fileFailed ? 1 : 0
    ms += r.ms
  }
  counts.files = files.length
  counts.tests = counts.passed + counts.failed + counts.skipped + counts.todo
  // A file some of whose failures or skips are left out: its tests with no row have no result.
  const partial = new Set([...failures.slice(MAX_FAILURES), ...skips.slice(MAX_SKIPS)].map(x => x.f))
  for (const row of files) if (partial.has(row.f)) row.c = 1
  const clean = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null))
  return {
    kind: 'tests', v: 1, step, sha: /^[0-9a-f]{40}$/.test(String(sha)) ? sha : null,
    counts, ms: Math.round(ms), files,
    failures: failures.slice(0, MAX_FAILURES).map(clean), failures_total: failures.length,
    skips: skips.slice(0, MAX_SKIPS).map(clean), skips_total: skips.length,
  }
}

/** The line, kept under the limit: shorter errors, then fewer skips and failures, then fewer files. */
export function resultLine(result) {
  const r = structuredClone(result)
  const size = () => Buffer.byteLength(JSON.stringify(r), 'utf8')
  const shorten = n => { for (const f of r.failures) if (f.e && f.e.length > n) f.e = f.e.slice(0, n - 1) + '\u2026' }
  if (size() > LIMIT) { shorten(200); r.cut = true }
  if (size() > LIMIT) shorten(80)
  // A dropped failure or skip marks its file's rows incomplete (c).
  const mark = x => { const f = x && r.files.find(y => y.f === x.f); if (f) f.c = 1 }
  while (size() > LIMIT && r.skips.length) mark(r.skips.pop())
  while (size() > LIMIT && r.failures.length > 10) mark(r.failures.pop())
  if (size() > LIMIT) for (const f of r.files) delete f.ms
  while (size() > LIMIT && r.files.length) r.files.pop()
  return MARK + ' ' + JSON.stringify(r)
}

const FLAGS = ['--step', '--moment-id', '--moment-at', '--moment-label', '--part']

/** The flags and the one file: { flags: { step, 'moment-id', ... }, file }. */
export function readArgs(argv) {
  const flags = {}
  const rest = []
  for (let i = 0; i < argv.length; i++) {
    if (FLAGS.includes(argv[i])) { flags[argv[i].slice(2)] = argv[i + 1] ?? null; i++ } else rest.push(argv[i])
  }
  return { flags, file: rest[0] }
}

/**
 * The fake-clock moment the flags name, or null when none is given; throws
 * when one is given but not all, or not in its pattern (the matrix's values
 * in fake-clock.yml: an id, the UTC moment the scripts take, a short label,
 * the part of parts).
 */
export function momentFrom(flags) {
  const given = ['moment-id', 'moment-at', 'moment-label', 'part'].filter(k => flags[k] != null)
  if (!given.length) return null
  if (given.length < 4) throw new Error('A moment needs all of --moment-id, --moment-at, --moment-label and --part')
  const id = String(flags['moment-id'])
  const at = String(flags['moment-at'])
  const label = String(flags['moment-label'])
  const part = /^(\d{1,2})\/(\d{1,2})$/.exec(String(flags.part))
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(id)) throw new Error('--moment-id: lowercase letters, digits and hyphens')
  if (!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(at) || Number.isNaN(Date.parse(at.replace(' ', 'T') + 'Z'))) throw new Error('--moment-at: a UTC moment, YYYY-MM-DD HH:MM:SS')
  if (!/^[A-Za-z0-9 ,:.'()-]{1,40}$/.test(label)) throw new Error('--moment-label: up to 40 letters, digits, spaces and , : . \' ( ) -')
  if (!part || Number(part[1]) < 1 || Number(part[1]) > Number(part[2])) throw new Error('--part: <part>/<parts>, such as 2/4')
  return { id, at, label, part: Number(part[1]), parts: Number(part[2]) }
}

function main(argv) {
  const { flags, file } = readArgs(argv)
  const step = flags.step ?? null
  let line
  let moment = null
  try {
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(String(step))) throw new Error('--step <label> is needed: lowercase letters, digits and hyphens')
    moment = momentFrom(flags)
    let text = ''
    try { text = fs.readFileSync(file, 'utf8') } catch { /* no file: the tests never started */ }
    const lines = readLines(text)
    const result = testsResult(lines, { step, sha: process.env.GITHUB_SHA })
    if (moment) result.moment = moment
    if (!lines.length) result.error = 'The reporter wrote nothing: the tests did not start, or stopped before the first one ended.'
    line = resultLine(result)
  } catch (err) {
    line = MARK + ' ' + JSON.stringify({ kind: 'tests', v: 1, step: /^[a-z0-9-]{1,40}$/.test(String(step)) ? step : 'unknown', ...(moment ? { moment } : {}), error: String(err?.message || err).slice(0, 300) })
  }
  process.stdout.write('\n' + line + '\n')
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) main(process.argv.slice(2))
