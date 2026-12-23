// The Page builder (/website/builder): the pages made of blocks. A list of
// them on the left (PagesRail), the one that is open beside it: the home page
// or a venue's own page straight in the builder (PageBuilder), any other page
// or pop-up with its details (PageEditor), or All pages / All pop-ups
// (PageLists). A group with several venues picks whose pages the list shows:
// the whole website's, or the venue's in the bar at the top.
//
// Links from elsewhere, read once (components/website-builder/pages/shell.js
// has the keys): ?section=, &venue=, &page= (a page by its id), &block= (a
// block to select). A section that isn't the page builder's goes to the
// Website page or the Booking widget.

import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { useOfficeVenue } from '@/components/layout/venue'
import { PageBuilder } from '@/components/website-builder/PageBuilder'
import { GoToContext } from '@/components/website-builder/goTo'
import { isBuilderKey, listKey, pageItemId, PagesShellContext, sectionOf } from '@/components/website-builder/pages/shell'
import { PagesRail } from '@/components/website-builder/pages/PagesRail'
import { useScopePages } from '@/components/website-builder/pages/pageForm'
import { refusalText } from '@/components/website-builder/pages/formParts'
import { Btn, EmptyPage, ErrorNote, Segmented, WorkBar } from '@/components/kit'
import { OtherPages, SIDE } from './PartsList'
import { VenueSetUp } from './VenueSetUp'
import { VenueInBar, useSite, useSiteBar } from './siteBar'
import { isWholeSite, venuePath } from './websiteWords'

const NONE = []

// Each loaded only when opened.
const PageEditor = lazy(() => import('@/components/website-builder/pages/PageEditor'))
const PageList = lazy(() => import('@/components/website-builder/pages/PageLists'))
const Loading = () => <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />

