// The venue the office is working at (docs/OFFICE_UI.md 5.2, outstanding
// 748): one choice for every page, made in the bar above the page and kept in
// this browser for each group. A page that works at one venue takes it with
// usePageVenue(venues); that also tells the bar to offer the choice. A page
// that doesn't is about the whole group, and the bar says so.
//
// Outside the office shell (the phone app draws some of the same parts)
// there is no bar: usePageVenue() then keeps a choice of its own, as before.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useApi, getPracticeVenue, setPracticeVenue } from '@/lib/api'
import { chosenVenue } from './venueRule.js'

const VenueContext = createContext(null)
const keyOf = tenantId => 'maca_venue:' + tenantId
const kept = key => { try { return localStorage.getItem(key) || '' } catch { return '' } }
const keep = (key, id) => { try { localStorage.setItem(key, id) } catch { /* private mode */ } }

export function OfficeVenueProvider({ tenantId, children }) {
  const api = useApi()
  const { data: venues = [], isLoading } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues'), enabled: !!tenantId })
  const [picked, setPicked] = useState({ tenantId: null, id: '' })
  // What this browser kept is read once for each group, as the page opens:
  // another tab's pick is that tab's. Read again later it changed the venue
  // under a form being filled in, and its save went to the other one.
  const first = useMemo(() => (tenantId ? kept(keyOf(tenantId)) : ''), [tenantId])
  // The venue of one group never carries into another. '' until both are known.
  const mine = !tenantId ? '' : picked.tenantId === tenantId ? picked.id : first
  const venueId = tenantId ? chosenVenue(venues, mine) : ''
  // The one it opens at stays, picked or not: a venue added that sorts first doesn't take its place.
  useEffect(() => {
    if (venueId) setPicked(p => (p.tenantId === tenantId ? p : { tenantId, id: venueId }))
  }, [tenantId, venueId])
  // The parts on screen that work at one venue: a ref each to its usePageVenue() options.
  const readers = useRef(new Set())
  const [inUse, setInUse] = useState(false)
  const read = useCallback(part => {
    readers.current.add(part)
    setInUse(true)
    return () => { readers.current.delete(part); setInUse(readers.current.size > 0) }
  }, [])
  const setVenueId = useCallback(id => {
    if (!id || !tenantId) return
    setPicked({ tenantId, id })
    keep(keyOf(tenantId), id)
  }, [tenantId])
  // The bar's pick: each part clears what belonged to the venue before, or
  // makes the change itself.
  const pick = useCallback(id => {
    const taken = [...readers.current].map(part => part.current.onPick?.(id)).some(x => x === true)
    if (!taken) setVenueId(id)
  }, [setVenueId])
  // Whether another venue would drop what isn't saved on the page.
  const dropsWork = useCallback(() => ![...readers.current].some(part => part.current.keepsWork), [])
  const value = useMemo(() => ({
    tenantId, venues, isLoading, venueId, setVenueId, pick, dropsWork, read, inUse,
    venue: venues.find(v => v.id === venueId) ?? null,
  }), [tenantId, venues, isLoading, venueId, setVenueId, pick, dropsWork, read, inUse])
  return <VenueContext.Provider value={value}>{children}</VenueContext.Provider>
}

/** The pages with a practice view (docs/PRACTICE_LOCATION.md): the live restaurant and its store designer. */
export const canPractise = pathname => /^\/live-restaurant(\/|$)/.test(pathname)

/**
 * The venues' practice copies: { here, practices, pin, venues, ready, live, mine, go(id), toPractice(id), tenantId }.
 * `here`: the office is in the practice view. `live`: the real venue it is at,
 * in either view, and `mine` its copy (none: not made). go() moves to a real
 * venue, toPractice() to a copy; both load the page again. `pin` opens the
 * tills of every copy.
 */
export function usePracticePlace() {
  const api = useApi()
  const office = useOfficeVenue()
  const { data } = useQuery({ queryKey: ['practice-location'], queryFn: () => api.get('/practice-location'), staleTime: 300_000, retry: false })
  const at = getPracticeVenue()
  const practices = data?.practices ?? []
  const mine = practices.find(p => (at ? p.id === at : !!p.copied_from && p.copied_from === office?.venueId)) ?? null
  // It was taken away, or is another group's: back to the real ones.
  const gone = !!at && !!data && !mine?.copied_from
  useEffect(() => { if (gone) { setPracticeVenue(null); window.location.reload() } }, [gone])
  return {
    here: !!at, practices, mine, pin: data?.pin ?? null, ready: !!data, venues: data?.venues ?? [], tenantId: office?.tenantId,
    live: at ? (mine ? { id: mine.copied_from, name: mine.copied } : null) : office?.venue ?? null,
    go(id) { setPracticeVenue(null); keep(keyOf(office?.tenantId), id); window.location.reload() },
    toPractice(id) { setPracticeVenue(id); window.location.reload() },
  }
}

/** Around a shell's pages: the practice view is the live restaurant's, so any other page opens at the real venues. */
export function PracticeEnds({ children }) {
  const { pathname } = useLocation()
  const stray = !!getPracticeVenue() && !canPractise(pathname)
  useEffect(() => { if (stray) { setPracticeVenue(null); window.location.reload() } }, [stray])
  return stray ? null : children
}

/** The office's venue, or null outside the office shell. */
export const useOfficeVenue = () => useContext(VenueContext)

/**
 * For a page that works at one venue: [venueId, setVenueId], '' until the
 * venues are in. `venues` is the page's own list.
 *   onPick      runs with the new venue when the person picks one in the bar,
 *               just before the change: for what was open at the old venue.
 *               True when the page makes the change itself (it asks first).
 *               Not when the page sets the venue (a link's ?venue=).
 *   keepsWork   the work on the page isn't the venue's (a design shown at it),
 *               or the page asks about it itself: the bar doesn't.
 *   storageKey  outside the office, where the choice is kept in this browser
 *               (none: not kept).
 */
export function usePageVenue(venues, { onPick, keepsWork = false, storageKey } = {}) {
  const office = useOfficeVenue()
  const read = office?.read
  const part = useRef(null)
  part.current = { onPick, keepsWork }
  useEffect(() => read?.(part), [read])
  const [own, setOwn] = useState(() => (storageKey ? kept(storageKey) : ''))
  const setKept = useCallback(v => { setOwn(v); if (storageKey) keep(storageKey, v) }, [storageKey])
  return office ? [office.venueId, office.setVenueId] : [chosenVenue(venues, own), setKept]
}
