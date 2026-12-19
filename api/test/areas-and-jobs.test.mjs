// The lists gathered from folders (docs/PARALLEL_WORK.md 3.3, 3.5 and 3.9):
// the route plugins, one file per area in src/areas (registered by app.js),
// the background jobs, one file per job in src/jobs (started by server.js,
// listed on the Platform page's Status as JOBS), and the changelog, one file
// per change in changes/ (printed by scripts/changelog.mjs).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { env } from '../src/config/env.js'
import { loadJobs } from '../src/jobs/queues.js'
import { JOBS } from '../src/services/platformStatus.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const src = path.join(here, '..', 'src')
const jsIn = dir => fs.readdirSync(dir).filter(f => f.endsWith('.js')).sort()
const SLUGS = fs.readdirSync(path.join(here, '..', '..', 'docs', 'claude', 'areas'))
  .filter(f => f.endsWith('.md')).map(f => f.slice(0, -3))

test('every area file is named after an area and lists [plugin, options] pairs', async () => {
  const seen = new Set()
  for (const file of jsIn(path.join(src, 'areas'))) {
    assert.ok(SLUGS.includes(file.slice(0, -3)), 'areas/' + file + ' is named after one of docs/claude/areas')
    const { routes } = await import(pathToFileURL(path.join(src, 'areas', file)).href)
    assert.ok(Array.isArray(routes) && routes.length, 'areas/' + file + ' exports its routes')
    for (const entry of routes) {
      assert.ok(Array.isArray(entry) && entry.length >= 1 && entry.length <= 2, 'areas/' + file + ': [plugin, options]')
      const [plugin, opts] = entry
      assert.equal(typeof plugin, 'function', 'areas/' + file + ': a plugin')
      assert.ok(opts === undefined || (opts && typeof opts === 'object'), 'areas/' + file + ': options are an object')
      // One plugin may be registered more than once with different options (the dashboards).
      const key = (plugin.name || '?') + ' ' + JSON.stringify(opts ?? null)
      assert.ok(!seen.has(key), key + ' is registered twice')
      seen.add(key)
    }
  }
})

test('every route file is registered: in an area file, by app.js, or by another route file', () => {
  const read = f => fs.readFileSync(f, 'utf8')
  const registered = [path.join(src, 'app.js'), ...jsIn(path.join(src, 'areas')).map(f => path.join(src, 'areas', f))].map(read).join('\n')
  const routeFiles = jsIn(path.join(src, 'routes'))
  const routeSources = routeFiles.map(f => read(path.join(src, 'routes', f))).join('\n')
  for (const file of routeFiles) {
    const ref = new RegExp("routes/" + file.replace('.', '\\.') + "'|'\\./" + file.replace('.', '\\.') + "'")
    assert.ok(ref.test(registered) || ref.test(routeSources), 'routes/' + file + ' is in no area file (src/areas)')
  }
})

test('every job is named after its file, on its own queue and the run\'s prefix', async () => {
  const jobs = await loadJobs()
  assert.ok(jobs.length > 0)
  const names = jobs.map(j => j.name)
  assert.equal(new Set(names).size, names.length, 'job names are unique')
  for (const j of jobs) {
    assert.ok(fs.existsSync(path.join(src, 'jobs', j.name + '.js')), j.name + ' is in jobs/' + j.name + '.js')
    assert.equal(j.queue.name, j.name)
    assert.equal(j.queue.qualifiedName, env.QUEUE_PREFIX + ':' + j.name, j.name + ' uses QUEUE_PREFIX')
    assert.ok(typeof j.label === 'string' && j.label.length, j.name + ' has a label')
    assert.ok(j.every === null || (Number.isInteger(j.every) && j.every >= 60_000), j.name + ': every is null or at least a minute')
    assert.equal(typeof j.start, 'function')
  }
  // In order on the Status: by order, ties by name.
  const sorted = [...jobs].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
  assert.deepEqual(names, sorted.map(j => j.name))
})

test('the Status lists every job, in the same order', async () => {
  const jobs = await loadJobs()
  assert.deepEqual(JOBS, jobs.map(j => ({ name: j.name, label: j.label, every: j.every })))
})

// Outstanding 286: a name with a digit in its slug (2026-12-16-sim-s1.md) was
// left out of the changelog without a word. Every file in changes/ but the
// README is read, and the script names on stderr any it can't read.
test('the changelog reads every file in changes/, and names any file it skips', async () => {
  const repo = path.join(here, '..', '..')
  const script = path.join(repo, 'scripts', 'changelog.mjs')
  const { readChanges } = await import(pathToFileURL(script).href)
  assert.equal(typeof readChanges, 'function', 'scripts/changelog.mjs exports readChanges()')
  const real = readChanges(path.join(repo, 'changes'))
  assert.deepEqual(real.skipped, [], 'every file in changes/ is named YYYY-MM-DD-<area>-<slug>.md (changes/README.md)')
  assert.ok(real.files.includes('2026-12-16-sim-s1.md'), 'a slug with a digit is read')

  // The script itself, copied beside a changes/ folder and a CHANGE.md of its own.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'changelog-'))
  try {
    fs.mkdirSync(path.join(tmp, 'scripts'))
    fs.mkdirSync(path.join(tmp, 'changes'))
    fs.copyFileSync(script, path.join(tmp, 'scripts', 'changelog.mjs'))
    fs.writeFileSync(path.join(tmp, 'CHANGE.md'), '# Before the switch\n')
    const put = (name, text) => fs.writeFileSync(path.join(tmp, 'changes', name), text)
    put('README.md', '# How to name a file\n')
    put('2026-12-16-sim-s2.md', '# Simulator S2\n\n- a chain of venues\n')
    put('2026-12-18-cash-sales-import-1.md', '# Sales import 1\n')
    put('2026-11-30-core-host.md', '# Listen address\n')
    put('2026-12-18-Core_Host.md', '# Capitals and an underscore\n')
    put('notes.txt', 'loose notes\n')
    put('.DS_Store', '')
    const run = spawnSync(process.execPath, [path.join(tmp, 'scripts', 'changelog.mjs')], { encoding: 'utf8' })
    assert.equal(run.status, 0, run.stderr)
    const heads = run.stdout.split('\n').filter(l => l.startsWith('## ['))
    assert.deepEqual(heads, ['## [2026-12-18 \u2014 Sales import 1]', '## [2026-12-16 \u2014 Simulator S2]', '## [2026-11-30 \u2014 Listen address]'])
    assert.match(run.stdout, /- a chain of venues/)
    assert.match(run.stdout, /# Before the switch/)
    const warned = run.stderr.trim().split('\n')
    assert.equal(warned.length, 2, run.stderr)
    assert.match(warned[0], /changes\/2026-12-18-Core_Host\.md/)
    assert.match(warned[1], /changes\/notes\.txt/)
    // --since keeps to the files from that day on, without CHANGE.md.
    const since = spawnSync(process.execPath, [path.join(tmp, 'scripts', 'changelog.mjs'), '--since', '2026-12-16'], { encoding: 'utf8' })
    assert.deepEqual(since.stdout.split('\n').filter(l => l.startsWith('## [')), heads.slice(0, 2))
    assert.doesNotMatch(since.stdout, /Before the switch/)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})
