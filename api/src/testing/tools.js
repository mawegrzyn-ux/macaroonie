// src/testing/tools.js
//
// The test tools the Testing page follows on GitHub (docs/TESTING.md Part 1,
// section 3): every run of these workflows is recorded by the test-runs job
// (services/testingRuns.js). Wave 1 starts nothing (D4 (b)): each tool links
// to its workflow's page on GitHub, where its own Run workflow button is,
// when the workflow has one.
//
// Each tool names a suite of the registry (scripts/testing/suites.json),
// whose runs.workflow and runs.job say where it runs, so the workflow is
// written down once. Read from the files at the API's checkout:
//   workflow   the suite's runs.workflow (.github/workflows/<file>)
//   job        for a tool that is one job of a workflow (the deploy's
//              builds, a job of ci.yml): the suite's runs.job, matched on
//              GitHub by the job's name in the workflow file
//   dispatch   whether the workflow has a Run workflow button
//              (workflow_dispatch in its on: block)
//   every      how often the workflow's own schedule runs it (its cron, in
//              its on: block): 'night', 'week', or null with none. The
//              Services tab's "Scheduled tests" and the weekly mail report
//              these (services/testingTrends.js); a tool that is a job of
//              another's workflow has null, since that one says it. The
//              schedule is the workflow's (D4 (b)): nothing here starts a run.
//   result     the kind of TESTPLAT-RESULT line its result jobs print
//              (testing/resultLine.js); read from the suite's job's log, or
//              from resultJobs (job ids) when given, every matrix job of each
//              (C2: CI's test steps, kind 'tests', from its API test parts,
//              its shared unit tests and its areas job; the Windows
//              installers' checks, kind 'checks', once per PowerShell).
//
// timeoutMin is when a run that has not finished is called stuck (mailed
// once). mail: 'change' mails when the tool's state on main flips (fails
// after passing, passes again); 'deploy' mails every failed run and the pass
// after one.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { workflowJobs } from '../../../scripts/testing/catalogue.mjs'

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
/** The one repository whose runs are followed, fixed in code (section 6). */
export const REPOSITORY = 'mawegrzyn-ux/macaroonie'
export const GITHUB_SITE = 'https://github.com'

export const TOOL_DEFS = [
  {
    id: 'ci', name: 'CI', suite: 'database', timeoutMin: 40, mail: 'change', result: 'tests', resultJobs: ['api-tests', 'shared-tests', 'areas'],
    about: 'Every pull request, and every week on main: migrations on an empty database, the API tests in four parts and the cross-tenant sweep, the area checks, the unit tests and the deploy\'s builds. A pull request that changes only notes runs the quick ones, and a newer version of one stops the older version\'s run.',
  },
  {
    id: 'builds', name: 'The deploy\'s builds', suite: 'deploy-builds', job: true, timeoutMin: 40, mail: 'change',
    about: 'A job of CI: the office, the kiosk designer demo and the till apps built as the deploy builds them, with the office\'s 6 MiB check. A build that breaks shows here before the merge, not in the deploy after it.',
  },
  {
    id: 'deploy', name: 'Deploys', suite: 'deploy', timeoutMin: 30, mail: 'deploy',
    about: 'Every push to main that changes more than the two phone apps: migrations, builds and the API reload on the server. Read only: never started from here.',
  },
  {
    id: 'sim', name: 'Simulator', suite: 'sim-nightly', timeoutMin: 30, mail: 'change', result: 'sim',
    about: 'The restaurant simulator\'s small scenarios against a local API on GitHub\'s machine, every night on main: checks, mismatches and timings per scenario.',
  },
  {
    id: 'fake-clock', name: 'Fake clock', suite: 'fake-clock-weekly', timeoutMin: 60, mail: 'change', result: 'clock',
    about: 'Every week on main: the API tests with the clock moved to the hours where tests that read it break (just after midnight, 03:30 before the trading day starts, a Monday at 00:05, the UK clock change, and 23:30 UTC on a summer Sunday, when London is already on Monday), four parts per moment. A test that fails only at one of those hours shows here, never on a pull request.',
  },
  {
    id: 'hub-windows', name: 'Venue hub on Windows', suite: 'hub-windows', timeoutMin: 40, mail: 'change', result: 'checks',
    about: 'The hub\'s Windows installer run for real, once in each PowerShell, when the hub changes.',
  },
  {
    id: 'remote-windows', name: 'Remote on Windows', suite: 'remote-windows', timeoutMin: 40, mail: 'change', result: 'checks',
    about: 'Macaroonie Remote\'s Windows installer run for real, once in each PowerShell, when Remote changes.',
  },
  {
    id: 'android-app', name: 'Android app build', suite: 'player-native', timeoutMin: 75, mail: 'change',
    about: 'The Android app (Macaroonie Player) bundled, tested and built as a debug APK when it changes.',
  },
  {
    id: 'office-app', name: 'Office app build', suite: 'office-bundle', timeoutMin: 30, mail: 'change',
    about: 'The Office app bundled for Android and iPhone and its tests, when it changes.',
  },
]

