// The Website page (/website): what the site shows that isn't a page made of
// blocks, one part at a time (?section=, websiteWords.js PARTS), and an
// overview of how each stands when none is asked for. The venue's parts follow
// the venue in the bar at the top; the rest are the whole website's, and the
// bar says Every venue.
//
// Links from elsewhere (Pepper, the check before publishing, Help):
//   ?section=<part>            opens it
//   &venue=<id>                at that venue, which becomes the office's
//   a section of the page builder's, tenant-widget, or a part that is a block
//   now (gallery, ordering, delivery) goes to the page that has it

import { useEffect, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { useOfficeVenue } from '@/components/layout/venue'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { BrandHeaderSection } from '@/components/website-builder/BrandHeaderSection'
import { BrandFooterSection } from '@/components/website-builder/BrandFooterSection'
import { isBuilderKey } from '@/components/website-builder/pages/shell'
import { refusalText } from '@/components/website-builder/pages/formParts'
import { Btn, EmptyPage, ErrorNote, PageHeader } from '@/components/kit'
import { TenantDomainSection } from './domain'
import { BrandSection } from './brand'
import { HoursSection } from './hours'
import { FindUsSection } from './findUs'
import { ContactSection } from './contact'
import { MenuSection } from './pdfMenus'
import { AllergensSection } from './allergens'
import { BookingSection } from './booking'
import { TenantLocationsSection } from './venuesPage'
import { TenantSeoSection } from './google'
import { TenantLegalSection } from './legal'
import { TenantSocialSection } from './social'
import { BrandAnalyticsSection } from './visitors'
import { BrandBannerSection } from './notice'
import { PartsList } from './PartsList'
import { Overview } from './Overview'
import { VenueSetUp } from './VenueSetUp'
import { VenueInBar, useSite, useSiteBar } from './siteBar'
import { isNowBlock, isWholeSite, partOf, venuePath } from './websiteWords'

const NONE = []
const Loading = () => <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />

/** Where a section that isn't this page's is, or null. */
function elsewhere(section, params, several) {
  if (!section) return null
  if (section === 'tenant-widget') return '/website/reservations-widget'
  if (isBuilderKey(section)) return '/website/builder?' + params
  if (isNowBlock(section)) {
    const q = new URLSearchParams({ section: several ? 'page' : 'tenant-page' })
    if (several && params.get('venue')) q.set('venue', params.get('venue'))
    return '/website/builder?' + q
  }
  return null
}

function VenuePart({ section, config, venueId }) {
  switch (section) {
    case 'hours':     return <HoursSection config={config} venueId={venueId} />
    case 'find':      return <FindUsSection config={config} />
    case 'contact':   return <ContactSection config={config} />
    case 'menu':      return <MenuSection config={config} />
    case 'allergens': return <AllergensSection config={config} />
    case 'booking':   return <BookingSection config={config} />
    default:          return null
  }
}

function SitePart({ section, site, venues, allConfigs }) {
  switch (section) {
    case 'tenant-banner':    return <BrandBannerSection />
    case 'tenant-header':    return <BrandHeaderSection />
    case 'tenant-footer':    return <BrandFooterSection />
    case 'tenant-social':    return <TenantSocialSection tenantSite={site} />
    case 'tenant-brand':     return <BrandSection venues={venues} allConfigs={allConfigs} />
    case 'tenant-locations': return <TenantLocationsSection tenantSite={site} />
    case 'tenant-domain':    return <TenantDomainSection tenantSite={site} />
    case 'tenant-seo':       return <TenantSeoSection tenantSite={site} />
    case 'tenant-legal':     return <TenantLegalSection tenantSite={site} />
    case 'tenant-analytics': return <BrandAnalyticsSection />
    default:                 return null
  }
}

export default function WebsiteSettings() {
  const api = useApi()
  const { canManage } = usePermission('website')
  const leave = useLeaveQuestion()
  const [params, setParams] = useSearchParams()
  const { venues, venue, venueId, setVenueId, isLoading: venuesLoading } = useOfficeVenue()
  const several = venues.length > 1
  const asked = params.get('section')
  const away = venuesLoading ? null : elsewhere(asked, params, several)
  const part = partOf(asked)
  const section = part?.key || null
  const ofVenue = !section || !isWholeSite(section)

  // ?venue= makes it the office's venue, then leaves the address.
  const askedVenue = params.get('venue')
  useEffect(() => {
    if (!askedVenue || away || !venues.length) return
    if (venues.some(v => v.id === askedVenue)) setVenueId(askedVenue)
    setParams(p => { const n = new URLSearchParams(p); for (const k of ['venue', 'page', 'block']) n.delete(k); return n }, { replace: true })
  }, [askedVenue, away, venues, setVenueId, setParams])

  // Going back to an earlier version rewrote what is saved: the open part
  // starts afresh from the records read again.
  const [fresh, setFresh] = useState(0)
  const { site, dns, error, refetch, isFetching } = useSite()
  const bar = useSiteBar({
    site, dns, filled: !section, path: section && ofVenue ? venuePath(venue, several) : '/', onRestored: () => setFresh(n => n + 1),
  })
  const { data: allConfigs = NONE } = useQuery({ queryKey: ['website-configs'], queryFn: () => api.get('/website/configs') })
  const { data: pages } = useQuery({ queryKey: ['website-pages', 'tenant'], queryFn: () => api.get('/website/pages?venue_id=tenant') })
  const read = useQuery({
    queryKey: ['website-config', venueId],
    queryFn: () => api.get('/website/config?venue_id=' + venueId),
    enabled: !!venueId,
  })
  const config = read.data

  if (away) return <Navigate to={away} replace />

  const open = key => { if (key !== section) leave(() => setParams(key ? { section: key } : {})) }
  const setUp = venue && config && !config.id ? <VenueSetUp venue={venue} /> : null
  const failed = error && !site ? { error, refetch, isFetching } : ofVenue && read.error && !config ? read : null

  let body
  if (!venuesLoading && !venues.length) {
    body = <EmptyPage title="Add a venue first" text="The website shows your venues: their hours, their address and their menus. Add the first one under Venues." />
  } else if (failed) {
    body = (
      <div className="space-y-2">
        <ErrorNote error={{ message: 'Couldn\'t read the website: ' + refusalText(failed.error) }} />
        <Btn onClick={() => failed.refetch()} busy={failed.isFetching}>Try again</Btn>
      </div>
    )
  } else if (!section) {
    body = <Overview site={site} dns={dns} config={config?.id ? config : null} venue={venue} several={several} pages={pages} venuePart={setUp} onOpen={open} />
  } else if (ofVenue ? !config : !site) {
    body = <Loading />
  } else {
    body = ofVenue
      ? setUp || <VenuePart section={section} config={config} venueId={venueId} />
      : <SitePart section={section} site={site} venues={venues} allConfigs={allConfigs} />
  }

  return (
    <div className="h-full flex flex-col overflow-hidden" data-testid="website-settings">
      <PageHeader title="Website" says={bar.says}>{bar.tools}</PageHeader>
      {ofVenue && <VenueInBar />}
      <div className="flex-1 min-h-0 flex">
        {section && <PartsList active={section} venueName={venue?.name} several={several} onOpen={open} />}
        <div key={[section, ofVenue ? venueId : '', fresh].join(' ')} className="flex-1 min-w-0 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
          <ReadOnlyFieldset disabled={!canManage && !!section}>
            {/* A part's Save sticks to the foot with -bottom-10, over this pb-10. */}
            <div className={section ? 'max-w-4xl' : ''}>{body}</div>
          </ReadOnlyFieldset>
        </div>
      </div>
      {bar.windows}
    </div>
  )
}
