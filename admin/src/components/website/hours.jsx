// Website > Opening hours: the hours guests read, either the venue's booking
// hours as they are or a week typed in here. Both are kept: going back to the
// booking hours and here again finds the typed week as it was.

import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { Ask, Btn, ErrorNote, IconBtn, Section, Segmented, inputCls } from '@/components/kit'
import { Loading, OfficeLink, SavePart, usePart } from './parts'
import { WEEK, addSitting, dayWords, hoursProblem, hoursRows, openDay, weekOf } from './partsWords'

const NO_ROWS = []
const SOURCES = [{ value: 'venue', label: 'The same as booking hours' }, { value: 'manual', label: 'Typed in here' }]

function Day({ name, day, onChange, disabled }) {
  const change = (i, patch) => onChange({ ...day, sittings: day.sittings.map((s, j) => (j === i ? { ...s, ...patch } : s)) })
  return (
    <div className="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3" data-testid={'hours-' + name.toLowerCase()}>
      <span className="w-24 text-sm font-semibold leading-[48px]">{name}</span>
      <label className="inline-flex items-center gap-2 h-12 w-24 text-sm cursor-pointer touch-manipulation">
        <input type="checkbox" checked={day.closed} disabled={disabled} aria-label={name + ' closed'}
          onChange={e => onChange(e.target.checked ? { ...day, closed: true } : openDay(day))}
          className="w-5 h-5 shrink-0 accent-[hsl(var(--primary-ink,var(--primary)))]" />
        Closed
      </label>
      {!day.closed && (
        <div className="flex-1 basis-80 space-y-2">
          {day.sittings.map((s, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <input type="time" value={s.opens_at} onChange={e => change(i, { opens_at: e.target.value })} aria-label={name + ' opens'} className={cn(inputCls, 'w-32')} />
              <span className="text-sm">to</span>
              <input type="time" value={s.closes_at} onChange={e => change(i, { closes_at: e.target.value })} aria-label={name + ' closes'} className={cn(inputCls, 'w-32')} />
              <input value={s.label} onChange={e => change(i, { label: e.target.value })} maxLength={50} placeholder="Lunch, if you want a name" aria-label={name + ', name of these hours'}
                className={cn(inputCls, 'flex-1 min-w-[10rem] max-w-[16rem]')} />
              {!disabled && day.sittings.length > 1 && (
                <IconBtn icon={X} danger label={'Take out ' + name + ' ' + (s.opens_at || 'these hours')}
                  onClick={() => onChange({ ...day, sittings: day.sittings.filter((_, j) => j !== i) })} />
              )}
            </div>
          ))}
          {!disabled && <Btn kind="quiet" onClick={() => onChange(addSitting(day))}><Plus className="w-4 h-4" /> More hours that day</Btn>}
        </div>
      )}
    </div>
  )
}

function TypedWeek({ venueId, rows }) {
  const api = useApi()
  const qc = useQueryClient()
  const { canManage } = usePermission('website')
  const saved = useMemo(() => weekOf(rows), [rows])
  const part = usePart({
    id: venueId,
    saved,
    send: (week, id) => api.post('/website/opening-hours?venue_id=' + id, hoursRows(week)),
    done: (_, id) => qc.invalidateQueries({ queryKey: ['website-hours', id] }),
  })
  return (
    <>
      <Section title="The week" hint="Open past midnight? Type the time you close: 17:00 to 01:00.">
        <div className="rounded-xl bg-background divide-y" data-testid="hours-week">
          {WEEK.map(({ day, name }) => (
            <Day key={day} name={name} day={part.value[day]} disabled={!canManage} onChange={next => part.set({ [day]: next })} />
          ))}
        </div>
      </Section>
      <SavePart part={part} refused={hoursProblem(part.value)} label="Save these hours" />
    </>
  )
}

export function HoursSection({ config, venueId: given }) {
  const api = useApi()
  const qc = useQueryClient()
  const { canManage } = usePermission('website')
  const venueId = config?.venue_id || given
  const source = config?.opening_hours_source || 'venue'
  const [asking, setAsking] = useState(null)   // { venueId, source: the one to change to }
  const { data: rows = NO_ROWS, isLoading, error } = useQuery({
    queryKey: ['website-hours', venueId, source],
    queryFn: () => api.get('/website/opening-hours?venue_id=' + venueId),
    enabled: !!venueId,
  })
  const change = useMutation({
    mutationFn: async ({ id, next, shown }) => {
      if (!config?.id) await api.post('/website/config', { venue_id: id })
      const cfg = await api.patch('/website/config?venue_id=' + id, { opening_hours_source: next })
      // The first time: start from what guests read now, not from a week of Closed.
      if (next === 'manual' && shown.length) {
        const typed = await api.get('/website/opening-hours?venue_id=' + id)
        if (!typed.some(h => !h.is_closed && h.opens_at)) await api.post('/website/opening-hours?venue_id=' + id, hoursRows(weekOf(shown)))
      }
      return cfg
    },
    onSuccess: (cfg, { id }) => {
      setAsking(null)
      qc.setQueryData(['website-config', id], cfg)
      qc.invalidateQueries({ queryKey: ['website-configs'] })
    },
    onSettled: (_, __, { id }) => qc.invalidateQueries({ queryKey: ['website-hours', id] }),
  })
  if (!venueId) return <p className="text-sm text-muted-foreground">Pick a venue at the top first.</p>
  const ask = asking?.venueId === venueId ? asking.source : null
  const week = weekOf(rows)
  return (
    <div className="space-y-4">
      <Section title="Opening hours" hint="What guests read on your website and what search engines are told.">
        <Segmented value={source} options={SOURCES} label="Where the hours come from" disabled={!canManage || change.isPending} testid="hours-source"
          onChange={next => { change.reset(); setAsking(next === source ? null : { venueId, source: next }) }} />
        <p className="text-sm text-muted-foreground">Guests see a change of this once you publish. The hours themselves are always up to date.</p>
        {ask && (
          <Ask danger={false} testid="hours-source-ask"
            title={ask === 'manual' ? "Type the website's hours in here?" : 'Show your booking hours on the website?'}
            text={ask === 'manual' ? 'They stop following your booking hours: when those change, change these too. What guests can book stays the same. Guests read the typed hours once you publish.'
              : 'The hours typed in here are kept, in case you want them back. Anything not saved is lost. Guests read your booking hours once you publish.'}
            yes={ask === 'manual' ? 'Yes, type them in' : 'Yes, show booking hours'} busy={change.isPending} error={change.error}
            onYes={() => change.mutate({ id: venueId, next: ask, shown: rows })} onNo={() => setAsking(null)} />
        )}
        <ErrorNote error={error} />
        {isLoading && <Loading />}
        {!isLoading && !error && source === 'venue' && (
          <>
            <div className="rounded-xl bg-background divide-y" data-testid="hours-shown">
              {WEEK.map(({ day, name }) => (
                <div key={day} className="flex flex-wrap gap-x-4 px-4 py-3 text-sm">
                  <span className="w-24 font-semibold">{name}</span>
                  <span className={cn('flex-1', week[day].closed && 'text-muted-foreground')}>{dayWords(week[day])}</span>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <p className="flex-1 basis-64 text-sm text-muted-foreground">Change them on Booking hours and they change here by themselves.</p>
              <OfficeLink to="/schedule">Booking hours</OfficeLink>
            </div>
          </>
        )}
      </Section>
      {!isLoading && !error && source === 'manual' && <TypedWeek venueId={venueId} rows={rows} />}
    </div>
  )
}
