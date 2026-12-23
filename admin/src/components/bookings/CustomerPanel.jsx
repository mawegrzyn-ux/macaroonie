// src/components/bookings/CustomerPanel.jsx
//
// One customer, beside the list or over it (pages/Customers.jsx): who they
// are, how often they have been, their bookings (each opens), the newsletter,
// and what privacy law asks for. Customers = View: the same, nothing changes.
// A visit is a booking whose time has passed and that wasn't cancelled or a no
// show, plus the visits counted before Macaroonie (visit_count).

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { ArrowRight, Download, Mail, Newspaper, Pencil, Phone, ShieldAlert, StickyNote, Trash2, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { cn, STATUS_LABELS, STATUS_COLOURS } from '@/lib/utils'
import { Ask, Btn, Drawer, ErrorNote, Field, IconBtn, Note, NumberBox, inputCls } from '@/components/kit'
import { useLeaveQuestion, useUnsavedWork } from '@/components/layout/leaveGuard'
import { CustomFieldsCard } from '@/components/forms/CustomFields'
import { guestsText } from '@/components/bookings/bookingText'
import { safeZone } from '@/components/bookings/venueTime'

const day = iso => format(parseISO(iso), 'd MMM yyyy')
const when = b => new Date(b.starts_at).toLocaleString('en-GB', { timeZone: safeZone(b.venue_timezone), weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many)

/** "12 visits, 1 no show. Next: Fri 8 Jan 2027, 19:00." */
export function visitsText(c, now = Date.now()) {
  const list = c.bookings ?? []
  const n = s => list.filter(b => b.status === s).length
  const been = list.filter(b => !['cancelled', 'no_show'].includes(b.status) && Date.parse(b.starts_at) <= now).length + (c.visit_count ?? 0)
  const next = list.filter(b => !['cancelled', 'no_show', 'checked_out'].includes(b.status) && Date.parse(b.starts_at) > now).sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))[0]
  return [been ? plural(been, 'visit', 'visits') : 'No visits yet', n('cancelled') && plural(n('cancelled'), 'cancelled', 'cancelled'), n('no_show') && plural(n('no_show'), 'no show', 'no shows')].filter(Boolean).join(', ')
    + '.' + (next ? ' Next: ' + when(next) + '.' : '')
}

export default function CustomerPanel({ customer, inlineMode, onClose, onGone }) {
  const leave = useLeaveQuestion()
  const says = customer.is_anonymised ? 'Erased' : visitsText(customer)
  const body = <Details customer={customer} onGone={onGone} />
  // What isn't saved says so (useUnsavedWork): every way out asks then, and only then.
  if (!inlineMode) return <Drawer title={customer.name} subtitle={says} dirty={false} onClose={() => leave(onClose)}>{body}</Drawer>
  return (
    <aside className="h-full w-full bg-background flex flex-col overflow-hidden" aria-label={customer.name} data-testid="customer-panel"
      onKeyDown={e => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); leave(onClose) } }}>
      <div className="flex items-start gap-2 pl-5 pr-2 pt-3 pb-2 shrink-0">
        <div className="flex-1 min-w-0 pt-1.5">
          <h2 className="text-xl font-extrabold leading-tight break-words" data-testid="customer-name">{customer.name}</h2>
          <p className="text-sm text-muted-foreground mt-1" data-testid="customer-visits">{says}</p>
        </div>
        <IconBtn icon={X} label="Close" onClick={() => leave(onClose)} />
      </div>
      <div className="flex-1 overflow-y-auto px-5 pb-6 pt-2 space-y-5">{body}</div>
    </aside>
  )
}

