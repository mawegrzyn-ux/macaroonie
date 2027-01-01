// src/jobs/text-messages.js
//
// One background job (docs/PARALLEL_WORK.md 3.9): its queue, its row on the
// Platform page's Status (services/platformStatus.js JOBS), and start(),
// which server.js calls once per API process for its worker and repeat.
// Gathered from this folder by loadJobs() (jobs/queues.js).
//
// A text just written is sent at once (a 'send' job). Every minute: bookings
// whose guests are asked to confirm now, then every text still waiting
// (services/textSvc.js, docs/TEXT_MESSAGES.md 3).

import { Queue, Worker } from 'bullmq'
import { connection, prefix } from './connection.js'

export const name  = 'text-messages'
export const label = 'Texts'
// How often it repeats (ms).
export const every = 60_000
// Its place on the Status (lowest first): after Emails.
export const order = 81
export const queue = new Queue(name, { connection, prefix })

/** One job (exported for the tests). */
export async function work(job, log = console) {
  const { sendText, sweepTexts } = await import('../services/textSvc.js')
  if (job.name === 'send') return sendText(job.data.tenantId, job.data.id)
  const { askToConfirm } = await import('../services/bookingTexts.js')
  const asked = await askToConfirm(log).catch(err => { log.error({ err: err?.message }, 'Guests were not asked to confirm'); return 0 })
  const r = { asked, ...(await sweepTexts(log)) }
  if (r.asked || r.sent || r.cut) log.info(r, 'Texts')
  return r
}

export function start(log) {
  const worker = new Worker(name, job => work(job, log), { connection, prefix, concurrency: 5 })

  worker.on('failed', (job, err) => {
    log.error({ jobId: job?.id, err }, 'Texts job failed')
  })

  queue.add('minute', {}, {
    repeat: { every },
    removeOnComplete: true,
    removeOnFail: 20,
  }).catch(err => log.warn({ err: err?.message }, 'Texts not scheduled (Redis?)'))

  return worker
}
