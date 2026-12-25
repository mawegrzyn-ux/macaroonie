// admin/src/routes/scene.jsx: the restaurant scene area's pages
// (docs/PARALLEL_WORK.md 3.4, docs/RESTAURANT_SCENE.md). main.jsx gathers
// every file in this folder. A prototype: no menu link yet, so no record in
// shared/nav; it opens by its address.

import { lazy, Suspense } from 'react'
import { LoadingPage } from './lib/LoadingPage'

const LiveRestaurant = lazy(() => import('@/pages/LiveRestaurant'))

export const routes = [
  { path: 'live-restaurant', shell: 'office', element: <Suspense fallback={<LoadingPage />}><LiveRestaurant /></Suspense> },
]