function Details({ customer: c, onGone }) {
  const api = useApi()
  const qc = useQueryClient()
  const { canManage, isOwner } = usePermission('customers')
  const { canView: seesBookings } = usePermission('bookings')
  const [editing, setEditing] = useState(false)
  const fresh = () => qc.invalidateQueries({ queryKey: ['customers'] })
  if (c.is_anonymised) return <Note className="flex items-center gap-2"><ShieldAlert className="w-5 h-5 shrink-0" /> This person asked to be forgotten. Their name and details are gone; their bookings stay in the figures.</Note>
  return (
    <>
      <div className="rounded-xl bg-muted p-4">
        {editing ? <Edit customer={c} onDone={() => setEditing(false)} /> : (
          <div className="flex items-start gap-3">
            <div className="flex-1 min-w-0 space-y-2 text-base" data-testid="customer-contact">
              <p className="flex items-center gap-3"><Phone className="w-5 h-5 shrink-0 text-muted-foreground" />{c.phone || <span className="text-muted-foreground">No phone</span>}</p>
              <p className="flex items-center gap-3 break-all"><Mail className="w-5 h-5 shrink-0 text-muted-foreground" />{c.email || <span className="text-muted-foreground">No email</span>}</p>
              {(c.notes || canManage) && <p className="flex items-start gap-3"><StickyNote className="w-5 h-5 mt-0.5 shrink-0 text-muted-foreground" />{c.notes ? <span className="whitespace-pre-wrap break-words min-w-0">{c.notes}</span> : <span className="text-muted-foreground">No note</span>}</p>}
            </div>
            {canManage && <Btn onClick={() => setEditing(true)} data-testid="customer-edit"><Pencil className="w-4 h-4" /> Change</Btn>}
          </div>
        )}
      </div>

      {(c.bookings ?? []).length > 0 && (
        <section className="space-y-2">
          <h3 className="text-lg font-extrabold">Bookings</h3>
          <ul className="rounded-xl border divide-y overflow-hidden" data-testid="customer-bookings">
            {c.bookings.slice(0, 20).map(b => <li key={b.id}><Visit booking={b} link={seesBookings} /></li>)}
          </ul>
          {c.bookings.length > 20 && <p className="text-sm text-muted-foreground">The latest 20 of {c.bookings.length}.</p>}
        </section>
      )}

      <CustomFieldsCard objectKey="guests.customers" values={c.custom} canEdit={canManage}
        onSave={async custom => { await api.patch('/customers/' + c.id, { custom }); fresh() }} />
      <Newsletter customer={c} canManage={canManage} onDone={fresh} />
      {canManage && <Privacy customer={c} isOwner={isOwner} onGone={onGone} />}
      <p className="text-sm text-muted-foreground">On the list since {day(c.created_at)}.</p>
    </>
  )
}

function Visit({ booking: b, link }) {
  const inside = (
    <>
      <span className="flex-1 min-w-0">
        <span className="block text-base font-semibold">{when(b)}</span>
        <span className="block text-sm text-muted-foreground truncate">{guestsText(b.covers)}{b.venue_name && ', ' + b.venue_name}</span>
      </span>
      <span className={cn('shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold', STATUS_COLOURS[b.status] || 'bg-muted')}>{STATUS_LABELS[b.status] || b.status}</span>
      {link && <ArrowRight className="w-4 h-4 shrink-0 text-muted-foreground" />}
    </>
  )
  const look = 'flex items-center gap-3 px-4 py-2 min-h-[56px]'
  return link ? <Link to={'/bookings?booking=' + b.id} className={cn(look, 'hover:bg-accent touch-manipulation')}>{inside}</Link> : <div className={look}>{inside}</div>
}

function Edit({ customer: c, onDone }) {
  const api = useApi()
  const qc = useQueryClient()
  const [start] = useState(() => ({ name: c.name ?? '', phone: c.phone ?? '', email: c.email ?? '', notes: c.notes ?? '', visit_count: c.visit_count ?? 0 }))
  const [f, setF] = useState(start)
  const dirty = JSON.stringify(f) !== JSON.stringify(start)
  useUnsavedWork(dirty)
  const put = k => e => { const v = e.target.value; setF(x => ({ ...x, [k]: v })) }
  const save = useMutation({
    mutationFn: () => api.patch('/customers/' + c.id, {
      name: f.name.trim(), email: f.email.trim() || null, phone: f.phone.trim() || null, notes: f.notes.trim() || null, visit_count: f.visit_count ?? 0,
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['customers'] }); onDone() },
  })
  return (
    <form className="space-y-4" data-testid="customer-form" onSubmit={e => { e.preventDefault(); if (f.name.trim()) save.mutate() }}>
      <Field label="Name"><input value={f.name} onChange={put('name')} maxLength={200} className={inputCls} /></Field>
      <Field label="Phone"><input type="tel" inputMode="tel" value={f.phone} onChange={put('phone')} maxLength={30} className={inputCls} /></Field>
      <Field label="Email"><input type="email" inputMode="email" value={f.email} onChange={put('email')} className={inputCls} /></Field>
      <Field label="Note for staff" hint="Such as a favourite table, or an allergy."><textarea value={f.notes} onChange={put('notes')} rows={3} maxLength={2000} className={cn(inputCls, 'h-auto py-2')} /></Field>
      <Field group label="Visits before Macaroonie" hint="Added to the visits counted from bookings."><NumberBox value={f.visit_count} onChange={v => setF(x => ({ ...x, visit_count: v }))} ariaLabel="Visits before Macaroonie" /></Field>
      <ErrorNote error={save.error} />
      <div className="flex gap-2">
        <Btn kind="main" type="submit" busy={save.isPending} disabled={!dirty || !f.name.trim()}>Save</Btn>
        <Btn onClick={onDone}>Cancel</Btn>
      </div>
    </form>
  )
}

