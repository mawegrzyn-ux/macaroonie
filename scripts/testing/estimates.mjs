#!/usr/bin/env node
// scripts/testing/estimates.mjs: prints the estimate files (docs/claude/estimates/)
// newest first, one line each: the build against its estimate, and what is
// still open. Everything before 28 Dec 2026 is in docs/claude/estimates.md.
//
//   node scripts/testing/estimates.mjs [--since YYYY-MM-DD] [--area <area>]
//
// A file it can't read is named on stderr with what to put right, and the exit
// code is 1 (shared/test/estimates.test.mjs fails on one in CI).

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readEstimate, againstEstimate } from '../../shared/testing/estimates.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

/** The area slugs: one file each in docs/claude/areas/. */
export const areaSlugs = (root = ROOT) => fs.readdirSync(path.join(root, 'docs/claude/areas')).filter(f => f.endsWith('.md')).map(f => f.slice(0, -3))

/** Every estimate file in a checkout, newest first (README.md and hidden files aside). */
export function readEstimates (root = ROOT) {
  const dir = path.join(root, 'docs/claude/estimates')
  const areas = areaSlugs(root)
  return fs.readdirSync(dir)
    .filter(f => f !== 'README.md' && !f.startsWith('.'))
    .sort((a, b) => b.slice(0, 10).localeCompare(a.slice(0, 10)) || a.localeCompare(b))
    .map(f => readEstimate(f, fs.readFileSync(path.join(dir, f), 'utf8'), areas))
}

function main (args) {
  const arg = name => (args.includes(name) ? args[args.indexOf(name) + 1] : null)
  const [since, area] = [arg('--since'), arg('--area')]
  const all = readEstimates()
  const rows = all.filter(e => !e.problems.length && (!since || e.date >= since) && (!area || e.area === area))
  for (const e of rows) {
    const est = e.estimate ? (e.estimate.from === e.estimate.to ? e.estimate.to : `${e.estimate.from} to ${e.estimate.to}`) + ' min' : 'no estimate'
    const took = e.buildMin === null ? 'not built yet' : `built in ${e.buildMin} min` + (againstEstimate(e) ? ` (${againstEstimate(e)})` : '')
    console.log(`${e.date}  ${e.area.padEnd(12)}  ${est.padEnd(14)}  ${took.padEnd(24)}  ${e.title}`)
  }
  const bad = all.filter(e => e.problems.length)
  for (const e of bad) console.error(`docs/claude/estimates/${e.name}: ${e.problems.join('; ')} (docs/claude/estimates/README.md)`)
  return bad.length ? 1 : 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) process.exitCode = main(process.argv.slice(2))
