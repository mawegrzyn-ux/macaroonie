// admin/src/routes/stock.jsx: the Stock area's pages (docs/PARALLEL_WORK.md 3.4).
// main.jsx gathers every file in this folder and puts each route under its
// shell: 'office' (AppShell), 'mobile' (MobileShell, /mobile), 'installer'
// (InstallerShell, /install) or 'bare' (no shell). Paths are relative to the
// shell's own path, as they were in main.jsx.

import { lazy, Suspense } from 'react'

// Stock (inventory phase 4a): loaded on demand, kept out of the main bundle.
const Stock = lazy(() => import('@/pages/Stock'))
// Counting on the phone, on demand too.
const MobileStockCount = lazy(() => import('@/pages/mobile/MobileStockCount'))
// Logging waste on the phone (phase 4b), on demand too.
const MobileStockWaste = lazy(() => import('@/pages/mobile/MobileStockWaste'))
const MobileStockTransfers = lazy(() => import('@/pages/mobile/MobileStockTransfers'))
// The central kitchen's list on the phone (inventory.central-kitchen).
const MobileStockKitchen = lazy(() => import('@/pages/mobile/MobileStockKitchen'))
const Loading = () => <div className="p-6 text-sm text-muted-foreground">Loading...</div>

export const routes = [
  { path: 'stock', shell: 'office', element: <Suspense fallback={<Loading />}><Stock /></Suspense> },
  { path: 'stock-count', shell: 'mobile', element: <Suspense fallback={<Loading />}><MobileStockCount /></Suspense> },
  { path: 'stock-waste', shell: 'mobile', element: <Suspense fallback={<Loading />}><MobileStockWaste /></Suspense> },
  { path: 'stock-transfers', shell: 'mobile', element: <Suspense fallback={<Loading />}><MobileStockTransfers /></Suspense> },
  { path: 'stock-kitchen', shell: 'mobile', element: <Suspense fallback={<Loading />}><MobileStockKitchen /></Suspense> },
]
