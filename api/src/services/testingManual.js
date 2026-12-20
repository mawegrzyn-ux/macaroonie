// src/services/testingManual.js
//
// Manual checks (docs/TESTING.md Part 2, step C3; appendices C6 and C7): the
// checks a person does by hand, written in the registry
// (scripts/testing/suites.json, kind "manual") and listed by the lister into
// test_list.suites and one test_cases row each. A platform admin records a
// run of one on the Testing page: the result, what was tested, where, notes
// and up to 10 evidence files. Platform tables (migration 376), system mode.
//
//   manualOverview(me)            every manual check with its last runs and
//                                 its changes since the last run
//   manualCheck(id)               one listed manual check, or null
//   readRunForm(req, runId, ok)   a multipart record and its evidence files,
//                                 each checked by size while it streams and by
//                                 its content and name, written to the run's
//                                 private folder (services/privateStore.js)
//   checkEvidence(name, bytes)    what a file is: { ext, type }, or a refusal
//   evidenceOf(runId, fileId)     a run's file: { key, item }, or null
//   reserveRunId(), insertRun(), correctRun(), deleteRun(), mayChange()
//                                 a run recorded, corrected (the whole record,
//                                 rule 13, on the version the page loaded) or
//                                 deleted: by the person who recorded it, or
//                                 another admin who confirmed
//   manualDueOf(checkId)          one check's changes since its last run as
//                                 stored (a save answers with it: never counts)
//   refreshManualDue()            each check's changes since its last run,
//                                 counted again when the listed commit or the
//                                 last run moved, or a failed count is 10
//                                 minutes old (the test-runs job only, under
//                                 the list's lease)
//   changesSince({ root, head, run, check })   the count for one check
//   sweepManualRuns({ now })      runs over 13 months old and their files,
//                                 and folders no run points at, once a day
//
// Evidence lives in PRIVATE_DIR/testing/manual/<run id>/<uuid>.<ext>: never
// in the uploads folder, never with an address of its own. The routes hand
// it only to platform admins, with its own type (never HTML or SVG: those
// are refused when they arrive) and nosniff.

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { systemSql, withSystem } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import { REPO, takeListLease, releaseListLease } from './testingList.js'
import { newRecordKey, putBuffer, recordKey, remove, removeRecord, recordFolders } from './privateStore.js'
import { globRe } from '../../../scripts/testing/catalogue.mjs'

const run = promisify(execFile)

export const RESULTS = ['passed', 'failed', 'partly', 'could_not_run']
export const TESTED_KINDS = ['commit', 'app', 'hub']
/** At most this many evidence files a run, each at most MAX_BYTES. */
export const MAX_FILES = 10
export const MAX_BYTES = 10 * 1024 * 1024
/** Runs and their files are kept this many months. */
export const KEEP_MONTHS = 13
/** The runs of each check GET manual lists, newest first. */
export const RUNS_SHOWN = 20
/** The merges kept with a count, newest first. */
export const MERGES_KEPT = 50
/** A folder no run points at is removed once it is this old (a save still writing has a reserved id and no row yet). */
const ORPHAN_MS = 24 * 3600_000

const AREA = 'testing'
const KIND = 'manual'

// ── Evidence ────────────────────────────────────────────────

/** Each kind of evidence: its stored ending, the type it is served with, and the endings its name may have. */
const TYPES = {
  png:  { type: 'image/png', names: ['png'], words: 'a PNG picture' },
  jpg:  { type: 'image/jpeg', names: ['jpg', 'jpeg'], words: 'a JPG picture' },
  gif:  { type: 'image/gif', names: ['gif'], words: 'a GIF picture' },
  webp: { type: 'image/webp', names: ['webp'], words: 'a WebP picture' },
  pdf:  { type: 'application/pdf', names: ['pdf'], words: 'a PDF' },
  json: { type: 'application/json', names: ['json'], words: 'JSON' },
  txt:  { type: 'text/plain; charset=utf-8', names: ['txt', 'log', 'text'], words: 'plain text' },
}
/** What evidence can be, in words: the refusal and the Record panel (GET manual's limits) say it the same way. */
export const EVIDENCE_WORDS = 'a photo or screenshot (PNG, JPG, GIF, WebP), a PDF, a JSON file or plain text (.txt, .log)'
/** The endings a file may be named with, and the types a file picker is offered (GET manual's limits). */
export const ENDINGS = Object.values(TYPES).flatMap(t => t.names)
export const ACCEPT = [...new Set(Object.values(TYPES).map(t => t.type.split(';')[0]))].join(',') + ',' + ENDINGS.map(e => '.' + e).join(',')
export const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
// Text that opens as markup: a web page, an SVG or XML, a script. A browser
// would run it, so it is never kept, whatever it is named.
const MARKUP = /^\s*<[!?a-zA-Z]/

/**
 * Text saved as UTF-16 with its byte order mark (Windows PowerShell 5.1's
 * `>` writes it), as UTF-8 bytes; null when the bytes are not that, or are
 * not valid UTF-16.
 */
export function fromUtf16(buf) {
  const le = buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe
  const be = buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff
  if (!le && !be) return null
  try {
    return Buffer.from(new TextDecoder(le ? 'utf-16le' : 'utf-16be', { fatal: true }).decode(buf), 'utf8')
  } catch {
    return null
  }
}

