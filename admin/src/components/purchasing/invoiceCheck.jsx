// src/components/purchasing/invoiceCheck.jsx
//
// A supplier's invoice once the delivery is booked in (inventory wave 9, migration 411):
//
//   InvoiceCheck   on the order: whether the invoice adds up and agrees with what came
//                  (po.invoice_checks: shared/invoiceMatch.js, worked out by the API), what it
//                  owes, and asking for that credit (POST /purchasing/pos/:id/claims)
//   InvoiceFiles   an invoice's or credit note's photos and PDFs. They are private: fetched with
//                  the person's own login, never linked to
//   PricesToAdd    on the order: what was booked in without a price (PUT /purchasing/pos/:id/prices)
//   ToPrice        on Deliveries: the venue's deliveries still waiting for one

import { useEffect, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { CheckCircle2, ChevronRight, FileText } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Btn, Check, Chip, ErrorNote, Modal, Note, NumberBox, Pick, SaveRow, Section } from '@/components/kit'
import { money } from '@/components/purchasing/shared'
import { fmtNum, itsName } from '@shared/procurement.js'
import { creditWords } from '@shared/invoiceMatch.js'
import { count, invoiceSays, packWords } from './deliveryWords'

// ── The files ──────────────────────────────────────────────────

export function InvoiceFiles({ id, files }) {
  const api = useApi()
  const [open, setOpen] = useState(null)   // { name, url }
  const get = useMutation({
    mutationFn: async f => {
      const path = `/purchasing/invoices/${id}/files/${f.n}`
      if (f.media_type === 'application/pdf') { await api.download(path, f.name || 'invoice.pdf'); return null }
      return { name: f.name || 'Page ' + (f.n + 1), url: URL.createObjectURL(await api.blob(path)) }
    },
    onSuccess: setOpen,
  })
  useEffect(() => () => { if (open) URL.revokeObjectURL(open.url) }, [open])
  if (!files?.length) return null
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {files.map(f => (
          <Btn key={f.n} className="max-w-full" busy={get.isPending && get.variables?.n === f.n} onClick={() => get.mutate(f)} data-testid="invoice-file">
            <FileText className="w-4 h-4 shrink-0" /><span className="truncate">{f.name || `Page ${f.n + 1}`}</span>
          </Btn>
        ))}
      </div>
      <ErrorNote error={get.error} />
      {open && (
        <Modal title={open.name} onClose={() => setOpen(null)} dirty={false} testid="invoice-picture">
          <img src={open.url} alt={open.name} className="w-full h-auto rounded-lg border" />
        </Modal>
      )}
    </>
  )
}

// ── What an invoice owes ───────────────────────────────────────

function OneCheck({ po, check, mayAsk, maySend, onAsked }) {
  const api = useApi()
  const prices = !!po.show_prices
  const open = check.credits.filter(c => !c.asked)
  // What may only be something that isn't stock (maybe) starts unticked: never asked for by itself.
  const [ticks, setTicks] = useState({})
  const on = c => ticks[c.key] ?? !c.maybe
  const picked = open.filter(on)
  const ask = useMutation({
    mutationFn: () => api.post(`/purchasing/pos/${po.id}/claims`, { invoice_id: check.invoice_id, items: picked.map(c => ({ key: c.key, net: c.net })) }),
    onSuccess: onAsked,
  })
  const sum = picked.reduce((n, c) => n + (c.net || 0), 0)
  const says = invoiceSays(check, prices ? money : null)
  return (
    <div className="space-y-3" data-testid="invoice-check">
      {check.agrees
        ? <p className="flex items-center gap-2 text-sm text-emerald-800"><CheckCircle2 className="w-4 h-4 shrink-0" />{says}</p>
        : <p className="text-sm font-semibold" data-testid="invoice-check-says">{says}</p>}
      {check.credits.length > 0 && (
        <div className="rounded-xl border bg-background divide-y">
          {check.credits.map(c => (
            <div key={c.key} className="px-4 py-2 flex items-center gap-3 min-h-[56px]" data-testid="invoice-credit" data-key={c.key}>
              <div className="flex-1 min-w-0">
                {c.asked || !prices || !mayAsk
                  ? <><p className="text-sm font-semibold">{c.name}</p><p className="text-[13px] text-muted-foreground">{prices ? creditWords(c, money) : c.words}</p></>
                  : <Check checked={on(c)} onChange={v => setTicks(t => ({ ...t, [c.key]: v }))} disabled={ask.isPending}
                    label={c.name} hint={creditWords(c, money) + (c.pack_label && c.line_id ? ', ' + packWords(c.pack_label) : '')} />}
              </div>
              {c.asked && <Chip tone={c.asked.status === 'credited' ? 'done' : c.asked.status === 'refused' ? 'late' : 'info'}>{c.asked.status === 'credited' ? 'Credited' : c.asked.status === 'refused' ? 'Refused' : 'Asked for'}</Chip>}
              {prices && <span className="text-sm font-semibold tabular-nums shrink-0">{money(c.net)}</span>}
            </div>
          ))}
        </div>
      )}
      {prices && mayAsk && open.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <Btn kind="next" busy={ask.isPending} disabled={!picked.length} onClick={() => ask.mutate()} data-testid="invoice-ask">
            {picked.length ? `Ask for ${money(sum)} back` : 'Tick what to ask for'}
          </Btn>
          <p className="text-[13px] text-muted-foreground flex-1 min-w-[14rem]">Before VAT. {maySend ? `It makes a credit request to send to ${po.supplier_name}. We remind you until their credit note comes.` : `It makes a credit request. Someone with Order approval then sends it to ${po.supplier_name}.`}</p>
        </div>
      )}
      {!prices && check.credits.length > 0 && <p className="text-[13px] text-muted-foreground">Someone who sees the prices asks for the credit.</p>}
      <ErrorNote error={ask.error} />
    </div>
  )
}

