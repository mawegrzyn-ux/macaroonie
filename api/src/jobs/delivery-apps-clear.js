// src/jobs/delivery-apps-clear.js
//
// One background job (docs/PARALLEL_WORK.md 3.9): its queue, its row on the
// Platform page's Status (services/platformStatus.js JOBS), and start(),
// which server.js calls once per API process for its worker and repeat.
// Gathered from this folder by loadJobs() (jobs/queues.js).

import { Queue, Worker } from 'bullmq'
import { connection, prefix } from './connection.js'

export const name  = 'delivery-apps-clear'
export const label = 'Delivery app clean-up'
// How often it repeats (ms); null for a queue that runs only when a job is added.
export const every = 6 * 3_600_000
// Its place on the Status (lowest first).
export const order = 55
export const queue = new Queue(name, { connection, prefix })

// What another tool sent of Deliveroo and Just Eat (migration 448): people's
// names out after 30 days, the push itself after a year. Orders stay.
// Also reads the reviews and invoices of reports nobody has read them from yet.

export function start(log) {
  const worker = new Worker(name, async () => {
    const { clearOldPushes, readWaitingExtras } = await import('../services/deliveryAppsSvc.js')
    // Before the names go: a review's first name is in the report.
    const x = await readWaitingExtras({ log })
    if (x.read) log.info(x, 'Reviews and invoices of delivery app reports read')
    const r = await clearOldPushes()
    if (r.cleared || r.deleted) log.info(r, 'Old delivery app reports cleared')
  }, { connection, prefix })

  worker.on('failed', (job, err) => {
    log.error({ jobId: job?.id, err }, 'Delivery app clean-up failed')
  })

  queue.add('clear', {}, {
    repeat: { every },
    removeOnComplete: true,
    removeOnFail: 20,
  }).catch(err => log.warn({ err: err?.message }, 'Delivery app clean-up not scheduled (Redis?)'))

  return worker
}
