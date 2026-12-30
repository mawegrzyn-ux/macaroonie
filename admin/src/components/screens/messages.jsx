// A message over everything on the screens (docs/SIGNAGE.md, step 2): the window that
// sends one, and the messages on now with the screens that have each.

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { Btn, Check, Chip, ErrorNote, Field, Modal, Pick, Section, Segmented, inputCls } from '@/components/kit'
import { cn } from '@/lib/utils'
import { Picks } from '@/components/pos/shared'
import { WindowFoot } from '@/components/pos/deviceParts'
import { messageReach, messageWhere, placesUsed } from './screenWords'
import { MESSAGE_MAX, MESSAGE_TIMES, messageHtml } from '@shared/signage.js'

export function useMessages() {
  const api = useApi()
  return useQuery({ queryKey: ['screen-messages'], queryFn: () => api.get('/screens/messages'), refetchInterval: 30_000 })
}

export function MessageWindow({ venueId, venues, screens, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const [f, setF] = useState({ words: '', look: 'strip', urgent: false, places: [], lasts: '60', all: false })
  const set = patch => setF(x => ({ ...x, ...patch }))
  const places = placesUsed(screens)
  const send = useMutation({
    mutationFn: () => api.post('/screens/messages', {
      venue_ids: f.all ? venues.map(v => v.id) : [venueId], words: f.words, look: f.look, urgent: f.urgent, places: f.all || !f.places.length ? null : f.places, lasts: f.lasts,
    }),
    onSuccess: () => { ['screen-messages', 'screens'].forEach(k => qc.invalidateQueries({ queryKey: [k] })); onClose() },
  })
  const name = venues.find(v => v.id === venueId)?.name
  return (
    <Modal title="Show a message on the screens" onClose={onClose} testid="message-window"
      footer={<WindowFoot label="Show it now" busy={send.isPending} disabled={!f.words.trim()} onSave={() => send.mutate()} onCancel={onClose} error={send.error} testid="message-send" />}>
      <Field label="The message" hint={f.words.length + ' of ' + MESSAGE_MAX + ' letters. Short words are read from further away.'}>
        <textarea className={cn(inputCls, 'h-auto py-2')} rows={2} maxLength={MESSAGE_MAX} value={f.words} onChange={e => set({ words: e.target.value })} placeholder="e.g. The kitchen closes at 21:30 tonight" autoFocus data-testid="message-words" />
      </Field>
      <Field group label="How it looks">
        <div className="space-y-3">
          <Segmented value={f.look} label="How it looks" onChange={v => set({ look: v })} options={[{ value: 'strip', label: 'Along the bottom' }, { value: 'full', label: 'Over the whole screen' }]} />
          <Check label="Urgent" hint="White on red." checked={f.urgent} onChange={v => set({ urgent: v })} />
          <div className="own-look relative w-64 h-36 rounded-md bg-neutral-600 overflow-hidden" aria-hidden="true"
            dangerouslySetInnerHTML={{ __html: messageHtml({ ...f, words: f.words.trim() || 'Your message' }, 256, 144) }} />
        </div>
      </Field>
      {!f.all && places.length > 0 && (
        <Field group label="Where" hint={f.places.length ? 'Only on the screens there.' : 'None picked, so on every screen' + (venues.length > 1 && name ? ' at ' + name : '') + '.'}>
          <Picks label="Where" value={f.places} options={places.map(p => ({ value: p, label: p }))} onToggle={p => set({ places: f.places.includes(p) ? f.places.filter(x => x !== p) : [...f.places, p] })} />
        </Field>
      )}
      {venues.length > 1 && <Check label={'At all ' + venues.length + ' venues'} hint="On every screen at each of them." checked={f.all} onChange={v => set({ all: v })} testid="message-all" />}
      <Field label="For how long">
        <Pick className="w-full" label="For how long" value={f.lasts} onChange={v => set({ lasts: v })} options={MESSAGE_TIMES.map(t => ({ value: t.key, label: t.label }))} />
      </Field>
      <p className="text-sm text-muted-foreground">A screen that has no internet doesn&apos;t get it, so don&apos;t count on it for a fire or an accident.</p>
    </Modal>
  )
}

/** The messages on at this venue, each with the screens that have it and a way to take it off. */
export function MessagesOn({ messages, venueId, screens, now, canUse }) {
  const api = useApi()
  const qc = useQueryClient()
  const off = useMutation({
    mutationFn: id => api.delete('/screens/messages/' + id),
    onSuccess: () => ['screen-messages', 'screens'].forEach(k => qc.invalidateQueries({ queryKey: [k] })),
  })
  const here = messages.filter(m => m.venue_id === venueId && (!m.ends_at || Date.parse(m.ends_at) > now))
  if (!here.length) return null
  return (
    <Section title={here.length === 1 ? 'A message is on the screens' : here.length + ' messages are on the screens'}>
      <div className="divide-y">
        {here.map(m => {
          const reach = messageReach(m, screens, now, here)
          return (
            <div key={m.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0" data-testid="message-on">
              <div className="flex-1 min-w-[14rem]">
                <p className="text-base font-semibold break-words">{m.words} {m.urgent && <Chip tone="late">Urgent</Chip>}</p>
                <p className="text-sm text-muted-foreground">{messageWhere(m, now)}</p>
                <p className="text-sm" data-testid="message-reach">{reach}</p>
              </div>
              {canUse && <Btn onClick={() => off.mutate(m.id)} busy={off.isPending && off.variables === m.id} data-testid="message-off">Take it off</Btn>}
            </div>
          )
        })}
      </div>
      <ErrorNote error={off.error} />
    </Section>
  )
}
