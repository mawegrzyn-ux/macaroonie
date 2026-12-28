#!/usr/bin/env node
// Claude Code PreToolUse guard for this project (.claude/settings.json, hooks).
// It refuses, before the tool runs, five mistakes that CLAUDE.md's rules name:
//   1. A new migration with a bad name or number, an edit to a migration already on main,
//      or BEGIN / COMMIT in a migration (rule 8).
//   2. A byte order mark or a no-break space added to a file (rule 25).
//   3. A model id in a commit message or a pull request's text (macaroonie-feature-step, section 6).
//   4. rm (or Remove-Item, del) given a variable: an empty one deletes the wrong folder.
//   5. A row added to docs/claude/estimates.md, closed since 28 Dec 2026: one file for each piece.
// Plain Node with no dependencies, so it runs the same on Linux, macOS and Windows.
// Anything unexpected (bad input, no git) lets the call through: the guard never blocks on its own error.

import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// The patterns are exported: scripts/check-rules.mjs runs the same checks on a whole branch in CI.
export const MODEL_ID = /\bclaude-(?:opus|sonnet|haiku|fable|instant|\d+[-.](?:\d|opus|sonnet|haiku))[a-z0-9.-]*\b/i
export const MIGRATION_NAME = /^(\d{3})_([a-z0-9-]+)_[a-z0-9_-]+\.sql$/
export const INVISIBLE = /[\uFEFF\u00A0]/g
export const TX_STATEMENT = /^\s*(BEGIN|COMMIT)\s*;/im

export function count (text) {
  return typeof text === 'string' ? (text.match(INVISIBLE) || []).length : 0
}

function git (projectDir, args) {
  try {
    return execFileSync('git', args, { cwd: projectDir, stdio: ['ignore', 'pipe', 'ignore'] }).toString()
  } catch {
    return null
  }
}

function relPath (projectDir, filePath) {
  if (!filePath) return null
  const abs = path.isAbsolute(filePath) ? filePath : path.join(projectDir, filePath)
  return path.relative(projectDir, abs).split(path.sep).join('/')
}

// What a file tool adds: [old text, new text] pairs.
function pairs (toolName, input, absPath) {
  if (toolName === 'Write') {
    let old = ''
    try { old = existsSync(absPath) ? readFileSync(absPath, 'utf8') : '' } catch {}
    return [[old, input.content]]
  }
  if (toolName === 'Edit') return [[input.old_string, input.new_string]]
  if (toolName === 'MultiEdit') return (input.edits || []).map(e => [e.old_string, e.new_string])
  return []
}

function checkMigration (projectDir, rel, toolName, input, absPath) {
  const name = rel.slice('migrations/'.length)
  if (!name.endsWith('.sql') || name.includes('/')) return null
  const added = pairs(toolName, input, absPath).map(p => p[1] || '').join('\n')
  if (TX_STATEMENT.test(added)) {
    return `migrations/${name}: no BEGIN or COMMIT in a migration, the runner wraps each file in a transaction (CLAUDE.md rule 8).`
  }
  if (existsSync(absPath)) {
    const onMain = git(projectDir, ['cat-file', '-e', `origin/main:migrations/${name}`]) !== null
    if (onMain) {
      return `migrations/${name} is already on main, so it has been applied: never change what an applied migration does. Write a new migration with the next number instead (CLAUDE.md rule 8).`
    }
    return null
  }
  const m = MIGRATION_NAME.exec(name)
  if (!m) {
    return `migrations/${name}: name a new migration NNN_<area>_<slug>.sql, three digits, an area from docs/claude/areas/, then a slug in lower case (CLAUDE.md rule 8).`
  }
  const [, num, area] = m
  if (!existsSync(path.join(projectDir, 'docs', 'claude', 'areas', `${area}.md`))) {
    return `migrations/${name}: "${area}" is not an area (no docs/claude/areas/${area}.md). Name it NNN_<area>_<slug>.sql (CLAUDE.md rule 8).`
  }
  let highest = 0
  const taken = new Set()
  try {
    for (const f of readdirSync(path.join(projectDir, 'migrations'))) {
      const n = /^(\d{3})_/.exec(f)
      if (n) { taken.add(n[1]); highest = Math.max(highest, Number(n[1])) }
    }
  } catch {}
  if (taken.has(num) || Number(num) <= highest) {
    const next = String(highest + 1).padStart(3, '0')
    return `migrations/${name}: number ${num} is taken or below the highest migration (${String(highest).padStart(3, '0')}). Use ${next}, one more than the highest on main when the branch starts (CLAUDE.md rule 8).`
  }
  return null
}

