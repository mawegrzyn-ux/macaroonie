// The test tools in code (api/src/testing/tools.js) against this checkout's
// registry and workflow files, and the GitHub client's rules
// (api/src/testing/github.js): the base address only under the tests, the
// key's expiry header, write scopes, pages only on GitHub's own host and
// this repository, a log's tail kept to its cap.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { loadTools, jobNameIn, hasDispatch, everyIn, REPO_ROOT, REPOSITORY, runHtml } from '../src/testing/tools.js'
import { tokenExpiry, writeScopes, nextPage, pageRepositoryId, readTail, apiBase, GITHUB_API } from '../src/testing/github.js'
import { statusOf, jobsLine, progressOf, isFork, onMain, shapeRun } from '../src/services/testingRuns.js'
import { CLOCK_MOMENTS } from '../../scripts/testing/github-standin.mjs'

test('every tool names a suite and a workflow that are in this checkout', () => {
  const tools = loadTools()
  assert.deepEqual(tools.map(t => t.id), ['ci', 'builds', 'deploy', 'sim', 'fake-clock', 'hub-windows', 'remote-windows', 'android-app', 'office-app'])
  for (const t of tools) {
    assert.ok(fs.existsSync(path.join(REPO_ROOT, t.workflow)), t.workflow)
    assert.equal(t.html, 'https://github.com/' + REPOSITORY + '/actions/workflows/' + path.basename(t.workflow))
    assert.ok(t.timeoutMin > 0)
  }
  const by = id => tools.find(t => t.id === id)
  assert.equal(by('ci').workflow, '.github/workflows/ci.yml')
  assert.equal(by('ci').timeoutMin, 40)
  assert.equal(by('sim').timeoutMin, 30)
  assert.equal(by('builds').workflow, '.github/workflows/ci.yml')
  assert.equal(by('builds').jobName, 'The deploy\'s builds (office, kiosk designer demo, till apps)')
  assert.deepEqual(by('sim').resultJobs, ['Simulator scenarios (s1-small, chain-small)'])
  assert.equal(by('deploy').mail, 'deploy')
  assert.equal(by('sim').dispatch, true)
  assert.equal(by('ci').dispatch, true, 'the full checks can be started by hand on main')
  // The tools with a schedule: the Services tab's card and the weekly mail report these.
  // The deploy's builds are a job of CI's run, which says it.
  assert.deepEqual(tools.filter(t => t.every).map(t => [t.id, t.every]), [['ci', 'week'], ['sim', 'night'], ['fake-clock', 'week']])
  const clock = by('fake-clock')
  assert.equal(clock.workflow, '.github/workflows/fake-clock.yml')
  assert.equal(clock.timeoutMin, 60, 'the design\'s 60 minutes')
  assert.equal(clock.result, 'clock')
  assert.deepEqual(clock.resultJobs, ['Risky hours ('], 'every matrix job of the sweep')
  assert.equal(clock.dispatch, true)
})

