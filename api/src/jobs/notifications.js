// src/jobs/notifications.js
//
// One background job (docs/PARALLEL_WORK.md 3.9): its queue, its row on the
// Platform page's Status (services/platformStatus.js JOBS), and start(),
// which server.js calls once per API process for its worker.
// Gathered from this folder by loadJobs() (jobs/queues.js).

import { Queue, Worker } from 'bullmq'
import { connection, prefix } from './connection.js'
import { atPractice, practiceNow } from '../config/venueLimit.js'
import { kinds as bookingKinds } from '../../../shared/emails/bookings.js'

export const name  = 'notifications'
export const label = 'Emails'
// How often it repeats (ms); null for a queue that runs only when a job is added.
export const every = null
// Its place on the Status (lowest first).
export const order = 80
export const queue = new Queue(name, { connection, prefix })
// An email asked for at the practice location is worked on there: its booking or
// order isn't anywhere else, and sendEmail() then sends nothing.
const add = queue.add.bind(queue)
queue.add = (job, data, opts) => add(job, practiceNow() ? { ...data, practice: practiceNow() } : data, opts)

// ── Notification worker ───────────────────────────────────────
// Routes booking emails through the email system (emailWorker.processEmailJob:
// the venue's provider, its design, the fields), order emails through
// orderEmailWorker.processOrderEmailJob and purchase orders to suppliers
// through poEmailSvc.runPoEmail.

// The booking job types: one per booking email kind (booking.confirmation,
// .reminder, .modification, .cancellation in shared/emails/bookings.js).
const BOOKING_TYPES = new Set(bookingKinds.map(k => k.id.replace(/^booking\./, '')))

/**
 * Why a job is one this worker can never send, else null. Booking jobs are
 * named 'booking_email' and carry bookingId, tenantId and a type above;
 * before that they were named after the email ('confirmation',
 * 'cancellation', 'reminder_24h' ...) for the old SendGrid sender, which is
 * gone. Such a job left in Redis from before would fail on every try, so
 * it is dropped with a log line instead.
 */
export function unsendableJob(job) {
  const name = job?.name
  const data = job?.data ?? {}
  if (name === 'order_email') return null
  if (name === 'po_email') return data.tenantId && data.emailId ? null : 'no emailId or tenantId'
  if (name !== 'booking_email') return 'an old job name: ' + String(name)
  if (!data.bookingId || !data.tenantId) return 'no bookingId or tenantId'
  if (!BOOKING_TYPES.has(data.type)) return 'an unknown booking email type: ' + String(data.type)
  return null
}

/** One job of the queue: what the worker runs (exported for the tests). */
export function processNotification(job, log) {
  const at = job?.data?.practice
  return at ? atPractice(at, 'the email was asked for at the practice location', () => work(job, log)) : work(job, log)
}

async function work(job, log) {
  const why = unsendableJob(job)
  if (why) {
    log.warn({ jobId: job?.id, jobName: job?.name, reason: why }, 'Notification job dropped: it can never be sent')
    return { dropped: why }
  }
  if (job.name === 'order_email') {
    const { processOrderEmailJob } = await import('./orderEmailWorker.js')
    log.info({ orderId: job.data.orderId, type: job.data.type }, 'Processing order email')
    return processOrderEmailJob({ data: job.data, log: msg => log.info(msg) })
  }
  // A purchase order to its supplier (purchasing, migration 408): claimed before it is sent, so a retry never sends it twice.
  if (job.name === 'po_email') {
    const { runPoEmail } = await import('../services/poEmailSvc.js')
    return runPoEmail(job.data, log)
  }
  const { bookingId, tenantId, venueId, type, manageBaseUrl, startsAt } = job.data
  log.info({ bookingId, type }, 'Processing notification')

  const { processEmailJob } = await import('./emailWorker.js')
  await processEmailJob({
    data: { bookingId, tenantId, venueId, type, manageBaseUrl, startsAt },
    log:  (msg) => log.info(msg),
  })
}

export function start(log) {
  const worker = new Worker(name, job => processNotification(job, log), { connection, prefix, concurrency: 5 })

  worker.on('failed', (job, err) => {
    log.error({ jobId: job?.id, err }, 'Notification job failed')
  })

  return worker
}
