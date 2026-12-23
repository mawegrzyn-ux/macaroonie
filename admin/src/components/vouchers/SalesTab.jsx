// src/components/vouchers/SalesTab.jsx
//
// The Gift vouchers page's Sales tab (gift vouchers step W1; ?tab=sales,
// ?sale=<id> opens one, and one of its vouchers opens in the voucher drawer
// on the same tab). Every purchase: the website's, paid by card on the
// group's own Stripe account (services/voucherSales.js), and the office's,
// paid outside Macaroonie (office issue, V2).
//
//   the list     GET /api/vouchers/sales?channel=&status=&before=: newest first,
//                a page at a time (Show more), where it was bought, its state
//                (SALE_STATUS_WORDS), the amount, the buyer. Sales given up
//                before they were paid (abandoned purchases) are left off
//                unless Show asks for them (W1 review fixes); an older sale is
//                also reached from its voucher (the drawer's Open its sale).
//   a sale       GET /api/vouchers/sales/:id: what was bought and for whom, the
//                card payment (its Stripe reference, the platform's fee), the
//                newsletter tick, its vouchers (the last 4 only), its refunds
//                and card disputes. A website sale never paid (waiting, or
//                given up) says so: no Paid, no platform fee, no Bought
//                (PAID_SALES; website steps' merge fixes)
//   refund       owner or admin with Manage, a website sale only (D9): all of
//                it back to the card, the platform's fee given back, while its
//                voucher was never spent; a reason and a second tap (design
//                rule 6). The sale comes with refund_problem, the words of
//                webRefundProblem() (shared/vouchers.js) on the facts the
//                refund reads: while it says why, there is no Refund button
//                (W1 review fixes). The API decides again under its locks;
//                when it refuses, the sale is read again and the second tap
//                put away (website steps' merge fixes), so the page shows
//                what stopped it, never the balance from before.
// The API's gates are the real check.

import { useMemo, useState } from 'react'
import { useQuery, useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Receipt, Undo2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Chip, EmptyPage, ErrorNote, Field, Note, Pick, Section, Segmented, errorText, inputCls } from '@/components/kit'
import { SALE_STATUS_WORDS, PAID_BY_WORDS, PAID_SALES, REASON_MAX, dayWords } from '@shared/vouchers.js'
import { AskFirst, RowArrow, Spinner, StateChip, listCls, rowCls } from './parts'
import { SALE_TONE, plural, pounds, saleState, valueLine, when } from './voucherWords'

const DISPUTE_WORDS = { won: 'Won: the voucher can be spent again', lost: 'Lost: the bank gave the money back, and what was left was cancelled' }
// No buyer on a sale: given up (their details cleared at once, D21), or none on file (none noted at the office, or forgotten).
const noBuyer = s => (s.status === 'expired' || s.status === 'failed' ? 'Cleared when it was given up' : 'No buyer on file')
// What the list shows (the API's status filter, SALE_FILTERS): '' every sale but those given up.
const SHOW = [
  { value: '', label: 'Every sale but those given up' },
  { value: 'pending', label: SALE_STATUS_WORDS.pending },
  { value: 'paid', label: SALE_STATUS_WORDS.paid },
  { value: 'refunded', label: SALE_STATUS_WORDS.refunded },
  { value: 'disputed', label: SALE_STATUS_WORDS.disputed },
  { value: 'given_up', label: 'Given up, never paid' },
  { value: 'all', label: 'Every sale, given up or not' },
]
const EMPTY = {
  '': { '': 'No sales yet.', web: 'No website sales yet.', office: 'No office sales yet.' },
  given_up: 'No purchases given up.',
}

export default function SalesTab({ designs, canManage, isOwnerOrAdmin, saleId, onOpen, onBack, onOpenVoucher }) {
  if (saleId) {
    return <SaleDetail key={saleId} id={saleId} designs={designs} canManage={canManage} isOwnerOrAdmin={isOwnerOrAdmin} onBack={onBack} onOpenVoucher={onOpenVoucher} />
  }
  return <SaleList designs={designs} onOpen={onOpen} />
}

function designName(designs, s) {
  const id = s.items?.[0]?.design_id
  return (designs || []).find(d => d.id === id)?.name || null
}