test('the fake-clock workflow: read-only, no secrets, inputs never in a shell, its pull requests run the self-test only', () => {
  const wf = fs.readFileSync(path.join(REPO_ROOT, '.github/workflows/fake-clock.yml'), 'utf8')
  assert.match(wf, /^permissions:\n  contents: read\n/m)
  assert.doesNotMatch(wf, /secrets\.|inputs\.|github\.event\.|: *write\b/)
  // The schedule is the workflow's own cron, off the hour and not the simulator's.
  const cron = /cron: '([^']+)'/.exec(wf)[1]
  assert.notEqual(cron.split(' ')[0], '0')
  assert.notEqual(cron, /cron: '([^']+)'/.exec(fs.readFileSync(path.join(REPO_ROOT, '.github/workflows/sim.yml'), 'utf8'))[1])
  // No ${{ }} inside a run: (the matrix's values reach the step through env:).
  for (const block of wf.split(/\n\s+- name: /)) {
    const run = /\n\s+run: (\|[\s\S]*|.*)/.exec(block)?.[1] || ''
    assert.doesNotMatch(run, /\$\{\{/, block.split('\n')[0])
  }
  // A pull request runs the self-test only, and only when the scripts or this file change.
  assert.match(wf, /sweep:\n    name: Risky hours \(\$\{\{ matrix\.moment\.label \}\}, part \$\{\{ matrix\.part \}\} of 4\)\n    if: github\.event_name != 'pull_request'/)
  assert.match(wf, /selftest:\n    name: [^\n]+\n    if: github\.event_name == 'pull_request'/)
  const paths = /pull_request:\n    paths:\n((?:      - .+\n)+)/.exec(wf)[1].trim().split('\n').map(l => l.replace(/^\s*- /, ''))
  assert.deepEqual(paths.sort(), ['.claude/skills/macaroonie-ci-lessons/scripts/fake-clock-run.sh', '.claude/skills/macaroonie-ci-lessons/scripts/fake-clock-selftest.sh',
    '.claude/skills/macaroonie-ci-lessons/scripts/fake-clock-sweep.sh', '.claude/skills/macaroonie-ci-lessons/scripts/moved-clock.c', '.github/workflows/fake-clock.yml'])
  for (const p of paths) assert.ok(fs.existsSync(path.join(REPO_ROOT, p)), p)
  // Each moment is a UTC moment the scripts take; job timeouts within the tool's 60 minutes.
  const moments = [...wf.matchAll(/- \{ id: ([a-z-]+), at: '([^']+)', label: '([^']+)' \}/g)].map(m => [m[1], m[2], m[3]])
  assert.deepEqual(moments.map(m => m[0]), ['midnight', 'early', 'monday', 'clock-change', 'bst-evening'])
  for (const [, at] of moments) assert.match(at, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/)
  // The stand-in's moments and the registry's checks are the matrix's.
  assert.deepEqual(CLOCK_MOMENTS.map(m => [m.id, m.at, m.label]), moments)
  const suites = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'scripts/testing/suites.json'), 'utf8'))
  const weekly = (suites.suites || suites).find(x => x.id === 'fake-clock-weekly')
  assert.deepEqual(weekly.checks.map(c => c.match), moments.map(m => 'id: ' + m[0] + ','))
  // The summer moment is a Sunday in UTC and already Monday in London.
  const bst = new Date(moments.find(m => m[0] === 'bst-evening')[1].replace(' ', 'T') + 'Z')
  assert.equal(bst.getUTCDay(), 0)
  assert.equal(bst.toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'Europe/London' }), 'Monday')
  for (const m of wf.matchAll(/timeout-minutes: (\d+)/g)) assert.ok(Number(m[1]) <= 60)
})

test('each change is checked once, on its pull request; main weekly and by hand, never after each merge', () => {
  const ci = fs.readFileSync(path.join(REPO_ROOT, '.github/workflows/ci.yml'), 'utf8')
  const on = /^on:\n([\s\S]*?)^\S/m.exec(ci)[1].replace(/^\s*#.*\n/gm, '')
  assert.match(on, /^ {2}pull_request:\n {2}schedule:\n {4}- cron: '(\d+) \d+ \* \* 0'\n {2}workflow_dispatch:\n\s*$/)
  // The runs on a schedule never start together: they would queue for the same machines.
  const crons = ['ci', 'sim', 'fake-clock'].map(f => /cron: '([^']+)'/.exec(fs.readFileSync(path.join(REPO_ROOT, '.github/workflows/' + f + '.yml'), 'utf8'))[1])
  assert.equal(new Set(crons.map(c => c.split(' ')[1])).size, 3, crons.join(', '))
  // The Rules check reads a pull request's change; the weekly run has none.
  assert.match(ci, /rules:\n {4}name: [^\n]+\n {4}if: github\.event_name == 'pull_request'\n/)
  assert.doesNotMatch(ci, /github\.event\.before/)
})

