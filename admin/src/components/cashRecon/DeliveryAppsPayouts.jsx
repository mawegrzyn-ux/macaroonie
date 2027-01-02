// src/components/cashRecon/DeliveryAppsPayouts.jsx
//
// Payouts on the cash-up's week: what Deliveroo and Just Eat say they paid out
// for each week (their weekly invoices, which come with the daily report), and
// what somebody saw arrive in the bank. Nothing is ticked off by itself.
// How a payout stands is payoutState() in shared/deliveryApps.js.

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { ChevronDown, Landmark } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { Btn, Chip, DateButton, ErrorNote, Field, Modal, NumberBox } from '@/components/kit'
import { money } from './reconShared'

const day = d => format(parseISO(d), 'd MMM')
const pounds = p => p / 100
const key = venueId => ['delivery-apps-payouts', venueId]

function usePayouts(venueId) {
  const api = useApi()
  return useQuery({ queryKey: key(venueId), queryFn: () => api.get(`/delivery-apps/venues/${venueId}/payouts`), enabled: !!venueId, staleTime: 60_000 })
}

const needsLook = p => p.state === 'check' || p.state === 'short'

/** Only at a venue whose apps have sent an invoice. */
export function PayoutsButton({ venueId }) {
  const { data } = usePayouts(venueId)
  const [open, setOpen] = useState(false)
  if (!data?.payouts.length) return null
  const n = data.payouts.filter(needsLook).length
  return (
    <>
      <Btn onClick={() => setOpen(true)} data-testid="week-payouts"><Landmark className="w-4 h-4" /> Payouts{n ? ', ' + n + ' to check' : ''}</Btn>
      {open && <Payouts venueId={venueId} onClose={() => setOpen(false)} />}
    </>
  )
}

function stateChip(p, cur) {
  const off = p.diff_pence ? money(pounds(p.diff_pence), cur) : ''
  return {
    in: ['done', 'In the bank'], short: ['late', off + ' short'], over: ['due', off + ' more than expected'], check: ['due', 'Check the bank'],
    coming: ['plain', 'On its way'], none: ['plain', 'Nothing to be paid'], unknown: ['plain', 'Payout not shown'],
  }[p.state]
}

function Payouts({ venueId, onClose }) {
  const { data, error } = usePayouts(venueId)
  const [editing, setEditing] = useState(null)
  return (
    <Modal title="Deliveroo and Just Eat payouts" onClose={onClose} dirty={!!editing} testid="payouts">
      <p className="text-sm text-muted-foreground">What each app says it paid you for a week, from its weekly invoice. Look for it in your bank, then note what arrived.</p>
      <ErrorNote error={error} />
      <ul className="divide-y rounded-lg border">
        {(data?.payouts || []).map(p => (
          <Payout key={p.id} p={p} venueId={venueId} cur={data.currency} today={data.today} editing={editing === p.id}
            locked={!!editing && editing !== p.id} onEdit={on => setEditing(on ? p.id : null)} />
        ))}
      </ul>
    </Modal>
  )
}

function Payout({ p, venueId, cur, today, editing, locked, onEdit }) {
  const api = useApi()
  const qc = useQueryClient()
  const { canUse } = usePermission('cash_recon')
  const save = useMutation({
    mutationFn: in_bank => api.put(`/delivery-apps/venues/${venueId}/payouts/${p.id}`, { in_bank }),
    onSuccess: data => { qc.setQueryData(key(venueId), data); onEdit(false) },
  })
  const [tone, says] = stateChip(p, cur)
  const m = v => money(pounds(v), cur)
  const week = p.period_start && p.period_end ? day(p.period_start) + ' to ' + day(p.period_end) : 'Invoice ' + p.number
  const due = p.payout_on ? (p.payout_on > today ? 'Due on ' : 'Paid on ') + day(p.payout_on) : p.issued_on ? 'Invoice of ' + day(p.issued_on) : null
  const lines = [
    ['Sales on the invoice', p.sales_pence], ['Commission', p.commission_pence], ['Advertising', p.ads_pence], ['VAT', p.vat_pence], ['Invoice total', p.invoice_pence],
    ['Sales less the payout', p.sales_pence != null && p.payout_pence != null ? p.sales_pence - p.payout_pence : null],
  ].filter(([, v]) => v != null)
  return (
    <li className="p-3 space-y-2 text-sm" data-testid={'payout-' + p.number}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="flex-1 min-w-[10rem]">
          <span className="block font-semibold">{p.source_label}, {week}</span>
          {due && <span className="block text-muted-foreground">{due}</span>}
        </span>
        <Chip tone={tone}>{says}</Chip>
        <span className="text-base font-semibold tabular-nums">{p.payout_pence == null ? '' : m(p.payout_pence)}</span>
      </div>
      {p.in_bank_pence != null && <p className="text-muted-foreground">{m(p.in_bank_pence)} arrived on {day(p.in_bank_on)}{p.in_bank_by ? ', noted by ' + p.in_bank_by : ''}.</p>}
      {(lines.length > 0 || p.held) && (
        <details className="group">
          <summary className="min-h-[48px] inline-flex items-center cursor-pointer touch-manipulation font-semibold gap-1">The invoice <ChevronDown className="w-4 h-4 group-open:rotate-180" /></summary>
          <dl className="space-y-1 pb-1">
            {lines.map(([l, v]) => <div key={l} className="flex justify-between gap-3"><dt className="text-muted-foreground">{l}</dt><dd className="tabular-nums">{m(v)}</dd></div>)}
            {p.orders != null && <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Orders on the invoice</dt><dd className="tabular-nums">{p.orders}</dd></div>}
            {p.held && <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Orders held here for those days</dt><dd className="tabular-nums">{p.held.orders}{p.held.amount_pence == null ? '' : ', ' + m(p.held.amount_pence)}</dd></div>}
          </dl>
        </details>
      )}
      {canUse && !editing && !locked && (p.in_bank_pence != null
        ? <div className="flex flex-wrap gap-2"><Btn onClick={() => onEdit(true)}>Change it</Btn><Btn kind="quiet" busy={save.isPending} onClick={() => save.mutate(null)}>It hasn&apos;t arrived after all</Btn></div>
        : p.state !== 'none' && <Btn onClick={() => onEdit(true)} data-testid="payout-arrived">It arrived</Btn>)}
      {editing && <Arrived p={p} today={today} save={save} onCancel={() => { save.reset(); onEdit(false) }} />}
      {!editing && <ErrorNote error={save.error} />}
    </li>
  )
}

function Arrived({ p, today, save, onCancel }) {
  const first = p.in_bank_pence ?? p.payout_pence
  const [amount, setAmount] = useState(first == null ? null : pounds(first))
  const [date, setDate] = useState(p.in_bank_on || (p.payout_on && p.payout_on <= today ? p.payout_on : today))
  const ready = amount != null && amount !== ''
  return (
    <div className="rounded-lg bg-muted p-3 space-y-3" data-testid="payout-form">
      <div className="flex flex-wrap gap-3">
        <Field label="What arrived"><NumberBox value={amount} onChange={setAmount} decimals={2} ariaLabel="What arrived in the bank" /></Field>
        <Field label="On" group><DateButton value={date} onChange={setDate} max={today} label="The day it arrived" /></Field>
      </div>
      <ErrorNote error={save.error} />
      <div className="flex flex-wrap gap-2">
        <Btn kind="main" disabled={!ready} busy={save.isPending} onClick={() => save.mutate({ amount: Number(amount), date })}>Save</Btn>
        <Btn onClick={onCancel}>Cancel</Btn>
      </div>
    </div>
  )
}
