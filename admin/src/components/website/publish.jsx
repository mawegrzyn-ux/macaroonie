// Publishing the website: whether the live site has what was saved, and the
// two buttons the page opens with, Preview and Publish (siteBar.jsx). Their
// windows load when opened: publishWindow.jsx and previewWindow.jsx.

import { lazy, Suspense, useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { Btn } from '@/components/kit'
import { waitingCount } from './websiteWords'

const PublishWindowBody = lazy(() => import('./publishWindow'))
const PreviewWindowBody = lazy(() => import('./previewWindow'))

/**
 * Whether the live site matches what was saved (GET
 * /website/tenant-site/publish-status). Refreshes shortly after any save in
 * the app, every 30 s, and on focus.
 */
export function usePublishStatus() {
  const api = useApi()
  const qc = useQueryClient()
  const q = useQuery({
    queryKey: ['publish-status'],
    queryFn: () => api.get('/website/tenant-site/publish-status'),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  })
  useEffect(() => {
    let t
    const unsub = qc.getMutationCache().subscribe(e => {
      if (e?.type === 'updated' && e.action?.type === 'success') {
        clearTimeout(t)
        t = setTimeout(() => qc.invalidateQueries({ queryKey: ['publish-status'] }), 600)
      }
    })
    return () => { clearTimeout(t); unsub() }
  }, [qc])
  return q
}

/** The preview: the site as it was last saved, at its own address, with a password if it has one. */
export function PreviewButton({ onClick }) {
  return <Btn onClick={onClick} data-testid="staging-button" title="See it before it is live" aria-label="Preview: see it before it is live">Preview</Btn>
}

/**
 * Publish opens the window; nothing goes live from here. The filled button
 * while something waits to go live, unless the screen has a Save of its own
 * (filled false): then it is the step after it.
 */
export function PublishButton({ status, filled, onClick }) {
  const n = waitingCount(status)
  const waits = !status || status.never_published || n > 0
  return (
    <Btn kind={!waits ? 'plain' : filled ? 'main' : 'next'} onClick={onClick} data-testid="publish-button"
      aria-label={n ? 'Publish ' + n + (n === 1 ? ' change' : ' changes') : 'Publish'}>
      Publish
    </Btn>
  )
}

export const PublishWindow = props => <Suspense fallback={null}><PublishWindowBody {...props} /></Suspense>
export const PreviewWindow = props => <Suspense fallback={null}><PreviewWindowBody {...props} /></Suspense>
