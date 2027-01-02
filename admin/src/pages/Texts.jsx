// src/pages/Texts.jsx: the Texts page, /texts (docs/TEXT_MESSAGES.md). Three tabs,
// in the address: Bookings (what the venue in the bar sends), Sent (?tab=sent) and
// Set up (?tab=setup: the group's account). With no account yet it opens on Set up.

import { useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { usePageVenue } from '@/components/layout/venue'
import { ErrorNote, PageHeader, Tabs, ViewOnly } from '@/components/kit'
import { VenueTexts } from '@/components/texts/VenueTexts'
import { SentTexts } from '@/components/texts/SentTexts'
import { ACCOUNT, Account } from '@/components/texts/Account'
import { pageSays } from '@/components/texts/textWords'

const TABS = [{ key: 'bookings', label: 'Bookings' }, { key: 'orders', label: 'Phone orders' }, { key: 'sent', label: 'Sent' }, { key: 'setup', label: 'Set up' }]

function Texts() {
  const api = useApi()
  const leave = useLeaveQuestion()
  const perm = usePermission('texts')
  const [params, setParams] = useSearchParams()
  const { data: venues = [], error: venuesError } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const [venueId] = usePageVenue(venues)
  const venue = venues.find(v => v.id === venueId)
  const account = useQuery({ queryKey: ACCOUNT, queryFn: () => api.get('/texts/account') })
  const at = useQuery({ queryKey: ['texts-venue', venueId], queryFn: () => api.get('/texts/venues/' + venueId), enabled: !!venue })
  const a = account.data
  const asked = params.get('tab')
  // Where it opened stays: connecting the account must not take the page away from the test below it.
  const opened = useRef(null)
  if (a && !opened.current) opened.current = a.saved ? 'bookings' : 'setup'
  const tab = TABS.some(t => t.key === asked) ? asked : opened.current || 'bookings'
  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Texts" says={pageSays(a, at.data, venue?.name)}><ViewOnly perm={perm} /></PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-4xl space-y-4">
          <Tabs value={tab} tabs={TABS} label="Texts" onChange={t => { if (t !== tab) leave(() => setParams({ tab: t }, { replace: true })) }} />
          <ErrorNote error={venuesError || account.error} />
          {(!a || !venue) && !venuesError && !account.error && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
          {a && venue && (tab === 'bookings' || tab === 'orders') && <VenueTexts key={venueId + tab} part={tab} venueId={venueId} venueName={venue.name} canManage={perm.canManage} account={a} />}
          {a && venue && tab === 'sent' && <SentTexts key={venueId} venueId={venueId} />}
          {a && venue && tab === 'setup' && <Account account={a} canManage={perm.canManage} venueId={venueId} venueName={venue.name} />}
        </div>
      </div>
    </div>
  )
}

export default inRole('texts', 'Texts', Texts)
