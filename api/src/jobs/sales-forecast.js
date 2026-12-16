// src/jobs/sales-forecast.js
//
// One background job (docs/PARALLEL_WORK.md 3.9): its queue, its row on the
// Platform page's Status (services/platformStatus.js JOBS), and start(),
// which server.js calls once per API process for its worker and repeat.
// Gathered from this folder by loadJobs() (jobs/queues.js).

import { Queue, Worker } from 'bullmq'
import { connection, prefix } from './connection.js'

export const name  = 'sales-forecast'
export const label = 'Sales forecast'
// How often it repeats (ms); null for a queue that runs only when a job is added.
export const every = 900_000
// Its place on the Status (lowest first).
export const order = 85
export const queue = new Queue(name, { connection, prefix })

// ── Pepper's figures, every night ─────────────────────────────
// Every 15 minutes (docs/FORECAST.md 5.10, migration 353): each venue of a
// group with the forecast module on, once its local time is past 06:00 (after
// the weather captures at 05:30), claims its day with one statement
// (forecast_venue_settings.proposed_on, a row made if it has none), so two
// processes never run a venue twice, then makes Pepper's figures for this
// week and next (sweepSalesForecast() in services/salesForecastSvc.js). A
// failure is kept in proposal_error for the page; the manager's figures are
// never touched. No model: the numbers are arithmetic.
//
// ── Pepper's notes, every Thursday (F5) ───────────────────────
// After the numbers, on Thursday (local time past 06:00, once the venue's
// numbers ran that day), each venue with "Pepper writes notes each week" on
// claims next week (forecast_venue_settings.notes_week) the same way and asks
// the model for its notes (sweepForecastNotes() in
// services/forecastNotesSvc.js), with no person: the group's month, never
// anyone's day. Pepper off, the module off, the allowance spent or a failed
// call is kept in notes_error for the page; the numbers never wait on it.

export function start(log) {
  const worker = new Worker(name, async () => {
    const { sweepSalesForecast } = await import('../services/salesForecastSvc.js')
    const ran = await sweepSalesForecast(log)
    if (ran) log.info({ ran }, 'Sales forecast runs made')
    const { sweepForecastNotes } = await import('../services/forecastNotesSvc.js')
    const noted = await sweepForecastNotes(log)
    if (noted) log.info({ noted }, 'Sales forecast notes claimed')
  }, { connection, prefix })

  worker.on('failed', (job, err) => {
    log.error({ jobId: job?.id, err }, 'Sales forecast job failed')
  })

  queue.add('sweep', {}, {
    repeat: { every },
    removeOnComplete: true,
    removeOnFail: 20,
  }).catch(err => log.warn({ err: err?.message }, 'Sales forecast runs not scheduled (Redis?)'))

  return worker
}
