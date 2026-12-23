// src/components/testing/manualWords.js
//
// The Manual checks view's words: a run's result, a check's status, what was
// tested, and the panel's own first look at a file before it is sent (the
// API checks every file again by its content: api/src/services/testingManual.js).
// What a file may be (its endings, the picker's types, the words) comes from
// the API's limits (GET manual), never a list of the panel's own.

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
  hub: { word: 'A hub version', label: 'Hub version', hint: 'The hub\'s version, as the Device status page shows it.' },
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

const endingOf = name => (/\.([A-Za-z0-9]{1,8})$/.exec(name || '')?.[1] || '').toLowerCase()
export const isImage = type => /^image\/(png|jpeg|gif|webp)$/.test(type || '')

// One save goes through the server's front door, which takes 30 MB a request:
// the panel keeps the files a save sends together under this.
export const SEND_LIMIT = 29 * 1024 * 1024

/**
 * The panel's first look at the files it would send with what the run keeps:
 * the words of the first problem, or null. The endings and words are the
 * API's (limits); the API checks again, by content.
 */
export function filesProblem(added, keptCount, limits) {
  const max = limits?.files ?? 10
  const bytes = limits?.bytes ?? 10 * 1024 * 1024
  const endings = limits?.endings || []
  if (added.length + keptCount > max) return `Up to ${max} files a run: this one would have ${added.length + keptCount}. Remove some first.`
  for (const f of added) {
    const end = endingOf(f.name)
    if (!endings.includes(end)) {
      return `"${f.name}" can't be kept: evidence is ${limits?.kinds || 'a picture, a PDF, JSON or plain text'}.`
        + (/^hei[cf]$/.test(end) ? ' A phone\'s HEIC photo can be saved as a JPG first.' : '')
    }
    if (f.size === 0) return `"${f.name}" is empty.`
    if (f.size > bytes) return `"${f.name}" is ${sizeWords(f.size)}: each file is at most ${sizeWords(bytes)}. A screenshot of the part that matters, or a lower camera size, is smaller.`
  }
  const total = added.reduce((n, f) => n + f.size, 0)
  if (total > SEND_LIMIT) return `These files come to ${sizeWords(total)}: one save sends at most ${sizeWords(SEND_LIMIT)}. Save with some of them, then add the rest with Correct.`
  return null
}

// When no answer came, or the server's front door answered for it: what may have happened, by what was being done.
const LOST = {
  save: 'The save did not reach the server, or its answer was lost on the way back. Check the runs below before trying again: it may already be saved.',
  delete: 'The delete did not reach the server, or its answer was lost on the way back. Check the runs below: it may already be done.',
  open: 'The file could not be fetched: the connection dropped or the server did not answer. Try again in a moment.',
}

/**
 * An API refusal in words, also when the server's front door answered (a
 * 413, or a 502 or 504 without our words) or no answer came at all (the
 * connection dropped: fetch's TypeError, "Failed to fetch" or "Load
 * failed"). doing: 'save', 'delete' or 'open'.
 */
export function refusalWords(err, doing = 'save') {
  if (err?.body?.error) return err.body.error
  if (err?.status === 413) return 'The files are too big to send in one save. Save with some of them, then add the rest with Correct.'
  if (err?.status === 403) return 'Only a platform admin signed in in person can record manual runs or open their evidence.'
  if (err?.name === 'TypeError' || err?.status >= 500) return LOST[doing] || LOST.save
  return err?.message || 'That did not go through. Try again.'
}

/**
 * A photo taken with Take a photo on an iPhone or iPad always arrives as
 * "image.jpg" (some phones give a bare number): named "<check> photo N"
 * instead, so the run's photos can be told apart. n counts from 1.
 */
export function photoName(name, checkId, n) {
  const m = /^(?:image|photo|\d{6,})\.(jpe?g|png|heic|heif|webp)$/i.exec(String(name || ''))
  return m ? `${checkId} photo ${n}.${m[1].toLowerCase()}` : null
}
