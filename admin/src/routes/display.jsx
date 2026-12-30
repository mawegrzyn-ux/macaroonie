// admin/src/routes/display.jsx: the Customer displays area's pages (docs/PARALLEL_WORK.md
// 3.4). Its two lists are parts of Store tech (pages/PosSetup.jsx TABS); this is the
// designer, its own chunk, loaded when it opens.

import { lazy, Suspense } from 'react'
import { LoadingPage } from './lib/LoadingPage'
const DisplayDesigner = lazy(() => import('@/pages/DisplayDesigner'))

export const routes = [
  { path: 'pos/display-designs/:id', shell: 'office', element: <Suspense fallback={<LoadingPage />}><DisplayDesigner /></Suspense> },
]