/** Guests put themselves on the newsletter (the tick when they order online); staff can only take someone off. */
function Newsletter({ customer: c, canManage, onDone }) {
  const api = useApi()
  const [asking, setAsking] = useState(false)
  const off = useMutation({ mutationFn: () => api.post(`/customers/${c.id}/unsubscribe`, {}), onSuccess: () => { setAsking(false); onDone() } })
  return (
    <section className="space-y-2" data-testid="customer-newsletter">
      <h3 className="text-lg font-extrabold">Newsletter</h3>
      {c.marketing_opt_in ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="flex-1 min-w-[12rem] flex items-center gap-2 text-base"><Newspaper className="w-5 h-5 text-muted-foreground" />
            Gets it{c.marketing_opt_in_at && ', since ' + day(c.marketing_opt_in_at)}{c.marketing_opt_in_source === 'web_order' && ' (asked when ordering online)'}</p>
          {canManage && !asking && <Btn onClick={() => setAsking(true)}>Take them off</Btn>}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          Doesn&apos;t get it{c.marketing_opt_out_at && ' (taken off ' + day(c.marketing_opt_out_at) + ')'}. Only a guest can ask for it, with the tick when they order online.
        </p>
      )}
      {asking && <Ask title={'Take ' + c.name + ' off the newsletter?'} text="Only they can put themselves back on." yes="Yes, take them off" no="Keep them on" danger={false} busy={off.isPending} error={off.error} onYes={() => off.mutate()} onNo={() => setAsking(false)} testid="customer-unsubscribe" />}
    </section>
  )
}

function Privacy({ customer: c, isOwner, onGone }) {
  const api = useApi()
  const [asking, setAsking] = useState(null)       // 'forget' | 'delete'
  const forget = useMutation({ mutationFn: () => api.post(`/customers/${c.id}/anonymise`, {}), onSuccess: () => onGone(c.name + ' is forgotten: their name and details are wiped.') })
  const remove = useMutation({ mutationFn: () => api.delete('/customers/' + c.id), onSuccess: () => onGone(c.name + ' is deleted.') })
  const file = 'customer-' + c.name.replace(/[^a-z0-9]/gi, '-').toLowerCase() + '.json'
  return (
    <section className="space-y-2" data-testid="customer-privacy">
      <h3 className="text-lg font-extrabold">If they ask about their data</h3>
      <div className="flex flex-wrap gap-2">
        <Btn onClick={() => api.download(`/customers/${c.id}/export`, file)}><Download className="w-4 h-4" /> Download what we hold</Btn>
        <Btn className="text-destructive" onClick={() => setAsking('forget')} data-testid="customer-forget"><ShieldAlert className="w-4 h-4" /> Forget them</Btn>
        {isOwner && <Btn kind="quiet" className="text-destructive" onClick={() => setAsking('delete')} data-testid="customer-delete"><Trash2 className="w-4 h-4" /> Delete</Btn>}
      </div>
      {asking === 'forget' && (
        <Ask title={'Forget ' + c.name + ' for good?'} yes="Yes, forget them" no="Keep them" busy={forget.isPending} error={forget.error} onYes={() => forget.mutate()} onNo={() => setAsking(null)} testid="customer-forget-ask"
          text="Their name, email and phone are wiped here, on their bookings and on their online orders, and they come off the newsletter. The bookings and orders stay in your figures. This is what a GDPR erasure request asks for, and it can't be undone." />
      )}
      {asking === 'delete' && (
        <Ask title="Delete this record?" yes="Yes, delete it" no="Keep it" busy={remove.isPending} error={remove.error} onYes={() => remove.mutate()} onNo={() => setAsking(null)} testid="customer-delete-confirm"
          text="For test records. Their bookings, online orders and loyalty membership stay, with the name and details written on them. For a real guest who asks, use Forget them." />
      )}
    </section>
  )
}
