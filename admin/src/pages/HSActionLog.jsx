// src/pages/HSActionLog.jsx
// The action log (/hs-action-log): repairs, records and training to see to at
// a venue. The list itself is HSActionLogPanel (components/hsActionLog/
// shared.jsx), which the H&S dashboard's widget draws too.

import { useQuery } from '@tanstack/react-query'
import { format } from 'date-fns'
import { ClipboardCheck } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { HSActionLogPanel } from '@/components/hsActionLog/shared'
import { actionsSentence } from '@/components/hsActionLog/actionWords'
import { usePageVenue } from '@/components/layout/venue'
import { EmptyPage, PageHeader, ViewOnly } from '@/components/kit'

function HSActionLog() {
  const api = useApi()
  const perm = usePermission('hs_action_log')
  const { data: venues = [], isSuccess } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const [venueId] = usePageVenue(venues)
  // The panel's own first list: the jobs still to do, in every category.
  const open = useQuery({
    queryKey: ['hs-action-log', venueId, 'open', ''],
    queryFn: () => api.get(`/hs-action-log/entries?venue_id=${venueId}&status=open`),
    enabled: !!venueId,
  })
  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Action log" says={open.data ? actionsSentence(open.data, format(new Date(), 'yyyy-MM-dd')) : ' '}><ViewOnly perm={perm} level="canUse" /></PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-4xl">
          {venueId ? <HSActionLogPanel venueId={venueId} quiet />
            : isSuccess && <EmptyPage icon={ClipboardCheck} title="Add a venue first" text="Each venue has its own action log." />}
        </div>
      </div>
    </div>
  )
}

export default inRole('hs_action_log', 'Action log', HSActionLog)
