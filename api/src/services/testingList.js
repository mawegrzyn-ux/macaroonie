// src/services/testingList.js
//
// The Tests list (docs/TESTING.md Part 2, step C1): every test and check at
// the commit the server has checked out, kept in test_cases and test_list
// (migration 373) for the Testing page's Tests tab (routes/testing.js).
//
// refreshTestList() runs each cycle of the test-runs job (jobs/test-runs.js).
// It reads the checked-out commit from .git the way platformStatus.js does,
// and only when the commit is new runs the lister (scripts/testing/
// catalogue.mjs) once, as a child process, under a lease in test_list so one
// API process at a time does it (rule 16). The lister reads the commit
// through git cat-file and runs no test. Platform tables: system mode, no
// tenant in them.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { systemSql, withSystem } from '../config/db.js'

const run = promisify(execFile)

/** The checkout the API runs from, and its lister. */
export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const LISTER = path.join(REPO, 'scripts/testing/catalogue.mjs')

/** A test gone from the code stays listed as gone this long. */
export const KEEP_GONE_DAYS = 30
/** How long one process may hold the list while it makes it. */
export const LEASE_MS = 5 * 60_000
/** A commit the lister failed on is tried again after this long. */
export const RETRY_MS = 10 * 60_000

/**
 * The commit and branch checked out in `root`, read from its .git (a folder,
 * or in a worktree a file naming one), as platformStatus.js reads the
 * deployed commit. Nulls when there is no git checkout.
 */
