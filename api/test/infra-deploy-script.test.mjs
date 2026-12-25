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
// which took that script's place.
//
// The last tests run deploy.yml's whole script, as the action sends it, in
// folders of their own: a small repository stands in for ours, and npm, node,
// pm2, sudo and curl are stand-ins that write down what the server looks like
// when each is called. They hold the order (outstanding 771): the builds in
// a folder of their own with everything live untouched, then the code, the
// database, the builds in place and the reload. No database is used.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs, { readFileSync, readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import os from 'node:os'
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
 * or after a pipe, && or || that waits for the next line; or where it would
 * read the exit code of a command that was allowed to fail: straight after an
 * `else`, or after the line that opens a function called behind a ||. A small
 * reader of shell quoting, enough for these scripts; bash -n below is the
 * second check.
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
    if (/^else$|\(\)\s*\{$/.test(code)) problems.push(`${where} (its first command belongs on this line: the check would read the failure before it)`)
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
  // Found on 23 Dec 2026: a failed health check ended the deploy before its log was shown.
  assert.match(checkProblems(['failed() {', 'echo "$1"', '}', 'false || failed "x"']).join(), /first command belongs on this line/)
  assert.match(checkProblems(['if sudo -n true; then', 'echo a', 'else', 'echo b', 'fi']).join(), /first command belongs on this line/)
  // Safe shapes the deploy uses.
  assert.deepEqual(checkProblems([
    'set -euo pipefail',
    'sudo -n bash $APP/scripts/ensure-swap.sh \\',
    '  || echo "WARN: swap check failed (the server runs without swap)"',
    'api_failed() { echo "✗ $1"',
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

test('one deploy at a time: a second waits, and none is cut off', () => {
  const deploy = sshWorkflows.find(w => w.file === 'deploy.yml').text
  // At the top level of the file: the whole workflow, whatever its jobs.
  assert.match(deploy, /^concurrency:\n {2}group: deploy\n {2}cancel-in-progress: false\n/m)
})

// What a stand-in writes down each time it is called: its name, its folder
// (app or next), its arguments, the commit of the code in place and which
// build of the office is live.
const STAND_IN = `#!/bin/bash
at() { cat "$1" 2>/dev/null || echo none; }
where="\${PWD#$SERVER/}"
[ -z "\${DEPLOY_READ_TOKEN:-}\${GIT_CONFIG_VALUE_0:-}" ] || echo "$(basename "$0") $*" >> $SERVER/saw-the-token
echo "$(basename "$0") $where $* | code=$(at $SERVER/app/version) office=$(at $SERVER/app/admin/dist/index.html) till=$(at $SERVER/app/pos/dist/index.html)" >> $SERVER/calls
`
const STAND_INS = {
  // A build makes both folders, named after the code and the settings it had.
  npm: `
if [ "$*" = "run build" ]; then
  if [ "$FAIL" = "build $where" ]; then echo "the build broke"; exit 1; fi
  mkdir -p dist/assets dist-demo
  echo "$(cat ../version)$(cat .env 2>/dev/null)" > dist/index.html
  cp dist/index.html dist-demo/index.html
  echo x > "dist/assets/only-$(cat ../version).js"
else
  mkdir -p node_modules
fi
`,
  node: `
if [ "$1" = "scripts/migrate.js" ]; then
  [ "$DATABASE_URL" = "from-the-env-file" ] || { echo "no api/.env"; exit 1; }
  if [ "$FAIL" = "migrate" ]; then echo "the migration broke"; exit 1; fi
fi
`,
  pm2: `
if [ "$1" = "logs" ]; then echo "why the API stopped"; fi
`,
  sudo: `
[ "$FAIL" != "sudo" ]
`,
  curl: `
[ "$FAIL" != "health" ]
`,
  sleep: '',
}

/** A server in a folder: a repository to fetch from and the app checked out from it, as setup.sh leaves it. */
function makeServer(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maca-deploy-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const at = (...p) => path.join(dir, ...p)
  const write = (file, text, mode) => {
    fs.mkdirSync(path.dirname(at(file)), { recursive: true })
    fs.writeFileSync(at(file), text, mode ? { mode } : undefined)
  }
  const read = file => { try { return fs.readFileSync(at(file), 'utf8').trim() } catch { return null } }
  const env = {
    PATH: at('bin') + ':' + process.env.PATH, HOME: at('home'), SERVER: dir,
    GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null',
    GIT_AUTHOR_NAME: 'x', GIT_AUTHOR_EMAIL: 'x@example.com', GIT_COMMITTER_NAME: 'x', GIT_COMMITTER_EMAIL: 'x@example.com',
  }
  const git = (...args) => {
    const r = spawnSync('git', args, { cwd: dir, env, encoding: 'utf8' })
    assert.equal(r.status, 0, 'git ' + args.join(' ') + ': ' + r.stderr)
    return r.stdout.trim()
  }
  fs.mkdirSync(at('home'))
  for (const [name, body] of Object.entries(STAND_INS)) write('bin/' + name, STAND_IN + body, 0o755)

  git('init', '-q', '-b', 'main', 'origin')
  write('origin/.gitignore', fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8'))
  for (const f of ['api/package.json', 'admin/package.json', 'pos/package.json', 'admin/.env.example']) write('origin/' + f, '{}\n')
  for (const f of ['ensure-secrets-key.sh', 'ensure-swap.sh']) write('origin/scripts/' + f, 'true\n')
  const release = version => {
    write('origin/version', version + '\n')
    git('-C', 'origin', 'add', '-A')
    git('-C', 'origin', 'commit', '-q', '-m', version)
  }
  release('v1')
  git('clone', '-q', at('origin'), 'app')
  // What only the server has, and the first version built in place.
  write('app/api/.env', 'DATABASE_URL=from-the-env-file\n')
  write('app/admin/.env', '+settings\n')
  write('app/uploads/photo.jpg', 'a photo')
  write('app/admin/node_modules/pinned/package.json', '{"version":"1.0.0"}')
  for (const a of ['admin', 'pos']) for (const d of ['dist', 'dist-demo']) write(`app/${a}/${d}/index.html`, 'v1\n')
  write('app/admin/dist/assets/only-v1.js', 'x')

  const [block] = scriptBlocks(sshWorkflows.find(w => w.file === 'deploy.yml').text)
  const script = withChecks(block.lines).replaceAll('/home/ubuntu/', dir + '/')
  assert.doesNotMatch(script, /\/home\/ubuntu/)
  const deploy = (fail = '', token = 'a-read-token') => {
    fs.rmSync(at('calls'), { force: true })
    const r = spawnSync('bash', ['-c', script], { cwd: at('home'), env: { ...env, FAIL: fail, ...(token == null ? {} : { DEPLOY_READ_TOKEN: token }) }, encoding: 'utf8' })
    return { status: r.status, out: r.stdout + r.stderr, calls: (read('calls') || '').split('\n').filter(l => !/^(sudo|curl|sleep) /.test(l)) }
  }
  return { at, read, write, git, release, deploy, exists: f => fs.existsSync(at(f)) }
}
const noBash = () => !!spawnSync('bash', ['--version']).error || !!spawnSync('git', ['--version']).error

test('a deploy builds beside the live app, then changes the code, the database, the apps and the API, in that order', (t) => {
  if (noBash()) return t.skip('no bash or git on this computer')
  const s = makeServer(t)
  s.release('v2')
  let r = s.deploy()
  assert.equal(r.status, 0, r.out)
  const live = (code, office, till = office) => `| code=${code} office=${office} till=${till}`
  assert.deepEqual(r.calls, [
    // The slow part: everything live is still the first version.
    'npm app-next/admin install --silent ' + live('v1', 'v1'),
    'npm app-next/admin run build ' + live('v1', 'v1'),
    'npm app-next/pos install --silent ' + live('v1', 'v1'),
    'npm app-next/pos run build ' + live('v1', 'v1'),
    // Then, one after the other: code, database, apps, API.
    'npm app/api install --production --silent ' + live('v2', 'v1'),
    'node app/api scripts/migrate.js ' + live('v2', 'v1'),
    'pm2 app reload ecosystem.config.cjs ' + live('v2', 'v2+settings', 'v2'),
    ...r.calls.slice(7),
  ])
  assert.deepEqual(r.calls.slice(7).map(c => c.split(' |')[0]).sort(), [
    `node app ${s.at('app/scripts/pm2-all-online.mjs')}`, 'pm2 app jlist', 'pm2 app ls', 'pm2 app save',
  ])
  assert.ok(r.calls.findIndex(c => /^pm2 app save/.test(c)) > r.calls.findIndex(c => /pm2-all-online/.test(c)), 'saved after the check')
  for (const f of ['admin/dist-demo', 'pos/dist', 'pos/dist-demo']) assert.match(s.read(`app/${f}/index.html`), /^v2/, f)
  assert.ok(!s.exists('app/admin/dist/assets/only-v1.js'), 'nothing of the old build is left in the new one')
  // What only the server has is still there; the packages moved with the builds.
  assert.equal(s.read('app/api/.env'), 'DATABASE_URL=from-the-env-file')
  assert.equal(s.read('app/admin/.env'), '+settings')
  assert.equal(s.read('app/uploads/photo.jpg'), 'a photo')
  assert.ok(s.exists('app-next/admin/node_modules/pinned/package.json'))
  assert.equal(s.git('-C', 'app', 'status', '--porcelain'), '?? uploads/')
  assert.equal(s.git('-C', 'app', 'rev-parse', '--abbrev-ref', 'HEAD'), 'main')

  // The next one uses the same folder, and an edit made on the server goes.
  s.release('v3')
  s.write('app/version', 'edited by hand\n')
  s.write('app/admin/.env', '+changed\n')
  s.write('app-next/admin/.env.local', 'taken off the live folder since')
  r = s.deploy()
  assert.equal(r.status, 0, r.out)
  assert.equal(s.read('app/version'), 'v3')
  assert.equal(s.read('app/admin/dist/index.html'), 'v3+changed', 'built with the settings the server has now')
  assert.ok(!s.exists('app/admin/dist/assets/only-v2.js'))
  assert.ok(!s.exists('app-next/admin/.env.local'), 'no settings but the live folder\'s')
  assert.ok(s.exists('app-next/admin/node_modules/pinned/package.json'), 'the packages stay')

  // The same commit again (a run started by hand).
  r = s.deploy()
  assert.equal(r.status, 0, r.out)
  assert.equal(s.read('app/admin/dist/index.html'), 'v3+changed')

  // A server without passwordless sudo: the parts that need it are skipped.
  r = s.deploy('sudo')
  assert.equal(r.status, 0, r.out)
  assert.match(r.out, /skipped the swap check[\s\S]*skipped nginx patches[\s\S]*API healthy/)

  // A second settings file is used too, and none is needed.
  s.write('app/admin/.env.production', 'x')
  r = s.deploy()
  assert.equal(r.status, 0, r.out)
  assert.ok(s.exists('app-next/admin/.env.production'))
  fs.rmSync(s.at('app/admin/.env.production'))
  fs.rmSync(s.at('app/admin/.env.example'))
  r = s.deploy()
  assert.equal(r.status, 0, r.out)
  assert.ok(s.exists('app/admin/.env.example'), 'back with the code')

  // Git was killed in the build folder and left its lock: made again.
  s.write('app/.git/worktrees/app-next/index.lock', '')
  r = s.deploy()
  assert.equal(r.status, 0, r.out)
  assert.ok(!s.exists('app/.git/worktrees/app-next/index.lock'))

  // The build folder lost its link to the repository: made again.
  fs.rmSync(s.at('app/.git/worktrees'), { recursive: true })
  s.release('v4')
  r = s.deploy()
  assert.equal(r.status, 0, r.out)
  assert.equal(s.read('app/pos/dist/index.html'), 'v4')

  // The build folder was deleted, and one of the apps was never built (a new
  // server: setup.sh builds the office only).
  fs.rmSync(s.at('app-next'), { recursive: true })
  fs.rmSync(s.at('app/pos/dist-demo'), { recursive: true })
  s.release('v5')
  r = s.deploy()
  assert.equal(r.status, 0, r.out)
  assert.equal(s.read('app/pos/dist-demo/index.html'), 'v5')
})

test('the fetch signs in to github.com with the job\'s own token, and nothing else ever sees it', (t) => {
  if (noBash()) return t.skip('no bash or git on this computer')
  // The workflow hands over GitHub's token for the job, which may only read.
  const { text } = sshWorkflows.find(w => w.file === 'deploy.yml')
  assert.match(text, /^permissions:\n {2}contents: read\n\S*\n?/m)
  assert.doesNotMatch(text, /: *write\b/)
  assert.match(text, /^ {10}DEPLOY_READ_TOKEN: \$\{\{ github\.token \}\}$/m)
  assert.match(text, /^ {10}envs: DEPLOY_READ_TOKEN$/m)

  // git itself, writing down what it was called with and the header it would send.
  const s = makeServer(t)
  const real = spawnSync('bash', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim()
  s.write('bin/git', `#!/bin/bash
echo "$*" >> $SERVER/git-calls
case " $* " in *" fetch "*)
  for host in github.com example.com; do echo "$host $(${real} config --get-urlmatch http.extraheader https://$host/mawegrzyn-ux/Macaroonie)" >> $SERVER/headers; done ;;
*) [ -z "\${DEPLOY_READ_TOKEN:-}\${GIT_CONFIG_VALUE_0:-}" ] || echo "git $*" >> $SERVER/saw-the-token ;;
esac
exec ${real} "$@"
`, 0o755)
  s.release('v2')
  const token = 'ghs_' + 'x1Y2'.repeat(60)
  let r = s.deploy('', token)
  assert.equal(r.status, 0, r.out)
  assert.equal(s.read('app/version'), 'v2')
  const basic = Buffer.from('x-access-token:' + token).toString('base64')
  assert.deepEqual(s.read('headers').split('\n').map(l => l.trim()), ['github.com Authorization: Basic ' + basic, 'example.com'], 'for github.com, and nowhere else')
  assert.equal(s.read('saw-the-token'), null, 'only the fetch: no install script, build, migration or API')
  // Nothing of it in what the deploy prints, in git's command lines or in a file it leaves.
  for (const [what, held] of [['the log', r.out], ['a command line', s.read('git-calls') + r.calls.join('\n')], ['git\'s settings', s.read('app/.git/config')]]) {
    assert.ok(!held.includes(token) && !held.includes(basic), what)
  }
  const left = spawnSync('grep', ['-rlF', '-e', token, '-e', basic, s.at('app'), s.at('app-next'), s.at('home')], { encoding: 'utf8' })
  assert.equal(left.stdout, '')

  // Without it the deploy stops before anything changes.
  s.release('v3')
  r = s.deploy('', null)
  assert.notEqual(r.status, 0)
  assert.match(r.out, /DEPLOY_READ_TOKEN/)
  assert.equal(s.read('app/version'), 'v2')
  assert.deepEqual(r.calls.filter(Boolean), [])
})

test('a deploy that fails leaves the live office, the till apps and the running API as they were', (t) => {
  if (noBash()) return t.skip('no bash or git on this computer')
  const s = makeServer(t)
  const reached = r => r.calls.map(c => c.split(' |')[0])
  s.release('v2')

  // Either build: the code, the database, the apps and the API untouched.
  for (const app of ['admin', 'pos']) {
    const r = s.deploy('build app-next/' + app)
    assert.notEqual(r.status, 0)
    assert.match(r.out, /the build broke/)
    assert.equal(reached(r).at(-1), `npm app-next/${app} run build`, 'nothing runs after it')
    assert.equal(s.read('app/version'), 'v1')
    assert.equal(s.read('app/admin/dist/index.html'), 'v1')
    assert.equal(s.read('app/pos/dist/index.html'), 'v1')
  }

  // A migration: the office and the till apps stay, and the API isn't
  // reloaded. The new code is on disk by then: the migrations are part of it.
  let r = s.deploy('migrate')
  assert.notEqual(r.status, 0)
  assert.equal(reached(r).at(-1), 'node app/api scripts/migrate.js')
  assert.equal(s.read('app/version'), 'v2')
  assert.equal(s.read('app/admin/dist/index.html'), 'v1')
  assert.equal(s.read('app/pos/dist/index.html'), 'v1')

  // The office's settings are missing: no office is built without them.
  fs.renameSync(s.at('app/admin/.env'), s.at('kept'))
  r = s.deploy()
  assert.notEqual(r.status, 0)
  assert.deepEqual(r.calls.filter(Boolean), [])

  fs.renameSync(s.at('kept'), s.at('app/admin/.env'))

  // The API doesn't answer after the reload: its log is shown, nothing is saved.
  r = s.deploy('health')
  assert.notEqual(r.status, 0)
  assert.match(r.out, /health check failed[\s\S]*why the API stopped/)
  assert.ok(!reached(r).includes('pm2 app save'))

  // The next good one goes through.
  r = s.deploy()
  assert.equal(r.status, 0, r.out)
  assert.equal(s.read('app/admin/dist/index.html'), 'v2+settings')
  assert.equal(s.read('app/pos/dist/index.html'), 'v2')
})
