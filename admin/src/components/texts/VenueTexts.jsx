// src/components/texts/VenueTexts.jsx: which booking texts a venue sends, when
// and in what words (docs/TEXT_MESSAGES.md 4), or the words of a phone order's text
// (part 'orders'), with one Save.

import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Btn, ErrorNote, Field, Note, SaveRow, Section, Segmented, Switch, inputCls } from '@/components/kit'
import { cn } from '@/lib/utils'
import { KINDS, SAMPLE, fieldsOf, wordsProblem } from '@shared/texts.js'
import { preview } from './textWords'

/** The words, a chip for each field, and the text as it arrives. */
function Words({ kind, value, onChange, venueName, disabled }) {
  const box = useRef(null)
  const words = value ?? KINDS[kind].words
  const p = preview(words, venueName)
  const put = key => {
    const el = box.current
    const at = el?.selectionStart ?? words.length
    const next = words.slice(0, at) + '{' + key + '}' + words.slice(el?.selectionEnd ?? at)
    onChange(next)
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at + key.length + 2, at + key.length + 2) })
  }
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-2">
        <Field label="Words" error={wordsProblem(words, SAMPLE, kind)}>
          <textarea ref={box} value={words} disabled={disabled} rows={4} maxLength={1000} onChange={e => onChange(e.target.value)}
            className={cn(inputCls, 'h-auto py-3 text-base leading-snug')} data-testid={'words-' + kind} />
        </Field>
        {!disabled && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Put in">
            {fieldsOf(kind).map(f => <Btn key={f.key} onClick={() => put(f.key)}>{f.label}</Btn>)}
            {value != null && value !== KINDS[kind].words && <Btn onClick={() => onChange(null)}>Standard words</Btn>}
          </div>
        )}
      </div>
      <div>
        <p className="text-sm font-medium mb-1">What the guest gets</p>
        <p className="rounded-2xl rounded-bl-sm border bg-background px-4 py-3 text-base break-words" data-testid={'preview-' + kind}>{p.shown}</p>
        <p className={cn('text-sm mt-2', p.tone === 'due' ? 'text-amber-800 font-medium' : 'text-muted-foreground')} data-testid={'count-' + kind}>{p.counted}</p>
      </div>
    </div>
  )
}

export function VenueTexts({ venueId, venueName, canManage, account, part = 'bookings' }) {
  const api = useApi()
  const qc = useQueryClient()
  const key = ['texts-venue', venueId]
  const q = useQuery({ queryKey: key, queryFn: () => api.get('/texts/venues/' + venueId) })
  const [mine, setMine] = useState({})
  const save = useMutation({ mutationFn: b => api.put('/texts/venues/' + venueId, b), onSuccess: d => { qc.setQueryData(key, d); setMine({}) } })
  if (q.error) return <ErrorNote error={q.error} />
  if (!q.data) return <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />
  const v = { ...q.data, ...mine }
  const set = over => setMine(m => ({ ...m, ...over }))
  const dirty = Object.keys(mine).some(k => mine[k] !== q.data[k])
  const wrong = [['booking_made', v.made_words], ['booking_day', v.day_words], ['order_pay', v.order_words]].map(([kind, w]) => w != null && wordsProblem(w, SAMPLE, kind)).find(Boolean)
  return (
    <div className="space-y-4">
      {!(account.saved && account.is_on) && <Note testid="texts-not-ready">{account.saved ? 'Texts are switched off under Set up, so none of these go out.' : 'These start once a texting account is connected under Set up.'}</Note>}
      {part === 'orders' ? (
        <Section title="Phone orders: the link to pay" hint="Staff take the order at the till, and this goes to the guest. Phone orders are switched on under Online ordering setup.">
          <Words kind="order_pay" value={v.order_words} venueName={venueName} disabled={!canManage} onChange={x => set({ order_words: x })} />
          <p className="text-sm">Pay by is the time the link stops. The link and your venue&apos;s name have to stay in.</p>
        </Section>
      ) : <>
      <Section title="When a booking is made" hint="However it was made: on your website, in the chat or by your team. Not for walk-ins."
        actions={<Switch words checked={v.made_on} disabled={!canManage} onChange={x => set({ made_on: x })} label="Text guests when a booking is made" testid="made-on" />}>
        {v.made_on && (
          <>
            <Field group label="Who gets it" hint={v.made_to === 'everyone' ? 'Guests with an email address get the email as well.' : 'Guests with an email address get only the email.'}>
              <Segmented value={v.made_to} disabled={!canManage} label="Who gets it" onChange={x => set({ made_to: x })}
                options={[{ value: 'everyone', label: 'Everyone' }, { value: 'no_email', label: 'Only guests with no email' }]} />
            </Field>
            <Words kind="booking_made" value={v.made_words} venueName={venueName} disabled={!canManage} onChange={x => set({ made_words: x })} />
          </>
        )}
      </Section>
      <Section title="On the day, to confirm" hint="The link opens their booking, with a button to say they are coming, and ways to change or cancel it."
        actions={<Switch words checked={v.day_on} disabled={!canManage} onChange={x => set({ day_on: x })} label="Ask guests to confirm on the day" testid="day-on" />}>
        {v.day_on && (
          <>
            <Field label="Send it at" hint="Not to someone who booked or moved that same day, whose table is within the hour, or whom you have marked Re-confirmed.">
              <input type="time" value={v.day_at} disabled={!canManage} onChange={e => e.target.value && set({ day_at: e.target.value })} className={cn(inputCls, 'w-36')} data-testid="day-at" />
            </Field>
            <Words kind="booking_day" value={v.day_words} venueName={venueName} disabled={!canManage} onChange={x => set({ day_words: x })} />
            <p className="text-sm">Bookings then show <strong>Asked to confirm</strong>, and <strong>Guest confirmed</strong> once they answer. Nothing is cancelled when they don&apos;t.</p>
          </>
        )}
      </Section>
      </>}
      <p className="text-sm text-muted-foreground max-w-prose">{part === 'orders' ? 'Keep this to the order itself.' : 'Keep these to the booking itself.'} A text with an offer in it is advertising, and needs the guest&apos;s agreement first.</p>
      {canManage && <SaveRow dirty={dirty} mutation={save} disabled={!!wrong} refused={wrong || undefined} onSave={() => { const { made_on, made_to, made_words, day_on, day_at, day_words, order_words } = v; save.mutate({ made_on, made_to, made_words, day_on, day_at, day_words, order_words }) }} testid="texts-save" />}
    </div>
  )
}
