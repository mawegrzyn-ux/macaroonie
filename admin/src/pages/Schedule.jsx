// src/pages/Schedule.jsx: the Booking hours page (/schedule).
// The usual week (each day's sittings, and the guests each time takes) beside
// the closed days and special hours. What it says is worked out in
// components/bookings/scheduleWords.js; switching a day off asks first
// (components/bookings/scheduleAsk.js).

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { CalendarX, ChevronDown, ChevronUp, Copy, Pencil, Plus } from 'lucide-react'
import { PlainForm } from '@/components/forms/PlainForm'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import { dayOffAsk, exceptionDayAsk } from '@/components/bookings/scheduleAsk'
import {
  WEEK, byDate, datesText, dayText, hhmm, hoursSentence, sittingBody, sittingForm, sittingProblem, sittingText, takenText,
} from '@/components/bookings/scheduleWords'
import { venueToday } from '@/components/bookings/venueTime'
import { cn, DAYS, INTERVALS } from '@/lib/utils'
import { usePageVenue } from '@/components/layout/venue'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import {
  Ask, Btn, Chip, ConfirmDelete, ErrorNote, Field, IconBtn, Note, NumberBox, PageHeader, Pick, Section, Switch, btnCls, inputCls,
} from '@/components/kit'
import { pageLink } from '@shared/nav/links.js'

// A schedule or exception save changes the sittings the Timeline, the Bookings list and the
// phone have cached for a day, so their queries are refreshed with the page's own.
function refreshSchedule(qc, key, venueId) {
  qc.invalidateQueries({ queryKey: [key, venueId] })
  qc.invalidateQueries({ queryKey: ['sittings-for-date', venueId] })
  qc.invalidateQueries({ queryKey: ['slots-overlay', venueId] })
}

// The times guests can pick in a sitting: from its first to its last, both included.
function sittingTimes(opensAt, closesAt, every) {
  const mins = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m }
  const out = []
  for (let m = mins(opensAt); m <= mins(closesAt); m += every) {
    out.push(String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'))
  }
  return out
}

// The limits with one time's changed: none is no entry at all, in the times' order, so "changed" can be read by comparing.
function withLimit(caps, time, value) {
  const rows = Object.entries(caps).filter(([t]) => t !== time)
  if (value != null) rows.push([time, value])
  return Object.fromEntries(rows.sort(([x], [y]) => x.localeCompare(y)))
}

// ── A sitting's form: a new one, or one being changed ─────────────────
function SittingForm({ sitting = null, mutation, onSave, onCancel }) {
  const [f, setF] = useState(() => sittingForm(sitting))
  const [start] = useState(f)
  const set = (key, value) => setF(p => ({ ...p, [key]: value }))
  const dirty = JSON.stringify(f) !== JSON.stringify(start)
  useUnsavedWork(dirty)
  const problem = sittingProblem(f)
  return (
    <div className="rounded-xl bg-background p-4 space-y-4" data-testid="sitting-form">
      <div className="flex flex-wrap gap-3">
        <Field label="First booking" className="w-32">
          <input type="time" step="900" value={f.opens_at} onChange={e => set('opens_at', e.target.value)} className={inputCls} />
        </Field>
        <Field label="Last booking" className="w-32">
          <input type="time" step="900" value={f.closes_at} onChange={e => set('closes_at', e.target.value)} className={inputCls} />
        </Field>
        <Field label="Guests at each time" className="w-40" hint="Empty: no limit">
          <NumberBox value={f.default_max_covers === '' ? null : f.default_max_covers} onChange={v => set('default_max_covers', v ?? '')}
            ariaLabel="Guests at each time" placeholder="No limit" className="w-full" />
        </Field>
        <Field label="Doors close" className="w-32" hint="If earlier">
          <input type="time" step="900" value={f.doors_close_time} onChange={e => set('doors_close_time', e.target.value)} className={inputCls} />
        </Field>
        <Field label="Name" className="flex-1 min-w-[10rem]" hint="Shown to staff, as the heading on Bookings">
          <input type="text" value={f.name} maxLength={100} placeholder="Lunch, Dinner, Brunch" onChange={e => set('name', e.target.value)} className={inputCls} />
        </Field>
      </div>
      {problem && <p className="text-sm text-amber-800">{problem}</p>}
      <ErrorNote error={mutation.error} />
      <div className="flex flex-wrap gap-2">
        <Btn kind="main" busy={mutation.isPending} disabled={!!problem || (!!sitting && !dirty)} onClick={() => onSave(sittingBody(f))}>
          {sitting ? 'Save' : 'Add these times'}
        </Btn>
        <Btn onClick={onCancel}>Cancel</Btn>
      </div>
    </div>
  )
}