function checkFile (projectDir, toolName, input) {
  const filePath = input.file_path
  const rel = relPath(projectDir, filePath)
  if (!rel || rel.startsWith('..')) return null
  const absPath = path.isAbsolute(filePath) ? filePath : path.join(projectDir, filePath)

  for (const [oldText, newText] of pairs(toolName, input, absPath)) {
    if (count(newText) > count(oldText)) {
      return `${rel}: the new text adds a byte order mark (U+FEFF) or a no-break space (U+00A0). Write a plain space, or the character as its escape (\\u00A0) in code (CLAUDE.md rule 25).`
    }
  }
  if (rel === 'docs/claude/estimates.md') {
    return `${rel} is closed: every pull request added a row to it, so each merge made the next one clash. Write a file of its own, docs/claude/estimates/YYYY-MM-DD-<area>-<slug>.md (docs/claude/estimates/README.md says how). Merge times are not written down: GitHub has them.`
  }
  if (rel.startsWith('migrations/')) return checkMigration(projectDir, rel, toolName, input, absPath)
  return null
}

// The parts of a shell command separated by ; & | and new lines outside quotes, so a | inside
// a grep pattern does not start a part. Text inside quotes stays in its part (a quoted
// `trap 'rm -rf "$X"'` is not checked: the guard reads commands, it does not run a shell).
export function segments (command) {
  const parts = []
  let cur = ''
  let quote = null
  for (let i = 0; i < command.length; i++) {
    const c = command[i]
    if (quote) {
      if (c === '\\' && quote === '"' && i + 1 < command.length) { cur += c + command[++i]; continue }
      if (c === quote) quote = null
      cur += c
      continue
    }
    if (c === '\\' && i + 1 < command.length) { cur += c + command[++i]; continue }
    if (c === '"' || c === "'") { quote = c; cur += c; continue }
    if (c === ';' || c === '&' || c === '|' || c === '\n') { parts.push(cur); cur = ''; continue }
    cur += c
  }
  parts.push(cur)
  return parts.map(s => s.trim()).filter(Boolean)
}

function checkCommand (projectDir, command) {
  if (typeof command !== 'string' || !command) return null

  for (const seg of segments(command)) {
    const words = seg.replace(/^(?:sudo|xargs|command|exec|nohup|time)\s+(?:-\S+\s+)*/i, '')
    if (/^(?:rm|rmdir|Remove-Item|del|erase|rd|ri)\b/i.test(words) && /\$/.test(words)) {
      return `"${seg}": rm given a variable or command substitution. An empty or wrong value deletes the wrong folder: run it with the literal path instead.`
    }
  }

  for (const seg of segments(command)) {
    const words = seg.replace(/^(?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)*/, '')
    // git [-C dir | -c k=v ...] commit, or gh api / gh pr: the commands that write a message.
    const commits = /^git(?:\s+(?:-C|-c)\s+\S+|\s+--?[a-z-]+(?:=\S+)?)*\s+commit\b/.test(words)
    const prText = /^gh\s+(?:api|pr)\b/.test(words)
    if (!commits && !prText) continue
    const reason = modelIdIn(projectDir, seg)
    if (reason) return reason
  }
  return null
}

function modelIdIn (projectDir, command) {
  let text = command
  // A message read from a file: git commit -F <file> / --file=<file>, gh api -F body=@<file>.
  for (const m of command.matchAll(/(?:-F\s+|--file[= ])(?!\w+=)("[^"]+"|'[^']+'|\S+)|=@("[^"]+"|'[^']+'|\S+)/g)) {
    const f = (m[1] || m[2] || '').replace(/^["']|["']$/g, '')
    if (!f || f === '-') continue
    const abs = path.isAbsolute(f) ? f : path.join(projectDir, f)
    try { text += '\n' + readFileSync(abs, 'utf8') } catch {}
  }
  const hit = MODEL_ID.exec(text)
  if (hit) {
    return `"${hit[0]}" is a model id: keep it out of commit messages and pull request text (macaroonie-feature-step, section 6). The attribution lines name the model, and the estimate file is the one place for the id.`
  }
  return null
}

export function decide (event, projectDir) {
  const toolName = event && event.tool_name
  const input = (event && event.tool_input) || {}
  if (toolName === 'Bash' || toolName === 'PowerShell') return checkCommand(projectDir, input.command)
  if (toolName === 'Write' || toolName === 'Edit' || toolName === 'MultiEdit') return checkFile(projectDir, toolName, input)
  return null
}

function main () {
  let event
  try { event = JSON.parse(readFileSync(0, 'utf8')) } catch { return }
  const projectDir = process.env.CLAUDE_PROJECT_DIR || event.cwd || process.cwd()
  let reason = null
  try { reason = decide(event, projectDir) } catch { return }
  if (!reason) return
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: `Project guard (.claude/hooks/guard.mjs): ${reason}`
    }
  }))
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
