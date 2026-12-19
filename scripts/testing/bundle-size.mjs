#!/usr/bin/env node
// scripts/testing/bundle-size.mjs: the office's main bundle against the
// service worker's precache limit (6 MiB, admin/vite.config.js), for CI's
// job "The deploy's builds" (.github/workflows/ci.yml; docs/TESTING.md Part 1,
// section 3). The build itself fails over the limit; this says how big the
// main bundle is and how much room is left, so a pull request that is close
// shows it.
//
//   node scripts/testing/bundle-size.mjs <assets folder> <limit in bytes>
//
// The main bundle is the biggest index-*.js in the folder. Exit 0 under the
// limit, 1 at or over it, 2 when there is no bundle or the arguments are wrong.

import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

/** The biggest index-*.js in `dir`: { file, bytes } or null. */
export function mainBundle(dir) {
  let best = null
  for (const name of fs.readdirSync(dir)) {
    if (!/^index-.+\.js$/.test(name)) continue
    const bytes = fs.statSync(path.join(dir, name)).size
    if (!best || bytes > best.bytes) best = { file: name, bytes }
  }
  return best
}

const mib = n => (n / 1024 / 1024).toFixed(2) + ' MiB'

export function main(argv) {
  const [dir, limitText] = argv
  const limit = Number(limitText)
  if (!dir || !Number.isInteger(limit) || limit <= 0) {
    console.error('usage: bundle-size.mjs <assets folder> <limit in bytes>')
    return 2
  }
  let found
  try { found = mainBundle(dir) } catch (err) { console.error(`cannot read ${dir}: ${err.message}`); return 2 }
  if (!found) { console.error(`no index-*.js in ${dir}: did the build run?`); return 2 }
  const left = limit - found.bytes
  console.log(`${found.file}: ${found.bytes.toLocaleString('en-GB')} bytes (${mib(found.bytes)}), limit ${limit.toLocaleString('en-GB')} (${mib(limit)}), `
    + (left > 0 ? `${left.toLocaleString('en-GB')} bytes left` : `${(-left).toLocaleString('en-GB')} bytes over`))
  return left > 0 ? 0 : 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) process.exitCode = main(process.argv.slice(2))
