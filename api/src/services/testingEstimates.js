// src/services/testingEstimates.js
//
// The Testing page's Estimates tab (docs/TESTING.md, migration 431): each
// piece of work, how long it was thought to take and how long it took.
//
//   refreshEstimates()   after a deploy, test_estimates made again from the
//                        checked-out code (the test-runs job)
//   estimatesPage()      the rows with when their pull request was opened and
//                        how many rounds of checks it took
//
// The words live in the code, one file a piece (docs/claude/estimates/), so
// a session writes them with its work; the table is made from them and never
// written by hand. scripts/testing/estimates.mjs reads the files, and the
// pull request, merge and size from the checkout's own git history: none of
// that needs GitHub. The opening and the rounds are read from the runs the
// job records anyway (test_runs), so they are known only for pull requests
// checked while a read-only GitHub key was saved. Platform tables: system
// mode, no tenant in them.

import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { systemSql, withSystem } from '../config/db.js'
import { REPO, RETRY_MS, checkedOut, takeListLease, releaseListLease } from './testingList.js'
import { REPOSITORY, GITHUB_SITE, prHtml } from '../testing/tools.js'

const run = promisify(execFile)
const READER = path.join(REPO, 'scripts/testing/estimates.mjs')

/** The rows of a checkout, read by a child process (git walks the history for some seconds). */
export async function estimatesAt(root) {
  const { stdout } = await run(process.execPath, [READER, 'json', '--root', root], {
    cwd: root, maxBuffer: 64 * 1024 * 1024, timeout: 120_000, env: { ...process.env, NODE_OPTIONS: '' },
  })
  return JSON.parse(stdout).rows
}

/**
 * Make the table again when the checked-out commit is new, one API process at
 * a time (the Tests list's lease). Returns { made: commit, rows }, { skipped:
 * why } or { error } (kept on test_list, the old rows left as they are, tried
 * again after RETRY_MS). A tick with nothing new is two file reads and one query.
 */
export async function refreshEstimates({ root = REPO, log = null, read = estimatesAt } = {}) {
  const { commit } = checkedOut(root)
  if (!commit) return { skipped: 'no checkout' }
  const state = async () => (await systemSql`SELECT estimates_sha, estimates_error, estimates_failed_at FROM test_list WHERE id = 1`)[0]
  const st = await state()
  if (st?.estimates_sha === commit) return { skipped: 'made' }
  if (st?.estimates_error && Date.now() - new Date(st.estimates_failed_at).getTime() < RETRY_MS) return { skipped: 'failed a moment ago' }

  const lease = await takeListLease()
  if (!lease) return { skipped: 'another process holds the list' }
  try {
    if ((await state())?.estimates_sha === commit) return { skipped: 'made' }
    const rows = await read(root)
    await withSystem(async tx => {
      await tx`DELETE FROM test_estimates`
      await tx`
        INSERT INTO test_estimates (name, day, area, title, est_from, est_to, estimated_at, started_at, built_at, paused_min, build_min,
          model, effort, spec_rounds, review_rounds, findings, built_with, roadmap, problems, pr, merged_at, files, added, removed)
        SELECT x.name, x.day, x.area, x.title, x.est_from, x.est_to, x.estimated_at, x.started_at, x.built_at, x.paused_min, x.build_min,
          x.model, x.effort, x.spec_rounds, x.review_rounds, x.findings, x.built_with,
          ARRAY(SELECT jsonb_array_elements_text(x.roadmap)), ARRAY(SELECT jsonb_array_elements_text(x.problems)),
          x.pr, x.merged_at, x.files, x.added, x.removed
        FROM jsonb_to_recordset(${tx.json(rows)}) AS x(name text, day date, area text, title text, est_from int, est_to int,
          estimated_at timestamptz, started_at timestamptz, built_at timestamptz, paused_min int, build_min int, model text, effort text,
          spec_rounds int, review_rounds int, findings int, built_with text, roadmap jsonb, problems jsonb,
          pr int, merged_at timestamptz, files int, added int, removed int)`
      await tx`UPDATE test_list SET estimates_sha = ${commit}, estimates_at = now(), estimates_error = NULL, estimates_failed_at = NULL WHERE id = 1`
    })
    log?.info({ commit: commit.slice(0, 7), rows: rows.length }, 'Estimates read')
    return { made: commit, rows: rows.length }
  } catch (err) {
    const error = String(err?.stderr || err?.message || err).slice(0, 2000)
    await systemSql`UPDATE test_list SET estimates_error = ${error}, estimates_failed_at = now() WHERE id = 1`
    return { error }
  } finally {
    await releaseListLease(lease.me)
  }
}

const minutesBetween = (a, b) => (a && b && b >= a ? Math.round((b - a) / 60_000) : null)

/**
 * The tab's rows, newest first, in the shape shared/testing/estimates.js adds
 * up. A pull request opened with its first checks (CI starts within seconds),
 * and each commit checked is a round.
 */
export async function estimatesPage() {
  const [st] = await systemSql`SELECT estimates_sha, estimates_at, estimates_error FROM test_list WHERE id = 1`
  const rows = await systemSql`
    SELECT e.name, e.day::text AS day, e.area, e.title, e.est_from, e.est_to, e.build_min, e.built_with, e.started_at, e.model, e.effort,
      e.review_rounds, e.findings, e.problems, e.pr, e.merged_at, e.files, e.added, e.removed, r.opened_at, r.rounds
    FROM test_estimates e
    LEFT JOIN (
      SELECT pr_number, min(created_at) AS opened_at, count(DISTINCT sha)::int AS rounds
      FROM test_runs WHERE tool = 'ci' AND NOT fork AND pr_number IS NOT NULL GROUP BY pr_number
    ) r ON r.pr_number = e.pr
    ORDER BY e.day DESC, e.started_at DESC NULLS LAST, e.pr DESC NULLS LAST, e.name DESC`
  return {
    commit: st?.estimates_sha ?? null,
    read_at: st?.estimates_at ?? null,
    error: st?.estimates_error ?? null,
    rows: rows.map(r => ({
      name: r.name, day: r.day, area: r.area, title: r.title,
      estimate: r.est_from === null ? null : { from: r.est_from, to: r.est_to },
      buildMin: r.build_min, builtWith: r.built_with, model: r.model, effort: r.effort,
      reviewRounds: r.review_rounds, findings: r.findings, problems: r.problems,
      pr: r.pr, prUrl: r.pr ? prHtml(r.pr) : null,
      fileUrl: r.name.endsWith('.md') && st?.estimates_sha ? `${GITHUB_SITE}/${REPOSITORY}/blob/${st.estimates_sha}/docs/claude/estimates/${encodeURIComponent(r.name)}` : null,
      mergedAt: r.merged_at, toMergeMin: minutesBetween(r.opened_at, r.merged_at), rounds: r.rounds,
      files: r.files, added: r.added, removed: r.removed,
    })),
  }
}
