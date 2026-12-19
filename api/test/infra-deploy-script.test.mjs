// The scripts the deploy runs on the server over ssh (appleboy/ssh-action,
// script_stop: true). That action trims every line of the script, drops the
// empty ones, and puts an exit-code check after each line that doesn't end
// with a backslash:
//
//   DRONE_SSH_PREV_COMMAND_EXIT_CODE=$? ; if [ ... -ne 0 ]; then exit ...; fi;
//
// So a quoted string, a $( ), a heredoc or a pipe that runs on to the next
// line gets the check inside it. The restart batch's first deploy (19 Dec
// 2026) failed that way: a `node -e '...'` spread over several lines became
// JavaScript with the check in it, after the API had already been reloaded,
// so `pm2 save` never ran. These tests read every workflow that uses the
// action and refuse such a line; they also check scripts/pm2-all-online.mjs,
// which took that script's place. No database is used.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const WORKFLOWS = path.join(ROOT, '.github/workflows')
const CHECK = 'DRONE_SSH_PREV_COMMAND_EXIT_CODE=$? ; if [ $DRONE_SSH_PREV_COMMAND_EXIT_CODE -ne 0 ]; then exit $DRONE_SSH_PREV_COMMAND_EXIT_CODE; fi;'

/** Every `script: |` block of a workflow file, as the lines the action gets. */
function scriptBlocks(text) {
  const lines = text.split('\n')
  const blocks = []
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)script:\s*\|[-+]?\s*$/.exec(lines[i])
    if (!m) continue
    const keyIndent = m[1].length
    const body = []
    let j = i + 1
    for (; j < lines.length; j++) {
      const l = lines[j]
      if (l.trim() && l.length - l.trimStart().length <= keyIndent) break
      body.push(l)
    }
    blocks.push({ line: i + 2, lines: body })
    i = j - 1
  }
  return blocks
}

/** The script as the action runs it with script_stop (drone-ssh's scriptCommands()). */
function withChecks(lines) {
  const out = []
  for (const raw of lines) {
    const cmd = raw.trim()
    if (!cmd) continue
    out.push(cmd)
    if (!cmd.endsWith('\\')) out.push(CHECK)
  }
  return out.join('\n')
}

/**
 * The lines after which the action's check would land somewhere it breaks
 * the script: inside a quoted string, a $( ) or backticks, inside a heredoc,
 * or after a pipe, && or || that waits for the next line. A small reader of
 * shell quoting, enough for these scripts; bash -n below is the second check.
 */
