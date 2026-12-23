// src/components/stock/Transfers.jsx
//
// The Stock page's Transfers tab, and the phone's (inventory phase 4b,
// docs/INVENTORY.md 6.4): stock sent between the group's venues in two steps.
// What is on its way here comes first, each with Receive (Stock use): a window
// with each line's quantity as it arrived, which can differ from what was sent
// (what didn't arrive stays as lost on the way). Then what this venue sent
// that is still on its way, with Change it and Cancel (the stock comes back
// here, or it was a mistake and never left), then the history. Send stock is
// the tab's button: another venue, the items in their own units, a note. The
// opened transfer is in the address (?transfer=), so Today's card opens it.
//
//   Transfers({ venueId, transferId, onOpenTransfer, phone })
//   API GET/POST /api/stock/venues/:id/transfers, GET/PUT /api/stock/transfers/:id,
//       POST /api/stock/transfers/:id/receive | /cancel

import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Truck, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useVenues } from '@/components/staff/shared'
import { answersNow } from '@/components/kit/rules'
import { Btn, Chip, EmptyPage, ErrorNote, Field, IconBtn, Modal, Pick, Section, inputCls } from '@/components/kit'
import { HowItWorks, ItemFinder, QtyUnit, Spinner, StockHead, TransferStatus, pounds, qty, useStockList, useTransfers, when } from '@/components/stock/shared'
import { count, linesWords, sinceSent, transferStory, transfersSays } from '@/components/stock/stockWords'
import { entriesToBase, lostInTransit, asSentEntry, unitChoice } from '@shared/stock.js'

