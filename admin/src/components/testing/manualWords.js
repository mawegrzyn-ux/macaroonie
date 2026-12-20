// src/components/testing/manualWords.js
//
// The Manual checks view's words: a run's result, a check's status, what was
// tested, and the panel's own first look at a file before it is sent (the
// API checks every file again by its content: api/src/services/testingManual.js).

import { fmt } from './words'

/** A run's result: a word, its colour and what it means. Never the colour alone. */
export const MANUAL_RESULT = {
  passed: { word: 'Passed', tone: 'pass', means: 'It did what the check proves.' },
  failed: { word: 'Failed', tone: 'fail', means: 'It did not: the notes say what went wrong.' },
  partly: { word: 'Partly passed', tone: 'wait', means: 'Some of it did: the notes say which part did not.' },
  could_not_run: { word: 'Could not run', tone: 'off', means: 'The check could not be done: the notes say why.' },
}
export const RESULT_ORDER = ['passed', 'failed', 'partly', 'could_not_run']

/** A check's status in the registry. */
export const CHECK_STATUS = {
  ready: { word: 'Ready', means: 'Ready: its steps are written. Record a run each time you do it.' },
  parked: { word: 'Parked', means: 'Parked: waiting on the work it checks (its design document says why). Its steps are written for when it is picked up.' },
  'to-write': { word: 'Steps to write', means: 'Steps to write: what it proves and the evidence it needs are written, its steps are not yet.' },
  'not-built': { word: 'Not built yet', means: 'Not built yet: what it checks is still to be built. Its steps are written for when it is.' },
}

/** What was tested: a commit of this repository, or a version of an app or the hub. */
export const TESTED_KIND = {
  commit: { word: 'A commit', label: 'Commit', hint: 'The commit the server runs now is filled in. A commit is 7 to 40 letters and digits.' },
  app: { word: 'An app version', label: 'App version', hint: 'The app and its version, as its About screen shows it: Office 1.4.0, Player 2.1.0.' },
  hub: { word: 'A hub version', label: 'Hub version', hint: 'The hub\'s version, as the Tech board shows it.' },
}

/** What was tested, in a line. */
export function testedWords(run) {
  if (run.tested_kind === 'commit') return 'Commit ' + String(run.tested).slice(0, 7)
  return (run.tested_kind === 'app' ? 'App ' : 'Hub ') + run.tested
}

/** A size in words: "640 bytes", "12.4 KB", "3.1 MB". */
export function sizeWords(n) {
  if (n < 1024) return fmt(n) + (n === 1 ? ' byte' : ' bytes')
  const one = x => x.toFixed(1).replace(/\.0$/, '')
  if (n < 1024 * 1024) return one(n / 1024) + ' KB'
  return one(n / 1024 / 1024) + ' MB'
}

// What a file may be: its name's ending. The API reads each file's content too.
const ENDINGS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'pdf', 'json', 'txt', 'log', 'text']
export const ACCEPT = 'image/png,image/jpeg,image/gif,image/webp,application/pdf,application/json,text/plain,' + ENDINGS.map(e => '.' + e).join(',')
export const IMAGE_ENDINGS = ['png', 'jpg', 'jpeg', 'gif', 'webp']
const endingOf = name => (/\.([A-Za-z0-9]{1,8})$/.exec(name || '')?.[1] || '').toLowerCase()
export const isImage = type => /^image\/(png|jpeg|gif|webp)$/.test(type || '')

// One save goes through the server's front door, which takes 30 MB a request:
// the panel keeps the files a save sends together under this.
export const SEND_LIMIT = 29 * 1024 * 1024

/**
 * The panel's first look at the files it would send with what the run keeps:
 * the words of the first problem, or null. The API checks again, by content.
 */
export function filesProblem(added, keptCount, limits) {
  const max = limits?.files ?? 10
  const bytes = limits?.bytes ?? 10 * 1024 * 1024
  if (added.length + keptCount > max) return `Up to ${max} files a run: this one would have ${added.length + keptCount}. Remove some first.`
  for (const f of added) {
    const end = endingOf(f.name)
    if (!ENDINGS.includes(end)) return `"${f.name}" can't be kept: evidence is a photo or screenshot (PNG, JPG, GIF, WebP), a PDF, a JSON file or plain text (.txt, .log). A phone's HEIC photo can be saved as a JPG first.`
    if (f.size === 0) return `"${f.name}" is empty.`
    if (f.size > bytes) return `"${f.name}" is ${sizeWords(f.size)}: each file is at most ${sizeWords(bytes)}. A screenshot of the part that matters, or a lower camera size, is smaller.`
  }
  const total = added.reduce((n, f) => n + f.size, 0)
  if (total > SEND_LIMIT) return `These files come to ${sizeWords(total)}: one save sends at most ${sizeWords(SEND_LIMIT)}. Save with some of them, then add the rest with Correct.`
  return null
}

/** An API refusal in words, also when the server's front door answered (a 413 without our words). */
export function refusalWords(err) {
  if (err?.body?.error) return err.body.error
  if (err?.status === 413) return 'The files are too big to send in one save. Save with some of them, then add the rest with Correct.'
  if (err?.status === 403) return 'Only a platform admin signed in in person can record manual runs.'
  return err?.message || 'The save did not go through. Try again.'
}
