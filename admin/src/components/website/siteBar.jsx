// What the Website page and the Page builder open with: the site's address,
// whether guests can see it and what waits to be published (`says`), the way
// to the site and its preview, and Publish (`tools`), with the windows they
// open (`windows`). Preview and Publish are for Manage on Website only.

import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { usePageVenue } from '@/components/layout/venue'
import { ViewOnly, btnCls } from '@/components/kit'
import { isBuilderKey } from '@/components/website-builder/pages/shell'
import { PreviewButton, PreviewWindow, PublishButton, PublishWindow, usePublishStatus } from './publish'
import { issuePlace, siteHost, siteSentence } from './websiteWords'

const NONE = []

/** While it is on screen the bar at the top offers the venues; without it the bar says Every venue. */
export function VenueInBar({ onPick }) {
  usePageVenue(NONE, { onPick })
  return null
}

/** The site's record (GET /website/tenant-site) and how its own web address stands (dns-setup, only while it has one). */
export function useSite() {
  const api = useApi()
  const q = useQuery({ queryKey: ['tenant-site'], queryFn: () => api.get('/website/tenant-site') })
  const { data: dns } = useQuery({
    queryKey: ['tenant-dns-setup'],
    queryFn: () => api.get('/website/tenant-site/dns-setup'),
    enabled: !!q.data?.custom_domain && !!q.data.custom_domain_verified,
  })
  return { site: q.data, dns, error: q.error, refetch: q.refetch, isFetching: q.isFetching }
}

/**
 *   path        the page on the site that See the website and the preview open ('/', '/locations/ware')
 *   filled      whether Publish is the screen's filled button when something waits (else outlined: a Save is the main one)
 *   onRestored  after a roll back rewrote what is being worked on
 */
export function useSiteBar({ site, dns, path = '/', filled = true, onRestored }) {
  const perm = usePermission('website')
  const navigate = useNavigate()
  const leave = useLeaveQuestion()
  const [open, setOpen] = useState(null)   // null | 'publish' | 'preview'
  const { data: status } = usePublishStatus()
  const host = siteHost(site, dns)
  const seen = !!host && !!site?.is_published && !!status && !status.never_published
  const says = useMemo(() => siteSentence({ site, status, dns }), [site, status, dns])

  // A problem the check found: its page in the page builder with its block
  // selected, or the part of the Website page it is in.
  function goToIssue(issue) {
    const to = issuePlace(issue)
    const q = new URLSearchParams({ section: to.section })
    for (const k of ['venue', 'page', 'block']) if (to[k]) q.set(k, to[k])
    leave(() => { setOpen(null); navigate((isBuilderKey(to.section) ? '/website/builder?' : '/website?') + q) })
  }

  return {
    says,
    host,
    tools: (
      <>
        <ViewOnly perm={perm} />
        {seen && (
          <a href={'https://' + host + path} target="_blank" rel="noopener" className={btnCls('plain')} data-testid="see-website">
            See the website <ExternalLink className="w-4 h-4" />
          </a>
        )}
        {perm.canManage && site?.id && <PreviewButton onClick={() => setOpen('preview')} />}
        {perm.canManage && site?.id && <PublishButton status={status} filled={filled} onClick={() => setOpen('publish')} />}
      </>
    ),
    windows: perm.canManage && site?.id ? (
      <>
        {open === 'publish' && <PublishWindow site={site} dns={dns} onClose={() => setOpen(null)} onGoTo={goToIssue} onRestored={onRestored} />}
        {open === 'preview' && <PreviewWindow site={site} path={path} onClose={() => setOpen(null)} />}
      </>
    ) : null,
  }
}
