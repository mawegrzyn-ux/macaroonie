// admin/src/routes/texts.jsx: the Texts area's page (main.jsx gathers this folder).

import { lazy, Suspense } from 'react'

const Texts = lazy(() => import('@/pages/Texts'))

export const routes = [
  { path: 'texts', shell: 'office', element: <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading...</div>}><Texts /></Suspense> },
]
