// The lister's own tests (scripts/testing/catalogue.mjs), on small trees of
// fixture files in git repositories made for each test in the system's temp
// folder. CI runs them in the areas job: node --test scripts/testing/test/*.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { readTests, scan, partsOf, globRe, workflowJobs, numbered, listTests, prLine, summaryText, stepIn, testsUnder, namedPaths, MANUAL_STATUS } from '../catalogue.mjs'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const LISTER = path.join(REPO, 'scripts/testing/catalogue.mjs')

const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=Lister test', '-c', 'user.email=lister@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' })

/** A git repository holding these files, committed; removed when the test ends. */
function tree(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lister-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  git(dir, 'init', '-q', '-b', 'main')
  write(dir, files)
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'one')
  return dir
}
function write(dir, files) {
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true })
    fs.writeFileSync(path.join(dir, f), typeof text === 'string' ? text : JSON.stringify(text, null, 2))
  }
}

const REGISTRY = {
  groups: [
    { id: 'unit', name: 'Unit tests', counts: 'tests' },
    { id: 'api', name: 'API tests', counts: 'tests' },
    { id: 'pipeline', name: 'Other pipeline checks', counts: 'tests' },
    { id: 'hand', name: 'Run by hand', counts: 'suites' },
  ],
  automated: ['unit', 'api'],
  tags: [{ tag: 'near midnight', calls: ['sellTwoDays'] }],
  suites: [
    { id: 'shared', name: 'Shared', group: 'unit', kind: 'node', globs: ['shared/test/*.test.mjs'],
      runs: { where: 'every-pr', workflow: '.github/workflows/ci.yml', job: 'shared-tests' } },
    { id: 'api', name: 'API', group: 'api', kind: 'node', globs: ['api/test/*.test.mjs'], wipes: { database: 'its own' },
      parts: { total: 2, alone: ['api/test/tenant-sweep.test.mjs'] } },
    { id: 'windows', name: 'Windows', group: 'pipeline', kind: 'count', file: 'hub/install-test.ps1', pattern: '^Check\\s', nameFrom: 'last-string' },
    { id: 'database', name: 'Database', group: 'pipeline', kind: 'steps',
      runs: { where: 'every-pr', workflow: '.github/workflows/ci.yml', job: 'database' },
      checks: [{ name: 'Migrate', match: 'name: Migrate an empty database' }] },
    { id: 'report-tool', name: 'A tool', group: 'hand', kind: 'tool', file: 'api/scripts/tool.js' },
  ],
}

const CI = `name: CI
on: [push]
jobs:
  database:
    runs-on: ubuntu-latest
    steps:
      - name: Migrate an empty database
        run: node scripts/migrate.js
  shared-tests:
    runs-on: ubuntu-latest
    steps:
      - run: node --test shared/test/*.test.mjs
`

const BASE = {
  'scripts/testing/suites.json': REGISTRY,
  '.github/workflows/ci.yml': CI,
  'hub/install-test.ps1': "Check ($a) 'the service is running'\nCheck ($b) 'the installer finished'\nCheck ($c) 'the installer finished'\n",
  'api/scripts/tool.js': '// a tool\n',
  'shared/test/money.test.mjs': `import { test } from 'node:test'
// test('in a comment is no test')
test('adds pence', () => { const s = "test('in a string')"; })
test(\`rounds \${'half'} up\`, () => {})
test('one ' + kind + ' two', () => {})
`,
  'api/test/tenant-sweep.test.mjs': "test('every route refuses another tenant', async () => { await resetAndSeed() })\n",
  'api/test/b-thing.test.mjs': "before(async () => { await resetAndSeed() })\ntest('b', () => {})\n",
  'api/test/a-thing.test.mjs': "test('a1', () => { sellTwoDays() })\ntest('a2', () => {})\n",
  'api/test/a.thing.test.mjs': "test('dot', () => {})\n",
}

