// admin/src/routes/kitchen.jsx: the Kitchen area's pages (docs/PARALLEL_WORK.md 3.4).
// main.jsx gathers every file in this folder and puts each route under its
// shell: 'office' (AppShell), 'mobile' (MobileShell, /mobile), 'installer'
// (InstallerShell, /install) or 'bare' (no shell). Paths are relative to the
// shell's own path, as they were in main.jsx.
//
// Kitchen screens (/pos/kitchen) and the flow designer are Store tech tabs
// (pages/PosSetup.jsx, till). The kitchen screen designer is opened from the
// Screen designs card there, so it has no menu record (as the kiosk designer).

import { lazy, Suspense } from 'react'

// The designer and its preview load as their own chunk, out of the main bundle.
const KitchenDesigner = lazy(() => import('@/pages/KitchenDesigner'))
const Loading = () => <div className="p-6 text-sm text-muted-foreground">Loading...</div>

export const routes = [
  { path: 'pos/kitchen-designs/:id', shell: 'office', element: <Suspense fallback={<Loading />}><KitchenDesigner /></Suspense> },
]
