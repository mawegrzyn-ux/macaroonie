// scripts/testing/jsonl-reporter.mjs: a Node test reporter of our own for
// the Testing page's results per test (docs/TESTING.md Part 2, C4). Plain
// Node, no dependencies.
//
// It runs BESIDE the reporter a step already uses, never instead of it, so
// the log reads as it did and a failing test still fails the step:
//
//   node --test --test-reporter=spec --test-reporter-destination=stdout \
//     --test-reporter=./scripts/testing/jsonl-reporter.mjs \
//     --test-reporter-destination="$RUNNER_TEMP/tests-<step>.jsonl" <files>
//
// (the flags before the file list: after it Node ignores them, silently).
// It writes one JSON line per test as each one ends, so a run that stops
// early (--test-force-exit) keeps what it reported up to then:
//
//   { "t": "pass"|"fail", "file": "api/test/x.test.mjs", "name", "line",
//     "nesting", "type": "test"|"suite", "ms", "skip"?, "todo"?,
//     "failure"?, "error"?, "at"?, "fileLevel"?, "stderr"? }
//
// `file` is the path from the repository's root, which Node's own reporters
// don't give for a passing test. `failure` is Node's failureType
// (testCodeFailure, hookFailed, subtestsFailed...), `error` the first 2 KB of
// the error and `at` the line in the test file the error was thrown from. A
// file that fails before or outside its tests (on import, or in a top-level
// after() hook once its tests passed) comes as one failing "test" named
// after the file (Node gives the path as it was given, or absolute):
// `fileLevel` says so, and its `stderr` is the last 2 KB the file wrote
// there, where an import's real error is. scripts/testing/tests-result.mjs
// reads the lines back and prints the step's TESTPLAT-RESULT line.
//
// The root is two folders up from this file, or TESTPLAT_ROOT when set (its
// own tests, on files in a temporary folder).

import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ERROR_BYTES = 2048
const ROOT = path.resolve(process.env.TESTPLAT_ROOT || path.join(path.dirname(fileURLToPath(import.meta.url)), '../..'))

/** A path from the root, with forward slashes; Node gives some absolute and stderr's relative to the working folder. */
export function fromRoot(file, root = ROOT) {
  if (!file) return null
  const f = String(file).startsWith('file://') ? fileURLToPath(file) : String(file)
  return path.relative(root, path.resolve(f)).split(path.sep).join('/')
}

const cut = (s, n) => (s.length > n ? s.slice(0, n) : s)
/** The last n bytes of a string, cut on a character. */
const tail = (s, n) => {
  const b = Buffer.from(s, 'utf8')
  return b.length <= n ? s : b.subarray(b.length - n).toString('utf8').replace(/^\uFFFD+/, '')
}

/** What went wrong, as text: the test's own error (Node wraps it as the cause), its message and first lines. */
export function errorText(err) {
  if (!err) return null
  const e = err.cause && typeof err.cause === 'object' ? err.cause : err.cause != null ? { message: String(err.cause) } : err
  let text = e.message != null ? String(e.message) : String(e)
  if (e.name && e.name !== 'Error' && !text.startsWith(e.name)) text = e.name + ': ' + text
  return cut(text, ERROR_BYTES)
}

/** The line of `file` the error was thrown from, read off its stack. */
export function errorLine(err, absFile) {
  const e = err?.cause && typeof err.cause === 'object' ? err.cause : err
  const stack = typeof e?.stack === 'string' ? e.stack : ''
  if (!stack || !absFile) return null
  const name = path.basename(absFile)
  for (const l of stack.split('\n')) {
    if (!l.includes(name)) continue
    const m = /:(\d+):\d+\)?\s*$/.exec(l)
    if (m) return Number(m[1])
  }
  return null
}

export default async function* jsonlReporter(source) {
  const stderr = new Map() // a file's last 2 KB written to stderr
  for await (const { type, data } of source) {
    if (type === 'test:stderr') {
      const key = fromRoot(data.file)
      if (key) stderr.set(key, tail((stderr.get(key) || '') + String(data.message ?? ''), ERROR_BYTES))
      continue
    }
    if (type !== 'test:pass' && type !== 'test:fail') continue
    const d = data.details || {}
    const file = fromRoot(data.file)
    const out = {
      t: type === 'test:fail' ? 'fail' : 'pass',
      file,
      name: cut(String(data.name ?? ''), 500),
      line: Number.isInteger(data.line) ? data.line : null,
      nesting: data.nesting ?? 0,
      type: d.type === 'suite' ? 'suite' : 'test',
      ms: Number.isFinite(d.duration_ms) ? Math.round(d.duration_ms) : null,
    }
    if (data.skip !== undefined && data.skip !== false) out.skip = data.skip === true ? true : cut(String(data.skip), 200)
    if (data.todo !== undefined && data.todo !== false) out.todo = data.todo === true ? true : cut(String(data.todo), 200)
    if (type === 'test:fail') {
      out.failure = d.error?.failureType || null
      out.error = errorText(d.error)
      const at = errorLine(d.error, data.file)
      if (at) out.at = at
    }
    // An event named after the file itself: the file, not a test of it.
    if (out.nesting === 0 && file && (data.name === path.basename(file) || fromRoot(data.name) === file)) {
      out.fileLevel = true
      if (type === 'test:fail' && stderr.has(file)) out.stderr = stderr.get(file)
    }
    yield JSON.stringify(out) + '\n'
  }
}
