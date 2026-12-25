// src/components/testing/words.js
//
// The Tests tab's words for the registry's codes (scripts/testing/suites.json)
// and the small formatters its parts share. One place, so the list, a suite
// and a file name things the same way.

import { fileLink, testLink as testAddress } from '@shared/testing/links.js'

export const RUNS = {
  'every-pr': 'Every pull request',
  'some-prs': 'Pull requests on some paths',
  nightly: 'Nightly',
  weekly: 'Weekly',
  deploy: 'On deploy',
  'by-hand': 'By hand',
  office: 'In the office',
}

/** How often a tool's own schedule runs it (tools.js every). */
export const EVERY = { night: 'Every night', week: 'Every week' }

/**
 * Where a suite or check runs, in two parts: the word for its kind of run
 * and the rest of its trigger. A trigger that starts with that word ("By
 * hand, after a change to a screen") is shown once, never "By hand: By
 * hand, ...". Returns { word, rest }, rest '' when the trigger adds nothing.
 */
export function runsWords(runs) {
  const word = RUNS[runs?.where] || runs?.where || 'Not set'
  const trigger = String(runs?.trigger || '').trim()
  if (!trigger || trigger === word) return { word, rest: '' }
  if (trigger.toLowerCase().startsWith(word.toLowerCase()) && /^($|[\s,;:])/.test(trigger.slice(word.length))) {
    return { word, rest: trigger.slice(word.length) }
  }
  return { word, rest: ': ' + trigger }
}

export const NEEDS = {
  nothing: 'Nothing',
  'postgres-redis': 'Postgres and Redis',
  windows: 'Windows',
  'android-sdk': 'Android build tools',
  hardware: 'Real hardware',
  'paid-model': 'A paid model',
}

/** What a suite's rows are called, by its kind, singular and plural. */
const UNITS = {
  node: ['test', 'tests'],
  count: ['check', 'checks'],
  steps: ['check', 'checks'],
  simulator: ['check', 'checks'],
  tool: ['tool', 'tools'],
  office: ['action', 'actions'],
  manual: ['check', 'checks'],
}

export const fmt = n => Number(n || 0).toLocaleString('en-GB')

export function unitOf(kind, n) {
  const [one, many] = UNITS[kind] || ['test', 'tests']
  return fmt(n) + ' ' + (Number(n) === 1 ? one : many)
}

export const plural = (n, one, many = one + 's') => fmt(n) + ' ' + (Number(n) === 1 ? one : many)

export const short = sha => (sha ? String(sha).slice(0, 7) : '')

/** "5 minutes ago", "3 hours ago", or the date. */
export function ago(when) {
  if (!when) return ''
  const t = new Date(when).getTime()
  const s = Math.max(0, Math.round((Date.now() - t) / 1000))
  if (s < 60) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return m + (m === 1 ? ' minute ago' : ' minutes ago')
  const h = Math.round(m / 60)
  if (h < 24) return h + (h === 1 ? ' hour ago' : ' hours ago')
  return new Date(when).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export const day = when => (when ? new Date(when).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '')

/** "14:20" on today's date, else the day and time. */
export function clock(when) {
  const d = new Date(when)
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === new Date().toDateString() ? time : day(when) + ', ' + time
}

// The address of a suite, a file (its path after the suite) and a test's
// own view: one copy, shared with the weekly mail's links.
export { suiteLink, fileLink } from '@shared/testing/links.js'

/**
 * A test's or file's last result (api/src/services/testingResults.js), as a
 * word in its colour with what it means: never the colour alone.
 */
export const RESULT = {
  passed: { word: 'Passed', tone: 'pass', means: 'Passed' },
  failed: { word: 'Failed', tone: 'fail', means: 'Failed' },
  skipped: { word: 'Skipped', tone: 'off', means: 'Skipped: the test was told to skip' },
  todo: { word: 'To do', tone: 'off', means: 'Marked to do: not counted as a failure' },
  not_run: { word: 'Did not run', tone: 'fail', means: 'The file failed outside its tests before any of them reported (on loading), so its tests did not run' },
  incomplete: { word: 'Results incomplete', tone: 'wait', means: 'The run reported fewer tests than the file holds: it stopped before the end of the file' },
  no_result: { word: 'No result', tone: 'off', means: 'Not known: the run stopped before this one reported, or the step\'s result line left some of this file\'s failures or skips out' },
}

/**
 * A test's result in one run of its history (the strip, C4), as a word with
 * what it means; TestHistory.jsx draws each as its own shape as well as its
 * colour. not_listed is a run from before the test was in its file.
 */
export const CELL = {
  passed: { word: 'Passed', means: 'Passed' },
  failed: { word: 'Failed', means: 'Failed' },
  skipped: { word: 'Skipped', means: 'Skipped: the test was told to skip' },
  todo: { word: 'To do', means: 'Marked to do' },
  not_run: { word: 'Did not run', means: 'Did not run: the file failed before its tests' },
  no_result: { word: 'Not known', means: 'Not known: the run did not say (it stopped first, or its line named only the first 100 failures)' },
  not_listed: { word: 'Not in the file yet', means: 'Not in the file yet: the run was before the test was written' },
}

/**
 * A test's own view: its file's page with the test picked (?test=, or
 * ?line= for a Windows check), the filters kept (shared/testing/links.js).
 */
export function testLink(suite, file, t, params = null) {
  return testAddress(suite, file, t, params ? [...new URLSearchParams(filterQuery(params).slice(1))] : [])
}

/** What a failure was, when it was not the test itself. */
export const FAILED_IN = {
  hook: 'A before or after hook failed',
  suite: 'Its describe block failed outside its tests',
  file: 'The file failed outside its tests',
}

/** The Tests tab's address of a test, from a run's failure: its file's page with the test marked. */
export function failureLink(suite, file, { name = null, line = null, run = null } = {}) {
  const q = new URLSearchParams()
  if (name) q.set('test', name)
  if (line) q.set('line', String(line))
  if (run) q.set('run', String(run))
  const s = q.toString()
  return fileLink(suite, file) + (s ? '?' + s : '')
}

/** The filters the list, a suite and a file keep in their address. */
export const FILTER_KEYS = ['area', 'runs', 'needs', 'wipes']
export function filterQuery(params) {
  const q = new URLSearchParams()
  for (const k of FILTER_KEYS) if (params.get(k)) q.set(k, params.get(k))
  const s = q.toString()
  return s ? '?' + s : ''
}
