// scripts/check-rules.mjs: the guard hook's rules on a whole change, as CI runs them.
// Each test makes a small git repository of its own in the system's temp folder.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, unlinkSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { checkRules } from '../../check-rules.mjs'

const made = []
after(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }) })

function repo () {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'check-rules-'))
  made.push(dir)
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  const put = (file, text) => {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
    writeFileSync(path.join(dir, file), text)
  }
  const commit = (message, files = {}, removed = []) => {
    for (const [file, text] of Object.entries(files)) put(file, text)
    for (const file of removed) unlinkSync(path.join(dir, file))
    git('add', '-A')
    git('commit', '-q', '--allow-empty', '-m', message)
    return git('rev-parse', 'HEAD').trim()
  }
  git('init', '-q', '-b', 'main')
  commit('Base', {
    'docs/claude/areas/core.md': '# Core\n',
    'docs/claude/areas/stock.md': '# Stock\n',
    'migrations/001_core_one.sql': 'CREATE TABLE a (id int);\n',
    'migrations/002_core_two.sql': 'CREATE TABLE b (id int);\n',
    'README.md': 'Hello\n'
  })
  git('checkout', '-q', '-b', 'feature')
  return { dir, git, commit, check: (opts = {}) => checkRules({ cwd: dir, base: 'main', head: 'HEAD', ...opts }) }
}

const messages = problems => problems.map(p => p.message)

test('a clean change has no problems', () => {
  const r = repo()
  r.commit('Stock: a table', {
    'migrations/003_stock_counts.sql': 'CREATE TABLE c (id int);\nCREATE FUNCTION f() RETURNS void AS $$\nBEGIN\n  NULL;\nEND\n$$ LANGUAGE plpgsql;\n',
    'README.md': 'Hello again\n'
  })
  assert.deepEqual(r.check(), [])
})

test('a new migration needs NNN_<area>_<slug>.sql with a real area', () => {
  const r = repo()
  r.commit('Two bad names', {
    'migrations/003_counts.sql': 'SELECT 1;\n',
    'migrations/004_nope_counts.sql': 'SELECT 1;\n'
  })
  const found = messages(r.check())
  assert.equal(found.length, 2)
  assert.match(found.find(m => m.includes('003_counts')), /name a new migration NNN_<area>_<slug>\.sql/)
  assert.match(found.find(m => m.includes('004_nope')), /"nope" is not an area/)
})

test('a number taken, or not above main, is refused', () => {
  const r = repo()
  r.commit('Taken and low', { 'migrations/002_stock_again.sql': 'SELECT 1;\n' })
  const found = messages(r.check())
  assert.equal(found.length, 1)
  assert.match(found[0], /number 002 is taken on the branch/)
  assert.match(found[0], /Use 003/)
})

test('main moving on after the migration was added is fine, as the runner tracks names', () => {
  const r = repo()
  r.commit('Mine', { 'migrations/003_stock_mine.sql': 'SELECT 1;\n' })
  r.git('checkout', '-q', 'main')
  r.commit('Theirs', { 'migrations/003_core_theirs.sql': 'SELECT 1;\n', 'migrations/004_core_more.sql': 'SELECT 1;\n' })
  r.git('checkout', '-q', 'feature')
  r.git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'merge', '-q', '--no-edit', 'main')
  assert.deepEqual(r.check(), [])
})

test('a migration added after main was merged in must be above main', () => {
  const r = repo()
  r.git('checkout', '-q', 'main')
  r.commit('Theirs', { 'migrations/003_core_theirs.sql': 'SELECT 1;\n' })
  r.git('checkout', '-q', 'feature')
  r.git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'merge', '-q', '--no-edit', 'main')
  r.commit('Mine, too low', { 'migrations/003_stock_mine.sql': 'SELECT 1;\n' })
  const found = messages(r.check())
  assert.equal(found.length, 1)
  assert.match(found[0], /003_stock_mine\.sql: number 003 is taken on the branch/)
})