/** What a file holds, read from its bytes: a TYPES key, 'markup', or null. UTF-16 text goes through fromUtf16() first. */
export function evidenceKind(buf) {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(PNG)) return 'png'
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg'
  const head = buf.subarray(0, 12).toString('latin1')
  if (head.startsWith('GIF87a') || head.startsWith('GIF89a')) return 'gif'
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return 'webp'
  if (head.startsWith('%PDF-')) return 'pdf'
  let text
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf) } catch { return null }
  if (text.includes('\0')) return null
  if (MARKUP.test(text.replace(/^\uFEFF/, ''))) return 'markup'
  try { JSON.parse(text); return 'json' } catch { return 'txt' }
}

/** A file's name as the panel shows it in a refusal. */
const shown = name => '"' + (cleanName(name, 'file') || 'The file') + '"'

/** The name a file is kept and shown under: no folders, no control characters, at most 120 characters. */
export function cleanName(name, ext) {
  // eslint-disable-next-line no-control-regex
  let n = String(name ?? '').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim()
  if (n.length > 120) n = n.slice(0, 100) + '...' + n.slice(-17)
  return n || 'evidence.' + ext
}

/**
 * What a file is, checked by its content as well as its name:
 * { ext, type, data }, data being the bytes to keep (UTF-16 text is kept as
 * UTF-8). Refused (415) when the name's ending is not one evidence can have,
 * when the content is not a picture, a PDF, JSON or plain text, when it is
 * markup (a web page or an SVG, whatever its name), or when the name and the
 * content disagree (an HTML file renamed .png). Plain text that happens to
 * be JSON is kept as text when it is named so.
 */
export function checkEvidence(name, buf) {
  if (!buf.length) throw httpError(422, `${shown(name)} is empty.`)
  const ending = (/\.([A-Za-z0-9]{1,8})$/.exec(String(name ?? ''))?.[1] || '').toLowerCase()
  const named = Object.keys(TYPES).find(k => TYPES[k].names.includes(ending))
  if (!named) {
    throw httpError(415, `${shown(name)} can't be kept: evidence is ${EVIDENCE_WORDS}, named with its own ending.`)
  }
  const data = fromUtf16(buf) ?? buf
  const kind = evidenceKind(data)
  if (kind === 'markup') throw httpError(415, `${shown(name)} holds a web page or an SVG picture, which can't be kept as evidence. Save it as a PNG or a PDF.`)
  if (!kind) throw httpError(415, `${shown(name)} isn't a picture, a PDF, JSON or plain text (text is kept when it is UTF-8 or UTF-16).`)
  if (kind === named) return { ext: kind, type: TYPES[kind].type, data }
  if (named === 'txt' && kind === 'json') return { ext: 'txt', type: TYPES.txt.type, data }
  if (named === 'json') throw httpError(415, `${shown(name)} is named .json but isn't valid JSON.`)
  throw httpError(415, `${shown(name)} is named .${ending} but holds ${TYPES[kind].words}. Name it for what it is.`)
}

const keyOf = (runId, f) => recordKey(AREA, KIND, runId, f.id, f.ext)

/** The multipart library's refusals, in words. */
function inWords(err) {
  if (err?.statusCode && !String(err.code || '').startsWith('FST_')) return err
  switch (err?.code) {
    case 'FST_FILES_LIMIT': return httpError(413, `Up to ${MAX_FILES} files a run.`)
    case 'FST_PARTS_LIMIT':
    case 'FST_FIELDS_LIMIT': return httpError(413, 'Too many parts in one save: the record and up to ' + MAX_FILES + ' files.')
    case 'FST_REQ_FILE_TOO_LARGE': return httpError(413, 'A file is over 10 MB.')
    case 'FST_INVALID_MULTIPART_CONTENT_TYPE': return httpError(415, 'Send the record as a form with its files.')
    default: return err
  }
}

/**
 * Read a run's form: the `record` field (JSON) first, then `evidence` files.
 * `allow(record)` runs on the record before any file is read (who may save
 * it, the run exists) and returns how many files the run keeps already. Each
 * file is counted while it streams (refused past MAX_BYTES), read whole (one
 * at a time, so at most 10 MB in memory), checked by checkEvidence() and
 * written to the run's folder under a new uuid. On any refusal the files
 * this call wrote are removed before it throws.
 * Returns { record, added: [{ id, name, size, type, ext }] }.
 */
