// admin/src/routes/forecast.jsx: the forecast area's pages (docs/PARALLEL_WORK.md 3.4).
// main.jsx gathers every file in this folder and puts each route under its
// shell: 'office' (AppShell), 'mobile' (MobileShell, /mobile), 'installer'
// (InstallerShell, /install) or 'bare' (no shell). Paths are relative to the
// shell's own path, as they were in main.jsx.

import { lazy, Suspense } from 'react'
import { LoadingPage } from './lib/LoadingPage'

// The Forecast page (docs/FORECAST.md 8.2, step F2): loaded on demand, kept
// out of the main bundle (rule 24).
const Forecast = lazy(() => import('@/pages/Forecast'))

export const routes = [
  { path: 'forecast', shell: 'office', element: <Suspense fallback={<LoadingPage />}><Forecast /></Suspense> },
]