test('readTests finds top-level tests and reads their names, past comments, strings and regex literals', () => {
  const { tests } = readTests(`
import { test } from 'node:test'
// test('commented out')
/* test('in a block comment') */
const re = /it's "quoted"/g
const s = 'test(\\'in a string\\')'
test('plain', () => {})
test("double", async t => { await t.test('a subtest is no top-level test') })
test(\`template \${'with'} \${x.y}\`, () => {})
test('a ' + what + ' b', () => {})
test(\`no parts\`, () => {})
`)
  assert.deepEqual(tests.map(t => [t.name, t.line]), [
    ['plain', 7], ['double', 8], ["template ${'with'} ${x.y}", 9], ['a ${what} b', 10], ['no parts', 11],
  ])
})

test('readTests counts the entries of the loops that make tests', () => {
  const { tests } = readTests(`
const FAULTS = [['a', 1], ['b', 2], ['c', 3]]
const MORE = [{ x: 1 }, { x: 2 }]
const CASES = [...FAULTS.map(f => f), ...MORE]
for (const [what] of [['one'], ['two']]) {
  test(\`inline \${what}\`, () => {})
}
for (const c of CASES) test('spread', () => {})
for (const f of FAULTS.map(x => x)) {
  test('mapped', () => {})
}
for (let i = 0; i < 4; i++) {
  test('counted', () => {})
}
for (const f of somethingElse()) {
  test('unknown', () => {})
}
`)
  assert.deepEqual(tests.map(t => [t.name, t.loop, t.made]), [
    ['inline ${what}', true, 2], ['spread', true, 5], ['mapped', true, 3], ['counted', true, 4], ['unknown', true, null],
  ])
})

test('readTests tags skipped, only and conditional tests, and names the calls', () => {
  const { tests, wipes, calls } = readTests(`
test.skip('off', () => {})
test.only('alone', () => {})
test('on Linux only', { skip: process.platform !== 'linux' }, () => {})
test('skips inside', t => { if (!ok) return t.skip('no Redis') })
test('plain', async () => { ids = await resetAndSeed(); sellTwoDays() })
`)
  assert.deepEqual(tests.map(t => t.tags), [['skipped'], ['only'], ['may skip'], ['may skip'], []])
  assert.equal(wipes, true)
  assert.ok(calls.has('sellTwoDays'))
})

test('scan keeps line numbers across template literals and multi-line comments', () => {
  const toks = scan('const a = `one\n${b}\ntwo`\n/* x\ny */\nfoo')
  assert.equal(toks.find(t => t.v === 'foo').line, 6)
})

test('numbered gives a repeated name its place', () => {
  assert.deepEqual(numbered([{ name: 'a' }, { name: 'b' }, { name: 'a' }, { name: 'a' }]).map(r => r.name), ['a', 'b', 'a (2)', 'a (3)'])
})

test("partsOf follows Node's shard rule: code-unit order, the sweep alone", () => {
  const files = ['api/test/ab.test.mjs', 'api/test/a-b.test.mjs', 'api/test/aB.test.mjs', 'api/test/a.b.test.mjs', 'api/test/tenant-sweep.test.mjs']
  const parts = partsOf(files, 2, ['api/test/tenant-sweep.test.mjs'])
  // '-' (45) < '.' (46) < 'B' (66) < 'b' (98)
  assert.deepEqual(Object.fromEntries(parts), {
    'api/test/a-b.test.mjs': '1', 'api/test/a.b.test.mjs': '2', 'api/test/aB.test.mjs': '1', 'api/test/ab.test.mjs': '2',
    'api/test/tenant-sweep.test.mjs': 'sweep',
  })
})

test('globRe reads globs as check-areas.mjs does', () => {
  assert.ok(globRe('shared/test/*.test.mjs').test('shared/test/a.test.mjs'))
  assert.ok(!globRe('shared/test/*.test.mjs').test('shared/test/x/a.test.mjs'))
  assert.ok(globRe('a/**/b.js').test('a/b.js'))
  assert.ok(globRe('a/**/b.js').test('a/x/y/b.js'))
  assert.ok(globRe('x.{js,mjs}').test('x.mjs'))
})

test('workflowJobs finds the jobs of a workflow file', () => {
  assert.deepEqual(Object.keys(workflowJobs(CI)), ['database', 'shared-tests'])
})

