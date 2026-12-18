// src/services/tillVouchers.js
//
// Gift vouchers on till checks once their events are in (gift vouchers step
// T1, docs/VOUCHERS.md 6.1 to 6.4). The check's rules are in
// shared/pos/checks.js and the sequencer checks each voucher event against
// what the server reserved (shared/vouchers.js voucherProblem(), voucherSvc
// loadForEvent() / useForEvent(), in the event's transaction). What follows
// from the check as a whole is here, done again whenever the check changes
// and idempotent (the history's unique index; each row looked at again under
// its voucher's row lock):
//   - a voucher sold on a check that closed is activated (voucherSvc
//     activateIssue(): history issue at the selling venue, its expiry, the
//     buyer's loyalty account, a digital voucher's emails), once, when the
//     close reaches the cloud (a close that comes late activates late);
//   - a sale taken off the check (voucher.removed), or reserved and never
//     put on a check that closed, is taken off (releaseIssueRow(): a digital
//     voucher cancelled with nothing on it, a card back to inactive);
//   - value goes back on a voucher: a gift voucher payment taken off (credit
//     of what it paid, source payment 'void:<payment id>'), a refund to a gift
//     voucher (credit, source refund '<refund id>'), an item voucher's
//     discount taken off or come to nothing on a closed check (credit of its
//     face and its use, source hold '<hold id>');
//   - holds reserved for a check that closed without them are released.
// settleChangedVoucherChecks() runs it after each batch of till events
// (routes/posApi.js, fire and forget), sweepVoucherChecks() from the minute
// job (jobs/vouchers.js) for anything missed: checks whose holds or sales are
// from the last 30 days and whose voucher_settled_key (migration 357) isn't
// their status and last event any more.

import { withTenant, systemSql } from '../config/db.js'
import { checkTotals } from '../../../shared/pos/pricing.js'
import { GIFT_VOUCHER } from '../../../shared/pos/checks.js'
import { lockHold, lockIssue, releaseIssueRow, activateIssue, addHistory } from './voucherSvc.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ENDED = { expired: { kind: 'expire', source_kind: 'expiry' }, cancelled: { kind: 'cancel', source_kind: null } }

/** Whether a check's own state shows gift vouchers, also ones taken off (a voided payment, a refund to one). */
export function touchesVouchers(c) {
  if (!c) return false
  return (c.vouchers || []).length > 0
    || (c.payments || []).some(p => p.tender === GIFT_VOUCHER)
    || (c.refunds || []).some(r => r.tender === GIFT_VOUCHER || (r.voucher_ids || []).length)
    || (c.discounts || []).some(d => d.voucher_hold_id)
}

/**
 * Value back on a hold's voucher (its row locked first, lockHold()), once:
 * history credit with its source. A voucher that has ended meanwhile
 * (expired, cancelled) gets it and loses it again at once (history expire or
 * cancel of the same), so its status and balance stay as they were; an
 * expired one's office extend puts it back (D1). Returns true when written.
 */
async function credit(tx, tenantId, holdId, { amount, uses = 0, source_kind, source_id, venue_id, by, note }) {
  const h = await lockHold(tx, tenantId, holdId)
  if (!h) return false
  const [v] = await tx`SELECT * FROM vouchers WHERE id = ${h.voucher_id} AND tenant_id = ${tenantId}`
  if (!v) return false
  const { voucher, history } = await addHistory(tx, v, {
    kind: 'credit', amount_pence: amount, uses, source_kind, source_id, venue_id, channel: 'till', created_by: by, note,
  })
  if (!history) return false
  const ended = ENDED[v.status]
  if (ended) {
    await addHistory(tx, voucher, {
      kind: ended.kind, amount_pence: -amount, uses: -uses, source_kind: ended.source_kind, venue_id,
      note: 'Given back after it ' + (v.status === 'expired' ? 'expired' : 'was cancelled'), status: v.status,
    })
  }
  return true
}

/**
 * Settle one check's gift vouchers (see the top of this file), as its
 * tenant, under an advisory lock of its own. Returns what it did, or null
 * when there is no such check.
 */
