// src/routes/testing.js
//
// The Testing page (docs/TESTING.md), platform admins only. Mounted at
// /api/platform/testing (api/src/areas/testing.js).
//
// The Tests tab (Part 2, step C1):
//   GET tests                      the list's commit, the totals and the suites by group
//   GET tests/search?q=            tests and checks by name or file, those gone in the last 30 days too
//   GET tests/:suite               a suite and its files, and its files gone in the last 30 days
//   GET tests/:suite/file?path=    a file's tests, with those gone in the last 30 days
//
// The list and filters take area, runs (where it runs), needs and wipes.
// From C2 each answer carries the last results on main: the header the
// latest CI run's counts, a suite each file's, a file each test's with its
// error and its last failure (services/testingResults.js). From C4 a file
// also gives each test's history: its last 30 results on main (the strip),
// its last pass and last failure in the 30 days results are kept, and the
// moments it failed at in the latest fake-clock run on main.
// A suite taken out of the registry still opens for 30 days, from its gone
// rows.
// test_cases and test_list (migration 373) are platform tables, written by
// the test-runs job (services/testingList.js); read in system mode.
//
// The Tools, Runs and Settings tabs (Part 1, wave 1; migration 374):
//   GET    tools                    each tool, its workflow's state, latest run and last 30 days
//   GET    runs?tool=&status=&branch=&forks=&offset=   runs, newest first
//   GET    runs/:id                 a run: jobs and steps, result, GitHub links
//   GET    runs/:id/log?job=        a job's log tail, read from GitHub on demand
//                                   (never a fork's run)
//   GET    github-key               whether the read-only key is saved (its last four),
//                                   its expiry and the poller's state
//   PUT    github-key               { key } checked with GitHub, then saved sealed
//   DELETE github-key               removed: nothing more is recorded
// test_runs and test_github are written by the test-runs job
// (services/testingRuns.js); the key's routes need the admin in person
// (platformAdminInPerson: not a connector token, not someone switched in).
//
// The Trends tab and the Platform page (Part 1, wave 2):
//   GET    trends?days=7|30|90      pass rates, durations, CI's parts and the
//                                   simulator's p95 over the window (default 30;
//                                   services/testingTrends.js, as the weekly mail)
//   GET    scheduled-tests          each scheduled tool's run of its last night
//                                   or week, for the Platform page's Services tab
//
// The Estimates tab (migration 431):
//   GET    estimates                every piece of work with its estimate, its
//                                   build, its pull request and its size
//                                   (services/testingEstimates.js; the page adds
//                                   them up with shared/testing/estimates.js)
//
// Manual checks (Part 2, step C3; migration 376; services/testingManual.js):
//   GET    manual                   every manual check of the registry: steps,
//                                   proof, areas, its last runs and its changes
//                                   since the last run
//   POST   manual/:check/runs       record a run: multipart, the `record` field
//                                   (JSON: result, tested_kind, tested, place,
//                                   notes) first, then up to 10 `evidence` files
//                                   of 10 MB (pictures, PDF, JSON, plain text,
//                                   checked by content and name); or JSON alone
//   PATCH  manual/runs/:id          correct a run with the whole record, the
//                                   `version` the page loaded (409 changed when
//                                   it moved on) and `keep` (the ids of the
//                                   files it keeps), new files beside it;
//                                   another admin's run needs `confirm` (409
//                                   confirm_needed without it)
//   DELETE manual/runs/:id          { confirm } as for a correction
//   GET    manual/runs/:id/evidence/:file   one evidence file, as an attachment
//                                   (pictures inline), never HTML or SVG
// Recording, correcting, deleting and opening evidence need the admin in
// person (not a connector token, not someone switched in). Evidence lives in
// PRIVATE_DIR/testing/manual/<run id>/ (services/privateStore.js). A save
// answers with its check's changes as stored: the test-runs job counts them
// again within a minute, never the request.