// ── The guests each time takes, when it isn't the sitting's own figure ──
function TimeLimits({ sitting, every, venueId, onDone }) {
  const api = useApi()
  const qc = useQueryClient()
  // TIME columns come back as HH:MM:SS.
  const [start] = useState(() => Object.fromEntries((sitting.caps ?? []).map(c => [hhmm(c.slot_time), c.max_covers])))
  const [caps, setCaps] = useState(start)
  const dirty = JSON.stringify(caps) !== JSON.stringify(start)
  useUnsavedWork(dirty)
  const save = useMutation({
    mutationFn: () => api.put(`/venues/${venueId}/schedule/sittings/${sitting.id}/caps`,
      Object.entries(caps).filter(([, v]) => v != null).map(([slot_time, max_covers]) => ({ slot_time, max_covers }))),
    onSuccess: () => { refreshSchedule(qc, 'schedule', venueId); onDone() },
  })
  const usual = sitting.default_max_covers == null ? 'no limit' : sitting.default_max_covers
  return (
    <div className="rounded-xl bg-background p-4 space-y-4" data-testid="time-limits">
      <p className="text-sm text-muted-foreground">
        Guests who can book each time. Empty means the sitting&apos;s own ({usual}); 0 takes a time off.
      </p>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-2">
        {sittingTimes(hhmm(sitting.opens_at), hhmm(sitting.closes_at), every).map(time => (
          <label key={time} className="flex items-center gap-2 text-sm tabular-nums">
            <span className="w-12 shrink-0">{time}</span>
            <NumberBox value={caps[time] ?? null} ariaLabel={'Guests at ' + time} placeholder={String(usual)}
              onChange={v => setCaps(p => withLimit(p, time, v))}
              className={cn('w-full min-w-0', caps[time] === 0 && 'border-red-400 text-red-800')} />
          </label>
        ))}
      </div>
      <ErrorNote error={save.error} />
      <div className="flex flex-wrap gap-2">
        <Btn kind="main" busy={save.isPending} disabled={!dirty} onClick={() => save.mutate()}>Save</Btn>
        <Btn onClick={onDone}>{dirty ? 'Cancel' : 'Close'}</Btn>
      </div>
    </div>
  )
}

/**
 * A day's sittings: each with its times and what it takes, a form to change
 * one, and Add. `routes` are the paths they save to (a weekday's, or a day of
 * an exception's); `limits(sitting, close)` draws the guests for each time.
 */
