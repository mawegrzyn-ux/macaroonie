// src/jobs/receipt-pictures.js
//
// One background job (docs/PARALLEL_WORK.md 3.9): its queue, its row on the
// Platform page's Status (services/platformStatus.js JOBS), and start(),
// which server.js calls once per API process for its worker and repeat.
// Gathered from this folder by loadJobs() (jobs/queues.js).

import { Queue, Worker } from 'bullmq'
import { connection, prefix } from './connection.js'

export const name  = 'receipt-pictures'
export const label = 'Small pictures of receipts'
// How often it repeats (ms): every 10 minutes.
export const every = 600_000
// Its place on the Status (lowest first).
export const order = 79
export const queue = new Queue(name, { connection, prefix })

// ── Small pictures of petty cash receipts ─────────────────────
// A receipt gets its small picture as it is attached. This makes the ones
// from before migration 426, up to 200 a run (services/receiptPictures.js);
// once they are done a run finds nothing.

export function start(log) {
  const worker = new Worker(name, async () => {
    const { sweepReceiptPictures } = await import('../services/receiptPictures.js')
    await sweepReceiptPictures(log)
  }, { connection, prefix })

  worker.on('failed', (job, err) => {
    log.error({ jobId: job?.id, err }, 'Receipt pictures job failed')
  })

  queue.add('sweep', {}, {
    repeat: { every },
    removeOnComplete: true,
    removeOnFail: 20,
  }).catch(err => log.warn({ err: err?.message }, 'Receipt pictures not scheduled (Redis?)'))

  return worker
}
