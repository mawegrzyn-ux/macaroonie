// src/server.js  (replace existing)
// Adds: WS server attachment after HTTP listen.

import { buildApp, closeHttp, drainHttp }               from './app.js'
import { sql, systemSql, reportSql }         from './config/db.js'
import { env }                               from './config/env.js'
import { attachWss, closeWss }               from './config/ws.js'
import { loadJobs }                          from './jobs/queues.js'
import { checkVault, sealStoredSecrets }     from './services/vault.js'
import { startProcessBeat, watchWorker }     from './services/platformStatus.js'
import { startPlatformAlerts }               from './services/platformAlerts.js'

// Stored integration keys are sealed with SECRETS_KEY (migration 179): in
// production the API doesn't start without a valid one.
try {
  checkVault()
} catch (err) {
  console.error('✗ ' + err.message + '. The deploy adds it to api/.env (scripts/ensure-secrets-key.sh).')
  process.exit(1)
}

const app = await buildApp()

// ── Background workers ───────────────────────────────────────
// One file per job in src/jobs (loadJobs(), jobs/queues.js): each starts its
// worker and, for a repeating job, its repeat. `app` is for the jobs that run
// routes (task notices).
const workers = (await loadJobs()).map(job => [job.name, job.start(app.log, { app })])
// When each background job last finished or failed, for the Platform page's Status.
for (const [name, w] of workers) watchWorker(name, w)
let stopBeat = null
let stopAlerts = null

// ── Graceful shutdown ────────────────────────────────────────
// PM2 stops a worker with SIGINT and kills it kill_timeout later
// (ecosystem.config.cjs): the old worker of a reload (every deploy, and a
// worker over max_memory_restart), and on pm2 stop. For a second it only
// answers with Connection: close, so nginx lets go of its connections here
// (drainHttp() in app.js). Then sockets are told 1012, so devices reconnect at once to the other worker and the server's
// close isn't held open by them (it was, until the kill, before 18 Dec 2026:
// outstanding 283). Then the server finishes the requests it has (a kept-alive
// connection is closed soon after its last answer: closeHttp() in app.js) and
// the jobs theirs, side by side, and the pools end. SHUTDOWN_MS bounds the whole stop,
// well inside kill_timeout: whatever still runs then is cut, as a kill would,
// and the exit code says so (1).
const SHUTDOWN_MS = 8_000
let stopping = false
const shutdown = async (signal) => {
  if (stopping) return
  stopping = true
  const began = Date.now()
  app.log.info({ signal }, 'Shutting down')
  setTimeout(() => {
    app.log.warn({ ms: SHUTDOWN_MS }, 'Shutdown ran out of time: stopping with work unfinished')
    process.exit(1)
  }, SHUTDOWN_MS).unref()
  stopBeat?.()
  stopAlerts?.()
  const jobs = workers.map(([, w]) => w.close())
  await drainHttp(app)
  await Promise.allSettled([closeWss(), closeHttp(app), ...jobs])
  await Promise.allSettled([sql.end({ timeout: 2 }), systemSql.end({ timeout: 2 }), reportSql.end({ timeout: 2 })])
  app.log.info({ ms: Date.now() - began }, 'Shut down')
  process.exit(0)
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT',  () => shutdown('SIGINT'))

// ── Start ────────────────────────────────────────────────────
try {
  // HOST (config/env.js): every interface unless set; 127.0.0.1 for this
  // computer only, as the simulator's launchers start their APIs.
  await app.listen({ port: env.PORT, host: env.HOST })
  app.log.info(`API listening on ${env.HOST} port ${env.PORT}`)
  stopBeat = startProcessBeat(app.log)
  // Emails platform admins when the platform turns red (one process of the cluster).
  stopAlerts = startPlatformAlerts(app.log)

  // Attach WS server to the same HTTP server (staff sockets are checked
  // by middleware/auth.js's verifyAccessToken, as the API's requests are)
  attachWss(app.server)
  app.log.info('WebSocket server attached at /ws')
  // PM2's wait_ready (ecosystem.config.cjs): a reload stops the old worker
  // only once its new one says this, so there is always one listening. No
  // IPC channel outside PM2 (dev, tests, the simulator): nothing to tell.
  process.send?.('ready')

  // Menus made before menu publishing get their first release (migration 165).
  const { backfillFirstReleases } = await import('./services/menuReleases.js')
  backfillFirstReleases(app.log).catch(err => app.log.warn({ err }, 'First menu releases failed'))
  // Checks stored before the report builder get the breakdowns reports read
  // (migration 243). Not awaited: the till works without them.
  const { backfillCheckProjections } = await import('./services/posSvc.js')
  backfillCheckProjections(app.log).catch(err => app.log.warn({ err }, 'Till check breakdowns failed'))
  // Supplier orders sent before migration 247 are judged on time or late.
  const { backfillSentLate } = await import('./services/purchasingSvc.js')
  backfillSentLate(app.log).catch(err => app.log.warn({ err }, 'Judging supplier orders sent late failed'))

  // Keys saved before migration 179 are sealed now.
  sealStoredSecrets()
    .then(n => { if (n) app.log.info(`Sealed ${n} stored integration key(s)`) })
    .catch(err => app.log.warn({ err }, 'Sealing stored keys failed'))

} catch (err) {
  app.log.error(err)
  process.exit(1)
}
