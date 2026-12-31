// src/pages/LocalInfo.jsx
//
// Local info (/local-info, migration 240): what is coming up around the venue
// (weather, traffic, events and incidents) and whether it matters for the
// week. The sentence under the name says it for the next seven days; under it
// a month as a calendar or a list. The parts are components/localInfo/:
//   Calendar.jsx     the month, and the window a day opens
//   EventWindow.jsx  add or change an event typed in by hand
//   LookUps.jsx      What Pepper looks up (the captures): the list, one open
//                    at a time (LookUp.jsx), and its form (LookUpForm.jsx)
//   shared.jsx       an entry's row and flags, days in a list
//   localInfoWords.js  everything it says
// The rules (kinds, who sits on a day, the month's weeks) are
// shared/localInfo.js, the same the API and Pepper use.
//
// The venue is the office's (layout/venue.jsx). Every venue, ticked, shows the
// whole group together: the page then doesn't work at one venue, so the bar
// says Every venue too. "Today" is the venue's own day.
//
// View reads and flags what was found (FlagButtons, migration 248); Manage
// adds events, hides what was found (it can't be edited: the next look would
// write over it), edits and deletes typed-in events, and sets the look-ups up.
//
// Sales (docs/FORECAST.md section 2): for someone who may see a sales channel,
// each day cell ends with the day's sales and the day window starts with them
// by channel. The figures and the parts that draw them are the forecast
// area's (components/forecast/shared.jsx); this page only places them. The
// Sales tick (remembered in this browser) shows or hides the cells' line.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { CalendarDays, ChevronLeft, ChevronRight, CloudSun, Eye, EyeOff, Loader2, Pencil, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { useOfficeVenue, usePageVenue } from '@/components/layout/venue'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { venueToday } from '@/components/bookings/venueTime'
import { Btn, Check, ConfirmDelete, EmptyPage, ErrorNote, IconBtn, Note, PageHeader, Segmented, ViewOnly } from '@/components/kit'
import { useSeesSales, useDaySales } from '@/components/forecast/shared'
import { DayGroups, deviceToday, useLocalInfoItems, useOneTap } from '@/components/localInfo/shared'
import { MonthCalendar, DayWindow } from '@/components/localInfo/Calendar'
import { EventWindow } from '@/components/localInfo/EventWindow'
import { LookUps } from '@/components/localInfo/LookUps'
import { DAYS_AHEAD, aheadSentence, emptyText, monthName, setUpWords } from '@/components/localInfo/localInfoWords'
import { addDays, monthGrid } from '@shared/localInfo.js'

// Remembered in this browser.
const EVERY_KEY = 'maca_local_info_every'    // '1' shows every venue together
const VIEW_KEY = 'maca_local_info_view'
const SALES_KEY = 'maca_local_info_sales'    // '0' hides the cells' sales line
const read = k => { try { return localStorage.getItem(k) } catch { return null } }
const write = (k, v) => { try { localStorage.setItem(k, v) } catch { /* private mode */ } }
// For the visit only (sessionStorage): the month shown and where the page was
// scrolled to, so coming back from another page lands where you were.
const MONTH_KEY = 'maca_local_info_month'
const SCROLL_KEY = 'maca_local_info_scroll'
const readSession = k => { try { return sessionStorage.getItem(k) } catch { return null } }
const writeSession = (k, v) => { try { sessionStorage.setItem(k, v) } catch { /* private mode */ } }

/** On the page while it shows one venue: the bar above then offers the choice. */
function AtOneVenue({ venues, onPick }) {
  usePageVenue(venues, { onPick })
  return null
}

