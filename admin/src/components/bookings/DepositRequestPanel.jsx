// src/components/bookings/DepositRequestPanel.jsx
//
// A booking's deposit request (bookings wave 4, migration 391): ask for a
// deposit (or a card hold, by the venue's rule) with a pay link, staff
// bookings too; see where it is (waiting, paid, card held, expired); send it
// again or cancel it; and charge a held card the no-show or late cancel fee.
// Used by the office's BookingDrawer and the phone's BookingSheet. The API
// is /api/deposit-requests (services/depositRequestSvc.js); the amount comes
// from the venue's rule (shared/deposits.js, worked out by the API) and can
// be changed. Money moves only after a second tap (design rule 6).

import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link2, Copy, AlertTriangle } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { money } from '@shared/deposits.js'
import { venueInstantIso } from '@/components/bookings/venueTime'

const btn = 'min-h-[48px] px-3 rounded-md border text-sm touch-manipulation disabled:opacity-50'
const primary = 'min-h-[48px] px-3 rounded-md bg-primary text-primary-foreground text-sm touch-manipulation disabled:opacity-50'
const danger = 'min-h-[48px] px-3 rounded-md bg-destructive text-white text-sm touch-manipulation disabled:opacity-50'

const STATUS_WORDS = {
  open: 'Waiting for the guest',
  paid: 'Paid',
  card_held: 'Card held',
  charging: 'Charging the fee…',
  charged: 'Fee charged',
  expired: 'Expired: not paid in time',
  cancelled: 'Cancelled',
}

const CHIP = {
  open:      ['Deposit asked', 'border-blue-300 bg-blue-50 text-blue-800'],
  expired:   ['Deposit not paid', 'border-amber-300 bg-amber-50 text-amber-900'],
  card_held: ['Card held', 'border-violet-300 bg-violet-50 text-violet-800'],
}

/**
 * The booking's flag from its latest deposit request (the staff row's
 * deposit_request): asked and waiting, expired unpaid, or a card held. The
 * drawer, the Bookings list and the phone sheet.
 */
export function DepositChip({ booking, className = '' }) {
  const c = CHIP[booking?.deposit_request?.status]
  if (!c) return null
  return (
    <span data-testid="deposit-chip" data-status={booking.deposit_request.status}
      className={'inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-semibold leading-none whitespace-nowrap shrink-0 ' + c[1] + ' ' + className}>
      {c[0]}
    </span>
  )
}

/** Pounds typed as text ("12.50") in pence, or null when it isn't an amount. */
function pence(text) {
  const n = Math.round(Number(String(text).replace(',', '.')) * 100)
  return Number.isFinite(n) && n > 0 ? n : null
}

function when(iso, tz) {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: tz || undefined, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso))
  } catch {
    return new Date(iso).toLocaleString('en-GB')
  }
}

/**
 * booking: the staff row (id, status, guest_email, payment_id); tz: the
 * venue's time zone; onUpdated(): after a change (the list refetches).
 */
