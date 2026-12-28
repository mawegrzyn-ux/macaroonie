// The project's PreToolUse guard (.claude/hooks/guard.mjs): what it refuses and what it lets through.
// Each test builds a small project folder of its own, so it needs no git remote and no database.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { decide } from '../../../.claude/hooks/guard.mjs'

const GUARD = fileURLToPath(new URL('../../../.claude/hooks/guard.mjs', import.meta.url))

function project () {
  const dir = mkdtempSync(path.join(tmpdir(), 'guard-'))
  mkdirSync(path.join(dir, 'migrations'))
  mkdirSync(path.join(dir, 'docs', 'claude', 'areas'), { recursive: true })
  writeFileSync(path.join(dir, 'docs', 'claude', 'areas', 'core.md'), '# Core\n')
  writeFileSync(path.join(dir, 'docs', 'claude', 'areas', 'local-info.md'), '# Local\n')
  writeFileSync(path.join(dir, 'migrations', '040_core_first.sql'), 'SELECT 1;\n')
  writeFileSync(path.join(dir, 'migrations', '041_core_second.sql'), 'SELECT 1;\n')
  return dir
}

function write (dir, rel, content) {
  return decide({ tool_name: 'Write', tool_input: { file_path: path.join(dir, rel), content } }, dir)
}

const bash = (command, dir = tmpdir()) => decide({ tool_name: 'Bash', tool_input: { command } }, dir)