test('the deploy\'s builds job does what the deploy builds, with no secrets', () => {
  const ci = fs.readFileSync(path.join(REPO_ROOT, '.github/workflows/ci.yml'), 'utf8')
  const job = ci.slice(ci.indexOf('\n  builds:'))
  assert.match(job, /working-directory: admin\n\s+run: \|\n\s+npm install --no-audit --no-fund\n\s+npm run build/)
  assert.match(job, /node \.\.\/scripts\/testing\/bundle-size\.mjs dist\/assets 6291456/)
  assert.match(job, /working-directory: pos\n\s+run: \|\n\s+npm install --no-audit --no-fund\n\s+npm run build/)
  assert.doesNotMatch(job, /secrets\.|\$\{\{/)
  const deploy = fs.readFileSync(path.join(REPO_ROOT, '.github/workflows/deploy.yml'), 'utf8')
  assert.match(deploy, /cd \$NEXT\/admin && npm install --silent && npm run build/)
  assert.match(deploy, /cd \$NEXT\/pos && npm install --silent && npm run build/)
})

test('job names and Run workflow buttons are read from a workflow\'s text', () => {
  const text = 'name: X\non:\n  push:\n  workflow_dispatch:\n\njobs:\n  one:\n    name: First (a, b)\n    runs-on: x\n  two:\n    name: "Matrix ${{ matrix.shell }}"\n  three:\n    runs-on: y\n'
  assert.equal(jobNameIn(text, 'one'), 'First (a, b)')
  assert.equal(jobNameIn(text, 'two'), 'Matrix')
  assert.equal(jobNameIn(text, 'three'), 'three')
  assert.equal(jobNameIn(text, 'four'), null)
  assert.equal(hasDispatch(text), true)
  assert.equal(hasDispatch('on:\n  push:\njobs:\n  a:\n    name: workflow_dispatch:\n'), false)
  assert.equal(everyIn(text), null)
  assert.equal(everyIn('on:\n  schedule:\n    - cron: \'1 2 * * *\'\n  push:\njobs:\n'), 'night')
  assert.equal(everyIn('on:\n  schedule:\n    # Sundays\n    - cron: "1 2 * * 0"\n  push:\njobs:\n'), 'week')
  assert.equal(everyIn('on:\n  push:\njobs:\n  a:\n    schedule:\n'), null)
  assert.equal(runHtml(5, 2), 'https://github.com/' + REPOSITORY + '/actions/runs/5/attempts/2')
})

test('the client: its base, the key\'s expiry, write scopes, next pages and a log\'s tail', async () => {
  // Under the tests GITHUB_API_URL may point at a stand-in; unset, it is GitHub's.
  assert.equal(apiBase(), process.env.GITHUB_API_URL ? process.env.GITHUB_API_URL.replace(/\/+$/, '') : GITHUB_API)
  assert.equal(tokenExpiry('2027-01-19 12:00:00 UTC').toISOString(), '2027-01-19T12:00:00.000Z')
  assert.equal(tokenExpiry('2027-01-19 12:00:00 +0100').toISOString(), '2027-01-19T11:00:00.000Z')
  assert.equal(tokenExpiry('soon'), null)
  assert.equal(tokenExpiry(null), null)
  assert.deepEqual(writeScopes(null), [])
  assert.deepEqual(writeScopes(''), [])
  assert.deepEqual(writeScopes('read:org, user:email'), [])
  assert.deepEqual(writeScopes('repo, read:org, workflow'), ['repo', 'workflow'])
  const o = 'https://api.github.com'
  assert.equal(nextPage('<https://api.github.com/repos/' + REPOSITORY + '/actions/runs?page=2>; rel="next", <x>; rel="last"', o), 'https://api.github.com/repos/' + REPOSITORY + '/actions/runs?page=2')
  assert.equal(nextPage('<https://evil.example/repos/' + REPOSITORY + '/actions/runs?page=2>; rel="next"', o), null, 'never another host')
  assert.equal(nextPage('<https://api.github.com/repos/someone/else/actions/runs?page=2>; rel="next"', o), null, 'never another repository')
  assert.equal(nextPage('<https://api.github.com/x>; rel="last"', o), null)
  // GitHub's own next links name the repository by its numeric id: followed
  // only once that id is known to be this repository's, and only that id.
  const canon = '<https://api.github.com/repositories/1234567/actions/runs?page=2>; rel="next"'
  assert.equal(nextPage(canon, o), null, 'an id not known yet is not followed')
  assert.equal(nextPage(canon, o, 1234567), 'https://api.github.com/repositories/1234567/actions/runs?page=2')
  assert.equal(nextPage(canon, o, 123456), null, 'never another repository\'s id')
  assert.equal(nextPage('<https://api.github.com/repositories/12345678/actions/runs?page=2>; rel="next"', o, 1234567), null)
  assert.equal(nextPage('<https://evil.example/repositories/1234567/actions/runs?page=2>; rel="next"', o, 1234567), null)
  assert.equal(pageRepositoryId(canon, o), 1234567)
  assert.equal(pageRepositoryId('<https://evil.example/repositories/1234567/x>; rel="next"', o), null)
  assert.equal(pageRepositoryId('<https://api.github.com/repos/' + REPOSITORY + '/actions/runs?page=2>; rel="next"', o), null)

  const big = 'first line\n' + 'z'.repeat(2_000) + '\nkept line one\nkept line two\n'
  const t = await readTail(new Response(big), 40)
  assert.equal(t.partial, true)
  assert.equal(t.text, 'kept line one\nkept line two\n', 'the part line at the cut is dropped')
  const whole = await readTail(new Response('a\nb\n'), 40)
  assert.deepEqual([whole.text, whole.partial], ['a\nb\n', false])
  const capped = await readTail(new Response('q'.repeat(10_000)), 100, 1_000)
  assert.equal(capped.tooLong, true)
})

test('GitHub\'s words as the page\'s, and the one-line result from the jobs', () => {
  assert.deepEqual(statusOf('completed', 'success'), { status: 'passed', waiting_reason: null })
  assert.equal(statusOf('completed', 'startup_failure').status, 'could_not_start')
  assert.equal(statusOf('completed', 'timed_out').status, 'timed_out')
  assert.equal(statusOf('completed', 'stale').status, 'skipped')
  assert.equal(statusOf('in_progress', null).status, 'running')
  assert.equal(statusOf('pending', null).status, 'queued')
  assert.match(statusOf('pending', null).waiting_reason, /earlier run/)
  assert.equal(statusOf('waiting', null).status, 'waiting')
  assert.equal(statusOf('action_required', null).status, 'waiting')
  const jobs = [
    { name: 'A', status: 'completed', conclusion: 'success', steps: [] },
    { name: 'B', status: 'completed', conclusion: 'failure', steps: [{ name: 'Set up', conclusion: 'success' }, { name: 'Tests', conclusion: 'failure' }] },
  ]
  assert.equal(jobsLine('failed', jobs), 'Failed at Tests in B')
  assert.equal(jobsLine('passed', [jobs[0]]), 'Passed')
  assert.equal(jobsLine('cancelled', jobs), 'Cancelled')
  assert.deepEqual(progressOf([{ name: 'A', status: 'completed', steps: [] }, { name: 'B', status: 'in_progress', steps: [{ name: 'Tests', status: 'in_progress' }] }]), { jobs_done: 1, jobs_total: 2, step: 'B: Tests' })
  assert.equal(isFork({ head_repository: { full_name: REPOSITORY } }), false)
  assert.equal(isFork({ head_repository: { full_name: 'Mawegrzyn-UX/Macaroonie' } }), false)
  assert.equal(isFork({ head_repository: { full_name: 'stranger/macaroonie' } }), true)
  assert.equal(isFork({ head_repository: null }), true, 'unknown counts as a fork')
  assert.equal(onMain({ ref: 'main', trigger: 'push' }), true)
  assert.equal(onMain({ ref: 'main', trigger: 'pull_request' }), false)
  assert.equal(onMain({ ref: 'other', trigger: 'push' }), false)
})

test('a run as the pages show it: links from its ids, no duration while queued', () => {
  const started = new Date(Date.now() - 125_000).toISOString()
  const base = { id: 1, tool: 'ci', gh_run_id: '9102', gh_attempt: 2, sha: 'a'.repeat(40), pr_number: 655, fork: false, started_at: started, finished_at: null, stuck_at: null }
  const running = shapeRun({ ...base, status: 'running' })
  assert.ok(running.duration_s >= 124 && running.duration_s <= 130, 'a running run counts from its start')
  assert.equal(running.links.run, runHtml(9102, 2))
  assert.match(running.links.pr, /\/pull\/655$/)
  assert.equal(shapeRun({ ...base, status: 'queued' }).duration_s, null, 'GitHub gives a queued job a start time: no duration until it runs')
  const fork = shapeRun({ ...base, fork: true, status: 'failed', finished_at: new Date().toISOString() })
  assert.equal(fork.links.commit, null, 'a fork\'s commit is never linked')
  assert.equal(fork.links.pr, null)
  assert.equal(shapeRun({ ...base, status: 'running', stuck_at: started }).stuck, true)
  assert.equal(shapeRun({ ...base, status: 'passed', stuck_at: started }).stuck, false, 'a finished run is not stuck')
})
