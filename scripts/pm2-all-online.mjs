// scripts/pm2-all-online.mjs
//
// Reads `pm2 jlist` on stdin and exits 0 only when every worker of the app
// (macaroonie-api unless another name is given) is online. The deploy runs it
// after the health check and before `pm2 save`, so a worker that cannot start
// is never saved and brought back that way after a reboot. It prints one line
// per worker: its id, status and restart count.
//
//   pm2 jlist | node scripts/pm2-all-online.mjs [name]
//
// It is a file, not a `node -e '...'` spread over several lines of
// deploy.yml: the deploy's ssh step (appleboy/ssh-action with script_stop)
// adds an exit-code check after every line of its script, and the check
// landed inside the quoted script (19 Dec 2026, the restart batch's first
// deploy). api/test/infra-deploy-script.test.mjs checks the deploy's script
// for that, and this file's answers.

const name = process.argv[2] || 'macaroonie-api'

let text = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', d => { text += d })
process.stdin.on('end', () => {
  // PM2 can print a warning before its JSON: take the last line that is a list.
  const line = text.split('\n').reverse().find(l => /^\[(\{|\])/.test(l.trim()))
  let list = null
  try { list = JSON.parse(line ?? '') } catch { list = null }
  if (!Array.isArray(list)) {
    console.log('pm2 jlist gave no list of processes')
    process.exit(1)
  }
  const workers = list.filter(p => p?.name === name)
  for (const p of workers) {
    console.log('worker', p.pm_id, p.pm2_env?.status ?? 'unknown', 'restarts', p.pm2_env?.restart_time ?? '?')
  }
  if (!workers.length) console.log('no', name, 'workers')
  process.exit(workers.length && workers.every(p => p.pm2_env?.status === 'online') ? 0 : 1)
})