function SaleList({ designs, onOpen }) {
  const api = useApi()
  const [channel, setChannel] = useState('')
  const [status, setStatus] = useState('')
  // A page at a time, newest first; Show more asks for the page after the last row.
  const list = useInfiniteQuery({
    queryKey: ['vouchers', 'sales', channel, status],
    queryFn: ({ pageParam }) => {
      const qs = new URLSearchParams(Object.entries({ channel, status, before: pageParam || '' }).filter(([, v]) => v)).toString()
      return api.get('/vouchers/sales' + (qs ? '?' + qs : ''))
    },
    initialPageParam: null,
    getNextPageParam: last => last.next || undefined,
    placeholderData: p => p,
  })
  const rows = useMemo(() => list.data?.pages.flatMap(p => p.rows) ?? [], [list.data])
  const empty = status === '' ? EMPTY[''][channel] : EMPTY[status] || 'No sales with this status.'
  return (
    <div className="space-y-4" data-testid="vch-sales">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented value={channel} onChange={setChannel} testid="vch-sales-channel" label="Where they were bought"
          options={[{ value: '', label: 'All' }, { value: 'web', label: 'Website' }, { value: 'office', label: 'Office' }]} />
        <Pick value={status} onChange={setStatus} label="Which sales" data-testid="vch-sales-status" options={SHOW} />
      </div>
      <p className="text-sm text-muted-foreground">
        Website sales are paid by card to your Stripe account. Office sales were paid some other way. Vouchers sold at a
        till are on the Vouchers tab.
      </p>
      <ErrorNote error={list.error} />
      {list.isLoading ? <Spinner /> : !list.data ? null : !rows.length ? (
        !status && !channel
          ? <EmptyPage icon={Receipt} title="No sales yet" text="Each time someone buys vouchers on your website, or you issue some from the office, the sale is here." testid="vch-sales-empty" />
          : <p className="text-base" data-testid="vch-sales-empty">{empty}</p>
      ) : (
        <div className={listCls} data-testid="vch-sale-list">
          {rows.map(s => (
            // kit-ok: the whole row opens the sale
            <button key={s.id} type="button" onClick={() => onOpen(s.id)} data-testid={'vch-sale-row-' + s.id} className={rowCls}>
              <span className="flex-1 min-w-0">
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-base font-semibold tabular-nums" data-testid={'vch-sale-row-total-' + s.id}>{pounds(s.total_pence)}</span>
                  <Chip tone={SALE_TONE[s.status]} testid={'vch-sale-row-state-' + s.id}>{saleState(s.status)}</Chip>
                </span>
                <span className="block text-sm text-muted-foreground break-words">{[s.buyer_name, s.buyer_email_hint].filter(Boolean).join(', ') || noBuyer(s)}</span>
              </span>
              <span className="shrink-0 text-right text-sm">
                <span className="block">{[designName(designs, s) || 'A gift voucher', s.voucher_count > 1 ? plural(s.voucher_count, 'voucher') : null].filter(Boolean).join(', ')}</span>
                <span className="block text-muted-foreground">{s.channel === 'web' ? 'Website' : 'Office'}, {dayWords(s.created_at)}</span>
              </span>
              <RowArrow />
            </button>
          ))}
        </div>
      )}
      {list.hasNextPage && <Btn busy={list.isFetchingNextPage} onClick={() => list.fetchNextPage()} data-testid="vch-sales-more">Show more</Btn>}
    </div>
  )
}

function Row({ label, children, testId }) {
  return (
    <div className="flex flex-wrap gap-x-3 py-2 first:pt-0 last:pb-0 text-sm" data-testid={testId}>
      <span className="w-36 shrink-0 text-muted-foreground">{label}</span>
      <span className="flex-1 min-w-0 break-words">{children}</span>
    </div>
  )
}