export async function readRunForm(req, runId, allow) {
  let record = null
  let kept = 0
  const added = []
  try {
    const parts = req.parts({
      limits: { files: MAX_FILES, fileSize: MAX_BYTES + 1, fields: 4, parts: MAX_FILES + 4, fieldSize: 64 * 1024 },
      throwFileSizeLimit: false,
    })
    for await (const part of parts) {
      if (part.type === 'field') {
        if (part.fieldname !== 'record') continue
        if (record) throw httpError(400, 'The record came twice.')
        try { record = JSON.parse(String(part.value)) } catch { throw httpError(400, 'The record is not JSON.') }
        kept = await allow(record)
        continue
      }
      if (part.fieldname !== 'evidence') throw httpError(400, 'Files go in the evidence field.')
      if (!record) throw httpError(400, 'Send the record before its files.')
      if (kept + added.length >= MAX_FILES) throw httpError(413, `Up to ${MAX_FILES} files a run: this one would have ${kept + added.length + 1}.`)
      const chunks = []
      let size = 0
      for await (const chunk of part.file) {
        size += chunk.length
        if (size > MAX_BYTES) throw httpError(413, `${shown(part.filename)} is over 10 MB. Make it smaller (a screenshot of the part that matters, or a lower camera size).`)
        chunks.push(chunk)
      }
      const { ext, type, data } = checkEvidence(part.filename, Buffer.concat(chunks))
      const key = newRecordKey(AREA, KIND, runId, ext)
      await putBuffer(key, data)
      added.push({ id: key.split('/').pop().split('.')[0], name: cleanName(part.filename, ext), size: data.length, type, ext })
    }
  } catch (err) {
    await Promise.all(added.map(f => remove(keyOf(runId, f)).catch(() => {})))
    throw inWords(err)
  }
  if (!record) throw httpError(400, 'The form has no record.')
  return { record, added }
}

/** A run's evidence file by its id: { key, item }, or null. */
export async function evidenceOf(runId, fileId) {
  const [r] = await systemSql`SELECT evidence FROM test_manual_runs WHERE id = ${runId}`
  const item = (r?.evidence || []).find(f => f.id === fileId)
  const key = item && keyOf(runId, item)
  return key ? { key, item } : null
}

// ── The checks and their runs ───────────────────────────────

async function theList() {
  const [l] = await systemSql`SELECT commit_sha, branch, listed_at, suites FROM test_list WHERE id = 1`
  return l || null
}

const isManual = s => s?.kind === 'manual'

/** A manual check of the listed registry, or null. */
export async function manualCheck(id) {
  const l = await theList()
  return (l?.suites || []).find(s => isManual(s) && s.id === id) || null
}

/**
 * A run's version: when it was last corrected, or recorded. A correction
 * sends back the version the page loaded, and one made on an older version
 * is refused (correctRun()), so a page opened before someone else's
 * correction never undoes it.
 */
export const versionOf = r => new Date(r.corrected_at || r.recorded_at).toISOString()

/** A run as the page shows it: `mine` when the caller recorded it. */
export function runOf(r, me) {
  return {
    id: Number(r.id), check_id: r.check_id, result: r.result, tested_kind: r.tested_kind, tested: r.tested,
    place: r.place, notes: r.notes,
    evidence: (r.evidence || []).map(f => ({ id: f.id, name: f.name, size: f.size, type: f.type })),
    recorded_by: r.recorded_by, recorded_at: r.recorded_at, corrected_by: r.corrected_by, corrected_at: r.corrected_at,
    version: versionOf(r), mine: !!me && r.recorded_by_sub === me,
  }
}

/** What a count was made from: the last run (and the check's areas and paths), so a new run or a correction counts again. */
function basisOf(lastRun, check) {
  const parts = [lastRun ? [String(lastRun.id), lastRun.tested_kind, lastRun.tested, new Date(lastRun.recorded_at).toISOString()] : 'never',
    check.areas || [], check.paths || [], check.notCounted || null]
  return crypto.createHash('sha1').update(JSON.stringify(parts)).digest('hex').slice(0, 20)
}

async function lastRuns(ids = null) {
  const rows = await systemSql`
    SELECT DISTINCT ON (check_id) id, check_id, result, tested_kind, tested, recorded_at
    FROM test_manual_runs ${ids ? systemSql`WHERE check_id = ANY(${ids}::text[])` : systemSql``}
    ORDER BY check_id, recorded_at DESC, id DESC`
  return new Map(rows.map(r => [r.check_id, r]))
}

/** A count that failed (git or the area map could not be read) is tried again once it is this old. */
export const RECOUNT_MS = 10 * 60_000
const RETRIED = new Set(['error', 'no_git'])

/**
 * Whether a check's stored count is to be made again: there is none, it was
 * made for another listed commit or another last run (basis), or it failed
 * and is RECOUNT_MS old. The job's test and the page's are this one.
 */
export function isStale(d, head, basis, now = Date.now()) {
  if (!d || d.head_sha !== head || d.basis !== basis) return true
  return RETRIED.has(d.state) && now - new Date(d.counted_at).getTime() >= RECOUNT_MS
}

const PENDING = { state: 'pending', headline: 'Not counted yet', note: null, changes: null, merges: [], stale: true }

/**
 * A check's changes since its last run, as the page shows them. A count made
 * for another last run (a run recorded, corrected or deleted since) is not
 * shown: it waits for the job, within a minute. One made for an earlier
 * listed commit shows, marked stale, until it is counted again.
 */
