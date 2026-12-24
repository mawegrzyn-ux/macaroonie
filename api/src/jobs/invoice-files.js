// src/jobs/invoice-files.js
//
// One background job (docs/PARALLEL_WORK.md 3.9): its queue, its row on the
// Platform page's Status (services/platformStatus.js JOBS), and start(),
// which server.js calls once per API process for its worker and repeat.
// Gathered from this folder by loadJobs() (jobs/queues.js).

import { Queue, Worker } from 'bullmq'
import { connection, prefix } from './connection.js'

export const name  = 'invoice-files'
export const label = 'Supplier invoice files'
// How often it repeats (ms): every day.
export const every = 24 * 3600_000
// Its place on the Status (lowest first).
export const order = 82
export const queue = new Queue(name, { connection, prefix })

// ── Suppliers' invoices nobody used ───────────────────────────
// Every day (inventory.invoice-files, migration 411; services/invoiceFiles.js):
// a reading never used to book a delivery in goes with its photos after 45 days,
// files no reading points at go, and files kept at a public address before
// migration 411 are moved to the private store. It also runs once as the API
// starts, so a deploy moves them at once. Idempotent.

export function start(log) {
  const sweep = async () => (await import('../services/invoiceFiles.js')).sweepInvoiceFiles(log)
  const worker = new Worker(name, sweep, { connection, prefix })

  worker.on('failed', (job, err) => {
    log.error({ jobId: job?.id, err }, 'Supplier invoice files sweep failed')
  })

  queue.add('sweep', {}, {
    repeat: { every },
    removeOnComplete: true,
    removeOnFail: 20,
  }).catch(err => log.warn({ err: err?.message }, 'Supplier invoice files sweep not scheduled (Redis?)'))
  // One name for every process of a start: it runs once.
  queue.add('sweep', {}, { jobId: 'start-' + Math.floor(Date.now() / 600000), removeOnComplete: { age: 3600 }, removeOnFail: 20 }).catch(() => {})

  return worker
}
