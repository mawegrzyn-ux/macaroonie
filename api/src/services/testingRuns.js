// src/services/testingRuns.js
//
// Every run of the test tools' GitHub workflows and of the deploy, recorded
// and followed (docs/TESTING.md Part 1, sections 5 to 7, wave 1; migration
// 374). pollRuns() runs each cycle of the test-runs job (jobs/test-runs.js),
// under a lease in test_github so one API process at a time polls (rule 16),
// and only while a read-only GitHub key is saved (services/testingKey.js).
// Platform tables: system mode, no tenant in them.
//
// Each cycle holds the lease only while it renews it: before each GitHub
// read and each mail, hold() moves lease_until on, and stops the cycle
// (LeaseLost) when another process has the lease or the key was saved or
// removed since the cycle began (test_github.key_gen). Following stops after
// FOLLOW_BUDGET_MS, well inside the lease. Its final write is made only
// while it still holds the lease for the same key.
//   1. the workflows' states (every WORKFLOWS_EVERY_MS): a tool's workflow
//      switched off on GitHub is mailed once (claimed in test_github.workflows);
//   2. each workflow's latest runs (page 1 with its ETag; older pages only to
//      catch up after a gap), written to test_runs. A run from a fork (its
//      head repository is not this one) is counted only: its status and
//      commit, never its branch, title, actor, jobs, log or result, and it is
//      never mailed about;
//   3. up to FOLLOW_MAX of this repository's runs still being followed: the
//      run, its jobs and steps (progress), and once it has finished its
//      one-line result, with the tool's TESTPLAT-RESULT lines read from the
//      tail of its result jobs' logs (testing/resultLine.js): CI's test steps
//      and the Windows checks also write each file's counts and the failing
//      and skipped tests (services/testingResults.js, C2). CI's runs also
//      give the deploy's builds their rows (the job `builds` of ci.yml). A
//      result that can't be read yet for a passing reason (a log GitHub has
//      not stored yet, a network error, a 5xx) is tried again on the next
//      cycles, READ_TRIES at most (read_tries), before the run is closed with
//      its error; a run GitHub no longer has is closed (cancelled when it
//      was unfinished);
//   4. stuck runs (past their tool's timeout, on any branch), mailed once,
//      and not on a cycle whose GitHub read failed;
//   5. the mail on a change, once per run (notified_at, claimed with the
//      tool's state in test_github.tool_states in one transaction): a tool's
//      state on main flips (fails after passing, passes again), a deploy
//      fails or passes after failing. Runs that finished before the key was
//      saved are recorded without mail;
//   6. the key's expiry within KEY_WARN_DAYS, mailed once for that key; runs older than
//      KEEP_MONTHS deleted, results per file and test older than 30 days.
// A rate limit stops the cycle and the job waits until GitHub's reset
// (backoff_until). Nothing here logs or mails the key.
//
//   pollRuns({ log })            one cycle: { skipped } or { runs, followed, mailed }
//   statusOf(status, conclusion) GitHub's words as ours
//   toolsOverview()              the Tools tab
//   listRuns(filters)            the Runs tab
//   getRun(id)                   a run's page
//   runLog(id, jobId)            a job's log tail, on demand

import os from 'node:os'
import { systemSql, withSystem } from '../config/db.js'
import { env } from '../config/env.js'
import { sendEmail, emailCredentials } from './emailSvc.js'
import { officeOrigin } from './platformHost.js'
import { heldKey, githubState } from './testingKey.js'
import { github, GitHubError } from '../testing/github.js'
import { tools, toolById, jobsNamed, runHtml, jobHtml, commitHtml, prHtml, REPOSITORY } from '../testing/tools.js'
import { readJobResults, combineResults } from '../testing/resultLine.js'
import { writeResults, pruneResults } from './testingResults.js'

export const LEASE_MS = 3 * 60_000
export const KEEP_MONTHS = 13
export const KEY_WARN_DAYS = 14
export const FOLLOW_MAX = 15
export const PER_PAGE = 20
export const CATCH_UP_PAGES = 5
export const WORKFLOWS_EVERY_MS = 5 * 60_000
/** Following stops after this long in a cycle, well inside LEASE_MS (each step renews the lease). */
export const FOLLOW_BUDGET_MS = 90_000
/** Tries at reading a finished run's result that failed for a passing reason, before it is closed with its error. */
export const READ_TRIES = 20
/** A job's log GitHub answers 404 for this soon after the run finished may not be stored yet. */
const LOG_SETTLE_MS = 30 * 60_000
/** A log tail shown on a run's page: the last this many bytes. */
export const SHOW_LOG_BYTES = 256 * 1024

export const STATUSES = ['queued', 'waiting', 'running', 'passed', 'failed', 'cancelled', 'timed_out', 'skipped', 'could_not_start']
const UNFINISHED = ['queued', 'waiting', 'running']

const ME = os.hostname() + ':' + process.pid
const cut = (v, n) => (v == null || v === '' ? null : String(v).slice(0, n))
const int = v => (Number.isSafeInteger(Number(v)) && v !== null && v !== '' ? Number(v) : null)
const date = v => { const d = v ? new Date(v) : null; return d && !Number.isNaN(d.getTime()) ? d : null }
const firstLine = s => (s == null ? null : String(s).split('\n')[0].trim())
const SHA = /^[0-9a-f]{40}$/

/** The cycle no longer holds the lease for its key: it stops and writes nothing more. */
export class LeaseLost extends Error {
  constructor() { super('The test runs lease was taken by another process, or the key changed.'); this.name = 'LeaseLost' }
}

/** A log read that may work on a later cycle: GitHub unreachable or failing, or a log not stored yet. */
function passingLogError(err, job, finishedAt) {
  if (!(err instanceof GitHubError)) return true
  if (err.kind === 'network') return true
  if (err.kind === 'answer' && err.status >= 500) return true
  if (err.kind === 'not_found') {
    return (job.steps || []).length > 0 && !!finishedAt && Date.now() - new Date(finishedAt) < LOG_SETTLE_MS
  }
  return false
}

/** GitHub's status and conclusion as ours: { status, waiting_reason }. */
export function statusOf(ghStatus, conclusion) {
  if (ghStatus === 'completed') {
    const s = {
      success: 'passed', neutral: 'passed', failure: 'failed', cancelled: 'cancelled', timed_out: 'timed_out',
      skipped: 'skipped', stale: 'skipped', startup_failure: 'could_not_start',
    }[conclusion]
    if (s) return { status: s, waiting_reason: null }
    if (conclusion === 'action_required') return { status: 'waiting', waiting_reason: 'Needs approving on GitHub before it runs' }
    return { status: 'failed', waiting_reason: null }
  }
  if (ghStatus === 'in_progress') return { status: 'running', waiting_reason: null }
  if (ghStatus === 'waiting') return { status: 'waiting', waiting_reason: 'Waiting for an approval on GitHub (an environment\'s rule)' }
  if (ghStatus === 'action_required') return { status: 'waiting', waiting_reason: 'Needs approving on GitHub before it runs' }
  if (ghStatus === 'pending') return { status: 'queued', waiting_reason: 'Waiting for an earlier run of the same group to finish' }
  return { status: 'queued', waiting_reason: null }
}