export function dueOf(d, head, basis, now = Date.now()) {
  if (!d || d.basis !== basis) return { ...PENDING }
  const n = d.changes ?? 0
  const headline = {
    never: 'Never run',
    no_areas: 'Changes not counted',
    no_git: 'Not counted: the server has no git history to read',
    unknown_head: "Not counted: the listed commit is not in the server's git history",
    error: 'Not counted',
    counted: n === 0
      ? (d.at_least ? 'No changes found since last run (the history is cut short)' : 'No changes since last run')
      : `${d.at_least ? 'At least ' : ''}${n} change${n === 1 ? '' : 's'} since last run`,
  }[d.state]
  return {
    state: d.state, headline, note: d.note, changes: d.state === 'counted' ? n : null, at_least: d.at_least, by_date: d.by_date,
    since_sha: d.since_sha, since_at: d.since_at, merges: d.merges || [], counted_at: d.counted_at,
    stale: isStale(d, head, basis, now),
  }
}

/**
 * Every manual check of the listed registry, in its order: what it is, its
 * last runs (RUNS_SHOWN, newest first, with how many it has), and its changes
 * since the last run. A check taken out of the registry still shows its runs
 * while they are kept (removed: true).
 */
export async function manualOverview(me) {
  const l = await theList()
  const checks = (l?.suites || []).filter(isManual)
  const runs = await systemSql`
    SELECT * FROM (
      SELECT r.*, row_number() OVER (PARTITION BY check_id ORDER BY recorded_at DESC, id DESC) AS n,
             count(*) OVER (PARTITION BY check_id)::int AS total
      FROM test_manual_runs r) x
    WHERE n <= ${RUNS_SHOWN}
    ORDER BY check_id, recorded_at DESC, id DESC`
  const byCheck = new Map()
  for (const r of runs) {
    if (!byCheck.has(r.check_id)) byCheck.set(r.check_id, { total: r.total, runs: [] })
    byCheck.get(r.check_id).runs.push(runOf(r, me))
  }
  const dues = new Map((await systemSql`SELECT * FROM test_manual_due`).map(d => [d.check_id, d]))
  const last = await lastRuns()
  const head = l?.commit_sha ?? null
  const shape = s => {
    const mine = byCheck.get(s.id) || { total: 0, runs: [] }
    return {
      id: s.id, name: s.name, status: s.status ?? null, file: s.file ?? null, tool: s.tool ?? null, command: s.command ?? null,
      needs: s.needs || [], wipes: s.wipes ?? null, writes: s.writes ?? null, runs_where: s.runs ?? null, docs: s.docs ?? null,
      proves: s.proves ?? null, steps: s.steps || [], areas: s.areas || [], paths: s.paths || [], not_counted: s.notCounted ?? null,
      evidence: s.evidence ?? null,
      last: mine.runs[0] || null, runs: mine.runs, runs_total: mine.total,
      due: dueOf(dues.get(s.id), head, basisOf(last.get(s.id), s)),
    }
  }
  const listed = new Set(checks.map(s => s.id))
  const removed = [...byCheck.keys()].filter(id => !listed.has(id)).sort().map(id => ({
    ...shape({ id, name: id, kind: 'manual', notCounted: 'This check is no longer in the registry.' }), removed: true,
    due: { state: 'removed', headline: 'No longer in the registry', note: null, changes: null, merges: [], stale: false },
  }))
  return {
    list: { commit: head, branch: l?.branch ?? null, listed_at: l?.listed_at ?? null },
    checks: [...checks.map(shape), ...removed],
    limits: {
      files: MAX_FILES, bytes: MAX_BYTES, keep_months: KEEP_MONTHS, runs_shown: RUNS_SHOWN,
      // What a file may be: the panel's first look at a file reads these, never a list of its own.
      endings: ENDINGS, accept: ACCEPT, kinds: EVIDENCE_WORDS,
    },
  }
}

/**
 * One listed check's changes since its last run as they are stored, as the
 * page shows them; null for a check not in the list. A save answers with
 * this: it never counts (the job does, within a minute, under the lease), so
 * after a new run it is pending.
 */
export async function manualDueOf(checkId) {
  const l = await theList()
  const s = (l?.suites || []).find(x => isManual(x) && x.id === checkId)
  if (!s) return null
  const last = await lastRuns([checkId])
  const [d] = await systemSql`SELECT * FROM test_manual_due WHERE check_id = ${checkId}`
  return dueOf(d, l.commit_sha, basisOf(last.get(checkId), s))
}

// ── Recording, correcting and deleting a run ────────────────

/** A new run's id, taken before its files are written so they go in its own folder. */
export async function reserveRunId() {
  const [{ id }] = await systemSql`SELECT nextval(pg_get_serial_sequence('test_manual_runs', 'id'))::bigint AS id`
  return Number(id)
}

/** Remove a run's folder and every file in it (a save refused half way, a deleted run). */
export const dropRunFiles = id => removeRecord(AREA, KIND, id)

/** Remove the files a correction wrote, when it is refused after writing them. */
export const dropFiles = (id, files) => Promise.all(files.map(f => remove(keyOf(id, f)).catch(() => {})))

const kept = files => files.map(({ id, name, size, type, ext }) => ({ id, name, size, type, ext }))