test('listTests lists a tree: tests, loops, parts, wipes, tags, counts and named rows', t => {
  const dir = tree(t, BASE)
  const doc = listTests({ root: dir })
  assert.deepEqual(doc.unlisted, [])
  assert.equal(doc.totals.automated.tests, 3 + 1 + 1 + 2 + 1)
  assert.equal(doc.totals.automated.files, 5)
  const file = f => doc.files.find(x => x.file === f)
  assert.deepEqual(file('shared/test/money.test.mjs').tests.map(r => r.name), ['adds pence', "rounds ${'half'} up", 'one ${kind} two'])
  assert.deepEqual(Object.fromEntries(doc.files.filter(f => f.suite === 'api').map(f => [f.file, f.part])), {
    'api/test/a-thing.test.mjs': '1', 'api/test/a.thing.test.mjs': '2', 'api/test/b-thing.test.mjs': '1', 'api/test/tenant-sweep.test.mjs': 'sweep',
  })
  assert.equal(file('api/test/b-thing.test.mjs').wipes, true)
  assert.equal(file('api/test/a-thing.test.mjs').wipes, false)
  assert.deepEqual(file('api/test/a-thing.test.mjs').tags, ['near midnight'])
  assert.equal(file('shared/test/money.test.mjs').wipes, false, 'a suite with no database never wipes')
  assert.deepEqual(file('hub/install-test.ps1').tests.map(r => r.name), ['the service is running', 'the installer finished', 'the installer finished (2)'])
  assert.deepEqual(doc.files.find(f => f.suite === 'database').tests.map(r => [r.name, r.line]), [['Migrate', 7]])
  assert.equal(doc.totals.groups.hand.suites, 1)
  assert.match(summaryText(doc), /^Tests at [0-9a-f]{7}: 8 automated tests in 5 files \(unit tests 3, API tests 5\)\./)
})

test('listTests names what is not listed: a stray test file, a gone path, a gone job, a gone step', t => {
  const reg = structuredClone(REGISTRY)
  reg.suites.push({ id: 'gone', name: 'Gone', group: 'hand', kind: 'tool', file: 'api/scripts/gone.js' })
  reg.suites.push({ id: 'nojob', name: 'No job', group: 'pipeline', kind: 'steps', runs: { workflow: '.github/workflows/ci.yml', job: 'deploy' }, checks: [] })
  reg.suites.find(s => s.id === 'database').checks.push({ name: 'Again', match: 'name: Migrate again' })
  const dir = tree(t, { ...BASE, 'scripts/testing/suites.json': reg, 'hub/test/stray.test.mjs': "test('x', () => {})\n" })
  const { unlisted } = listTests({ root: dir })
  assert.equal(unlisted.length, 4)
  assert.ok(unlisted.some(u => u.startsWith('hub/test/stray.test.mjs: a test file in no suite')))
  assert.ok(unlisted.some(u => u.includes('api/scripts/gone.js, which is not in the code')))
  assert.ok(unlisted.some(u => u.includes('job deploy, which is not in .github/workflows/ci.yml')))
  assert.ok(unlisted.some(u => u.includes('"name: Migrate again" is no longer in job database')))
  // The command line's check fails on them.
  assert.throws(() => execFileSync(process.execPath, [LISTER, 'check', '--root', dir], { encoding: 'utf8', stdio: 'pipe' }), e => e.status === 1)
})

test('with a commit it reads that commit, not the files on disk, and pr says what a branch adds', t => {
  const dir = tree(t, BASE)
  const first = git(dir, 'rev-parse', 'HEAD').trim()
  write(dir, { 'shared/test/money.test.mjs': "test('only one now', () => {})\n" })
  assert.equal(listTests({ root: dir, rev: first }).files.find(f => f.file === 'shared/test/money.test.mjs').tests.length, 3)
  assert.equal(listTests({ root: dir }).files.find(f => f.file === 'shared/test/money.test.mjs').tests.length, 1)
  git(dir, 'checkout', '-q', '--', '.')
  git(dir, 'checkout', '-q', '-b', 'branch')
  write(dir, { 'shared/test/new.test.mjs': "test('n1', () => {})\ntest('n2', () => {})\n" })
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'two')
  assert.equal(prLine(listTests({ root: dir }), listTests({ root: dir, rev: first })), 'Tests 10, +2 in this pull request (shared 5).')
  const out = execFileSync(process.execPath, [LISTER, 'pr', 'main', '--root', dir], { encoding: 'utf8' })
  assert.equal(out.trim(), 'Tests 10, +2 in this pull request (shared 5).')
})

