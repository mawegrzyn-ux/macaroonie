// src/jobs/kitchen-prep-times.js
//
// One background job (docs/PARALLEL_WORK.md 3.9): its queue, its row on the
// Platform page's Status (services/platformStatus.js JOBS), and start(),
// which server.js calls once per API process for its worker and repeat.
// Gathered from this folder by loadJobs() (jobs/queues.js).

import { Queue, Worker } from 'bullmq'
import { connection, prefix } from './connection.js'

export const name  = 'kitchen-prep-times'
export const label = 'Kitchen prep times learned'
// How often it repeats (ms): once a day, at midnight UTC (BullMQ repeats on
// whole multiples of `every`), when kitchens are quiet.
export const every = 86_400_000
// Its place on the Status (lowest first).
export const order = 80
export const queue = new Queue(name, { connection, prefix })

// ── Learned prep times ────────────────────────────────────────
// Every night (migration 323; services/kitchenSvc.js learnAllPrepTimes()):
// each venue with kitchen dish times lately gets its learned prep times again
// (kds_prep_times): for each prep station and dish, the median of the dish's
// own times there over the last 28 trading days and how many dishes it is
// from; a Finish together Sleeper uses one from 10 dishes, unless a person set
// a time. Store tech's Learn now does one venue on demand (learnPrepTimes()).
// Each venue in its own transaction as its tenant, every query filtered by
// it. Idempotent; a dish already held keeps its hold (item.holds).

export function start(log) {
  const worker = new Worker(name, async () => {
    const { learnAllPrepTimes } = await import('../services/kitchenSvc.js')
    const r = await learnAllPrepTimes(log)
    if (r.venues) log.info(r, 'Kitchen prep times learned')
  }, { connection, prefix })

  worker.on('failed', (job, err) => {
    log.error({ jobId: job?.id, err }, 'Kitchen prep times job failed')
  })

  queue.add('learn', {}, {
    repeat: { every },
    removeOnComplete: true,
    removeOnFail: 20,
  }).catch(err => log.warn({ err: err?.message }, 'Kitchen prep times not scheduled (Redis?)'))

  return worker
}