/** Record a run with the id reserveRunId() gave and the files readRunForm() wrote. */
export async function insertRun(id, checkId, r, files, who) {
  const [row] = await systemSql`
    INSERT INTO test_manual_runs (id, check_id, result, tested_kind, tested, place, notes, evidence, recorded_by_sub, recorded_by)
    VALUES (${id}, ${checkId}, ${r.result}, ${r.tested_kind}, ${r.tested}, ${r.place}, ${r.notes}, ${systemSql.json(kept(files))},
            ${who.sub}, ${who.email || null})
    RETURNING *`
  return row
}

/** A run, or null. */
export async function getManualRun(id) {
  const [row] = await systemSql`SELECT * FROM test_manual_runs WHERE id = ${id}`
  return row || null
}

/**
 * Who may change a run: the person who recorded it, or another platform
 * admin who confirmed (the panel's inline double confirm). Throws 409
 * confirm_needed otherwise.
 */
export function mayChange(row, who, confirm) {
  if (row.recorded_by_sub === who.sub || confirm) return
  throw httpError(409, `${row.recorded_by || 'Another platform admin'} recorded this run. Changing someone else's run needs your confirmation.`, { code: 'confirm_needed' })
}

const clockWords = (at, now = new Date()) => {
  const opts = { timeZone: 'Europe/London' }
  const time = new Date(at).toLocaleTimeString('en-GB', { ...opts, hour: '2-digit', minute: '2-digit' })
  const day = d => new Date(d).toLocaleDateString('en-GB', { ...opts, day: 'numeric', month: 'short' })
  return day(at) === day(now) ? time : `${time} on ${day(at)}`
}

/**
 * Throws 409 `changed` when the run is no longer the version the caller's
 * page loaded (`version`, from runOf()): someone corrected it since, and a
 * correction made on what the page showed would undo theirs (it carries the
 * whole record and drops every file it does not keep). The page shows the
 * run again as it is now.
 */
export function sameVersion(was, version, who) {
  const now = versionOf(was)
  if (version && new Date(version).getTime() === new Date(now).getTime()) return
  const by = !was.corrected_at ? null : was.corrected_by_sub === who.sub ? 'You' : (was.corrected_by || 'Another platform admin')
  throw httpError(409, by
    ? `${by} corrected this run at ${clockWords(was.corrected_at)}, after this page loaded it. It shows again as it is now: make your correction on that.`
    : 'This run changed after this page loaded it. It shows again as it is now: make your correction on that.', { code: 'changed' })
}

/**
 * Correct a run with the whole record (rule 13): its fields, the version of
 * the run they were made on (refused with 409 changed when it moved on), the
 * evidence it keeps (`keep`, ids of its files) and the files this save
 * added. One transaction holding the row; the files it no longer keeps are
 * removed after. Returns the row.
 */
export async function correctRun(id, r, added, who) {
  let dropped = []
  const row = await withSystem(async tx => {
    const [was] = await tx`SELECT * FROM test_manual_runs WHERE id = ${id} FOR UPDATE`
    if (!was) throw httpError(404, 'No such run.')
    sameVersion(was, r.version, who)
    mayChange(was, who, r.confirm)
    const have = new Map((was.evidence || []).map(f => [f.id, f]))
    if (r.keep.some(k => !have.has(k))) throw httpError(422, "A file to keep is not one of this run's.")
    const evidence = [...r.keep.map(k => have.get(k)), ...kept(added)]
    if (evidence.length > MAX_FILES) throw httpError(413, `Up to ${MAX_FILES} files a run.`)
    dropped = (was.evidence || []).filter(f => !r.keep.includes(f.id))
    const [now] = await tx`
      UPDATE test_manual_runs SET result = ${r.result}, tested_kind = ${r.tested_kind}, tested = ${r.tested}, place = ${r.place},
        notes = ${r.notes}, evidence = ${tx.json(evidence)}, corrected_by_sub = ${who.sub}, corrected_by = ${who.email || null}, corrected_at = now()
      WHERE id = ${id}
      RETURNING *`
    return now
  })
  await dropFiles(id, dropped)
  return row
}

/** Delete a run and its folder (the same people as a correction). Returns its check's id. */
export async function deleteRun(id, who, confirm) {
  const checkId = await withSystem(async tx => {
    const [was] = await tx`SELECT * FROM test_manual_runs WHERE id = ${id} FOR UPDATE`
    if (!was) throw httpError(404, 'No such run.')
    mayChange(was, who, confirm)
    await tx`DELETE FROM test_manual_runs WHERE id = ${id}`
    return was.check_id
  })
  await dropRunFiles(id)
  return checkId
}

// ── Changes since the last run ──────────────────────────────

const HEX = /^[0-9a-f]{4,40}$/i

async function git(root, args) {
  const { stdout } = await run('git', args, { cwd: root, maxBuffer: 64 * 1024 * 1024, timeout: 60_000 })
  return stdout
}

/** One refresh's memory of git: whether there is a history, the refs found, each range's log, each file's areas and each tested branch head's merge. */
export function gitCache() {
  return { info: null, refs: new Map(), logs: new Map(), areas: new Map(), joins: new Map() }
}

/**
 * Whether the checkout has a history to read, and the commits a shallow
 * clone is cut at (its shallow file): git shows each as adding the whole
 * tree, since its parents are not there.
 */