function LocalInfo() {
  const api = useApi()
  const qc = useQueryClient()
  const leave = useLeaveQuestion()
  const perm = usePermission('local_info')
  const { canManage } = perm

  const venuesQ = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const venues = useMemo(() => venuesQ.data || [], [venuesQ.data])
  const venueNames = useMemo(() => Object.fromEntries(venues.map(v => [v.id, v.name])), [venues])
  const here = useOfficeVenue()?.venueId || venues[0]?.id || ''
  const [everyOn, setEveryOn] = useState(() => read(EVERY_KEY) === '1')
  // A group with one venue has nothing to put together; one with none still has the group's own events.
  const every = venues.length !== 1 && (everyOn || (venuesQ.isSuccess && !venues.length))
  const venueId = every ? '' : here
  const ready = every ? venuesQ.isSuccess : !!venueId
  const zone = venues.find(v => v.id === here)?.timezone
  const today = zone ? venueToday(zone) : deviceToday()

  const [view, setView] = useState(() => (read(VIEW_KEY) === 'list' ? 'list' : 'calendar'))
  const [pickedMonth, setPickedMonth] = useState(() => {
    const kept = readSession(MONTH_KEY)
    return /^\d{4}-\d{2}$/.test(kept || '') ? kept : null
  })
  const thisMonth = today.slice(0, 7)
  const month = pickedMonth ?? thisMonth
  const setMonth = m => { setPickedMonth(m); writeSession(MONTH_KEY, m) }
  const [showHidden, setShowHidden] = useState(false)
  const [salesOn, setSalesOn] = useState(() => read(SALES_KEY) !== '0')
  const [dayOpen, setDayOpen] = useState(null)         // 'YYYY-MM-DD'
  const [eventOpen, setEventOpen] = useState(null)     // { item?, day? } | null
  const [lookUpsOpen, setLookUpsOpen] = useState(false)

  const grid = useMemo(() => monthGrid(month), [month])
  const from = grid[0].date, to = grid[grid.length - 1].date
  const itemsQ = useLocalInfoItems({ venueId: venueId || null, from, to, includeHidden: showHidden, enabled: ready })
  const items = useMemo(() => itemsQ.data?.items || [], [itemsQ.data])
  const aheadQ = useLocalInfoItems({ venueId: venueId || null, from: today, to: addDays(today, DAYS_AHEAD - 1), enabled: ready })
  // How the look-ups stand (the same read the drawer keeps fresh).
  const lookUpsQ = useQuery({
    queryKey: ['local-info-sources', venueId],
    queryFn: () => api.get(`/local-info/venues/${venueId}/sources`),
    enabled: canManage && !!venueId,
  })
  const setUp = lookUpsQ.data ? setUpWords(lookUpsQ.data.sources || [], venueNames[venueId] || 'this venue') : null

  // The month's sales, for the calendar's cells and day window only (the
  // list shows none). Asked only for someone who may see a channel.
  const seesSales = useSeesSales()
  const calendar = view === 'calendar'
  const salesQ = useDaySales({ venueId: venueId || null, from: ready && calendar ? from : null, to: ready && calendar ? to : null })
  const sales = salesQ.data?.sees_sales ? salesQ.data : null
  const salesShown = calendar && salesOn && !!sales

  // Where the page lands: the place kept for this visit (same month and view),
  // else today, in this month: late in a month this week is far down. `scrollTo` says what the next
  // render with items should do; 'kept' is done once per visit to the page.
  const pane = useRef(null)
  const scrollTo = useRef('kept')     // 'kept' | 'today' | 'top' | null
  const scrollToday = () => {
    const el = pane.current
    if (!el) return
    const days = [...el.querySelectorAll('[data-testid="li-day"], [data-testid="li-cell"]')]
    const target = days.find(d => d.dataset.date >= today) || days[days.length - 1]
    if (!target) { el.scrollTop = 0; return }
    // The calendar keeps the days' names on top, and a strip of the week before in sight.
    el.scrollTop += target.getBoundingClientRect().top - el.getBoundingClientRect().top - (view === 'list' ? 4 : 72)
  }
  // While a kept place is being put back, scrolling isn't saved: the page
  // can still be growing, and a scroll the browser clamps would overwrite
  // the place being restored.
  const restoring = useRef(false)
  useEffect(() => {
    if (!itemsQ.isSuccess || !scrollTo.current || !pane.current) return
    const want = scrollTo.current
    scrollTo.current = null
    if (want === 'kept') {
      restoring.current = false
      let kept = null
      try { kept = JSON.parse(readSession(SCROLL_KEY) || 'null') } catch { kept = null }
      if (kept && kept.month === month && kept.view === view) {
        restoring.current = true
        let tries = 0
        const put = () => {
          const el = pane.current
          if (!el) { restoring.current = false; return }
          el.scrollTop = kept.top
          if (Math.abs(el.scrollTop - kept.top) > 2 && ++tries < 30) requestAnimationFrame(put)
          else restoring.current = false
        }
        put()
        return
      }
      if (month === thisMonth) scrollToday()
      return
    }
    if (want === 'today') scrollToday()
    else pane.current.scrollTop = 0
  }, [itemsQ.isSuccess, items, month, view]) // eslint-disable-line react-hooks/exhaustive-deps
  const keepPlace = () => {
    if (!pane.current || restoring.current) return
    writeSession(SCROLL_KEY, JSON.stringify({ month, view, top: Math.round(pane.current.scrollTop) }))
  }

  // Each of these draws the entries afresh: a flag's note typed and not saved asks first.
  const moveMonth = n => leave(() => {
    const [y, m] = month.split('-').map(Number)
    setMonth(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7))
    scrollTo.current = 'top'
  })
  const goToday = () => {
    // Already on this month: nothing re-renders, so scroll now.
    if (month === thisMonth) { scrollToday(); return }
    leave(() => { setMonth(thisMonth); scrollTo.current = 'today' })
  }
  const pickView = v => leave(() => {
    setView(v); write(VIEW_KEY, v)
    scrollTo.current = month === thisMonth ? 'today' : 'top'
  })
  // The same month with more or fewer entries: the page stays where it was.
  const stay = () => { restoring.current = true; scrollTo.current = 'kept' }
  const pickEvery = on => leave(() => { stay(); setEveryOn(on); write(EVERY_KEY, on ? '1' : '0') })
  const pickHidden = on => leave(() => { stay(); setShowHidden(on) })
  const pickSales = on => { setSalesOn(on); write(SALES_KEY, on ? '1' : '0') }

  const { tap, hold } = useOneTap()
  // The row goes, or changes, before the next tap counts: a double tap on
  // Hide would otherwise hide the entry that slid up under the finger.
  const again = () => qc.invalidateQueries({ queryKey: ['local-info-items'] }).then(hold)
  const change = useMutation({ mutationFn: ({ id, body }) => api.patch(`/local-info/items/${id}`, body), onSuccess: again })
  const remove = useMutation({ mutationFn: ({ id }) => api.delete(`/local-info/items/${id}`), onSuccess: again })
  const rowActions = it => canManage && (
    <EntryActions it={it} change={change} remove={remove} tap={tap} onEdit={() => leave(() => { setDayOpen(null); setEventOpen({ item: it }) })} />
  )
  const openLookUps = () => leave(() => setLookUpsOpen(true))

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {!every && <AtOneVenue venues={venues} onPick={() => { setDayOpen(null); setEventOpen(null) }} />}
      <PageHeader title="Local info" says={(
        <span data-testid="li-ahead">
          {aheadQ.data ? aheadSentence(aheadQ.data.items || [], today, every ? { venueName: id => venueNames[id] } : {}) : aheadQ.error ? "What is coming up couldn't be loaded." : ' '}
        </span>
      )}>
        <ViewOnly perm={perm} />
        {canManage && <Btn data-testid="li-captures" disabled={!venues.length} onClick={openLookUps}><CloudSun className="w-4 h-4" /> What Pepper looks up</Btn>}
        {canManage && <Btn kind="main" data-testid="li-add" onClick={() => setEventOpen({})}><Plus className="w-4 h-4" /> Add an event</Btn>}
      </PageHeader>
      {/* These stay put; the month scrolls under them. */}
      <div className="shrink-0 px-4 sm:px-6 pb-3">
        <div className="max-w-6xl space-y-3">
          {setUp && (
            <Note tone={setUp.tone} testid="li-set-up" className="flex flex-wrap items-center gap-3">
              <span className="flex-1 min-w-[14rem]">{setUp.text}</span>
              <Btn onClick={openLookUps} className="text-foreground">{setUp.action}</Btn>
            </Note>
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="flex items-center gap-1 -ml-3">
              <IconBtn icon={ChevronLeft} label="Previous month" data-testid="li-prev" onClick={() => moveMonth(-1)} />
              <h2 className="text-lg font-extrabold min-w-[9.5rem] text-center tabular-nums" data-testid="li-month">{monthName(month)}</h2>
              <IconBtn icon={ChevronRight} label="Next month" data-testid="li-next" onClick={() => moveMonth(1)} />
              <Btn data-testid="li-today" onClick={goToday}><CalendarDays className="w-4 h-4" /> Today</Btn>
            </div>
            <div className="ml-auto flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
              {venues.length > 1 && <Check checked={every} onChange={pickEvery} label="Every venue" testid="li-venue" className="items-center" />}
              {calendar && seesSales && salesQ.data?.sees_sales !== false && <Check checked={salesOn} onChange={pickSales} label="Sales" testid="li-sales-switch" className="items-center" />}
              {canManage && <Check checked={showHidden} onChange={pickHidden} label="Hidden" testid="li-show-hidden" className="items-center" />}
              <span data-testid="li-view" data-view={view}>
                <Segmented value={view} onChange={pickView} label="Show as" options={[{ value: 'calendar', label: 'Calendar' }, { value: 'list', label: 'List' }]} />
              </span>
            </div>
          </div>
        </div>
      </div>
      <div ref={pane} onScroll={keepPlace} className="flex-1 overflow-y-auto px-4 sm:px-6 pb-10" data-testid="li-pane">
        <div className={calendar ? 'max-w-6xl space-y-4' : 'max-w-4xl space-y-4'} data-testid="local-info-page">
          {perm.loaded && !canManage && (
            <p className="text-sm text-muted-foreground" data-testid="li-flag-note">
              You can say if what was found is relevant or not: Pepper learns from it what to look for here.
            </p>
          )}
          {salesShown && !sales.currency && (
            <p className="text-sm text-muted-foreground" data-testid="li-sales-currency">
              Untick Every venue to see the sales of one: your venues use more than one currency.
            </p>
          )}
          {calendar && salesOn && sales?.training_note && <Note tone="info" testid="training-note">Sales {sales.training_note.charAt(0).toLowerCase() + sales.training_note.slice(1)}.</Note>}
          {calendar && salesOn && salesQ.isError && (
            <p className="text-sm text-muted-foreground" data-testid="li-sales-error">The sales couldn&apos;t be loaded just now.</p>
          )}
          <ErrorNote error={venuesQ.error || itemsQ.error} />

          {itemsQ.error && !itemsQ.data ? null : !itemsQ.data ? (
            <Loader2 className="w-5 h-5 my-6 animate-spin text-muted-foreground" aria-label="Loading" />
          ) : calendar ? (
            <MonthCalendar grid={grid} items={items} onOpenDay={setDayOpen} sales={salesShown ? sales : null} today={today} />
          ) : (
            <DayGroups items={items} from={from} to={to} venueNames={every ? venueNames : undefined} renderActions={rowActions} canSeparate={canManage} today={today}
              empty={(
                <EmptyPage icon={CalendarDays} title={'Nothing is known for ' + monthName(month) + ' yet'} text={emptyText(canManage)}>
                  {canManage && <Btn onClick={() => setEventOpen({})}><Plus className="w-4 h-4" /> Add an event</Btn>}
                </EmptyPage>
              )} />
          )}
        </div>
      </div>

      {dayOpen && (
        <DayWindow date={dayOpen} today={today} items={items} sales={sales} venueNames={venueNames} everyVenue={every} renderActions={rowActions} canManage={canManage}
          onAdd={canManage ? () => leave(() => { setEventOpen({ day: dayOpen }); setDayOpen(null) }) : null} onClose={() => setDayOpen(null)} />
      )}
      {eventOpen && (
        <EventWindow venues={venues} item={eventOpen.item} day={eventOpen.day} today={today} defaultVenueId={venueId}
          onClose={() => setEventOpen(null)}
          onSaved={() => { setEventOpen(null); qc.invalidateQueries({ queryKey: ['local-info-items'] }) }} />
      )}
      {lookUpsOpen && <LookUps venues={venues} venueId={venueId} startVenueId={here} onClose={() => setLookUpsOpen(false)} />}
    </div>
  )
}

export default inRole('local_info', 'Local info', LocalInfo)

/** What can be done to an entry: what was found hides or shows, a typed-in event changes and deletes. */
function EntryActions({ it, change, remove, tap, onEdit }) {
  const failed = [change, remove].find(m => m.variables?.id === it.id && m.error)?.error
  const busy = change.isPending && change.variables?.id === it.id
  return (
    <>
      {it.source_id ? (
        <Btn data-testid={it.hidden ? 'li-show' : 'li-hide'} busy={busy} disabled={change.isPending} onClick={tap(() => change.mutate({ id: it.id, body: { hidden: !it.hidden } }))}>
          {it.hidden ? <><Eye className="w-4 h-4" /> Show</> : <><EyeOff className="w-4 h-4" /> Hide</>}
        </Btn>
      ) : (
        <>
          <Btn data-testid="li-edit" onClick={onEdit}><Pencil className="w-4 h-4" /> Change</Btn>
          <ConfirmDelete label="Delete this event" confirmLabel="Yes, delete" disabled={remove.isPending} onConfirm={() => remove.mutate({ id: it.id })} />
        </>
      )}
      {failed && <div className="basis-full max-w-[18rem]" data-testid="li-error"><ErrorNote error={failed} /></div>}
    </>
  )
}
