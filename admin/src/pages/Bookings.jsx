// src/pages/Bookings.jsx
// Guestplan-style daily booking list.
// Layout: date nav + stats bar + filter bar + time-grouped rows | BookingDrawer panel
//
// List row: covers · name · phone · Ends badge · table · section · status pill (clickable)
// Clicking status pill opens an inline dropdown to change it (Cancelled asks
// first there, statusAsk() in components/bookings/statuses.js).
// Clicking a row opens BookingDrawer in panel mode on the right.
// On viewports < 1024px the panel becomes a sliding overlay so the list stays full-width.
// ?booking=<id> opens that booking on its venue and day (a report's row links
// here: lib/linked.js).
// Every time and today are the selected venue's clock (venues.timezone,
// venueTime.js, BK2 R16), whatever the browser's zone is: the Today heading
// and button, the time column and its groups, the sittings summary and the
// CSV. A walk-in (source walk_in, R13) has the Walk-in chip by its name.

import { useState, useMemo, useRef, useEffect, useCallback } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { format, addDays, subDays, parseISO } from 'date-fns'
import { ChevronLeft, ChevronRight, Download, Search, ChevronDown, Eye, EyeOff, TriangleAlert, UserSearch, Lock, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn, STATUS_LABELS, STATUS_COLOURS, openPicker } from '@/lib/utils'
import BookingDrawer from '@/components/bookings/BookingDrawer'
import NewBookingModal from '@/components/bookings/NewBookingModal'
import { SELECTABLE_STATUSES, statusChoices, statusAsk, INACTIVE_STATUSES } from '@/components/bookings/statuses'
import AskFirst from '@/components/bookings/AskFirst'
import { usePermission } from '@/hooks/usePermission'
import { useTimelineSettings } from '@/contexts/TimelineSettingsContext'
import { venueToday, venueTime } from '@/components/bookings/venueTime'
import { WalkInChip } from '@/components/bookings/walkIn'
import { DepositChip } from '@/components/bookings/DepositRequestPanel'
import { usePepperPage } from '@/lib/pepperPage'
import { useDeepLink } from '@/lib/deepLink'
import { useLinked } from '@/lib/linked'
import { retryUnlessRefused } from '@/components/reports/shared'


const STATUS_DOT = {
  unconfirmed:     'bg-amber-500',
  confirmed:       'bg-blue-500',
  reconfirmed:     'bg-indigo-500',
  pending_payment: 'bg-yellow-500',
  arrived:         'bg-cyan-500',
  seated:          'bg-green-500',
  checked_out:     'bg-green-300',
  cancelled:       'bg-red-500',
  no_show:         'bg-gray-400',
}

function useIsDesktop(minWidth = 1024) {
  const [ok, setOk] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia(`(min-width: ${minWidth}px)`).matches)
  useEffect(() => {
    const m = window.matchMedia(`(min-width: ${minWidth}px)`)
    const fn = () => setOk(m.matches)
    m.addEventListener('change', fn)
    return () => m.removeEventListener('change', fn)
  }, [minWidth])
  return ok
}

