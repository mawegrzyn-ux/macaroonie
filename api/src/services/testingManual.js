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
//                                 rule 13) or deleted: by the person who
//                                 recorded it, or another admin who confirmed
//   refreshManualDue({ only })    each check's changes since its last run,
//                                 counted again when the listed commit or the
//                                 last run moved (the job, under the list's
//                                 lease; a save, for its own check)
//   changesSince({ root, head, run, check })   the count for one check
//   sweepManualRuns({ now })      runs over 13 months old and their files,
//                                 and folders no run points at, once a day
//
// Evidence lives in PRIVATE_DIR/testing/manual/<run id>/<uuid>.<ext>: never
// in the uploads folder, never with an address of its own. The routes hand
// it only to platform admins, with its own type (never HTML or SVG: those
// are refused when they arrive) and nosniff.

import crypto from 'node:crypto'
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
export const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
// Text that opens as markup: a web page, an SVG or XML, a script. A browser
// would run it, so it is never kept, whatever it is named.
const MARKUP = /^\s*<[!?a-zA-Z]/

/** What a file holds, read from its bytes: a TYPES key, 'markup', or null. */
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
 * What a file is, checked by its content as well as its name: { ext, type }.
 * Refused (415) when the name's ending is not one evidence can have, when
 * the content is not a picture, a PDF, JSON or plain text, when it is markup
 * (a web page or an SVG, whatever its name), or when the name and the content
 * disagree (an HTML file renamed .png). Plain text that happens to be JSON is
 * kept as text when it is named so.
 */
