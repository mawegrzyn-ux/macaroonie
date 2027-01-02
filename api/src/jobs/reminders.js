// src/jobs/reminders.js
//
// One background job (docs/PARALLEL_WORK.md 3.9): its queue, its row on the
// Platform page's Status (services/platformStatus.js JOBS), and start(),
// which server.js calls once per API process for its worker and repeat.
// Gathered from this folder by loadJobs() (jobs/queues.js).

import { Queue, Worker } from 'bullmq'
import { connection, prefix } from './connection.js'

export const name  = 'reminders'
export const label = 'Reminders'
// How often it repeats (ms); null for a queue that runs only when a job is added.
export const every = 60_000
// Its place on the Status (lowest first).
export const order = 62
export const queue = new Queue(name, { connection, prefix })

// ── Reminders ─────────────────────────────────────────────────
// Every minute (migration 453, services/reminders.js): each person's own
// reminders whose moment has come, sent to that person's own devices. Each is
// claimed before it is sent, so overlapping runs or several API processes
// never send one twice.

export function start(log) {
  const worker = new Worker(name, async () => {
    const { sweepReminders } = await import('../services/reminders.js')
    const r = await sweepReminders(log)
    if (r.off) log.info(r, 'Reminders went off')
  }, { connection, prefix })

  worker.on('failed', (job, err) => {
    log.error({ jobId: job?.id, err }, 'Reminders job failed')
  })

  queue.add('sweep', {}, {
    repeat: { every },
    removeOnComplete: true,
    removeOnFail: 20,
  }).catch(err => log.warn({ err: err?.message }, 'Reminders not scheduled (Redis?)'))

  return worker
}
