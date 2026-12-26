// src/components/purchasing/nearCodes.jsx
//
// A supplier's product code typed with a slip in it (inventory.quick-order-layouts,
// 26 Dec 2026): when a search finds nothing, the catalogue is asked what the code may
// have been (?near=1, nearCodes() in shared/procurement.js) and the person picks. A
// likely code is never taken for the one typed.

import { useQuery } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { Note } from '@/components/kit'

/** The items the search may have meant, once `found` (the search itself) came back empty. */
export function useNearCodes(venueId, supplierId, search, found) {
  const api = useApi()
  const { data } = useQuery({
    queryKey: ['purchasing-near', venueId, supplierId, search],
    queryFn: () => api.get(`/purchasing/venues/${venueId}/catalog?near=1${supplierId ? '&supplier_id=' + supplierId : ''}&search=${encodeURIComponent(search)}`),
    enabled: search.length >= 3 && found.isSuccess && !found.isFetching && found.data.length === 0,
  })
  return (found.isSuccess && found.data.length === 0 && data) || []
}

export const NearNote = ({ typed }) => <Note testid="near-codes">Nothing has the code {typed}. Did you mean one of these? Check the code before you pick it.</Note>
