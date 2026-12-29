// src/jobs/test-runs.js
//
// One background job (docs/PARALLEL_WORK.md 3.9): its queue, its row on the
// Platform page's Status (services/platformStatus.js JOBS), and start(),
// which server.js calls once per API process for its worker and repeat.
// Gathered from this folder by loadJobs() (jobs/queues.js).

import { Queue, Worker } from 'bullmq'
import { connection, prefix } from './connection.js'

export const name  = 'test-runs'
export const label = 'Test runs and the Tests list'
// How often it repeats (ms): every minute, the shortest beat a job may have
// (test/areas-and-jobs.test.mjs, services/platformStatus.js).
export const every = 60_000
// Its place on the Status (lowest first).
export const order = 95
export const queue = new Queue(name, { connection, prefix })

// ── The Tests list and the test runs ──────────────────────────
// Every minute (docs/TESTING.md):
// - the Tests list (Part 2, C1; migration 373): reads the commit the server
//   has checked out from .git, as the Status reads the deployed one. When it
//   is new, the lister (scripts/testing/catalogue.mjs) runs once as a child
//   process, under the lease in test_list so one API process at a time makes
//   the list (services/testingList.js refreshTestList()). A same commit costs
//   two file reads and one query.
// - the test runs (Part 1, wave 1; migration 374): with a read-only GitHub
//   key saved, every run of the tools' workflows is recorded and followed,
//   under the lease in test_github, and the mail on a change is sent once
//   (services/testingRuns.js pollRuns()). With no key it does nothing. A
//   rate limit waits until GitHub's reset.
// - the weekly mail (wave 2, D6; migration 375): on Monday from 07:00 UK
//   time, the week before to platform admins, claimed once on test_github
//   whichever process ticks first (services/testingWeekly.js
//   sendWeeklyReport()). Never with no key or no run that week.
// - the manual checks (C3; migration 376; services/testingManual.js): each
//   check's changes since its last run, counted from the checkout's git
//   history only when the listed commit or the check's last run moved (or a
//   failed count is 10 minutes old), under the list's lease
//   (refreshManualDue(): a tick with nothing moved is three reads, no write;
//   a save never counts); and once a day, claimed on test_list, runs over 13
//   months old with their evidence removed (sweepManualRuns(): one read a
//   tick once the day is claimed).
// - the Estimates tab (migration 431; services/testingEstimates.js): after a
//   deploy, each piece of work's estimate and build read again from the code
//   (scripts/testing/estimates.mjs, a child process), under the list's lease.

export function start(log) {
  const worker = new Worker(name, async () => {
    const { refreshTestList } = await import('../services/testingList.js')
    const { pollRuns } = await import('../services/testingRuns.js')
    const { sendWeeklyReport } = await import('../services/testingWeekly.js')
    const { refreshManualDue, sweepManualRuns } = await import('../services/testingManual.js')
    const { refreshEstimates } = await import('../services/testingEstimates.js')
    const listed = await refreshTestList({ log })
    // After the list, so a new commit's checks are counted on it.
    const due = await refreshManualDue({ log }).catch(err => ({ error: String(err?.message || err) }))
    const swept = await sweepManualRuns({ log }).catch(err => ({ error: String(err?.message || err) }))
    const estimates = await refreshEstimates({ log }).catch(err => ({ error: String(err?.message || err) }))
    // The runs are polled whatever the list did, and the other way round.
    const polled = await pollRuns({ log }).catch(err => ({ error: String(err?.message || err) }))
    // After the poll, so a Monday's mail has the night's last runs.
    const weekly = await sendWeeklyReport({ log }).catch(err => ({ error: String(err?.message || err) }))
    if (listed.error) throw new Error('Tests list not made: ' + listed.error.slice(0, 300))
    if (polled.error) log.warn({ error: polled.error.slice(0, 300) }, 'Test runs not read from GitHub')
    if (weekly.error) log.warn({ error: weekly.error.slice(0, 300) }, 'Testing weekly mail not sent')
    if (estimates.error) log.warn({ error: estimates.error.slice(0, 300) }, 'Estimates not read')
    if (due.error) log.warn({ error: due.error.slice(0, 300) }, 'Manual checks: changes not counted')
    if (swept.error) log.warn({ error: swept.error.slice(0, 300) }, 'Manual check runs not swept')
  }, { connection, prefix })

  worker.on('failed', (job, err) => {
    log.error({ jobId: job?.id, err }, 'Test runs and Tests list failed')
  })

  queue.add('list', {}, {
    repeat: { every },
    removeOnComplete: true,
    removeOnFail: 20,
  }).catch(err => log.warn({ err: err?.message }, 'Test runs and Tests list not scheduled (Redis?)'))

  return worker
}