export default function DepositRequestPanel({ booking, tz, onUpdated }) {
  const api = useApi()
  const qc = useQueryClient()
  const { canManage, isOwnerOrAdmin } = usePermission('bookings')
  const key = ['deposit-requests', booking.id]
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: key,
    queryFn: () => api.get('/deposit-requests?booking_id=' + booking.id),
  })
  const [asking, setAsking] = useState(null)   // null | { amount, payBy, email }
  const [link, setLink] = useState(null)       // the link just made (shown once)
  const [copied, setCopied] = useState(false)
  const [sure, setSure] = useState(null)       // 'cancel' | 'charge' | null
  const [fee, setFee] = useState('')

  const changed = () => { qc.invalidateQueries({ queryKey: key }); onUpdated?.() }
  const create = useMutation({
    mutationFn: body => api.post('/deposit-requests', body),
    onSuccess: res => { setLink(res.link); setAsking(null); changed() },
  })
  const resend = useMutation({
    mutationFn: id => api.post('/deposit-requests/' + id + '/resend', { send_email: !!booking.guest_email }),
    onSuccess: res => { setLink(res.link); changed() },
  })
  const cancel = useMutation({
    mutationFn: id => api.post('/deposit-requests/' + id + '/cancel', {}),
    onSuccess: () => { setSure(null); setLink(null); changed() },
  })
  const charge = useMutation({
    mutationFn: ({ id, amount_pence }) => api.post('/deposit-requests/' + id + '/charge', amount_pence ? { amount_pence } : {}),
    onSuccess: () => { setSure(null); changed() },
    onError: () => { setSure(null); qc.invalidateQueries({ queryKey: key }) },
  })

  if (isLoading) return <p className="text-xs text-muted-foreground" data-testid="deposit-request-loading">Checking the deposit…</p>
  if (isError) {
    return (
      <p className="text-xs text-destructive">
        Couldn&apos;t check the deposit. <button className="underline min-h-[44px]" onClick={() => refetch()}>Try again</button>
      </p>
    )
  }
  const r = data?.request
  const q = data?.quote
  const cur = r?.currency || q?.currency || 'GBP'
  const live = r && !['cancelled', 'expired'].includes(r.status)
  const isCard = (r?.kind || q?.kind) === 'card_hold'

  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch { setCopied(false) }
  }

  return (
    <div data-testid="deposit-request">
      <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-2">
        {isCard ? 'Card hold' : 'Deposit request'}
      </p>

      {r && (
        <div className={'rounded-lg border p-3 space-y-1 text-sm ' + (r.status === 'expired' ? 'border-amber-300 bg-amber-50' : '')} data-testid="deposit-request-state">
          <div className="flex items-center gap-2">
            {r.status === 'expired' ? <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" /> : <Link2 className="w-4 h-4 text-muted-foreground shrink-0" />}
            <span className="font-medium" data-testid="deposit-request-status">{STATUS_WORDS[r.status] || r.status}</span>
            <span className="text-muted-foreground">· {money(r.amount_pence, cur)}{r.kind === 'card_hold' ? ' no-show fee' : ''}</span>
          </div>
          {r.status === 'open' && r.pay_by && <p className="text-xs text-muted-foreground">Pay by {when(r.pay_by, tz)}</p>}
          {r.status === 'open' && (
            <p className="text-xs text-muted-foreground">
              {r.email_error ? 'The email couldn\'t be sent: ' + r.email_error
                : r.emailed_at ? 'Emailed ' + when(r.emailed_at, tz)
                : r.email_asked ? 'Emailing the guest…'
                : booking.guest_email ? 'Not emailed: copy the link for the guest, or Send again to email a new one.'
                : 'No email on the booking: copy the link for the guest.'}
            </p>
          )}
          {r.status === 'card_held' && r.agreed_at && <p className="text-xs text-muted-foreground">The guest agreed to the policy {when(r.agreed_at, tz)}.</p>}
          {r.charge_error && ['card_held', 'charging'].includes(r.status) && <p className="text-xs text-destructive" data-testid="deposit-charge-error">Last charge: {r.charge_error}</p>}
        </div>
      )}

      {link && (
        <div className="mt-2 rounded-lg border p-3 space-y-2" data-testid="deposit-request-link">
          <p className="text-xs text-muted-foreground">The guest&apos;s link (it is shown only now; Send again makes a new one):</p>
          <p className="text-xs break-all font-mono">{link}</p>
          <button className={btn + ' flex items-center gap-2'} onClick={copy} data-testid="deposit-request-copy">
            <Copy className="w-4 h-4" /> {copied ? 'Copied' : 'Copy link'}
          </button>
        </div>
      )}

      {canManage && r?.status === 'open' && (
        <div className="flex flex-wrap gap-2 mt-2">
          <button className={btn} disabled={resend.isPending} onClick={() => resend.mutate(r.id)} data-testid="deposit-request-resend">
            {resend.isPending ? 'Sending…' : booking.guest_email ? 'Send again' : 'New link'}
          </button>
          {sure === 'cancel' ? (
            <>
              <button className={danger} disabled={cancel.isPending} onClick={() => cancel.mutate(r.id)} data-testid="deposit-request-cancel-yes">Yes, cancel the request</button>
              <button className={btn} onClick={() => setSure(null)}>Keep it</button>
            </>
          ) : (
            <button className={btn + ' text-destructive'} onClick={() => setSure('cancel')} data-testid="deposit-request-cancel">Cancel request</button>
          )}
        </div>
      )}

      {canManage && isOwnerOrAdmin && r?.status === 'charging' && (
        <button className={btn + ' mt-2'} disabled={charge.isPending} onClick={() => charge.mutate({ id: r.id })} data-testid="deposit-charge-check">
          {charge.isPending ? 'Checking…' : 'Charge again (checks first, never twice)'}
        </button>
      )}
      {canManage && isOwnerOrAdmin && r?.status === 'card_held' && ['no_show', 'cancelled'].includes(booking.status) && !booking.payment_id && (
        <div className="mt-2 space-y-2" data-testid="deposit-charge">
          {sure !== 'charge' ? (
            <button className={danger} onClick={() => { setFee((r.amount_pence / 100).toFixed(2)); setSure('charge') }} data-testid="deposit-charge-start">
              {booking.status === 'no_show' ? 'Charge no-show fee…' : 'Charge late cancel fee…'}
            </button>
          ) : (
            <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 space-y-2">
              <label className="block text-xs text-muted-foreground" htmlFor="deposit-fee">Amount (up to {money(r.amount_pence, cur)})</label>
              <input id="deposit-fee" type="text" inputMode="decimal" value={fee} onChange={e => setFee(e.target.value)}
                className="w-32 border rounded-md px-3 py-2 text-sm min-h-[48px]" data-testid="deposit-charge-amount" />
              <p className="text-sm">
                Charge {pence(fee) && pence(fee) <= r.amount_pence ? money(pence(fee), cur) : '…'} to the guest&apos;s saved card?
              </p>
              <div className="flex gap-2">
                <button className={danger} disabled={charge.isPending || !pence(fee) || pence(fee) > r.amount_pence}
                  onClick={() => charge.mutate({ id: r.id, amount_pence: pence(fee) })} data-testid="deposit-charge-yes">
                  {charge.isPending ? 'Charging…' : 'Yes, charge it'}
                </button>
                <button className={btn} onClick={() => setSure(null)}>Don&apos;t charge</button>
              </div>
            </div>
          )}
          {charge.isError && <p className="text-xs text-destructive" data-testid="deposit-charge-failed">{charge.error?.message}</p>}
        </div>
      )}

      {canManage && !live && !booking.payment_id && !data?.why && !asking && (
        <button
          className={btn + ' mt-2 flex items-center gap-2'}
          onClick={() => setAsking({ amount: q?.amount_pence ? (q.amount_pence / 100).toFixed(2) : '', payBy: '', email: !!booking.guest_email })}
          data-testid="deposit-request-ask"
        >
          <Link2 className="w-4 h-4" /> {isCard ? 'Ask the guest to hold their card…' : 'Ask for a deposit…'}
        </button>
      )}
      {canManage && !live && !booking.payment_id && data?.why && !r && (
        <p className="text-xs text-muted-foreground">{data.why}</p>
      )}

      {asking && (
        <div className="mt-2 rounded-lg border p-3 space-y-3" data-testid="deposit-request-form">
          {!data?.online && (
            <p className="text-xs rounded-md border border-amber-300 bg-amber-50 text-amber-900 px-2 py-1">
              Card payments aren&apos;t set up yet: the guest can&apos;t pay until your Stripe account is connected.
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <label className="text-xs text-muted-foreground">{isCard ? 'No-show fee' : 'Amount'} ({cur})
              <input type="text" inputMode="decimal" value={asking.amount} onChange={e => setAsking({ ...asking, amount: e.target.value })}
                className="block w-32 border rounded-md px-3 py-2 text-sm min-h-[48px]" data-testid="deposit-request-amount" />
            </label>
            <label className="text-xs text-muted-foreground">Pay by, the venue&apos;s time (optional)
              <input type="datetime-local" value={asking.payBy} onChange={e => setAsking({ ...asking, payBy: e.target.value })}
                className="block border rounded-md px-3 py-2 text-sm min-h-[48px]" data-testid="deposit-request-payby" />
            </label>
          </div>
          {q?.amount_pence ? (
            <p className="text-xs text-muted-foreground">The venue&apos;s rule asks {money(q.amount_pence, cur)} of this booking.</p>
          ) : (
            <p className="text-xs text-muted-foreground">The venue&apos;s rule asks nothing of this booking: type the amount.</p>
          )}
          {booking.guest_email ? (
            <label className="flex items-center gap-2 text-sm min-h-[48px] touch-manipulation">
              <input type="checkbox" className="w-5 h-5" checked={asking.email} onChange={e => setAsking({ ...asking, email: e.target.checked })} data-testid="deposit-request-email" />
              Email the link to {booking.guest_email}
            </label>
          ) : (
            <p className="text-xs text-muted-foreground">No email on this booking: you&apos;ll get the link to send yourself.</p>
          )}
          <div className="flex gap-2">
            <button
              className={primary}
              disabled={create.isPending || !pence(asking.amount)}
              onClick={() => create.mutate({
                booking_id: booking.id,
                amount_pence: pence(asking.amount),
                // Typed on the venue's clock (venueTime.js), whatever the device's zone.
                pay_by: asking.payBy ? venueInstantIso(asking.payBy.slice(0, 10), asking.payBy.slice(11, 16), tz) : null,
                send_email: !!(booking.guest_email && asking.email),
              })}
              data-testid="deposit-request-send"
            >
              {create.isPending ? 'Asking…' : asking.email && booking.guest_email ? 'Send the link' : 'Make the link'}
            </button>
            <button className={btn} onClick={() => { setAsking(null); create.reset() }}>Cancel</button>
          </div>
          {create.isError && <p className="text-xs text-destructive" data-testid="deposit-request-error">{create.error?.message}</p>}
        </div>
      )}
      {(resend.isError || cancel.isError) && <p className="text-xs text-destructive mt-1">{(resend.error || cancel.error)?.message}</p>}
    </div>
  )
}
