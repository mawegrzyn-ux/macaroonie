// src/components/purchasing/items/SupplierDrawer.jsx
//
// One supplier, open beside the list (/suppliers?supplier=<id>):
//   Orders        how orders reach it (email with a PDF or Excel copy, or print /
//                 Excel / PDF for staff to send), its delivery days, by when to
//                 order, minimum, delivery charge, whether marking an order sent
//                 needs its reference, the layout of its quick order (QuickLayout.jsx)
//   Closed days   closures.jsx (migration 407)
//   Venues        each venue's account number, and what else differs there:
//                 delivery days, order time, the drivers' phone, slot and
//                 instructions (migration 233), each opened in a window
//   Contact       name, contact, addresses, the group's own fields, in use,
//                 deleting it
//   Items         what it sells, each opening its item
// A part holding something not saved asks before another part or the way out
// drops it (SaveRow's dirty, useLeaveQuestion()). API: routes/suppliers.js.
// PUT /suppliers/:id/venues replaces every venue's row, so a change at one venue
// sends the others back whole, as stored (venueRow()).

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, ChevronRight } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useVenues, hhmm } from '@/components/staff/shared'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { Btn, Check, Chip, ConfirmDelete, Drawer, ErrorNote, Field, Modal, NumberBox, Pick, SaveRow, Section, Segmented, Tabs, btnCls, inputCls } from '@/components/kit'
import { CodeTag, DayPicker, money } from '@/components/purchasing/shared'
import { ClosuresCard } from '@/components/purchasing/closures'
import { CustomFieldsCard } from '@/components/forms/CustomFields'
import { QuickLayout } from '@/components/purchasing/items/QuickLayout'
import { Spinner, useEdits } from '@/components/purchasing/items/parts'
import { ORDER_TIMES, SEND_METHODS, noticeWords, quickLayoutProblem } from '@shared/procurement.js'
import { CREDIT_OVERDUE_DAYS } from '@shared/returns.js'
import { count, daysWords, deliveryExample, deliverySays, orderBy, packWords, perWords, venueSays } from '@/components/purchasing/itemWords'

const METHOD_TEXT = {
  email: 'Emailed to them as soon as the order is sent.',
  print: 'Staff print the order and hand it over.',
  excel: 'Staff download an Excel file, to put on the supplier\'s website.',
  pdf: 'Staff download a PDF and send it themselves.',
}
/** Days' notice as choices, up to the 30 the API takes. */
const NOTICE = Array.from({ length: 31 }, (_, n) => ({ value: String(n), label: noticeWords(n) }))