/** Send stock to another venue: the items in their own units. With `editing` (a sent transfer), change it. */
function SendTransfer({ venueId, editing = null, onDone }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: venues = [] } = useVenues()
  const { data, error } = useStockList(venueId)
  const items = data?.items || []
  const others = venues.filter(v => v.id !== venueId)
  const [to, setTo] = useState(editing?.to_venue_id || '')
  const [lines, setLines] = useState(() => (editing?.lines || []).map(l => ({ item_id: l.item_id, qty: l.qty, unit: l.unit })))
  const [note, setNote] = useState(editing?.note || '')
  const [touched, setTouched] = useState(false)
  // A line kept as sent names its unit by label; the picker wants the unit's key.
  useEffect(() => {
    if (!editing || !items.length) return
    setLines(x => x.map(l => {
      const c = unitChoice(items.find(i => i.item_id === l.item_id)?.units || [], l.unit)
      return c ? { ...l, unit: c.key } : l
    }))
  }, [editing, items.length])
  const change = fn => { setTouched(true); fn() }
  const setLine = (n, patch) => change(() => setLines(x => x.map((y, i) => (i === n ? { ...y, ...patch } : y))))
  const toId = to || others[0]?.id || ''
  const send = useMutation({
    mutationFn: () => {
      const body = { to_venue_id: toId, lines: lines.map(l => ({ item_id: l.item_id, qty: Number(l.qty), unit: l.unit })), note: note.trim() || null }
      return editing ? api.put(`/stock/transfers/${editing.id}`, body) : api.post(`/stock/venues/${venueId}/transfers`, body)
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['stock'] }); onDone() },
  })
  const ready = toId && lines.length && lines.every(l => l.qty > 0)
  const toName = others.find(v => v.id === toId)?.name
  const nowhere = venues.length > 0 && !others.length
  return (
    <Modal title={editing ? 'Change ' + editing.label : 'Send stock to another venue'} onClose={onDone} dirty={touched} saving={send.isPending} testid="transfer-send"
      footer={nowhere ? <Btn onClick={onDone}>Close</Btn> : <>
        <Btn kind="main" busy={send.isPending} disabled={!ready} onClick={() => send.mutate()} data-testid="transfer-send-save">
          <Truck className="w-4 h-4" />{editing ? 'Save changes' : lines.length ? 'Send ' + count(lines.length, 'item') : 'Send'}
        </Btn>
        <Btn disabled={send.isPending} onClick={onDone} data-testid={editing ? 'transfer-edit-close' : undefined}>{editing ? 'Keep it as it was' : 'Cancel'}</Btn>
      </>}>
      {nowhere ? <p className="text-sm">Your group has one venue, so there is nowhere to send stock.</p> : (
        <>
          <Field label="Send to">
            <Pick value={toId} onChange={v => change(() => setTo(v))} label="Send to" data-testid="transfer-to" className="w-full" options={others.map(v => ({ value: v.id, label: v.name }))} />
          </Field>
          {lines.length > 0 && (
            <div className="rounded-xl border divide-y" data-testid="transfer-lines">
              {lines.map((l, n) => {
                const item = items.find(i => i.item_id === l.item_id)
                return (
                  <div key={l.item_id} className="px-3 py-2 space-y-1.5" data-testid="transfer-line" data-item={item?.name}>
                    <div className="flex items-center gap-2">
                      <span className="flex-1 min-w-0 text-sm font-semibold">{item?.name}
                        <span className="block text-[13px] text-muted-foreground font-normal">{item?.on_hand == null ? 'Not counted here' : qty(item.on_hand, item.base_unit) + ' on hand'}</span>
                      </span>
                      <IconBtn icon={X} label={'Take ' + (item?.name || 'it') + ' off'} onClick={() => change(() => setLines(x => x.filter((_, i) => i !== n)))} />
                    </div>
                    <QtyUnit qty={l.qty} unit={l.unit} units={item?.units || []} label={item?.name || 'the item'} onQty={v => setLine(n, { qty: v })} onUnit={v => setLine(n, { unit: v })} qtyTestid="transfer-qty" />
                  </div>
                )
              })}
            </div>
          )}
          <Field label={lines.length ? 'Add another item' : 'What are you sending?'} group>
            <ItemFinder items={items.filter(i => !lines.some(l => l.item_id === i.item_id))} testid="transfer-search" pickTestid="transfer-add"
              more={i => (i.on_hand == null ? 'Not counted here' : qty(i.on_hand, i.base_unit) + ' on hand')}
              onPick={i => change(() => setLines(x => [...x, { item_id: i.item_id, qty: null, unit: i.default_unit }]))} />
          </Field>
          <Field label="Note (optional)">
            <input value={note} onChange={e => change(() => setNote(e.target.value))} maxLength={500} className={inputCls} placeholder="e.g. For the weekend" />
          </Field>
          {!editing && <p className="text-[13px] text-muted-foreground">It leaves your stock now. It is on hand {toName ? 'at ' + toName : 'there'} once they receive it.</p>}
          <ErrorNote error={error || send.error} />
        </>
      )}
    </Modal>
  )
}

/**
 * A transfer on its way here: what arrived of each line, in the item's own units. Receive closes
 * it (what didn't come is lost on the way); Part of it takes in what came and leaves the rest on
 * its way (wave 6).
 */