export default function Bookings() {
  const api         = useApi()
  const qc          = useQueryClient()
  const tlSettings  = useTimelineSettings()

  const setDate = tlSettings.setSelectedDate
  const [selectedVenueId,  setVenueId]      = useState(null)
  const [selected,         setSelected]     = useState(null)
  const [search,           setSearch]       = useState('')
  const [statusFilter,     setStatusFilter] = useState('')
  const [statusDropdownId, setStatusDropdownId] = useState(null)
  const [panelWidth,       setPanelWidth]       = useState(420)
  const [hideInactive,     setHideInactive]     = useState(true)
  const isDesktop = useIsDesktop()
  const [showNew,          setShowNew]          = useState(false)
  // Bookings = View: no new booking button and no status changes from the list.
  const { canManage } = usePermission('bookings')
  const [showCustSugg,     setShowCustSugg]     = useState(false)
  const isResizing        = useRef(false)
  const custDismissTimer  = useRef(null)

  const onResizeStart = useCallback((e) => {
    e.preventDefault()
    isResizing.current = true
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'

    function onMove(ev) {
      if (!isResizing.current) return
      const clientX = ev.touches ? ev.touches[0].clientX : ev.clientX
      const newWidth = window.innerWidth - clientX
      setPanelWidth(Math.min(700, Math.max(280, newWidth)))
    }
    function onUp() {
      isResizing.current = false
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup',   onUp)
      window.removeEventListener('touchmove', onMove)
      window.removeEventListener('touchend',  onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup',   onUp)
    window.addEventListener('touchmove', onMove, { passive: false })
    window.addEventListener('touchend',  onUp)
  }, [])

  const { data: venues = [], isSuccess: venuesLoaded } = useQuery({
    queryKey: ['venues'],
    queryFn:  () => api.get('/venues'),
  })

  // ?venue=&date= from a link (Pepper's open_page, lib/deepLink.js): set once,
  // a venue only when it is one of the tenant's.
  useDeepLink('/bookings', {
    ready: venuesLoaded,
    apply: l => {
      if (l.venue && venues.some(v => v.id === l.venue)) setVenueId(l.venue)
      if (l.date) setDate(l.date)
    },
  })

  const venueId = selectedVenueId ?? venues[0]?.id ?? null
  // The day shown: the one picked (kept with the Timeline), else the venue's
  // today, never the browser's (BK2 R10). The venue is known once the venues load.
  const tz = venues.find(v => v.id === venueId)?.timezone
  const date = tlSettings.selectedDate ?? venueToday(tz)
  usePepperPage({ venueId, date })

  const { data: rules } = useQuery({
    queryKey: ['rules', venueId],
    queryFn:  () => api.get(`/venues/${venueId}/rules`),
    enabled:  !!venueId,
  })

  const { data: bookings = [], isLoading } = useQuery({
    queryKey: ['bookings', venueId, date],
    queryFn:  () => api.get(`/bookings?venue_id=${venueId}&date=${date}`),
    enabled:  !!venueId,
  })

  const { data: sittingsForDate } = useQuery({
    queryKey: ['sittings-for-date', venueId, date],
    queryFn:  () => api.get(`/venues/${venueId}/schedule/sittings-for-date?date=${date}`),
    enabled:  !!venueId,
  })

  const { data: custSuggestions = [] } = useQuery({
    queryKey: ['customers-search-bookings', search],
    queryFn:  () => api.get(`/customers?q=${encodeURIComponent(search)}&limit=6`),
    enabled:  search.length >= 2 && showCustSugg,
    staleTime: 10_000,
  })

  const statusMutation = useMutation({
    mutationFn: ({ id, status }) => api.patch(`/bookings/${id}/status`, { status }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['bookings', venueId, date] }),
  })

  const filtered = useMemo(() => {
    let list = [...bookings].sort((a, b) =>
      new Date(a.starts_at) - new Date(b.starts_at)
    )
    if (hideInactive && !statusFilter) list = list.filter(b => !INACTIVE_STATUSES.has(b.status))
    if (statusFilter) list = list.filter(b => b.status === statusFilter)
    if (search.trim()) {
      const q = search.toLowerCase()
      list = list.filter(b =>
        (b.guest_name  ?? '').toLowerCase().includes(q) ||
        (b.guest_email ?? '').toLowerCase().includes(q) ||
        (b.guest_phone ?? '').toLowerCase().includes(q)
      )
    }
    return list
  }, [bookings, statusFilter, search, hideInactive])

  const stats = useMemo(() => {
    const active = bookings.filter(b => !['cancelled', 'no_show'].includes(b.status))
    const tableSet = new Set(active.map(b => b.table_id).filter(Boolean))
    const guests   = active.reduce((s, b) => s + (b.covers ?? 0), 0)
    const sittings = sittingsForDate?.sittings ?? []
    const bySitting = sittings.map(sitting => {
      const label = sitting.name ?? `${sitting.opens_at.slice(0,5)}–${sitting.closes_at.slice(0,5)}`
      const sittingBookings = active.filter(b => {
        const hhmm = venueTime(b.starts_at, tz)
        return hhmm >= sitting.opens_at.slice(0,5) && hhmm < sitting.closes_at.slice(0,5)
      })
      return {
        label,
        count:  sittingBookings.length,
        covers: sittingBookings.reduce((s, b) => s + (b.covers ?? 0), 0),
      }
    })
    return { reservations: active.length, tables: tableSet.size, guests, bySitting }
  }, [bookings, sittingsForDate, tz])

  const grouped = useMemo(() => {
    const map = new Map()
    for (const b of filtered) {
      const key = venueTime(b.starts_at, tz)
      if (!map.has(key)) map.set(key, [])
      map.get(key).push(b)
    }
    return [...map.entries()]
  }, [filtered, tz])

  function selectableFor(booking) {
    return statusChoices(rules, booking.status).filter(s => s !== booking.status)
  }

  function exportCSV() {
    const headers = ['Guest', 'Phone', 'Email', 'Covers', 'Date', 'Start', 'End', 'Table', 'Section', 'Status']
    const rows = filtered.map(b => [
      b.guest_name, b.guest_phone ?? '', b.guest_email ?? '',
      b.covers, date, venueTime(b.starts_at, tz), b.ends_at ? venueTime(b.ends_at, tz) : '',
      b.table_label, b.section_name ?? '', b.status,
    ])
    const csv = [headers, ...rows].map(r => r.map(v => `"${v}"`).join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const url  = URL.createObjectURL(blob)
    const a    = document.createElement('a'); a.href = url
    a.download = `bookings-${date}.csv`; a.click()
    URL.revokeObjectURL(url)
  }

  const isToday = date === venueToday(tz)
  function goDay(delta) {
    setDate(format(delta > 0 ? addDays(parseISO(date), 1) : subDays(parseISO(date), 1), 'yyyy-MM-dd'))
    setSelected(null)
  }

  const listRef = useRef(null)
  useEffect(() => {
    if (!statusDropdownId) return
    function handle(e) {
      if (listRef.current && !listRef.current.contains(e.target)) setStatusDropdownId(null)
    }
    document.addEventListener('mousedown', handle)
    return () => document.removeEventListener('mousedown', handle)
  }, [statusDropdownId])

  useEffect(() => {
    if (!selected) return
    const fresh = bookings.find(b => b.id === selected.id)
    if (fresh) setSelected(fresh)
  }, [bookings])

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
    const day = new Intl.DateTimeFormat('en-CA', {
      timeZone: b.venue_timezone || 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date(b.starts_at))
    setVenueId(b.venue_id)
    setDate(day)
    setSelected(b)
  }, [linked.booking, linkQ.data]) // eslint-disable-line react-hooks/exhaustive-deps
  // Closed, or another booking picked: the link has done its job.
  useEffect(() => {
    if (linked.booking && placed.current === linked.booking && selected?.id !== linked.booking) linked.clear()
  }, [selected?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex flex-col h-full overflow-hidden bg-background">
      <div className="flex items-center gap-4 px-5 max-lg:notouch:pl-14 h-14 border-b shrink-0 bg-background">
        {venues.length > 1 && (
          <select
            value={venueId ?? ''}
            onChange={e => { setVenueId(e.target.value); setSelected(null) }}
            className="text-sm border rounded-lg px-2 py-1.5 bg-background"
          >
            {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        )}

        <div className="flex items-center gap-1">
          <button onClick={() => goDay(-1)} className="p-1.5 rounded hover:bg-accent touch-manipulation">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <div className="relative">
            <button className="px-3 py-1.5 text-sm font-medium rounded-lg hover:bg-accent touch-manipulation min-w-[140px] text-center">
              {isToday ? 'Today' : format(parseISO(date), 'EEEE d MMMM yyyy')}
            </button>
            <input
              type="date"
              value={date}
              onChange={e => { setDate(e.target.value); setSelected(null) }}
              onClick={openPicker}
              className="absolute inset-0 opacity-0 cursor-pointer w-full"
            />
          </div>
          <button onClick={() => goDay(1)} className="p-1.5 rounded hover:bg-accent touch-manipulation">
            <ChevronRight className="w-4 h-4" />
          </button>
          {!isToday && (
            <button
              onClick={() => { setDate(venueToday(tz)); setSelected(null) }}
              className="text-xs px-2.5 py-1.5 rounded-lg border hover:bg-accent touch-manipulation ml-1"
            >
              Today
            </button>
          )}
        </div>

        <div className="hidden sm:flex items-center gap-3 text-sm text-muted-foreground ml-2 flex-wrap">
          <span>
            <span className="font-semibold text-foreground">{stats.reservations}</span>
            {' bk · '}
            <span className="font-semibold text-foreground">{stats.guests}</span>
            {' cov'}
          </span>
          {stats.bySitting.filter(s => s.count > 0).map((s, i) => (
            <span key={i} className="text-xs border-l pl-3">
              <span className="font-medium text-foreground">{s.label}</span>
              {': '}
              {s.count} bk · {s.covers} cov
            </span>
          ))}
        </div>

        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={exportCSV}
            className="flex items-center gap-1.5 text-sm px-3 py-1.5 border rounded-lg hover:bg-accent touch-manipulation"
          >
            <Download className="w-4 h-4" /> Export
          </button>
        </div>
      </div>

      {linked.booking && linkQ.error && (
        <div className="flex flex-wrap items-center gap-3 px-5 py-2 border-b border-amber-300 bg-amber-50 text-amber-900 text-sm shrink-0" data-testid="link-not-found">
          <span className="flex-1 min-w-[12rem]">That booking couldn't be opened: {linkQ.error.message}</span>
          <button onClick={linked.clear} className="min-h-[48px] min-w-[48px] px-3 rounded-md border bg-background text-sm touch-manipulation">OK</button>
        </div>
      )}

      <div className="flex items-center gap-3 px-5 py-2.5 border-b bg-muted/20 shrink-0">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            onFocus={() => {
              clearTimeout(custDismissTimer.current)
              setShowCustSugg(true)
            }}
            onBlur={() => {
              custDismissTimer.current = setTimeout(() => setShowCustSugg(false), 200)
            }}
            placeholder="Name, email or phone…"
            className="pl-8 pr-3 py-1.5 text-sm border rounded-lg w-52 bg-background focus:outline-none focus:border-primary"
          />
          {showCustSugg && custSuggestions.length > 0 && (
            <div className="absolute top-full left-0 mt-1 w-72 bg-background rounded-xl shadow-2xl border z-50 overflow-hidden">
              <p className="text-[10px] text-muted-foreground font-medium px-3 pt-2 pb-1 flex items-center gap-1">
                <UserSearch className="w-3 h-3" />Customer match
              </p>
              {custSuggestions.map(c => (
                <button
                  key={c.id}
                  type="button"
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => { setSearch(c.name); setShowCustSugg(false) }}
                  className="w-full text-left px-3 py-2 hover:bg-accent transition-colors border-t border-border/40 touch-manipulation"
                >
                  <p className="text-sm font-medium">{c.name}</p>
                  <p className="text-xs text-muted-foreground">{[c.email, c.phone].filter(Boolean).join(' · ')}</p>
                </button>
              ))}
            </div>
          )}
        </div>

        <select
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value)}
          className="text-sm border rounded-lg px-2 py-1.5 bg-background"
        >
          <option value="">All statuses</option>
          {SELECTABLE_STATUSES.map(s => (
            <option key={s} value={s}>{STATUS_LABELS[s]}</option>
          ))}
        </select>

        {(search || statusFilter) && (
          <button
            onClick={() => { setSearch(''); setStatusFilter('') }}
            className="text-xs text-muted-foreground hover:text-foreground underline-offset-2 hover:underline"
          >
            Clear
          </button>
        )}

        <button
          onClick={() => setHideInactive(v => !v)}
          title={hideInactive ? 'Show cancelled, no-show & checked-out' : 'Hide cancelled, no-show & checked-out'}
          className={cn(
            'flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border touch-manipulation transition-colors',
            hideInactive
              ? 'text-muted-foreground border-border hover:bg-accent'
              : 'bg-primary/10 text-primary border-primary/30',
          )}
        >
          {hideInactive ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          <span className="hidden sm:inline">Inactive</span>
        </button>

        <span className="ml-auto text-xs text-muted-foreground">
          {filtered.length} booking{filtered.length !== 1 ? 's' : ''}
        </span>
      </div>

      <div className="flex flex-1 overflow-hidden">
        <div className="flex-1 overflow-hidden relative">
        <div ref={listRef} className="h-full overflow-y-auto">
          {isLoading ? (
            <div className="flex items-center justify-center h-32 text-muted-foreground text-sm">Loading…</div>
          ) : grouped.length === 0 ? (
            <div className="flex items-center justify-center h-32 text-muted-foreground text-sm">No bookings for this date</div>
          ) : (
            grouped.map(([time, rows]) => (
              <div key={time}>
                <div className="px-5 py-2 bg-muted/30 border-b border-t sticky top-0 z-10">
                  <span className="text-sm font-semibold">{time}</span>
                </div>
                {rows.map(b => (
                  <BookingRow
                    key={b.id}
                    booking={b}
                    tz={tz}
                    isSelected={selected?.id === b.id}
                    statusDropdownOpen={statusDropdownId === b.id}
                    selectableStatuses={selectableFor(b)}
                    onRowClick={() => setSelected(b)}
                    onStatusClick={(e) => {
                      e.stopPropagation()
                      if (!canManage) return
                      setStatusDropdownId(v => v === b.id ? null : b.id)
                    }}
                    onStatusSelect={(newStatus) => {
                      statusMutation.mutate({ id: b.id, status: newStatus })
                      setStatusDropdownId(null)
                    }}
                    onDropdownClose={() => setStatusDropdownId(null)}
                  />
                ))}
              </div>
            ))
          )}
        </div>

        {/* Not over an open status menu: it would sit on the question's buttons. */}
        {canManage && !statusDropdownId && (
          <button
            onClick={() => setShowNew(true)}
            className="absolute bottom-6 right-6 z-30 w-14 h-14 rounded-full bg-primary text-primary-foreground shadow-lg flex items-center justify-center hover:bg-primary/90 active:scale-95 touch-manipulation transition-transform"
            title="New booking"
          >
            <Plus className="w-6 h-6" />
          </button>
        )}
        </div>

        {isDesktop && (
          <>
            <div
              onMouseDown={onResizeStart}
              onTouchStart={onResizeStart}
              className="relative w-3 shrink-0 cursor-col-resize group touch-manipulation select-none"
            >
              <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-px bg-border group-hover:bg-primary/30 transition-colors" />
              <div className="absolute bottom-[20%] left-1/2 -translate-x-1/2 flex flex-col gap-[3px]">
                {[0,1,2,3,4].map(i => (
                  <div key={i} className="w-1 h-1 rounded-full bg-muted-foreground/40 group-hover:bg-primary/60 transition-colors" />
                ))}
              </div>
            </div>
            <div className="shrink-0 flex flex-col overflow-hidden" style={{ width: panelWidth }}>
              {selected ? (
                <BookingDrawer
                  key={selected.id}
                  booking={selected}
                  inlineMode
                  onClose={() => setSelected(null)}
                  onUpdated={() => qc.invalidateQueries({ queryKey: ['bookings', venueId, date] })}
                />
              ) : (
                <div className="flex flex-col items-center justify-center h-full text-muted-foreground gap-2">
                  <p className="text-sm">Select a booking to view details</p>
                </div>
              )}
            </div>
          </>
        )}
      </div>

    {!isDesktop && selected && (
      <BookingDrawer
        key={selected.id}
        booking={selected}
        onClose={() => setSelected(null)}
        onUpdated={() => qc.invalidateQueries({ queryKey: ['bookings', venueId, date] })}
      />
    )}

    {showNew && (
      <NewBookingModal
        venueId={venueId}
        date={date}
        onClose={() => setShowNew(false)}
        onCreated={(createdDate) => {
          setShowNew(false)
          qc.invalidateQueries({ queryKey: ['bookings', venueId, createdDate] })
        }}
      />
    )}
    </div>
  )
}

function BookingRow({ booking: b, tz, isSelected, statusDropdownOpen, selectableStatuses, onRowClick, onStatusClick, onStatusSelect, onDropdownClose }) {
  const endTime = b.ends_at ? venueTime(b.ends_at, tz) : null
  const maxCovers = b.combination_max_covers ?? b.table_max_covers ?? null
  const overCapacity = maxCovers !== null && b.covers > maxCovers

  return (
    <div
      onClick={onRowClick}
      className={cn(
        'flex items-center gap-4 px-5 py-3 border-b cursor-pointer transition-colors hover:bg-accent/40 touch-manipulation',
        isSelected && 'bg-primary/5 border-l-2 border-l-primary',
      )}
    >
      <div className="w-12 shrink-0 text-center relative">
        <span className={cn('text-base font-semibold', overCapacity && 'text-orange-600')}>{b.covers}</span>
        <span className="text-xs text-muted-foreground"> p.</span>
        {overCapacity && (
          <TriangleAlert className="absolute -top-1 -right-1 w-3.5 h-3.5 text-orange-500" title={`${b.covers} covers exceeds table capacity (${maxCovers})`} />
        )}
      </div>

      <div className="flex-1 min-w-0">
        <p className="font-medium flex items-center gap-2 min-w-0">
          <span className="truncate">{b.guest_name}</span>
          <WalkInChip booking={b} />
          <DepositChip booking={b} />
        </p>
        {b.guest_phone && (
          <p className="text-xs text-muted-foreground truncate">{b.guest_phone}</p>
        )}
      </div>

      {endTime && (
        <span className="shrink-0 text-xs text-muted-foreground border rounded px-1.5 py-0.5 whitespace-nowrap">
          Ends: {endTime}
        </span>
      )}

      <div className="shrink-0 text-right hidden sm:block">
        <p className="text-sm font-medium flex items-center justify-end gap-1">
          {b.table_locked && (
            <Lock className="w-3 h-3 text-amber-500 shrink-0" title="Table locked" />
          )}
          {b.combination_name ?? b.table_label}
        </p>
        {b.section_name && (
          <p className="text-xs text-muted-foreground">{b.section_name}</p>
        )}
      </div>

      <div className="shrink-0 relative" onClick={e => e.stopPropagation()}>
        <button
          onClick={onStatusClick}
          className={cn(
            'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-semibold touch-manipulation',
            STATUS_COLOURS[b.status]
          )}
        >
          {STATUS_LABELS[b.status]}
          <ChevronDown className="w-3 h-3 opacity-70" />
        </button>

        {statusDropdownOpen && (
          <>
            <div className="fixed inset-0 z-10" onClick={onDropdownClose} />
            <StatusMenu booking={b} statuses={selectableStatuses} onSelect={onStatusSelect} onClose={onDropdownClose} />
          </>
        )}
      </div>
    </div>
  )
}

// A row's status menu. A status that asks first (statusAsk()) turns it into the question.
function StatusMenu({ booking, statuses, onSelect, onClose }) {
  const [picked, setPicked] = useState(null)
  const ask = picked ? statusAsk(booking, picked) : null
  if (ask) {
    return (
      <div className="absolute right-0 top-full mt-1 w-80 max-w-[calc(100vw-2rem)] bg-background rounded-lg shadow-lg z-20">
        <AskFirst ask={ask} onYes={() => onSelect(picked)} onNo={onClose} testid="list-status-ask" />
      </div>
    )
  }
  return (
    <div className="absolute right-0 top-full mt-1 w-44 bg-background rounded-xl border shadow-lg z-20 overflow-hidden py-1">
      {statuses.map(s => (
        <button
          key={s}
          onClick={() => (statusAsk(booking, s) ? setPicked(s) : onSelect(s))}
          className="w-full flex items-center gap-3 px-4 py-3 text-sm font-medium text-left hover:bg-muted transition-colors touch-manipulation"
        >
          <span className={cn('w-2 h-2 rounded-full shrink-0', STATUS_DOT[s])} />
          {STATUS_LABELS[s]}
        </button>
      ))}
    </div>
  )
}