async function gitInfo(root, cache) {
  if (!cache.info) {
    try {
      const shallow = (await git(root, ['rev-parse', '--is-shallow-repository'])).trim() === 'true'
      let cut = []
      if (shallow) {
        const file = path.resolve(root, (await git(root, ['rev-parse', '--git-path', 'shallow'])).trim())
        try { cut = fs.readFileSync(file, 'utf8').split('\n').map(l => l.trim()).filter(l => /^[0-9a-f]{40}$/.test(l)) } catch { cut = [] }
      }
      cache.info = { ok: true, shallow, cut: new Set(cut) }
    } catch {
      cache.info = { ok: false }
    }
  }
  return cache.info
}

/** A commit's full sha when the history has it, else null. Only letters and digits a commit can be are asked about. */
async function commitOf(root, ref, cache) {
  if (!HEX.test(ref || '')) return null
  if (!cache.refs.has(ref)) {
    let sha = null
    try { sha = (await git(root, ['rev-parse', '--verify', '--quiet', ref + '^{commit}'])).trim() || null } catch { sha = null }
    cache.refs.set(ref, sha)
  }
  return cache.refs.get(ref)
}

/** A merge's words: GitHub's "Merge pull request #12 from ..." is shown as the pull request's title (its body's first line) and number. */
function subjectOf(subject, body) {
  const pr = /^Merge pull request #(\d+) from \S+$/.exec(subject)
  const title = pr && String(body || '').split('\n').map(l => l.trim()).find(Boolean)
  return title ? `${title} (#${pr[1]})` : subject
}

/** The commits on head's first-parent line since a commit or a moment, newest first, each with the files it changed. */
async function firstParent(root, head, from, cache) {
  const key = head + ' ' + (from.sha || '@' + from.at)
  if (!cache.logs.has(key)) {
    // Each commit: \x1e sha \x1f date \x1f subject \x1f body \x1d, then its files a line each.
    // --no-renames: a file moved out of an area lists its old path too.
    const args = ['log', '--first-parent', '--diff-merges=first-parent', '--name-only', '--no-renames', '--format=%x1e%H%x1f%cI%x1f%s%x1f%b%x1d']
    if (from.sha) args.push(from.sha + '..' + head)
    else args.push('--since=' + from.at, head)
    const out = await git(root, args)
    cache.logs.set(key, out.split('\x1e').slice(1).map(rec => {
      const [about, files = ''] = rec.split('\x1d')
      const [sha, date, subject, body] = about.split('\x1f')
      // %cI is the committer's own offset, and git 2.43 writes UTC as +00:00 where newer
      // gits write Z: one form, UTC, whichever git the server has.
      return { sha, date: utcOf(date), subject: subjectOf(subject, body), files: files.split('\n').filter(Boolean) }
    }))
  }
  return cache.logs.get(key)
}

/** A git date as UTC to the second ('2026-02-01T10:00:00Z'); null when git gave none. */
const utcOf = d => {
  const t = Date.parse(d)
  return Number.isNaN(t) ? null : new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z')
}

/** Each file's areas, by the checkout's own `check-areas.mjs which` (the map CI enforces). */
async function areasOf(root, files, cache) {
  const ask = [...new Set(files)].filter(f => !cache.areas.has(f))
  for (let i = 0; i < ask.length; i += 400) {
    const chunk = ask.slice(i, i + 400)
    const { stdout } = await run(process.execPath, ['scripts/check-areas.mjs', 'which', ...chunk], {
      cwd: root, maxBuffer: 16 * 1024 * 1024, timeout: 60_000, env: { ...process.env, NODE_OPTIONS: '' },
    })
    for (const line of stdout.split('\n')) {
      const m = /^(.*): (.*)$/.exec(line)
      if (m) cache.areas.set(m[1], m[2] === 'none' ? [] : m[2].split(', '))
    }
    for (const f of chunk) if (!cache.areas.has(f)) cache.areas.set(f, [])
  }
  return cache.areas
}

/**
 * The first-parent commit that brought a tested commit onto head's line,
 * when the commit was tested on a pull request's branch (reached only
 * through a merge's other parent): { sha, after }, `after` being the files
 * the branch changed after the tested commit (none when the tested commit is
 * the branch's head), so the merge counts only for those. Null when the
 * tested commit is on head's first-parent line itself, or not under head.
 * `walked` is head's first-parent line since the commit, newest first. (Not
 * `rev-list --first-parent --ancestry-path`: that follows first parents
 * only, so it never finds a commit reached through a merge's other parent.)
 */
async function branchJoin(root, since, head, walked, cache) {
  const key = since + ' ' + head
  if (!cache.joins.has(key)) {
    let join = null
    // Every commit under head that has the tested commit in its history; the
    // oldest of them on head's first-parent line is where it joined.
    const under = new Set((await git(root, ['rev-list', '--ancestry-path', since + '..' + head])).split('\n').filter(Boolean))
    const oldest = walked.filter(c => under.has(c.sha)).pop()?.sha
    if (oldest) {
      const [, first, ...others] = (await git(root, ['rev-list', '--parents', '-n', '1', oldest])).trim().split(/\s+/)
      if (first !== since) {
        let from = null
        for (const p of others) {
          if (p === since) { from = p; break }
          try { await git(root, ['merge-base', '--is-ancestor', since, p]); from = p; break } catch { /* not through this parent */ }
        }
        if (from) {
          const after = from === since ? [] : (await git(root, ['diff', '--name-only', '--no-renames', since, from])).split('\n').filter(Boolean)
          join = { sha: oldest, after: new Set(after) }
        }
      }
    }
    cache.joins.set(key, join)
  }
  return cache.joins.get(key)
}

