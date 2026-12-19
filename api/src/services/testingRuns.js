// src/services/testingRuns.js
//
// Every run of the test tools' GitHub workflows and of the deploy, recorded
// and followed (docs/TESTING.md Part 1, sections 5 to 7, wave 1; migration
// 374). pollRuns() runs each cycle of the test-runs job (jobs/test-runs.js),
// under a lease in test_github so one API process at a time polls (rule 16),
// and only while a read-only GitHub key is saved (services/testingKey.js).
// Platform tables: system mode, no tenant in them.
//
// Each cycle:
//   1. the workflows' states (every WORKFLOWS_EVERY_MS): a tool's workflow
//      switched off on GitHub is mailed once;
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
//      give the deploy's builds their rows (the job `builds` of ci.yml);
//   4. stuck runs (past their tool's timeout), mailed once;
//   5. the mail on a change, once per run (notified_at): a tool's state on
//      main flips (fails after passing, passes again), a deploy fails or
//      passes after failing. Runs that finished before the key was saved are
//      recorded without mail;
//   6. the key's expiry within KEY_WARN_DAYS, mailed once; runs older than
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
import { githubKey, githubState } from './testingKey.js'
import { github, GitHubError } from '../testing/github.js'
import { tools, toolById, jobsNamed, runHtml, jobHtml, commitHtml, prHtml, REPOSITORY } from '../testing/tools.js'
import { readJobResults, combineResults } from '../testing/resultLine.js'
import { writeResults, dropResults, pruneResults } from './testingResults.js'

export const LEASE_MS = 3 * 60_000
export const KEEP_MONTHS = 13
export const KEY_WARN_DAYS = 14
export const FOLLOW_MAX = 15
export const PER_PAGE = 20
export const CATCH_UP_PAGES = 5
export const WORKFLOWS_EVERY_MS = 5 * 60_000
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

