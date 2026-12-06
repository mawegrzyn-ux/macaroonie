// src/jobs/remote-sessions.js
//
// One background job (docs/PARALLEL_WORK.md 3.9): its queue, its row on the
// Platform page's Status (services/platformStatus.js JOBS), and start(),
// which server.js calls once per API process for its worker and repeat.
// Gathered from this folder by loadJobs() (jobs/queues.js).

import { Queue, Worker } from 'bullmq'
import { connection, prefix } from './connection.js'

export const name  = 'remote-sessions'
export const label = 'Remote access sessions sweep'
// How often it repeats (ms).
export const every = 60_000
// Its place on the Status (lowest first).
export const order = 12
export const queue = new Queue(name, { connection, prefix })

// ── Remote access sessions whose viewer went (migration 239) ──
// A session belongs to the API process holding its viewer's link, which
// writes seen_at while it is open. When that process stops, nobody ends the
// session: this marks sessions not seen for STALE_SECS as ended, reason lost
// (services/remoteSvc.js endStaleSessions(), system mode, one UPDATE over
// every tenant's open sessions), so the record and the device list stop
// showing it as open, and tells each device through the relay
// (stopSession(): its link may be on any process, through Redis).

export function start(log) {
  const worker = new Worker(name, async () => {
    const { endStaleSessions } = await import('../services/remoteSvc.js')
    const { stopSession } = await import('../services/remoteRelay.js')
    const ended = await endStaleSessions()
    for (const s of ended) stopSession(s.id, s.agent_id, 'lost')
    if (ended.length) log.info({ ended: ended.length }, 'Remote sessions ended (viewer gone)')
  }, { connection, prefix })

  worker.on('failed', (job, err) => {
    log.warn({ jobId: job?.id, err }, 'Remote session sweep failed')
  })

  queue.add('sweep', {}, { repeat: { every }, removeOnComplete: true })
    .catch(err => log.warn({ err: err?.message }, 'Remote session sweep not started (Redis?)'))

  return worker
}
