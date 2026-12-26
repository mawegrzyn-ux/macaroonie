// src/pages/CashReceipts.jsx
//
// Petty cash receipts (/cash-recon/receipts): every expense of a week, or of
// any dates, with its receipt, its items and the totals. The list is
// components/cashRecon/PeriodReceipts.jsx, the phone's page too.

import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { pageLink } from '@shared/nav/links.js'
import { useApi } from '@/lib/api'
import { useDeepLink } from '@/lib/deepLink'
import { usePepperPage } from '@/lib/pepperPage'
import { usePageVenue } from '@/components/layout/venue'
import { inRole } from '@/components/InRole'
import { Btn, PageHeader } from '@/components/kit'
import { PeriodPicker, PeriodReceipts, periodSentence, usePeriod, usePeriodReceipts } from '@/components/cashRecon/PeriodReceipts'

function CashReceipts() {
  const api = useApi()
  const navigate = useNavigate()
  const { data: venues = [], isSuccess } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const [venueId, setVenueId] = usePageVenue(venues)
  const period = usePeriod()
  const { data } = usePeriodReceipts(venueId, period)
  usePepperPage({ venueId, week: period.weekStart })
  useDeepLink('/cash-recon/receipts', {
    ready: isSuccess,
    apply: l => {
      if (l.venue && venues.some(v => v.id === l.venue)) setVenueId(l.venue)
      if (l.week) period.setWeek(l.week)
    },
  })
  if (!venueId) return <div className="flex items-center justify-center h-full"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
  const open = values => navigate(pageLink('/cash-recon', { venue: venueId, ...values }))
  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Petty cash receipts" says={periodSentence(data)}>
        <div className="flex flex-wrap items-center gap-2">
          <PeriodPicker period={period} />
          <Btn onClick={() => open({ week: period.weekStart })}><ArrowLeft className="w-4 h-4" /> Cash-up</Btn>
        </div>
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-16">
        <PeriodReceipts key={venueId} venueId={venueId} period={period} onDay={date => open({ date })} />
      </div>
    </div>
  )
}

export default inRole('cash_recon', 'Petty cash receipts', CashReceipts)
