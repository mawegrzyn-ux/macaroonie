// src/components/pos/RevenueStreamsSection.jsx
//
// Store tech > Revenue streams (migration 170): groups of tills for
// recognising revenue by place and/or device (Restaurant, Bar, Kiosk). A
// stream doesn't decide tax. Each one picks its menus, which order types it
// offers and, per type, whether to ask for a customer name and a tent number
// (off, ask, must have), and the type new checks start as; whether its tills
// ask how many guests (covers: off, ask, must), use courses (migration 231)
// and number seats (migration 246), the receipt when a check is paid and
// how a new order's order type, name and tent number are asked (migration
// 296, venue settings before); a till can choose its own, and counter tills
// use no covers, courses or seats. The charges its checks get are on
// Store tech > Charges (the location's matrix of streams by order types).

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Waypoints } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Check, Chip, EmptyPage, ErrorNote, Field, IconBtn, Note, Pick, Segmented, SortableRows, inputCls } from '@/components/kit'
import { streamReceiptMode, streamOrderPrompt } from '@shared/pos/tillSettings.js'
import { ColourPick, EditWindow, GoTo, Fold, Picks } from './shared'
import { TechPage } from './TechPage'
import { COVERS_RULES, RECEIPT_MODES, ORDER_PROMPTS } from './TillsSection'
import { listWords, streamSays, streamsSentence } from './tillWords'

const PROMPTS = [
  { value: 'off', label: 'No' },
  { value: 'ask', label: 'Ask' },
  { value: 'required', label: 'Must have' },
]

/** A stream's type rows for every active order type (off when the stream has none). */
function typeRows(stream, orderTypes) {
  const byId = Object.fromEntries((stream?.order_types || []).map(x => [x.order_type_id, x]))
  return orderTypes.filter(t => t.is_active || byId[t.id]?.enabled).map(t => ({
    order_type_id: t.id,
    enabled: stream ? !!byId[t.id]?.enabled : true,
    ask_name: byId[t.id]?.ask_name || 'off',
    ask_tent: byId[t.id]?.ask_tent || 'off',
  }))
}

