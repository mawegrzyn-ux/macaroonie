// scripts/testing/parts.mjs: which API test files run in which part of CI.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { partsOf, slowFrom, USUAL, SLOW } from '../parts.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const SCRIPT = path.join(ROOT, 'scripts/testing/parts.mjs')
const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' })
const registry = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/testing/suites.json'), 'utf8')).suites.find(s => s.id === 'api').parts

test('with nothing slow the files go round the parts in name order, those alone to the sweep', () => {
  const files = ['ab', 'a-b', 'aB', 'a.b', 'sweep']
  // '-' (45) < '.' (46) < 'B' (66) < 'b' (98)
  assert.deepEqual(Object.fromEntries(partsOf(files, { total: 2, alone: ['sweep'] })), { 'a-b': '1', 'a.b': '2', aB: '1', ab: '2', sweep: 'sweep' })
  assert.deepEqual([...partsOf([...files].reverse(), { total: 2, alone: ['sweep'] })], [...partsOf(files, { total: 2, alone: ['sweep'] })], 'whatever order they are given in')
})

test('the slow files go first, the longest to the emptiest part, and the rest fill up what is left', () => {
  const usual = Array.from({ length: 20 }, (_, i) => 'u' + String(i).padStart(2, '0'))
  const slow = { long: 100, mid: 60, less: 50, gone: 500 }
  const parts = partsOf([...usual, 'less', 'long', 'mid'], { total: 2, slow })
  assert.equal(parts.get('long'), '1')
  assert.deepEqual([parts.get('mid'), parts.get('less')], ['2', '2'])
  assert.ok(!parts.has('gone'), 'a listed file that is not there is not dealt out')
  const seconds = p => [...parts].filter(([, x]) => x === p).reduce((a, [f]) => a + (slow[f] || USUAL), 0)
  assert.ok(Math.abs(seconds('1') - seconds('2')) <= USUAL, seconds('1') + ' and ' + seconds('2'))
})

test('the slow list is read off the result lines: the quickest run of each file, from ' + SLOW + ' seconds', () => {
  const log = files => '2026-12-25T09:11:43.8784834Z TESTPLAT-RESULT ' + JSON.stringify({ kind: 'tests', files }) + '\nmore\n'
  assert.deepEqual(slowFrom([
    log([{ f: 'a', ms: 41_000 }, { f: 'b', ms: 30_000 }, { f: 'c', ms: 900 }, { f: 'd' }]),
    'a log with no line',
    log([{ f: 'a', ms: 60_000 }, { f: 'b', ms: 19_000 }]) + log([{ f: 'e', ms: 90_400 }]),
  ]), { e: 90, a: 41 })
})

test('the parts CI asks for hold every API test file once, close to each other in time by the list', () => {
  const all = fs.readdirSync(path.join(ROOT, 'api/test')).filter(f => f.endsWith('.test.mjs')).map(f => 'test/' + f)
  const seen = [], seconds = []
  for (let n = 1; n <= registry.total; n++) {
    const r = run(n + '/' + registry.total)
    assert.equal(r.status, 0, r.stderr)
    const files = r.stdout.trim().split('\n')
    seen.push(...files)
    seconds.push(files.reduce((a, f) => a + (registry.slow['api/' + f] || USUAL), 0))
  }
  assert.deepEqual(seen.sort(), all.filter(f => !registry.alone.includes('api/' + f)).sort())
  assert.ok(Math.max(...seconds) - Math.min(...seconds) <= USUAL, seconds.join(', '))
})

test('a part that is not one, or has no files, is refused: node --test with no files would find its own', () => {
  for (const bad of ['0/4', '5/4', 'sweep', '1', '']) assert.equal(run(bad).status, 2, bad)
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'parts-'))
  fs.mkdirSync(path.join(empty, 'test'))
  fs.writeFileSync(path.join(empty, 'test/one.test.mjs'), '')
  assert.equal(run('1/1', empty).stdout, 'test/one.test.mjs\n')
  const none = run('2/2', empty)
  assert.equal(none.status, 2)
  assert.match(none.stderr, /part 2\/2 has no test files/)
  fs.rmSync(empty, { recursive: true })
})
