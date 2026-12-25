#!/usr/bin/env node
// scripts/testing/what-changed.mjs: whether a change is only notes, which
// decides how much CI runs (ci.yml, job scope). A pull request that changes
// nothing but notes skips the slow jobs (the API tests, the empty database's
// migrations, the deploy's builds): nothing they test has changed. The quick
// ones run on every change, and so do the few API tests that read the notes
// (`parts.notes` of the API suite, suites.json).
//
//   node scripts/testing/what-changed.mjs [<base commit>]
//        two lines for $GITHUB_OUTPUT: code=true|false, and parts=[...], the
//        API test jobs to run. With no base (the weekly run, or one started by
//        hand) everything runs. It fails when git can't read the change: a red
//        check, never a quiet skip.
//
// Notes are what no app, build or script reads to do its work: see NOTES. A
// Markdown file anywhere else counts as code (hub/README.md goes out with the
// hub).

import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
/** The notes: these folders, Markdown at the top of the repo, and Markdown under .claude (skills). */
const NOTES = [/^(docs|changes|reports|research_notes)\//, /^[^/]+\.md$/, /^\.claude\/.+\.md$/]

export const isNote = file => NOTES.some(re => re.test(file))

/** Whether these files hold more than notes. No files at all counts as code: something is odd, so run everything. */
export const hasCode = files => !files.length || files.some(f => !isNote(f))

/** The API test jobs to run: every part and the sweep, or only the tests that read the notes. */
export const partsFor = (code, total) => (code ? [...Array.from({ length: total }, (_, i) => String(i + 1)), 'sweep'] : ['notes'])

/** The files that differ between a commit and HEAD; a moved file counts at both its places. */
export function changedFiles(base, cwd) {
  const r = spawnSync('git', ['diff', '--name-only', '--no-renames', '-z', base, 'HEAD', '--'], { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (r.status !== 0) throw new Error('git could not read the change from ' + base + ': ' + (r.stderr || r.error?.message || '').trim())
  return r.stdout.split('\0').filter(Boolean)
}

function main([base]) {
  const { total } = JSON.parse(fs.readFileSync(path.join(HERE, 'suites.json'), 'utf8')).suites.find(s => s.id === 'api').parts
  let files = null
  if (base) {
    try { files = changedFiles(base, process.cwd()) } catch (err) {
      console.error(err.message)
      return 1
    }
  }
  const code = !files || hasCode(files)
  console.error(!files ? 'No change to read: everything runs.'
    : code ? files.filter(f => !isNote(f)).length + ' of ' + files.length + ' changed files are not notes: everything runs.'
      : 'Only notes changed (' + files.length + ' files): the API tests that read them run, and the quick checks.')
  console.log('code=' + code + '\nparts=' + JSON.stringify(partsFor(code, total)))
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) process.exitCode = main(process.argv.slice(2))
