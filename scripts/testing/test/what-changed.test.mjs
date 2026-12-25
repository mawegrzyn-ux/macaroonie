// scripts/testing/what-changed.mjs: a change to notes only skips CI's slow jobs.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { isNote, hasCode, partsFor } from '../what-changed.mjs'
import { workflowJobs } from '../catalogue.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const SCRIPT = path.join(ROOT, 'scripts/testing/what-changed.mjs')
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8')
const registry = JSON.parse(read('scripts/testing/suites.json')).suites.find(s => s.id === 'api').parts
const ALL = ['1', '2', '3', '4', 'sweep']

test('notes are the notes folders, Markdown at the top and in .claude; anything an app or a script uses is code', () => {
  for (const f of ['docs/POS.md', 'docs/claude/areas/till.md', 'docs/mockups/pepper-first/app.css', 'changes/2026-12-25-testing-x.md', 'CLAUDE.md', 'CHANGE.md',
    '.claude/skills/macaroonie-pr-merge/SKILL.md', 'reports/A report.md', 'research_notes/A topic/notes.md']) assert.ok(isNote(f), f)
  for (const f of ['api/src/app.js', 'hub/README.md', 'api/README.md', 'migrations/README.md', 'admin/src/pages/docs/testing.jsx', 'admin/src/pages/help/rota.jsx',
    '.claude/settings.json', '.claude/hooks/guard.mjs', '.claude/skills/macaroonie-pr-merge/scripts/wait-ci.sh', '.github/workflows/ci.yml', 'areas.json', 'package.json',
    'scripts/testing/suites.json', 'api/docs/x.js', 'shared/changes/x.js', 'api/src/ai/prompt.md']) assert.ok(!isNote(f), f)
  assert.equal(hasCode(['docs/a.md', 'changes/b.md']), false)
  assert.equal(hasCode(['docs/a.md', 'api/src/app.js']), true, 'one file of code is enough')
  assert.equal(hasCode([]), true, 'no files at all is odd: run everything')
  assert.deepEqual([partsFor(true, registry.total), partsFor(false, registry.total)], [ALL, ['notes']])
})

test('read from git as CI does: main is the first parent of the pull request merged with it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'what-changed-'))
  const git = (...a) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, encoding: 'utf8' })
    assert.equal(r.status, 0, a.join(' ') + ': ' + r.stderr)
    return r.stdout.trim()
  }
  const put = (f, text) => { fs.mkdirSync(path.join(dir, path.dirname(f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text) }
  const run = (...a) => spawnSync(process.execPath, [SCRIPT, ...a], { cwd: dir, encoding: 'utf8' })
  // A branch with this change, merged with a main that has moved on in the code.
  const merged = (name, change) => {
    git('checkout', '-q', '-b', name, 'start')
    change()
    git('add', '-A'); git('commit', '-q', '-m', name)
    git('checkout', '-q', '--detach', 'main')
    git('merge', '-q', '--no-ff', '-m', 'merge ' + name, name)
    return run('HEAD^1')
  }
  try {
    git('init', '-q', '-b', 'main')
    put('api/a.js', 'one\ntwo\nthree\n'); put('api/c.js', 'stays, so git doesn\'t take the move for a renamed folder\n'); put('docs/x.md', '# X\n'); git('add', '-A'); git('commit', '-q', '-m', 'start'); git('tag', 'start')
    put('api/b.js', 'on main since\n'); git('add', '-A'); git('commit', '-q', '-m', 'main moved on')

    const notes = merged('notes', () => { put('docs/x.md', '# X again\n'); put('changes/caf\u00e9 y.md', '# Y\n') })
    assert.deepEqual([notes.status, notes.stdout], [0, 'code=false\nparts=["notes"]\n'], 'the code that came to main meanwhile is not this change')
    assert.match(notes.stderr, /^Only notes changed \(2 files\)/)

    const everything = 'code=true\nparts=' + JSON.stringify(ALL) + '\n'
    assert.equal(merged('both', () => { put('docs/x.md', '# X\n\nmore\n'); put('api/a.js', 'one\n') }).stdout, everything)
    assert.equal(merged('moved', () => { fs.renameSync(path.join(dir, 'api/a.js'), path.join(dir, 'docs/a.js')) }).stdout, everything, 'code moved into the notes is code taken away')
    assert.equal(run().stdout, everything, 'the weekly run and one by hand have no change to read')
    const bad = run('no-such-commit')
    assert.deepEqual([bad.status, bad.stdout], [1, ''], 'a change git can\'t read fails the job, never skips quietly')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('ci.yml: only the slow jobs wait for the answer, and a newer version stops the older run', () => {
  const text = read('.github/workflows/ci.yml')
  const jobs = workflowJobs(text)
  const gated = id => /^ {4}needs: scope$/m.test(jobs[id].text)
  assert.deepEqual(Object.keys(jobs).filter(gated).sort(), ['api-tests', 'builds', 'database'])
  for (const id of ['builds', 'database']) assert.match(jobs[id].text, /^ {4}if: needs\.scope\.outputs\.code == 'true'$/m, id)
  assert.match(jobs['api-tests'].text, /^ {8}part: \$\{\{ fromJSON\(needs\.scope\.outputs\.parts\) \}\}$/m)
  assert.doesNotMatch(jobs['api-tests'].text, /^ {4}if:/m, 'the tests that read the notes still run')
  assert.match(text, /^concurrency:\n {2}group: ci-\$\{\{ github\.event\.pull_request\.number \|\| github\.run_id \}\}\n {2}cancel-in-progress: true$/m)
})

test('the API tests that read the notes are the ones listed', () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/testing/parts.mjs'), 'notes'], { encoding: 'utf8' })
  assert.deepEqual([r.status, r.stdout.trim().split('\n').map(f => 'api/' + f)], [0, registry.notes])
  // A test that names a note in its code (comments aside) and isn't listed would not run on the change that breaks it.
  const names = /docs\/(claude\/|[A-Z_]+\.md)|['"]docs['"], ?['"]|\.\.\/docs\/|['"](\.\.\/)*changes\/?['"]\)|changelog\.mjs|(CLAUDE|CHANGE)\.md/
  const found = fs.readdirSync(path.join(ROOT, 'api/test')).filter(f => f.endsWith('.test.mjs'))
    .filter(f => names.test(read('api/test/' + f).split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n'))).map(f => 'api/test/' + f)
  assert.deepEqual(found.sort(), [...registry.notes].sort(), 'add a new one to parts.notes in scripts/testing/suites.json')
})