test('a new migration with the next number and an area name passes', () => {
  const dir = project()
  try {
    assert.equal(write(dir, 'migrations/042_core_add_thing.sql', 'CREATE TABLE t (id int);\n'), null)
    assert.equal(write(dir, 'migrations/042_local-info_more.sql', 'SELECT 1;\n'), null)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('a new migration with a bad name, a taken or low number, or an unknown area is refused', () => {
  const dir = project()
  try {
    assert.match(write(dir, 'migrations/42_core_x.sql', ''), /NNN_<area>_<slug>/)
    assert.match(write(dir, 'migrations/042_Core_x.sql', ''), /NNN_<area>_<slug>/)
    assert.match(write(dir, 'migrations/041_core_again.sql', ''), /Use 042/)
    assert.match(write(dir, 'migrations/030_core_old.sql', ''), /Use 042/)
    assert.match(write(dir, 'migrations/042_nowhere_x.sql', ''), /not an area/)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('BEGIN; or COMMIT; in a migration is refused, a plpgsql BEGIN block is not', () => {
  const dir = project()
  try {
    assert.match(write(dir, 'migrations/042_core_tx.sql', 'BEGIN;\nSELECT 1;\nCOMMIT;\n'), /BEGIN or COMMIT/)
    const fn = 'CREATE FUNCTION f() RETURNS void AS $$\nBEGIN\n  PERFORM 1;\nEND;\n$$ LANGUAGE plpgsql;\n'
    assert.equal(write(dir, 'migrations/042_core_fn.sql', fn), null)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('editing a migration that is not on main (no origin/main here) is allowed', () => {
  const dir = project()
  try {
    const r = decide({ tool_name: 'Edit', tool_input: { file_path: path.join(dir, 'migrations/041_core_second.sql'), old_string: 'SELECT 1;', new_string: 'SELECT 2;' } }, dir)
    assert.equal(r, null)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('an added no-break space or byte order mark is refused, one already there is not', () => {
  const dir = project()
  try {
    assert.match(write(dir, 'a.js', 'const a = 1;\u00A0\n'), /no-break space/)
    assert.match(write(dir, 'b.md', '\uFEFF# Title\n'), /byte order mark/)
    assert.equal(write(dir, 'c.js', 'const s = "\\u00A0"\n'), null)
    const keep = decide({ tool_name: 'Edit', tool_input: { file_path: path.join(dir, 'd.md'), old_string: 'a\u00A0b', new_string: 'a\u00A0c' } }, dir)
    assert.equal(keep, null)
    const multi = decide({ tool_name: 'MultiEdit', tool_input: { file_path: path.join(dir, 'e.md'), edits: [{ old_string: 'x', new_string: 'y' }, { old_string: 'p', new_string: 'p\u00A0' }] } }, dir)
    assert.match(multi, /no-break space/)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('a row in the closed estimates file is refused, a file of its own is not', () => {
  const dir = project()
  try {
    assert.match(decide({ tool_name: 'Edit', tool_input: { file_path: path.join(dir, 'docs/claude/estimates.md'), old_string: '## Steps', new_string: '## Steps\n| a | b |' } }, dir), /is closed.*docs\/claude\/estimates\/YYYY-MM-DD/)
    assert.equal(write(dir, 'docs/claude/estimates/2026-12-28-core-x.md', '---\nestimate: 20 min\n---\n# X\n'), null)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('a model id in a commit message or pull request text is refused, the attribution lines are not', () => {
  assert.match(bash('git commit -m "Stock: returns (claude-opus-5-5)"'), /model id/)
  assert.match(bash("gh api repos/o/r/pulls -f title=x -f body='built on claude-sonnet-4-5'"), /model id/)
  const ok = 'git commit -m "$(cat <<\'EOF\'\nStock: returns (purchasing)\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>\nClaude-Session: https://claude.ai/code/session_1\nEOF\n)"'
  assert.equal(bash(ok), null)
  assert.equal(bash('grep -rn claude-opus-5-5 docs/claude/estimates.md'), null)
  assert.equal(bash('gh api repos/o/r/pulls -F body=@/tmp/claude-0/s/1/body.md'), null)
  assert.match(bash('git commit -m "made by claude-3-5-sonnet"'), /model id/)
  assert.match(bash('git commit -m "made by claude-3-opus"'), /model id/)
})

test('a commit message read from a file is checked too', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'guard-'))
  try {
    writeFileSync(path.join(dir, 'msg.txt'), 'Fix: thing\n\nModel claude-haiku-4-5 did it\n')
    assert.match(bash('git commit -F msg.txt', dir), /model id/)
    writeFileSync(path.join(dir, 'ok.txt'), 'Fix: thing\n')
    assert.equal(bash('git commit -F ok.txt', dir), null)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('rm with a variable is refused, rm with a literal path is not', () => {
  assert.match(bash('rm -rf "$DIR"'), /literal path/)
  assert.match(bash('cd admin && rm -rf $(pwd)/dist'), /literal path/)
  assert.match(bash('sudo rm -r ${TMP}/x'), /literal path/)
  assert.match(decide({ tool_name: 'PowerShell', tool_input: { command: 'Remove-Item -Recurse -Force $dir' } }, tmpdir()), /literal path/)
  assert.equal(bash('cd admin && npm run build && rm -rf dist dist-demo'), null)
  assert.equal(bash('echo $HOME && ls'), null)
  assert.equal(bash("grep -n 'rm -rf x\\|Remove-Item.*\\$' a.md | head"), null)
  assert.match(bash("ls; rm -rf $X | tee log"), /literal path/)
})

test('other tools and bad input pass through', () => {
  assert.equal(decide({ tool_name: 'Read', tool_input: { file_path: '/x' } }, tmpdir()), null)
  assert.equal(decide({}, tmpdir()), null)
})

test('run as a hook it prints a deny decision, or nothing', () => {
  const run = (event) => spawnSync(process.execPath, [GUARD], { input: JSON.stringify(event), env: { ...process.env, CLAUDE_PROJECT_DIR: tmpdir() } })
  const denied = run({ tool_name: 'Bash', tool_input: { command: 'rm -rf "$X"' } })
  assert.equal(denied.status, 0)
  const out = JSON.parse(denied.stdout.toString())
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny')
  const passed = run({ tool_name: 'Bash', tool_input: { command: 'ls' } })
  assert.equal(passed.status, 0)
  assert.equal(passed.stdout.toString(), '')
  const broken = spawnSync(process.execPath, [GUARD], { input: 'not json' })
  assert.equal(broken.status, 0)
})

test('words that only mention git commit or gh api are not a commit', () => {
  assert.equal(bash("python3 - <<'X'\nprint('see git commit and gh api for claude-opus-5-5')\nX"), null)
  assert.match(bash('cd api && git -C .. commit -m "x claude-opus-5-5"'), /model id/)
  assert.match(bash('GIT_EDITOR=true git commit -m "claude-fable-5-2"'), /model id/)
})
