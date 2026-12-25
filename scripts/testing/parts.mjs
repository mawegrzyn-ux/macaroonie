#!/usr/bin/env node
// scripts/testing/parts.mjs: which API test files run in which part. CI and
// the weekly fake clock run them in four parts side by side, and a run is as
// long as its longest part, so the files are dealt out by the time they take:
// the slow ones first (the registry's `parts.slow`, suites.json, in seconds),
// the longest to the emptiest part, then the rest, taken as USUAL seconds
// each, in name order. The parts are the same for the same files and list,
// wherever they are worked out: CI, the fake clock and the Tests list
// (catalogue.mjs) all ask partsOf().
//
//   node scripts/testing/parts.mjs <part>/<parts> [<api folder>]
//        the part's files, one a line, relative to api/ (test/x.test.mjs)
//   node scripts/testing/parts.mjs notes
//        the tests that read the repo's notes (the registry's `parts.notes`):
//        what a change to notes only runs of the API tests (what-changed.mjs)
//   node scripts/testing/parts.mjs times <job log or jsonl>...
//        the `slow` list to put in suites.json, read from the TESTPLAT-RESULT
//        lines of CI jobs' logs (scripts/testing/tests-result.mjs). With
//        several runs, each file's quickest: a slow machine is not a slow test
//
// A new file needs nothing. Renew the list when CI's slowest part (the Testing
// page's Trends) is well over the others.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
/** The seconds a file not on the slow list is taken to need (their mean, with the second it takes to start). */
export const USUAL = 8
/** A file is listed as slow from this many seconds. */
export const SLOW = 20

/** Each file's part, "1" to `total`, by the rule above; those in `alone` are "sweep", a job of their own. */
export function partsOf(files, { total = 4, alone = [], slow = {} } = {}) {
  const out = new Map()
  const load = Array(total).fill(0)
  const give = (file, seconds) => {
    const i = load.indexOf(Math.min(...load))
    load[i] += seconds
    out.set(file, String(i + 1))
  }
  const mine = files.filter(f => !alone.includes(f)).sort()
  const long = mine.filter(f => slow[f] > USUAL)
  for (const f of [...long].sort((a, b) => slow[b] - slow[a])) give(f, slow[f])
  for (const f of mine) if (!long.includes(f)) give(f, USUAL)
  for (const f of alone) if (files.includes(f)) out.set(f, 'sweep')
  return out
}

/** The slow list from the logs' result lines: { file: seconds }, the slowest first. */
export function slowFrom(texts) {
  const best = new Map()
  for (const text of texts) {
    for (const [, json] of text.matchAll(/TESTPLAT-RESULT (\{.*\})/g)) {
      for (const { f, ms } of JSON.parse(json).files || []) {
        if (Number.isFinite(ms)) best.set(f, Math.min(ms, best.get(f) ?? Infinity))
      }
    }
  }
  return Object.fromEntries([...best].map(([f, ms]) => [f, Math.round(ms / 1000)]).filter(([, s]) => s >= SLOW)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)))
}

function main([what, ...rest]) {
  const registry = JSON.parse(fs.readFileSync(path.join(HERE, 'suites.json'), 'utf8'))
  const { alone = [], slow = {}, notes = [] } = registry.suites.find(s => s.id === 'api').parts
  if (what === 'times' && rest.length) {
    const found = slowFrom(rest.map(f => fs.readFileSync(f, 'utf8')))
    for (const f of alone) delete found[f]
    console.log(JSON.stringify(found, null, 2))
    return 0
  }
  // Never an empty answer: node --test with no files goes looking for its own.
  if (what === 'notes' && !rest.length && notes.length) {
    console.log(notes.map(f => f.slice('api/'.length)).join('\n'))
    return 0
  }
  const [, part, total] = /^(\d+)\/(\d+)$/.exec(what || '') || []
  if (!part || +part < 1 || +part > +total) {
    console.error('usage: parts.mjs <part>/<parts> [<api folder>], parts.mjs notes, or parts.mjs times <job log>...')
    return 2
  }
  const folder = rest[0] || path.join(HERE, '../../api')
  const files = fs.readdirSync(path.join(folder, 'test')).filter(f => f.endsWith('.test.mjs')).map(f => 'api/test/' + f)
  const mine = [...partsOf(files, { total: +total, alone, slow })].filter(([, p]) => p === String(+part)).map(([f]) => f).sort()
  if (!mine.length) {
    console.error('part ' + what + ' has no test files in ' + folder)
    return 2
  }
  console.log(mine.map(f => f.slice('api/'.length)).join('\n'))
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) process.exitCode = main(process.argv.slice(2))