/** A run from a fork: its head repository is not this one (or unknown). */
export const isFork = r => String(r?.head_repository?.full_name || '').toLowerCase() !== REPOSITORY.toLowerCase()

/**
 * The statuses a run failed by: the one list outcomeOf(), the Tools tab, the
 * trends and the weekly mail count failures by (cancelled and skipped runs
 * neither pass nor fail).
 */
export const FAILED_STATUSES = ['failed', 'timed_out', 'could_not_start']

/** A run's outcome for the mail on a change: 'passed', 'failed' or null (it changes nothing). */
export function outcomeOf(status) {
  if (status === 'passed') return 'passed'
  if (FAILED_STATUSES.includes(status)) return 'failed'
  return null
}

/** A run counts for the state on main: on main, not a pull request's. */
export const onMain = run => run.ref === 'main' && !['pull_request', 'pull_request_target'].includes(run.trigger)

/** The jobs as kept: names, states, times and steps, each cut short. */
export function compactJobs(runId, jobs) {
  return jobs.slice(0, 100).map(j => ({
    id: int(j.id),
    name: cut(j.name, 200),
    status: cut(j.status, 40),
    conclusion: cut(j.conclusion, 40),
    started_at: cut(j.started_at, 40),
    completed_at: cut(j.completed_at, 40),
    html: int(j.id) ? jobHtml(runId, int(j.id)) : null,
    steps: (Array.isArray(j.steps) ? j.steps : []).slice(0, 100).map(s => ({
      number: int(s.number), name: cut(s.name, 200), status: cut(s.status, 40), conclusion: cut(s.conclusion, 40),
      started_at: cut(s.started_at, 40), completed_at: cut(s.completed_at, 40),
    })),
  })).filter(j => j.id)
}

/** Jobs done of all, and the step running now ('Job: step'). */
export function progressOf(jobs) {
  const running = jobs.find(j => j.status === 'in_progress')
  const step = running?.steps.find(s => s.status === 'in_progress')
  return {
    jobs_done: jobs.filter(j => j.status === 'completed').length,
    jobs_total: jobs.length,
    step: running ? cut(running.name + (step ? ': ' + step.name : ''), 300) : null,
  }
}

/** A finished run's one line from its jobs, when its tool writes no result line. */
export function jobsLine(status, jobs) {
  if (status === 'passed') return jobs.length > 1 ? 'All ' + jobs.length + ' jobs passed' : 'Passed'
  if (status === 'failed' || status === 'timed_out') {
    const job = jobs.find(j => j.conclusion === 'failure' || j.conclusion === 'timed_out')
    if (!job) return status === 'timed_out' ? 'Timed out' : 'Failed'
    const step = job.steps.find(s => s.conclusion === 'failure' || s.conclusion === 'timed_out')
    return cut((job.conclusion === 'timed_out' ? 'Timed out' : 'Failed') + ' at ' + (step ? step.name + ' in ' : '') + job.name, 300)
  }
  if (status === 'cancelled') return 'Cancelled'
  if (status === 'skipped') return 'Skipped'
  if (status === 'could_not_start') return 'Could not start (the workflow file may be broken)'
  return null
}

/** A job of `jobs` whose name is `name` (a matrix job's name goes on after it). */
const jobNamed = (jobs, name) => jobsNamed(jobs, name)[0] || null

// ── Writing runs ────────────────────────────────────────────────────────

/** The fields of a run as GitHub's list or run answer gives them. */
function fieldsOf(tool, r) {
  const fork = isFork(r)
  const { status, waiting_reason } = statusOf(r.status, r.conclusion)
  return {
    tool: tool.id,
    workflow: tool.workflow,
    gh_run_id: int(r.id),
    gh_attempt: int(r.run_attempt) || 1,
    run_number: int(r.run_number),
    fork,
    trigger: cut(r.event, 40),
    actor: fork ? null : cut(r.triggering_actor?.login || r.actor?.login, 80),
    ref: fork ? null : cut(r.head_branch, 200),
    sha: SHA.test(String(r.head_sha)) ? r.head_sha : null,
    pr_number: fork ? null : int(r.pull_requests?.[0]?.number),
    title: fork ? null : cut(firstLine(r.display_title), 200),
    status,
    waiting_reason,
    gh_status: cut(r.status, 40),
    gh_conclusion: cut(r.conclusion, 40),
    created_at: date(r.created_at) || new Date(),
    started_at: date(r.run_started_at),
    finished_at: r.status === 'completed' ? date(r.updated_at) || new Date() : null,
  }
}

/** Writes one run: new, a new attempt (its jobs, result and notices start again), or what changed. */
async function writeRun(f) {
  if (!f.gh_run_id) return null
  const [old] = await systemSql`
    SELECT id, gh_attempt, gh_status, gh_conclusion, status, started_at, finished_at
    FROM test_runs WHERE tool = ${f.tool} AND gh_run_id = ${f.gh_run_id}`
  if (!old) {
    const [row] = await systemSql`
      INSERT INTO test_runs (tool, workflow, gh_run_id, gh_attempt, run_number, fork, trigger, actor, ref, sha, pr_number, title,
        status, waiting_reason, gh_status, gh_conclusion, created_at, started_at, finished_at, jobs_final, notified_at)
      VALUES (${f.tool}, ${f.workflow}, ${f.gh_run_id}, ${f.gh_attempt}, ${f.run_number}, ${f.fork}, ${f.trigger}, ${f.actor},
        ${f.ref}, ${f.sha}, ${f.pr_number}, ${f.title}, ${f.status}, ${f.waiting_reason}, ${f.gh_status}, ${f.gh_conclusion},
        ${f.created_at}, ${f.started_at}, ${f.finished_at},
        ${f.fork}, ${f.fork ? new Date() : null})
      ON CONFLICT (tool, gh_run_id) DO NOTHING
      RETURNING id`
    return row ? { id: row.id, changed: true } : null
  }
  if (f.gh_attempt < old.gh_attempt) return { id: old.id, changed: false }   // an older attempt's answer
  if (f.gh_attempt > old.gh_attempt) {
    // The earlier attempt's results per test stay, under their attempt
    // (migration 375): the readers take the run's current attempt, and
    // flaky tests compare the two (testingTrends.js).
    await systemSql`
      UPDATE test_runs SET
        gh_attempt = ${f.gh_attempt}, actor = ${f.actor}, status = ${f.status}, waiting_reason = ${f.waiting_reason},
        gh_status = ${f.gh_status}, gh_conclusion = ${f.gh_conclusion}, started_at = ${f.started_at}, finished_at = ${f.finished_at},
        jobs = '[]', jobs_read_at = NULL, jobs_final = fork, progress = NULL,
        result = NULL, result_line = NULL, result_read_at = NULL, error = NULL, read_tries = 0,
        stuck_at = NULL, stuck_notified_at = NULL,
        notified_at = CASE WHEN fork THEN notified_at ELSE NULL END, notice = NULL,
        updated_at = now()
      WHERE id = ${old.id}`
    return { id: old.id, changed: true }
  }
  const same = old.gh_status === f.gh_status && old.gh_conclusion === f.gh_conclusion
    && +(old.started_at || 0) === +(f.started_at || 0) && +(old.finished_at || 0) === +(f.finished_at || 0)
  if (same) return { id: old.id, changed: false }
  await systemSql`
    UPDATE test_runs SET
      status = ${f.status}, waiting_reason = ${f.waiting_reason}, gh_status = ${f.gh_status}, gh_conclusion = ${f.gh_conclusion},
      started_at = ${f.started_at}, finished_at = ${f.finished_at},
      jobs_final = fork, updated_at = now()
    WHERE id = ${old.id}`
  return { id: old.id, changed: true }
}