/**
 * A job's name as GitHub shows it, up to any ${{ }} in it (a matrix job's
 * name goes on with its values: "API tests (" stands for each part's job).
 */
export function jobNameIn(workflowText, jobId) {
  const job = workflowJobs(workflowText)[jobId]
  if (!job) return null
  const m = /^ {4}name:\s*(.+?)\s*$/m.exec(job.text)
  if (!m) return jobId
  const name = m[1].replace(/^(['"])(.*)\1$/, '$2')
  const cut = name.indexOf('${{')
  return (cut < 0 ? name : name.slice(0, cut)).trim()
}

/** Whether a workflow file can be started by hand (workflow_dispatch in its on: block). */
export function hasDispatch(workflowText) {
  const on = /^on:\s*\n([\s\S]*?)(?=^\S)/m.exec(workflowText + '\nend:')
  return !!on && /^\s+workflow_dispatch:/m.test(on[1])
}

/**
 * How often a workflow file's own schedule runs it (schedule: in its on:
 * block): 'week' when its cron names days of the week, else 'night'; null
 * with no schedule.
 */
export function everyIn(workflowText) {
  const on = /^on:\s*\n([\s\S]*?)(?=^\S)/m.exec(workflowText + '\nend:')
  if (!on || !/^\s+schedule:/m.test(on[1])) return null
  const cron = /cron:\s*['"]?([^'"\n]+)/.exec(on[1])?.[1].trim().split(/\s+/) || []
  return cron[4] && cron[4] !== '*' ? 'week' : 'night'
}

/**
 * The tools with their workflows read from the registry and the workflow
 * files of `root`. Throws when a suite or workflow a tool names is missing
 * (api/test/testing-runs-tools.test.mjs holds that for the checkout).
 */
export function loadTools(root = REPO_ROOT) {
  const registry = JSON.parse(fs.readFileSync(path.join(root, 'scripts/testing/suites.json'), 'utf8'))
  const suites = new Map(registry.suites.map(s => [s.id, s]))
  const texts = new Map()
  const read = f => {
    if (!texts.has(f)) texts.set(f, fs.readFileSync(path.join(root, f), 'utf8'))
    return texts.get(f)
  }
  return TOOL_DEFS.map(def => {
    const s = suites.get(def.suite)
    if (!s?.runs?.workflow) throw new Error(`Tool ${def.id}: suite ${def.suite} names no workflow in scripts/testing/suites.json`)
    const workflow = s.runs.workflow
    const text = read(workflow)
    const file = path.basename(workflow)
    const jobName = def.job ? jobNameIn(text, s.runs.job) : null
    if (def.job && !jobName) throw new Error(`Tool ${def.id}: job ${s.runs.job} is not in ${workflow}`)
    const resultJobs = def.result ? (def.resultJobs || [s.runs.job]).map(j => {
      const n = jobNameIn(text, j)
      if (!n) throw new Error(`Tool ${def.id}: result job ${j} is not in ${workflow}`)
      return n
    }) : []
    return {
      id: def.id, name: def.name, about: def.about, timeoutMin: def.timeoutMin, mail: def.mail, result: def.result || null,
      suite: def.suite, workflow, file, jobName, resultJobs, script: s.file || null,
      trigger: s.runs.trigger || null,
      dispatch: hasDispatch(text),
      every: def.job ? null : everyIn(text),
      html: GITHUB_SITE + '/' + REPOSITORY + '/actions/workflows/' + file,
    }
  })
}

let cached = null
/** The tools, read once per process from the checkout (the files change only with a deploy, which restarts the API). */
export function tools() {
  if (!cached) cached = loadTools()
  return cached
}

export const toolById = id => tools().find(t => t.id === id) || null

/**
 * The jobs of a run that a job name in the workflow stands for: the job of
 * that name, or each of its matrix jobs ("API tests (" for "API tests (part
 * 1 of 4)" and the rest; "Windows installer (" for each PowerShell).
 */
export function jobsNamed(jobs, name) {
  if (!name) return []
  const open = name.endsWith('(')
  return jobs.filter(j => j.name === name || j.name?.startsWith(open ? name : name + ' '))
}

/** GitHub's page for a run (and a job of it): built from the ids, never taken from an answer. */
export function runHtml(runId, attempt = null) {
  return GITHUB_SITE + '/' + REPOSITORY + '/actions/runs/' + runId + (attempt && attempt > 1 ? '/attempts/' + attempt : '')
}
export function jobHtml(runId, jobId) {
  return GITHUB_SITE + '/' + REPOSITORY + '/actions/runs/' + runId + '/job/' + jobId
}
export function commitHtml(sha) {
  return GITHUB_SITE + '/' + REPOSITORY + '/commit/' + sha
}
export function prHtml(n) {
  return GITHUB_SITE + '/' + REPOSITORY + '/pull/' + n
}
