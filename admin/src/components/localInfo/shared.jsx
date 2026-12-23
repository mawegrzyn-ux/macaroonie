// src/components/localInfo/shared.jsx
//
// Local info pieces shared by the page (pages/LocalInfo.jsx) and the
// dashboards' Local info card (migration 240): the severity colours, an item
// drawn as a row, items grouped by day, and the card itself (LocalInfoWidget:
// the days around the dashboard's selected day, ahead or looking back, with
// the kinds its options hide). The rules (which items sit on a day, their
// order) are shared/localInfo.js, the same the API uses; a day's name is
// localInfoWords.js. `today` is the venue's day where the page knows it, else
// this device's: never the UTC day, which is still yesterday after midnight
// in summer.
//
// What a capture found carries Relevant / Not relevant flags (migration 248):
// each person's own, tapped again to take it off, with everyone's counts.
// Pepper learns from them to tune that capture's search
// (services/localInfoSvc.js); typed-in events take none.
// A flag can carry a short note saying why (migration 252): the box opens
// when a flag is put on, the person's own note shows under the buttons with
// everyone else's, and Pepper reads the notes when it learns.
//
// The same event found under other names is one entry (migration 249): the
// other reports of it come with the item as `also`, shown under it, each
// with its source; Not the same (Manage) makes one its own entry again.
//
// A captured weather day says Forecast or Recorded, and opens its hours
// (./weather.jsx).
//
// Each entry shows its icon (LocalInfoIcon in ./icons.jsx, migration 350):
// a weather day its condition, anything else its capture's icon, else its
// kind's. Re-exported here for the pages outside this area (Home's week).

import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, Loader2, ThumbsUp, ThumbsDown, ChevronDown, Layers, MessageSquarePlus, Pencil } from 'lucide-react'
import { format } from 'date-fns'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { Ask, Btn, Chip, ErrorNote, btnCls, inputCls } from '@/components/kit'
import { answersNow } from '@/components/kit/rules'
import { addDays, itemOnDay, sortDayItems, FLAG_NOTE_MAX, cleanFlagNote, iconFor } from '@shared/localInfo.js'
import { webLink } from '@shared/links.js'
import { WeatherTag, WeatherMore } from './weather'
import { LocalInfoIcon } from './icons'
import { dayName, rangeWords } from './localInfoWords'

export { LocalInfoIcon, IconByKey } from './icons'

// No keyboard popping up by itself on a tablet when the note box opens.
const IS_TOUCH = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0

// How loudly an item shows: warning red, notice amber, info quiet.
export const SEV_CHIP = {
  warning: 'bg-red-100 text-red-800 border-red-200',
  notice:  'bg-amber-100 text-amber-900 border-amber-200',
  info:    'bg-muted text-foreground border-transparent',
}

/** Today on this device, 'YYYY-MM-DD'. */
export const deviceToday = () => format(new Date(), 'yyyy-MM-dd')

export const dayText = (d, today = deviceToday()) => dayName(d, today)

/**
 * For a button whose tap turns it into its opposite, takes its row away or
 * adds something: the second tap of a double tap does nothing (a mutation's
 * isPending comes a moment too late to stop it: the event was added twice). tap(fn) wraps an onClick;
 * hold() starts the wait again, for when the row has only now gone.
 */
export function useOneTap() {
  const at = useRef(0)
  return useMemo(() => ({
    tap: fn => () => { if (answersNow(at.current, Date.now())) { at.current = Date.now(); fn() } },
    hold: () => { at.current = Date.now() },
  }), [])
}

/** The items between two days ('YYYY-MM-DD', both included). */
export function useLocalInfoItems({ venueId, from, to, includeHidden = false, enabled = true }) {
  const api = useApi()
  return useQuery({
    queryKey: ['local-info-items', venueId || 'all', from, to, includeHidden],
    queryFn: () => api.get(`/local-info/items?from=${from}&to=${to}`
      + (venueId ? `&venue_id=${venueId}` : '') + (includeHidden ? '&include_hidden=1' : '')),
    enabled: enabled && !!from && !!to,
  })
}

