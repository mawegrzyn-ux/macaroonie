// admin/src/routes/emails.jsx: the Emails area's pages (docs/PARALLEL_WORK.md 3.4).
// main.jsx gathers every file in this folder and puts each route under its
// shell: 'office' (AppShell), 'mobile' (MobileShell, /mobile), 'installer'
// (InstallerShell, /install) or 'bare' (no shell). Paths are relative to the
// shell's own path, as they were in main.jsx.

import { lazy, Suspense } from 'react'
import EmailMonitoring from '@/pages/EmailMonitoring'

// The designer (TipTap, @dnd-kit, the website builder's pickers) loads as its
// own chunk, out of the main bundle.
const EmailTemplates = lazy(() => import('@/pages/EmailTemplates'))
const Loading = () => <div className="p-6 text-sm text-muted-foreground">Loading...</div>

export const routes = [
  { path: 'email-templates', shell: 'office', element: <Suspense fallback={<Loading />}><EmailTemplates /></Suspense> },
  { path: 'email-monitoring', shell: 'office', element: <EmailMonitoring /> },
]
