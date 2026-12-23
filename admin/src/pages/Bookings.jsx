// src/pages/Bookings.jsx: a day's bookings as a list (/bookings).
//
// The day, one sentence on it, then the bookings under each sitting in the
// order they start. A tap on a row opens the booking: beside the list on a
// wide screen, over it on a tablet (BookingDrawer.jsx). The button at a row's
// end is the step that usually comes next, today only (nextStatus() in
// statuses.js). What each choice shows and who is late: dayList.js.
// ?booking=<id> opens that booking on its venue and day (a report's row links
// here: lib/linked.js); ?venue=&date= from Pepper's open_page (lib/deepLink.js).
// Every time and today are the selected venue's clock (venues.timezone,
// venueTime.js, BK2 R16), whatever the browser's zone is.

import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { addDays, format, parseISO } from 'date-fns'
import { ArrowRight, ChevronLeft, ChevronRight, Download, Lock, Plus, Search, StickyNote, TriangleAlert, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { saveFile } from '@/lib/officeApp'
import { cn, STATUS_LABELS, STATUS_COLOURS } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { usePepperPage } from '@/lib/pepperPage'
import { useDeepLink } from '@/lib/deepLink'
import { useLinked } from '@/lib/linked'
import { retryUnlessRefused } from '@/components/reports/shared'
import { usePageVenue } from '@/components/layout/venue'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { useTimelineSettings } from '@/contexts/TimelineSettingsContext'
import { Btn, Chip, DateButton, EmptyPage, ErrorNote, IconBtn, Note, PageHeader, Segmented, ViewOnly, inputCls } from '@/components/kit'
import BookingDrawer from '@/components/bookings/BookingDrawer'
import NewBookingModal from '@/components/bookings/NewBookingModal'
import BookedNote from '@/components/bookings/BookedNote'
import { nextStatus, STATUS_ACTIONS } from '@/components/bookings/statuses'
import { allergyIn, guestsText, placeText, tableText } from '@/components/bookings/bookingText'
import { SHOWS, bySitting, choices, daySentence, matches, minutesLate } from '@/components/bookings/dayList'
import { useVenueTables } from '@/components/bookings/editors'
import { closedDayText } from '@/components/bookings/scheduleWords'
import { venueDay, venueToday, venueTime } from '@/components/bookings/venueTime'
import { WalkInChip } from '@/components/bookings/walkIn'
import { DepositChip } from '@/components/bookings/DepositRequestPanel'
import { csvCell } from '@shared/reports/format.js'

/** True while the screen is at least this wide. */
function useWide(px) {
  const [wide, setWide] = useState(() => window.matchMedia(`(min-width: ${px}px)`).matches)
  useEffect(() => {
    const m = window.matchMedia(`(min-width: ${px}px)`)
    const fn = () => setWide(m.matches)
    m.addEventListener('change', fn)
    return () => m.removeEventListener('change', fn)
  }, [px])
  return wide
}

/** The time now, again every half minute: who is late changes with nobody touching the page. */
function useNow() {
  const [now, setNow] = useState(Date.now)
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t) }, [])
  return now
}

const NONE = []

