// src/jobs/supplier-emails.js
//
// One background job (docs/PARALLEL_WORK.md 3.9): its queue, its row on the
// Platform page's Status (services/platformStatus.js JOBS), and start(),
// which server.js calls once per API process for its worker and repeat.
// Gathered from this folder by loadJobs() (jobs/queues.js).

import { Queue, Worker } from 'bullmq'
import { connection, prefix } from './connection.js'

export const name  = 'supplier-emails'
export const label = 'Supplier order emails'
// How often it repeats (ms): every minute.
export const every = 60_000
// Its place on the Status (lowest first).
export const order = 81
export const queue = new Queue(name, { connection, prefix })

// ── Supplier order emails the notification queue missed ───────
// Every minute (inventory.email-po-background, migration 408;
// services/poEmailSvc.js sweepPoEmails()): an order's email someone asked for
// over a minute ago that is still waiting (Redis was down when it was asked for,
// or the API stopped) is sent now; one still being sent after ten minutes is
// marked as one nobody can be sure of, never sent again. The row is claimed
// before it is sent, so an email the queue also has goes once.

export function start(log) {
  const worker = new Worker(name, async () => {
    const { sweepPoEmails } = await import('../services/poEmailSvc.js')
    const r = await sweepPoEmails(log)
    if (r.sent || r.failed || r.unsure) log.info(r, 'Supplier order emails swept')
    // Returns whose email couldn't leave, tried again (inventory.credit-notes-more).
    const { sweepReturnEmails } = await import('../services/purchaseReturnsSvc.js')
    const back = await sweepReturnEmails(log)
    if (back.sent || back.failed || back.unsure) log.info(back, 'Return emails swept')
  }, { connection, prefix })

  worker.on('failed', (job, err) => {
    log.error({ jobId: job?.id, err }, 'Supplier order emails sweep failed')
  })

  // The repeat lives in Redis too, so with Redis down nothing would send at all: each process also sweeps by
  // itself. Two at once are safe, an email's row is claimed once.
  setInterval(() => {
    import('../services/poEmailSvc.js').then(m => m.sweepPoEmails(log)).catch(err => log.warn({ err: err?.message }, 'Supplier order emails sweep failed'))
  }, every).unref()

  queue.add('sweep', {}, {
    repeat: { every },
    removeOnComplete: true,
    removeOnFail: 20,
  }).catch(err => log.warn({ err: err?.message }, 'Supplier order emails sweep not scheduled (Redis?)'))

  return worker
}
