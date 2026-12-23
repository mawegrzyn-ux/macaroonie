// src/components/bookings/TablePicker.jsx
//
// The one table picker (BK2 R15): the phone's Table editor, its New booking's
// Choose a table and Walk-in, and the office booking drawer's table edit.
//   - the venue's active tables by section (the Tables page's order) as 56 px
//     chips, the picked ones ringed;
//   - each busy one marked with who has it then and from when (busyTables(),
//     for the booking's own times, or the time typed, or now for a walk-in);
//     with freeFirst the free ones come first in each section;
//   - a busy table tapped once is amber (ask) until the caller picks it;
//   - two or more picked read "Join tables: T1 + T2" (the caller joins them,
//     making the combination when the venue has none);
//   - an Unallocated choice where the caller offers one (unallocatedId: the
//     venue's Unallocated table, or UNALLOCATED when the save makes it).
// What a choice goes past (R5: a new join, the party outside the seats) is
// pickerLines(), which each caller puts in its amber box with its other lines.
//
// Busy marks read the venue's lists for the day before, the day and the day
// after (useNearbyBookings(): the ['bookings', venue, day] queries every
// bookings page shares, kept fresh by the booking socket), so a booking that
// runs past midnight marks its table on both days.

import { useMemo } from 'react'
import { useQueries } from '@tanstack/react-query'
import { format, parseISO, addDays } from 'date-fns'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { INACTIVE_STATUSES } from '@/components/bookings/statuses'
import { tableIdsOf } from '@/components/bookings/tableRuns'
import { venueTime } from '@/components/bookings/venueTime'

/** The Unallocated choice when the venue may have no Unallocated table yet (admin-override makes it). */
export const UNALLOCATED = 'unallocated'

/**
 * The venue's bookings of the day before, `day` and the day after, one list
 * (each booking once): { bookings, isLoading, error }.
 */
export function useNearbyBookings(venueId, day) {
  const api = useApi()
  const days = /^\d{4}-\d{2}-\d{2}$/.test(day ?? '')
    ? [-1, 0, 1].map(n => format(addDays(parseISO(day), n), 'yyyy-MM-dd'))
    : []
  const qs = useQueries({
    queries: days.map(d => ({
      queryKey: ['bookings', venueId, d],
      queryFn:  () => api.get(`/bookings?venue_id=${venueId}&date=${d}`),
      enabled:  !!venueId,
    })),
  })
  const [a, b, c] = qs.map(q => q.data)
  const bookings = useMemo(() => {
    const by = new Map()
    for (const list of [a, b, c]) for (const x of list ?? []) by.set(x.id, x)
    return [...by.values()]
  }, [a, b, c])
  return { bookings, isLoading: qs.some(q => q.isLoading), error: qs.find(q => q.error)?.error ?? null }
}

/**
 * Who has each table from start to end (Dates or ISO strings): the first
 * booking in the list there that takes a table (not cancelled, no-show or
 * checked out), `leaveOut` (a booking's id) left out. Holds are not in the
 * lists, so they are not marked.
 */
export function busyTables(bookings, start, end, leaveOut = null) {
  const by = new Map()
  if (!start || !end) return by
  const s = new Date(start)
  const e = new Date(end)
  for (const b of bookings ?? []) {
    if (b.id === leaveOut || INACTIVE_STATUSES.has(b.status)) continue
    if (!(new Date(b.starts_at) < e && s < new Date(b.ends_at))) continue
    for (const id of tableIdsOf(b)) if (!by.has(id)) by.set(id, b)
  }
  return by
}

/** "Ann 19:00": who has a table (busyTables()) and from when, or null. */
export function busyText(busy, t, tz) {
  const b = busy?.get(t.id)
  return b ? `${b.guest_name} ${venueTime(b.starts_at, tz)}` : null
}

/**
 * The venue's active tables by section, [section name, tables][], in the
 * Tables page's order; with `busy` (busyTables()), the free ones first in
 * each section.
 */
export function tableGroups(tables, busy = null) {
  const by = new Map()
  for (const t of (tables ?? []).filter(x => x.is_active && !x.is_unallocated)) {
    const k = t.section_name || ''
    if (!by.has(k)) by.set(k, [])
    by.get(k).push(t)
  }
  const groups = [...by].map(([k, list]) => [k, [...list]])
  if (busy) for (const [, list] of groups) list.sort((a, b) => Number(busy.has(a.id)) - Number(busy.has(b.id)))
  return groups
}