/**
 * The person's own flag on a captured item: { id, relevant: true | false |
 * null, note? }. `note` left out keeps the note the flag has (the server
 * clears it when the flag turns the other way); '' takes it off. The reply is
 * the item's flags as they are now, put straight into every list holding the
 * item; the captures' counts are read again.
 */
export function useItemFlag() {
  const api = useApi()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, relevant, note }) => api.put(`/local-info/items/${id}/feedback`, note === undefined ? { relevant } : { relevant, note }),
    onSuccess: (res, { id }) => {
      qc.setQueriesData({ queryKey: ['local-info-items'] }, old => old?.items
        ? { ...old, items: old.items.map(it => it.id === id ? { ...it, feedback: res.feedback } : it) }
        : old)
      qc.invalidateQueries({ queryKey: ['local-info-sources'] })
    },
  })
}

/**
 * Relevant / Not relevant on what a capture found: the person's own flag lit
 * (tap it again to take it off) and how many people flagged each way. Open to
 * anyone who can see Local info: a flag says what was useful, it changes
 * nothing on the calendar. Typed-in events have none.
 */
export function FlagButtons({ item, compact = false, onHolds }) {
  const flag = useItemFlag()
  const { tap: once } = useOneTap()
  // The note box: closed, or open with what is being typed. It opens by
  // itself when a flag is put on, so the reason can be said there and then.
  const [draft, setDraft] = useState(null)
  const fb = item.feedback
  const typed = cleanFlagNote(draft || '')
  // A note typed and not saved: leaving asks, and so does the window it is in.
  const holds = !!fb && fb.mine !== null && draft !== null && typed !== (fb.mine_note || '')
  useUnsavedWork(holds)
  const tell = useRef(onHolds)
  tell.current = onHolds
  useEffect(() => {
    if (!holds) return undefined
    tell.current?.(item.id, true)
    return () => tell.current?.(item.id, false)
  }, [holds, item.id])
  if (!item.source_id || !fb) return null
  const mine = fb.mine === true ? 'yes' : fb.mine === false ? 'no' : ''
  const tap = want => {
    const off = fb.mine === want
    flag.mutate({ id: item.id, relevant: off ? null : want }, { onSuccess: () => setDraft(off ? null : '') })
  }
  const saveNote = () => flag.mutate({ id: item.id, relevant: fb.mine, note: typed }, { onSuccess: () => setDraft(null) })
  const notes = (fb.notes || []).filter(n => !n.mine)
  const shown = notes.slice(0, compact ? 2 : 5)
  const button = (want, Icon, label, count, on) => (
    <Btn onClick={once(() => tap(want))} disabled={flag.isPending} aria-pressed={fb.mine === want} title={label}
      aria-label={label + (count ? ' (' + count + ' so far)' : '')}
      data-testid={want ? 'li-flag-yes' : 'li-flag-no'} data-count={count || 0}
      className={cn('min-h-[48px] min-w-[48px] px-3', fb.mine === want ? on : 'text-muted-foreground')}>
      <Icon className="w-4 h-4 shrink-0" />
      {!compact && <span className="hidden sm:inline">{label}</span>}
      {count > 0 && <span className="tabular-nums">{count}</span>}
    </Btn>
  )
  return (
    <div className="mt-2" data-testid="li-flags" data-mine={mine}>
      <div className="flex flex-wrap items-center gap-2">
        {button(true, ThumbsUp, 'Relevant', fb.relevant, 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-50 office:hover:bg-emerald-50')}
        {button(false, ThumbsDown, 'Not relevant', fb.not_relevant, 'bg-rose-50 border-rose-300 text-rose-800 hover:bg-rose-50 office:hover:bg-rose-50')}
        {fb.mine !== null && draft === null && (
          <Btn kind="quiet" onClick={() => setDraft(fb.mine_note || '')} disabled={flag.isPending} data-testid="li-why-open"
            title={fb.mine_note ? 'Change your note' : 'Say why'} className="min-h-[48px] min-w-[48px] text-muted-foreground">
            {fb.mine_note ? <Pencil className="w-4 h-4 shrink-0" /> : <MessageSquarePlus className="w-4 h-4 shrink-0" />}
            <span className={compact ? 'sr-only' : ''}>{fb.mine_note ? 'Change your note' : 'Say why'}</span>
          </Btn>
        )}
        {flag.isPending && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
      </div>
      {flag.error && <div className="mt-2" data-testid="li-flag-error"><ErrorNote error={flag.error} /></div>}
      {fb.mine !== null && draft !== null && (
        <form className="mt-2 flex flex-wrap items-start gap-2" data-testid="li-why-form"
          onSubmit={e => { e.preventDefault(); if (!flag.isPending) saveNote() }}>
          <div className="flex-[1_1_12rem] min-w-0">
            <input type="text" value={draft} onChange={e => setDraft(e.target.value.slice(0, FLAG_NOTE_MAX))} maxLength={FLAG_NOTE_MAX}
              readOnly={flag.isPending} autoFocus={!IS_TOUCH} data-testid="li-why-input"
              aria-label={fb.mine ? 'Why it is relevant' : 'Why it isn\u2019t relevant'}
              placeholder={fb.mine ? 'Why is it relevant? (optional)' : 'Why isn\u2019t it relevant? (optional)'}
              className={cn(inputCls, 'min-h-[48px]')} />
            <p className="mt-1 text-xs text-muted-foreground tabular-nums" data-testid="li-why-count">{typed.length} of {FLAG_NOTE_MAX} characters</p>
          </div>
          <Btn type="submit" disabled={flag.isPending || typed === (fb.mine_note || '')} data-testid="li-why-save" className="min-h-[48px]">
            {typed || !fb.mine_note ? 'Save note' : 'Take the note off'}
          </Btn>
          <Btn kind="quiet" onClick={() => setDraft(null)} disabled={flag.isPending} data-testid="li-why-cancel" className="min-h-[48px]">
            {fb.mine_note ? 'Cancel' : 'No note'}
          </Btn>
        </form>
      )}
      {fb.mine !== null && fb.mine_note && draft === null && (
        <p className="mt-1 text-xs text-muted-foreground break-words" data-testid="li-why-mine">
          <span className="font-medium text-foreground">Your note:</span> {fb.mine_note}
        </p>
      )}
      {shown.length > 0 && (
        <ul className="mt-1 space-y-1" data-testid="li-why-list" data-count={notes.length}>
          {shown.map((n, i) => (
            <li key={i} className="flex items-start gap-1.5 text-xs text-muted-foreground break-words" data-testid="li-why-item" data-relevant={n.relevant ? '1' : '0'}>
              {n.relevant
                ? <ThumbsUp className="w-3.5 h-3.5 mt-0.5 shrink-0 text-emerald-700" aria-label="Relevant" />
                : <ThumbsDown className="w-3.5 h-3.5 mt-0.5 shrink-0 text-rose-700" aria-label="Not relevant" />}
              <span className="min-w-0"><span className="font-medium text-foreground">{n.by || 'Someone'}:</span> {n.note}</span>
            </li>
          ))}
          {notes.length > shown.length && <li className="text-xs text-muted-foreground" data-testid="li-why-more">and {notes.length - shown.length} more</li>}
        </ul>
      )}
    </div>
  )
}

/**
 * Not the same (migration 249): a finding merged into an entry becomes its own
 * entry again, and is never put together with another again.
 */
export function useSeparateItem() {
  const api = useApi()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: id => api.post(`/local-info/items/${id}/separate`, {}),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['local-info-items'] })
      qc.invalidateQueries({ queryKey: ['local-info-sources'] })
    },
  })
}