import { z } from 'zod'
import { systemSql } from '../config/db.js'
import { requireAuth, requirePlatformAdmin, platformAdminInPerson } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { checkedOut, KEEP_GONE_DAYS, RETRY_MS } from '../services/testingList.js'
import { toolsOverview, listRuns, getRun, runLog, watchStatus, scheduledTests, STATUSES } from '../services/testingRuns.js'
import { testingTrends, WINDOWS, DEFAULT_DAYS } from '../services/testingTrends.js'
import { estimatesPage } from '../services/testingEstimates.js'
import { githubKeyInfo, checkGithubKey, saveGithubKey, removeGithubKey } from '../services/testingKey.js'
import { lastMainRun, lastFileResults, lastTestResults, clockMoments, suiteHasResults } from '../services/testingResults.js'
import { TOOL_DEFS } from '../testing/tools.js'
import {
  manualOverview, manualCheck, manualDueOf, readRunForm, evidenceOf, runOf, reserveRunId, insertRun, getManualRun, mayChange,
  sameVersion, correctRun, deleteRun, dropRunFiles, dropFiles, RESULTS, TESTED_KINDS, MAX_FILES, IMAGE_TYPES,
} from '../services/testingManual.js'
import { readStream, sizeOf } from '../services/privateStore.js'

const RUNS = ['every-pr', 'some-prs', 'nightly', 'weekly', 'deploy', 'by-hand', 'office']
const NEEDS = ['nothing', 'postgres-redis', 'windows', 'android-sdk', 'hardware', 'paid-model']

const Filters = z.object({
  area:  z.string().trim().min(1).max(40).regex(/^[a-z][a-z0-9-]*$/).optional(),
  runs:  z.enum(RUNS).optional(),
  needs: z.enum(NEEDS).optional(),
  wipes: z.enum(['1']).optional(),
})
const SearchQuery = z.object({ q: z.string().trim().min(2).max(200) })
const FileQuery = Filters.extend({ path: z.string().min(1).max(500) })
const SuiteParams = z.object({ suite: z.string().min(1).max(60).regex(/^[a-z0-9-]+$/) })

const RunsQuery = z.object({
  tool:   z.enum(TOOL_DEFS.map(t => t.id)).optional(),
  status: z.enum([...STATUSES, 'unfinished', 'stuck']).optional(),
  branch: z.string().trim().min(1).max(200).optional(),
  forks:  z.enum(['hide', 'show', 'only']).default('hide'),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
})
const RunParams = z.object({ id: z.coerce.number().int().positive() })
const TrendsQuery = z.object({
  days: z.enum(WINDOWS.map(String)).default(String(DEFAULT_DAYS)).transform(Number),
})
const LogQuery = z.object({ job: z.coerce.number().int().positive() })
const KeyBody = z.object({
  key: z.string().trim().min(20, 'That doesn\'t look like a whole key.').max(255, 'That\'s too long for a key.')
    .regex(/^[A-Za-z0-9_]+$/, 'A GitHub key is letters, digits and underscores, with no spaces.'),
})

// A manual run's record: all of it on every save (rule 13).
const commitRule = (r, ctx) => {
  if (r.tested_kind === 'commit' && !/^[0-9a-f]{7,40}$/i.test(r.tested)) {
    ctx.addIssue({ code: 'custom', path: ['tested'], message: 'A commit is 7 to 40 letters and digits, 0 to 9 and a to f.' })
  }
}
const recordFields = {
  result: z.enum(RESULTS, { errorMap: () => ({ message: 'Pick a result: passed, failed, partly or could not run.' }) }),
  tested_kind: z.enum(TESTED_KINDS, { errorMap: () => ({ message: 'Say whether a commit, an app version or a hub version was tested.' }) }),
  tested: z.string({ required_error: 'Say what was tested.' }).trim().min(1, 'Say what was tested: a commit, an app version or a hub version.')
    .max(100, 'What was tested is at most 100 characters.'),
  place: z.string().trim().max(200, 'Where is at most 200 characters.').nullable().transform(v => v || null),
  notes: z.string().trim().max(5000, 'Notes are at most 5,000 characters.').nullable().transform(v => v || null),
}
const RunRecord = z.object(recordFields).strict().superRefine(commitRule)
const Correction = z.object({
  ...recordFields,
  // The run's version as the page loaded it (runOf()): a correction on an older one is refused.
  version: z.string({ required_error: 'Say which version of the run the correction was made on.' }).max(40),
  keep: z.array(z.string().uuid(), { required_error: 'Say which files the run keeps.' }).max(MAX_FILES),
  confirm: z.boolean().default(false),
}).strict().superRefine((r, ctx) => {
  commitRule(r, ctx)
  if (new Set(r.keep).size !== r.keep.length) ctx.addIssue({ code: 'custom', path: ['keep'], message: 'A file is named twice in the files to keep.' })
})
const DeleteBody = z.object({ confirm: z.boolean().default(false) })
const CheckParams = z.object({ check: z.string().min(1).max(60).regex(/^[a-z0-9][a-z0-9-]*$/) })
const ManualRunParams = z.object({ id: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER) })
const EvidenceParams = ManualRunParams.extend({ file: z.string().uuid() })

