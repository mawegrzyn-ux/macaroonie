// src/pages/Website.jsx
//
// Two pages of the menu, one component (admin/src/routes/website.jsx gives the
// two their own keys, so nothing one has open carries over to the other):
//   /website           the website's parts: components/website/settings.jsx
//   /website/builder   its pages, made of blocks: components/website/builder.jsx
// Each loads when it is first opened, so the page builder isn't in the
// office's main bundle.

import { lazy, Suspense } from 'react'
import { Loader2 } from 'lucide-react'
import { inRole } from '@/components/InRole'
import { PageHeader, WorkBar } from '@/components/kit'

const Settings = inRole('website', 'Website', lazy(() => import('@/components/website/settings')))
const Builder = inRole('website', 'Page builder', lazy(() => import('@/components/website/builder')))

export default function Website({ builder = false }) {
  const Page = builder ? Builder : Settings
  return (
    <Suspense fallback={
      <>
        {builder ? <WorkBar title="Page builder" /> : <PageHeader title="Website" />}
        <div className="px-4 sm:px-6 pt-3"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" /></div>
      </>
    }>
      <Page />
    </Suspense>
  )
}