/** The deploy's builds: their row from a CI run's job `builds`. */
async function writeBuildsRow(ci, job) {
  const tool = toolById('builds')
  const { status, waiting_reason } = statusOf(job.status, job.conclusion)
  const done = job.status === 'completed'
  const final = done && ci.status !== 'running' && !UNFINISHED.includes(ci.status)
  const line = done ? jobsLine(status, [job]) : null
  await systemSql`
    INSERT INTO test_runs (tool, workflow, gh_run_id, gh_attempt, run_number, fork, trigger, actor, ref, sha, pr_number, title,
      status, waiting_reason, gh_status, gh_conclusion, progress, jobs, jobs_read_at, jobs_final,
      created_at, started_at, finished_at, result_line)
    VALUES (${tool.id}, ${tool.workflow}, ${ci.gh_run_id}, ${ci.gh_attempt}, ${ci.run_number}, false, ${ci.trigger}, ${ci.actor},
      ${ci.ref}, ${ci.sha}, ${ci.pr_number}, ${ci.title}, ${status}, ${waiting_reason}, ${job.status}, ${job.conclusion},
      ${systemSql.json(progressOf([job]))}, ${systemSql.json([job])}, now(), ${final},
      ${ci.created_at}, ${date(job.started_at)}, ${done ? date(job.completed_at) : null}, ${line})
    ON CONFLICT (tool, gh_run_id) DO UPDATE SET
      gh_attempt = EXCLUDED.gh_attempt, status = EXCLUDED.status, waiting_reason = EXCLUDED.waiting_reason,
      gh_status = EXCLUDED.gh_status, gh_conclusion = EXCLUDED.gh_conclusion, progress = EXCLUDED.progress,
      jobs = EXCLUDED.jobs, jobs_read_at = now(), jobs_final = EXCLUDED.jobs_final,
      started_at = EXCLUDED.started_at, finished_at = EXCLUDED.finished_at, result_line = EXCLUDED.result_line,
      stuck_at = CASE WHEN EXCLUDED.gh_attempt > test_runs.gh_attempt THEN NULL ELSE test_runs.stuck_at END,
      stuck_notified_at = CASE WHEN EXCLUDED.gh_attempt > test_runs.gh_attempt THEN NULL ELSE test_runs.stuck_notified_at END,
      notified_at = CASE WHEN EXCLUDED.gh_attempt > test_runs.gh_attempt THEN NULL ELSE test_runs.notified_at END,
      notice = CASE WHEN EXCLUDED.gh_attempt > test_runs.gh_attempt THEN NULL ELSE test_runs.notice END,
      updated_at = now()
    WHERE EXCLUDED.gh_attempt >= test_runs.gh_attempt`
}

/** Follows one of this repository's runs: the run, its jobs, and when finished its result. */
async function follow(gh, row, seen, guard) {
  const tool = toolById(row.tool)
  if (!tool || row.fork) {
    // A tool taken out of the code, or a fork: nothing to follow.
    await systemSql`UPDATE test_runs SET jobs_final = true WHERE id = ${row.id}`
    return
  }
  let current = row
  // A run still going that this cycle's list didn't show: ask for it.
  if (!seen.has(row.tool + ':' + row.gh_run_id) && UNFINISHED.includes(row.status)) {
    await guard()
    const r = await gh.run(row.gh_run_id)
    if (isFork(r)) return                       // never read a fork's jobs, whatever the row says
    await writeRun(fieldsOf(tool, r))
    ;[current] = await systemSql`SELECT * FROM test_runs WHERE id = ${row.id}`
  }
  await guard()
  const jobs = compactJobs(current.gh_run_id, await gh.jobs(current.gh_run_id, current.gh_attempt))
  const finished = !UNFINISHED.includes(current.status)
  let result = current.result
  let resultLine = current.result_line
  let error = null
  let readAt = current.result_read_at
  let entries = null
  let again = null       // why the result is tried again on a later cycle
  if (finished && !readAt) {
    resultLine = jobsLine(current.status, jobs)
    if (tool.result) {
      // Every job the tool's results come from, each matrix job of it too.
      const reading = tool.resultJobs.flatMap(n => jobsNamed(jobs, n)).filter(j => j.conclusion && j.conclusion !== 'skipped')
      entries = []
      for (const job of reading) {
        await guard()
        try {
          const log = await gh.jobLog(job.id)
          entries.push({ job: job.name, conclusion: job.conclusion, ...readJobResults(log.text, tool.result) })
        } catch (err) {
          if (err instanceof GitHubError && (err.kind === 'rate' || err.kind === 'key')) throw err
          const why = err instanceof GitHubError ? err.message : 'an unexpected error.'
          if (!again && passingLogError(err, job, current.finished_at)) again = job.name + ': ' + why
          entries.push({ job: job.name, conclusion: job.conclusion, error: 'Couldn\'t read the result from the log: ' + why })
        }
      }
      // A passing failure: tried again on the next cycles, READ_TRIES at most.
      if (again && (current.read_tries || 0) + 1 >= READ_TRIES) again = null
      if (entries.length && !again) {
        const read = combineResults(tool.result, entries)
        if (read.error) error = cut(read.error, 300)
        else {
          result = read.result
          // A run that failed with no test failing failed elsewhere: say where.
          const failedElsewhere = (current.status === 'failed' || current.status === 'timed_out') && !(read.result.counts?.failed || read.result.counts?.files_failed)
            && !(read.result.shells || []).some(x => x.failed)
          resultLine = cut(read.line + (failedElsewhere && resultLine ? '. ' + resultLine : ''), 300)
          const missing = (read.result.missing || []).filter(m => m.error && m.error !== 'No result line in the log.')
          if (missing.length) error = cut(missing.map(m => m.job + ': ' + m.error).join('; '), 300)
        }
      }
    }
    if (again) {
      result = null
      error = cut('The result couldn\'t be read yet, tried ' + ((current.read_tries || 0) + 1) + ' of ' + READ_TRIES + ' times (' + again + ')', 300)
    } else readAt = new Date()
  }
  const written = await withSystem(async tx => {
    // Written only for the attempt this read was of (a new attempt starts again,
    // with rows of its own: the earlier attempt's are kept for flaky tests).
    const [locked] = await tx`SELECT gh_attempt FROM test_runs WHERE id = ${current.id} FOR UPDATE`
    if (!locked || Number(locked.gh_attempt) !== Number(current.gh_attempt)) return false
    // The fake clock's results are not written per file: its moments per test
    // (C4) are read from the run's result (testingResults.js clockMoments(),
    // testingTrends.js), never mixed with CI's results on main.
    if (entries && result && !again && (tool.result === 'tests' || tool.result === 'checks')) {
      await writeResults(tx, current, tool, tool.result, entries, onMain(current))
    }
    await tx`
      UPDATE test_runs SET
        jobs = ${tx.json(jobs)}, progress = ${tx.json(progressOf(jobs))}, jobs_read_at = now(),
        jobs_final = ${finished && !again}, result = ${result ? tx.json(result) : null}, result_line = ${resultLine},
        result_read_at = ${readAt}, error = ${error},
        read_tries = read_tries + ${again ? 1 : 0}, updated_at = now()
      WHERE id = ${current.id}`
    return true
  })
  if (written && tool.id === 'ci') {
    const builds = toolById('builds')
    const job = builds && jobNamed(jobs, builds.jobName)
    if (job) await writeBuildsRow({ ...current }, job)
  }
}

