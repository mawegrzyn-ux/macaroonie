#!/usr/bin/env node
// Prints the changelog: every file in changes/ newest first (by the date in
// its name, then the name), then CHANGE.md, which holds everything before the
// switch (docs/PARALLEL_WORK.md 3.3).
//   node scripts/changelog.mjs [--since YYYY-MM-DD]
// A file in changes/ it can't read, one not named YYYY-MM-DD-<area>-<slug>.md
// in lower case letters, digits and hyphens, is named on stderr (outstanding
// 286: names with a digit were left out without a word). The README and hidden
// files (a Mac's .DS_Store, which git ignores) are passed over.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const NAME = /^(\d{4}-\d{2}-\d{2})-([a-z0-9-]+)\.md$/

/**
 * The change files in `dir`, newest first, and the names of the other entries
 * the changelog can't read (README.md and hidden files aside), sorted.
 */
export function readChanges(dir) {
  const files = []
  const skipped = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'README.md' || entry.name.startsWith('.')) continue
    if (entry.isFile() && NAME.test(entry.name)) files.push(entry.name)
    else skipped.push(entry.name)
  }
  files.sort((a, b) => b.slice(0, 10).localeCompare(a.slice(0, 10)) || a.localeCompare(b))
  return { files, skipped: skipped.sort() }
}

// Run as a script, not imported (its test imports readChanges()).
const self = fileURLToPath(import.meta.url)
if (process.argv[1] && fs.realpathSync(path.resolve(process.argv[1])) === self) {
  const root = path.resolve(path.dirname(self), '..')
  const dir = path.join(root, 'changes')
  const i = process.argv.indexOf('--since')
  const since = i > 0 ? process.argv[i + 1] : null
  const { files, skipped } = readChanges(dir)

  const out = []
  for (const f of files.filter(f => !since || f.slice(0, 10) >= since)) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8').trim()
    const [first, ...rest] = text.split('\n')
    out.push(`## [${f.slice(0, 10)} — ${first.replace(/^#\s*/, '')}]`, ...rest, '')
  }
  if (!since) out.push(fs.readFileSync(path.join(root, 'CHANGE.md'), 'utf8'))
  process.stdout.on('error', () => {})   // a closed pipe (head) is fine
  process.stdout.write(out.join('\n') + '\n')
  for (const name of skipped) {
    console.error(`changelog: changes/${name} is left out: a change file is named YYYY-MM-DD-<area>-<slug>.md, in lower case letters, digits and hyphens (changes/README.md)`)
  }
}