test('the areas come from the commit\'s own check-areas.mjs and areas.json', t => {
  const dir = tree(t, {
    ...BASE,
    'scripts/check-areas.mjs': fs.readFileSync(path.join(REPO, 'scripts/check-areas.mjs'), 'utf8'),
    'areas.json': { templates: [], shared: [], areas: { money: { paths: ['shared/test/money.test.mjs'] }, core: { paths: ['api/**'] } } },
  })
  const doc = listTests({ root: dir })
  const area = f => doc.files.find(x => x.file === f).area
  assert.equal(area('shared/test/money.test.mjs'), 'money')
  assert.equal(area('api/test/a-thing.test.mjs'), 'core')
  assert.equal(area('hub/install-test.ps1'), null)
  const first = git(dir, 'rev-parse', 'HEAD').trim()
  assert.equal(listTests({ root: dir, rev: first }).files.find(x => x.file === 'shared/test/money.test.mjs').area, 'money')
})

test('the registry given in place of the commit\'s lists a commit from before it', t => {
  const files = { ...BASE }
  delete files['scripts/testing/suites.json']
  const dir = tree(t, files)
  assert.throws(() => listTests({ root: dir, rev: 'HEAD' }), /suites\.json is not in HEAD/)
  assert.equal(listTests({ root: dir, rev: 'HEAD', registry: JSON.stringify(REGISTRY) }).totals.automated.tests, 8)
})

test('readTests reads the other loop shapes: forEach and map callbacks, for await, nested loops with no braces', () => {
  const { tests } = readTests(`
const NAMES = ['a', 'b']
;[1, 2, 3].forEach(x => test('each ' + x, () => {}))
NAMES.map(n => test(\`mapped \${n}\`, () => {}))
something().forEach(x => { test('unknown each', () => {}) })
for await (const x of gen()) {
  test('awaited', () => {})
}
for (const x of [1, 2, 3].map(f)) test('over a map', () => {})
for (const a of [1, 2]) for (const b of [1, 2, 3]) test('nested', () => {})
for (const a of NAMES) for (let i = 0; i < 4; i++) {
  test('nested in braces', () => {})
}
`)
  assert.deepEqual(tests.map(t => [t.name, t.loop, t.made]), [
    ['each ${x}', true, 3], ['mapped ${n}', true, 2], ['unknown each', true, null], ['awaited', true, null],
    ['over a map', true, 3], ['nested', true, 6], ['nested in braces', true, 8],
  ])
})

test('readTests reads a regex after an if head or a block, and inside a template, and skips a method named test', () => {
  const { tests } = readTests(`
const o = { test(a) { return a } }
test('one', () => {
  if (name) /'/.test(name)
  while (x) /"/.exec(x)
})
if (ok) { done() }
/'/.test(s)
test(\`two \${/'/.test(s) ? 'yes' : 'no'} \${a /* it's */ + b}\`, () => {})
const half = a / b / c
test('three', () => {})
`)
  assert.deepEqual(tests.map(t => [t.name, t.line]), [
    ['one', 3], ["two ${/'/.test(s) ? 'yes' : 'no'} ${a /* it's */ + b}", 9], ['three', 11],
  ])
})

test('numbered never gives a place a name the file has of its own', () => {
  assert.deepEqual(numbered([{ name: 'X' }, { name: 'X' }, { name: 'X (2)' }]).map(r => r.name), ['X', 'X (3)', 'X (2)'])
  assert.deepEqual(numbered([{ name: 'X (2)' }, { name: 'X' }, { name: 'X' }, { name: 'X' }]).map(r => r.name), ['X (2)', 'X', 'X (3)', 'X (4)'])
})

test('stepIn finds a step by its name or its one-line run', () => {
  const job = workflowJobs(CI)['shared-tests'].text
  assert.ok(stepIn(job, 'node --test shared/test/*.test.mjs'))
  assert.ok(stepIn(workflowJobs(CI).database.text, 'Migrate an empty database'))
  assert.ok(!stepIn(job, 'node --test'))
  assert.ok(!stepIn(job, 'hub tests'))
})