test('a wave that reserved its numbers may add them out of order', () => {
  const r = repo()
  r.commit('The later step first', { 'migrations/004_core_later.sql': 'SELECT 1;\n' })
  r.commit('The earlier step', { 'migrations/003_stock_earlier.sql': 'SELECT 1;\n' })
  assert.deepEqual(r.check(), [])
})

test('the same number twice in one commit is refused once', () => {
  const r = repo()
  r.commit('Two at once', { 'migrations/003_stock_a.sql': 'SELECT 1;\n', 'migrations/003_stock_b.sql': 'SELECT 1;\n' })
  const found = messages(r.check())
  assert.equal(found.length, 1)
  assert.match(found[0], /number 003 is used twice in this change/)
})

test('an applied migration may not be changed or removed', () => {
  const r = repo()
  r.commit('Edit one, remove one', { 'migrations/001_core_one.sql': 'CREATE TABLE a (id bigint);\n' }, ['migrations/002_core_two.sql'])
  const found = messages(r.check())
  assert.equal(found.length, 2)
  assert.match(found.find(m => m.startsWith('migrations/001')), /this change changes it/)
  assert.match(found.find(m => m.startsWith('migrations/002')), /this change removes it/)
})

test('a migration made and then changed on the same branch is fine', () => {
  const r = repo()
  r.commit('New', { 'migrations/003_stock_new.sql': 'SELECT 1;\n' })
  r.commit('Fixed', { 'migrations/003_stock_new.sql': 'SELECT 2;\n' })
  assert.deepEqual(r.check(), [])
})

test('BEGIN; or COMMIT; in a new migration is refused, with its line', () => {
  const r = repo()
  r.commit('Wrapped', { 'migrations/003_stock_wrapped.sql': '-- a table\n\nBEGIN;\nCREATE TABLE c (id int);\nCOMMIT;\n' })
  const problems = r.check()
  assert.equal(problems.length, 1)
  assert.equal(problems[0].file, 'migrations/003_stock_wrapped.sql')
  assert.equal(problems[0].line, 3)
  assert.match(problems[0].message, /no BEGIN or COMMIT/)
})

test('a no-break space or byte order mark the change adds is refused, with its line', () => {
  const r = repo()
  r.commit('Characters', {
    'docs/a.md': 'one\ntwo\u00A0words\n',
    'docs/b.md': '\uFEFFheading\n'
  })
  const problems = r.check()
  assert.equal(problems.length, 2)
  const a = problems.find(p => p.file === 'docs/a.md')
  assert.equal(a.line, 2)
  assert.match(a.message, /no-break space/)
  assert.ok(problems.find(p => p.file === 'docs/b.md'))
})

test('a line that already held a no-break space may be changed, and the escape is fine', () => {
  const r = repo()
  r.git('checkout', '-q', 'main')
  r.commit('Old text', { 'docs/old.md': 'price\u00A010\n' })
  r.git('checkout', '-q', 'feature')
  r.git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'merge', '-q', '--no-edit', 'main')
  r.commit('Edit it', { 'docs/old.md': 'price\u00A012\n', 'src/x.js': "const nbsp = '\\u00A0'\n" })
  assert.deepEqual(r.check(), [])
})

test('a model id in a commit message is refused; a path holding claude-0 is not one', () => {
  const r = repo()
  r.commit('Notes from /tmp/claude-0/scratchpad', { 'docs/a.md': 'a\n' })
  assert.deepEqual(r.check(), [])
  r.commit('Built with claude-opus-4-1', { 'docs/b.md': 'b\n' })
  const found = messages(r.check())
  assert.equal(found.length, 1)
  assert.match(found[0], /"claude-opus-4-1" is a model id/)
})

