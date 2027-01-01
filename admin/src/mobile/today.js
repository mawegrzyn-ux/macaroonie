// src/mobile/today.js
//
// The Today feed on the phone (GET /api/ops/today, api/src/services/opsToday.js):
// the Today page and the hub's tile badges share one query (same key as the
// office Home), and links in tasks go to the phone's own pages.

import { useQuery } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { standardHref } from '@/lib/hosts'
import { phonePath } from '@shared/phonePath.js'

export function useTodayFeed(venueId) {
  const api = useApi()
  return useQuery({
    queryKey: ['ops-today', venueId || ''],
    queryFn: () => api.get('/ops/today' + (venueId ? '?venue_id=' + venueId : '')),
    refetchInterval: 60_000,
    staleTime: 30_000,
    retry: (n, err) => err?.status !== 404 && n < 2,
  })
}

/** Where an office page opens on the phone: { to } in this app (phonePath(), shared/phonePath.js), or { href } on the office site. */
export function opsLink(path) {
  const here = phonePath(path)
  if (here) return { to: here }
  const far = standardHref(path)
  return far ? { href: far } : { to: path }
}

/** A tile's badge: its areas' tasks today, and whether any is late. */
export function tileBadge(feed, areas) {
  if (!feed || !areas) return null
  const list = areas === 'all' ? feed.tasks : feed.tasks.filter(t => areas.includes(t.area))
  if (!list.length) return null
  return { count: list.length, late: list.some(t => t.group === 'late') }
}

/** The Today tile's line: what's to do, and where when there's more than one venue. */
export function todayLine(feed) {
  const where = feed.venues?.length > 1 ? feed.venue.name + ': ' : ''
  if (!feed.tasks.length) return where + 'Nothing to do right now'
  const late = feed.counts.late
  return where + (late ? late + ' late, ' : '') + feed.tasks.length + ' to do today'
}