export function SupplierDrawer({ id, canEdit, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const leave = useLeaveQuestion()
  const [part, setPart] = useState('orders')
  const { data: s, isLoading, error } = useQuery({ queryKey: ['supplier', id], queryFn: () => api.get(`/suppliers/${id}`) })
  const { data: venues = [] } = useVenues()
  const refresh = saved => {
    if (saved?.id) qc.setQueryData(['supplier', saved.id], saved)
    qc.invalidateQueries({ queryKey: ['suppliers'] })
  }
  if (!s) {
    return (
      <Drawer wide title="Supplier" onClose={onClose} dirty={false}>
        {isLoading ? <Spinner /> : <ErrorNote error={error?.status === 404 ? 'This supplier isn\'t here any more.' : error} />}
      </Drawer>
    )
  }
  const tabs = [
    { key: 'orders', label: 'Orders' }, { key: 'closed', label: 'Closed days' }, ...(venues.length ? [{ key: 'venues', label: 'Venues' }] : []),
    { key: 'contact', label: 'Contact' }, { key: 'items', label: 'Items', count: s.quotes.length },
  ]
  return (
    <Drawer wide title={s.name} subtitle={(s.is_active ? '' : 'Switched off. ') + deliverySays(s)} onClose={() => leave(onClose)} dirty={false}>
      <Tabs value={part} tabs={tabs} onChange={k => { if (k !== part) leave(() => setPart(k)) }} label={s.name} testid="supplier-parts" />
      {part === 'orders' && <Ordering s={s} canEdit={canEdit} onSaved={refresh} />}
      {part === 'closed' && <ClosuresCard s={s} canEdit={canEdit} onSaved={refresh} />}
      {part === 'venues' && <Venues s={s} venues={venues} canEdit={canEdit} onSaved={refresh} />}
      {part === 'contact' && (
        <>
          <Contact s={s} canEdit={canEdit} onSaved={refresh} />
          <CustomFieldsCard objectKey="purchasing.suppliers" values={s.custom} canEdit={canEdit}
            onSave={async custom => refresh(await api.patch(`/suppliers/${s.id}`, { custom }))} />
          {canEdit && <DeleteSupplier s={s} onDeleted={onClose} />}
        </>
      )}
      {part === 'items' && <Items s={s} />}
    </Drawer>
  )
}

/** A form over some of the supplier's fields, saved together: PATCH /suppliers/:id with all of them. */
function useSupplierForm(s, stored, onSaved) {
  const api = useApi()
  const form = useEdits(stored)
  const save = useMutation({
    mutationFn: sent => api.patch(`/suppliers/${s.id}`, sent),
    onSuccess: (saved, sent) => { onSaved(saved); form.settle(sent) },
  })
  return { ...form, save }
}

function Ordering({ s, canEdit, onSaved }) {
  const { f, set, dirty, save } = useSupplierForm(s, {
    send_method: s.send_method, email_attachment: s.email_attachment, delivery_days: s.delivery_days, cutoff_time: s.cutoff_time ? hhmm(s.cutoff_time) : null,
    lead_days: s.lead_days, min_order: s.min_order, delivery_charge: s.delivery_charge, ref_required: s.ref_required, credit_days: s.credit_days, quick_order: s.quick_order ?? null,
  }, onSaved)
  const off = !canEdit
  return (
    <>
      <Section title="When they deliver" testid="supplier-delivery">
        <Field label="They deliver on" group hint={f.delivery_days?.length ? null : 'None picked: any day.'}>
          <DayPicker value={f.delivery_days} disabled={off} onChange={v => set('delivery_days', v)} />
        </Field>
        <OrderByRow value={f} disabled={off} onTime={v => set('cutoff_time', v)} onNotice={v => set('lead_days', v)} />
        <p className="text-sm font-medium" data-testid="supplier-says">{deliverySays(f)} <span className="font-normal text-muted-foreground">{deliveryExample(f)}</span></p>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Minimum order, before VAT (£)" hint="An order under it says so. Empty: none.">
            <Amount value={f.min_order} disabled={off} onChange={v => set('min_order', v)} label="Minimum order (£)" />
          </Field>
          <Field label="Delivery charge (£)" hint="Added to each order. Empty: none.">
            <Amount value={f.delivery_charge} disabled={off} onChange={v => set('delivery_charge', v)} label="Delivery charge (£)" />
          </Field>
        </div>
      </Section>
      <Section title="How orders reach them">
        <Field label="Orders go by" group hint={METHOD_TEXT[f.send_method]}>
          <Segmented label="Orders go by" value={f.send_method} disabled={off} onChange={v => set('send_method', v)} options={SEND_METHODS.map(m => ({ value: m.key, label: m.label }))} />
        </Field>
        {f.send_method === 'email' && (
          <>
            {!s.email && <p className="text-sm text-amber-800">There is no email address for orders yet. Add it under Contact.</p>}
            <Field label="With the order attached as" group>
              <Segmented label="With the order attached as" value={f.email_attachment} disabled={off} onChange={v => set('email_attachment', v)}
                options={[{ value: 'pdf', label: 'PDF' }, { value: 'excel', label: 'Excel' }, { value: 'none', label: 'Nothing' }]} />
            </Field>
          </>
        )}
        <Check checked={!!f.ref_required} disabled={off} onChange={v => set('ref_required', v)} label="They give a reference for each order"
          hint="Staff have to type it in when they mark an order as sent. It is there for chasing the order and checking the invoice." />
      </Section>
      <QuickLayout s={s} value={f.quick_order} disabled={off} onChange={v => set('quick_order', v)} />
      <Section title="When something was wrong">
        <Field label="Days their credit notes may take" hint={`After that we remind you to chase it. Empty: ${CREDIT_OVERDUE_DAYS} days.`}>
          {off ? <span className="block text-sm font-medium min-h-[1.5rem]">{f.credit_days ?? CREDIT_OVERDUE_DAYS}</span>
            : <span data-testid="supplier-credit-days"><NumberBox value={f.credit_days} onChange={v => set('credit_days', v)} min={1} max={180} ariaLabel="Days their credit notes may take" className="w-32" /></span>}
        </Field>
      </Section>
      {canEdit && <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate(f)} label="Save changes" testid="supplier-ordering-save"
        disabled={!!quickLayoutProblem(f.quick_order)} refused={quickLayoutProblem(f.quick_order) ? <span className="text-amber-800">{quickLayoutProblem(f.quick_order)}.</span> : null} />}
    </>
  )
}