test('a model id in the pull request title or text is refused', () => {
  const r = repo()
  r.commit('Fine', { 'docs/a.md': 'a\n' })
  assert.deepEqual(r.check({ prText: { title: 'Stock: counts', body: 'Generated with Claude Code' } }), [])
  const found = messages(r.check({ prText: { title: 'Stock: counts', body: 'Model: claude-sonnet-4-5' } }))
  assert.equal(found.length, 1)
  assert.match(found[0], /pull request's text: "claude-sonnet-4-5"/)
})

test('a base of all zeros checks the last commit only', () => {
  const r = repo()
  r.commit('Built with claude-opus-4-1', { 'docs/a.md': 'a\n' })
  r.commit('Clean', { 'docs/b.md': 'b\n' })
  assert.deepEqual(r.check({ base: '0000000000000000000000000000000000000000' }), [])
  assert.equal(r.check().length, 1)
})

test('a migration renamed on the branch takes no number with its old name', () => {
  const r = repo()
  r.commit('Bad name', { 'migrations/003_counts.sql': 'SELECT 1;\n' })
  assert.match(messages(r.check())[0], /name a new migration/)
  r.git('mv', 'migrations/003_counts.sql', 'migrations/003_stock_counts.sql')
  r.commit('Named right')
  assert.deepEqual(r.check(), [])
  r.commit('Swapped', { 'migrations/003_stock_count_sheets.sql': 'SELECT 1;\n' }, ['migrations/003_stock_counts.sql'])
  assert.deepEqual(r.check(), [])
})

test('a migration first added in a merge commit is checked too', () => {
  const r = repo()
  r.git('checkout', '-q', 'main')
  r.commit('Theirs', { 'migrations/003_core_theirs.sql': 'SELECT 1;\n' })
  r.git('checkout', '-q', 'feature')
  r.git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'merge', '-q', '--no-ff', '--no-commit', 'main')
  r.commit('Merge main, with a migration of my own', { 'migrations/002_stock_low.sql': 'SELECT 1;\n' })
  const found = messages(r.check())
  assert.equal(found.length, 1)
  assert.match(found[0], /002_stock_low\.sql: number 002 is taken on the branch/)
})

test('the number it suggests is free at the head as well', () => {
  const r = repo()
  r.commit('Low', { 'migrations/002_stock_low.sql': 'SELECT 1;\n' })
  r.commit('Next', { 'migrations/003_stock_next.sql': 'SELECT 1;\n' })
  const found = messages(r.check())
  assert.equal(found.length, 1)
  assert.match(found[0], /Use 004/)
})

test('moving a file that already holds a byte order mark passes', () => {
  const r = repo()
  r.git('checkout', '-q', 'main')
  r.commit('Old file', { 'shared/old.js': 'export const a = 1\nconst bom = "\uFEFF"\nexport const b = 2\n' })
  r.git('checkout', '-q', 'feature')
  r.git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'merge', '-q', '--no-edit', 'main')
  mkdirSync(path.join(r.dir, 'shared/menus'), { recursive: true })
  r.git('mv', 'shared/old.js', 'shared/menus/old.js')
  r.commit('Move it')
  assert.deepEqual(r.check(), [])
})

test('a base this clone lacks checks the last commit only, with a note', () => {
  const r = repo()
  r.commit('Built with claude-opus-4-1', { 'docs/a.md': 'a\n' })
  r.commit('Clean', { 'docs/b.md': 'b\n' })
  const notes = []
  assert.deepEqual(r.check({ base: '1234567890abcdef1234567890abcdef12345678', notes }), [])
  assert.equal(notes.length, 1)
  assert.match(notes[0], /not in this clone/)
})

test('on main the advice is to leave what the deploy ran', () => {
  const r = repo()
  r.commit('Bad name with claude-opus-4-1', { 'migrations/003_counts.sql': 'SELECT 1;\n' })
  const found = messages(r.check({ onMain: true }))
  assert.equal(found.length, 2)
  assert.match(found.find(m => m.startsWith('migrations/')), /leave it \(renaming it would apply it again\)/)
  assert.match(found.find(m => m.startsWith('commit ')), /history is not rewritten: leave it/)
  assert.doesNotMatch(found.join('\n'), /Make the branch again/)
})
