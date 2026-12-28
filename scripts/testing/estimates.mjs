#!/usr/bin/env node
// scripts/testing/estimates.mjs: prints the estimate files (docs/claude/estimates/)
// newest first, one line each: the build against its estimate, and what is
// still open. Everything before 28 Dec 2026 is in docs/claude/estimates.md.
//
//   node scripts/testing/estimates.mjs [--since YYYY-MM-DD] [--area <area>]
//   node scripts/testing/estimates.mjs json [--root <checkout>]
//
// `json` is what the Testing page's Estimates tab is made from after a deploy
// (api/src/services/testingEstimates.js): every piece, the earlier ones too
// (estimates-earlier.json, the old table's rows as figures, never added to),
// each with its pull request, merge and size from the checkout's git history.
//
// A file it can't read is named on stderr with what to put right, and the exit
// code is 1 (shared/test/estimates.test.mjs fails on one in CI).

import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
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

/** The pieces before 28 Dec 2026, in the shape readEstimate() gives. */
export function earlierEstimates (root = ROOT) {
  const file = path.join(root, 'scripts/testing/estimates-earlier.json')
  if (!fs.existsSync(file)) return []
  return JSON.parse(fs.readFileSync(file, 'utf8')).map((e, i) => ({
    name: 'earlier-' + String(i + 1).padStart(3, '0'), date: e.day, area: e.area, title: e.title,
    estimate: e.estimate, buildMin: e.build_min, pr: e.pr, problems: []
  }))
}

const git = (root, args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
const PR = /^Merge pull request #(\d+) /

/**
 * The pull requests merged since a day, from the checkout alone (no GitHub):
 * by number, { merged_at, files, added, removed }, and each estimate file's
 * number by the merge that brought it in. A shallow clone's oldest commit has
 * no parents and would count as the whole code, so only real merges count.
 */
export function mergedPulls (root, since) {
  const log = (...more) => git(root, ['log', '--first-parent', '-m', '--since=' + since + 'T00:00:00Z', '--format=%x01%P%x02%cI%x02%s%x02', ...more]).split('\x01').slice(1)
    .map(r => r.split('\x02'))
    .filter(([parents, , subject]) => parents.includes(' ') && PR.test(subject))
    .map(([, at, subject, rest]) => ({ pr: Number(PR.exec(subject)[1]), at, rest }))
  const num = (text, word) => Number(new RegExp('(\\d+) ' + word).exec(text)?.[1] ?? 0)
  const pulls = new Map(log('--shortstat').map(m => [m.pr, {
    merged_at: new Date(m.at).toISOString(), files: num(m.rest, 'file'), added: num(m.rest, 'insertion'), removed: num(m.rest, 'deletion')
  }]))
  const broughtBy = new Map()
  for (const m of log('--diff-filter=A', '--name-only', '--', 'docs/claude/estimates')) {
    for (const f of m.rest.trim().split('\n')) broughtBy.set(path.posix.basename(f), m.pr)
  }
  return { pulls, broughtBy }
}

/** Every piece as a row of test_estimates (migration 431), newest first. */
export function estimateRows (root = ROOT) {
  const files = readEstimates(root).map(e => ({ ...e, date: e.date ?? fs.statSync(path.join(root, 'docs/claude/estimates', e.name)).mtime.toISOString().slice(0, 10) }))
  const all = [...files, ...earlierEstimates(root).reverse()]
  if (!all.length) return []
  const first = all.reduce((d, e) => (e.date < d ? e.date : d), all[0].date)
  const { pulls, broughtBy } = mergedPulls(root, first)
  return all.map(e => {
    const pr = e.pr ?? broughtBy.get(e.name) ?? null
    return {
      name: e.name, day: e.date, area: e.area ?? null, title: e.title ?? e.name,
      est_from: e.estimate?.from ?? null, est_to: e.estimate?.to ?? null, estimated_at: e.estimatedAt ?? null,
      started_at: e.startedAt ?? null, built_at: e.builtAt ?? null, paused_min: e.paused ?? null, build_min: e.buildMin ?? null,
      model: e.model ?? null, effort: e.effort ?? null, spec_rounds: e.specRounds ?? null, review_rounds: e.reviewRounds ?? null,
      findings: e.findings ?? null, built_with: e.builtWith ?? null, roadmap: e.roadmap ?? [], problems: e.problems,
      pr, merged_at: null, files: null, added: null, removed: null, ...pulls.get(pr)
    }
  })
}

function main (args) {
  const arg = name => (args.includes(name) ? args[args.indexOf(name) + 1] : null)
  if (args[0] === 'json') {
    process.stdout.write(JSON.stringify({ rows: estimateRows(path.resolve(arg('--root') || ROOT)) }) + '\n')
    return 0
  }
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