export async function settleVoucherCheck(tenantId, venueId, checkId) {
  return withTenant(tenantId, async tx => {
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${'voucher-check:' + checkId}, 0))`
    const [row] = await tx`
      SELECT id, venue_id, status, state, last_seq FROM pos_checks
       WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND id = ${checkId}`
    if (!row) return null
    const c = row.state || {}
    const open = row.status === 'open'
    const out = { activated: 0, released: 0, credited: 0 }
    const [venue] = await tx`SELECT id, timezone, currency FROM venues WHERE id = ${row.venue_id} AND tenant_id = ${tenantId}`
    const names = new Map()
    const nameOf = async id => {
      if (!id || !UUID.test(String(id))) return null
      if (!names.has(id)) {
        const [s] = await tx`SELECT name FROM cash_staff WHERE id = ${id} AND tenant_id = ${tenantId}`
        names.set(id, s?.name || null)
      }
      return names.get(id)
    }

    // Each voucher in turn, by its id, so two settles (or a sale refund's
    // locks, taken in the same order) don't wait on each other crosswise.
    const issues = await tx`
      SELECT id, voucher_id, status FROM voucher_issues
       WHERE tenant_id = ${tenantId} AND check_id = ${checkId} AND status IN ('reserved', 'on_check')`
    const holds = await tx`
      SELECT id, voucher_id, status, kind FROM voucher_holds
       WHERE tenant_id = ${tenantId} AND check_id = ${checkId} AND status IN ('reserved', 'used')`
    const work = [...issues.map(x => ({ ...x, is: 'issue' })), ...holds.map(x => ({ ...x, is: 'hold' }))]
      .sort((a, b) => (a.voucher_id < b.voucher_id ? -1 : a.voucher_id > b.voucher_id ? 1 : a.id < b.id ? -1 : 1))

    const sold = new Map((c.vouchers || []).map(v => [v.id, v]))
    const t = checkTotals(c)
    const took = new Map(t.discounts.map(d => [d.id, d.amount]))
    const at = new Date()

    for (const x of work) {
      if (x.is === 'issue') {
        const entry = sold.get(x.id)
        if (entry?.locked) {
          const r = await activateIssue(tx, tenantId, x.id, { venue, at, buyerAccountId: c.loyalty?.member_id || null })
          if (r?.activated) out.activated++
        } else if (!entry && (x.status === 'on_check' || !open)) {
          const i = await lockIssue(tx, tenantId, x.id)
          if (i && (i.status === 'reserved' || i.status === 'on_check')) {
            await releaseIssueRow(tx, tenantId, i, i.status === 'on_check' ? 'Taken off the check' : 'Not put on the check before it closed')
            out.released++
          }
        }
        continue
      }
      if (x.status === 'reserved') {
        // Reserved and never on the check: put back once the check is done with (D28).
        if (open) continue
        const h = await lockHold(tx, tenantId, x.id)
        if (h?.status === 'reserved') {
          await tx`
            UPDATE voucher_holds SET status = 'released', released_at = now(), release_reason = 'Not used on the check', updated_at = now()
             WHERE id = ${h.id} AND tenant_id = ${tenantId}`
          out.released++
        }
        continue
      }
      if (x.kind === 'money') {
        const pay = (c.payments || []).find(p => p.voucher_hold_id === x.id)
        if (!pay) continue
        if (pay.voided) {
          if (await credit(tx, tenantId, x.id, {
            amount: pay.amount, source_kind: 'payment', source_id: 'void:' + pay.id, venue_id: row.venue_id,
            by: await nameOf(pay.voided_by), note: 'Payment taken off check ' + checkLabel(c),
          })) out.credited++
        }
        for (const r of (c.refunds || []).filter(r => r.tender === GIFT_VOUCHER && r.payment_id === pay.id)) {
          if (await credit(tx, tenantId, x.id, {
            amount: r.amount, source_kind: 'refund', source_id: r.id, venue_id: row.venue_id,
            by: await nameOf(r.by), note: 'Refunded on check ' + checkLabel(c),
          })) out.credited++
        }
        continue
      }
      // An item voucher: its use back when its discount came off, or took nothing on a closed check.
      const d = (c.discounts || []).find(y => y.voucher_hold_id === x.id)
      const nothing = d && row.status === 'closed' && !(took.get(d.id) > 0)
      if (!d || nothing) {
        const [v] = await tx`SELECT face_value_pence FROM vouchers WHERE id = ${x.voucher_id} AND tenant_id = ${tenantId}`
        if (await credit(tx, tenantId, x.id, {
          amount: Number(v?.face_value_pence) || 0, uses: 1, source_kind: 'hold', source_id: x.id, venue_id: row.venue_id, by: null,
          note: (d ? 'Took nothing off check ' : 'Taken off check ') + checkLabel(c),
        })) out.credited++
      }
    }

    await tx`
      UPDATE pos_checks SET voucher_settled_key = ${row.status + ':' + row.last_seq}
       WHERE tenant_id = ${tenantId} AND id = ${checkId}`
    return out
  })
}

const checkLabel = c => (c.number_code ? c.number_code + '-' : '') + (c.number ?? c.order_no ?? '')

/**
 * After a batch of till events: settle each changed check that shows gift
 * vouchers, and each that closed with a hold or sale the cloud holds for it.
 * Fire and forget (the minute sweep catches anything missed).
 */
export function settleChangedVoucherChecks(tenantId, venueId, changed, log) {
  const list = Object.values(changed || {}).filter(c => c?.id)
  if (!list.length) return
  const sure = list.filter(touchesVouchers).map(c => c.id)
  const done = list.filter(c => c.status !== 'open' && !sure.includes(c.id)).map(c => c.id)
  ;(async () => {
    let more = []
    if (done.length) {
      more = (await withTenant(tenantId, tx => tx`
        SELECT check_id FROM voucher_holds WHERE tenant_id = ${tenantId} AND check_id = ANY(${done}) AND status IN ('reserved', 'used')
        UNION SELECT check_id FROM voucher_issues WHERE tenant_id = ${tenantId} AND check_id = ANY(${done}) AND status IN ('reserved', 'on_check')`))
        .map(r => r.check_id)
    }
    for (const id of [...sure, ...more]) {
      await settleVoucherCheck(tenantId, venueId, id).catch(err => log?.warn({ err: err?.message, check: id }, 'gift voucher settle after till events failed'))
    }
  })().catch(err => log?.warn({ err: err?.message }, 'gift voucher settle after till events failed'))
}

/**
 * The minute job's part, in system mode (filtered by the tenant found;
 * tenantId narrows it, the tests' way in): checks with gift voucher holds or
 * sales from the last 30 days whose settle key isn't their status and last
 * event, settled again each as its tenant. Returns { checks, failed }.
 */
export async function sweepVoucherChecks({ tenantId = null, log = null, limit = 200 } = {}) {
  const onlyHolds = tenantId ? systemSql`AND h.tenant_id = ${tenantId}` : systemSql``
  const onlyIssues = tenantId ? systemSql`AND i.tenant_id = ${tenantId}` : systemSql``
  const rows = await systemSql`
    SELECT c.tenant_id, c.venue_id, c.id FROM pos_checks c
     WHERE (c.tenant_id, c.id) IN (
             SELECT h.tenant_id, h.check_id FROM voucher_holds h
              WHERE h.check_id IS NOT NULL AND h.reserved_at > now() - interval '30 days' ${onlyHolds}
             UNION
             SELECT i.tenant_id, i.check_id FROM voucher_issues i
              WHERE i.reserved_at > now() - interval '30 days' ${onlyIssues})
       AND c.voucher_settled_key IS DISTINCT FROM (c.status || ':' || c.last_seq)
     ORDER BY c.updated_at
     LIMIT ${limit}`
  const out = { checks: 0, failed: 0 }
  for (const r of rows) {
    try {
      await settleVoucherCheck(r.tenant_id, r.venue_id, r.id)
      out.checks++
    } catch (err) {
      out.failed++
      log?.warn({ err: err?.message, check: r.id }, 'Gift voucher check not settled')
    }
  }
  return out
}
