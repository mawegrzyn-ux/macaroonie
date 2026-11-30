// admin/src/routes/vouchers.jsx: the Vouchers area's pages (docs/PARALLEL_WORK.md 3.4).
// main.jsx gathers every file in this folder and puts each route under its
// shell: 'office' (AppShell), 'mobile' (MobileShell, /mobile), 'installer'
// (InstallerShell, /install) or 'bare' (no shell). Paths are relative to the
// shell's own path.

import { lazy, Suspense } from 'react'

// Gift vouchers (step V1): loaded on demand, kept out of the main bundle.
const Vouchers = lazy(() => import('@/pages/Vouchers'))
const Loading = () => <div className="p-6 text-sm text-muted-foreground">Loading...</div>

export const routes = [
  { path: 'vouchers', shell: 'office', element: <Suspense fallback={<Loading />}><Vouchers /></Suspense> },
]
