#!/usr/bin/env node
// The guard hook's rules (.claude/hooks/guard.mjs) on a whole change, for CI and before a push.
// The hook refuses a mistake in a Claude Code session before it is made; a commit made anywhere
// else (GitHub Desktop, GitHub's web editor, another tool) reaches a pull request or main
// unchecked. This reads the change from the point where it left the base and reports:
//   1. Migrations (CLAUDE.md rule 8): a new one not named NNN_<area>_<slug>.sql with an area that
//      has docs/claude/areas/<area>.md; a new one numbered at or below the highest on main when
//      the commit that added it was made (main as the branch last took it in), or taken on the
//      branch then, or numbered twice in the change; BEGIN or COMMIT in a new one; an edit to, or
//      the removal of, a migration the base already holds. Main moving on after a migration was
//      added is fine (the runner tracks names), and so is a wave that reserved its numbers and
//      added them out of order. The hook is stricter here: it reads the folder as it is.
//   2. A byte order mark or a no-break space that the change adds to a file (rule 25). A file
//      whose lines already held one, and still hold as many, passes, as in the hook.
//   3. A model id in a commit message of the change, or in the pull request's title or text.
// The hook's fourth rule (rm given a variable) is about commands a session runs, not a change.
// The patterns are the hook's own, imported, so the two never disagree.
//
// Usage: node scripts/check-rules.mjs [base] [head]     (base origin/main, head HEAD)
//   In GitHub Actions on a pull request it also reads the title and text (GITHUB_EVENT_PATH).
//   A base of all zeros (a push that made a branch) checks the head's last commit only.
// Exits 1 with one line per problem; in GitHub Actions each is also an annotation on the file.
// Plain Node with no dependencies.