/** A body checked against a schema: its first problem in words (422). */
function parsed(schema, body) {
  const r = schema.safeParse(body ?? {})
  if (!r.success) {
    const issue = r.error.issues[0]
    throw httpError(422, issue.code === 'unrecognized_keys' ? 'The record has fields it shouldn\'t: ' + issue.keys.join(', ') + '.' : issue.message)
  }
  const out = r.data
  if (out.tested_kind === 'commit') out.tested = out.tested.toLowerCase()
  return out
}

/** A run's id from the address; anything else is no run (404). */
function runIdOf(params) {
  const r = ManualRunParams.safeParse(params)
  if (!r.success) throw httpError(404, 'No such run.')
  return r.data.id
}

/** Recording, correcting and deleting runs, and their evidence: the admin in person. */
async function manualInPerson(req) {
  if (!platformAdminInPerson(req)) throw httpError(403, 'Only a platform admin signed in in person can record manual runs or open their evidence.')
}

/**
 * The check's changes since its last run, as stored, for a save's answer:
 * pending after a new run until the job counts it. The save is done by now,
 * so nothing here can fail it: a failure to read answers null.
 */
async function dueAfterSave(checkId, log) {
  try {
    return await manualDueOf(checkId)
  } catch (err) {
    log.warn({ err: err?.message, check: checkId }, 'Manual check: changes not read after a save')
    return null
  }
}