/** A migration's area, from its name (rule 8: NNN_<area>_<slug>.sql); check-areas.mjs gives migrations none. */
const migrationArea = f => /^migrations\/\d+_([a-z0-9-]+)_[^/]*\.sql$/.exec(f)?.[1] ?? null

const shortSha = s => String(s).slice(0, 7)
const dayOf = d => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/London' })

/**
 * A check's changes since its last run: the commits on the listed commit's
 * first-parent line (the merges on main) since the commit recorded with the
 * last run, or since its date when it recorded an app or hub version or a
 * commit the history doesn't have, that changed a file in the check's areas
 * (a migration by the area in its name) or matching its paths. A commit
 * tested on a pull request's branch: the merge that brought it in counts
 * only for what the branch changed after it (branchJoin()). On a shallow
 * clone the commits it is cut at are left out (git shows each as the whole
 * tree), and a count that reached one is "at least". States: counted, never
 * (no run), no_areas (the check counts none: notCounted says why), no_git,
 * unknown_head, error.
 */
export async function changesSince({ root = REPO, head, run: lastRun, check, cache = gitCache() }) {
  const areas = new Set(check.areas || [])
  const globs = (check.paths || []).map(globRe)
  if (!areas.size && !globs.length) return { state: 'no_areas', note: check.notCounted || null }
  if (!lastRun) return { state: 'never' }
  const g = await gitInfo(root, cache)
  if (!g.ok) return { state: 'no_git', note: 'Git, or the checkout\'s history, is not there to read.' }
  const headSha = await commitOf(root, head, cache)
  if (!headSha) return { state: 'unknown_head', note: `The listed commit, ${shortSha(head || 'none')}, is not in the server's git history.` }
  let since = null
  let note = null
  if (lastRun.tested_kind === 'commit') {
    since = await commitOf(root, lastRun.tested, cache)
    if (!since) note = `The commit recorded with the last run, ${String(lastRun.tested).slice(0, 12)}, is not in the server's git history: counted from the run's date, ${dayOf(lastRun.recorded_at)}, instead.`
  } else {
    note = `The last run recorded ${lastRun.tested_kind === 'app' ? 'an app' : 'a hub'} version: counted from its date, ${dayOf(lastRun.recorded_at)}.`
  }
  const at = new Date(lastRun.recorded_at).toISOString()
  const walked = await firstParent(root, headSha, since ? { sha: since } : { at }, cache)
  const join = since && walked.length ? await branchJoin(root, since, headSha, walked, cache) : null
  const commits = walked
    .filter(c => !g.cut.has(c.sha))
    .map(c => (join && c.sha === join.sha ? { ...c, files: c.files.filter(f => join.after.has(f)) } : c))
  const fileAreas = await areasOf(root, commits.flatMap(c => c.files), cache)
  const touches = f => (fileAreas.get(f) || []).some(a => areas.has(a)) || areas.has(migrationArea(f)) || globs.some(re => re.test(f))
  const hits = commits.filter(c => c.files.some(touches))
  const atLeast = walked.length > commits.length
  if (atLeast) note = (note ? note + ' ' : '') + "The server's git history is cut short (a shallow clone) before the run, so there may be more."
  return {
    state: 'counted', changes: hits.length, at_least: atLeast, by_date: !since, since_sha: since, since_at: since ? null : at,
    merges: hits.slice(0, MERGES_KEPT).map(c => ({ sha: c.sha, subject: c.subject, date: c.date })), note,
  }
}

/**
 * Why a count failed, in one line: git's own fatal line, a script's error
 * line (Node's "Error: Cannot find module ..."), a time-out, or the message.
 */
export function failureWords(err) {
  if (err?.killed || err?.signal) return `Stopped after ${err.signal === 'SIGTERM' ? '60 s' : 'a signal'}: git or the area map took too long.`
  if (err?.code === 'ENOENT') return 'Git or Node is not there to run on the server.'
  const lines = String(err?.stderr || '').split('\n').map(l => l.trim()).filter(Boolean)
  const said = lines.find(l => /^(fatal|error):/i.test(l) || /^[A-Za-z]*Error\b.*:/.test(l))
    || lines.filter(l => !/^at\s/.test(l) && !/^Node\.js v/.test(l) && !/^node:/.test(l) && !/^[\^]+$/.test(l)).pop()
  return (said || String(err?.message || err).split('\n')[0]).slice(0, 300)
}

/**
 * Count each manual check's changes again where it is stale (isStale(): no
 * count, the listed commit or its last run moved, or a failed count is
 * RECOUNT_MS old); drop the counts of checks no longer listed. The test-runs
 * job runs it every tick: with nothing to do it is three reads (the list,
 * the last runs, the counts) and no write. Counting takes the list's lease,
 * so one process counts across the API's processes (rule 16); a save never
 * counts. Returns { counted } (with removed when counts were dropped) or
 * { skipped }.
 */