import { readFileSync, appendFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { MODEL_ID, MIGRATION_NAME, TX_STATEMENT, count } from '../.claude/hooks/guard.mjs'

const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'

function runner (cwd) {
  return (args, { allowFail = false } = {}) => {
    try {
      return execFileSync('git', ['-c', 'core.quotePath=false', ...args], {
        cwd, encoding: 'utf8', maxBuffer: 1024 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe']
      })
    } catch (e) {
      if (allowFail) return null
      throw new Error(`git ${args.join(' ')} failed: ${String(e.stderr || e.message).trim()}`)
    }
  }
}

function lineOf (text, index) {
  return text.slice(0, index).split('\n').length
}

function migrationsAt (git, ref) {
  const out = ref ? git(['ls-tree', '--name-only', ref, 'migrations/'], { allowFail: true }) : ''
  const numbers = []
  for (const p of (out || '').split('\n')) {
    const m = /^migrations\/(\d{3})_/.exec(p)
    if (m) numbers.push(m[1])
  }
  return numbers
}

function checkMigrations (git, base, from, head, range, changes, problems) {
  const added = []
  for (const { status, file } of changes) {
    if (!file.startsWith('migrations/')) continue
    const name = file.slice('migrations/'.length)
    if (name.includes('/') || !name.endsWith('.sql')) continue
    if (status === 'A') { added.push({ file, name }); continue }
    if (from && git(['cat-file', '-e', `${from}:${file}`], { allowFail: true }) !== null) {
      const what = status === 'D' ? 'removes' : 'changes'
      problems.push({ file, message: `${file} is already on the base, so it has been applied: this change ${what} it. Never change what an applied migration does; write a new migration with the next number instead (CLAUDE.md rule 8).` })
    }
  }

  const flagged = new Set()
  const byNumber = new Map()
  for (const { file, name } of added) {
    const content = git(['show', `${head}:${file}`])
    const tx = TX_STATEMENT.exec(content)
    if (tx) {
      problems.push({ file, line: lineOf(content, tx.index + tx[0].search(/\S/)), message: `${file}: no BEGIN or COMMIT in a migration, the runner wraps each file in a transaction (CLAUDE.md rule 8).` })
    }

    const m = MIGRATION_NAME.exec(name)
    if (!m) {
      problems.push({ file, message: `${file}: name a new migration NNN_<area>_<slug>.sql, three digits, an area from docs/claude/areas/, then a slug in lower case (CLAUDE.md rule 8).` })
      flagged.add(file)
      continue
    }
    const [, num, area] = m
    if (git(['cat-file', '-e', `${head}:docs/claude/areas/${area}.md`], { allowFail: true }) === null) {
      problems.push({ file, message: `${file}: "${area}" is not an area (no docs/claude/areas/${area}.md). Name it NNN_<area>_<slug>.sql (CLAUDE.md rule 8).` })
      flagged.add(file)
    }
    if (!byNumber.has(num)) byNumber.set(num, [])
    byNumber.get(num).push(file)

    // The number against the branch as it was when this migration was added (the first parent
    // of the commit that added it): not taken there, and above the highest on main as that
    // branch last took it in (the merge base of that parent and the base).
    const adds = (git(['log', '--diff-filter=A', '--format=%H', '--reverse', range, '--', file], { allowFail: true }) || '').trim().split('\n').filter(Boolean)
    if (!adds.length) continue
    const parent = (git(['rev-parse', '--verify', '--quiet', `${adds[0]}^`], { allowFail: true }) || '').trim() || null
    const onBranch = migrationsAt(git, parent)
    const mainThen = parent && base ? (git(['merge-base', parent, base], { allowFail: true }) || '').trim() || parent : parent
    const highest = migrationsAt(git, mainThen).reduce((h, n) => Math.max(h, Number(n)), 0)
    if (onBranch.includes(num) || Number(num) <= highest) {
      const pad = n => String(n).padStart(3, '0')
      const why = onBranch.includes(num) ? 'is taken on the branch' : `is not above the highest on main (${pad(highest)})`
      const next = Math.max(highest, ...onBranch.map(Number)) + 1
      problems.push({ file, message: `${file}: number ${num} ${why} when ${adds[0].slice(0, 7)} added it. Use ${pad(next)}, one more than the highest on main when the branch starts (CLAUDE.md rule 8).` })
      flagged.add(file)
    }
  }
  for (const [num, files] of byNumber) {
    if (files.length < 2 || files.some(f => flagged.has(f))) continue
    problems.push({ file: files[1], message: `${files.join(' and ')}: number ${num} is used twice in this change. Give the second the next number (CLAUDE.md rule 8).` })
  }
}

function checkCharacters (git, from, head, problems) {
  const diff = git(['diff', '--no-renames', '--no-color', '--no-ext-diff', '-U0', from || EMPTY_TREE, head])
  let file = null
  let inHunk = false
  let newLine = 0
  let added = 0
  let removed = 0
  let first = null
  const flush = () => {
    if (file && added > removed) {
      problems.push({ file, line: first, message: `${file}: the change adds a byte order mark (U+FEFF) or a no-break space (U+00A0). Write a plain space, or the character as its escape (\\u00A0) in code (CLAUDE.md rule 25).` })
    }
  }
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) {
      flush()
      file = null; inHunk = false; added = 0; removed = 0; first = null
      continue
    }
    if (line.startsWith('@@')) {
      inHunk = true
      const m = /\+(\d+)/.exec(line)
      newLine = m ? Number(m[1]) : 0
      continue
    }
    if (!inHunk) {
      if (line.startsWith('+++ ')) file = line === '+++ /dev/null' ? null : line.slice(4).replace(/^b\//, '').replace(/\t$/, '')
      continue
    }
    if (line[0] === '+') {
      const n = count(line.slice(1))
      if (n) { added += n; if (first === null) first = newLine }
      newLine++
    } else if (line[0] === '-') {
      removed += count(line.slice(1))
    }
  }
  flush()
}