function checkProblems(lines, firstLine = 1) {
  const problems = []
  const stack = ['top'] // top | sq | dq | paren | bt
  for (const [n, raw] of lines.entries()) {
    const line = raw.trim()
    if (!line) continue
    const where = `line ${firstLine + n}: ${line.slice(0, 80)}`
    let commentAt = line.length
    for (let j = 0; j < line.length; j++) {
      const c = line[j]
      const ctx = stack.at(-1)
      if (ctx === 'sq') { if (c === "'") stack.pop(); continue }
      if (c === '\\') { j++; continue }
      if (ctx === 'dq') {
        if (c === '"') stack.pop()
        else if (c === '$' && line[j + 1] === '(') { stack.push('paren'); j++ }
        else if (c === '`') stack.push('bt')
        continue
      }
      if (ctx === 'bt') {
        if (c === '`') stack.pop()
        else if (c === "'") stack.push('sq')
        else if (c === '"') stack.push('dq')
        continue
      }
      // top or inside $( )
      if (c === '#' && (j === 0 || /[\s;(]/.test(line[j - 1]))) { commentAt = j; break }
      if (c === "'") stack.push('sq')
      else if (c === '"') stack.push('dq')
      else if (c === '`') stack.push('bt')
      else if (c === '$' && line[j + 1] === '(') { stack.push('paren'); j++ }
      else if (c === '(' && ctx === 'paren') stack.push('paren')
      else if (c === ')' && ctx === 'paren') stack.pop()
      else if (c === '<' && line[j + 1] === '<' && line[j + 2] !== '<' && line[j - 1] !== '<') {
        problems.push(`${where} (a heredoc: the check would land in its text)`)
      }
    }
    if (line.endsWith('\\')) continue // the action adds no check after a continued line
    if (stack.length > 1) {
      problems.push(`${where} (a ${{ sq: "'...'", dq: '"..."', paren: '$( )', bt: '`...`' }[stack.at(-1)]} runs on to the next line)`)
      stack.length = 1 // report once, then read on from a clean state
      continue
    }
    const code = line.slice(0, commentAt).trimEnd()
    if (/(\|\||&&|\||\|&)$/.test(code)) problems.push(`${where} (ends with a pipe, && or ||)`)
  }
  return problems
}

const sshWorkflows = readdirSync(WORKFLOWS)
  .filter(f => /\.ya?ml$/.test(f))
  .map(f => ({ file: f, text: readFileSync(path.join(WORKFLOWS, f), 'utf8') }))
  .filter(w => w.text.includes('appleboy/ssh-action'))

test('the checker finds what broke the deploy, and passes what is safe', () => {
  // The shape that failed on 19 Dec 2026.
  const broken = [
    'pm2 jlist | node -e \'',
    '  let s = ""',
    '  process.stdin.on("data", d => { s += d })\' || api_failed "a worker is not online"',
  ]
  assert.equal(checkProblems(broken).length, 2, 'both lines inside the quotes are caught')
  assert.match(checkProblems(broken)[0], /runs on to the next line/)
  assert.match(checkProblems(['cat <<EOF', 'x', 'EOF']).join(), /heredoc/)
  assert.match(checkProblems(['make build ||', 'echo failed']).join(), /pipe, && or \|\|/)
  assert.match(checkProblems(['pm2 jlist |', 'node x.mjs']).join(), /pipe, && or \|\|/)
  assert.match(checkProblems(['X="$(date', '+%F)"']).join(), /runs on to the next line/)
  // Safe shapes the deploy uses.
  assert.deepEqual(checkProblems([
    'set -euo pipefail',
    'sudo -n bash $APP/scripts/ensure-swap.sh \\',
    '  || echo "WARN: swap check failed (the server runs without swap)"',
    'api_failed() {',
    '  echo "✗ $1"',
    '  tail -n 40 "${PM2_HOME:-$HOME/.pm2}/pm2.log" || true',
    '}',
    'for i in $(seq 1 15); do curl -sf http://localhost:3000/api/health && break; sleep 2; done',
    'echo "it\'s fine" # a comment with an \' in it',
    'N=${#ARR[@]}',
    'pm2 jlist | node "$APP/scripts/pm2-all-online.mjs" || api_failed "a worker is not online"',
    'if [ -n "$(git status --porcelain)" ]; then',
    '  echo dirty',
    'fi',
    'echo $(( 1 + (2 * 3) ))',
    'cat <<< "a here-string"',
  ]), [])
})

test('every ssh script in the workflows survives the check after each line', () => {
  assert.ok(sshWorkflows.some(w => w.file === 'deploy.yml'), 'deploy.yml uses the ssh action')
  for (const { file, text } of sshWorkflows) {
    const blocks = scriptBlocks(text)
    assert.ok(blocks.length, `${file}: a script block`)
    for (const block of blocks) {
      assert.ok(block.lines.some(l => l.trim()), `${file} line ${block.line}: the script is not empty`)
      assert.deepEqual(checkProblems(block.lines, block.line), [], `${file}: lines the check would break`)
    }
  }
  const deploy = sshWorkflows.find(w => w.file === 'deploy.yml').text
  assert.match(deploy, /pm2 jlist \| node "\$APP\/scripts\/pm2-all-online\.mjs" \|\| api_failed/)
  const save = /^\s*pm2 save\s*$/m.exec(deploy)
  assert.ok(save && deploy.indexOf('pm2-all-online.mjs') < save.index, 'the workers are checked before pm2 save')
})

test('bash reads every ssh script as the action sends it', (t) => {
  const bash = spawnSync('bash', ['--version'])
  if (bash.error) return t.skip('no bash on this computer')
  for (const { file, text } of sshWorkflows) {
    for (const block of scriptBlocks(text)) {
      const r = spawnSync('bash', ['-n'], { input: withChecks(block.lines), encoding: 'utf8' })
      assert.equal(r.status, 0, `${file} line ${block.line}: bash -n says ${r.stderr}`)
    }
  }
})

test('pm2-all-online.mjs: 0 only when every macaroonie-api worker is online', () => {
  const script = path.join(ROOT, 'scripts/pm2-all-online.mjs')
  const run = (input, args = []) => spawnSync(process.execPath, [script, ...args], { input, encoding: 'utf8' })
  const proc = (id, name, status, restarts = 0) => ({ pm_id: id, name, pm2_env: { status, restart_time: restarts } })

  const online = JSON.stringify([proc(0, 'macaroonie-api', 'online'), proc(1, 'macaroonie-api', 'online', 2), proc(2, 'pm2-logrotate', 'stopped')])
  let r = run(online + '\n')
  assert.equal(r.status, 0, r.stdout)
  assert.match(r.stdout, /^worker 0 online restarts 0$/m)
  assert.match(r.stdout, /^worker 1 online restarts 2$/m)
  assert.doesNotMatch(r.stdout, /logrotate/)

  // A warning before the JSON, as PM2 prints when its daemon is out of date.
  r = run('>>>> In-memory PM2 is out-of-date, do:\n>>>> $ pm2 update\n' + online + '\n')
  assert.equal(r.status, 0, r.stdout)

  r = run(JSON.stringify([proc(0, 'macaroonie-api', 'online'), proc(1, 'macaroonie-api', 'errored', 15)]))
  assert.equal(r.status, 1)
  assert.match(r.stdout, /^worker 1 errored restarts 15$/m)

  r = run(JSON.stringify([proc(0, 'macaroonie-api', 'launching')]))
  assert.equal(r.status, 1, 'a worker still starting is not online')

  r = run('[]')
  assert.equal(r.status, 1)
  assert.match(r.stdout, /no macaroonie-api workers/)

  r = run(JSON.stringify([proc(2, 'pm2-logrotate', 'online')]))
  assert.equal(r.status, 1, 'only other apps: not ours')

  r = run('')
  assert.equal(r.status, 1)
  assert.match(r.stdout, /no list of processes/)

  r = run('[{"name": "macaroonie-api", "pm2_env"')
  assert.equal(r.status, 1, 'cut-off JSON')

  r = run(JSON.stringify([proc(0, 'other-app', 'online')]), ['other-app'])
  assert.equal(r.status, 0, 'another app by name')
})