/** "Order by [14:00] [the day before]", as two lists in a sentence. */
function OrderByRow({ value, disabled, onTime, onNotice, timeLabel = 'Order by' }) {
  return (
    <Field label="Order by" group>
      <div className="flex flex-wrap items-center gap-2">
        <OptionalTime value={value.cutoff_time} disabled={disabled} label={timeLabel} none="Any time" onChange={onTime} />
        <Pick value={String(value.lead_days ?? 1)} disabled={disabled} onChange={v => onNotice(Number(v))} label="How long before the delivery" options={NOTICE} />
      </div>
    </Field>
  )
}

/** An amount of money that may be left empty; read only when it can't be changed (the kit's box has no such state). */
function Amount({ value, onChange, disabled, label }) {
  if (disabled) return <span className="block text-sm font-medium tabular-nums min-h-[1.5rem]">{value == null ? 'None' : money(value)}</span>
  return <NumberBox value={value} onChange={onChange} decimals={2} ariaLabel={label} className="w-32" />
}

function Contact({ s, canEdit, onSaved }) {
  const keys = ['name', 'contact_name', 'phone', 'email', 'cc_emails', 'website', 'account_ref', 'notes', 'is_active']
  const { f, set, dirty, save } = useSupplierForm(s, Object.fromEntries(keys.map(k => [k, s[k] ?? (k === 'is_active' ? true : '')])), onSaved)
  const box = (k, label, hint, more = {}) => (
    <Field label={label} hint={hint}><input className={inputCls} value={f[k]} disabled={!canEdit} onChange={e => set(k, e.target.value)} {...more} /></Field>
  )
  return (
    <Section title="How to reach them" testid="supplier-contact">
      {box('name', 'Name')}
      <div className="grid sm:grid-cols-2 gap-3">
        {box('contact_name', 'Who to ask for')}
        {box('phone', 'Phone', null, { type: 'tel', inputMode: 'tel' })}
        {box('email', 'Email for orders', null, { type: 'email' })}
        {box('cc_emails', 'Send a copy to', 'More than one: put commas between them.')}
        {box('website', 'Website')}
        {box('account_ref', 'Your account number', 'A venue can have its own, under Venues.')}
      </div>
      <Field label="Notes"><textarea rows={2} className={cn(inputCls, 'h-auto py-2')} value={f.notes} disabled={!canEdit} onChange={e => set('notes', e.target.value)} /></Field>
      <Check checked={f.is_active} disabled={!canEdit} onChange={v => set('is_active', v)} label="In use" hint="Off: nothing is ordered from them. Their prices and past orders stay." />
      {canEdit && (
        <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate(f)} label="Save changes" disabled={!f.name.trim()}
          refused={!f.name.trim() ? <span className="text-amber-800">Give it a name.</span> : null} testid="supplier-contact-save" />
      )}
    </Section>
  )
}

function DeleteSupplier({ s, onDeleted }) {
  const api = useApi()
  const qc = useQueryClient()
  const del = useMutation({
    mutationFn: () => api.delete(`/suppliers/${s.id}`),
    onSuccess: () => { for (const k of ['suppliers', 'inv-items', 'inv-item']) qc.invalidateQueries({ queryKey: [k] }) },
  })
  if (s.po_count > 0) return <p className="text-sm text-muted-foreground">It has {count(s.po_count, 'order')}, so it can&apos;t be deleted. Switch it off instead.</p>
  return (
    <div className="space-y-2">
      <div className="flex justify-end">
        <ConfirmDelete text="Delete this supplier" label="Delete supplier" confirmLabel="Yes, delete it" disabled={del.isPending} onConfirm={() => del.mutate(undefined, { onSuccess: onDeleted })}
          message={s.quotes.length ? 'Its ' + count(s.quotes.length, 'price') + (s.quotes.length === 1 ? ' goes' : ' go') + ' with it.' : null} />
      </div>
      <ErrorNote error={del.error} />
    </div>
  )
}

