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
// How often it repeats (ms): every 30 seconds.
export const every = 30_000
// Its place on the Status (lowest first).
export const order = 95
export const queue = new Queue(name, { connection, prefix })

// ── The Tests list and the test runs ──────────────────────────
// Every 30 seconds (docs/TESTING.md):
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

export function start(log) {
  const worker = new Worker(name, async () => {
    const { refreshTestList } = await import('../services/testingList.js')
    const { pollRuns } = await import('../services/testingRuns.js')
    const listed = await refreshTestList({ log })
    // The runs are polled whatever the list did, and the other way round.
    const polled = await pollRuns({ log }).catch(err => ({ error: String(err?.message || err) }))
    if (listed.error) throw new Error('Tests list not made: ' + listed.error.slice(0, 300))
    if (polled.error) log.warn({ error: polled.error.slice(0, 300) }, 'Test runs not read from GitHub')
  }, { connection, prefix })

  worker.on('failed', (job, err) => {
    log.error({ jobId: job?.id, err }, 'Test runs and Tests list failed')
  })

  // Until wave 1 it repeated every minute: a repeat kept in Redis with another
  // beat is removed, so the job runs on one beat only.
  queue.getRepeatableJobs()
    .then(list => Promise.all(list.filter(j => Number(j.every) !== every).map(j => queue.removeRepeatableByKey(j.key))))
    .catch(() => {})

  queue.add('list', {}, {
    repeat: { every },
    removeOnComplete: true,
    removeOnFail: 20,
  }).catch(err => log.warn({ err: err?.message }, 'Test runs and Tests list not scheduled (Redis?)'))

  return worker
}
