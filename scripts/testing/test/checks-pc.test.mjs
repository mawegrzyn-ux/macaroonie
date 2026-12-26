// The checks on a computer of our own (docs/CHECKS_PC.md): the setup script's
// look at the computer, and what the workflows may send there.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const SETUP = path.join(ROOT, 'scripts/checks-pc/setup.sh')
const FLOWS = path.join(ROOT, '.github/workflows')

/** The script's --check on a stand-in computer: GitHub's answer, processor threads, GB of memory and disk. */
function look({ code = '404', threads = 8, gb = 16, disk = 200, os_id = 'ubuntu', env = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'checks-pc-'))
  const put = (name, body) => fs.writeFileSync(path.join(dir, name), '#!/bin/bash\n' + body + '\n', { mode: 0o755 })
  put('curl', `echo -n ${code}`)
  put('nproc', `echo ${threads}`)
  put('uname', 'echo x86_64')
  put('pm2', 'echo "[]"')
  put('df', `printf 'Avail\\n${disk}G\\n'`)
  put('getconf', `[ "$1" = PAGE_SIZE ] && echo 4096 || echo ${gb * 262144}`)
  fs.writeFileSync(path.join(dir, 'os-release'), `ID=${os_id}\nVERSION_ID="24.04"\n`)
  const r = spawnSync('bash', [SETUP, '--check'], {
    encoding: 'utf8', env: { ...process.env, ...env, PATH: dir + ':' + process.env.PATH, OS_RELEASE_FILE: path.join(dir, 'os-release') },
  })
  fs.rmSync(dir, { recursive: true, force: true })
  return { status: r.status, out: r.stdout, err: r.stderr }
}
const jobs = r => Number(/Test jobs at once: (\d+)/.exec(r.out)?.[1])

test('it goes on only when GitHub says the repository is private', () => {
  const good = look()
  assert.equal(good.status, 0, good.err)
  assert.match(good.out, /private: good/)
  const open = look({ code: '200' })
  assert.equal(open.status, 1)
  assert.match(open.err, /still public/)
  for (const code of ['403', '000', '500']) {
    const r = look({ code })
    assert.equal(r.status, 1, code)
    assert.match(r.err, /didn't say/)
  }
})

test('as many jobs at once as the computer can take, five at most', () => {
  assert.equal(jobs(look({ threads: 2, gb: 8 })), 1)
  assert.equal(jobs(look({ threads: 4, gb: 16 })), 2)
  assert.equal(jobs(look({ threads: 8, gb: 16 })), 5)
  assert.equal(jobs(look({ threads: 32, gb: 64 })), 5)
  assert.equal(jobs(look({ threads: 8, gb: 4 })), 2, 'memory limits it too')
  assert.equal(jobs(look({ env: { RUNNERS: '3' } })), 3)
  assert.match(look({ env: { RUNNERS: 'many' } }).err, /must be a number/)
})

test('a computer that is not fit is refused, with the reason', () => {
  assert.match(look({ os_id: 'debian' }).err, /needs Ubuntu/)
  assert.match(look({ gb: 2 }).err, /2 GB of memory/)
  assert.match(look({ disk: 12 }).err, /12 GB of disk/)
})

test('only the API tests can go to our own computer, with no secret, and never while the repository is public', () => {
  const uses = []
  for (const file of fs.readdirSync(FLOWS)) {
    const text = fs.readFileSync(path.join(FLOWS, file), 'utf8').replace(/^\s*#.*$/gm, '')
    for (const line of text.split('\n').filter(l => /^\s*runs-on:/.test(l))) {
      if (/runs-on:\s*(ubuntu|windows)-[\w.]+\s*$/.test(line)) continue
      uses.push(file + ': ' + line.trim())
    }
  }
  assert.deepEqual(uses, ["ci.yml: runs-on: ${{ github.event.repository.private && vars.CHECKS_RUNNER || 'ubuntu-latest' }}"])
  const ci = fs.readFileSync(path.join(FLOWS, 'ci.yml'), 'utf8')
  const job = ci.slice(ci.indexOf('\n  api-tests:\n'), ci.indexOf('\n  areas:\n'))
  assert.match(job, /CHECKS_RUNNER/)
  assert.doesNotMatch(job, /secrets\./)
  assert.match(job, /permissions:\n\s+contents: read\n/)
  // Several of these jobs share the computer: no fixed port, no shared folder.
  assert.doesNotMatch(job, /'\d+:\d+'|\/tmp\/|localhost:\d/)
})
