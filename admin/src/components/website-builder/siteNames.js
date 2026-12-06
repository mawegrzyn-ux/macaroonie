// admin/src/components/website-builder/siteNames.js
//
// The group's names in the office (docs/BUSINESS_NAMES.md): GET
// /website/names, read live, under one query key, so the "Using" lines
// under the name boxes and the page builder's canvas show the names the
// site shows. A name box being typed in works its line out again with the
// one rule (shared/businessNames.js businessNames()), never by hand.
//
//   useWebsiteNames(venueId)  the names, a location's own website name with
//                             a venueId; data is null while loading
//   useRefreshNames()         call after a name changes (the Brand name, a
//                             location's own name or look)
//   SiteNamesContext          the names the page being built is drawn with
//                             (PageBuilder provides them)
//   useSiteNames()            those names in a canvas block; null while loading

import { createContext, useContext } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'

export const NAMES_KEY = 'website-names'

export function useWebsiteNames(venueId = null) {
  const api = useApi()
  return useQuery({
    queryKey: [NAMES_KEY, venueId || 'group'],
    queryFn: () => api.get('/website/names' + (venueId ? '?venue_id=' + venueId : '')),
    staleTime: 30_000,
  })
}

export function useRefreshNames() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: [NAMES_KEY] })
}

export const SiteNamesContext = createContext(null)

export function useSiteNames() {
  return useContext(SiteNamesContext)
}