// ── Mail ────────────────────────────────────────────────────────────────

/** Text for a mail's HTML, escaped. */
export const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

/** A mail's body: a heading, plain lines and links (every text escaped). */
export function noticeHtml({ heading, lines = [], links = [], footer = 'Sent by the Testing page to platform admins, once for this change.' }) {
  return '<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;color:#111827">'
    + '<p><strong>' + esc(heading) + '</strong></p>'
    + lines.filter(Boolean).map(l => '<p>' + esc(l) + '</p>').join('')
    + (links.length ? '<p>' + links.map(l => '<a href="' + esc(l.href) + '">' + esc(l.text) + '</a>').join(' &middot; ') + '</p>' : '')
    + '<p style="color:#6b7280;font-size:13px">' + esc(footer) + '</p></div>'
}

/** Mails each active platform admin (the platform's mail settings); the number sent. */
export async function mailAdmins(subject, html, log) {
  const rows = await systemSql`SELECT email FROM platform_admins WHERE is_active ORDER BY created_at`
  const to = rows.map(r => r.email).filter(Boolean)
  if (!to.length) return 0
  const { provider, credentials } = emailCredentials(null, env)
  let sent = 0
  for (const t of to) {
    try {
      await sendEmail({ tenantId: null, provider, credentials, from: { name: 'Macaroonie testing', email: env.EMAIL_FROM }, to: t, subject, html })
      sent++
    } catch (err) { log?.warn?.({ err: err?.message }, 'a testing notice email wasn\'t sent') }
  }
  return sent
}

function runLines(run) {
  const where = [run.ref ? 'Branch ' + run.ref : null, run.sha ? 'commit ' + run.sha.slice(0, 7) : null].filter(Boolean).join(', ')
  return [(where + (run.title ? ': ' + run.title : '')) || null, run.result_line, ...failingLines(run.result)]
}

/** Up to five failing tests or checks of a run's result, one line each. */
export function failingLines(result) {
  const failing = result?.kind === 'tests' ? (result.failures || []).map(f => 'Failed: ' + (f.path || f.n) + ' (' + f.f + ')')
    : result?.kind === 'checks' ? (result.shells || []).flatMap(sh => sh.checks.filter(c => !c.ok).map(c => 'Failed in ' + (sh.shell || sh.job) + ': ' + c.text))
    : result?.kind === 'clock' ? (result.moments || []).flatMap(m => (m.failures || []).map(f => 'Failed at ' + m.label + ': ' + (f.path || f.n) + ' (' + f.f + ')'))
    : []
  const total = result?.kind === 'tests' ? Math.max(result.failures_total || 0, failing.length)
    : result?.kind === 'clock' ? Math.max((result.moments || []).reduce((n, m) => n + (m.failures_total || 0), 0), failing.length)
    : failing.length
  return [...failing.slice(0, 5), total > 5 ? 'and ' + (total - 5) + ' more on the run\'s page.' : null].filter(Boolean)
}
const runLinks = run => [
  { text: 'Open it on the Testing page', href: officeOrigin() + '/testing/runs/' + run.id },
  { text: 'On GitHub', href: runHtml(run.gh_run_id, run.gh_attempt) },
]

const NOTICES = {
  failing: run => ({ subject: 'Failing on main: ' + toolById(run.tool).name, heading: toolById(run.tool).name + ' failed on main after passing.' }),
  passing_again: run => ({ subject: 'Passing again on main: ' + toolById(run.tool).name, heading: toolById(run.tool).name + ' passed on main again.' }),
  deploy_failed: () => ({ subject: 'A deploy failed', heading: 'A deploy failed. The server may be part-way through it (new code on disk, migrations run, or the API reloaded): open the run to see the step it stopped at, and check the live site.' }),
  deploy_passed: () => ({ subject: 'Deploys pass again', heading: 'A deploy passed after the last one failed.' }),
}

/**
 * The mail on a change: each finished run of this repository, once, oldest
 * first. A run is claimed and its tool's state on main moved on in one
 * transaction (test_github.tool_states, locked while it is read), so a cycle
 * that stops after a claim leaves the state that claim decided.
 */
async function changeNotices(state, log, guard) {
  // GitHub's times are whole seconds: a run that finished in the second the key was saved counts as watched.
  const watching = state.watching_since ? new Date(Math.floor(new Date(state.watching_since).getTime() / 1000) * 1000) : null
  const runs = await systemSql`
    SELECT * FROM test_runs
    WHERE notified_at IS NULL AND NOT fork AND jobs_final AND finished_at IS NOT NULL
    ORDER BY created_at, id
    LIMIT 200`
  let mailed = 0
  for (const run of runs) {
    await guard()
    const notice = await withSystem(async tx => {
      const [g] = await tx`SELECT tool_states FROM test_github WHERE id = 1 FOR UPDATE`
      const states = g?.tool_states || {}
      const tool = toolById(run.tool)
      const outcome = outcomeOf(run.status)
      let notice = null
      let moved = null
      if (tool?.mail && outcome && onMain(run)) {
        const prev = states[run.tool] || null
        const older = prev && new Date(run.created_at) < new Date(prev.created_at)
        const told = watching && new Date(run.finished_at) >= watching
        if (tool.mail === 'deploy') {
          if (told && outcome === 'failed') notice = 'deploy_failed'
          else if (told && !older && outcome === 'passed' && prev?.state === 'failed') notice = 'deploy_passed'
        } else if (told && !older && prev && prev.state !== outcome) {
          notice = outcome === 'failed' ? 'failing' : 'passing_again'
        }
        if (!older) moved = { state: outcome, run: Number(run.gh_run_id), created_at: run.created_at }
      }
      const [claimed] = await tx`
        UPDATE test_runs SET notified_at = now(), notice = ${notice}
        WHERE id = ${run.id} AND notified_at IS NULL
        RETURNING id`
      if (!claimed) return null
      if (moved) {
        await tx`
          UPDATE test_github SET tool_states = jsonb_set(tool_states, ARRAY[${run.tool}::text], ${tx.json(moved)})
          WHERE id = 1`
      }
      return notice
    })
    if (notice) {
      const n = NOTICES[notice](run)
      await mailAdmins(n.subject, noticeHtml({ heading: n.heading, lines: runLines(run), links: runLinks(run) }), log)
      mailed++
    }
  }
  return mailed
}