function Receive({ transfer, onDone }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: t, error } = useQuery({ queryKey: ['stock', 'transfer', transfer.id], queryFn: () => api.get('/stock/transfers/' + transfer.id) })
  const [typed, setTyped] = useState({})
  const [note, setNote] = useState('')
  // As sent until someone says otherwise: in the unit it was sent in while that unit's size is the same as then, else
  // what was sent in the base unit (asSentEntry()); after a part receipt, what is still to come in the base unit.
  const asSent = l => (t.part_received ? { qty: l.to_come_base ?? 0, unit: unitChoice(l.units || [], l.base_unit)?.key || l.base_unit } : asSentEntry(l, l.units || []))
  // Only what was typed is kept over it: the transfer fetched again never puts the old quantity back.
  const got = Object.fromEntries((t?.lines || []).map(l => [l.id, { ...asSent(l), ...typed[l.id] }]))
  const type = (id, patch) => setTyped(x => ({ ...x, [id]: { ...x[id], ...patch } }))
  const receive = useMutation({
    mutationFn: final => api.post(`/stock/transfers/${t.id}/receive`, {
      // Closing it names every line (0: nothing more came); a part receipt only what came.
      lines: t.lines.filter(l => final || Number(got[l.id]?.qty) > 0)
        .map(l => ({ line_id: l.id, qty: Number(got[l.id]?.qty ?? 0), unit: got[l.id]?.unit })),
      note: note.trim() || null, final,
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['stock'] }); onDone() },
  })
  const lines = (t?.lines || []).map(l => {
    // The item's own unit sizes and the one rule for what didn't arrive (shared/stock.js), as the API reads them.
    const g = got[l.id]
    const base = g.qty != null ? entriesToBase([{ qty: g.qty, unit: g.unit }], l.units || [], l).qty_base : null
    return { l, g, short: base != null ? lostInTransit(t.part_received ? l.to_come_base : l.qty_base, base) : 0 }
  })
  const short = lines.some(x => x.short > 0)
  return (
    <Modal title={'Receive ' + transfer.label + ' from ' + transfer.from_name} onClose={onDone} dirty={Object.keys(typed).length > 0 || !!note.trim()} saving={receive.isPending} testid="transfer-receive"
      footer={<>
        <Btn kind="main" busy={receive.isPending && receive.variables !== false} disabled={receive.isPending || !t || t.status !== 'sent' || lines.some(x => x.g.qty == null)} onClick={() => receive.mutate(true)} data-testid="transfer-receive-save">
          {short ? 'Receive it, the rest is lost' : 'Receive it all'}
        </Btn>
        <Btn busy={receive.isPending && receive.variables === false} disabled={receive.isPending || !t || t.status !== 'sent' || !lines.some(x => Number(x.g.qty) > 0)} onClick={() => receive.mutate(false)} data-testid="transfer-receive-part">More is still coming</Btn>
      </>}>
      <ErrorNote error={error} />
      {!t ? (!error && <Spinner />) : t.status !== 'sent' ? <p className="text-sm">This transfer has been {t.status} already.</p> : (
        <>
          <p className="text-sm">Is this what came? Change what differs.</p>
          <div className="rounded-xl border divide-y">
            {lines.map(({ l, g, short: s }) => (
              <div key={l.id} className="px-3 py-2.5 space-y-1.5" data-testid="transfer-receive-line" data-item={l.name}>
                <p className="text-sm font-semibold">{l.name}
                  <span className="block text-[13px] text-muted-foreground font-normal">
                    Sent {l.qty} {l.unit}{l.qty + ' ' + l.unit === qty(l.qty_base, l.base_unit) ? '' : ' (' + qty(l.qty_base, l.base_unit) + ')'}
                    {t.part_received ? '. ' + qty(l.received_base || 0, l.base_unit) + ' has arrived, ' + qty(l.to_come_base, l.base_unit) + ' is still to come' : ''}
                  </span>
                </p>
                <QtyUnit big qty={g.qty} unit={g.unit} units={l.units || []} label={l.name} onQty={v => type(l.id, { qty: v })} onUnit={v => type(l.id, { unit: v })} qtyTestid="transfer-receive-qty" />
                {s > 0 && <p className="text-[13px] text-amber-800" data-testid="transfer-short">{qty(s, l.base_unit)} short. If nothing more is coming, it is kept as lost on the way.</p>}
              </div>
            ))}
          </div>
          <Field label="Note (optional)">
            <input value={note} onChange={e => setNote(e.target.value)} maxLength={500} placeholder="e.g. One tray short" className={inputCls} />
          </Field>
          <ErrorNote error={receive.error} />
        </>
      )}
    </Modal>
  )
}