function SaleDetail({ id, designs, canManage, isOwnerOrAdmin, onBack, onOpenVoucher }) {
  const api = useApi()
  const qc = useQueryClient()
  const one = useQuery({ queryKey: ['vouchers', 'sale', id], queryFn: () => api.get('/vouchers/sales/' + id) })
  const [refunding, setRefunding] = useState(false)
  const [sure, setSure] = useState(false)
  const [reason, setReason] = useState('')
  const refund = useMutation({
    mutationFn: () => api.post('/vouchers/sales/' + id + '/refund', { reason: reason.trim() }),
    onSuccess: s => {
      qc.setQueryData(['vouchers', 'sale', id], s)
      qc.invalidateQueries({ queryKey: ['vouchers', 'sales'] })
      qc.invalidateQueries({ queryKey: ['vouchers', 'list'] })
      qc.invalidateQueries({ queryKey: ['vouchers', 'summary'] })
      for (const v of s.vouchers || []) {
        qc.invalidateQueries({ queryKey: ['vouchers', 'one', v.id] })
        qc.invalidateQueries({ queryKey: ['vouchers', 'history', v.id] })
      }
      setRefunding(false)
      setSure(false)
    },
    // Refused (spent or held since the page was read): the sale again, with
    // refund_problem saying why, and the armed second tap put away.
    onError: () => {
      setSure(false)
      qc.invalidateQueries({ queryKey: ['vouchers', 'sale', id] })
    },
  })

  const back = <Btn onClick={onBack} data-testid="vch-sale-back"><ArrowLeft className="w-4 h-4" /> All sales</Btn>
  if (one.isLoading) return <div className="space-y-4">{back}<Spinner /></div>
  if (one.error) return <div className="space-y-4">{back}<ErrorNote error={one.error} /></div>
  const s = one.data
  const item = s.items?.[0] || {}
  const web = s.channel === 'web'
  const first = s.vouchers?.[0]
  const forWhom = item.for_me ? 'The buyer, for themselves' : first?.recipient_name || null
  // A website sale that was paid: the refund card says what it would do, or
  // why it can't (refund_problem: the API's words, webRefundProblem()).
  const paidOnline = web && !!s.paid_at
  // Paid once (whatever happened since): before that a card payment was only asked for.
  const paidOnce = PAID_SALES.includes(s.status)
  const canRefund = paidOnline && canManage && isOwnerOrAdmin
  const left = s.total_pence - s.refunded_pence
  const open = () => { setRefunding(true); setSure(false); setReason(''); refund.reset() }
  const quiet = words => <span className="text-muted-foreground">{words}</span>
  return (
    <div className="space-y-4" data-testid="vch-sale">
      <div className="flex flex-wrap items-center gap-3">
        {back}
        <h2 className="text-lg font-extrabold flex-1 min-w-0 break-words flex flex-wrap items-center gap-2" data-testid="vch-sale-title">
          {pounds(s.total_pence)} {web ? 'on the website' : 'from the office'} <Chip tone={SALE_TONE[s.status]} testid="vch-sale-state">{saleState(s.status)}</Chip>
        </h2>
      </div>
      {s.status === 'pending' && <Note tone="info" testid="vch-sale-pending">Waiting for the card payment. It is given up if it isn&apos;t paid within 30 minutes of the purchase.</Note>}

      <Section title={s.vouchers?.length === 1 ? 'Its voucher' : 'Its vouchers'} testid="vch-sale-vouchers">
        {!s.vouchers?.length ? <p className="text-sm text-muted-foreground">No vouchers.</p> : (
          <div className={listCls} data-testid="vch-sale-voucher-list">
            {s.vouchers.map(v => (
              // kit-ok: the whole row opens the voucher
              <button key={v.id} type="button" onClick={() => onOpenVoucher(v.id)} data-testid={'vch-sale-voucher-' + v.id} className={rowCls}>
                <span className="flex-1 min-w-0 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-base font-semibold tabular-nums">{valueLine(v)}</span>
                  <StateChip v={v} />
                </span>
                <span className="shrink-0 text-sm tabular-nums">{v.voucher_no}, ends {v.code_hint}</span>
                <RowArrow />
              </button>
            ))}
          </div>
        )}
      </Section>

      <Section title="This sale" testid="vch-sale-summary" bodyClass="space-y-0 divide-y">
        <Row label={paidOnce || !web ? 'Bought' : 'Chosen'} testId="vch-sale-bought">{designName(designs, s) || 'A gift voucher'}, {pounds(item.amount_pence || s.total_pence)}{item.count > 1 ? ' x ' + item.count : ''}</Row>
        <Row label="When">{when(s.created_at)}{s.paid_at && web ? ', paid ' + when(s.paid_at) : ''}</Row>
        <Row label={paidOnce || !web ? 'Bought by' : 'Buyer'} testId="vch-sale-buyer">
          {[s.buyer_name, s.buyer_email_hint].filter(Boolean).join(', ') || quiet(noBuyer(s))}
          {web && s.with_account ? ', signed in to their account' : ''}
        </Row>
        {web && forWhom && <Row label="For" testId="vch-sale-for">{forWhom}</Row>}
        {item.deliver_on && <Row label="Send date">{dayWords(item.deliver_on)}</Row>}
        {web ? (
          <>
            <Row label={paidOnce ? 'Paid' : 'Payment'} testId="vch-sale-paid">
              {paidOnce ? 'By card, to your Stripe account' : 'By card, to your Stripe account: ' + saleState(s.status).toLowerCase()}
              {s.payment_ref && <span className="block text-muted-foreground">Stripe reference <span className="font-mono" data-testid="vch-sale-ref">{s.payment_ref}</span></span>}
            </Row>
            {/* The fee is the platform's share of a payment: none until there was one. */}
            {paidOnce && s.platform_fee_pence > 0 && <Row label="Platform fee">{pounds(s.platform_fee_pence)}</Row>}
            <Row label="Newsletter" testId="vch-sale-newsletter">{s.newsletter ? 'Ticked by the buyer' : 'Not ticked'}</Row>
          </>
        ) : (
          <Row label="Paid" testId="vch-sale-paid">{PAID_BY_WORDS[s.paid_by] || 'Outside Macaroonie'}{s.reference ? ', ' + s.reference : ''}</Row>
        )}
        {s.vat_pence > 0 && <Row label="VAT at sale">{pounds(s.vat_pence)} (item vouchers)</Row>}
        {s.refunded_pence > 0 && <Row label="Refunded" testId="vch-sale-refunded">{pounds(s.refunded_pence)}</Row>}
      </Section>

      {(s.refunds?.length > 0 || s.disputes?.length > 0) && (
        <Section title="Refunds and disputes" testid="vch-sale-history">
          {s.refunds?.length > 0 && (
            <ol className="space-y-2" data-testid="vch-sale-refunds">
              {s.refunds.map(r => (
                <li key={r.id || r.at} className="text-sm" data-testid="vch-sale-refund">
                  <span className="font-semibold">Refunded {pounds(r.amount_pence)}</span>
                  <span className="block text-muted-foreground">{when(r.at)}{r.by ? ' by ' + r.by : ''}{r.fee_back ? ', platform fee given back' : ''}</span>
                  {r.reason && <span className="block">{r.reason}</span>}
                </li>
              ))}
            </ol>
          )}
          {s.disputes?.length > 0 && (
            <ol className="space-y-2" data-testid="vch-sale-disputes">
              {s.disputes.map(d => (
                <li key={d.id} data-testid="vch-sale-dispute">
                  <Note tone={d.outcome ? 'info' : 'late'}>
                    <span className="font-semibold">Card dispute, {pounds(d.amount_pence)}</span>
                    <span className="block">Opened {when(d.opened_at)}{d.reason ? ', ' + d.reason.replace(/_/g, ' ') : ''}</span>
                    <span className="block">
                      {d.outcome ? DISPUTE_WORDS[d.outcome] + (d.closed_at ? ', ' + when(d.closed_at) : '')
                        : 'Open: the voucher is on hold until the bank decides. Answer it in your Stripe dashboard.'}
                    </span>
                  </Note>
                </li>
              ))}
            </ol>
          )}
        </Section>
      )}

      {canRefund && (
        <Section title="Refund this sale" testid="vch-sale-refund-card">
          {s.refund_problem ? (
            <>
              <Note testid="vch-sale-refund-problem">{s.refund_problem}</Note>
              {/* refund_elsewhere: the voucher is unspent, only its payment is out of reach (another Stripe account or mode). */}
              <p className="text-sm text-muted-foreground" data-testid="vch-sale-refund-next-step">
                {s.refund_elsewhere
                  ? 'Once the money is back on the card, cancel its voucher (open it above) so it can\'t be spent.'
                  : 'Only a voucher that was never spent can be refunded from here. Otherwise give the money back in your Stripe dashboard, then cancel the voucher.'}
              </p>
              {refund.error && errorText(refund.error) !== s.refund_problem && <ErrorNote error={refund.error} />}
            </>
          ) : (
            <>
              <p className="text-sm">
                All of it goes back to the card it was paid with ({pounds(left)}){s.platform_fee_pence > 0 ? ', and your platform fee is given back too' : ''}.
                {' '}Its voucher is cancelled. Only a voucher that was never spent can be refunded.
              </p>
              {!refunding ? (
                <Btn onClick={open} data-testid="vch-sale-refund-open"><Undo2 className="w-4 h-4" /> Refund {pounds(left)}</Btn>
              ) : (
                <div className="space-y-3" data-testid="vch-sale-refund-panel">
                  <Field label="Reason" hint="Kept with the refund and in the voucher's history.">
                    <textarea value={reason} maxLength={REASON_MAX} rows={2} onChange={e => { setReason(e.target.value); setSure(false) }}
                      className={cn(inputCls, 'h-auto py-2')} data-testid="vch-sale-refund-reason" />
                  </Field>
                  <div className="flex flex-wrap items-start gap-2">
                    <AskFirst asking={sure} onAsk={() => setSure(true)} onBack={() => setSure(false)} onYes={() => refund.mutate()} busy={refund.isPending}
                      ready={!!reason.trim()} danger icon={Undo2} label={'Refund ' + pounds(left)} yes={'Yes, refund ' + pounds(left)} testId="vch-sale-refund-next"
                      question={'Refund ' + pounds(left) + ' to the card and cancel the voucher? It can\'t be undone.'} />
                    {!sure && <Btn onClick={() => { setRefunding(false); setSure(false) }} data-testid="vch-sale-refund-back">Cancel</Btn>}
                  </div>
                  <ErrorNote error={refund.error} />
                </div>
              )}
            </>
          )}
        </Section>
      )}
      {paidOnline && !s.refund_problem && !(canManage && isOwnerOrAdmin) && (
        <p className="text-sm text-muted-foreground" data-testid="vch-sale-refund-owner">
          Owners and admins who manage gift vouchers can refund a website sale while its voucher is unused.
        </p>
      )}
    </div>
  )
}