function checkModelIds (git, range, prText, problems) {
  const log = git(['log', '--format=%H%x1f%B%x1e', range])
  for (const entry of log.split('\x1e')) {
    const [sha, message = ''] = entry.split('\x1f')
    if (!sha || !sha.trim()) continue
    const hit = MODEL_ID.exec(message)
    if (hit) {
      const subject = message.trim().split('\n')[0].slice(0, 80)
      problems.push({ message: `commit ${sha.trim().slice(0, 7)} ("${subject}"): "${hit[0]}" is a model id. Keep it out of commit messages (macaroonie-feature-step, section 6): make the branch again with the commit's changes under a clean message, and open the pull request from that branch.` })
    }
  }
  for (const [where, text] of [['title', prText && prText.title], ['text', prText && prText.body]]) {
    const hit = typeof text === 'string' ? MODEL_ID.exec(text) : null
    if (hit) problems.push({ message: `The pull request's ${where}: "${hit[0]}" is a model id. Take it out of the pull request's ${where}, then push again or rerun this check.` })
  }
}

/** Every problem in the change from base to head: [{ file?, line?, message }]. */
export function checkRules ({ cwd = process.cwd(), base = 'origin/main', head = 'HEAD', prText = null } = {}) {
  const git = runner(cwd)
  const headSha = git(['rev-parse', '--verify', `${head}^{commit}`]).trim()
  let from
  const zero = !base || /^0+$/.test(base)
  if (zero) {
    from = (git(['rev-parse', '--verify', '--quiet', `${headSha}^`], { allowFail: true }) || '').trim() || null
  } else {
    from = git(['merge-base', base, headSha]).trim()
  }
  const range = from ? `${from}..${headSha}` : headSha
  const changes = []
  const status = git(['diff', '--no-renames', '--name-status', '-z', from || EMPTY_TREE, headSha])
  const parts = status.split('\0')
  for (let i = 0; i + 1 < parts.length; i += 2) {
    if (parts[i]) changes.push({ status: parts[i][0], file: parts[i + 1] })
  }

  const problems = []
  checkMigrations(git, zero ? null : base, from, headSha, range, changes, problems)
  checkCharacters(git, from, headSha, problems)
  checkModelIds(git, range, prText, problems)
  return problems
}

function prTextFromEvent () {
  const p = process.env.GITHUB_EVENT_PATH
  if (!p) return null
  try {
    const event = JSON.parse(readFileSync(p, 'utf8'))
    return event.pull_request ? { title: event.pull_request.title || '', body: event.pull_request.body || '' } : null
  } catch {
    return null
  }
}

const escapeData = s => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')
const escapeProp = s => escapeData(s).replace(/:/g, '%3A').replace(/,/g, '%2C')

function main () {
  const [base = 'origin/main', head = 'HEAD'] = process.argv.slice(2)
  let problems
  try {
    problems = checkRules({ base, head, prText: prTextFromEvent() })
  } catch (e) {
    console.error(e.message)
    process.exit(2)
  }
  const actions = process.env.GITHUB_ACTIONS === 'true'
  for (const p of problems) {
    if (actions) {
      const where = p.file ? ` file=${escapeProp(p.file)}${p.line ? `,line=${p.line}` : ''}` : ''
      console.log(`::error${where}::${escapeData(p.message)}`)
    } else {
      console.log(p.file ? `${p.file}${p.line ? `:${p.line}` : ''}: ${p.message}` : p.message)
    }
  }
  const summary = problems.length
    ? `### The repo's rules: ${problems.length} problem${problems.length === 1 ? '' : 's'}\n\n${problems.map(p => `- ${p.message}`).join('\n')}\n`
    : '### The repo\'s rules: no problems\n\nMigrations, added characters and model ids checked (`scripts/check-rules.mjs`).\n'
  if (process.env.GITHUB_STEP_SUMMARY) {
    try { appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary) } catch {}
  }
  if (!problems.length) console.log(`No problems: migrations, added characters and model ids checked (${base}..${head}).`)
  process.exit(problems.length ? 1 : 0)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