/** Cancelling asks which it was: it comes back here, or it never left (wave 6: no moves at all). */
function CancelQuestion({ t, cancel, onKeep }) {
  const openedAt = useRef(Date.now())
  // It opens under the finger that asked: the second tap of a double tap doesn't answer it.
  const answer = fn => () => { if (answersNow(openedAt.current, Date.now())) fn() }
  return (
    <div role="group" aria-label={'Cancel ' + t.label + '?'} className="rounded-lg border border-amber-300 bg-amber-50 text-amber-900 px-4 py-3 space-y-2">
      <p className="text-sm font-semibold">Cancel {t.label}?</p>
      <p className="text-sm">{t.part_received ? 'What hasn\'t arrived yet goes back on stock here.' : 'The stock goes back on hand here. If it was never sent at all, say it was a mistake: then it is as if it never left.'}</p>
      <ErrorNote error={cancel.error} />
      <div className="flex flex-wrap gap-2">
        <Btn kind="danger" busy={cancel.isPending} onClick={answer(() => cancel.mutate(false))} data-testid="transfer-cancel-yes">{t.part_received ? 'Yes, cancel the rest' : 'Yes, it comes back here'}</Btn>
        {t.can_cancel_mistake && <Btn className="text-foreground" disabled={cancel.isPending} onClick={answer(() => cancel.mutate(true))} data-testid="transfer-cancel-mistake">Yes, it was a mistake</Btn>}
        <Btn className="text-foreground" disabled={cancel.isPending} onClick={answer(onKeep)}>Keep it</Btn>
      </div>
    </div>
  )
}

/** One transfer: where from and to, its lines, what happened to it, what the person may do. */
function TransferRow({ t, values, open, onOpen, venueId }) {
  const api = useApi()
  const qc = useQueryClient()
  const [asking, setAsking] = useState(false)
  const [editing, setEditing] = useState(false)
  const ref = useRef(null)
  const cancel = useMutation({ mutationFn: mistake => api.post(`/stock/transfers/${t.id}/cancel`, { mistake }), onSuccess: () => { setAsking(false); qc.invalidateQueries({ queryKey: ['stock'] }) } })
  const { data: full, error } = useQuery({ queryKey: ['stock', 'transfer', t.id], queryFn: () => api.get('/stock/transfers/' + t.id), enabled: editing })
  const incoming = t.to_venue_id === venueId
  // Received at the venue it is going to, changed and cancelled at the one it left: each on its own venue's page.
  const receiving = t.can_receive && incoming
  // One opened from a link that is no longer waiting: picked out in the list, and scrolled to once.
  useEffect(() => { if (open && !receiving) ref.current?.scrollIntoView?.({ block: 'center' }) }, [open])
  const lost = t.lines.filter(l => l.lost_base > 0)
  return (
    <div className={cn('px-4 py-3 space-y-1.5', open && !receiving && 'bg-amber-50')} data-testid="transfer-row" data-status={t.status} data-direction={incoming ? 'in' : 'out'} ref={ref}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex-1 min-w-[12rem]">
          <span className="block text-sm font-semibold">{incoming ? 'From ' + t.from_name : 'To ' + t.to_name}</span>
          <span className="block text-sm" data-testid="transfer-row-lines">{linesWords(t.lines, 6)}</span>
        </span>
        {t.lost && <Chip tone="due" testid="transfer-lost">Lost on the way</Chip>}
        {t.part_received && <Chip tone="info" testid="transfer-part">Part received</Chip>}
        {t.transit_late && <Chip tone="late" testid="transfer-late">Late, sent {sinceSent(t.transit_hours)} ago</Chip>}
        {t.cancel_mistake && <Chip testid="transfer-mistake">Never sent</Chip>}
        {(t.status !== 'sent' || !t.transit_late) && <TransferStatus status={t.status} />}
        {values && t.value != null && <span className="text-sm font-semibold tabular-nums">{pounds(t.value)}</span>}
        {receiving && <Btn kind="next" onClick={() => onOpen(t.id)} data-testid="transfer-open-receive">Receive</Btn>}
      </div>
      {lost.length > 0 && (
        <p className="text-[13px] text-amber-800">Lost: {lost.map(l => qty(l.lost_base, l.base_unit) + ' of ' + l.name + (values && l.lost_value != null ? ', ' + pounds(l.lost_value) : '')).join('; ')}.</p>
      )}
      <p className="text-[13px] text-muted-foreground">{t.label}. {transferStory(t, when).join(' ')}</p>
      {(t.note || t.receive_note) && <p className="text-[13px]">{[t.note, t.receive_note].filter(Boolean).map(n => '"' + n + '"').join(' ')}</p>}
      {!incoming && !asking && (t.can_edit || t.can_cancel) && (
        <div className="flex flex-wrap gap-2 pt-1">
          {t.can_edit && <Btn onClick={() => setEditing(true)} data-testid="transfer-edit">Change it</Btn>}
          {t.can_cancel && <Btn kind="quiet" onClick={() => { cancel.reset(); setAsking(true) }} data-testid="transfer-cancel">Cancel the transfer</Btn>}
        </div>
      )}
      {asking && <CancelQuestion t={t} cancel={cancel} onKeep={() => setAsking(false)} />}
      <ErrorNote error={editing ? error : null} />
      {editing && full && <SendTransfer venueId={venueId} editing={full} onDone={() => setEditing(false)} />}
      {open && receiving && <Receive transfer={t} onDone={() => onOpen(null)} />}
    </div>
  )
}

