// src/components/stock/Kitchen.jsx
//
// The Stock page's Kitchen tab, and the phone's (inventory.central-kitchen,
// docs/INVENTORY.md 6.5): what the venues asked this central kitchen for, up
// to and including the day picked. What to make first (Log a batch opens
// Prep's, filled in), what to get in, then each venue's request with Send (a
// transfer filled in with what is still to send) and Nothing more is coming.
// A venue that supplies nobody has no such tab.
//
//   Kitchen({ venueId, askedDay, phone })
//   API GET /api/stock/venues/:id/kitchen, POST .../kitchen/asks/:id/close, POST .../transfers with `ask`

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ChefHat, Truck } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Ask, Btn, Chip, EmptyPage, ErrorNote, Field, Note, Pick, Section, Segmented, btnCls, inputCls } from '@/components/kit'
import { HowItWorks, Spinner, StockHead, qty, when } from '@/components/stock/shared'
import { SendTransfer } from '@/components/stock/Transfers'
import { LogBatchWindow } from '@/components/stock/Prep'
import { count, dayName } from '@/components/stock/stockWords'
import { STATE_TONE, itemsWords, kitchenSays, lineWords, needWords, shortWords, typedFrom } from '@/components/stock/kitchenWords'
import { ASK_STATES, askEntry } from '@shared/centralKitchen.js'

const useKitchen = (venueId, day) => {
  const api = useApi()
  return useQuery({ queryKey: ['stock', venueId, 'kitchen', day || 'first'], queryFn: () => api.get(`/stock/venues/${venueId}/kitchen${day ? '?day=' + day : ''}`), placeholderData: x => x })
}

function Needs({ title, hint, rows, onLog, testid }) {
  if (!rows.length) return null
  return (
    <Section title={title} hint={hint} bodyClass="p-0 space-y-0" testid={testid}>
      <div className="divide-y">
        {rows.map(r => (
          <div key={r.item_id} className="px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2" data-testid="kitchen-need" data-name={r.name}>
            <div className="flex-1 min-w-[12rem]">
              <p className="text-base font-semibold">{r.name}</p>
              <p className="text-[13px] text-muted-foreground">{needWords(r)}</p>
            </div>
            {r.count_first ? <Chip tone="due">Count it first</Chip>
              : r.to_make_base > 0 ? <span className="text-xl font-bold tabular-nums" data-testid="kitchen-need-qty">{qty(r.to_make_base, r.base_unit)}</span>
                : <Chip tone="done">Enough</Chip>}
            {onLog && <Btn className="h-12" onClick={() => onLog(r)} data-testid="kitchen-log">Log a batch</Btn>}
          </div>
        ))}
      </div>
    </Section>
  )
}

function Closing({ venueId, a, onDone }) {
  const api = useApi()
  const qc = useQueryClient()
  const [note, setNote] = useState('')
  const close = useMutation({
    mutationFn: () => api.post(`/stock/venues/${venueId}/kitchen/asks/${a.id}/close`, { version: a.version, note: note.trim() || null }),
    onSuccess: () => { onDone(); qc.invalidateQueries({ queryKey: ['stock'] }) },
    onError: () => qc.invalidateQueries({ queryKey: ['stock', venueId, 'kitchen'] }),
  })
  return (
    <div className="space-y-3">
      <Field label={'Why (optional). ' + a.to_name + ' sees it.'}>
        <input value={note} onChange={e => setNote(e.target.value)} maxLength={500} className={inputCls} placeholder="e.g. No chicken came today" data-testid="kitchen-close-note" />
      </Field>
      <Ask title={'Nothing more is coming for ' + a.to_name + '?'} text="What is still to send comes off your list, and they are told what they won't get. What you sent already is still on its way." yes="Yes, close it" no="Keep it"
        testid="kitchen-close-ask" busy={close.isPending} error={close.error} onNo={onDone} onYes={() => close.mutate()} />
    </div>
  )
}

