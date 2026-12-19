// scripts/testing/sim-result.mjs
//
// The simulator's result line for the Testing page (docs/TESTING.md Part 1,
// section 5, wave 1). sim.yml's last scenario step is followed by
//
//   node scripts/testing/sim-result.mjs sim/.runs/ci/*.json
//
// which reads each scenario's report (sim/lib/report.mjs buildReport(), or
// the { ok: false, exit_code, error } a run that could not start writes) and
// prints one line:
//
//   TESTPLAT-RESULT {"kind":"sim","v":1,"scenarios":[...]}
//
// with each scenario's checks, what failed, its first mismatches and its
// timings. The API's test-runs job reads the last such line from the job's
// log (api/src/testing/resultLine.js, which checks its shape). The line is
// kept under MAX_BYTES (64 KB). It always exits 0: the scenarios' own steps
// decide whether the job passed.

import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

export const MARK = 'TESTPLAT-RESULT'
export const MAX_BYTES = 64 * 1024
const MISMATCHES = 5

const cut = (v, n) => (v == null ? null : String(typeof v === 'object' ? JSON.stringify(v) : v).slice(0, n))
const round = v => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 10) / 10 : null)

/** One scenario's entry from its report (null report: it wrote none). */
export function scenarioOf(name, report) {
  if (!report || typeof report !== 'object') {
    return { name, ok: false, exit_code: null, error: 'It wrote no report (it may not have started).', checks: [], failed: [], mismatches: [], mismatches_total: 0, timings: {} }
  }
  const mismatches = Array.isArray(report.mismatches) ? report.mismatches : []
  const timings = {}
  for (const [k, v] of Object.entries(report.timings || {})) if (round(v) != null) timings[k] = round(v)
  return {
    name,
    scenario: cut(report.scenario, 80),
    // A report says ok; an older recorded one only its exit code.
    ok: typeof report.ok === 'boolean' ? report.ok : report.exit_code === 0,
    exit_code: Number.isInteger(report.exit_code) ? report.exit_code : null,
    seed: cut(report.seed, 40),
    run_id: cut(report.run_id, 80),
    checks: (Array.isArray(report.checks) ? report.checks : []).map(c => ({ id: cut(c.id, 12), name: cut(c.name, 80), ok: c.ok === true, mismatches: Number(c.mismatches) || 0 })),
    failed: (Array.isArray(report.failed) ? report.failed : []).map(f => cut(f, 200)),
    mismatches: mismatches.slice(0, MISMATCHES).map(m => ({
      check: cut(m.check, 12), what: cut(m.what, 200), expected: cut(m.expected, 120), actual: cut(m.actual, 120), venue: cut(m.venue, 40),
    })),
    mismatches_total: mismatches.length + (Number(report.mismatches_more) || 0),
    timings,
    p95_ms: round(report.load?.all?.p95),
    error: report.error ? cut(report.error, 500) : null,
  }
}

/** The result for a list of { name, report }, kept under MAX_BYTES as a line. */
export function simResult(entries) {
  const result = { kind: 'sim', v: 1, scenarios: entries.map(e => scenarioOf(e.name, e.report)) }
  if (!result.scenarios.length) result.error = 'No scenario wrote a report (the API may not have started).'
  const size = () => Buffer.byteLength(MARK + ' ' + JSON.stringify(result), 'utf8')
  // Too long (it never is with two scenarios): drop the mismatches, then the checks that passed.
  if (size() > MAX_BYTES) for (const s of result.scenarios) s.mismatches = []
  if (size() > MAX_BYTES) for (const s of result.scenarios) s.checks = s.checks.filter(c => !c.ok)
  if (size() > MAX_BYTES) for (const s of result.scenarios) s.checks = []
  return result
}

export function resultLine(result) {
  return MARK + ' ' + JSON.stringify(result)
}

/** Reads the report files named (a glob bash left unexpanded matches none). */
export function readReports(files) {
  const out = []
  for (const f of files) {
    if (f.includes('*')) continue
    const name = path.basename(f, '.json')
    let report = null
    try { report = JSON.parse(fs.readFileSync(f, 'utf8')) } catch { report = null }
    out.push({ name, report })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

export function main(argv) {
  let line
  try {
    line = resultLine(simResult(readReports(argv)))
  } catch (err) {
    console.error('sim-result: ' + (err?.message || err))
    return 0
  }
  console.log(line)
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) process.exitCode = main(process.argv.slice(2))