export function checkEvidence(name, buf) {
  if (!buf.length) throw httpError(422, `${shown(name)} is empty.`)
  const ending = (/\.([A-Za-z0-9]{1,8})$/.exec(String(name ?? ''))?.[1] || '').toLowerCase()
  const named = Object.keys(TYPES).find(k => TYPES[k].names.includes(ending))
  if (!named) {
    throw httpError(415, `${shown(name)} can't be kept: evidence is a photo or screenshot (PNG, JPG, GIF, WebP), a PDF, a JSON file or plain text (.txt, .log), named with its own ending.`)
  }
  const kind = evidenceKind(buf)
  if (kind === 'markup') throw httpError(415, `${shown(name)} holds a web page or an SVG picture, which can't be kept as evidence. Save it as a PNG or a PDF.`)
  if (!kind) throw httpError(415, `${shown(name)} isn't a picture, a PDF, JSON or plain text.`)
  if (kind === named) return { ext: kind, type: TYPES[kind].type }
  if (named === 'txt' && kind === 'json') return { ext: 'txt', type: TYPES.txt.type }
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
      const buf = Buffer.concat(chunks)
      const { ext, type } = checkEvidence(part.filename, buf)
      const key = newRecordKey(AREA, KIND, runId, ext)
      await putBuffer(key, buf)
      added.push({ id: key.split('/').pop().split('.')[0], name: cleanName(part.filename, ext), size, type, ext })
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

/** A run as the page shows it: `mine` when the caller recorded it. */
export function runOf(r, me) {
  return {
    id: Number(r.id), check_id: r.check_id, result: r.result, tested_kind: r.tested_kind, tested: r.tested,
    place: r.place, notes: r.notes,
    evidence: (r.evidence || []).map(f => ({ id: f.id, name: f.name, size: f.size, type: f.type })),
    recorded_by: r.recorded_by, recorded_at: r.recorded_at, corrected_by: r.corrected_by, corrected_at: r.corrected_at,
    mine: !!me && r.recorded_by_sub === me,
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

/** A check's changes since its last run, as the page shows them. */
export function dueOf(d, head, basis) {
  if (!d) return { state: 'pending', headline: 'Not counted yet', note: null, changes: null, merges: [], stale: true }
  const n = d.changes ?? 0
  const headline = {
    never: 'Never run',
    no_areas: 'Changes not counted',
    no_git: 'Not counted: the server has no git history to read',
    unknown_head: "Not counted: the listed commit is not in the server's git history",
    error: 'Not counted',
    counted: n === 0 ? 'No changes since last run' : `${d.at_least ? 'At least ' : ''}${n} change${n === 1 ? '' : 's'} since last run`,
  }[d.state]
  return {
    state: d.state, headline, note: d.note, changes: d.state === 'counted' ? n : null, at_least: d.at_least, by_date: d.by_date,
    since_sha: d.since_sha, since_at: d.since_at, merges: d.merges || [], counted_at: d.counted_at,
    stale: d.head_sha !== head || d.basis !== basis,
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
    limits: { files: MAX_FILES, bytes: MAX_BYTES, keep_months: KEEP_MONTHS, runs_shown: RUNS_SHOWN },
  }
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

/**
 * Correct a run with the whole record (rule 13): its fields, the evidence it
 * keeps (`keep`, ids of its files) and the files this save added. One
 * transaction holding the row; the files it no longer keeps are removed
 * after. Returns the row.
 */
export async function correctRun(id, r, added, who) {
  let dropped = []
  const row = await withSystem(async tx => {
    const [was] = await tx`SELECT * FROM test_manual_runs WHERE id = ${id} FOR UPDATE`
    if (!was) throw httpError(404, 'No such run.')
    mayChange(was, who, r.confirm)
    const have = new Map((was.evidence || []).map(f => [f.id, f]))
    if (r.keep.some(k => !have.has(k))) throw httpError(409, 'This run changed while you corrected it: open it again.')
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

/** One refresh's memory of git: whether there is a history, the refs found, each range's log and each file's areas. */
export function gitCache() {
  return { info: null, refs: new Map(), logs: new Map(), areas: new Map() }
}

async function gitInfo(root, cache) {
  if (!cache.info) {
    try {
      cache.info = { ok: true, shallow: (await git(root, ['rev-parse', '--is-shallow-repository'])).trim() === 'true' }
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
    const args = ['log', '--first-parent', '--diff-merges=first-parent', '--name-only', '--format=%x1e%H%x1f%cI%x1f%s%x1f%b%x1d']
    if (from.sha) args.push(from.sha + '..' + head)
    else args.push('--since=' + from.at, head)
    const out = await git(root, args)
    cache.logs.set(key, out.split('\x1e').slice(1).map(rec => {
      const [about, files = ''] = rec.split('\x1d')
      const [sha, date, subject, body] = about.split('\x1f')
      return { sha, date, subject: subjectOf(subject, body), files: files.split('\n').filter(Boolean) }
    }))
  }
  return cache.logs.get(key)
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

const shortSha = s => String(s).slice(0, 7)
const dayOf = d => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/London' })

/**
 * A check's changes since its last run: the commits on the listed commit's
 * first-parent line (the merges on main) since the commit recorded with the
 * last run, or since its date when it recorded an app or hub version or a
 * commit the history doesn't have, that changed a file in the check's areas
 * (or matching its paths). States: counted, never (no run), no_areas (the
 * check counts none: notCounted says why), no_git, unknown_head, error.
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
  const commits = await firstParent(root, headSha, since ? { sha: since } : { at }, cache)
  const fileAreas = await areasOf(root, commits.flatMap(c => c.files), cache)
  const touches = f => (fileAreas.get(f) || []).some(a => areas.has(a)) || globs.some(re => re.test(f))
  const hits = commits.filter(c => c.files.some(touches))
  if (g.shallow) note = (note ? note + ' ' : '') + "The server's git history is cut short (a shallow clone), so there may be more."
  return {
    state: 'counted', changes: hits.length, at_least: g.shallow, by_date: !since, since_sha: since, since_at: since ? null : at,
    merges: hits.slice(0, MERGES_KEPT).map(c => ({ sha: c.sha, subject: c.subject, date: c.date })), note,
  }
}

/**
 * Count each manual check's changes again where the listed commit or its
 * last run moved since it was counted; drop the counts of checks no longer
 * listed. The job runs it every tick (one or two queries when nothing moved)
 * under the list's lease, so one process counts; a save runs it for its own
 * check (`only`) straight away. Returns { counted } or { skipped }.
 */
export async function refreshManualDue({ root = REPO, only = null, log = null } = {}) {
  const l = await theList()
  if (!l?.commit_sha) return { skipped: 'no list' }
  const head = l.commit_sha
  const all = (l.suites || []).filter(isManual)
  const checks = only ? all.filter(s => s.id === only) : all
  const last = await lastRuns(only ? [only] : null)
  const dues = new Map((await systemSql`SELECT check_id, head_sha, basis FROM test_manual_due ${only ? systemSql`WHERE check_id = ${only}` : systemSql``}`).map(d => [d.check_id, d]))
  if (!only) {
    const listed = all.map(s => s.id)
    await systemSql`DELETE FROM test_manual_due WHERE NOT (check_id = ANY(${listed}::text[]))`
  }
  const stale = checks.filter(s => {
    const d = dues.get(s.id)
    return !d || d.head_sha !== head || d.basis !== basisOf(last.get(s.id), s)
  })
  if (!stale.length) return { skipped: 'up to date' }

  const lease = only ? null : await takeListLease()
  if (!only && !lease) return { skipped: 'another process holds the list' }
  try {
    const cache = gitCache()
    const rows = []
    for (const s of stale) {
      let d
      try {
        d = await changesSince({ root, head, run: last.get(s.id) || null, check: s, cache })
      } catch (err) {
        d = { state: 'error', note: String(err?.stderr || err?.message || err).split('\n')[0].slice(0, 300) }
      }
      rows.push({
        check_id: s.id, head_sha: head, basis: basisOf(last.get(s.id), s), state: d.state, since_sha: d.since_sha ?? null,
        since_at: d.since_at ?? null, by_date: !!d.by_date, at_least: !!d.at_least, changes: d.changes ?? null,
        merges: d.merges || [], note: d.note ?? null,
      })
    }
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
    return { counted: rows.length }
  } finally {
    if (lease) await releaseListLease(lease.me)
  }
}

// ── Keeping 13 months ───────────────────────────────────────

/**
 * Once a day, whichever process ticks first (claimed on test_list): remove
 * runs recorded more than KEEP_MONTHS ago with their folders, and folders
 * no run points at once a day old (a save that failed half way, a crash).
 * Returns { removed, folders } or { skipped }.
 */
export async function sweepManualRuns({ now = new Date(), log = null } = {}) {
  const day = now.toISOString().slice(0, 10)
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
