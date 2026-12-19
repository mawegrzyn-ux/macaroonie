// src/jobs/test-runs.js
//
// One background job (docs/PARALLEL_WORK.md 3.9): its queue, its row on the
// Platform page's Status (services/platformStatus.js JOBS), and start(),
// which server.js calls once per API process for its worker and repeat.
// Gathered from this folder by loadJobs() (jobs/queues.js).

import { Queue, Worker } from 'bullmq'
import { connection, prefix } from './connection.js'

export const name  = 'test-runs'
export const label = 'Tests list'
// How often it repeats (ms): every minute.
export const every = 60_000
// Its place on the Status (lowest first).
export const order = 95
export const queue = new Queue(name, { connection, prefix })

// ── The Tests list ────────────────────────────────────────────
// Every minute (docs/TESTING.md Part 2, C1; migration 373): reads the commit
// the server has checked out from .git, as the Status reads the deployed
// one. When it is new, the lister (scripts/testing/catalogue.mjs) runs once
// as a child process, under the lease in test_list so one API process at a
// time makes the list, and test_cases is written in system mode
// (services/testingList.js refreshTestList()). A same commit costs two file
// reads and one query. Results per test are wave 1's (C2), in this job then.

export function start(log) {
  const worker = new Worker(name, async () => {
    const { refreshTestList } = await import('../services/testingList.js')
    const r = await refreshTestList({ log })
    if (r.error) throw new Error('Tests list not made: ' + r.error.slice(0, 300))
  }, { connection, prefix })

  worker.on('failed', (job, err) => {
    log.error({ jobId: job?.id, err }, 'Tests list failed')
  })

  queue.add('list', {}, {
    repeat: { every },
    removeOnComplete: true,
    removeOnFail: 20,
  }).catch(err => log.warn({ err: err?.message }, 'Tests list not scheduled (Redis?)'))

  return worker
}
