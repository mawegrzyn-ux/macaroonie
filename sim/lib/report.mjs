// The run's report and exit code (docs/SIMULATOR.md D8). One of the two
// files allowed node:fs (the boundary test holds this).

import fs from 'node:fs'
import path from 'node:path'

/**
 * 0 when everything matched; 1 on any mismatch, refused event, failed step
 * or unexpected HTTP answer. (2, a run that could not start, is run.mjs's.)
 */
export function exitCode({ mismatches = [], refused = [], failures = [], httpErrors = [] }) {
  return mismatches.length || refused.length || failures.length || httpErrors.length ? 1 : 0
}

export function buildReport({ run, scenario, plan, planHash, ledger, result, record, ids, dates, timings, counts, clock = null, processes = null, assign = null }) {
  const code = exitCode({ mismatches: result.mismatches, refused: ledger.refused, failures: ledger.failures, httpErrors: record.errors })
  return {
    run_id: run.id,
    ok: code === 0,
    exit_code: code,
    seed: run.seed,
    scenario: scenario.name,
    plan_hash: planHash,
    base: run.base,
    bases: run.bases || [run.base],
    minutes: run.minutes,
    started_at: new Date(run.started).toISOString(),
    finished_at: new Date().toISOString(),
    dates,
    // The server's clock against the runner's, and the API processes (9.3, report additions).
    clock,
    processes,
    ids,
    counts,
    expected: result.expected,
    checks: result.checks,
    mismatches: result.mismatches,
    refused: ledger.refused,
    failures: ledger.failures,
    http_errors: record.errors,
    http: record.counts,
    timings,
    // Each actor's base and addresses (9.3, set-up step 5).
    assign,
    plan_size: { guests: plan.guests.length, walk_ins: plan.walkIns.length, counter: plan.counter.length },
  }
}

export function writeReport(file, report) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(report, null, 2) + '\n')
}
