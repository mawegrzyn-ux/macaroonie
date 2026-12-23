// admin/src/routes/kiosk.jsx: the Kiosk area's pages (docs/PARALLEL_WORK.md 3.4).
// main.jsx gathers every file in this folder and puts each route under its
// shell: 'office' (AppShell), 'mobile' (MobileShell, /mobile), 'installer'
// (InstallerShell, /install) or 'bare' (no shell). Paths are relative to the
// shell's own path, as they were in main.jsx.

import { lazy, Suspense } from 'react'
import KioskAnalytics from '@/pages/KioskAnalytics'
import { LoadingPage } from './lib/LoadingPage'
// Its own chunk, loaded when it opens: the main bundle stays under the service
// worker's precache limit (vite.config.js maximumFileSizeToCacheInBytes).
const KioskDesigner = lazy(() => import('@/pages/KioskDesigner'))

export const routes = [
  { path: 'pos/kiosk-analytics', shell: 'office', element: <KioskAnalytics /> },
  { path: 'pos/kiosk-designs/:id', shell: 'office', element: <Suspense fallback={<LoadingPage />}><KioskDesigner /></Suspense> },
]
