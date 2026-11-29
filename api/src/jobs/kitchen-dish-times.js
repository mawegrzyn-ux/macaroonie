// src/jobs/kitchen-dish-times.js
//
// One background job (docs/PARALLEL_WORK.md 3.9): its queue, its row on the
// Platform page's Status (services/platformStatus.js JOBS), and start(),
// which server.js calls once per API process for its worker.
// Gathered from this folder by loadJobs() (jobs/queues.js).

import { Queue, Worker } from 'bullmq'
import { connection, prefix } from './connection.js'

export const name  = 'kitchen-dish-times'
export const label = 'Kitchen dish times filled in'
// It doesn't repeat: one run when the API starts.
export const every = null
// Its place on the Status (lowest first).
export const order = 79
export const queue = new Queue(name, { connection, prefix })

// ── Kitchen dish times for orders kept before ─────────────────
// Once, when the API starts (migration 322; services/kitchenSvc.js
// backfillDishTimes()): every kitchen order kept before its dish times were
// (kds_orders.dish_times_v below DISH_TIMES_V) gets its rows in
// kds_dish_times, from the same rule the sequencer writes them with
// (shared/pos/kitchenTimes.js). Every process adds the run under one job id
// (the rule's version), so the processes starting together add it once; it
// is removed when it ends, so the next start adds it again, and a run that
// finds nothing left does nothing. System mode, a venue at a time under its
// sequencer's lock, every query filtered by the tenant found. Idempotent.

export function start(log) {
  const worker = new Worker(name, async () => {
    const { backfillDishTimes } = await import('../services/kitchenSvc.js')
    const n = await backfillDishTimes(log)
    if (n) log.info({ orders: n }, 'Kitchen dish times filled in')
  }, { connection, prefix })

  worker.on('failed', (job, err) => {
    log.error({ jobId: job?.id, err }, 'Kitchen dish times backfill failed')
  })

  import('../services/kitchenSvc.js')
    .then(({ DISH_TIMES_V }) => queue.add('fill', {}, { jobId: 'fill-v' + DISH_TIMES_V, removeOnComplete: true, removeOnFail: true }))
    .catch(err => log.warn({ err: err?.message }, 'Kitchen dish times backfill not started (Redis?)'))

  return worker
}
