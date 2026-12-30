// admin/src/routes/screens.jsx: the Signage screens area's pages (docs/PARALLEL_WORK.md 3.4).
// main.jsx gathers every file in this folder and puts each route under its
// shell: 'office' (AppShell), 'mobile' (MobileShell, /mobile), 'installer'
// (InstallerShell, /install) or 'bare' (no shell). Paths are relative to the
// shell's own path, as they were in main.jsx.

import { lazy, Suspense } from 'react'
import Screens from '@/pages/Screens'
import { LoadingPage } from './lib/LoadingPage'
// Its own chunk, loaded when it opens: the main bundle stays under the service
// worker's precache limit (vite.config.js maximumFileSizeToCacheInBytes).
const ScreenDesigner = lazy(() => import('@/pages/ScreenDesigner'))

export const routes = [
  { path: 'screens', shell: 'office', element: <Screens page="screens" /> },
  { path: 'screens/boards', shell: 'office', element: <Screens page="boards" /> },
  { path: 'screens/playlists', shell: 'office', element: <Screens page="playlists" /> },
  { path: 'screens/walls', shell: 'office', element: <Screens page="walls" /> },
  { path: 'screens/boards/:id', shell: 'office', element: <Suspense fallback={<LoadingPage />}><ScreenDesigner /></Suspense> },
]
