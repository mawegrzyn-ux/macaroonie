// admin/src/routes/loyalty.jsx: the Loyalty area's pages (docs/PARALLEL_WORK.md 3.4).
// main.jsx gathers every file in this folder and puts each route under its
// shell: 'office' (AppShell), 'mobile' (MobileShell, /mobile), 'installer'
// (InstallerShell, /install) or 'bare' (no shell). Paths are relative to the
// shell's own path, as they were in main.jsx.

import { lazy, Suspense } from 'react'
import { LoadingPage } from './lib/LoadingPage'
// Its own chunk, loaded when it opens: the main bundle stays under the service
// worker's precache limit (vite.config.js maximumFileSizeToCacheInBytes).
const Loyalty = lazy(() => import('@/pages/Loyalty'))

export const routes = [
  { path: 'loyalty', shell: 'office', element: <Suspense fallback={<LoadingPage />}><Loyalty /></Suspense> },
]
