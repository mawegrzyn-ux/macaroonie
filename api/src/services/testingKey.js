// src/services/testingKey.js
//
// The read-only GitHub key of the test platform (docs/TESTING.md Part 1,
// section 6), saved and removed by a platform admin in person on the Testing
// page's Settings tab (routes/testing.js). Stored sealed in platform_secrets
// as 'github_read_key' (vault.js, rule 10), as the platform's other keys
// are. Never sent back, logged or mailed: the page sees its last four
// characters, who saved it and when, and the expiry GitHub reports.
//
//   githubKey()               the saved key, or null (each process keeps it KEY_TTL_MS)
//   heldKey({ fresh })        { key, gen }: the key with its generation (test_github.key_gen,
//                             one more on each save and removal), so a poll that started
//                             with an older key writes nothing for the new one
//   githubKeyInfo()           { saved: { hint, updated_by, updated_at } | null,
//                               expires_at, checked_at, watching_since }
//   checkGithubKey(key)       { ok, expiresAt?, message? }: it reads this repository's
//                             Actions and is no classic key that can write
//   saveGithubKey(key, by, expiresAt)   saves it and starts watching from now
//   removeGithubKey()         removes it and stops watching

import { systemSql, withSystem } from '../config/db.js'
import { seal, unseal } from './vault.js'
import { github, GitHubError } from '../testing/github.js'

export const SECRET = 'github_read_key'
const KEY_TTL_MS = 15_000

let cached = null   // { key, gen, at }
const forget = () => { cached = null }

/** The key and its generation, read together (each process keeps them KEY_TTL_MS unless `fresh`). */
export async function heldKey({ fresh = false } = {}) {
  if (!fresh && cached && Date.now() - cached.at < KEY_TTL_MS) return { key: cached.key, gen: cached.gen }
  const [row] = await systemSql`
    SELECT (SELECT value FROM platform_secrets WHERE name = ${SECRET}) AS value,
           (SELECT key_gen FROM test_github WHERE id = 1) AS gen`
  cached = { key: row?.value ? unseal(row.value) : null, gen: Number(row?.gen ?? 0), at: Date.now() }
  return { key: cached.key, gen: cached.gen }
}

export async function githubKey() {
  return (await heldKey()).key
}

/** The one test_github row (the test seed empties it, so it is made when missing). */
export async function githubState(tx = systemSql) {
  const [row] = await tx`
    INSERT INTO test_github (id) VALUES (1) ON CONFLICT (id) DO UPDATE SET id = 1
    RETURNING *`
  return row
}

export async function githubKeyInfo() {
  const [row] = await systemSql`SELECT hint, updated_by, updated_at FROM platform_secrets WHERE name = ${SECRET}`
  const g = await githubState()
  return {
    saved: row ? { hint: row.hint, updated_by: row.updated_by, updated_at: row.updated_at } : null,
    expires_at: row ? g.key_expires_at : null,
    checked_at: row ? g.key_checked_at : null,
    watching_since: row ? g.watching_since : null,
  }
}

/** One small read with the key: the repository's workflows. */
export async function checkGithubKey(key) {
  let got
  try {
    got = await github(key).check()
  } catch (err) {
    if (!(err instanceof GitHubError)) throw err
    const message = {
      key: 'GitHub refused this key. Check it was copied whole and has not expired.',
      forbidden: 'This key can\'t read the repository\'s Actions. A fine-grained key needs Actions: Read-only on the repository.',
      not_found: 'This key can\'t see the repository. A fine-grained key needs the repository selected, with Actions: Read-only.',
      rate: 'GitHub\'s rate limit was reached. Try again in a few minutes.',
      network: 'Couldn\'t reach GitHub to check the key. Try again in a moment.',
    }[err.kind] || 'GitHub didn\'t accept the check (' + (err.status || err.kind) + ').'
    return { ok: false, message }
  }
  if (got.writeScopes.length) {
    return { ok: false, message: 'This key can change the repository (' + got.writeScopes.slice(0, 4).join(', ') + '). Use a fine-grained key with Actions: Read-only, or a classic key with no scopes.' }
  }
  return { ok: true, expiresAt: got.expiresAt }
}

export async function saveGithubKey(key, updatedBy, expiresAt = null) {
  await withSystem(async tx => {
    await tx`
      INSERT INTO platform_secrets (name, value, hint, updated_by)
      VALUES (${SECRET}, ${seal(key)}, ${key.slice(-4)}, ${updatedBy})
      ON CONFLICT (name) DO UPDATE SET
        value = EXCLUDED.value, hint = EXCLUDED.hint, updated_by = EXCLUDED.updated_by, updated_at = now()`
    await githubState(tx)
    // A new key: runs that finished before now are recorded without mail, its
    // expiry is told afresh, and the back-off and ETags of the old key go. A
    // poll still holding the old key stops at its next step (key_gen).
    await tx`
      UPDATE test_github SET
        watching_since = now(), key_expires_at = ${expiresAt}, key_checked_at = now(), key_expiry_notified_at = NULL,
        backoff_until = NULL, poll_error = NULL, poll_error_at = NULL, etags = '{}', key_gen = key_gen + 1
      WHERE id = 1`
  })
  forget()
}

export async function removeGithubKey() {
  await withSystem(async tx => {
    await tx`DELETE FROM platform_secrets WHERE name = ${SECRET}`
    await githubState(tx)
    await tx`
      UPDATE test_github SET
        watching_since = NULL, key_expires_at = NULL, key_checked_at = NULL, key_expiry_notified_at = NULL,
        backoff_until = NULL, poll_error = NULL, poll_error_at = NULL, etags = '{}', key_gen = key_gen + 1
      WHERE id = 1`
  })
  forget()
}