/** A file name for a header: plain ASCII in filename=, the whole name in filename*. */
function disposition(kind, name) {
  const ascii = String(name).replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`
}

/** The key's routes: the admin in person, never a connector token or someone switched in. */
async function inPerson(req) {
  if (!platformAdminInPerson(req)) throw httpError(403, 'Only a platform admin signed in in person can change the GitHub key.')
}

// How many tests a row stands for is the lister's countOf
// (scripts/testing/catalogue.mjs), kept in test_cases.counts: every count
// here is a sum of it.

/** Gone rows stay this long, as SQL. */
const recentlyGone = () => systemSql`gone_at > now() - make_interval(days => ${KEEP_GONE_DAYS})`

/**
 * The file-level filters as SQL: an area ('none' for no area) and wipes (a
 * row the lister marked: a node file that calls resetAndSeed, or any file of
 * another kind of suite that wipes a database).
 */
function fileWhere(f) {
  const area = !f.area ? systemSql`` : f.area === 'none' ? systemSql`AND area IS NULL` : systemSql`AND area = ${f.area}`
  const wipes = f.wipes ? systemSql`AND wipes` : systemSql``
  return systemSql`${area} ${wipes}`
}

/** A suite passes the suite-level filters: where it runs and what it needs. */
function suitePasses(s, f) {
  if (f.runs && s.runs?.where !== f.runs) return false
  if (f.needs === 'nothing' && (s.needs || []).length) return false
  if (f.needs && f.needs !== 'nothing' && !(s.needs || []).includes(f.needs)) return false
  return true
}

/** What a suite shows wherever it is named. */
function suiteOf(s) {
  return {
    id: s.id, name: s.name, group: s.group, kind: s.kind, command: s.command ?? null, needs: s.needs || [],
    wipes: s.wipes ?? null, writes: s.writes ?? null, who: s.who ?? null, runs: s.runs ?? null, docs: s.docs ?? null, about: s.about ?? null,
  }
}

/**
 * A suite of the list; one taken out of the registry is named by its id
 * while its gone rows are kept (removed: true), so their links still open.
 */
async function findSuite(l, id) {
  const s = (l?.suites || []).find(x => x.id === id)
  if (s) return suiteOf(s)
  const [had] = await systemSql`SELECT 1 FROM test_cases WHERE suite = ${id} AND ${recentlyGone()} LIMIT 1`
  if (!had) throw httpError(404, 'No such suite in the Tests list')
  return { ...suiteOf({ id, name: id, group: null, kind: null }), removed: true }
}

async function theList() {
  const [l] = await systemSql`
    SELECT commit_sha, branch, commit_date, listed_at, groups, suites, totals, unlisted, tried_sha, tried_at, error
    FROM test_list WHERE id = 1`
  return l || null
}

/** The list's commit, and what the server has checked out now (the job makes a new list within a minute). */
function header(l) {
  const now = checkedOut()
  return {
    commit: l?.commit_sha ?? null, branch: l?.branch ?? null, commit_date: l?.commit_date ?? null, listed_at: l?.listed_at ?? null,
    unlisted: l?.unlisted ?? [],
    error: l?.error && l.tried_sha !== l.commit_sha
      ? { commit: l.tried_sha, at: l.tried_at, text: l.error, retry_at: new Date(new Date(l.tried_at).getTime() + RETRY_MS).toISOString() }
      : null,
    checked_out: now.commit, checked_out_branch: now.branch,
  }
}

export default async function testingRoutes(app) {
  app.addHook('preHandler', requireAuth)
  app.addHook('preHandler', requirePlatformAdmin)

  // ── GET /tests ────────────────────────────────────────────
  // The header (the commit and the totals) and every suite by group with its
  // files and tests, counted again from test_cases under the filters.
  app.get('/tests', async req => {
    const f = Filters.parse(req.query)
    const l = await theList()
    if (!l?.commit_sha) return { list: header(l), totals: null, groups: [], filters: { areas: [] }, filtered: false, last_main: await lastMainRun() }
    const counts = await systemSql`
      SELECT suite, count(DISTINCT file)::int AS files, sum(counts)::int AS tests, count(*)::int AS rows
      FROM test_cases WHERE gone_at IS NULL ${fileWhere(f)}
      GROUP BY suite`
    const bySuite = new Map(counts.map(c => [c.suite, c]))
    const areas = await systemSql`
      SELECT coalesce(area, 'none') AS area, sum(counts)::int AS tests
      FROM test_cases WHERE gone_at IS NULL GROUP BY 1 ORDER BY 1`
    const filtered = Object.values(f).some(Boolean)
    const groups = (l.groups || []).map(g => {
      const suites = (l.suites || []).filter(s => s.group === g.id && suitePasses(s, f)).map(s => {
        const c = bySuite.get(s.id)
        return { ...suiteOf(s), files: c?.files ?? 0, tests: c?.tests ?? 0, rows: c?.rows ?? 0 }
      }).filter(s => !filtered || s.rows > 0)
      return { id: g.id, name: g.name, counts: g.counts, suites, files: suites.reduce((n, s) => n + s.files, 0), tests: suites.reduce((n, s) => n + s.tests, 0) }
    })
    return { list: header(l), totals: l.totals, groups, filters: { areas, runs: RUNS, needs: NEEDS }, filtered, last_main: await lastMainRun() }
  })

  // ── GET /tests/search?q= ──────────────────────────────────
  // Any test or check whose name or file has the words: listed ones first,
  // then those gone in the last 30 days (gone_at), names that start with the
  // words first. At most 50, with how many matched.
  app.get('/tests/search', async req => {
    const { q } = SearchQuery.parse(req.query)
    const like = '%' + q.replace(/[\\%_]/g, m => '\\' + m) + '%'
    const start = q.replace(/[\\%_]/g, m => '\\' + m) + '%'
    const rows = await systemSql`
      SELECT suite, file, name, kind, line, made, area, part, gone_at, gone_commit, count(*) OVER ()::int AS matched
      FROM test_cases
      WHERE (gone_at IS NULL OR ${recentlyGone()}) AND (name ILIKE ${like} OR file ILIKE ${like})
      ORDER BY (gone_at IS NULL) DESC, (name ILIKE ${start}) DESC, (name ILIKE ${like}) DESC, suite, file, line NULLS LAST, name
      LIMIT 50`
    const l = await theList()
    const names = new Map((l?.suites || []).map(s => [s.id, s.name]))
    return {
      q, matched: rows[0]?.matched ?? 0,
      results: rows.map(({ matched, ...r }) => ({ ...r, suite_name: names.get(r.suite) || r.suite })),
    }
  })

  // ── GET /tests/:suite ─────────────────────────────────────
  // A suite: what it is, how it runs and what it needs, then its files by
  // area with their tests, CI part, wipes and tags; then the files it lost
  // in the last 30 days (every row gone), newest first, so they still open.
  app.get('/tests/:suite', async req => {
    const { suite } = SuiteParams.parse(req.params)
    const f = Filters.parse(req.query)
    const l = await theList()
    const s = await findSuite(l, suite)
    const files = await systemSql`
      SELECT file, area, part, bool_or(wipes) AS wipes, count(*)::int AS rows, sum(counts)::int AS tests,
             count(*) FILTER (WHERE kind = 'loop')::int AS loops, jsonb_agg(tags) AS tag_sets
      FROM test_cases WHERE suite = ${suite} AND gone_at IS NULL ${fileWhere(f)}
      GROUP BY file, area, part
      ORDER BY area NULLS LAST, file`
    const gone = await systemSql`
      SELECT file, count(*)::int AS rows, max(gone_at) AS gone_at, (array_agg(gone_commit ORDER BY gone_at DESC))[1] AS gone_commit
      FROM test_cases WHERE suite = ${suite} ${fileWhere(f)}
      GROUP BY file
      HAVING bool_and(gone_at IS NOT NULL) AND max(gone_at) > now() - make_interval(days => ${KEEP_GONE_DAYS})
      ORDER BY max(gone_at) DESC, file`
    const last = await lastFileResults(files.map(x => x.file))
    return {
      list: header(l),
      suite: s,
      files: files.map(({ tag_sets, ...x }) => ({ ...x, tags: commonTags(tag_sets), last: last.get(x.file) || null })),
      // Whether runs on main report this suite's results: a file with none then shows "No result yet".
      has_results: last.size > 0 || await suiteHasResults(suite),
      gone_files: gone,
    }
  })

  // ── GET /tests/:suite/file?path= ──────────────────────────
  // A file's tests in the order they are written, each with its line; a loop
  // is one row with the number it makes. Then the ones gone from it in the
  // last 30 days, with the commit that took them out. Each test's last
  // result on main (`last`, with its last pass and failure), its history
  // (`history.strip`, one status per run of `file.history.runs`, oldest
  // first) and its fake-clock moments (`moments`, one { id, status, error }
  // per moment of `file.clock`, null for a file the fake-clock sweep does
  // not run). `file.clock.file_errors` names the moments the file failed at
  // outside its tests.
  app.get('/tests/:suite/file', async req => {
    const { suite } = SuiteParams.parse(req.params)
    const { path } = FileQuery.parse(req.query)
    const l = await theList()
    const s = await findSuite(l, suite)
    const rows = await systemSql`
      SELECT name, kind, line, made, counts, area, part, wipes, tags, first_seen, first_commit, gone_at, gone_commit
      FROM test_cases WHERE suite = ${suite} AND file = ${path}
        AND (gone_at IS NULL OR ${recentlyGone()})
      ORDER BY line NULLS LAST, name`
    const listed = rows.filter(r => !r.gone_at)
    if (!rows.length) throw httpError(404, 'No such file in this suite')
    const first = listed[0] || rows[0]
    const strip = ({ area, part, wipes, gone_at, gone_commit, ...r }) => r
    const results = await lastTestResults(path, listed)
    const clock = await clockMoments(path, listed)
    return {
      list: header(l),
      suite: s,
      file: {
        path, area: first.area, part: first.part, wipes: listed.some(r => r.wipes), tags: commonTags(listed.map(r => r.tags)),
        tests: listed.reduce((n, r) => n + r.counts, 0),
        last: results.last,
        history: results.history,
        clock: clock && { run: clock.run, moments: clock.moments, others: clock.others, file_errors: clock.file_errors },
      },
      tests: listed.map(r => {
        const got = results.tests.get(r.name)
        const { history, ...last } = got || {}
        return { ...strip(r), last: got ? last : null, history: history || null, moments: (clock?.run && clock.tests.get(r.name)) || null }
      }),
      // Failures in the file's last run that match no listed name: tests made in a loop.
      other_results: results.others,
      has_results: !!results.last || await suiteHasResults(suite),
      gone: rows.filter(r => r.gone_at).map(r => ({ ...strip(r), gone_at: r.gone_at, gone_commit: r.gone_commit }))
        .sort((a, b) => new Date(b.gone_at) - new Date(a.gone_at)),
    }
  })

  // ── GET /tools ────────────────────────────────────────────
  // Each tool (api/src/testing/tools.js) with its workflow's page on GitHub
  // (where its Run workflow button is), whether GitHub has it switched on,
  // its latest run and latest finished run on main, and its last 30 days;
  // and whether runs are being recorded at all (no key: nothing is).
  app.get('/tools', async () => toolsOverview())

  // ── GET /runs ─────────────────────────────────────────────
  // Runs newest first, 50 a page, by tool, status (or unfinished, stuck),
  // branch; runs from forks hidden unless asked for (counted either way).
  app.get('/runs', async req => listRuns(RunsQuery.parse(req.query)))

  // ── GET /runs/:id ─────────────────────────────────────────
  app.get('/runs/:id', async req => {
    const { id } = RunParams.parse(req.params)
    const run = await getRun(id)
    if (!run) throw httpError(404, 'No such run')
    return { run, watch: await watchStatus() }
  })

  // ── GET /runs/:id/log?job= ────────────────────────────────
  // The tail of one of the run's jobs' logs, read from GitHub now (plain
  // text, shown as text). Never for a run from a fork.
  app.get('/runs/:id/log', async req => {
    const { id } = RunParams.parse(req.params)
    const { job } = LogQuery.parse(req.query)
    const r = await runLog(id, job)
    if (r.error) throw httpError(r.status, r.error)
    return r
  })

  // ── GET /trends?days= ─────────────────────────────────────
  // Over the last 7, 30 or 90 days: each tool's pass rate, runs and
  // durations, CI's parts with the slowest, and the simulator's p95 per
  // scenario; flaky tests are C4's (an empty list until then).
  app.get('/trends', async req => {
    const { days } = TrendsQuery.parse(req.query)
    return { ...(await testingTrends({ days })), watch: await watchStatus() }
  })

  // ── GET /estimates ────────────────────────────────────────
  // Every piece, not a page of them: a few hundred short rows, which the tab
  // filters and adds up itself.
  app.get('/estimates', async () => ({ ...(await estimatesPage()), watch: await watchStatus() }))

  // ── GET /scheduled-tests ──────────────────────────────────
  // The Platform page's Services tab: each tool with a schedule of its own,
  // its run the schedule started in its last night or week (or none).
  app.get('/scheduled-tests', async () => scheduledTests())

  // ── Manual checks (C3) ────────────────────────────────────
  // Every manual check with its last runs and changes since; the commit the
  // server has checked out now, which the Record panel offers as what was tested.
  app.get('/manual', async req => ({ ...(await manualOverview(req.user?.sub ?? null)), checked_out: checkedOut().commit }))

  // Record a run. The check must be listed (404 before any file is read). An
  // id is taken first so the files go straight into the run's own folder;
  // when the save is refused the folder goes with it.
  app.post('/manual/:check/runs', { preHandler: manualInPerson }, async (req, reply) => {
    const p = CheckParams.safeParse(req.params)
    if (!p.success || !(await manualCheck(p.data.check))) throw httpError(404, 'No such manual check in the list.')
    const checkId = p.data.check
    const id = await reserveRunId()
    let row
    try {
      let record = req.body
      let added = []
      if (req.isMultipart()) ({ record, added } = await readRunForm(req, id, async raw => { parsed(RunRecord, raw); return 0 }))
      row = await insertRun(id, checkId, parsed(RunRecord, record), added, req.user)
    } catch (err) {
      await dropRunFiles(id).catch(() => {})
      throw err
    }
    req.log.info({ run: id, check: checkId, by: req.user?.email, files: row.evidence.length }, 'Manual run recorded')
    return reply.code(201).send({ run: runOf(row, req.user.sub), due: await dueAfterSave(checkId, req.log) })
  })

  // Correct a run: the whole record on the version the page loaded, and the
  // files it keeps, new files with it. The person who recorded it, or
  // another admin with confirm. Checked before any file is read, and again
  // holding the row (correctRun()).
  app.patch('/manual/runs/:id', { preHandler: manualInPerson }, async req => {
    const id = runIdOf(req.params)
    let record = null
    const allow = async raw => {
      record = parsed(Correction, raw)
      const was = await getManualRun(id)
      if (!was) throw httpError(404, 'No such run.')
      sameVersion(was, record.version, req.user)
      mayChange(was, req.user, record.confirm)
      const have = new Set((was.evidence || []).map(f => f.id))
      if (record.keep.some(k => !have.has(k))) throw httpError(422, "A file to keep is not one of this run's.")
      return record.keep.length
    }
    let added = []
    if (req.isMultipart()) ({ added } = await readRunForm(req, id, allow))
    else await allow(req.body)
    let row
    try {
      row = await correctRun(id, record, added, req.user)
    } catch (err) {
      await dropFiles(id, added)
      throw err
    }
    req.log.info({ run: id, check: row.check_id, by: req.user?.email, files: row.evidence.length }, 'Manual run corrected')
    return { run: runOf(row, req.user.sub), due: await dueAfterSave(row.check_id, req.log) }
  })

  app.delete('/manual/runs/:id', { preHandler: manualInPerson }, async req => {
    const id = runIdOf(req.params)
    const { confirm } = parsed(DeleteBody, req.body)
    const checkId = await deleteRun(id, req.user, confirm)
    req.log.info({ run: id, check: checkId, by: req.user?.email }, 'Manual run deleted')
    return { deleted: id, due: await dueAfterSave(checkId, req.log) }
  })

  // One evidence file: platform admins in person only. Pictures inline (the
  // panel shows them), the rest as attachments; its own type, never sniffed,
  // never run (a sandbox with nothing allowed), never kept by a cache.
  app.get('/manual/runs/:id/evidence/:file', { preHandler: manualInPerson }, async (req, reply) => {
    const p = EvidenceParams.safeParse(req.params)
    if (!p.success) throw httpError(404, 'No such evidence file.')
    const found = await evidenceOf(p.data.id, p.data.file)
    const size = found && await sizeOf(found.key)
    if (size == null) throw httpError(404, 'No such evidence file.')
    const inline = IMAGE_TYPES.has(found.item.type)
    reply
      .header('content-type', found.item.type)
      .header('content-length', size)
      .header('content-disposition', disposition(inline ? 'inline' : 'attachment', found.item.name))
      .header('cache-control', 'private, no-store')
      .header('x-content-type-options', 'nosniff')
      .header('content-security-policy', "default-src 'none'; sandbox")
    return reply.send(readStream(found.key))
  })

  // ── The read-only GitHub key ──────────────────────────────
  app.get('/github-key', async () => ({ ...(await githubKeyInfo()), watch: await watchStatus() }))

  app.put('/github-key', { preHandler: inPerson }, async req => {
    const parsed = KeyBody.safeParse(req.body)
    if (!parsed.success) throw httpError(422, parsed.error.issues[0].message)
    const check = await checkGithubKey(parsed.data.key)
    if (!check.ok) throw httpError(422, check.message)
    await saveGithubKey(parsed.data.key, req.user?.email || null, check.expiresAt || null)
    req.log.info({ by: req.user?.email }, 'Testing GitHub key saved')
    return { ...(await githubKeyInfo()), watch: await watchStatus() }
  })

  app.delete('/github-key', { preHandler: inPerson }, async req => {
    await removeGithubKey()
    req.log.info({ by: req.user?.email }, 'Testing GitHub key removed')
    return { ...(await githubKeyInfo()), watch: await watchStatus() }
  })
}

/** The tags every row of a file has: the file's own (near midnight, closed days). */
function commonTags(sets) {
  if (!sets?.length) return []
  return sets.reduce((acc, t) => acc.filter(x => (t || []).includes(x)), sets[0] || [])
}