function Request({ venueId, a, today, canAct, onSend }) {
  const [closing, setClosing] = useState(false)
  const open = ['asked', 'part_sent'].includes(a.state)
  const short = shortWords(a)
  return (
    <div className="px-4 py-3 space-y-2" data-testid="kitchen-ask" data-venue={a.to_name} data-state={a.state}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="flex-1 min-w-[10rem] text-base font-semibold">{a.to_name} <span className="font-normal text-muted-foreground">for {dayName(a.day)}</span></p>
        {open && a.day < today && <Chip tone="late">Late</Chip>}
        <Chip tone={STATE_TONE[a.state]}>{ASK_STATES[a.state]}</Chip>
      </div>
      <p className="text-[13px] text-muted-foreground">
        Asked by {a.asked_by || 'someone'}, {when(a.asked_at)}{a.changed_at ? '. Changed by ' + (a.changed_by || 'someone') + ', ' + when(a.changed_at) : ''}{a.cancelled_at ? '. Cancelled by ' + (a.cancelled_by || 'someone') + ', ' + when(a.cancelled_at) : ''}
      </p>
      {a.note && <p className="text-sm">&ldquo;{a.note}&rdquo;</p>}
      {open ? (
        <ul className="divide-y rounded-xl border">
          {a.lines.map(l => (
            <li key={l.item_id} className="px-3 py-2 flex flex-wrap items-center gap-x-3 text-sm" data-testid="kitchen-ask-line" data-name={l.name}>
              <span className="flex-1 min-w-[9rem]"><span className="font-semibold">{l.name}</span>
                {l.sent_base > 0 && <span className="block text-[13px] text-muted-foreground">{lineWords(l)}</span>}</span>
              {l.to_send_base > 0 ? <span className="text-base font-semibold tabular-nums">{qty(l.to_send_base, l.base_unit)}</span> : <Chip tone="done">Sent</Chip>}
              {l.to_send_base > 0 && l.on_hand != null && l.on_hand < l.to_send_base && <Chip tone="due">{qty(Math.max(0, l.on_hand), l.base_unit)} here</Chip>}
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted-foreground">{itemsWords(a.lines, 8)}{short ? '. ' + short : ''}{a.closed_note ? '. ' + a.closed_note : ''}</p>}
      {open && canAct && (closing ? <Closing venueId={venueId} a={a} onDone={() => setClosing(false)} /> : (
        <div className="flex flex-wrap gap-2">
          <Btn kind="next" className="h-12" onClick={() => onSend(a)} data-testid="kitchen-send"><Truck className="w-4 h-4" />Send</Btn>
          <Btn kind="quiet" className="h-12" onClick={() => setClosing(true)} data-testid="kitchen-close">Nothing more is coming</Btn>
        </div>
      ))}
    </div>
  )
}

export default function Kitchen({ venueId, askedDay = null, phone = false }) {
  const [picked, setPicked] = useState(askedDay)
  const { data, error } = useKitchen(venueId, picked)
  const [logging, setLogging] = useState(null)
  const [sending, setSending] = useState(null)
  if (!data) return error ? <ErrorNote error={error} /> : <Spinner />
  const days = data.days.some(d => d.day === data.day) ? data.days : [...data.days, { day: data.day, count: 0 }].sort((a, b) => (a.day < b.day ? -1 : 1))
  const label = d => dayName(d.day) + (d.late ? ', late' : '') + ' (' + d.count + ')'
  const canAct = data.can_act
  return (
    <div className="space-y-4" data-testid="stock-kitchen">
      <StockHead says={kitchenSays(data)} />
      {phone && <p className="text-sm">{kitchenSays(data)}</p>}
      <ErrorNote error={error} />
      {data.venue_problem && <Note>{data.venue_problem}</Note>}
      {!data.days.length && !data.asks.length && (
        <EmptyPage icon={ChefHat} title={data.is_kitchen ? 'Nothing has been asked for' : 'Not a central kitchen'} testid="kitchen-empty"
          text={data.is_kitchen ? 'The venues you supply ask on Supplier orders. What they ask for is listed here by day, with what to make for it.' : 'A venue that makes food for the others is set up on Settings, Central kitchen.'}>
          {!data.is_kitchen && !phone && <Link to="/stock?tab=settings&part=kitchen" className={btnCls('plain', 'h-12')}>Open its settings</Link>}
        </EmptyPage>
      )}
      {days.length > 1 && (days.length <= 4 && !phone
        ? <Segmented value={data.day} options={days.map(d => ({ value: d.day, label: label(d) }))} onChange={setPicked} label="Up to and including" testid="kitchen-days" />
        : <Field label="Up to and including"><Pick value={data.day} onChange={setPicked} label="Up to and including" data-testid="kitchen-days" options={days.map(d => ({ value: d.day, label: label(d) }))} /></Field>)}
      <Needs title="To make" hint={'For everything asked for up to ' + dayName(data.day) + '.'} rows={data.to_make} onLog={canAct ? setLogging : null} testid="kitchen-to-make" />
      <Needs title="To get in" hint="Bought, not made here. Order what is missing on Supplier orders." rows={data.to_get_in} testid="kitchen-to-get-in" />
      {data.asks.length > 0 && (
        <Section title="To send" hint={count(data.asks.filter(a => ['asked', 'part_sent'].includes(a.state)).length, 'venue') + ' waiting.'} bodyClass="p-0 space-y-0" testid="kitchen-to-send">
          <div className="divide-y">{data.asks.map(a => <Request key={a.id} venueId={venueId} a={a} today={data.today} canAct={canAct} onSend={setSending} />)}</div>
        </Section>
      )}
      <HowItWorks label="How this list works">
        <p>To make is what is asked for and not sent yet, and what you keep back, less what is on hand. If a batch goes into another batch, it is on the list too.</p>
        <p>What has never been counted here, or is below zero, has no figure until you count it.</p>
        <p>Send makes a transfer. It leaves your stock at once, at what it cost you, and goes on theirs when they receive it.</p>
      </HowItWorks>
      {logging && <LogBatchWindow venueId={venueId} start={{ recipe_id: logging.recipe_id, base: logging.to_make_base ?? logging.asked_base + logging.for_batches_base + logging.keep_base, base_unit: logging.base_unit }} onClose={() => setLogging(null)} />}
      {sending && (
        <SendTransfer key={sending.id + sending.version} venueId={venueId} onDone={() => setSending(null)}
          ask={{ ...sending, start: sending.lines.map(l => ({ item_id: l.item_id, ...typedFrom(askEntry(l, l.on_hand), l) })).filter(l => l.qty > 0) }} />
      )}
    </div>
  )
}