/**
 * Runs past their tool's timeout, on any branch (never a fork's): marked, and
 * mailed once each. Only runs still followed (not jobs_final), and nothing on
 * a cycle whose GitHub read failed: a run it could not read is not stuck.
 */
async function stuckNotices(state, log, now, guard) {
  let mailed = 0
  for (const tool of tools()) {
    await systemSql`
      UPDATE test_runs SET stuck_at = now()
      WHERE tool = ${tool.id} AND NOT fork AND NOT jobs_final AND stuck_at IS NULL AND status IN ('queued', 'waiting', 'running')
        AND COALESCE(started_at, created_at) < ${new Date(now.getTime() - tool.timeoutMin * 60_000)}`
  }
  if (!state.watching_since) return 0
  await guard()
  const stuck = await systemSql`
    UPDATE test_runs SET stuck_notified_at = now()
    WHERE stuck_at IS NOT NULL AND stuck_notified_at IS NULL AND NOT fork AND NOT jobs_final AND status IN ('queued', 'waiting', 'running')
    RETURNING *`
  for (const run of stuck) {
    const name = toolById(run.tool)?.name || run.tool
    const limit = toolById(run.tool)?.timeoutMin
    const mins = Math.round((now - new Date(run.started_at || run.created_at)) / 60_000)
    await mailAdmins('Looks stuck: ' + name + (run.run_number ? ', run ' + run.run_number : ''),
      noticeHtml({
        heading: name + (run.run_number ? ' run ' + run.run_number : ' run') + ' has not finished after ' + mins + ' minutes'
          + (limit ? ' (its limit is ' + limit + ' minutes).' : '.'),
        lines: [...runLines(run), run.progress?.step ? 'Last seen at: ' + run.progress.step : null, 'GitHub cancels a job at its own timeout; a run waiting for a GitHub machine can wait longer. Cancel it on GitHub if it is not moving.'],
        links: runLinks(run),
      }), log)
    mailed++
  }
  return mailed
}

/**
 * A tool's workflow switched off on GitHub: mailed once per change of state,
 * claimed in test_github.workflows (its notified_state) before the mail, so
 * a cycle that stops after it never mails it again.
 */
async function workflowNotices(state, workflows, log, guard, gen) {
  const next = { ...workflows }
  let mailed = 0
  const byFile = new Map()
  for (const t of tools()) byFile.set(t.workflow, [...(byFile.get(t.workflow) || []), t.name])
  for (const [file, names] of byFile) {
    const wf = next[file]
    if (!wf) continue
    const want = wf.state === 'active' ? null : wf.state
    if ((wf.notified_state ?? null) === want) continue
    await guard()
    const [claimed] = await systemSql`
      UPDATE test_github SET workflows = jsonb_set(workflows, ARRAY[${file}::text],
        COALESCE(workflows -> ${file}::text, '{}'::jsonb) || ${systemSql.json({ id: wf.id ?? null, state: wf.state ?? null, notified_state: want })})
      WHERE id = 1 AND key_gen = ${gen} AND (workflows -> ${file}::text ->> 'notified_state') IS DISTINCT FROM ${want}::text
      RETURNING id`
    next[file] = { ...wf, notified_state: want }
    if (!claimed || !want || !state.watching_since) continue
    const why = wf.state === 'disabled_inactivity' ? 'GitHub switched it off after 60 days without activity on the repository.' : 'Someone switched it off on GitHub.'
    await mailAdmins('A test workflow is switched off on GitHub',
      noticeHtml({
        heading: file.replace('.github/workflows/', '') + ' (' + names.join(', ') + ') is switched off, so it will not run.',
        lines: [why, 'Switch it back on from its page on GitHub (the ... menu, Enable workflow).'],
        links: [{ text: 'The workflow on GitHub', href: 'https://github.com/' + REPOSITORY + '/actions/workflows/' + file.replace('.github/workflows/', '') }],
      }), log)
    mailed++
  }
  return { workflows: next, mailed }
}

/** A day as the mail writes it: '30 Jun 2027' (UK time). */
export const mailDay = d => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/London' })

/** The key's expiry within KEY_WARN_DAYS: mailed once for the key this cycle read with (gen), while it is still saved. */
async function keyNotice(state, log, now, guard, gen) {
  if (!state.key_expires_at || state.key_expiry_notified_at || Number(state.key_gen) !== gen) return 0
  const at = new Date(state.key_expires_at)
  if (at - now > KEY_WARN_DAYS * 86_400_000) return 0
  await guard()
  const [claimed] = await systemSql`
    UPDATE test_github SET key_expiry_notified_at = now()
    WHERE id = 1 AND key_expiry_notified_at IS NULL AND key_gen = ${gen}
      AND EXISTS (SELECT 1 FROM platform_secrets WHERE name = 'github_read_key')
    RETURNING id`
  if (!claimed) return 0
  const day = mailDay(at)
  await mailAdmins('The Testing page\'s GitHub key expires on ' + day,
    noticeHtml({
      heading: 'The read-only GitHub key saved on the Testing page expires on ' + day + '.',
      lines: ['Make a new fine-grained key (Actions: Read-only on ' + REPOSITORY + ') and save it on Testing, Settings. If no new key is saved by then, runs stop being recorded on that day.'],
      links: [{ text: 'Testing, Settings', href: officeOrigin() + '/testing/settings' }],
    }), log)
  return 1
}

// ── The cycle ───────────────────────────────────────────────────────────

/** The lease for one key's generation: taken when free, run out, or this process's. */
async function takeLease(gen) {
  await githubState()
  const [row] = await systemSql`
    UPDATE test_github SET lease_until = now() + make_interval(secs => ${LEASE_MS / 1000}), lease_by = ${ME}
    WHERE id = 1 AND key_gen = ${gen} AND (lease_until IS NULL OR lease_until < now() OR lease_by = ${ME})
    RETURNING *`
  return row || null
}

/** Renews the lease while it is still this process's and the key still the cycle's; LeaseLost otherwise. */
async function hold(gen) {
  const [row] = await systemSql`
    UPDATE test_github SET lease_until = now() + make_interval(secs => ${LEASE_MS / 1000})
    WHERE id = 1 AND lease_by = ${ME} AND lease_until > now() AND key_gen = ${gen}
    RETURNING id`
  if (!row) throw new LeaseLost()
}
const dropLease = () => systemSql`UPDATE test_github SET lease_until = NULL WHERE id = 1 AND lease_by = ${ME}`

