// src/jobs/online-catch-up.js
//
// One background job (docs/PARALLEL_WORK.md 3.9): its queue, its row on the
// Platform page's Status (services/platformStatus.js JOBS), and start(),
// which server.js calls once per API process for its worker and repeat.
// Gathered from this folder by loadJobs() (jobs/queues.js).

import { Queue, Worker } from 'bullmq'
import { connection, prefix } from './connection.js'

export const name  = 'online-catch-up'
export const label = 'Online orders catch-up'
// How often it repeats (ms).
export const every = 60_000
// Its place on the Status (lowest first): after the holds sweep.
export const order = 11
export const queue = new Queue(name, { connection, prefix })

// ── Online orders catch-up ───────────────────────────────────
// Every minute (services/orderSvc.js catchUpOnlineOrders(), migration 366's
// indexes): the steps after an online order's commit that a killed worker
// left undone (a memory restart, a deploy) are done again. An accepted order
// with no kitchen ticket goes to the kitchen; an order the kitchen finished
// or handed over moves to ready or collected (a kitchen bump sent again is a
// duplicate and moves nothing); a confirmation or ready email that email_log
// doesn't have is queued. Across tenants (system mode to find the orders),
// each order's steps as its tenant. Every step is safe to run twice.

export function start(log) {
  const worker = new Worker(name, async () => {
    const { catchUpOnlineOrders } = await import('../services/orderSvc.js')
    const r = await catchUpOnlineOrders({ log })
    if (r.kitchen || r.moved || r.emails) log.info(r, 'Online orders caught up')
  }, { connection, prefix })

  worker.on('failed', (job, err) => {
    log.error({ jobId: job?.id, err }, 'Online orders catch-up failed')
  })

  queue.add('minute', {}, {
    repeat: { every },
    removeOnComplete: true,
    removeOnFail: 20,
  }).catch(err => log.warn({ err: err?.message }, 'Online orders catch-up not scheduled (Redis?)'))

  return worker
}
