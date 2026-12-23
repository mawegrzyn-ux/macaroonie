// admin/src/routes/till.jsx: the Till (Store tech) area's pages (docs/PARALLEL_WORK.md 3.4).
// main.jsx gathers every file in this folder and puts each route under its
// shell: 'office' (AppShell), 'mobile' (MobileShell, /mobile), 'installer'
// (InstallerShell, /install) or 'bare' (no shell). Paths are relative to the
// shell's own path, as they were in main.jsx.

import InstallerHome from '@/pages/installer/InstallerHome'
import InstallerLink from '@/pages/installer/InstallerLink'
import InstallerAdd from '@/pages/installer/InstallerAdd'
import InstallerDevice from '@/pages/installer/InstallerDevice'
import PosSetup from '@/pages/PosSetup'
import PosFloor from '@/pages/PosFloor'
import PosReports from '@/pages/PosReports'
import OrderFlowDesigner from '@/pages/OrderFlowDesigner'
import { lazy, Suspense } from 'react'
import { LoadingPage } from './lib/LoadingPage'
// Its own chunk, loaded when it opens: the main bundle stays under the service
// worker's precache limit (vite.config.js maximumFileSizeToCacheInBytes).
const TillLayoutDesigner = lazy(() => import('@/pages/TillLayoutDesigner'))

// Remote access (Store tech): its own chunks, like Help and Docs.
const Loading = () => <div className="p-6 text-sm text-muted-foreground">Loading...</div>
const RemoteAccess = lazy(() => import('@/pages/RemoteAccess'))
const RemoteViewer = lazy(() => import('@/pages/RemoteViewer'))

export const routes = [
  { index: true, shell: 'installer', element: <InstallerHome /> },
  { path: 'link', shell: 'installer', element: <InstallerLink /> },
  { path: 'link/:code', shell: 'installer', element: <InstallerLink /> },
  { path: 'add', shell: 'installer', element: <InstallerAdd /> },
  { path: 'device/:kind/:id', shell: 'installer', element: <InstallerDevice /> },
  { path: 'pos', shell: 'office', element: <PosSetup /> },
  { path: 'pos/:tab', shell: 'office', element: <PosSetup /> },
  { path: 'pos/floor', shell: 'office', element: <PosFloor /> },
  { path: 'pos/reports', shell: 'office', element: <PosReports /> },
  { path: 'pos/layouts/:id', shell: 'office', element: <Suspense fallback={<LoadingPage />}><TillLayoutDesigner /></Suspense> },
  { path: 'pos/flows/:id', shell: 'office', element: <OrderFlowDesigner /> },
  { path: 'pos/remote', shell: 'office', element: <Suspense fallback={<Loading />}><RemoteAccess /></Suspense> },
  { path: 'pos/remote/:id', shell: 'office', element: <Suspense fallback={<Loading />}><RemoteViewer /></Suspense> },
]
