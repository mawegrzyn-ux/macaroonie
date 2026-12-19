// src/jobs/vouchers.js
//
// One background job (docs/PARALLEL_WORK.md 3.9): its queue, its row on the
// Platform page's Status (services/platformStatus.js JOBS), and start(),
// which server.js calls once per API process for its worker and repeat.
// Gathered from this folder by loadJobs() (jobs/queues.js).

import { Queue, Worker } from 'bullmq'
import { connection, prefix } from './connection.js'

export const name  = 'vouchers'
export const label = 'Gift vouchers'
// How often it repeats (ms): every minute, so a gift goes within a minute of
// its send time.
export const every = 60_000
// Its place on the Status (lowest first).
export const order = 15
export const queue = new Queue(name, { connection, prefix })

// ── Gift vouchers' minute job (docs/VOUCHERS.md 6.4) ──────────────────────────
// Step V5 (migration 329) starts it with the voucher emails that are due
// (services/voucherEmails.js sendDueEmails()): in system mode, each email
// claimed under a row lock (FOR UPDATE SKIP LOCKED) so it is sent once across
// the PM2 processes, then sent as its tenant, every query filtered by it.
// Step V6 (migration 330) adds services/voucherSvc.js sweepVouchers(), first:
// reserved holds and till sales past their time whose check (or order) never
// reached the cloud are released, then vouchers past their expiry are expired
// (history expire of what is left), never one with a live hold. Each row is
// acted on in its tenant's transaction under the voucher's row lock and
// looked at again there, so a second run never does it twice.
// Step W1 adds services/voucherSales.js expireSales(): website sales not paid
// in 30 minutes are given up (their PaymentIntent read first: one paid whose
// webhook hasn't come is settled instead), their vouchers cancelled with no
// value and their people cleared; a day later the buyer's email hash kept
// for the purchase limit goes too.
// The W3 review fixes add services/voucherSvc.js sweepTries(): voucher_tries
// rows (wrong codes, look-ups and purchase attempts) with no live lock whose
// window started over a day ago are deleted, so a guest's mistyped look-up
// leaves no lasting row.
// Step T1 (migration 357) adds services/tillVouchers.js sweepVoucherChecks():
// till checks with gift voucher holds or sales whose settle missed a change
// (the settle after each batch is fire and forget) are settled again: sales
// activated at the close, sales and holds taken off, value given back.
// Step O1 (migration 358) adds services/orderVouchers.js sweepOrderVouchers():
// online orders a gift voucher paid for whose vouchers weren't settled since
// their last change (expired, rejected or cancelled: the holds released), as
// loyalty's sweep does, in case the settle after the change failed.

export function start(log) {
  const worker = new Worker(name, async () => {
    try {
      const { sweepVouchers } = await import('../services/voucherSvc.js')
      const swept = await sweepVouchers({ log })
      if (swept.holds || swept.issues || swept.expired) log.info(swept, 'Gift vouchers swept')
    } catch (err) {
      // The emails still go.
      log.warn({ err: err?.message }, 'Gift vouchers not swept')
    }
    try {
      const { sweepVoucherChecks } = await import('../services/tillVouchers.js')
      const checks = await sweepVoucherChecks({ log })
      if (checks.checks || checks.failed) log.info(checks, 'Gift voucher till checks settled')
    } catch (err) {
      log.warn({ err: err?.message }, 'Gift voucher till checks not settled')
    }
    try {
      const { expireSales } = await import('../services/voucherSales.js')
      const sales = await expireSales({ log })
      if (sales.expired || sales.settled || sales.hashes) log.info(sales, 'Gift voucher website sales swept')
    } catch (err) {
      log.warn({ err: err?.message }, 'Gift voucher website sales not swept')
    }
    try {
      const { sweepOrderVouchers } = await import('../services/orderVouchers.js')
      const orders = await sweepOrderVouchers({ log })
      if (orders.released) log.info(orders, 'Online order gift vouchers settled')
    } catch (err) {
      log.warn({ err: err?.message }, 'Online order gift vouchers not settled')
    }
    try {
      const { sweepTries } = await import('../services/voucherSvc.js')
      const tries = await sweepTries()
      if (tries.deleted) log.info(tries, 'Gift voucher tries swept')
    } catch (err) {
      log.warn({ err: err?.message }, 'Gift voucher tries not swept')
    }
    const { sendDueEmails } = await import('../services/voucherEmails.js')
    const sent = await sendDueEmails({ log })
    if (sent) log.info({ sent }, 'Gift voucher emails sent')
  }, { connection, prefix })

  worker.on('failed', (job, err) => {
    log.error({ jobId: job?.id, err }, 'Gift vouchers job failed')
  })

  queue.add('minute', {}, {
    repeat: { every },
    removeOnComplete: true,
    removeOnFail: 20,
  }).catch(err => log.warn({ err: err?.message }, 'Gift vouchers job not scheduled (Redis?)'))

  return worker
}