export default function Bookings() {
  const api = useApi()
  const qc = useQueryClient()
  const leave = useLeaveQuestion()
  const { selectedDate, setSelectedDate: setDate } = useTimelineSettings()
  const [selected, setSelected] = useState(null)
  const [typed, setTyped] = useState('')
  const [show, setShow] = useState('coming')
  const [adding, setAdding] = useState(false)
  const [booked, setBooked] = useState(null)     // the booking just made, said at the top
  const wide = useWide(1240)
  const now = useNow()
  // Bookings = View: no new booking and no status changes from the list.
  const perm = usePermission('bookings')
  const { canManage } = perm

  const { data: venues = NONE, isSuccess: venuesLoaded } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const [venueId, setVenueId] = usePageVenue(venues, { onPick: () => { setSelected(null); setBooked(null) } })
  useDeepLink('/bookings', {
    ready: venuesLoaded,
    apply: l => {
      if (l.venue && venues.some(v => v.id === l.venue)) setVenueId(l.venue)
      if (l.date) setDate(l.date)
    },
  })

  // The day shown: the one picked (kept with the Timeline), else the venue's
  // today, never the browser's (BK2 R10). The venue is known once the venues load.
  const tz = venues.find(v => v.id === venueId)?.timezone
  const today = venueToday(tz)
  const date = selectedDate ?? today
  usePepperPage({ venueId, date })

  const { data: rules } = useQuery({ queryKey: ['rules', venueId], queryFn: () => api.get(`/venues/${venueId}/rules`), enabled: !!venueId })
  const { data: tables } = useVenueTables(venueId)
  const list = useQuery({ queryKey: ['bookings', venueId, date], queryFn: () => api.get(`/bookings?venue_id=${venueId}&date=${date}`), enabled: !!venueId })
  const { data: hours } = useQuery({
    queryKey: ['sittings-for-date', venueId, date],
    queryFn: () => api.get(`/venues/${venueId}/schedule/sittings-for-date?date=${date}`),
    enabled: !!venueId,
  })
  const bookings = list.data ?? NONE
  const setStatus = useMutation({
    mutationFn: ({ id, status }) => api.patch(`/bookings/${id}/status`, { status }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['bookings', venueId] }),
  })

  // Typing looks through the whole day, whatever is chosen above the list.
  const rows = useMemo(() => bookings.filter(b => (typed.trim() ? matches(b, typed) : SHOWS[show](b))), [bookings, show, typed])
  const groups = useMemo(() => bySitting(rows, hours?.sittings, tz), [rows, hours, tz])
  const closed = closedDayText(hours?.closed, date)

  // The panel shows the booking as the list has it.
  const shown = selected ? bookings.find(b => b.id === selected.id) ?? selected : null
  const pick = b => leave(() => setSelected(b))
  const goTo = day => leave(() => { setDate(day); setSelected(null) })
  const step = n => goTo(format(addDays(parseISO(date), n), 'yyyy-MM-dd'))
  // A change that took the booking to another day takes the page there with it.
  function updated(row) {
    const day = row?.starts_at ? venueDay(row.starts_at, tz) : null
    if (day && day !== date) { setSelected(b => (b ? { ...b, ...row } : b)); setDate(day) }
  }

  // A booking a link asks for: its venue and its day (at the venue), with it open.
  const linked = useLinked('booking')
  const linkQ = useQuery({
    queryKey: ['booking', linked.booking], queryFn: () => api.get('/bookings/' + linked.booking),
    enabled: !!linked.booking, retry: retryUnlessRefused,
  })
  const placed = useRef(null)
  useEffect(() => {
    const b = linked.booking ? linkQ.data : null
    if (!b || placed.current === b.id) return
    placed.current = b.id
    setVenueId(b.venue_id)
    setDate(venueDay(b.starts_at, b.venue_timezone))
    setSelected(b)
  }, [linked.booking, linkQ.data]) // eslint-disable-line react-hooks/exhaustive-deps
  // Closed, or another booking picked: the link has done its job.
  useEffect(() => {
    if (linked.booking && placed.current === linked.booking && selected?.id !== linked.booking) linked.clear()
  }, [selected?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  function saveList() {
    const head = ['Guest', 'Phone', 'Email', 'Guests', 'Date', 'Start', 'End', 'Table', 'Section', 'Status', 'From the guest', 'Staff notes']
    const lines = groups.flatMap(g => g.rows).map(b => [
      b.guest_name, b.guest_phone, b.guest_email, b.covers, date, venueTime(b.starts_at, tz), b.ends_at ? venueTime(b.ends_at, tz) : '',
      tableText(b, tables), b.section_name, STATUS_LABELS[b.status] ?? b.status, b.guest_notes, b.operator_notes,
    ])
    const csv = [head, ...lines].map(l => l.map(v => csvCell(v ?? '')).join(',')).join('\r\n')
    // A browser's download, or the Office app's share sheet (lib/officeApp.jsx).
    saveFile(new Blob([csv], { type: 'text/csv' }), `bookings-${date}.csv`).catch(() => {})
  }

  const panel = shown && (
    <BookingDrawer key={shown.id} booking={shown} inlineMode={wide} onClose={() => setSelected(null)} onUpdated={updated} />
  )

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Bookings" says={list.data ? daySentence(bookings, { today: date === today, past: date < today, now }) : ' '}>
        <ViewOnly perm={perm} />
        <div className="flex items-center gap-1">
          <IconBtn icon={ChevronLeft} label="The day before" onClick={() => step(-1)} />
          <DateButton value={date} onChange={goTo} label="Day" text={(date === today ? 'Today, ' : '') + format(parseISO(date), date === today ? 'EEE d MMM' : 'EEEE d MMMM')} className="font-semibold" />
          <IconBtn icon={ChevronRight} label="The day after" onClick={() => step(1)} />
          {date !== today && <Btn onClick={() => goTo(today)}>Today</Btn>}
        </div>
        {canManage && <Btn kind="main" onClick={() => setAdding(true)} disabled={!venueId} data-testid="new-booking"><Plus className="w-4 h-4" /> New booking</Btn>}
      </PageHeader>

      <div className="flex-1 min-h-0 flex">
        <div className="flex-1 min-w-0 overflow-y-auto px-4 sm:px-6 pb-8 pt-1 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground pointer-events-none" />
              <input value={typed} onChange={e => setTyped(e.target.value)} aria-label="Find a booking" placeholder="Name, phone or email" className={cn(inputCls, 'pl-10 pr-12')} data-testid="find-booking" />
              {typed && <IconBtn icon={X} label="Clear" onClick={() => setTyped('')} className="absolute right-0 top-0" />}
            </div>
            {!typed.trim() && bookings.length > 0 && <Segmented value={show} onChange={setShow} options={choices(bookings, show)} label="Which bookings" testid="which-bookings" />}
            {rows.length > 0 && <Btn kind="quiet" className="ml-auto" onClick={saveList}><Download className="w-4 h-4" /> Save as a file</Btn>}
          </div>

          {linked.booking && linkQ.error && (
            <Note testid="link-not-found" className="flex flex-wrap items-center gap-3">
              <span className="flex-1 min-w-[12rem]">That booking couldn&apos;t be opened: {linkQ.error.message}</span>
              <Btn onClick={linked.clear}>OK</Btn>
            </Note>
          )}
          {closed && <Note tone="info" testid="closed-day">{closed} {bookings.some(SHOWS.coming) && 'The bookings below were taken before it closed, or by staff.'}</Note>}
          {booked && (
            <BookedNote booking={booked} tables={tables} tz={tz} onClose={() => setBooked(null)}
              onShow={() => leave(() => { setDate(venueDay(booked.starts_at, tz)); setTyped(''); setShow('coming'); setSelected(booked); setBooked(null) })} />
          )}
          <ErrorNote error={list.error || setStatus.error} />

          {list.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
          {list.data && !rows.length && (typed.trim()
            ? <p className="text-base">Nobody called &quot;{typed.trim()}&quot; on {format(parseISO(date), 'EEEE d MMMM')}.</p>
            : bookings.length > 0
              ? <EmptyPage title={show === 'coming' ? 'Everyone has been' : 'None'} text={show === 'coming' ? 'Nobody else is expected on this day.' : null} testid="none-of-these" />
              : (
                <EmptyPage title="No bookings on this day" text={closed ? null : 'Bookings made online show here by themselves. Add the ones you take by phone.'} testid="no-bookings">
                  {canManage && !closed && date >= today && <Btn kind="next" onClick={() => setAdding(true)}><Plus className="w-4 h-4" /> Add a booking</Btn>}
                </EmptyPage>
              ))}

          {groups.map(g => (
            <section key={g.key} className="space-y-2" data-testid="sitting">
              {g.name && (
                <h2 className="text-lg font-extrabold flex items-baseline gap-2">{g.name}
                  <span className="text-sm font-normal text-muted-foreground">{g.rows.length} {g.rows.length === 1 ? 'booking' : 'bookings'}, {guestsText(g.guests)}</span>
                </h2>
              )}
              <ul className="rounded-xl border divide-y overflow-hidden">
                {g.rows.map(b => (
                  <Row key={b.id} booking={b} tz={tz} tables={tables} late={date === today ? minutesLate(b, now) : null} selected={shown?.id === b.id} narrow={wide && !!shown}
                    next={canManage ? nextStatus(rules, b.status, date === today) : null} busy={setStatus.isPending && setStatus.variables?.id === b.id}
                    onOpen={() => pick(b)} onNext={status => setStatus.mutate({ id: b.id, status })} />
                ))}
              </ul>
            </section>
          ))}
          {typed.trim().length >= 2 && <InCustomers typed={typed.trim()} />}
        </div>

        {wide && shown && <div className="w-[25rem] shrink-0 border-l">{panel}</div>}
      </div>

      {!wide && panel}
      {adding && (
        <NewBookingModal venueId={venueId} date={date} onClose={() => setAdding(false)}
          onCreated={(_day, b) => { setAdding(false); setBooked(b) }} />
      )}
    </div>
  )
}

/** One booking: when, how many, who, where, its status, and the step that comes next. */
function Row({ booking: b, tz, tables, late, selected, narrow, next, busy, onOpen, onNext }) {
  const max = b.combination_max_covers ?? b.table_max_covers ?? null
  const tight = max !== null && b.covers > max
  const allergy = allergyIn(b)
  const note = b.guest_notes || b.operator_notes
  const over = SHOWS.not(b) || SHOWS.left(b)
  return (
    <li className={cn('flex items-center gap-3 pr-3', selected ? 'bg-accent' : 'hover:bg-muted')} data-testid="booking-row" data-status={b.status}>
      {/* kit-ok: the whole row is one tap target */}
      <button type="button" onClick={onOpen} aria-current={selected || undefined}
        className="flex-1 min-w-0 flex items-center gap-4 pl-4 py-2.5 min-h-[68px] text-left touch-manipulation">
        <span className={cn('w-14 shrink-0 text-lg font-extrabold tabular-nums', over && 'text-muted-foreground')}>{venueTime(b.starts_at, tz)}</span>
        <span className="flex-1 min-w-0">
          <span className={cn('flex flex-wrap items-center gap-x-2 gap-y-1 text-base font-semibold', over && 'text-muted-foreground')}>
            <span className="break-words min-w-0">{b.guest_name}</span>
            {late != null && <Chip tone="late">{late < 60 ? late + ' min late' : 'Over an hour late'}</Chip>}
            {narrow && <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold', STATUS_COLOURS[b.status])}>{STATUS_LABELS[b.status]}</span>}
            <WalkInChip booking={b} />
            <DepositChip booking={b} />
          </span>
          <span className="block text-sm text-muted-foreground">
            {guestsText(b.covers)}, until {venueTime(b.ends_at, tz)}{!narrow && b.guest_phone && ', ' + b.guest_phone}
          </span>
          {note && (
            <span className={cn('flex items-start gap-1.5 text-sm mt-0.5', allergy ? 'text-red-700 font-medium' : 'text-muted-foreground')}>
              {allergy ? <TriangleAlert className="w-4 h-4 mt-0.5 shrink-0" aria-label="Allergy" /> : <StickyNote className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />}
              <span className="line-clamp-1 break-words">{[b.guest_notes, b.operator_notes].filter(Boolean).join('. ')}</span>
            </span>
          )}
        </span>
        <span className="w-28 shrink-0 text-left">
          <span className="flex items-center gap-1 text-base font-semibold">
            {b.table_is_unallocated ? <span className="text-amber-800">No table yet</span> : placeText(b, tables)}
            {b.table_locked && <Lock className="w-4 h-4 text-muted-foreground shrink-0" aria-label="Kept on this table" />}
          </span>
          {tight ? <span className="block text-sm text-amber-800">Seats up to {max}</span>
            : b.section_name && <span className="block text-sm text-muted-foreground truncate">{b.section_name}</span>}
        </span>
        {!narrow && <span className={cn('w-32 shrink-0 text-center rounded-full px-3 py-1 text-sm font-semibold', STATUS_COLOURS[b.status])}>{STATUS_LABELS[b.status]}</span>}
      </button>
      {!narrow && <span className="w-24 shrink-0">{next && <Btn className="w-full" busy={busy} onClick={() => onNext(next)} data-testid="row-next">{STATUS_ACTIONS[next]}</Btn>}</span>}
    </li>
  )
}

/** The people the restaurant knows by what was typed, booked on this day or not. */
function InCustomers({ typed }) {
  const api = useApi()
  const { canView } = usePermission('customers')
  const { data = NONE } = useQuery({
    queryKey: ['customers-search', typed], queryFn: () => api.get(`/customers?q=${encodeURIComponent(typed)}&limit=4`),
    enabled: canView, staleTime: 10_000,
  })
  if (!data.length) return null
  return (
    <section className="space-y-2" data-testid="in-customers">
      <h2 className="text-lg font-extrabold">In Customers</h2>
      <ul className="rounded-xl bg-muted p-2 space-y-1">
        {data.map(c => (
          <li key={c.id}>
            <Link to={'/customers?customer=' + c.id} className="flex items-center gap-3 rounded-lg px-3 py-2 min-h-[56px] hover:bg-background touch-manipulation">
              <span className="flex-1 min-w-0">
                <span className="block text-base font-semibold truncate">{c.name}</span>
                <span className="block text-sm text-muted-foreground truncate">{[c.phone, c.email].filter(Boolean).join(', ')}</span>
              </span>
              <ArrowRight className="w-5 h-5 shrink-0 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