export function checkedOut(root = REPO) {
  try {
    let gitDir = path.join(root, '.git')
    if (fs.statSync(gitDir).isFile()) {
      const m = /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(gitDir, 'utf8'))
      if (!m) return { commit: null, branch: null }
      gitDir = path.resolve(root, m[1].trim())
    }
    const head = fs.readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim()
    if (!head.startsWith('ref:')) return { commit: /^[0-9a-f]{40}$/.test(head) ? head : null, branch: null }
    const ref = head.slice(4).trim()
    // A worktree keeps its branches in the main checkout's .git (commondir).
    let common = gitDir
    try { common = path.resolve(gitDir, fs.readFileSync(path.join(gitDir, 'commondir'), 'utf8').trim()) } catch { /* not a worktree */ }
    let sha = null
    for (const dir of new Set([gitDir, common])) {
      try { sha = fs.readFileSync(path.join(dir, ref), 'utf8').trim(); break } catch { /* packed */ }
    }
    if (!sha) {
      try {
        const packed = fs.readFileSync(path.join(common, 'packed-refs'), 'utf8')
        sha = packed.split('\n').find(l => l.endsWith(' ' + ref))?.split(' ')[0] || null
      } catch { sha = null }
    }
    return { commit: sha && /^[0-9a-f]{40}$/.test(sha) ? sha : null, branch: ref.replace(/^refs\/heads\//, '') }
  } catch { return { commit: null, branch: null } }
}

/** One row of test_cases from the lister's file and test. */
function rowOf(file, t) {
  return {
    suite: file.suite, file: file.file, name: t.name, kind: t.kind, line: t.line ?? null, made: t.made ?? null, counts: t.counts ?? 1,
    area: file.area ?? null, part: file.part ?? null, wipes: !!file.wipes,
    tags: [...new Set([...(file.tags || []), ...(t.tags || [])])],
  }
}

/** The lister's document for a commit of `root` (a child process; it runs no test). */
export async function listAt(root, commit) {
  const { stdout } = await run(process.execPath, [LISTER, 'json', '--root', root, '--rev', commit], {
    cwd: root, maxBuffer: 64 * 1024 * 1024, timeout: 120_000, env: { ...process.env, NODE_OPTIONS: '' },
  })
  return JSON.parse(stdout)
}

/**
 * Make the list again when the checked-out commit is new. Returns what it
 * did: { listed: commit, rows }, or { skipped: why } (no commit, the same
 * commit, another process holds the lease, the commit failed a moment ago),
 * or { error } (kept in test_list, tried again after RETRY_MS).
 */
export async function refreshTestList({ root = REPO, log = null, list = listAt } = {}) {
  const { commit, branch } = checkedOut(root)
  if (!commit) return { skipped: 'no checkout' }
  const [st] = await systemSql`SELECT commit_sha, tried_sha, tried_at, error FROM test_list WHERE id = 1`
  if (st?.commit_sha === commit) return { skipped: 'listed' }
  if (st?.tried_sha === commit && st.error && Date.now() - new Date(st.tried_at).getTime() < RETRY_MS) return { skipped: 'failed a moment ago' }

  // The lease: one process makes the list; the others see it held and wait
  // for the next cycle. A lease past its time (a process that died) is free.
  const took = await takeListLease()
  if (!took) return { skipped: 'another process is making it' }
  const { me } = took
  if (took.commit === commit) { await releaseListLease(me); return { skipped: 'listed' } }

  try {
    const doc = await list(root, commit)
    const rows = oneEach(doc.files.flatMap(f => f.tests.map(t => rowOf(f, t))))
    await write(doc, rows, commit, branch)
    log?.info({ commit: commit.slice(0, 7), rows: rows.length, unlisted: doc.unlisted.length }, 'Tests list made')
    return { listed: commit, rows: rows.length }
  } catch (err) {
    const error = String(err?.stderr || err?.message || err).slice(0, 2000)
    await systemSql`UPDATE test_list SET tried_sha = ${commit}, tried_at = now(), error = ${error}, lease_until = NULL, lease_by = NULL
      WHERE id = 1 AND lease_by = ${me}`
    log?.warn({ commit: commit.slice(0, 7), error }, 'Tests list: not made')
    return { error }
  }
}

/**
 * The rows with each suite, file and name once (test_cases' key): the
 * lister's check refuses a repeat in CI, and one that got through would
 * fail the whole insert ("cannot affect row a second time"). The first
 * stands.
 */
function oneEach(rows) {
  const seen = new Set()
  return rows.filter(r => {
    const key = r.suite + '\0' + r.file + '\0' + r.name
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * One transaction: the commit's rows in (a row seen again loses its gone_at),
 * the rows it no longer has marked gone, those gone over KEEP_GONE_DAYS
 * removed, and the list's own row, lease released.
 */
async function write(doc, rows, commit, branch) {
  await withSystem(async tx => {
    for (let i = 0; i < rows.length; i += 1000) {
      await tx`
        INSERT INTO test_cases (suite, file, name, kind, line, made, counts, area, part, wipes, tags, first_commit, seen_commit)
        SELECT x.suite, x.file, x.name, x.kind, x.line, x.made, x.counts, x.area, x.part, x.wipes,
               ARRAY(SELECT jsonb_array_elements_text(x.tags)), ${commit}, ${commit}
        FROM jsonb_to_recordset(${tx.json(rows.slice(i, i + 1000))})
          AS x(suite text, file text, name text, kind text, line int, made int, counts int, area text, part text, wipes boolean, tags jsonb)
        ON CONFLICT (suite, file, name) DO UPDATE SET
          kind = EXCLUDED.kind, line = EXCLUDED.line, made = EXCLUDED.made, counts = EXCLUDED.counts, area = EXCLUDED.area, part = EXCLUDED.part,
          wipes = EXCLUDED.wipes, tags = EXCLUDED.tags, seen_commit = EXCLUDED.seen_commit, gone_at = NULL, gone_commit = NULL`
    }
    await tx`UPDATE test_cases SET gone_at = now(), gone_commit = ${commit} WHERE seen_commit <> ${commit} AND gone_at IS NULL`
    await tx`DELETE FROM test_cases WHERE gone_at < now() - make_interval(days => ${KEEP_GONE_DAYS})`
    await tx`
      UPDATE test_list SET commit_sha = ${commit}, branch = ${branch}, commit_date = ${doc.date || null}, listed_at = now(),
        groups = ${tx.json(doc.groups)}, suites = ${tx.json(doc.suites)}, totals = ${tx.json(doc.totals)}, unlisted = ${tx.json(doc.unlisted)},
        tried_sha = ${commit}, tried_at = now(), error = NULL, lease_until = NULL, lease_by = NULL
      WHERE id = 1`
  })
}

/**
 * Take the list's lease for LEASE_MS: { me, commit } (the commit listed
 * now), or null while another process holds it. Also taken by the manual
 * checks' count of changes (services/testingManual.js), which runs beside
 * the lister when the commit moves.
 */
export async function takeListLease() {
  const me = os.hostname() + ':' + process.pid + ':' + Math.random().toString(36).slice(2, 8)
  const until = new Date(Date.now() + LEASE_MS)
  const took = await systemSql`
    INSERT INTO test_list (id, lease_until, lease_by) VALUES (1, ${until}, ${me})
    ON CONFLICT (id) DO UPDATE SET lease_until = EXCLUDED.lease_until, lease_by = EXCLUDED.lease_by
    WHERE test_list.lease_until IS NULL OR test_list.lease_until < now()
    RETURNING commit_sha`
  return took.length ? { me, commit: took[0].commit_sha } : null
}

/** Let go of the lease, when it is still ours. */
export async function releaseListLease(me) {
  await systemSql`UPDATE test_list SET lease_until = NULL, lease_by = NULL WHERE id = 1 AND lease_by = ${me}`
}