/** One cycle of the test-runs job. */
export async function pollRuns({ log = null, now = new Date() } = {}) {
  let { key, gen } = await heldKey()
  if (!key) return { skipped: 'no-key' }
  const pre = await githubState()
  // The key was saved or removed since this process read it: read it again.
  if (Number(pre.key_gen) !== gen) ({ key, gen } = await heldKey({ fresh: true }))
  if (!key) return { skipped: 'no-key' }
  if (pre.backoff_until && new Date(pre.backoff_until) > now) return { skipped: 'rate-limit' }
  const state = await takeLease(gen)
  if (!state) return { skipped: 'lease' }
  const guard = () => hold(gen)
  const gh = github(key)
  const etags = { ...(state.etags || {}) }
  let workflows = { ...(state.workflows || {}) }
  const out = { runs: 0, followed: 0, mailed: 0 }
  let failure = null
  let backoff = null
  let lost = false
  try {
    // 1. The workflows' states.
    if (!workflows._read_at || now - new Date(workflows._read_at) >= WORKFLOWS_EVERY_MS) {
      await guard()
      const r = await gh.workflows({ etag: etags.workflows })
      if (!r.notModified) {
        for (const wf of r.workflows) {
          const file = String(wf.path || '')
          if (!/^\.github\/workflows\/[A-Za-z0-9_.-]+\.ya?ml$/.test(file)) continue
          workflows[file] = { id: int(wf.id), state: cut(wf.state, 40), notified_state: workflows[file]?.notified_state ?? null }
        }
        etags.workflows = r.etag
      }
      workflows._read_at = now.toISOString()
    }

    // 2. Each workflow's latest runs.
    const seen = new Set()
    const listed = new Map()
    for (const t of tools()) if (!t.jobName && !listed.has(t.workflow)) listed.set(t.workflow, t)
    for (const [file, tool] of listed) {
      const name = file.replace('.github/workflows/', '')
      const etagKey = 'runs:' + name
      const known = new Set((await systemSql`
        SELECT gh_run_id FROM test_runs WHERE tool = ${tool.id} ORDER BY created_at DESC LIMIT 500`).map(x => Number(x.gh_run_id)))
      await guard()
      const r = await gh.runs(name, {
        perPage: PER_PAGE,
        etag: known.size ? etags[etagKey] : null,
        maxPages: CATCH_UP_PAGES,
        // Catching up after a gap: older pages only while none of the runs
        // read so far is one already recorded. The first read takes page 1.
        more: rs => known.size > 0 && rs.length >= PER_PAGE && !rs.some(x => known.has(int(x.id))),
      })
      if (r.notModified) continue
      for (const run of r.runs) {
        const written = await writeRun(fieldsOf(tool, run))
        if (!written) continue
        seen.add(tool.id + ':' + int(run.id))
        if (written.changed) out.runs++
      }
      etags[etagKey] = r.etag
    }

    // 3. Follow this repository's runs: unfinished first, then finished ones not yet read.
    const open = await systemSql`
      SELECT * FROM test_runs
      WHERE NOT jobs_final AND NOT fork AND tool <> 'builds'
      ORDER BY (status IN ('queued', 'waiting', 'running')) DESC, jobs_read_at NULLS FIRST, created_at DESC
      LIMIT ${FOLLOW_MAX}`
    const began = Date.now()
    for (const row of open) {
      if (Date.now() - began > FOLLOW_BUDGET_MS) break     // the rest on the next cycle
      try {
        await follow(gh, row, seen, guard)
        out.followed++
      } catch (err) {
        if (err instanceof LeaseLost) throw err
        if (err instanceof GitHubError && (err.kind === 'rate' || err.kind === 'key')) throw err
        // One run that can't be read (gone, a bad answer) doesn't stop the rest.
        // A run GitHub no longer has is closed (an unfinished one as
        // cancelled); a finished one that keeps failing is closed with its
        // error after READ_TRIES cycles.
        const gone = err instanceof GitHubError && err.kind === 'not_found'
        const going = UNFINISHED.includes(row.status)
        const close = gone || (!going && (row.read_tries || 0) + 1 >= READ_TRIES)
        const cancel = gone && going
        const message = cancel ? 'GitHub no longer has this run (it was deleted, or the key can\'t see it), so it is closed as cancelled.'
          : err instanceof GitHubError ? err.message : 'An unexpected error reading it.'
        await systemSql`
          UPDATE test_runs SET error = ${cut(message, 300)},
            jobs_read_at = now(), jobs_final = ${close},
            read_tries = read_tries + ${!going && !gone ? 1 : 0},
            status = CASE WHEN ${cancel} AND status IN ('queued', 'waiting', 'running') THEN 'cancelled' ELSE status END,
            waiting_reason = CASE WHEN ${cancel} AND status IN ('queued', 'waiting', 'running') THEN NULL ELSE waiting_reason END,
            finished_at = CASE WHEN ${cancel} AND status IN ('queued', 'waiting', 'running') THEN now() ELSE finished_at END,
            updated_at = now()
          WHERE id = ${row.id} AND gh_attempt = ${row.gh_attempt}`
        // The deploy's builds row is written only from its CI run, so it closes with it.
        if (close && row.tool === 'ci') await systemSql`
          UPDATE test_runs SET jobs_final = true, jobs_read_at = now(),
            error = CASE WHEN ${gone} AND status IN ('queued', 'waiting', 'running') THEN ${cut(message, 300)} ELSE error END,
            status = CASE WHEN ${gone} AND status IN ('queued', 'waiting', 'running') THEN 'cancelled' ELSE status END,
            waiting_reason = CASE WHEN ${gone} AND status IN ('queued', 'waiting', 'running') THEN NULL ELSE waiting_reason END,
            finished_at = CASE WHEN ${gone} AND status IN ('queued', 'waiting', 'running') THEN now() ELSE finished_at END,
            updated_at = now()
          WHERE tool = 'builds' AND gh_run_id = ${row.gh_run_id} AND gh_attempt = ${row.gh_attempt} AND NOT jobs_final`
        if (!(err instanceof GitHubError)) log?.warn?.({ err: err?.message, run: row.gh_run_id }, 'test run not followed')
      }
    }
  } catch (err) {
    if (err instanceof LeaseLost) lost = true
    else if (err instanceof GitHubError) {
      failure = err.message
      if (err.kind === 'rate') backoff = err.resetAt
    } else {
      failure = 'An unexpected error: ' + String(err?.message || err).slice(0, 200)
      log?.warn?.({ err: err?.message }, 'test runs poll failed')
    }
  }

  if (lost) return { ...out, skipped: 'lease-lost' }
  try {
    // 4 to 6. Notices, from what is recorded (also after a failed read, but
    // no stuck runs then). The key's expiry as GitHub reported it on this
    // cycle's answers, for this cycle's key only.
    await guard()
    if (gh.meta.expiresAt) await systemSql`UPDATE test_github SET key_expires_at = ${gh.meta.expiresAt} WHERE id = 1 AND key_gen = ${gen}`
    const st = await githubState()
    if (!failure) out.mailed += await stuckNotices(st, log, now, guard)
    out.mailed += await changeNotices(st, log, guard)
    const wf = await workflowNotices(st, workflows, log, guard, gen)
    workflows = wf.workflows
    out.mailed += wf.mailed
    out.mailed += await keyNotice(st, log, now, guard, gen)
    await systemSql`DELETE FROM test_runs WHERE created_at < now() - make_interval(months => ${KEEP_MONTHS})`
    await pruneResults()
    // Only while this process still holds the lease for this key.
    await systemSql`
      UPDATE test_github SET
        polled_at = now(), key_checked_at = now(),
        poll_error = ${failure}, poll_error_at = ${failure ? new Date() : null},
        backoff_until = ${backoff},
        rate_remaining = ${gh.meta.rateRemaining},
        etags = ${systemSql.json(etags)}, workflows = ${systemSql.json(workflows)}
      WHERE id = 1 AND lease_by = ${ME} AND key_gen = ${gen}`
  } catch (err) {
    if (!(err instanceof LeaseLost)) throw err
    lost = true
  } finally {
    await dropLease()
  }
  if (lost) return { ...out, skipped: 'lease-lost' }
  return failure ? { ...out, error: failure } : out
}

