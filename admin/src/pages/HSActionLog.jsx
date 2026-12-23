// src/pages/HSActionLog.jsx
// Standalone H&S Action Log page — see HSActionLogPanel in
// components/hsActionLog/shared.jsx for the actual implementation, which
// is also reused by the H&S Dashboard's action_log widget.

import { useQuery } from '@tanstack/react-query'
import { ClipboardCheck } from 'lucide-react'
import { useApi } from '@/lib/api'
import { HSActionLogPanel } from '@/components/hsActionLog/shared'
import { usePageVenue } from '@/components/layout/venue'

export default function HSActionLog() {
  const api = useApi()

  const { data: venues = [] } = useQuery({
    queryKey: ['venues'],
    queryFn: () => api.get('/venues'),
  })

  const [venueId] = usePageVenue(venues)

  return (
    <div className="h-full overflow-y-auto">
      <div className="p-4 md:p-6 max-w-4xl mx-auto">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <ClipboardCheck className="w-6 h-6 text-primary" /> Action log
          </h1>
        </div>

        {!venueId ? (
          <p className="text-muted-foreground text-sm py-12 text-center">Select a venue to begin.</p>
        ) : (
          <HSActionLogPanel venueId={venueId} />
        )}
      </div>
    </div>
  )
}
