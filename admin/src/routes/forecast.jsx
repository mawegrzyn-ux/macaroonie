// admin/src/routes/forecast.jsx: the forecast area's pages (docs/PARALLEL_WORK.md 3.4).
// main.jsx gathers every file in this folder and puts each route under its
// shell: 'office' (AppShell), 'mobile' (MobileShell, /mobile), 'installer'
// (InstallerShell, /install) or 'bare' (no shell). Paths are relative to the
// shell's own path, as they were in main.jsx.

import { lazy, Suspense } from 'react'

// The Forecast page (docs/FORECAST.md 8.2, step F2): loaded on demand, kept
// out of the main bundle (rule 24).
const Forecast = lazy(() => import('@/pages/Forecast'))
// Its own stand-in while it loads: routes/lib/ belongs to the reports area.
const Loading = () => <div className="p-6 text-sm text-muted-foreground">Loading...</div>

export const routes = [
  { path: 'forecast', shell: 'office', element: <Suspense fallback={<Loading />}><Forecast /></Suspense> },
]