// ── Reading, for the routes ─────────────────────────────────────────────

const RUN_FIELDS = () => systemSql`
  id, tool, workflow, gh_run_id, gh_attempt, run_number, fork, trigger, actor, ref, sha, pr_number, title,
  status, waiting_reason, progress, created_at, started_at, finished_at, stuck_at, result_line, error, notice`

/** A run as the pages show it, with GitHub's links built from its ids. */
export function shapeRun(r) {
  // A queued run has no duration yet, whatever start time GitHub gave it.
  const duration = r.started_at && r.status !== 'queued'
    ? Math.max(0, Math.round(((r.finished_at ? new Date(r.finished_at) : new Date()) - new Date(r.started_at)) / 1000)) : null
  return {
    ...r,
    gh_run_id: Number(r.gh_run_id),
    stuck: !!r.stuck_at && UNFINISHED.includes(r.status),
    duration_s: duration,
    links: {
      run: runHtml(r.gh_run_id, r.gh_attempt),
      commit: r.sha && !r.fork ? commitHtml(r.sha) : null,
      pr: r.pr_number && !r.fork ? prHtml(r.pr_number) : null,
    },
  }
}

/** Why nothing is being recorded, or when it last was. */
export async function watchStatus() {
  const [key] = await systemSql`SELECT hint FROM platform_secrets WHERE name = 'github_read_key'`
  const g = await githubState()
  return {
    key_saved: !!key,
    watching_since: key ? g.watching_since : null,
    polled_at: g.polled_at,
    poll_error: g.poll_error,
    poll_error_at: g.poll_error_at,
    backoff_until: g.backoff_until,
    rate_remaining: g.rate_remaining,
    key_expires_at: key ? g.key_expires_at : null,
  }
}

/**
 * Each tool's figures over a window: the one count of runs the Tools tab's
 * last 30 days and the trends (testingTrends.js) share. Only this
 * repository's runs (a fork's are counted apart), only finished ones, by
 * when they were made (from <= created_at < to): runs, passed, failed
 * (FAILED_STATUSES), the same on main (pushes, schedules and runs started by hand, never pull
 * requests), and the median and p90 seconds of the runs that passed or
 * failed, from their start to their finish. A Map tool -> row; a tool with
 * no run has none.
 */
export async function toolFigures({ from, to }) {
  const rows = await systemSql`
    WITH r AS (
      SELECT tool, status,
        (ref = 'main' AND trigger NOT IN ('pull_request', 'pull_request_target')) AS main,
        CASE WHEN status IN ('passed', 'failed') AND started_at IS NOT NULL AND finished_at >= started_at
          THEN extract(epoch FROM finished_at - started_at) END AS secs
      FROM test_runs
      WHERE NOT fork AND finished_at IS NOT NULL AND created_at >= ${from} AND created_at < ${to}
    )
    SELECT tool,
      count(*)::int AS runs,
      count(*) FILTER (WHERE status = 'passed')::int AS passed,
      count(*) FILTER (WHERE status = ANY(${FAILED_STATUSES}))::int AS failed,
      count(*) FILTER (WHERE main)::int AS main_runs,
      count(*) FILTER (WHERE main AND status = 'passed')::int AS main_passed,
      count(*) FILTER (WHERE main AND status = ANY(${FAILED_STATUSES}))::int AS main_failed,
      count(secs)::int AS timed,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY secs) AS median_s,
      percentile_cont(0.9) WITHIN GROUP (ORDER BY secs) AS p90_s
    FROM r GROUP BY tool`
  return new Map(rows.map(r => [r.tool, r]))
}

/** How many days the Tools tab's figures cover (the trends' default window). */
export const TOOLS_DAYS = 30

/**
 * Each tool's state on main as the mail on a change keeps it
 * (test_github.tool_states, moved on with each run's claim in
 * changeNotices()): [{ tool, state ('passed' or 'failed'), run }] in the
 * tools' order, run being the row that set it (null once pruned). The
 * weekly mail's "Failing on main now" reads it, so the two mails never
 * disagree.
 */
export async function statesOnMain() {
  const g = await githubState()
  const states = g?.tool_states || {}
  const out = []
  for (const t of tools()) {
    const st = states[t.id]
    if (!st?.state) continue
    const [run] = await systemSql`
      SELECT id, tool, status, result_line, result, created_at FROM test_runs
      WHERE tool = ${t.id} AND gh_run_id = ${st.run} AND NOT fork
      ORDER BY id DESC LIMIT 1`
    out.push({ tool: t.id, state: st.state, run: run || null })
  }
  return out
}