export default function WebsiteBuilder() {
  const api = useApi()
  const navigate = useNavigate()
  const { canManage } = usePermission('website')
  const leave = useLeaveQuestion()
  const [params, setParams] = useSearchParams()
  const { venues, venue, venueId, setVenueId, isLoading: venuesLoading } = useOfficeVenue()
  const several = venues.length > 1

  const asked = params.get('section')
  const away = !asked || isBuilderKey(asked) ? null
    : asked === 'tenant-widget' ? '/website/reservations-widget' : '/website?' + params
  // The section open: the whole website's (tenant-page, tenant-pages,
  // tenant-modals, tenant-p:<id>) or the venue's (the same without tenant-).
  const [active, setActive] = useState(() => (asked && !away ? sectionOf(asked, params.get('page')) : 'tenant-page'))
  const ofSite = isWholeSite(active)

  // Go to the block from the check: the page to open and the block to select,
  // passed down in GoToContext (goTo.js).
  const [target, setTarget] = useState(null)
  const goTo = useMemo(() => ({
    target,
    clear: part => setTarget(t => {
      if (!t) return t
      const n = { ...t, [part]: null }
      return n.page || n.block ? n : null
    }),
  }), [target])

  // A new page's brief for Pepper, asked once its builder opens (ask); the
  // page just made (made: its details open, and it isn't read as gone before
  // the list has it); the new page or pop-up form to open, with Inside filled
  // in (creating).
  const [ask, setAsk] = useState(null)
  const [made, setMade] = useState(null)
  const [creating, setCreating] = useState(null)
  const [listAway, setListAway] = useState(false)
  // Another venue: a new page form asked for the last one isn't opened on this one's list later.
  useEffect(() => { setCreating(null) }, [venueId])

  useEffect(() => {
    if (!asked || away || venuesLoading) return
    const page = params.get('page'), block = params.get('block'), at = params.get('venue')
    const section = sectionOf(asked, page)
    setActive(section)
    setMade(null)
    if (at && venues.some(v => v.id === at)) setVenueId(at)
    setTarget(pageItemId(section) ? (block ? { page: null, block } : null) : (page || block ? { page, block } : null))
    setParams(p => { const n = new URLSearchParams(p); for (const k of ['section', 'venue', 'page', 'block']) n.delete(k); return n }, { replace: true })
  }, [asked, away, venuesLoading, params, venues, setVenueId, setParams])

  // Going back to an earlier version rewrote what is saved: the open section,
  // its page builder and their undo history start afresh from the records read
  // again (refused while anything here isn't saved, so nothing is lost).
  const [fresh, setFresh] = useState(0)
  const { site, dns, error, refetch, isFetching } = useSite()
  const bar = useSiteBar({ site, dns, filled: false, path: ofSite ? '/' : venuePath(venue, several), onRestored: () => setFresh(n => n + 1) })

  // The whole website's pages, which the home page's links are picked from
  // too, and the venue's own: never the last venue's while they load.
  const sitePages = useScopePages(null)
  const venuePages = useScopePages(venueId, { enabled: !ofSite && !!venueId })
  const listRead = ofSite ? sitePages : venuePages
  const read = useQuery({
    queryKey: ['website-config', venueId],
    queryFn: () => api.get('/website/config?venue_id=' + venueId),
    enabled: !!venueId,
  })
  const config = read.data

  if (away) return <Navigate to={away} replace />

  function openNow(key, madeRow = null) {
    setActive(key)
    setMade(madeRow ? { id: madeRow.id, row: madeRow, at: Date.now() } : null)
  }
  const open = key => { if (key !== active) leave(() => openNow(key)) }
  // What the list and the pages' parts use (pages/shell.js).
  const shell = {
    open(key, { guard = true, made: madeRow = null } = {}) {
      if (!guard) openNow(key, madeRow)
      else open(key)
    },
    startNew({ tenant, kind, parentId = null }) {
      leave(() => {
        setCreating({ kind, parent_id: parentId, seq: Date.now() })
        openNow(listKey(tenant, kind))
      })
    },
    creating,
    doneCreating: () => setCreating(null),
    ask,
    setAsk,
    made,
    hideList: setListAway,
    listAway,
  }
  // The header, the opening hours and the widget are on pages of their own.
  function jumpTo(key) {
    if (isBuilderKey(key)) { open(key); return }
    leave(() => navigate(key === 'tenant-widget' ? '/website/reservations-widget' : '/website?' + new URLSearchParams({ section: key })))
  }

  const setUp = !ofSite && venue && config && !config.id
  const failed = error && !site ? { error, refetch, isFetching } : !ofSite && read.error && !config ? read : null
  const pageId = pageItemId(active)
  const scope = ofSite ? null : venueId
  const lists = /^(?:tenant-)?(pages|modals)$/.exec(active)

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
  } else if (!site || (!ofSite && !config)) {
    body = <Loading />
  } else if (setUp) {
    body = <VenueSetUp venue={venue} onMade={() => { if (!several) openNow('tenant-page') }} />
  } else if (pageId) {
    // Keyed per page: a builder for another record is a new builder.
    body = <PageEditor key={(scope || 'tenant') + ':' + pageId} pageId={pageId} venueId={scope} tenantSite={site} venues={venues} />
  } else if (lists) {
    const kind = lists[1] === 'modals' ? 'modal' : 'page'
    body = <PageList key={kind + ':' + (scope || 'tenant')} kind={kind} venueId={scope} venues={venues} />
  } else if (ofSite) {
    body = (
      <PageBuilder
        config={site}
        blocksField="home_blocks"
        saveEndpoint="/website/tenant-site"
        invalidateKey={['tenant-site']}
        showHeaderField="home_show_header"
        showFooterField="home_show_footer"
        tenantSite={site}
        pages={sitePages.data || NONE}
        venues={venues}
        onJumpTo={jumpTo}
      />
    )
  } else {
    body = (
      <PageBuilder
        key={venueId}
        config={config}
        blocksField="page_blocks"
        saveEndpoint={'/website/config?venue_id=' + venueId}
        invalidateKey={['website-config', venueId]}
        tenantSite={site}
        pages={sitePages.data || NONE}
        venues={venues}
        onJumpTo={jumpTo}
      />
    )
  }

  // View on Website: every part here keeps to it by itself (the builder shows
  // the page and its blocks and changes nothing), so what only looks, such as
  // the page as on a phone, works.
  return (
    <GoToContext.Provider value={goTo}>
      <PagesShellContext.Provider value={shell}>
        <div className="h-full flex flex-col overflow-hidden" data-testid="page-builder">
          <WorkBar title="Page builder">
            <p className="flex-1 min-w-0 text-sm text-muted-foreground line-clamp-2">{bar.says}</p>
            {bar.tools}
          </WorkBar>
          {!ofSite && <VenueInBar onPick={() => openNow('page')} />}
          <div className="flex-1 min-h-0 flex">
            <div className={cn(SIDE, 'pt-3', listAway && 'hidden')} data-testid="website-pages">
              {/* With one venue its own pages open only from a link: then too there is a way back. */}
              {(several || !ofSite) && (
                <Segmented value={ofSite ? 'site' : 'venue'} label="Whose pages" className="w-full office:flex-col mb-1"
                  options={[{ value: 'site', label: 'The whole website', testid: 'pages-of-site' }, { value: 'venue', label: venue?.name || 'This venue', testid: 'pages-of-venue' }]}
                  onChange={v => open(v === 'site' ? 'tenant-page' : 'page')} />
              )}
              <PagesRail tenant={ofSite} pages={listRead.data} active={active} canManage={canManage}
                error={listRead.error} retrying={listRead.isFetching} onRetry={() => listRead.refetch()}
                setUp={ofSite || !!config?.id} onSelect={({ key }) => open(key)} onNew={kind => shell.startNew({ tenant: ofSite, kind })} />
              <OtherPages builder />
            </div>
            <div key={fresh} className="flex-1 min-w-0 overflow-y-auto px-4 sm:px-6">
              <div className="pt-3 pb-10">
                <Suspense fallback={<Loading />}>{body}</Suspense>
              </div>
            </div>
          </div>
          {bar.windows}
        </div>
      </PagesShellContext.Provider>
    </GoToContext.Provider>
  )
}
