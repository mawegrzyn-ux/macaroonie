// src/components/testing/runWords.js
//
// The words the Tools, Runs and run views use for a run's codes
// (api/src/services/testingRuns.js): its status, how it started, its
// workflow's state on GitHub, and its duration. One place, so every view
// names a status the same way, always as a word beside its colour.

/** Each status: its word, its colour (tone) and what it means. */
export const STATUS = {
  queued: { word: 'Queued', tone: 'wait', means: 'Waiting for a GitHub machine, or for an earlier run of the same group to finish' },
  waiting: { word: 'Waiting', tone: 'wait', means: 'Waiting for an approval on GitHub' },
  running: { word: 'Running', tone: 'run', means: 'Running now' },
  passed: { word: 'Passed', tone: 'pass', means: 'Every job passed' },
  failed: { word: 'Failed', tone: 'fail', means: 'A job failed' },
  cancelled: { word: 'Cancelled', tone: 'off', means: 'Stopped before it finished' },
  timed_out: { word: 'Timed out', tone: 'fail', means: 'A job ran past its time limit' },
  skipped: { word: 'Skipped', tone: 'off', means: 'Nothing in it needed to run' },
  could_not_start: { word: 'Could not start', tone: 'fail', means: 'GitHub could not start it (the workflow file may be broken)' },
}

/** The Runs tab's status filter: the statuses, then two groups. */
export const STATUS_FILTER = [
  ['unfinished', 'Not finished'],
  ['stuck', 'Looks stuck'],
  ...Object.entries(STATUS).map(([k, s]) => [k, s.word]),
]

export const statusWord = s => STATUS[s]?.word || s || 'Unknown'

/** How a run started, from GitHub's event. */
const TRIGGER = {
  push: 'A push',
  pull_request: 'A pull request',
  pull_request_target: 'A pull request',
  schedule: 'The nightly schedule',
  workflow_dispatch: 'Started by hand',
  workflow_run: 'Another workflow',
  merge_group: 'The merge queue',
  repository_dispatch: 'An outside call',
}
export const triggerWord = t => TRIGGER[t] || (t ? t.replace(/_/g, ' ') : 'Not known')

/** A workflow's state on GitHub (switched off by hand, or after 60 days with no activity). */
const WORKFLOW_STATE = {
  active: 'Switched on',
  disabled_manually: 'Switched off on GitHub',
  disabled_inactivity: 'Switched off by GitHub (no activity for 60 days)',
  disabled_fork: 'Switched off',
  deleted: 'Deleted on GitHub',
}
export const workflowStateWord = s => WORKFLOW_STATE[s] || (s ? s.replace(/_/g, ' ') : null)
export const workflowOff = s => !!s && s !== 'active'

/** "4 min 12 s", "58 s", "1 h 3 min". */
export function duration(s) {
  if (s == null) return ''
  const n = Math.max(0, Math.round(Number(s)))
  if (n < 60) return n + ' s'
  const m = Math.floor(n / 60)
  if (m < 60) return m + ' min ' + (n % 60) + ' s'
  return Math.floor(m / 60) + ' h ' + (m % 60) + ' min'
}

/** A job's or step's own status as a run status, for the same words and colours. */
export function stepStatus(x) {
  if (!x) return 'queued'
  if (x.status === 'completed') {
    if (x.conclusion === 'success' || x.conclusion === 'neutral') return 'passed'
    if (x.conclusion === 'failure') return 'failed'
    if (x.conclusion === 'cancelled') return 'cancelled'
    if (x.conclusion === 'timed_out') return 'timed_out'
    if (x.conclusion === 'skipped') return 'skipped'
    return 'failed'
  }
  if (x.status === 'in_progress') return 'running'
  if (x.status === 'waiting') return 'waiting'
  return 'queued'
}

/** A CI test step's label in its result line (ci.yml's --step) as words. */
const STEP_WORDS = {
  shared: 'Shared unit tests', hub: 'Venue hub tests', sim: 'Simulator tests', lister: 'The Tests list\'s own tests', 'api-sweep': 'The cross-tenant sweep',
}
export function stepWord(step) {
  const m = /^api-(\d+)$/.exec(step || '')
  return m ? 'API tests, part ' + m[1] : STEP_WORDS[step] || step || 'A step'
}

/** A Windows job's PowerShell as words. */
const SHELL_WORDS = { powershell: 'Windows PowerShell 5.1', pwsh: 'PowerShell 7' }
export const shellWord = s => SHELL_WORDS[s] || s || 'PowerShell'

/** A run's name in a list: its title, else the tool and number. */
export const runTitle = r => (r.fork ? 'A run from a fork' : r.title || ('Run ' + (r.run_number || r.gh_run_id)))

/** The run's page, the runs list with a tool picked. */
export const runLink = id => '/testing/runs/' + encodeURIComponent(id)
export const runsLink = (params = {}) => {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v)
  const s = q.toString()
  return '/testing/runs' + (s ? '?' + s : '')
}
