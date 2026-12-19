// admin/src/routes/testing.jsx: the Testing area's pages (docs/TESTING.md
// Part 2). main.jsx gathers every file in this folder. The Testing page is
// for platform admins: its link is in the sidebar's platform list
// (AppShell's PLATFORM_NAV), never in a group's menu. Each level of the
// Tests tab has its own address; the file's path follows its suite.

import { lazy, Suspense } from 'react'

// Loaded on demand, kept out of the main bundle (rule 24).
const Testing = lazy(() => import('@/pages/Testing'))
// Its own stand-in while it loads: routes/lib/ belongs to the reports area.
const Loading = () => <div className="p-6 text-sm text-muted-foreground">Loading...</div>
const page = <Suspense fallback={<Loading />}><Testing /></Suspense>

export const routes = [
  { path: 'testing', shell: 'office', element: page },
  { path: 'testing/tests', shell: 'office', element: page },
  { path: 'testing/tests/:suite', shell: 'office', element: page },
  { path: 'testing/tests/:suite/*', shell: 'office', element: page },
]