/** A run's outcome for the mail on a change: 'passed', 'failed' or null (it changes nothing). */
export function outcomeOf(status) {
  if (status === 'passed') return 'passed'
  if (status === 'failed' || status === 'timed_out' || status === 'could_not_start') return 'failed'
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
    await dropResults(old.id)
    await systemSql`
      UPDATE test_runs SET
        gh_attempt = ${f.gh_attempt}, actor = ${f.actor}, status = ${f.status}, waiting_reason = ${f.waiting_reason},
        gh_status = ${f.gh_status}, gh_conclusion = ${f.gh_conclusion}, started_at = ${f.started_at}, finished_at = ${f.finished_at},
        jobs = '[]', jobs_read_at = NULL, jobs_final = fork, progress = NULL,
        result = NULL, result_line = NULL, result_read_at = NULL, error = NULL,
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
async function follow(gh, row, seen) {
  const tool = toolById(row.tool)
  if (!tool || row.fork) {
    // A tool taken out of the code, or a fork: nothing to follow.
    await systemSql`UPDATE test_runs SET jobs_final = true WHERE id = ${row.id}`
    return
  }
  let current = row
  // A run still going that this cycle's list didn't show: ask for it.
  if (!seen.has(row.tool + ':' + row.gh_run_id) && UNFINISHED.includes(row.status)) {
    const r = await gh.run(row.gh_run_id)
    if (isFork(r)) return                       // never read a fork's jobs, whatever the row says
    await writeRun(fieldsOf(tool, r))
    ;[current] = await systemSql`SELECT * FROM test_runs WHERE id = ${row.id}`
  }
  const jobs = compactJobs(current.gh_run_id, await gh.jobs(current.gh_run_id, current.gh_attempt))
  const finished = !UNFINISHED.includes(current.status)
  let result = current.result
  let resultLine = current.result_line
  let error = null
  let readAt = current.result_read_at
  let entries = null
  if (finished && !readAt) {
    resultLine = jobsLine(current.status, jobs)
    if (tool.result) {
      // Every job the tool's results come from, each matrix job of it too.
      const reading = tool.resultJobs.flatMap(n => jobsNamed(jobs, n)).filter(j => j.conclusion && j.conclusion !== 'skipped')
      entries = []
      for (const job of reading) {
        try {
          const log = await gh.jobLog(job.id)
          entries.push({ job: job.name, ...readJobResults(log.text, tool.result) })
        } catch (err) {
          if (err instanceof GitHubError && err.kind === 'rate') throw err
          entries.push({ job: job.name, error: 'Couldn\'t read the result from the log: ' + (err instanceof GitHubError ? err.message : 'an unexpected error.') })
        }
      }
      if (entries.length) {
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
    readAt = new Date()
  }
  await withSystem(async tx => {
    if (entries && result && (tool.result === 'tests' || tool.result === 'checks')) {
      await writeResults(tx, current, tool, tool.result, entries, onMain(current))
    }
    await tx`
      UPDATE test_runs SET
        jobs = ${tx.json(jobs)}, progress = ${tx.json(progressOf(jobs))}, jobs_read_at = now(),
        jobs_final = ${finished}, result = ${result ? tx.json(result) : null}, result_line = ${resultLine},
        result_read_at = ${readAt}, error = ${error}, updated_at = now()
      WHERE id = ${current.id}`
  })
  if (tool.id === 'ci') {
    const builds = toolById('builds')
    const job = builds && jobNamed(jobs, builds.jobName)
    if (job) await writeBuildsRow({ ...current }, job)
  }
}

// ── Mail ────────────────────────────────────────────────────────────────

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

/** A mail's body: a heading, plain lines and links (every text escaped). */
export function noticeHtml({ heading, lines = [], links = [] }) {
  return '<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;color:#111827">'
    + '<p><strong>' + esc(heading) + '</strong></p>'
    + lines.filter(Boolean).map(l => '<p>' + esc(l) + '</p>').join('')
    + (links.length ? '<p>' + links.map(l => '<a href="' + esc(l.href) + '">' + esc(l.text) + '</a>').join(' &middot; ') + '</p>' : '')
    + '<p style="color:#6b7280;font-size:13px">Sent by the Testing page to platform admins, once for this change.</p></div>'
}

async function mailAdmins(subject, html, log) {
  const rows = await systemSql`SELECT email FROM platform_admins WHERE is_active ORDER BY created_at`
  const to = rows.map(r => r.email).filter(Boolean)
  if (!to.length) return 0
  const { provider, credentials } = emailCredentials(null, env)
  let sent = 0
  for (const t of to) {
    try {
      await sendEmail({ provider, credentials, from: { name: 'Macaroonie testing', email: env.EMAIL_FROM }, to: t, subject, html })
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
    : []
  const total = result?.kind === 'tests' ? Math.max(result.failures_total || 0, failing.length) : failing.length
  return [...failing.slice(0, 5), total > 5 ? 'and ' + (total - 5) + ' more on the run\'s page.' : null].filter(Boolean)
}
const runLinks = run => [
  { text: 'Open it on the Testing page', href: officeOrigin() + '/testing/runs/' + run.id },
  { text: 'On GitHub', href: runHtml(run.gh_run_id, run.gh_attempt) },
]

const NOTICES = {
  failing: run => ({ subject: 'Failing on main: ' + toolById(run.tool).name, heading: toolById(run.tool).name + ' failed on main after passing.' }),
  passing_again: run => ({ subject: 'Passing again on main: ' + toolById(run.tool).name, heading: toolById(run.tool).name + ' passed on main again.' }),
  deploy_failed: () => ({ subject: 'A deploy failed', heading: 'A deploy failed. The server kept the version it had before the failing step.' }),
  deploy_passed: () => ({ subject: 'Deploys pass again', heading: 'A deploy passed after the last one failed.' }),
}

/** The mail on a change: each finished run of this repository, once, oldest first. */
async function changeNotices(state, log) {
  const states = { ...(state.tool_states || {}) }
  // GitHub's times are whole seconds: a run that finished in the second the key was saved counts as watched.
  const watching = state.watching_since ? new Date(Math.floor(new Date(state.watching_since).getTime() / 1000) * 1000) : null
  const runs = await systemSql`
    SELECT * FROM test_runs
    WHERE notified_at IS NULL AND NOT fork AND jobs_final AND finished_at IS NOT NULL
    ORDER BY created_at, id
    LIMIT 200`
  let mailed = 0
  for (const run of runs) {
    const tool = toolById(run.tool)
    const outcome = outcomeOf(run.status)
    let notice = null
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
      if (!older) states[run.tool] = { state: outcome, run: Number(run.gh_run_id), created_at: run.created_at }
    }
    const [claimed] = await systemSql`
      UPDATE test_runs SET notified_at = now(), notice = ${notice}
      WHERE id = ${run.id} AND notified_at IS NULL
      RETURNING id`
    if (claimed && notice) {
      const n = NOTICES[notice](run)
      await mailAdmins(n.subject, noticeHtml({ heading: n.heading, lines: runLines(run), links: runLinks(run) }), log)
      mailed++
    }
  }
  return { states, mailed }
}

/** Runs past their tool's timeout: marked, and mailed once each. */
async function stuckNotices(state, log, now) {
  let mailed = 0
  for (const tool of tools()) {
    await systemSql`
      UPDATE test_runs SET stuck_at = now()
      WHERE tool = ${tool.id} AND NOT fork AND stuck_at IS NULL AND status IN ('queued', 'waiting', 'running')
        AND COALESCE(started_at, created_at) < ${new Date(now.getTime() - tool.timeoutMin * 60_000)}`
  }
  if (!state.watching_since) return 0
  const stuck = await systemSql`
    UPDATE test_runs SET stuck_notified_at = now()
    WHERE stuck_at IS NOT NULL AND stuck_notified_at IS NULL AND NOT fork AND status IN ('queued', 'waiting', 'running')
    RETURNING *`
  for (const run of stuck) {
    const tool = toolById(run.tool)
    const mins = Math.round((now - new Date(run.started_at || run.created_at)) / 60_000)
    await mailAdmins('A ' + (tool?.name || run.tool) + ' run looks stuck',
      noticeHtml({
        heading: (tool?.name || run.tool) + ' run ' + (run.run_number ? '#' + run.run_number + ' ' : '') + 'has not finished after ' + mins + ' minutes (its limit is ' + (tool?.timeoutMin ?? '?') + ').',
        lines: [...runLines(run), run.progress?.step ? 'Last seen at: ' + run.progress.step : null, 'GitHub cancels a job at its own timeout; a run waiting for a runner can wait longer. Cancel it on GitHub if it is not moving.'],
        links: runLinks(run),
      }), log)
    mailed++
  }
  return mailed
}

/** A tool's workflow switched off on GitHub: mailed once per change of state. */
async function workflowNotices(state, workflows, log) {
  const next = { ...workflows }
  let mailed = 0
  const byFile = new Map()
  for (const t of tools()) byFile.set(t.workflow, [...(byFile.get(t.workflow) || []), t.name])
  for (const [file, names] of byFile) {
    const wf = next[file]
    if (!wf) continue
    if (wf.state === 'active') { if (wf.notified_state) next[file] = { ...wf, notified_state: null }; continue }
    if (wf.notified_state === wf.state) continue
    next[file] = { ...wf, notified_state: wf.state }
    if (!state.watching_since) continue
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

async function keyNotice(state, log, now) {
  if (!state.key_expires_at || state.key_expiry_notified_at) return 0
  const at = new Date(state.key_expires_at)
  if (at - now > KEY_WARN_DAYS * 86_400_000) return 0
  const [claimed] = await systemSql`
    UPDATE test_github SET key_expiry_notified_at = now() WHERE id = 1 AND key_expiry_notified_at IS NULL RETURNING id`
  if (!claimed) return 0
  const day = at.toISOString().slice(0, 10)
  await mailAdmins('The Testing page\'s GitHub key expires on ' + day,
    noticeHtml({
      heading: 'The read-only GitHub key saved on the Testing page expires on ' + day + '.',
      lines: ['Make a new fine-grained key (Actions: Read-only on the repository) and save it on Testing, Settings. Until then runs stop being recorded when it expires.'],
      links: [{ text: 'Testing, Settings', href: officeOrigin() + '/testing/settings' }],
    }), log)
  return 1
}

// ── The cycle ───────────────────────────────────────────────────────────

async function takeLease() {
  await githubState()
  const [row] = await systemSql`
    UPDATE test_github SET lease_until = now() + make_interval(secs => ${LEASE_MS / 1000}), lease_by = ${ME}
    WHERE id = 1 AND (lease_until IS NULL OR lease_until < now() OR lease_by = ${ME})
    RETURNING *`
  return row || null
}
const dropLease = () => systemSql`UPDATE test_github SET lease_until = NULL WHERE id = 1 AND lease_by = ${ME}`

/** One cycle of the test-runs job. */
export async function pollRuns({ log = null, now = new Date() } = {}) {
  const key = await githubKey()
  if (!key) return { skipped: 'no-key' }
  const pre = await githubState()
  if (pre.backoff_until && new Date(pre.backoff_until) > now) return { skipped: 'rate-limit' }
  const state = await takeLease()
  if (!state) return { skipped: 'lease' }
  const gh = github(key)
  const etags = { ...(state.etags || {}) }
  let workflows = { ...(state.workflows || {}) }
  const out = { runs: 0, followed: 0, mailed: 0 }
  let failure = null
  let backoff = null
  try {
    // 1. The workflows' states.
    if (!workflows._read_at || now - new Date(workflows._read_at) >= WORKFLOWS_EVERY_MS) {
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
    for (const row of open) {
      try {
        await follow(gh, row, seen)
        out.followed++
      } catch (err) {
        if (err instanceof GitHubError && (err.kind === 'rate' || err.kind === 'key')) throw err
        // One run that can't be read (gone, a bad answer) doesn't stop the rest.
        await systemSql`
          UPDATE test_runs SET error = ${cut(err instanceof GitHubError ? err.message : 'An unexpected error reading it.', 300)},
            jobs_read_at = now(), jobs_final = ${err instanceof GitHubError && err.kind === 'not_found'}, updated_at = now()
          WHERE id = ${row.id}`
        if (!(err instanceof GitHubError)) log?.warn?.({ err: err?.message, run: row.gh_run_id }, 'test run not followed')
      }
    }
  } catch (err) {
    if (err instanceof GitHubError) {
      failure = err.message
      if (err.kind === 'rate') backoff = err.resetAt
    } else {
      failure = 'An unexpected error: ' + String(err?.message || err).slice(0, 200)
      log?.warn?.({ err: err?.message }, 'test runs poll failed')
    }
  }

  try {
    // 4 to 6. Notices, from what is recorded (also after a failed read).
    // The key's expiry as GitHub reported it on this cycle's answers.
    if (gh.meta.expiresAt) await systemSql`UPDATE test_github SET key_expires_at = ${gh.meta.expiresAt} WHERE id = 1`
    const st = await githubState()
    out.mailed += await stuckNotices(st, log, now)
    const change = await changeNotices(st, log)
    out.mailed += change.mailed
    const wf = await workflowNotices(st, workflows, log)
    workflows = wf.workflows
    out.mailed += wf.mailed
    out.mailed += await keyNotice(st, log, now)
    await systemSql`DELETE FROM test_runs WHERE created_at < now() - make_interval(months => ${KEEP_MONTHS})`
    await pruneResults()
    await systemSql`
      UPDATE test_github SET
        polled_at = now(), key_checked_at = now(),
        poll_error = ${failure}, poll_error_at = ${failure ? new Date() : null},
        backoff_until = ${backoff},
        rate_remaining = ${gh.meta.rateRemaining},
        etags = ${systemSql.json(etags)}, workflows = ${systemSql.json(workflows)}, tool_states = ${systemSql.json(change.states)}
      WHERE id = 1`
  } finally {
    await dropLease()
  }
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

/** The Tools tab: each tool, its workflow's state, its latest run, its state on main and its last 30 days. */
export async function toolsOverview() {
  const g = await githubState()
  const latest = await systemSql`
    SELECT DISTINCT ON (tool) ${RUN_FIELDS()} FROM test_runs WHERE NOT fork ORDER BY tool, created_at DESC, id DESC`
  const latestMain = await systemSql`
    SELECT DISTINCT ON (tool) ${RUN_FIELDS()} FROM test_runs
    WHERE NOT fork AND ref = 'main' AND trigger NOT IN ('pull_request', 'pull_request_target') AND finished_at IS NOT NULL
    ORDER BY tool, created_at DESC, id DESC`
  const counts = await systemSql`
    SELECT tool, count(*)::int AS runs,
      count(*) FILTER (WHERE status = 'passed')::int AS passed,
      count(*) FILTER (WHERE status IN ('failed', 'timed_out', 'could_not_start'))::int AS failed,
      count(*) FILTER (WHERE fork)::int AS forks
    FROM test_runs WHERE created_at > now() - interval '30 days' GROUP BY tool`
  const by = (rows) => new Map(rows.map(r => [r.tool, r]))
  const L = by(latest); const M = by(latestMain); const C = by(counts)
  return {
    watch: await watchStatus(),
    tools: tools().map(t => {
      const wf = g.workflows?.[t.workflow]
      return {
        id: t.id, name: t.name, about: t.about, workflow: t.workflow, job: t.jobName, trigger: t.trigger, dispatch: t.dispatch,
        timeout_min: t.timeoutMin, html: t.html, result: t.result,
        workflow_state: wf?.state || null,
        latest: L.get(t.id) ? shapeRun(L.get(t.id)) : null,
        latest_main: M.get(t.id) ? shapeRun(M.get(t.id)) : null,
        last_30_days: (({ tool, ...c }) => c)(C.get(t.id) || { runs: 0, passed: 0, failed: 0, forks: 0 }),
      }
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
  const key = await githubKey()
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
    return { status: 502, error: err.kind === 'not_found' ? 'GitHub no longer has this log (logs are kept 90 days).' : err.message }
  }
}
