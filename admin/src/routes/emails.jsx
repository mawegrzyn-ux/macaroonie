// admin/src/routes/emails.jsx: the Emails area's pages (docs/PARALLEL_WORK.md 3.4).
// main.jsx gathers every file in this folder and puts each route under its
// shell: 'office' (AppShell), 'mobile' (MobileShell, /mobile), 'installer'
// (InstallerShell, /install) or 'bare' (no shell). Paths are relative to the
// shell's own path, as they were in main.jsx.

import EmailTemplates from '@/pages/EmailTemplates'
import EmailMonitoring from '@/pages/EmailMonitoring'

export const routes = [
  { path: 'email-templates', shell: 'office', element: <EmailTemplates /> },
  { path: 'email-monitoring', shell: 'office', element: <EmailMonitoring /> },
]
