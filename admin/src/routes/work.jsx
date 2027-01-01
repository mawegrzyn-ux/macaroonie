// admin/src/routes/work.jsx: the How we work area's page (docs/PARALLEL_WORK.md
// 3.4), its own chunk, loaded when it opens.

import { lazy, Suspense } from 'react'
import { LoadingPage } from './lib/LoadingPage'
const HowWeWork = lazy(() => import('@/pages/HowWeWork'))

export const routes = [
  { path: 'how-we-work', shell: 'office', element: <Suspense fallback={<LoadingPage />}><HowWeWork /></Suspense> },
]
