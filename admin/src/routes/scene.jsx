// admin/src/routes/scene.jsx: the restaurant scene area's pages
// (docs/PARALLEL_WORK.md 3.4, docs/RESTAURANT_SCENE.md). main.jsx gathers
// every file in this folder. Its menu record is in shared/nav/scene.js.

import { lazy, Suspense } from 'react'
import { LoadingPage } from './lib/LoadingPage'

const LiveRestaurant = lazy(() => import('@/pages/LiveRestaurant'))
const StoreDesigner = lazy(() => import('@/pages/StoreDesigner'))

export const routes = [
  { path: 'live-restaurant', shell: 'office', element: <Suspense fallback={<LoadingPage />}><LiveRestaurant /></Suspense> },
  // The store designer, opened from the Live restaurant page.
  { path: 'live-restaurant/designer', shell: 'office', element: <Suspense fallback={<LoadingPage />}><StoreDesigner /></Suspense> },
]
