// src/routes/testing.js
//
// The Testing page's Tests tab (docs/TESTING.md Part 2, step C1), platform
// admins only. Mounted at /api/platform/testing (api/src/areas/testing.js).
//
//   GET tests                      the list's commit, the totals and the suites by group
//   GET tests/search?q=            tests and checks by name or file
//   GET tests/:suite               a suite and its files
//   GET tests/:suite/file?path=    a file's tests, with those gone in the last 30 days
//
// The list and filters take area, runs (where it runs), needs and wipes.
// test_cases and test_list (migration 373) are platform tables, written by
// the test-runs job (services/testingList.js); read in system mode.

import { z } from 'zod'
import { systemSql } from '../config/db.js'
import { requireAuth, requirePlatformAdmin } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { checkedOut, KEEP_GONE_DAYS } from '../services/testingList.js'

const RUNS = ['every-pr', 'some-prs', 'nightly', 'deploy', 'by-hand', 'office']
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

// How many tests a row stands for: a loop its entries (1 when they can't be
// read), a simulator scenario its named checks, anything else one. The
// lister counts the same way (scripts/testing/catalogue.mjs).
const weight = () => systemSql`CASE WHEN kind = 'loop' THEN coalesce(made, 1) WHEN kind = 'check' AND made IS NOT NULL THEN made ELSE 1 END`

/** The file-level filters as SQL: an area ('none' for no area) and wipes. */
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
    wipes: s.wipes ?? null, runs: s.runs ?? null, docs: s.docs ?? null, about: s.about ?? null,
  }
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
    error: l?.error && l.tried_sha !== l.commit_sha ? { commit: l.tried_sha, at: l.tried_at, text: l.error } : null,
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
    if (!l?.commit_sha) return { list: header(l), totals: null, groups: [], filters: { areas: [] }, filtered: false }
    const counts = await systemSql`
      SELECT suite, count(DISTINCT file)::int AS files, sum(${weight()})::int AS tests, count(*)::int AS rows
      FROM test_cases WHERE gone_at IS NULL ${fileWhere(f)}
      GROUP BY suite`
    const bySuite = new Map(counts.map(c => [c.suite, c]))
    const areas = await systemSql`
      SELECT coalesce(area, 'none') AS area, sum(${weight()})::int AS tests
      FROM test_cases WHERE gone_at IS NULL GROUP BY 1 ORDER BY 1`
    const filtered = Object.values(f).some(Boolean)
    const groups = (l.groups || []).map(g => {
      const suites = (l.suites || []).filter(s => s.group === g.id && suitePasses(s, f)).map(s => {
        const c = bySuite.get(s.id)
        return { ...suiteOf(s), files: c?.files ?? 0, tests: c?.tests ?? 0, rows: c?.rows ?? 0 }
      }).filter(s => !filtered || s.rows > 0)
      return { id: g.id, name: g.name, counts: g.counts, suites, files: suites.reduce((n, s) => n + s.files, 0), tests: suites.reduce((n, s) => n + s.tests, 0) }
    })
    return { list: header(l), totals: l.totals, groups, filters: { areas, runs: RUNS, needs: NEEDS }, filtered }
  })

  // ── GET /tests/search?q= ──────────────────────────────────
  // Any listed test or check whose name or file has the words, names that
  // start with them first. At most 50, with how many matched.
  app.get('/tests/search', async req => {
    const { q } = SearchQuery.parse(req.query)
    const like = '%' + q.replace(/[\\%_]/g, m => '\\' + m) + '%'
    const start = q.replace(/[\\%_]/g, m => '\\' + m) + '%'
    const rows = await systemSql`
      SELECT suite, file, name, kind, line, made, area, part, count(*) OVER ()::int AS matched
      FROM test_cases
      WHERE gone_at IS NULL AND (name ILIKE ${like} OR file ILIKE ${like})
      ORDER BY (name ILIKE ${start}) DESC, (name ILIKE ${like}) DESC, suite, file, line NULLS LAST, name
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
  // area with their tests, CI part, wipes and tags.
  app.get('/tests/:suite', async req => {
    const { suite } = SuiteParams.parse(req.params)
    const f = Filters.parse(req.query)
    const l = await theList()
    const s = (l?.suites || []).find(x => x.id === suite)
    if (!s) throw httpError(404, 'No such suite in the Tests list')
    const files = await systemSql`
      SELECT file, area, part, bool_or(wipes) AS wipes, count(*)::int AS rows, sum(${weight()})::int AS tests,
             count(*) FILTER (WHERE kind = 'loop')::int AS loops, jsonb_agg(tags) AS tag_sets
      FROM test_cases WHERE suite = ${suite} AND gone_at IS NULL ${fileWhere(f)}
      GROUP BY file, area, part
      ORDER BY area NULLS LAST, file`
    return {
      list: header(l),
      suite: suiteOf(s),
      files: files.map(({ tag_sets, ...x }) => ({ ...x, tags: commonTags(tag_sets) })),
    }
  })

  // ── GET /tests/:suite/file?path= ──────────────────────────
  // A file's tests in the order they are written, each with its line; a loop
  // is one row with the number it makes. Then the ones gone from it in the
  // last 30 days, with the commit that took them out.
  app.get('/tests/:suite/file', async req => {
    const { suite } = SuiteParams.parse(req.params)
    const { path } = FileQuery.parse(req.query)
    const l = await theList()
    const s = (l?.suites || []).find(x => x.id === suite)
    if (!s) throw httpError(404, 'No such suite in the Tests list')
    const rows = await systemSql`
      SELECT name, kind, line, made, area, part, wipes, tags, first_seen, first_commit, gone_at, gone_commit
      FROM test_cases WHERE suite = ${suite} AND file = ${path}
        AND (gone_at IS NULL OR gone_at > now() - make_interval(days => ${KEEP_GONE_DAYS}))
      ORDER BY line NULLS LAST, name`
    const listed = rows.filter(r => !r.gone_at)
    if (!rows.length) throw httpError(404, 'No such file in this suite')
    const first = listed[0] || rows[0]
    const strip = ({ area, part, wipes, gone_at, gone_commit, ...r }) => r
    return {
      list: header(l),
      suite: suiteOf(s),
      file: {
        path, area: first.area, part: first.part, wipes: listed.some(r => r.wipes), tags: commonTags(listed.map(r => r.tags)),
        tests: listed.reduce((n, r) => n + (r.kind === 'loop' ? (r.made ?? 1) : r.kind === 'check' && r.made ? r.made : 1), 0),
      },
      tests: listed.map(strip),
      gone: rows.filter(r => r.gone_at).map(r => ({ ...strip(r), gone_at: r.gone_at, gone_commit: r.gone_commit }))
        .sort((a, b) => new Date(b.gone_at) - new Date(a.gone_at)),
    }
  })
}

/** The tags every row of a file has: the file's own (near midnight, closed days). */
function commonTags(sets) {
  if (!sets?.length) return []
  return sets.reduce((acc, t) => acc.filter(x => (t || []).includes(x)), sets[0] || [])
}