const SIM = {
  'sim/lib/reconcile.mjs': "export const CHECKS = [\n  ['A1', 'Set-up'],\n  ['A2', 'Bookings'],\n]\n",
  'sim/lib/reconcileChain.mjs': "export const RUN_CHECKS = [\n  ['C1', 'Chain totals'],\n]\n",
  'sim/scenarios/small.json': JSON.stringify({ name: 'small' }),
  'sim/scenarios/chain.json': JSON.stringify({ name: 'chain', chain: true }),
}
const simRegistry = (job, extra = {}) => {
  const reg = structuredClone(REGISTRY)
  reg.suites.push({ id: 'sim-nightly', name: 'Nightly', group: 'pipeline', kind: 'simulator', wipes: { database: 'its own' },
    checkFiles: ['sim/lib/reconcile.mjs', 'sim/lib/reconcileChain.mjs'], runs: { where: 'nightly', workflow: '.github/workflows/sim.yml', job }, ...extra })
  reg.suites.push({ id: 'sim-scenarios', name: 'Scenarios', group: 'hand', kind: 'simulator', perScenario: true, globs: ['sim/scenarios/*.json'],
    checkFiles: ['sim/lib/reconcile.mjs', 'sim/lib/reconcileChain.mjs'] })
  return reg
}
const SIM_YML = `name: Sim
on: [workflow_dispatch]
jobs:
  scenarios:
    runs-on: ubuntu-latest
    steps:
      - run: node sim/run.mjs --scenario sim/scenarios/small.json --seed 42
      - run: node sim/run.mjs --scenario sim/scenarios/small.json --seed 43
      - run: node sim/run.mjs --scenario sim/scenarios/chain.json --seed 42
`

test('a job that runs one scenario twice lists it once, and every row is one of a kind', t => {
  const dir = tree(t, {
    ...BASE, ...SIM, '.github/workflows/sim.yml': SIM_YML, 'scripts/testing/suites.json': simRegistry('scenarios'),
    'shared/test/twice.test.mjs': "test('X', () => {})\ntest('X', () => {})\ntest('X (2)', () => {})\n",
  })
  const doc = listTests({ root: dir })
  assert.deepEqual(doc.unlisted, [])
  assert.deepEqual(doc.files.find(f => f.file === 'shared/test/twice.test.mjs').tests.map(r => r.name), ['X', 'X (3)', 'X (2)'])
  const nightly = doc.files.filter(f => f.suite === 'sim-nightly')
  assert.deepEqual(nightly.map(f => [f.file, f.tests.map(r => r.name)]), [
    ['sim/scenarios/small.json', ['A1 Set-up', 'A2 Bookings']],
    ['sim/scenarios/chain.json', ['A1 Set-up', 'A2 Bookings', 'C1 Chain totals']],
  ])
  assert.deepEqual(doc.files.filter(f => f.suite === 'sim-scenarios').map(f => [f.file, f.tests[0].made, f.tests[0].counts]), [
    ['sim/scenarios/chain.json', 3, 3], ['sim/scenarios/small.json', 2, 2],
  ])
  assert.equal(doc.suites.find(s => s.id === 'sim-scenarios').tests, 5)
  // A suite that wipes a database marks every file of a kind other than node.
  assert.ok(nightly.every(f => f.wipes))
  assert.ok(doc.files.filter(f => f.suite === 'sim-scenarios').every(f => !f.wipes))
})

test('check names a simulator whose checks cannot be read, a gone docs path and a gone step', t => {
  const reg = simRegistry('scenarios')
  reg.suites.find(s => s.id === 'shared').runs.step = 'node --test shared/test/*.test.mjs'
  reg.suites.find(s => s.id === 'database').runs.step = 'Migrate again'
  reg.suites.find(s => s.id === 'report-tool').docs = 'docs/GONE.md'
  const files = { ...BASE, ...SIM, '.github/workflows/sim.yml': SIM_YML, 'scripts/testing/suites.json': reg }
  // The checks moved to a file the registry does not name, and RUN_CHECKS written another way.
  delete files['sim/lib/reconcile.mjs']
  files['sim/lib/checks.mjs'] = SIM['sim/lib/reconcile.mjs']
  files['sim/lib/reconcileChain.mjs'] = 'export const RUN_CHECKS = [{ id: "C1" }]\n'
  const dir = tree(t, files)
  const { unlisted } = listTests({ root: dir })
  const has = text => assert.ok(unlisted.some(u => u.includes(text)), text + ' in ' + JSON.stringify(unlisted, null, 1))
  has('sim-nightly: the registry names sim/lib/reconcile.mjs, which is not in the code')
  has("sim-nightly: no CHECKS = [['id', 'what'], ...] is read")
  has("sim-nightly: no RUN_CHECKS = [['id', 'what'], ...] is read")
  has("sim-scenarios: no CHECKS = [['id', 'what'], ...] is read")
  has('report-tool: the registry names docs/GONE.md, which is not in the code')
  has('database: the registry names step "Migrate again", which is not a step of job database')
  assert.ok(!unlisted.some(u => u.startsWith('shared:')), 'a step found by its run')
})