export async function refreshManualDue({ root = REPO, log = null, now = Date.now() } = {}) {
  const l = await theList()
  if (!l?.commit_sha) return { skipped: 'no list' }
  const head = l.commit_sha
  const checks = (l.suites || []).filter(isManual)
  const last = await lastRuns()
  const stored = await systemSql`SELECT check_id, head_sha, basis, state, counted_at FROM test_manual_due`
  const dues = new Map(stored.map(d => [d.check_id, d]))
  const listed = new Set(checks.map(s => s.id))
  const unlisted = stored.map(d => d.check_id).filter(id => !listed.has(id))
  const stale = checks.filter(s => isStale(dues.get(s.id), head, basisOf(last.get(s.id), s), now))
  if (!stale.length && !unlisted.length) return { skipped: 'up to date' }

  const lease = await takeListLease()
  if (!lease) return { skipped: 'another process holds the list' }
  try {
    if (unlisted.length) await systemSql`DELETE FROM test_manual_due WHERE check_id = ANY(${unlisted}::text[])`
    const cache = gitCache()
    const rows = []
    for (const s of stale) {
      let d
      try {
        d = await changesSince({ root, head, run: last.get(s.id) || null, check: s, cache })
      } catch (err) {
        d = { state: 'error', note: failureWords(err) }
      }
      rows.push({
        check_id: s.id, head_sha: head, basis: basisOf(last.get(s.id), s), state: d.state, since_sha: d.since_sha ?? null,
        since_at: d.since_at ?? null, by_date: !!d.by_date, at_least: !!d.at_least, changes: d.changes ?? null,
        merges: d.merges || [], note: d.note ?? null,
      })
    }
    if (rows.length) {
      await withSystem(async tx => {
        for (const r of rows) {
          await tx`
            INSERT INTO test_manual_due (check_id, head_sha, basis, state, since_sha, since_at, by_date, at_least, changes, merges, note, counted_at)
            VALUES (${r.check_id}, ${r.head_sha}, ${r.basis}, ${r.state}, ${r.since_sha}, ${r.since_at}, ${r.by_date}, ${r.at_least}, ${r.changes},
                    ${tx.json(r.merges)}, ${r.note}, now())
            ON CONFLICT (check_id) DO UPDATE SET head_sha = EXCLUDED.head_sha, basis = EXCLUDED.basis, state = EXCLUDED.state,
              since_sha = EXCLUDED.since_sha, since_at = EXCLUDED.since_at, by_date = EXCLUDED.by_date, at_least = EXCLUDED.at_least,
              changes = EXCLUDED.changes, merges = EXCLUDED.merges, note = EXCLUDED.note, counted_at = now()`
        }
      })
      log?.info({ commit: shortSha(head), counted: rows.length }, 'Manual checks: changes counted')
    }
    return unlisted.length ? { counted: rows.length, removed: unlisted.length } : { counted: rows.length }
  } finally {
    await releaseListLease(lease.me)
  }
}

// ── Keeping 13 months ───────────────────────────────────────

/**
 * Once a day, whichever process ticks first (claimed on test_list, after a
 * read that is all a tick costs once the day is claimed): remove
 * runs recorded more than KEEP_MONTHS ago with their folders, and folders
 * no run points at once a day old (a save that failed half way, a crash).
 * Returns { removed, folders } or { skipped }.
 */
export async function sweepManualRuns({ now = new Date(), log = null } = {}) {
  const day = now.toISOString().slice(0, 10)
  // A read first: the claim below is a write, and the job ticks every minute.
  const [st] = await systemSql`SELECT manual_swept_on::text AS swept FROM test_list WHERE id = 1`
  if (st?.swept && st.swept >= day) return { skipped: 'swept today' }
  const claimed = await systemSql`
    INSERT INTO test_list (id, manual_swept_on) VALUES (1, ${day}::date)
    ON CONFLICT (id) DO UPDATE SET manual_swept_on = EXCLUDED.manual_swept_on
    WHERE test_list.manual_swept_on IS NULL OR test_list.manual_swept_on < EXCLUDED.manual_swept_on
    RETURNING id`
  if (!claimed.length) return { skipped: 'swept today' }
  const gone = await systemSql`
    DELETE FROM test_manual_runs WHERE recorded_at < ${now}::timestamptz - make_interval(months => ${KEEP_MONTHS})
    RETURNING id`
  for (const r of gone) await removeRecord(AREA, KIND, Number(r.id))
  const folders = await recordFolders(AREA, KIND)
  const have = new Set((await systemSql`SELECT id FROM test_manual_runs WHERE id = ANY(${folders.map(f => f.id)}::bigint[])`).map(r => Number(r.id)))
  let orphans = 0
  for (const f of folders) {
    if (have.has(f.id) || now.getTime() - f.modified.getTime() < ORPHAN_MS) continue
    await removeRecord(AREA, KIND, f.id)
    orphans++
  }
  if (gone.length || orphans) log?.info({ removed: gone.length, folders: orphans }, 'Manual check runs over 13 months removed')
  return { removed: gone.length, folders: orphans }
}