function Items({ s }) {
  return (
    <Section title="What they sell" bodyClass="p-0" actions={<Link to="/inventory" className={btnCls('plain')}>Items and prices<ArrowRight className="w-4 h-4" /></Link>}>
      {!s.quotes.length ? (
        <p className="px-4 pb-4 text-sm">Nothing yet. On Items and prices, open an item and add their price, or import their price list.</p>
      ) : (
        <div className="divide-y border-t">
          {s.quotes.map(q => (
            <Link key={q.id} to={`/inventory?item=${q.item_id}`} className="flex items-center gap-3 px-4 py-2 min-h-[60px] hover:bg-accent touch-manipulation" data-testid="supplier-product">
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-semibold break-words">{q.item_name}{(!q.is_active || !q.item_active) && <Chip className="ml-2">Switched off</Chip>}</span>
                <span className="block text-[13px] text-muted-foreground">{[q.product_name, packWords(q)].filter(Boolean).join(', ')} <CodeTag code={q.supplier_code} /></span>
              </span>
              <span className="text-right tabular-nums">
                <span className="block text-sm font-semibold">{money(q.price)}</span>
                <span className="block text-[13px] text-muted-foreground">{perWords(q.price, q.pack_base_qty, q.base_unit)}</span>
              </span>
              <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
            </Link>
          ))}
        </div>
      )}
    </Section>
  )
}

// ── One venue's own settings ─────────────────────────────────

/** A venue's row as the form holds it and PUT .../venues takes it: every field, also the ones nobody set. */
const venueRow = (s, venueId) => {
  const row = s.venues.find(x => x.venue_id === venueId)
  return {
    account_ref: row?.account_ref || '', delivery_days: row?.delivery_days ?? null,
    cutoff_time: row?.cutoff_time ? hhmm(row.cutoff_time) : null, lead_days: row?.lead_days ?? null,
    delivery_phone: row?.delivery_phone || '', driver_instructions: row?.driver_instructions || '',
    slot_from: row?.slot_from ? hhmm(row.slot_from) : null, slot_to: row?.slot_to ? hhmm(row.slot_to) : null,
  }
}

function Venues({ s, venues, canEdit, onSaved }) {
  const [open, setOpen] = useState(null)
  const venue = venues.find(v => v.id === open)
  return (
    <Section title="Each venue with them" hint="Its account number, and anything they do differently there. It goes on that venue's orders." bodyClass="p-0">
      <div className="divide-y border-t">
        {venues.map(v => (
          // kit-ok: a whole row that opens a venue's settings
          <button key={v.id} type="button" onClick={() => setOpen(v.id)} data-testid="supplier-venue" data-venue={v.id}
            className="w-full flex items-center gap-3 px-4 py-2 min-h-[64px] text-left hover:bg-accent touch-manipulation">
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-semibold">{v.name}</span>
              <span className="block text-[13px] text-muted-foreground break-words">{venueSays(s.venues.find(x => x.venue_id === v.id), s)}</span>
            </span>
            <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
          </button>
        ))}
      </div>
      {venue && <VenueWindow key={venue.id} s={s} venue={venue} venues={venues} canEdit={canEdit} onSaved={onSaved} onClose={() => setOpen(null)} />}
    </Section>
  )
}