test('testsUnder: the tests a describe written on a line holds, for a skipped describe Node reports alone', () => {
  const src = `import { describe, it, test } from 'node:test'
test('before', () => {})
describe.skip('later', () => {
  it('l1', () => {})
  describe('inner', () => { it('l2', () => {}) })
})
describe('open', () => { it('o1', () => {}) })
test('after', () => {})
`
  assert.deepEqual(testsUnder(src, 3).map(t => [t.name, t.line]), [['l1', 4], ['l2', 5]])
  assert.deepEqual(testsUnder(src, 5).map(t => t.name), ['l2'])
  assert.deepEqual(testsUnder(src, 7).map(t => t.name), ['o1'])
  assert.deepEqual(testsUnder(src, 2), [], 'a line with no describe on it')
  assert.deepEqual(testsUnder('describe.todo(\'cut\', () => {\n  it(\'c1\', () => {})\n', 1).map(t => t.name), ['c1'], 'a file cut short still reads what is there')
})

// ── Manual checks (C3) ──────────────────────────────────────

const MANUAL = {
  id: 'printer', name: 'Printer trial', group: 'manual', kind: 'manual', status: 'ready',
  file: 'docs/POS.md', match: '**Printing**', tool: 'report-tool',
  needs: ['hardware'], runs: { where: 'by-hand', trigger: 'By hand' },
  areas: ['hub', 'till'], paths: ['office/**'],
  proves: 'The hub prints a ticket (`docs/POS.md`).',
  steps: ['Run `node hub/print.js <ip>`.', 'From its folder: `cd hub && node print.js --status`.', 'Its tests: `cd hub && node --test test/*.test.mjs`.'],
  evidence: 'A photo of the ticket.',
  docs: 'docs/POS.md',
}
const MANUAL_FILES = {
  'docs/POS.md': '# The till\n\n## Trials\n\n1. **Printing**: the hub prints.\n',
  'hub/print.js': '// print\n',
  'hub/test/print.test.mjs': "test('prints', () => {})\n",
  'office/app.js': '// the app\n',
  'areas.json': { templates: [], shared: [], areas: { hub: { paths: ['hub/**'] }, till: { paths: ['pos/**'] } } },
}
const withManual = (...checks) => {
  const reg = structuredClone(REGISTRY)
  reg.groups.push({ id: 'manual', name: 'Manual checks', counts: 'suites' })
  reg.suites.push({ id: 'hub', name: 'Hub', group: 'unit', kind: 'node', globs: ['hub/test/*.test.mjs'] }, ...checks)
  return { ...BASE, ...MANUAL_FILES, 'scripts/testing/suites.json': reg }
}

test('a manual check is one row of its kind at its match, and its suite carries its steps, proof, areas and evidence', t => {
  const dir = tree(t, withManual(MANUAL))
  const doc = listTests({ root: dir })
  assert.deepEqual(doc.unlisted, [])
  const f = doc.files.find(x => x.suite === 'printer')
  assert.equal(f.file, 'docs/POS.md')
  assert.deepEqual(f.tests.map(r => [r.name, r.line, r.kind, r.counts]), [['Printer trial', 5, 'manual', 1]])
  const s = doc.suites.find(x => x.id === 'printer')
  assert.equal(s.kind, 'manual')
  assert.equal(s.status, 'ready')
  assert.equal(s.tool, 'report-tool')
  assert.deepEqual(s.areas, ['hub', 'till'])
  assert.deepEqual(s.paths, ['office/**'])
  assert.equal(s.steps.length, 3)
  assert.match(s.proves, /prints a ticket/)
  assert.equal(s.evidence, 'A photo of the ticket.')
  assert.equal(s.notCounted, null)
  assert.deepEqual(doc.totals.groups.manual, { suites: 1, files: 1, tests: 1 })
  assert.equal(doc.totals.automated.tests, 8 + 1, 'a manual check is never an automated test (the hub suite adds one)')
})