function Sittings({ sittings, routes, queryKey, venueId, canManage, when, limits, startAdding = false }) {
  const api = useApi()
  const qc = useQueryClient()
  const [open, setOpen] = useState(null)          // { id, what: 'edit' | 'limits' } or { what: 'new' }
  const [adding, setAdding] = useState(startAdding)
  const done = () => { refreshSchedule(qc, queryKey, venueId); setOpen(null); setAdding(false) }
  const add = useMutation({ mutationFn: body => api.post(routes.add, body), onSuccess: done })
  const change = useMutation({ mutationFn: ({ id, body }) => api.patch(routes.one(id), body), onSuccess: done })
  const remove = useMutation({ mutationFn: id => api.delete(routes.one(id)), onSuccess: done })
  return (
    <div className="space-y-2">
      {sittings.map(s => {
        const times = hhmm(s.opens_at) + ' to ' + hhmm(s.closes_at)
        const mine = open?.id === s.id ? open.what : null
        if (mine === 'edit') {
          return <SittingForm key={s.id} sitting={s} mutation={change} onSave={body => change.mutate({ id: s.id, body })} onCancel={() => setOpen(null)} />
        }
        return (
          <div key={s.id} className="space-y-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-background pl-4 pr-1 py-1 min-h-[56px]" data-testid="sitting">
              <div className="flex-1 min-w-[9rem]">
                <p className="text-base font-semibold tabular-nums">{times}{s.name && <span className="font-normal text-muted-foreground"> {s.name}</span>}</p>
                <p className="text-xs text-muted-foreground first-letter:uppercase">
                  {sittingText(s)}{(s.caps ?? []).length > 0 && ', ' + s.caps.length + (s.caps.length === 1 ? ' time has its own' : ' times have their own')}
                </p>
              </div>
              {limits && (
                <Btn kind="quiet" onClick={() => setOpen(mine === 'limits' ? null : { id: s.id, what: 'limits' })} aria-expanded={mine === 'limits'}>
                  Guests by time {mine === 'limits' ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </Btn>
              )}
              {canManage && (
                <>
                  <IconBtn icon={Pencil} label={'Change ' + times} onClick={() => { change.reset(); setOpen({ id: s.id, what: 'edit' }) }} />
                  <ConfirmDelete label={'Delete ' + times} disabled={remove.isPending} onConfirm={() => remove.mutate(s.id)}
                    message={'Guests can\'t book ' + times + ' on ' + when + ' any more. Bookings already made stay.'} />
                </>
              )}
            </div>
            {mine === 'limits' && limits(s, () => setOpen(null))}
          </div>
        )
      })}
      <ErrorNote error={remove.error} />
      {canManage && (adding
        ? <SittingForm mutation={add} onSave={body => add.mutate(body)} onCancel={() => setAdding(false)} />
        : <Btn kind="quiet" onClick={() => { add.reset(); setAdding(true) }}><Plus className="w-4 h-4" /> {sittings.length ? 'Add more times' : 'Add times'}</Btn>)}
    </div>
  )
}

// What a button in the page's head opened, wherever the page was scrolled to:
// brought into view, with the keyboard in it.
function intoView(el) {
  if (!el) return
  el.scrollIntoView({ block: 'center' })
  el.focus({ preventScroll: true })
}

// ── A day of the usual week ───────────────────────────────────────────
function DayCard({ dow, template, venueId, exceptions, today, canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const day = DAYS[dow]
  const isOpen = template?.is_open ?? false
  const [asking, setAsking] = useState(false)     // switching the day off asks first; on saves at the tap
  const [copying, setCopying] = useState(false)
  const [copyFrom, setCopyFrom] = useState('')    // the day picked: asked about before its hours take this day's place
  const stopCopying = () => { setCopying(false); setCopyFrom('') }
  const base = `/venues/${venueId}/schedule`
  const done = () => { refreshSchedule(qc, 'schedule', venueId); stopCopying() }
  const save = useMutation({
    mutationFn: next => api.put(`${base}/template/${dow}`, { is_open: isOpen, slot_interval_mins: template?.slot_interval_mins ?? 15, ...next }),
    onSuccess: done,
  })
  const copy = useMutation({ mutationFn: from => api.post(`${base}/copy-day`, { source_dow: Number(from), target_dow: dow }), onSuccess: done })
  const offAsk = dayOffAsk({ day, dow, isOpen, exceptions, today })
  const every = template?.slot_interval_mins ?? 15
  function tapSwitch() {
    setAsking(!!offAsk)
    if (!offAsk) save.mutate({ is_open: !isOpen })
  }
  return (
    <div className="rounded-xl bg-muted p-3 space-y-2" data-testid={'day-' + dow} data-open={isOpen ? '1' : '0'}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 min-h-[48px]">
        {canManage
          ? <Switch checked={isOpen} onChange={tapSwitch} disabled={save.isPending} label={day + ' open'} testid={'day-switch-' + dow} />
          : null}
        <p className={cn('text-lg font-bold flex-1 min-w-[8rem]', !canManage && 'pl-1')}>
          {day}{!isOpen && <span className="font-normal text-muted-foreground text-sm"> No bookings</span>}
        </p>
        {isOpen && (canManage ? (
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            A time every
            <Pick value={every} label={'Minutes between times on ' + day + 's'} disabled={save.isPending}
              onChange={v => save.mutate({ slot_interval_mins: Number(v) })} options={INTERVALS} />
          </label>
        ) : <span className="text-sm text-muted-foreground">A time every {every} minutes</span>)}
        {canManage && (copying ? (
          <Pick value={copyFrom} label={'Copy to ' + day + ' from'} disabled={copy.isPending} onChange={setCopyFrom} autoFocus>
            <option value="">Copy from which day?</option>
            {WEEK.filter(d => d !== dow).map(d => <option key={d} value={d}>{DAYS[d]}</option>)}
          </Pick>
        ) : <IconBtn icon={Copy} label={'Copy another day to ' + day} onClick={() => { copy.reset(); setCopying(true) }} />)}
      </div>
      <ErrorNote error={save.error || copy.error} />
      {copying && copyFrom !== '' && (
        <Ask title={(template?.sittings ?? []).length ? 'Replace ' + day + '\'s times with ' + DAYS[copyFrom] + '\'s?' : 'Copy ' + DAYS[copyFrom] + '\'s times to ' + day + '?'}
          text={'Every ' + day + ' from now on. Bookings already taken stay.'} danger={false} yes={(template?.sittings ?? []).length ? 'Yes, replace them' : 'Yes, copy them'} no={'Keep ' + day + '\'s'}
          busy={copy.isPending} testid={'copy-day-ask-' + dow} onYes={() => copy.mutate(copyFrom)} onNo={stopCopying} />
      )}
      {asking && offAsk && (
        <Ask title={offAsk.title} text={offAsk.text} yes={offAsk.yes} no={offAsk.no} testid={'day-off-ask-' + dow}
          onYes={() => { setAsking(false); save.mutate({ is_open: false }) }} onNo={() => setAsking(false)} />
      )}
      {isOpen && (
        <Sittings sittings={template?.sittings ?? []} queryKey="schedule" venueId={venueId} canManage={canManage} when={day + 's'}
          routes={{ add: `${base}/template/${dow}/sittings`, one: id => `${base}/sittings/${id}` }}
          limits={canManage ? (s, close) => <TimeLimits sitting={s} every={every} venueId={venueId} onDone={close} /> : null} />
      )}
    </div>
  )
}

// ── Closed days and special hours ─────────────────────────────────────
function SpecialDays({ exceptions, today, venueId, canManage, adding, setAdding }) {
  const [past, setPast] = useState(false)
  const { ahead, over } = byDate(exceptions, today)
  return (
    <Section title="Closed days and special hours" testid="special-days" bodyClass="space-y-3"
      hint="They take the place of the usual week on their dates.">
      {/* The plain form drawn from the route's schema, the same one Pepper's
          open_form opens (Pepper-first 8A3). */}
      {adding && (
        <div ref={intoView} tabIndex={-1} className="rounded-xl bg-background p-4 outline-none" data-testid="exception-new">
          <PlainForm formKey="closure" venueId={venueId} onSaved={() => setAdding(false)} onCancel={() => setAdding(false)} />
        </div>
      )}
      {ahead.map(e => <SpecialDay key={e.id} exc={e} venueId={venueId} today={today} canManage={canManage} />)}
      {!ahead.length && !adding && <p className="text-sm text-muted-foreground">None coming up. The usual week applies every day.</p>}
      {over.length > 0 && (
        <Btn kind="quiet" onClick={() => setPast(v => !v)} aria-expanded={past}>
          {past ? 'Hide past dates' : 'Show ' + over.length + (over.length === 1 ? ' past date' : ' past dates')}
          {past ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </Btn>
      )}
      {past && over.map(e => <SpecialDay key={e.id} exc={e} venueId={venueId} today={today} canManage={canManage} />)}
    </Section>
  )
}

function SpecialDay({ exc, venueId, today, canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const remove = useMutation({
    mutationFn: () => api.delete(`/venues/${venueId}/schedule/exceptions/${exc.id}`),
    onSuccess: () => refreshSchedule(qc, 'exceptions', venueId),
  })
  const taken = takenText(exc.taken)
  const own = (exc.day_templates ?? []).length
  return (
    <div className="rounded-xl bg-background p-3 pl-4 space-y-2" data-testid="special-day" data-closed={exc.is_closed ? '1' : '0'}>
      <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
        <div className="flex-1 min-w-[7rem]">
          <p className="text-base font-semibold break-words">{exc.name}</p>
          <p className="text-sm text-muted-foreground">{datesText(exc.date_from, exc.date_to, today)}</p>
        </div>
        <Chip tone={exc.is_closed ? 'late' : 'info'}>{exc.is_closed ? 'Closed' : 'Special hours'}</Chip>
        {canManage && (
          <ConfirmDelete onConfirm={() => remove.mutate()} disabled={remove.isPending} label={'Delete ' + exc.name}
            message={'Delete "' + exc.name + '"? Its dates go back to the usual week, or to another special day that covers them.'} />
        )}
      </div>
      <ErrorNote error={remove.error} />
      {taken && (
        <Note tone="late" testid="closure-taken">
          <p>{taken}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {(exc.taken.days ?? []).map(d => (
              <Link key={d.day} to={pageLink('/bookings', { venue: venueId, date: d.day })} className={btnCls('plain', 'text-foreground')}>
                {dayText(d.day, today)}: {d.bookings} {d.bookings === 1 ? 'booking' : 'bookings'}
              </Link>
            ))}
          </div>
        </Note>
      )}
      {!exc.is_closed && (
        <>
          <Btn kind="quiet" onClick={() => setOpen(v => !v)} aria-expanded={open}>
            {own ? 'Its hours' : canManage ? 'Set its hours' : 'Its hours'} {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </Btn>
          {!own && !open && <p className="text-sm text-amber-800">No hours of its own yet: the usual week still applies.</p>}
          {open && (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">A day switched on here has its own times on these dates. The others keep the usual week&apos;s.</p>
              {WEEK.map(dow => (
                <SpecialDayHours key={dow} exc={exc} dow={dow} venueId={venueId} canManage={canManage}
                  template={exc.day_templates?.find(t => t.day_of_week === dow) ?? null} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

function SpecialDayHours({ exc, dow, template, venueId, canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const isOpen = template?.is_open ?? false
  const base = `/venues/${venueId}/schedule/exceptions/${exc.id}`
  const [asking, setAsking] = useState(false)
  const [fresh, setFresh] = useState(false)       // just given its own times: the first one is what to fill in next
  const save = useMutation({
    mutationFn: () => api.put(`${base}/template/${dow}`, { is_open: !isOpen, slot_interval_mins: template?.slot_interval_mins ?? 15 }),
    onSuccess: () => { setFresh(!isOpen && !template?.sittings?.length); refreshSchedule(qc, 'exceptions', venueId) },
  })
  // Asked first when the tap closes the day to guests, either way it goes.
  const ask = exceptionDayAsk({ day: DAYS[dow], template, name: exc.name })
  function tapSwitch() {
    setAsking(!!ask)
    if (!ask) save.mutate()
  }
  return (
    <div className="rounded-xl bg-muted p-2 space-y-2" data-testid={'special-hours-' + dow}>
      <div className="flex items-center gap-2">
        {canManage && <Switch checked={isOpen} onChange={tapSwitch} disabled={save.isPending} label={DAYS[dow] + ' open in ' + exc.name} />}
        <span className={cn('text-base font-semibold', !canManage && 'px-2 py-2')}>{DAYS[dow]}</span>
        <span className="text-sm text-muted-foreground">{!template ? 'The usual week' : isOpen ? '' : 'Closed'}</span>
      </div>
      <ErrorNote error={save.error} />
      {asking && ask && (
        <Ask title={ask.title} text={ask.text} yes={ask.yes} no={ask.no} testid={'exception-day-ask-' + dow}
          onYes={() => { setAsking(false); save.mutate() }} onNo={() => setAsking(false)} />
      )}
      {isOpen && (
        <Sittings key={fresh ? 'fresh' : 'own'} sittings={template?.sittings ?? []} queryKey="exceptions" venueId={venueId} canManage={canManage}
          when={DAYS[dow] + 's in "' + exc.name + '"'} startAdding={fresh}
          routes={{ add: `${base}/template/${dow}/sittings`, one: id => `${base}/sittings/${id}` }} />
      )}
    </div>
  )
}

// ── The page ──────────────────────────────────────────────────────────
export default function Schedule() {
  const api = useApi()
  const qc = useQueryClient()
  const { canManage } = usePermission('schedule')
  const [copying, setCopying] = useState(false)
  const [from, setFrom] = useState('')
  const [adding, setAdding] = useState(false)

  const { data: venues = [] } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const [venueId] = usePageVenue(venues, { onPick: () => { setCopying(false); setAdding(false) } })
  const schedule = useQuery({
    queryKey: ['schedule', venueId], queryFn: () => api.get(`/venues/${venueId}/schedule`), enabled: !!venueId,
  })
  const special = useQuery({
    queryKey: ['exceptions', venueId], queryFn: () => api.get(`/venues/${venueId}/schedule/exceptions`), enabled: !!venueId,
  })
  const today = venueToday(venues.find(v => v.id === venueId)?.timezone)
  const copy = useMutation({
    mutationFn: () => api.post(`/venues/${venueId}/schedule/copy-from`, { source_venue_id: from }),
    onSuccess: () => { refreshSchedule(qc, 'schedule', venueId); setCopying(false); setFrom('') },
  })

  const byDow = Object.fromEntries((schedule.data ?? []).map(t => [t.day_of_week, t]))
  const others = venues.filter(v => v.id !== venueId)
  const ready = schedule.data && special.data

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Booking hours" says={ready ? hoursSentence(schedule.data, special.data, today) : null}>
        {canManage && others.length > 0 && (
          <Btn onClick={() => { copy.reset(); setCopying(v => !v) }} aria-expanded={copying}><Copy className="w-4 h-4" /> Copy a venue</Btn>
        )}
        {canManage && (
          <Btn kind="main" disabled={!venueId} onClick={() => setAdding(true)} data-testid="close-a-day"><CalendarX className="w-4 h-4" /> Close a day</Btn>
        )}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pb-8 pt-2 space-y-4">
        {!canManage && <ReadOnlyNotice what="when guests can book" />}
        {copying && (
          <Note tone="due" testid="copy-venue">
            <p ref={intoView} tabIndex={-1} className="mb-2 outline-none">Copies another venue&apos;s usual week here. The hours below are replaced; closed days and special hours stay.</p>
            <div className="flex flex-wrap items-center gap-2 text-foreground">
              <Pick value={from} label="Copy from which venue" onChange={setFrom}>
                <option value="">Which venue?</option>
                {others.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
              </Pick>
              <Btn kind="main" busy={copy.isPending} disabled={!from} onClick={() => copy.mutate()}>Replace the week</Btn>
              <Btn onClick={() => setCopying(false)}>Cancel</Btn>
            </div>
            <ErrorNote error={copy.error} />
          </Note>
        )}
        <ErrorNote error={schedule.error || special.error} />
        {!ready && !schedule.error && !special.error && <p className="text-muted-foreground text-sm">Loading…</p>}
        {ready && (
          // Keyed by venue: an open form or question never moves to another venue's day.
          <div key={venueId} className="grid gap-5 items-start min-[1000px]:grid-cols-[minmax(0,1fr)_minmax(0,21rem)] xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
            <section aria-label="The usual week" className="space-y-2 min-w-0">
              <h2 className="text-lg font-bold px-1">The usual week</h2>
              {WEEK.map(dow => (
                <DayCard key={dow} dow={dow} template={byDow[dow]} venueId={venueId} exceptions={special.data} today={today} canManage={canManage} />
              ))}
            </section>
            <div className={cn('min-w-0', adding && 'max-[999px]:order-first')}>
              <SpecialDays exceptions={special.data} today={today} venueId={venueId} canManage={canManage} adding={adding} setAdding={setAdding} />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