const otherReports = n => n + (n === 1 ? ' other report' : ' other reports')

/**
 * The same event found under other names, put into this entry: how many,
 * and (opened) each report with its source. Someone who can manage Local
 * info can say one isn't the same; the widget only says how many.
 */
function AlsoReported({ item, compact, canSeparate, today }) {
  const [open, setOpen] = useState(false)
  const [asking, setAsking] = useState(null)
  const separate = useSeparateItem()
  const also = item.also || []
  if (!also.length) return null
  if (compact) {
    return (
      <p className="text-xs text-muted-foreground mt-0.5 inline-flex items-center gap-1" data-testid="li-also-count" data-count={also.length}>
        <Layers className="w-3 h-3" /> {otherReports(also.length)} of this
      </p>
    )
  }
  return (
    <div className="mt-1" data-testid="li-also" data-count={also.length}>
      <Btn kind="quiet" onClick={() => setOpen(o => !o)} aria-expanded={open} data-testid="li-also-toggle" className="-ml-3 text-muted-foreground">
        <Layers className="w-4 h-4" /> {otherReports(also.length)} of this
        <ChevronDown className={cn('w-4 h-4 transition-transform', open && 'rotate-180')} />
      </Btn>
      {open && (
        <div className="mt-1 space-y-3 border-l-2 border-muted pl-3" data-testid="li-also-list">
          <p className="text-xs text-muted-foreground">Pepper found the same {item.kind === 'traffic' ? 'news' : item.kind === 'incidents' ? 'incident' : 'event'} under these names too.</p>
          {also.map(a => (
            <div key={a.id} className="text-xs" data-testid="li-also-item" data-id={a.id}>
              <p className="text-sm font-medium flex items-start gap-1.5">
                <LocalInfoIcon item={a} className="w-4 h-4 mt-0.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0">{a.title}</span>
              </p>
              {a.details && <p className="text-muted-foreground line-clamp-2">{a.details}</p>}
              <p className="text-muted-foreground">
                {[rangeWords(a, today), a.time_text, a.place].filter(Boolean).join(', ')}
                <SourceLink url={a.url} />
              </p>
              {canSeparate && (asking === a.id ? (
                <div className="mt-1" data-testid="li-also-sure">
                  <Ask title="Show it as its own entry?" text="It won't be put together with others again." danger={false}
                    yes="Yes, on its own" no="Keep together" busy={separate.isPending} testid="li-also-separate"
                    onYes={() => separate.mutate(a.id, { onSuccess: () => setAsking(null) })} onNo={() => setAsking(null)} />
                </div>
              ) : (
                <Btn kind="quiet" data-testid="li-also-separate" onClick={() => { separate.reset(); setAsking(a.id) }} className="-ml-3 text-primary">
                  Not the same
                </Btn>
              ))}
            </div>
          ))}
          {separate.error && <div data-testid="li-also-error"><ErrorNote error={separate.error} /></div>}
        </div>
      )}
    </div>
  )
}