function StreamModal({ venueId, setup, stream, onClose, onKept }) {
  const api = useApi()
  const qc = useQueryClient()
  const types = setup.order_types || []
  const [start] = useState(() => ({
    name: stream?.name || '',
    // Only menus listed below: one deleted or moved to another venue would be refused on save.
    menu_ids: (stream?.menu_ids || []).filter(id => setup.menus.some(m => m.id === id)),
    colour: stream?.colour || null,
    is_active: stream ? stream.is_active : true,
    default_order_type_id: stream?.default_order_type_id || null,
    order_types: typeRows(stream, types),
    covers: stream?.covers || 'ask',
    courses: stream ? stream.courses !== false : true,
    seats: stream ? stream.seats !== false : true,
    receipt_mode: streamReceiptMode(stream),
    order_prompt: streamOrderPrompt(stream),
  }))
  const [form, setForm] = useState(start)
  const set = patch => setForm(f => ({ ...f, ...patch }))
  const setType = (id, patch) => setForm(f => ({ ...f, order_types: f.order_types.map(x => (x.order_type_id === id ? { ...x, ...patch } : x)) }))
  const on = form.order_types.filter(x => x.enabled)
  const def = on.some(x => x.order_type_id === form.default_order_type_id) ? form.default_order_type_id : on[0]?.order_type_id || null
  const refresh = () => qc.invalidateQueries({ queryKey: ['pos-setup', venueId] })
  const body = () => ({
    name: form.name.trim(), menu_ids: form.menu_ids, colour: form.colour, is_active: form.is_active,
    default_order_type_id: def, order_types: form.order_types,
    covers: form.covers, courses: form.courses, seats: form.seats,
    receipt_mode: form.receipt_mode, order_prompt: form.order_prompt,
  })
  const save = useMutation({
    mutationFn: () => stream ? api.patch(`/pos/revenue-streams/${stream.id}`, body()) : api.post(`/pos/venues/${venueId}/revenue-streams`, body()),
    onSuccess: () => { refresh(); onClose() },
  })
  const remove = useMutation({
    mutationFn: () => api.delete(`/pos/revenue-streams/${stream.id}`),
    onSuccess: r => { refresh(); onClose(); if (r?.switched_off) onKept(stream.name) },
  })
  const toggleMenu = id => set({ menu_ids: form.menu_ids.includes(id) ? form.menu_ids.filter(x => x !== id) : [...form.menu_ids, id] })
  const typeName = id => types.find(t => t.id === id)?.name || 'An order type taken off'
  // The tills that count their sales in it.
  const tills = stream ? setup.devices.filter(d => d.kind === 'terminal' && !d.revoked_at && d.settings?.revenue_stream_id === stream.id).map(d => d.name) : []
  const label = (list, v) => list.find(o => o.value === v)?.label.toLowerCase()
  return (
    <EditWindow title={stream ? stream.name : 'New revenue stream'} isNew={!stream} saveLabel={stream ? 'Save changes' : 'Add the stream'} onClose={onClose} wide
      dirty={JSON.stringify(form) !== JSON.stringify(start)} save={save} onSave={() => save.mutate()}
      problem={!form.name.trim() ? 'Give it a name.' : !on.length ? 'Pick at least one order type.' : null}
      remove={stream && {
        label: 'Delete it', title: 'Delete ' + stream.name + '?', yes: 'Yes, delete it', mutation: remove,
        text: 'If it has sales it is switched off instead, and reports keep them.'
          + (tills.length ? ' ' + listWords(tills) + (tills.length === 1 ? ' counts its' : ' count their') + ' sales in it: pick another stream for ' + (tills.length === 1 ? 'it' : 'them') + ' on Tills.' : ''),
      }}>
      <Field label="Name"><input className={inputCls} value={form.name} maxLength={60} autoFocus={!stream} onChange={e => set({ name: e.target.value })} placeholder="e.g. Restaurant, Bar, Terrace" /></Field>
      <Field group label="Order types its tills offer" hint="Ask: staff can skip it. Must have: the check can't go to the kitchen or be paid without it.">
        <div className="rounded-xl border bg-background divide-y" data-testid="stream-types">
          {form.order_types.map(x => {
            const name = typeName(x.order_type_id)
            return (
              <div key={x.order_type_id} className="px-3 py-1 flex flex-wrap items-center gap-x-6">
                <Check className="w-40 shrink-0" checked={x.enabled} onChange={v => setType(x.order_type_id, { enabled: v })} label={name} />
                {x.enabled && (
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pb-2 pt-1">
                    <span className="inline-flex items-center gap-2 text-sm">A name <Segmented value={x.ask_name} options={PROMPTS} label={'Name for ' + name} onChange={v => setType(x.order_type_id, { ask_name: v })} /></span>
                    <span className="inline-flex items-center gap-2 text-sm">A tent number <Segmented value={x.ask_tent} options={PROMPTS} label={'Tent for ' + name} onChange={v => setType(x.order_type_id, { ask_tent: v })} /></span>
                  </div>
                )}
              </div>
            )
          })}
          {!form.order_types.length && <p className="p-3 text-sm">There are no order types yet. Add them on Order types.</p>}
        </div>
      </Field>
      {on.length > 1 && (
        <Field label="New checks start as">
          <Pick value={def || ''} label="Default order type" onChange={v => set({ default_order_type_id: v })} options={on.map(x => ({ value: x.order_type_id, label: typeName(x.order_type_id) }))} />
        </Field>
      )}
      <Field group label="How many guests" hint="Asked when a table's check or a tab opens on a table-service till. A counter till never asks.">
        <Segmented value={form.covers} options={COVERS_RULES} label="How many guests" onChange={v => set({ covers: v })} testid="stream-covers" />
      </Field>
      <Field group label="The receipt when a check is paid" hint="Ask each time: the till offers Close and print, or Close, no receipt.">
        <Segmented value={form.receipt_mode} options={RECEIPT_MODES} label="The receipt when a check is paid" onChange={v => set({ receipt_mode: v })} testid="stream-receipt-mode" />
      </Field>
      <Field group label="Menus it sells" hint="With none picked, every published menu.">
        <Picks value={form.menu_ids} onToggle={toggleMenu} label="Menus it sells" options={setup.menus.map(m => ({ value: m.id, label: m.name, hint: m.is_published ? null : 'not published' }))} />
        {!setup.menus.length && <p className="text-sm">There are no menus yet. Make one on the Menus page.</p>}
      </Field>
      <Fold id="stream-more" title="Seats, courses and how the till asks"
        says={[form.seats ? 'Seat numbers' : 'No seat numbers', form.courses ? 'courses' : 'no courses', 'asks in ' + label(ORDER_PROMPTS, form.order_prompt)].join(', ')}>
        <Check label="Use seat numbers" hint="Off: items have no seat, and there is no By seat on the check. A counter till never uses them." checked={form.seats} onChange={v => set({ seats: v })} />
        <Check label="Use courses" hint="Off: dishes go to the kitchen together. A counter till never uses them." checked={form.courses} onChange={v => set({ courses: v })} />
        <Field group label="How the till asks for the order type, name and tent number" hint="One screen: all of it together. Two steps: the order type first, then what it needs.">
          <Segmented value={form.order_prompt} options={ORDER_PROMPTS} label="How the till asks" onChange={v => set({ order_prompt: v })} testid="stream-order-prompt" />
        </Field>
      </Fold>
      <Field group label="Colour on the till"><ColourPick value={form.colour} onChange={v => set({ colour: v })} /></Field>
      {stream && <Check label="In use" hint="Off: the till doesn't offer it. Sales already in it stay in reports." checked={form.is_active} onChange={v => set({ is_active: v })} />}
      <p className="text-sm text-muted-foreground">
        A till can have its own answer to most of these (Tills). Checks already open in the stream follow the changes straight away; dishes already on them keep their price and VAT.
      </p>
    </EditWindow>
  )
}