/**
 * A tap on a table: Unallocated alone, else the table on or off (Unallocated
 * off). Answers the new set.
 */
export function togglePicked(prev, id, unallocatedId = null) {
  if (unallocatedId && id === unallocatedId) return new Set([id])
  const next = new Set(prev)
  if (unallocatedId) next.delete(unallocatedId)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  return next
}

const seatsOf = t => (t.min_covers && t.min_covers !== t.max_covers ? `${t.min_covers} to ${t.max_covers}` : String(t.max_covers))

/** One table as a 56 px chip: its label (and, with `seats`, how many it seats and whether it is free), and under it who has it then. */
function TableChip({ label, sub, on, ask, seats, onTap }) {
  if (seats) {
    return (
      // kit-ok: a table to tap, one of any number
      <button type="button" onClick={onTap} aria-pressed={on} data-table={label} data-busy={sub ? '1' : undefined}
        className={cn('min-h-[60px] rounded-xl border px-3 py-1.5 text-left touch-manipulation flex flex-col justify-center min-w-0',
          on ? 'bg-foreground text-background border-foreground' : ask ? 'border-amber-500 bg-amber-50' : 'bg-background hover:bg-accent')}>
        <span className="w-full flex items-baseline gap-2">
          <span className="text-base font-bold truncate flex-1">{label}</span>
          {seats !== true && <span className={cn('text-xs tabular-nums shrink-0', !on && 'text-muted-foreground')}>{seats}</span>}
        </span>
        <span className={cn('w-full text-xs truncate', !on && (sub ? 'text-amber-800 font-medium' : 'text-emerald-700'))}>{sub ?? (seats === true ? 'Seat them later' : 'Free')}</span>
      </button>
    )
  }
  return (
    <button type="button" onClick={onTap} aria-pressed={on} data-table={label} data-busy={sub ? '1' : undefined}
      className={cn('min-h-[56px] rounded-lg border-2 px-2 py-1 text-left touch-manipulation flex flex-col justify-center min-w-0',
        on ? 'border-primary bg-primary/10' : ask ? 'border-amber-500 bg-amber-50' : 'border-border bg-background')}>
      <span className="text-sm font-semibold truncate">{label}</span>
      {sub && <span className="text-[11px] leading-tight text-amber-800 truncate">{sub}</span>}
    </button>
  )
}

/**
 * The picker. `picked` is a Set of table ids (and unallocatedId); `onTap(t)`
 * gets the table tapped ({ id: unallocatedId } for Unallocated); `busy` is
 * busyTables() for the time in question; `ask` the id of a busy table tapped
 * once. `seats` (the office) says how many each table seats, and which are free.
 */
export default function TablePicker({ tables, picked, onTap, busy = null, tz, ask = null, unallocatedId = null, freeFirst = false, seats = false, testid = 'table-picker' }) {
  const groups = useMemo(() => tableGroups(tables, freeFirst ? busy : null), [tables, freeFirst, busy])
  const joined = [...picked].filter(id => id !== unallocatedId)
  const joinText = joined.length > 1
    ? joined.map(id => (tables ?? []).find(t => t.id === id)).filter(Boolean)
      .sort((x, y) => (x.sort_order ?? 0) - (y.sort_order ?? 0) || String(x.label).localeCompare(String(y.label)))
      .map(t => t.label).join(' + ')
    : null
  return (
    <div className="space-y-2" data-testid={testid}>
      {groups.map(([section, list]) => (
        <div key={section || '-'} className="space-y-1.5">
          {(section || groups.length > 1) && <p className="text-xs font-semibold text-muted-foreground">{section || 'Other tables'}</p>}
          <div className="grid grid-cols-3 gap-2">
            {list.map(t => (
              <TableChip key={t.id} label={t.label} sub={busyText(busy, t, tz)} on={picked.has(t.id)} ask={ask === t.id} 
                seats={seats && seatsOf(t)} onTap={() => onTap(t)} />
            ))}
          </div>
        </div>
      ))}
      {unallocatedId && (
        <div className="grid grid-cols-3 gap-2">
          <TableChip label="No table yet" on={picked.has(unallocatedId)} seats={seats} onTap={() => onTap({ id: unallocatedId, label: 'No table yet', is_unallocated: true })} />
        </div>
      )}
      {joinText && <p className="text-xs text-muted-foreground" data-testid="table-picker-join">Join tables: {joinText}</p>}
    </div>
  )
}