/** Where it was found, when that is a web address that may be opened. */
function SourceLink({ url }) {
  const to = webLink(url)
  if (!to) return null
  return (
    // 48 px to tap in a line of small words: the margins give most of it back, so the lines stay together.
    <a href={to} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 min-h-[48px] -mt-4 -mb-2 px-2 text-primary underline underline-offset-2 touch-manipulation">
      Source <ExternalLink className="w-3.5 h-3.5" />
    </a>
  )
}

/**
 * One item: its icon, title, how loud, the details and where it came from.
 * `onDay`: the day it is shown under, which a one-day entry then doesn't say
 * again.
 */
export function ItemRow({ item, venueNames = {}, actions = null, compact = false, canSeparate = false, today = deviceToday(), onDay, onHolds }) {
  const where = item.venue_id ? (venueNames[item.venue_id] || null) : 'every venue'
  const small = compact ? 'text-xs' : 'text-sm'
  // A weather day's details start with its title: said once, as the title.
  const whole = item.kind === 'weather' && !!item.details && item.details.startsWith(item.title)
  const days = onDay && item.starts_on === onDay && (!item.ends_on || item.ends_on === onDay) ? null : rangeWords(item, today)
  const meta = [days, item.time_text, whole ? null : item.place, where].filter(Boolean).join(', ')
  return (
    <div className={cn('flex flex-wrap sm:flex-nowrap items-start gap-3 rounded-lg border bg-background', compact ? 'p-2.5' : 'p-3', item.hidden && 'opacity-60')}
      data-testid="li-item" data-kind={item.kind} data-severity={item.severity} data-hidden={item.hidden ? '1' : '0'}>
      <span className={cn('mt-0.5 inline-flex items-center justify-center w-9 h-9 rounded-full shrink-0 border', SEV_CHIP[item.severity] || SEV_CHIP.info)}
        data-testid="li-item-icon" data-icon={item.kind === 'weather' ? 'weather' : iconFor(item)}>
        <LocalInfoIcon item={item} className="w-5 h-5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-sm font-semibold break-words min-w-0">{whole ? item.details : item.title}</span>
          {item.severity === 'warning' && <Chip tone="late">Warning</Chip>}
          {item.severity === 'notice' && <Chip tone="due">Worth knowing</Chip>}
          {item.hidden && <Chip>Hidden</Chip>}
          {!item.source_id && <Chip tone="info">Typed in</Chip>}
          <WeatherTag item={item} />
        </div>
        {item.details && !whole && <p className={cn(small, 'text-muted-foreground mt-0.5 whitespace-pre-wrap break-words')}>{item.details}</p>}
        <WeatherMore item={item} />
        {(meta || webLink(item.url)) && (
          <p className={cn(small, 'text-muted-foreground mt-0.5 break-words first-letter:uppercase')}>
            {meta}
            <SourceLink url={item.url} />
          </p>
        )}
        <AlsoReported item={item} compact={compact} canSeparate={canSeparate} today={today} />
        <FlagButtons item={item} compact={compact} onHolds={onHolds} />
      </div>
      {actions && <div className="shrink-0 ml-auto flex flex-wrap justify-end gap-1">{actions}</div>}
    </div>
  )
}

