// The API under PM2 on the server (docs/claude/areas/infra.md, outstanding 283).
// The deploy applies this file with `pm2 reload ecosystem.config.cjs`
// (.github/workflows/deploy.yml): reloading by file name merges every value
// below into the running app before its workers are replaced, one at a time.
// `pm2 reload macaroonie-api` (by name) or `pm2 restart` keeps the values the
// app had before, so a change here would never reach the server.
//
// Every path is absolute (from this file's folder). PM2 forks a cluster
// worker from its daemon, whose folder is wherever the pm2 command that
// started it ran (/ at boot, from systemd's `pm2 resurrect`), and Node reads
// a relative --import against that before the worker moves to `cwd`: a
// relative path crash-looped every worker (review of outstanding 283).
const path = require('path')
const here = (...p) => path.join(__dirname, ...p)

module.exports = {
  apps: [{
    name:               'macaroonie-api',
    script:             here('api/src/server.js'),
    cwd:                __dirname,
    instances:          'max',
    exec_mode:          'cluster',
    watch:              false,
    // V8's own heap limit is about 2 GB on any box from 4 GB up, and it lets
    // old space reach about 330 MB before its first full collection, so a
    // worker passed 512 MB on uncollected garbage alone at a busy evening's
    // pace (the simulator, 18 Dec 2026). The cap makes it collect sooner and
    // bounds each worker on a server with no swap. 768 MB (a heap limit of
    // 816 MB) because a request that needs more than the limit leaves is not
    // reloaded but aborted by V8 at once (shutdown() never runs): reading the
    // largest spreadsheets the imports take needs about 300 MB (GloriaFood,
    // 16 MB) and 420 MB (the legacy H&S workbook, 25 MB) over a busy
    // worker's 137 MB, which 320 failed and 512 left 3 MB of (19 Dec 2026).
    interpreter_args:   '--max-old-space-size=768 --import ' + here('api/src/preload.js'),
    // A backstop above what the cap allows (the heap plus about 170 MB
    // outside it): a worker past it holds memory outside the heap.
    max_memory_restart: '1000M',
    // A reload (each deploy, and a worker over max_memory_restart) starts the
    // new worker and stops the old one only once the new one says
    // process.send('ready') (server.js, once it listens), or listen_timeout
    // later. The old one gets SIGINT, then SIGKILL kill_timeout later;
    // server.js's shutdown() ends inside 8 s.
    wait_ready:         true,
    listen_timeout:     20000,
    kill_timeout:       12000,
    env_file: here('api/.env'),
    env: {
      NODE_ENV: 'production',
      PORT:     3000,
    },
    error_file:      here('logs/api-error.log'),
    out_file:        here('logs/api-out.log'),
    merge_logs:      true,
    log_date_format: 'YYYY-MM-DD HH:mm:ss',
    exp_backoff_restart_delay: 100,
  }]
}
