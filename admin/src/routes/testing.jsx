// admin/src/routes/testing.jsx: the Testing area's pages (docs/TESTING.md
// Part 2). main.jsx gathers every file in this folder. The Testing page is
// for platform admins: its link is in the sidebar's platform list
// (AppShell's PLATFORM_NAV), never in a group's menu. Each tab has its own
// address (/testing alone is Tools), a run has its page under Runs, and each
// level of the Tests tab has its own; the file's path follows its suite.
// Each manual check has its own address under Manual checks.

import { lazy, Suspense } from 'react'

// Loaded on demand, kept out of the main bundle (rule 24).
const Testing = lazy(() => import('@/pages/Testing'))
// Its own stand-in while it loads: routes/lib/ belongs to the reports area.
const Loading = () => <div className="p-6 text-sm text-muted-foreground">Loading...</div>
const page = <Suspense fallback={<Loading />}><Testing /></Suspense>

export const routes = [
  { path: 'testing', shell: 'office', element: page },
  { path: 'testing/tools', shell: 'office', element: page },
  { path: 'testing/runs', shell: 'office', element: page },
  { path: 'testing/runs/:id', shell: 'office', element: page },
  { path: 'testing/settings', shell: 'office', element: page },
  { path: 'testing/trends', shell: 'office', element: page },
  { path: 'testing/estimates', shell: 'office', element: page },
  { path: 'testing/tests', shell: 'office', element: page },
  { path: 'testing/tests/:suite', shell: 'office', element: page },
  { path: 'testing/tests/:suite/*', shell: 'office', element: page },
  { path: 'testing/manual', shell: 'office', element: page },
  { path: 'testing/manual/:check', shell: 'office', element: page },
]