/** Items grouped under their days, in reading order (shared sortDayItems). `empty` takes the place of the one line when there are none. */
export function DayGroups({ items, from, to, venueNames, renderActions, emptyText = 'Nothing is known for these days.', empty, compact = false, canSeparate = false, today = deviceToday() }) {
  const days = useMemo(() => {
    const out = []
    // Each item once, under its first visible day (a multi-day one says "to <day>").
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const on = sortDayItems((items || []).filter(it =>
        it.starts_on === d || (d === from && it.starts_on < from && itemOnDay(it, d))))
      if (on.length) out.push({ date: d, items: on })
    }
    return out
  }, [items, from, to])
  if (!days.length) return empty ?? <p className="text-sm text-muted-foreground py-2">{emptyText}</p>
  return (
    <div className={compact ? 'space-y-4' : 'space-y-6'}>
      {days.map(day => (
        <div key={day.date} data-testid="li-day" data-date={day.date}>
          <h3 className={cn('font-extrabold mb-2', compact ? 'text-sm' : 'text-base')}>{dayName(day.date, today)}</h3>
          <div className="space-y-2">
            {day.items.map(it => <ItemRow key={it.id} item={it} venueNames={venueNames} compact={compact} canSeparate={canSeparate} actions={renderActions?.(it)} today={today} onDay={day.date} />)}
          </div>
        </div>
      ))}
    </div>
  )
}

/**
 * The dashboards' Local info card: the week from the selected day (or the
 * week up to it with Look back on), for the dashboard's venue. Options hide
 * kinds.
 */
export function LocalInfoWidget({ widget, venueId, ctx }) {
  const s = widget.settings || {}
  const date = ctx?.date || deviceToday()
  const from = s.look_back ? addDays(date, -7) : date
  const to = s.look_back ? date : addDays(date, 7)
  const { data, isLoading, error } = useLocalInfoItems({ venueId, from, to })
  const items = (data?.items || []).filter(it => !s['hide_' + it.kind])
  if (isLoading) return <Loader2 className="w-5 h-5 my-4 animate-spin text-muted-foreground" aria-label="Loading" />
  return (
    <div className="space-y-3" data-testid="li-widget" data-from={from} data-to={to}>
      {error && !data ? <ErrorNote error={error} /> : (
        <DayGroups items={items} from={from} to={to} compact
          emptyText={s.look_back ? 'Nothing is known for the past week.' : 'Nothing is known for the week ahead.'} />
      )}
      <Link to="/local-info" className={btnCls('plain', 'h-12')}>Open Local info</Link>
    </div>
  )
}