export default function Transfers({ venueId, transferId, onOpenTransfer, phone = false }) {
  const { data, isLoading, error } = useTransfers(venueId)
  const [sending, setSending] = useState(false)
  if (isLoading) return <><StockHead /><Spinner /></>
  if (!data) return <><StockHead /><ErrorNote error={error} /></>
  const values = !!data.sees_values
  const rows = list => <div className="divide-y">{list.map(t => <TransferRow key={t.id} t={t} values={values} venueId={venueId} open={transferId === t.id} onOpen={onOpenTransfer} />)}</div>
  const section = (title, list, testid) => list.length > 0 && <Section title={title} bodyClass="p-0" testid={testid}>{rows(list)}</Section>
  const send = data.can_send && <Btn kind="main" className={cn(phone && 'w-full')} onClick={() => setSending(true)} data-testid="transfer-new"><Truck className="w-4 h-4" />Send stock</Btn>
  const none = !data.incoming.length && !data.outgoing.length && !data.history.length
  return (
    <div className="space-y-4" data-testid="stock-transfers">
      <StockHead says={transfersSays(data)}>{!none && send}</StockHead>
      {phone && <p className="text-sm">{transfersSays(data)}</p>}
      <ErrorNote error={error} />
      {section('On its way here', data.incoming, 'transfers-incoming')}
      {phone && !none && send}
      {section('Sent from here, on its way', data.outgoing, 'transfers-outgoing')}
      {section('Past transfers', data.history, 'transfers-history')}
      {none && (
        <EmptyPage icon={Truck} title="No transfers yet" text="When one venue runs out and another has plenty, send it from here. Both venues' stock stays right.">{send}</EmptyPage>
      )}
      <HowItWorks label="How transfers work">
        <p>Stock leaves the sender&apos;s on hand when it is sent. It goes on the other venue&apos;s when they receive it. Until then it is on its way, and on neither venue&apos;s shelf.</p>
        <p>What was sent and never arrived is kept as lost on the way, against the sender. A transfer on its way for more than a day is late, and Home says so at both venues.</p>
        {values && <p>The value is at the sending venue&apos;s average price.</p>}
      </HowItWorks>
      {sending && <SendTransfer venueId={venueId} onDone={() => setSending(false)} />}
    </div>
  )
}