/** The Tools tab: each tool, its workflow's state, its latest run, its state on main and its last 30 days. */
export async function toolsOverview({ now = new Date() } = {}) {
  const g = await githubState()
  const latest = await systemSql`
    SELECT DISTINCT ON (tool) ${RUN_FIELDS()} FROM test_runs WHERE NOT fork ORDER BY tool, created_at DESC, id DESC`
  const latestMain = await systemSql`
    SELECT DISTINCT ON (tool) ${RUN_FIELDS()} FROM test_runs
    WHERE NOT fork AND ref = 'main' AND trigger NOT IN ('pull_request', 'pull_request_target') AND finished_at IS NOT NULL
    ORDER BY tool, created_at DESC, id DESC`
  const to = new Date(now)
  const from = new Date(to.getTime() - TOOLS_DAYS * 86_400_000)
  const C = await toolFigures({ from, to })
  const forks = await systemSql`
    SELECT tool, count(*)::int AS forks FROM test_runs
    WHERE fork AND created_at >= ${from} AND created_at < ${to} GROUP BY tool`
  const by = (rows) => new Map(rows.map(r => [r.tool, r]))
  const L = by(latest); const M = by(latestMain); const F = by(forks)
  return {
    watch: await watchStatus(),
    tools: tools().map(t => {
      const wf = g.workflows?.[t.workflow]
      return {
        id: t.id, name: t.name, about: t.about, workflow: t.workflow, job: t.jobName, trigger: t.trigger, dispatch: t.dispatch, every: t.every,
        timeout_min: t.timeoutMin, html: t.html, result: t.result,
        workflow_state: wf?.state || null,
        latest: L.get(t.id) ? shapeRun(L.get(t.id)) : null,
        latest_main: M.get(t.id) ? shapeRun(M.get(t.id)) : null,
        last_30_days: { runs: C.get(t.id)?.runs || 0, passed: C.get(t.id)?.passed || 0, failed: C.get(t.id)?.failed || 0, forks: F.get(t.id)?.forks || 0 },
      }
    }),
  }
}

// How far back a scheduled run is looked for: its night or its week, and six
// hours more. GitHub may start one an hour or more late, and the page may be
// open just before the next starts.
export const SCHEDULED_HOURS = { night: 30, week: 7 * 24 + 6 }

/**
 * The Platform page's "Scheduled tests": each tool that runs on a schedule
 * (tools.js every: CI and the fake clock weekly, the simulator nightly), its
 * latest run that the schedule started in its last night or week, never a
 * fork's. With no key nothing is recorded, so key_saved says so rather than
 * "no run".
 */
export async function scheduledTests({ now = new Date() } = {}) {
  const [key] = await systemSql`SELECT 1 FROM platform_secrets WHERE name = 'github_read_key'`
  const scheduled = tools().filter(t => t.every)
  const rows = key && scheduled.length ? await systemSql`
    SELECT DISTINCT ON (tool) ${RUN_FIELDS()} FROM test_runs
    WHERE NOT fork AND trigger = 'schedule' AND tool = ANY(${scheduled.map(t => t.id)}) AND created_at <= ${now}
    ORDER BY tool, created_at DESC, id DESC` : []
  const R = new Map(rows.map(r => [r.tool, r]))
  return {
    key_saved: !!key,
    tools: scheduled.map(t => {
      const r = R.get(t.id)
      const inTime = r && now - new Date(r.created_at) < SCHEDULED_HOURS[t.every] * 3_600_000
      return { id: t.id, name: t.name, every: t.every, run: inTime ? shapeRun(r) : null }
    }),
  }
}

/** The Runs tab: newest first, with filters, a page at a time. */
export async function listRuns({ tool = null, status = null, branch = null, forks = 'hide', offset = 0, limit = 50 } = {}) {
  const w = [systemSql`true`]
  if (tool) w.push(systemSql`tool = ${tool}`)
  if (status === 'stuck') w.push(systemSql`stuck_at IS NOT NULL AND status IN ('queued', 'waiting', 'running')`)
  else if (status === 'unfinished') w.push(systemSql`status IN ('queued', 'waiting', 'running')`)
  else if (status) w.push(systemSql`status = ${status}`)
  if (branch) w.push(systemSql`ref = ${branch}`)
  if (forks === 'hide') w.push(systemSql`NOT fork`)
  else if (forks === 'only') w.push(systemSql`fork`)
  const where = w.reduce((a, b) => systemSql`${a} AND ${b}`)
  const rows = await systemSql`
    SELECT ${RUN_FIELDS()} FROM test_runs WHERE ${where}
    ORDER BY created_at DESC, id DESC LIMIT ${limit + 1} OFFSET ${offset}`
  const [{ forks: forkCount }] = await systemSql`
    SELECT count(*)::int AS forks FROM test_runs WHERE fork AND created_at > now() - interval '30 days'`
  return {
    runs: rows.slice(0, limit).map(shapeRun),
    next: rows.length > limit ? offset + limit : null,
    forks_30_days: forkCount,
    watch: await watchStatus(),
  }
}

/** A run's page: everything recorded, jobs and steps and the result included. */
export async function getRun(id) {
  const [row] = await systemSql`
    SELECT ${RUN_FIELDS()}, gh_status, gh_conclusion, jobs, jobs_read_at, jobs_final, result, result_read_at, notified_at, stuck_notified_at, seen_at, updated_at
    FROM test_runs WHERE id = ${id}`
  if (!row) return null
  const tool = toolById(row.tool)
  return {
    ...shapeRun(row),
    tool_name: tool?.name || row.tool,
    tool_html: tool?.html || null,
    // The suite and script a Windows run's checks link to (the Tests tab's file page).
    tool_suite: tool?.suite || null,
    tool_script: tool?.script || null,
    jobs: row.fork ? [] : row.jobs || [],
  }
}

const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g

/**
 * A job's log tail for the run page, read on demand: only a job of one of
 * this repository's runs, never a fork's. { text, partial, html } or { error, status }.
 */
export async function runLog(id, jobId) {
  const [row] = await systemSql`SELECT id, fork, gh_run_id, jobs FROM test_runs WHERE id = ${id}`
  if (!row) return { status: 404, error: 'No such run.' }
  if (row.fork) return { status: 403, error: 'A run from a fork is counted only: its log is never read here.' }
  const job = (row.jobs || []).find(j => Number(j.id) === Number(jobId))
  if (!job) return { status: 404, error: 'That job isn\'t one of this run\'s.' }
  if (job.status !== 'completed') return { status: 409, error: 'GitHub has no log for this job until it finishes.' }
  if (job.conclusion === 'skipped') return { status: 409, error: 'This job was skipped, so it has no log.' }
  const { key } = await heldKey()
  if (!key) return { status: 409, error: 'No GitHub key is saved, so logs can\'t be read. Save one on the Settings tab.' }
  const g = await githubState()
  if (g.backoff_until && new Date(g.backoff_until) > new Date()) {
    return { status: 503, error: 'GitHub\'s rate limit was reached. Try again after ' + new Date(g.backoff_until).toISOString().slice(11, 16) + ' UTC.' }
  }
  try {
    const log = await github(key).jobLog(job.id, { keep: SHOW_LOG_BYTES })
    return { text: log.text.replace(ANSI, ''), partial: log.partial, html: job.html || jobHtml(row.gh_run_id, job.id) }
  } catch (err) {
    if (!(err instanceof GitHubError)) throw err
    if (err.kind === 'rate' && err.resetAt) await systemSql`UPDATE test_github SET backoff_until = ${err.resetAt} WHERE id = 1`
    if (err.kind !== 'not_found') return { status: 502, error: err.message }
    // GitHub keeps logs 90 days: past that, it has deleted it; before, it never had one.
    const old = job.completed_at && Date.now() - new Date(job.completed_at) > 85 * 86_400_000
    return { status: 502, error: old ? 'GitHub no longer has this log (logs are kept 90 days).' : 'GitHub has no log for this job.' }
  }
}
