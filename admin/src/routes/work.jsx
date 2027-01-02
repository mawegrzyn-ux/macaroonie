// admin/src/routes/work.jsx: the How we work area's pages (docs/PARALLEL_WORK.md
// 3.4), the office's and the phone's, each its own chunk, loaded when it opens.

import { lazy, Suspense } from 'react'
import { LoadingPage } from './lib/LoadingPage'
const HowWeWork = lazy(() => import('@/pages/HowWeWork'))
const MobileHowWeWork = lazy(() => import('@/pages/mobile/MobileHowWeWork'))

export const routes = [
  { path: 'how-we-work', shell: 'office', element: <Suspense fallback={<LoadingPage />}><HowWeWork /></Suspense> },
  { path: 'how-we-work', shell: 'mobile', element: <Suspense fallback={<LoadingPage />}><MobileHowWeWork /></Suspense> },
]