function VenueWindow({ s, venue, venues, canEdit, onSaved, onClose }) {
  const api = useApi()
  const { f: row, set, dirty, settle } = useEdits(venueRow(s, venue.id))
  // A slot must end after it starts (the API checks the same).
  const badSlot = !!(row.slot_from && row.slot_to && row.slot_from >= row.slot_to)
  const save = useMutation({
    mutationFn: sent => api.put(`/suppliers/${s.id}/venues`, { venues: venues.map(v => ({ venue_id: v.id, ...(v.id === venue.id ? sent : venueRow(s, v.id)) })) }),
    onSuccess: (saved, sent) => { onSaved(saved); settle(sent) },
  })
  const own = { days: row.delivery_days != null, by: !!row.cutoff_time || row.lead_days != null }
  const pick = (is, onChange, label, same) => (
    <Segmented label={label} value={is ? 'own' : 'same'} disabled={!canEdit} onChange={onChange} options={[{ value: 'same', label: 'As the rest: ' + same }, { value: 'own', label: 'Its own' }]} />
  )
  return (
    <Modal title={s.name + ' at ' + venue.name} onClose={onClose} dirty={canEdit && dirty} testid="supplier-venue-window"
      footer={canEdit && <>
        <Btn kind="main" disabled={!dirty || badSlot} busy={save.isPending} onClick={() => save.mutate(row, { onSuccess: onClose })} data-testid="supplier-venue-save">Save changes</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
        {save.error && <div className="basis-full"><ErrorNote error={save.error} /></div>}
      </>}>
      <Field label="Account number" hint={s.account_ref ? 'Empty: ' + s.account_ref + ', as the rest.' : null}>
        <input className={inputCls} value={row.account_ref} disabled={!canEdit} onChange={e => set('account_ref', e.target.value)} data-testid="supplier-venue-account" />
      </Field>
      <Field label="They deliver there on" group>
        <div className="space-y-2">
          {pick(own.days, m => set('delivery_days', m === 'own' ? (s.delivery_days || []) : null), 'Delivery days', daysWords(s.delivery_days))}
          {own.days && <DayPicker value={row.delivery_days} disabled={!canEdit} onChange={d => set('delivery_days', d)} />}
        </div>
      </Field>
      <Field label="Order by, for this venue" group>
        <div className="space-y-2">
          {pick(own.by, m => {
            set('cutoff_time', m === 'own' && s.cutoff_time ? hhmm(s.cutoff_time) : null)
            set('lead_days', m === 'own' ? (s.lead_days ?? 1) : null)
          }, 'Order by', orderBy(s).replace(/^Order (by )?/, ''))}
          {own.by && (
            <div className="flex flex-wrap items-center gap-2">
              {/* A venue with no time of its own takes the supplier's. */}
              <OptionalTime value={row.cutoff_time} disabled={!canEdit} label="Order by" none={s.cutoff_time ? hhmm(s.cutoff_time) + ', as the rest' : 'Any time'} onChange={t => set('cutoff_time', t)} />
              <Pick value={row.lead_days == null ? '' : String(row.lead_days)} disabled={!canEdit} onChange={v => set('lead_days', v === '' ? null : Number(v))} label="How long before the delivery"
                options={[{ value: '', label: noticeWords(s.lead_days) + ', as the rest' }, ...NOTICE]} />
            </div>
          )}
        </div>
      </Field>
      <Field label="Drivers may come" group error={badSlot ? 'The end has to be after the start.' : null}>
        <div className="flex flex-wrap gap-2 items-center" data-testid={badSlot ? 'supplier-venue-slot-problem' : undefined}>
          <span className="text-sm">from</span>
          <OptionalTime value={row.slot_from} disabled={!canEdit} label={'Drivers may come to ' + venue.name + ' from'} none="Any time" onChange={t => set('slot_from', t)} />
          <span className="text-sm">until</span>
          <OptionalTime value={row.slot_to} disabled={!canEdit} label={'Drivers may come to ' + venue.name + ' until'} none="Any time" onChange={t => set('slot_to', t)} />
        </div>
      </Field>
      <Field label="Phone for the driver" hint={'Empty: the venue\'s own phone.'}>
        <input type="tel" inputMode="tel" className={inputCls} value={row.delivery_phone} disabled={!canEdit} maxLength={60} data-testid="supplier-venue-phone" onChange={e => set('delivery_phone', e.target.value)} />
      </Field>
      <Field label="Instructions for the driver" hint="They start the note on this venue's orders and print on them.">
        <textarea rows={2} className={cn(inputCls, 'h-auto py-2')} value={row.driver_instructions} disabled={!canEdit} maxLength={1000}
          data-testid="supplier-venue-instructions" placeholder={canEdit ? 'Back door on Mill Lane, ring the bell' : undefined} onChange={e => set('driver_instructions', e.target.value)} />
      </Field>
    </Modal>
  )
}

/** A time on the quarter hour, or none. */
function OptionalTime({ value, onChange, disabled, label, none }) {
  const v = value ? hhmm(value) : ''
  return (
    <Pick value={v} disabled={disabled} label={label} onChange={t => onChange(t || null)} className="tabular-nums"
      options={[{ value: '', label: none }, ...(v && !ORDER_TIMES.includes(v) ? [v, ...ORDER_TIMES] : ORDER_TIMES).map(t => ({ value: t, label: t }))]} />
  )
}
