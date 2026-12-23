// src/pages/EmailTemplates.jsx (emails)
//
// The Emails page, /email-templates: every email a guest gets. Three tabs:
//   Emails        the list (components/emails/EmailList.jsx): how each one
//                 reads, whose words it has and whether it is being sent
//   Settings      a venue's sender, reminder and what guests can do from
//                 their email (SenderSettings.jsx), at the venue in the bar
//   Last 50 sent  the newest rows of the log (email_log), every venue's
// The tab is in the address (?tab=settings, ?tab=log). ?kind=<id> (or
// ?kind=look) opens one email in the designer in place of the tabs
// (EmailDesigner.jsx), at ?venue=<id> or for the whole group.
// Loaded with React.lazy (routes/emails.jsx): the designer brings TipTap,
// @dnd-kit and the website builder's pickers.
//
// Guest emails = View: everything can be read and previewed (provider
// secrets aren't sent), nothing saved, reset or sent. Leaving something not
// saved asks first (layout/leaveGuard.jsx).

import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { Loader2, Send } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { useOfficeVenue, usePageVenue } from '@/components/layout/venue'
import { EmptyPage, ErrorNote, PageHeader, Tabs, ViewOnly } from '@/components/kit'
import EmailDesigner from '@/components/emails/EmailDesigner'
import { EmailList, useVenueEmails } from '@/components/emails/EmailList'
import { SenderSettings } from '@/components/emails/SenderSettings'
import { SentRows } from '@/components/emails/SentRows'
import { emailsSentence } from '@/components/emails/emailWords'
import { KIND_LIST } from '@shared/emails/index.js'

// The Settings tab works at one venue, the bar's: only while it is open does the bar offer the choice.
function SettingsTab({ venues, canManage }) {
  const [venueId] = usePageVenue(venues)
  const venue = venues.find(v => v.id === venueId)
  if (!venue) return <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />
  return <SenderSettings key={venueId} venueId={venueId} venueName={venue.name} canManage={canManage} />
}

function LastSent() {
  const api = useApi()
  const { data: log = [], isLoading, error } = useQuery({
    queryKey: ['email-log'], queryFn: () => api.get('/email-templates/log?limit=50'), refetchInterval: 30_000,
  })
  return (
    <div className="space-y-3">
      <p className="text-sm">
        The newest 50, from every venue, tests included. <Link to="/email-monitoring" className="underline font-semibold">Emails sent</Link> has the older ones, one venue at a time, and says why any failed.
      </p>
      <ErrorNote error={error} />
      {isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
      {!isLoading && !error && !log.length && <EmptyPage icon={Send} title="Nothing sent yet" text="Emails show here as they go out: a booking confirmed, an order ready." />}
      {log.length > 0 && <SentRows rows={log} />}
    </div>
  )
}

const TABS = [
  { key: 'designs', label: 'Emails' },
  { key: 'settings', label: 'Settings' },
  { key: 'log', label: 'Last 50 sent' },
].map(t => ({ ...t, label: <span data-testid={'email-tab-' + t.key}>{t.label}</span> }))

function EmailTemplatesPage() {
  const api = useApi()
  const leave = useLeaveQuestion()
  const office = useOfficeVenue()
  const perm = usePermission('email_templates')
  const [params, setParams] = useSearchParams()
  const tab = TABS.some(t => t.key === params.get('tab')) ? params.get('tab') : 'designs'
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 60_000 })
  const { data: venues = [], isSuccess: venuesLoaded, error: venuesError } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })

  const venueId = venues.some(v => v.id === params.get('venue')) ? params.get('venue') : null
  const ctx = useQuery({
    queryKey: ['email-context', venueId],
    queryFn: () => api.get('/email-templates/context' + (venueId ? '?venue_id=' + venueId : '')),
    enabled: venuesLoaded,
  })
  const kind = params.get('kind')
  const at = useVenueEmails(kind ? [] : venues, venueId)

  const patch = (next, options) => setParams(p => {
    const n = new URLSearchParams(p)
    for (const [k, v] of Object.entries(next)) { if (v) n.set(k, v); else n.delete(k) }
    return n
  }, options)
  const setTab = t => patch({ tab: t === 'designs' ? null : t }, { replace: true })

  if (kind) {
    return <div className="h-full bg-page"><EmailDesigner perm={perm} onBack={() => patch({ kind: null, tab: null })} /></div>
  }

  const mine = KIND_LIST.filter(k => (ctx.data?.designs || []).some(d => d.kind === k.id)).length
  const theirs = venueId ? [] : [...new Set(Object.values(at.designsAt).flat())]
  const says = ctx.data
    ? emailsSentence({ total: KIND_LIST.length, own: mine, venue: venues.find(v => v.id === venueId)?.name, at: theirs, off: at.off.byKind['booking.reminder'], venues: venues.length })
    : ' '
  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Emails" says={says}><ViewOnly perm={perm} /></PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-4xl space-y-4">
          <Tabs value={tab} tabs={TABS} label="Emails" onChange={t => { if (t !== tab) leave(() => setTab(t)) }} />
          <ErrorNote error={venuesError} />
          {tab === 'designs' && (
            <EmailList venues={venues} venueId={venueId} onVenue={id => patch({ venue: id }, { replace: true })} ctx={ctx.data} error={ctx.error} at={at} me={me}
              onOpen={k => patch({ kind: k })} onSettings={id => { office?.setVenueId(id); setTab('settings') }} />
          )}
          {tab === 'settings' && <SettingsTab venues={venues} canManage={perm.canManage} />}
          {tab === 'log' && <LastSent />}
        </div>
      </div>
    </div>
  )
}

export default inRole('email_templates', 'Emails', EmailTemplatesPage)