export default function RevenueStreamsSection({ venueId, setup, canManage = true }) {
  const api = useApi()
  const qc = useQueryClient()
  const [editing, setEditing] = useState(null)
  const [kept, setKept] = useState(null)   // a stream with sales that Delete switched off instead: { venueId, name }
  const reorder = useMutation({
    mutationFn: ids => api.put(`/pos/venues/${venueId}/revenue-streams/order`, { ids }),
    onSettled: () => qc.invalidateQueries({ queryKey: ['pos-setup', venueId] }),
  })
  const streams = setup.revenue_streams
  const coloured = streams.some(s => s.colour)
  const open = s => { setKept(null); setEditing(s) }
  const add = <Btn kind="main" onClick={() => open('new')}><Plus className="w-4 h-4" /> New stream</Btn>
  return (
    <TechPage says={streamsSentence(streams, setup.venue?.name || 'this venue')} tools={canManage && streams.length > 0 && add}>
      <ErrorNote error={reorder.error} />
      {kept?.venueId === venueId && <Note tone="info" testid="stream-kept">{kept.name} has sales, so it was switched off and not deleted. Reports keep its sales, and tills no longer offer it.</Note>}
      {!streams.length && (
        <EmptyPage icon={Waypoints} title="No revenue streams yet" text="A stream is a place or a kind of till whose sales you want to see on their own: Restaurant, Bar, Kiosk.">{canManage && add}</EmptyPage>
      )}
      {streams.length > 0 && (
        <SortableRows items={streams} locked={!canManage} onReorder={ids => reorder.mutate(ids)}
          renderItem={rs => (
            <div className="flex items-center gap-3 min-h-[56px] py-1" data-testid="stream-row">
              {coloured && <span className={cn('w-3 h-8 rounded-full shrink-0', rs.colour && 'border')} style={{ background: rs.colour || 'transparent' }} />}
              <div className="flex-1 min-w-0">
                <p className="text-base font-semibold flex flex-wrap items-center gap-x-2 break-words">{rs.name}{!rs.is_active && <Chip>Switched off</Chip>}</p>
                {streamSays(rs, { types: setup.order_types || [], menus: setup.menus }).map((line, i) => <p key={i} className="text-sm text-muted-foreground">{line}</p>)}
              </div>
              {canManage && <IconBtn icon={Pencil} label={'Change ' + rs.name} onClick={() => open(rs)} />}
            </div>
          )} />
      )}
      <p className="text-sm text-muted-foreground">
        Each till counts its sales in one of these (<GoTo to="/pos/tills">Tills</GoTo>), and staff can move a check to another.
        A stream doesn&apos;t change the VAT by itself: that is Menus, Tax rates.
      </p>
      {editing && <StreamModal venueId={venueId} setup={setup} stream={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onKept={name => setKept({ venueId, name })} />}
    </TechPage>
  )
}
