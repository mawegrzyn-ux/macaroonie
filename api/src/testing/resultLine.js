// src/testing/resultLine.js
//
// The result line a tool's job prints at the end of its log (docs/TESTING.md
// Part 1, section 5; Part 2, C4):
//
//   TESTPLAT-RESULT {"kind":"sim","v":1,...}
//
// The test-runs job reads the tail of a finished run's result job
// (testing/github.js jobLog) and keeps the LAST such line, only from this
// repository's runs, never a fork's. A line is trusted only as far as its
// shape: at most MAX_LINE bytes, JSON, of a kind registered below, and
// normalised to the fields that kind knows (every string cut short, every
// list capped). Anything else is ignored and the run says why.
//
//   findResultLine(text)        the last line's JSON text, or { error }
//   readResult(text, kind)      { result, line } or { error }
//   KINDS                       kind -> { shape(obj) -> normalised | null, line(result) -> one line }
//
// Wave 1 registers 'sim' (scripts/testing/sim-result.mjs writes it). C2 adds
// 'tests' (CI's per-test results) here, beside it.

export const MARK = 'TESTPLAT-RESULT'
export const MAX_LINE = 64 * 1024

// GitHub writes each log line after a timestamp: 2026-12-19T05:20:00.1234567Z
const LINE = /^(?:\d{4}-\d\d-\d\dT[0-9:.]+Z )?TESTPLAT-RESULT (.*?)\s*$/

/** The JSON text of the last result line in `text`, or { error }. */
export function findResultLine(text) {
  const lines = String(text || '').split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i]
    if (!l.includes(MARK)) continue
    const m = LINE.exec(l.replace(/\r$/, ''))
    if (!m) continue
    if (Buffer.byteLength(m[1], 'utf8') > MAX_LINE) return { error: 'The result line was longer than 64 KB, so it was not read.' }
    return { json: m[1] }
  }
  return { error: 'No result line in the log.' }
}

// ── Normalising helpers: nothing passes through as given ─────────────────
const str = (v, max = 200) => (v == null ? null : String(typeof v === 'object' ? JSON.stringify(v) : v).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, max))
const int = v => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.trunc(Number(v)) : null)
const num = v => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.round(Number(v) * 10) / 10 : null)
const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : [])
const plain = v => v && typeof v === 'object' && !Array.isArray(v)

function numbers(obj, maxKeys = 20) {
  const out = {}
  if (!plain(obj)) return out
  for (const [k, v] of Object.entries(obj).slice(0, maxKeys)) {
    if (/^[a-z0-9_]{1,40}$/.test(k) && num(v) != null) out[k] = num(v)
  }
  return out
}

// ── The simulator (sim.yml, scripts/testing/sim-result.mjs) ──────────────
function simShape(o) {
  if (!plain(o) || o.kind !== 'sim' || !Array.isArray(o.scenarios)) return null
  if (o.scenarios.length > 20) return null
  const scenarios = []
  for (const s of o.scenarios) {
    if (!plain(s) || typeof s.name !== 'string' || !s.name) return null
    scenarios.push({
      name: str(s.name, 60),
      scenario: str(s.scenario, 80),
      ok: s.ok === true,
      exit_code: int(s.exit_code),
      seed: str(s.seed, 40),
      run_id: str(s.run_id, 80),
      checks: list(s.checks, 60).filter(plain).map(c => ({ id: str(c.id, 12), name: str(c.name, 80), ok: c.ok === true, mismatches: int(c.mismatches) ?? 0 })),
      failed: list(s.failed, 20).map(f => str(f, 200)),
      mismatches: list(s.mismatches, 5).filter(plain).map(m => ({
        check: str(m.check, 12), what: str(m.what, 200), expected: str(m.expected, 120), actual: str(m.actual, 120), venue: str(m.venue, 40),
      })),
      mismatches_total: int(s.mismatches_total) ?? 0,
      timings: numbers(s.timings),
      p95_ms: num(s.p95_ms),
      error: str(s.error, 500),
    })
  }
  return { kind: 'sim', v: 1, scenarios, error: str(o.error, 500) }
}

function simLine(r) {
  const n = r.scenarios.length
  if (!n) return r.error || 'No scenario wrote a report.'
  const failed = r.scenarios.filter(s => !s.ok)
  const head = n + (n === 1 ? ' scenario: ' : ' scenarios: ')
  if (!failed.length) return head + n + ' passed'
  const why = failed.map(s => s.name + (s.error ? ' (could not run)' : s.failed.length ? ' (' + s.failed.slice(0, 3).join(', ') + ')' : '')).join('; ')
  return (head + (n - failed.length) + ' passed, ' + failed.length + ' failed: ' + why).slice(0, 300)
}

export const KINDS = {
  sim: { shape: simShape, line: simLine },
}

/** The last result line of `text` read as `kind`: { result, line } or { error }. */
export function readResult(text, kind) {
  const k = KINDS[kind]
  if (!k) return { error: 'This tool writes no result line.' }
  const found = findResultLine(text)
  if (found.error) return found
  let obj
  try { obj = JSON.parse(found.json) } catch { return { error: 'The result line was not JSON.' } }
  const result = k.shape(obj)
  if (!result) return { error: 'The result line was not the shape expected, so it was not used.' }
  return { result, line: k.line(result) }
}
