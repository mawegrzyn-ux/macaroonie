// src/pages/mobile/MobileReceipts.jsx
//
// The phone's page of a period's petty cash receipts (/mobile/expenses/receipts),
// opened from Expenses at its venue and week (?venue=&week=). The list is the
// office page's (components/cashRecon/PeriodReceipts.jsx).

import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { linkValues } from '@shared/nav/links.js'
import { useApi } from '@/lib/api'
import { Pick, btnCls } from '@/components/kit'
import { PeriodPicker, PeriodReceipts, periodSentence, usePeriod, usePeriodReceipts } from '@/components/cashRecon/PeriodReceipts'

export default function MobileReceipts() {
  const api = useApi()
  const [params] = useSearchParams()
  const [link] = useState(() => linkValues('/cash-recon/receipts', params))
  const [picked, setPicked] = useState(link.venue || '')
  const { data: venues = [] } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const venueId = (venues.find(v => v.id === picked) ?? venues[0])?.id ?? ''
  const period = usePeriod(link.week)
  const { data } = usePeriodReceipts(venueId, period)
  return (
    <div className="p-3 pb-8 space-y-3">
      <div className="flex items-center gap-2">
        <Link to="/mobile/expenses" className={btnCls('quiet', 'h-12')}><ArrowLeft className="w-4 h-4" /> Expenses</Link>
        <h2 className="text-base font-semibold">Receipts</h2>
      </div>
      {venues.length > 1 && <Pick label="Venue" value={venueId} onChange={setPicked} className="w-full h-12" options={venues.map(v => ({ value: v.id, label: v.name }))} />}
      <PeriodPicker period={period} />
      <p className="text-sm text-muted-foreground" role="status">{periodSentence(data)}</p>
      {venueId && <PeriodReceipts key={venueId} venueId={venueId} period={period} />}
    </div>
  )
}
