// admin/src/routes/testing.jsx: the Testing area's pages (docs/TESTING.md
// Part 2). main.jsx gathers every file in this folder. The Testing page is
// for platform admins: its link is in the sidebar's platform list
// (AppShell's PLATFORM_NAV), never in a group's menu. Each level of the
// Tests tab has its own address; the file's path follows its suite.

import React from 'react'
import { LoadingPage } from './lib/LoadingPage'

const Testing = React.lazy(() => import('@/pages/Testing'))
const page = <React.Suspense fallback={<LoadingPage />}><Testing /></React.Suspense>

export const routes = [
  { path: 'testing', shell: 'office', element: page },
  { path: 'testing/tests', shell: 'office', element: page },
  { path: 'testing/tests/:suite', shell: 'office', element: page },
  { path: 'testing/tests/:suite/*', shell: 'office', element: page },
]