/** onAsked(return): the credit request made. */
export function InvoiceCheck({ po, mayAsk, maySend, onAsked }) {
  const checks = po.invoice_checks || []
  if (!checks.length) return null
  return (
    <Section title="Does the invoice agree?" testid="po-invoice-check">
      {checks.map(c => (
        <div key={c.invoice_id} className="space-y-2">
          {checks.length > 1 && <h4 className="text-sm font-bold">{c.invoice_number ? 'Invoice ' + c.invoice_number : 'Invoice with no number'}</h4>}
          <OneCheck po={po} check={c} mayAsk={mayAsk} maySend={maySend} onAsked={onAsked} />
        </div>
      ))}
    </Section>
  )
}

// ── Prices added later ─────────────────────────────────────────

/** onSaved(): the order is to be read again. */
export function PricesToAdd({ po, mayAdd, onSaved }) {
  const api = useApi()
  const missing = po.lines.filter(l => l.price_missing && Number(l.received_qty) > 0)
  const [typed, setTyped] = useState({})
  const [vat, setVat] = useState({})
  const vatOf = l => vat[l.id] ?? Number(l.vat_rate) ?? 0
  const given = missing.filter(l => typed[l.id] != null)
  const save = useMutation({
    mutationFn: lines => api.put(`/purchasing/pos/${po.id}/prices`, { lines }),
    onSuccess: () => { setTyped({}); onSaved() },
  })
  if (!missing.length || po.status !== 'received') return null
  if (!po.show_prices || !mayAdd) {
    return <Note tone="info" testid="po-no-price">{count(missing.length, 'item')} came without a price. Someone who sees the prices adds {missing.length === 1 ? 'it' : 'them'}.</Note>
  }
  return (
    <Section title={missing.length === 1 ? 'A price to add' : 'Prices to add'} hint="Booked in without one. Until then it isn't in what you pay on average, and stock of it has no value." testid="po-prices-to-add">
      <div className="divide-y rounded-xl border bg-background">
        {missing.map(l => (
          <div key={l.id} className="flex flex-wrap items-center gap-3 px-4 py-2" data-testid="price-to-add">
            <span className="flex-1 min-w-[10rem]">
              <span className="block text-sm font-semibold">{l.item_name}</span>
              <span className="block text-[13px] text-muted-foreground">{fmtNum(l.received_qty)} came, {packWords(l.pack_label)}</span>
            </span>
            <span className="flex items-center gap-2 text-sm">£<NumberBox value={typed[l.id] ?? null} decimals={2} min={0} max={1000000} disabled={save.isPending} className="w-28"
              onChange={v => setTyped(t => ({ ...t, [l.id]: v }))} ariaLabel={`Price of one ${packWords(l.pack_label)} of ${l.item_name}, before VAT`} />each, before VAT</span>
            <Pick value={String(vatOf(l))} disabled={save.isPending} onChange={v => setVat(t => ({ ...t, [l.id]: Number(v) }))} label={'VAT on ' + l.item_name}
              options={[...new Set([0, 5, 20, vatOf(l)])].sort((a, b) => a - b).map(r => ({ value: String(r), label: r ? r + '% VAT' : 'No VAT' }))} />
          </div>
        ))}
      </div>
      <SaveRow dirty={given.length > 0} mutation={save} onSave={() => save.mutate(given.map(l => ({ id: l.id, price: typed[l.id], vat_rate: vatOf(l) })))} label={given.length > 1 ? 'Save the prices' : 'Save the price'} testid="prices-save" />
    </Section>
  )
}

export function ToPrice({ venueId, onOpen }) {
  const api = useApi()
  const { data } = useQuery({ queryKey: ['purchase-orders', venueId, 'to-price'], queryFn: () => api.get(`/purchasing/venues/${venueId}/to-price`) })
  if (!data?.length) return null
  return (
    <Section title="Waiting for a price" hint="Booked in without an order by someone who didn't know what it cost." bodyClass="p-0" testid="pos-to-price">
      <div className="divide-y">
        {data.map(p => (
          <Btn key={p.id} kind="quiet" className="w-full h-auto min-h-[56px] justify-between rounded-none text-left" onClick={() => onOpen(p.id)} data-testid="to-price-row">
            <span className="min-w-0"><span className="block text-base font-semibold text-foreground">{p.supplier_name}</span>
              <span className="block text-sm font-normal text-muted-foreground">{itsName(p)}, {count(p.items, 'item')} without a price</span></span>
            <ChevronRight className="w-4 h-4 shrink-0" />
          </Btn>
        ))}
      </div>
    </Section>
  )
}