test('check names what a manual check is missing or names wrongly', t => {
  const bad = {
    ...MANUAL, id: 'bad', name: 'Bad', status: 'soon', proves: '', evidence: ' ', tool: 'no-such-tool', match: '**Gone**',
    areas: ['hub', 'moon'], paths: ['nowhere/**'],
    steps: ['Run `node hub/gone.js`.', 'Then `cd hub && node lib/missing.js` and read `docs/GONE.md`.'],
  }
  const noSteps = { ...MANUAL, id: 'nosteps', name: 'No steps', status: 'parked', steps: [] }
  const toWrite = { ...MANUAL, id: 'towrite', name: 'To write', status: 'to-write', steps: [] }
  const uncounted = { ...MANUAL, id: 'uncounted', name: 'Uncounted', areas: [], paths: [] }
  const said = { ...MANUAL, id: 'said', name: 'Said', areas: [], paths: [], notCounted: 'Done per change.' }
  const runsManual = { ...MANUAL, id: 'runsmanual', name: 'Runs manual', tool: 'printer' }
  // A folder with no glob: the count matches a path whole, so it would never count a change in it.
  const folder = { ...MANUAL, id: 'folder', name: 'Folder', paths: ['office', 'office/', 'office/app.js'] }
  const dir = tree(t, withManual(MANUAL, bad, noSteps, toWrite, uncounted, said, runsManual, folder))
  const { unlisted } = listTests({ root: dir })
  const of = id => unlisted.filter(u => u.startsWith(id + ': ')).map(u => u.slice(id.length + 2))
  assert.deepEqual(of('printer'), [], 'a path from cd <dir> and a glob are found')
  assert.deepEqual(of('bad').sort(), [
    '"**Gone**" is no longer in docs/POS.md',
    'it names the area moon, which is not in areas.json',
    'it runs no-such-tool, which is no suite of the registry',
    'it says nothing of the evidence it expects',
    'it says nothing of what it proves',
    `its path nowhere/** matches nothing in the code`,
    `its status must be one of ${MANUAL_STATUS.join(', ')}`,
    'its words name docs/GONE.md, which is not in the code',
    'its words name hub/gone.js, which is not in the code',
    'its words name lib/missing.js, which is not in the code',
  ])
  assert.deepEqual(of('nosteps'), ['it is parked but has no steps'])
  assert.deepEqual(of('towrite'), [], 'steps still to be written may be empty')
  assert.deepEqual(of('uncounted'), ['it names no areas or paths, and no notCounted to say why its changes are not counted'])
  assert.deepEqual(of('said'), [])
  assert.deepEqual(of('runsmanual'), ['it runs printer, which is no suite of the registry'], 'a manual check runs a tool, never another manual check')
  assert.deepEqual(of('folder'), ['its path office is a folder: write it as office/**', 'its path office/ is a folder: write it as office/**'],
    'a file named whole is fine')
})

test('namedPaths reads the paths in backticks, from a cd folder too, and leaves other words', () => {
  assert.deepEqual(namedPaths('Run `node hub/bin/test-print.js <ip> --cols 48`, then `cd sim && node run.mjs --scenario scenarios/s1.json`.'), [
    { path: 'hub/bin/test-print.js', base: null },
    { path: 'scenarios/s1.json', base: 'sim' },
  ])
  assert.deepEqual(namedPaths('`eval "$(scripts/test-env.sh eval)"`'), [{ path: 'scripts/test-env.sh', base: null }])
  assert.deepEqual(namedPaths('`http://127.0.0.1:3093` and `--out <file.json>` and `pos.` and no ticks: api/x.js'), [])
  assert.deepEqual(namedPaths(null), [])
})
