// src/pages/Dashboards.jsx
//
// Dashboards (/dashboards, `custom_dashboard` core module, migration 152):
// blank dashboards per venue that start empty and take any widget, H&S,
// menus, cash or rota, mixed on one page. Same DashboardPage engine as the
// H&S, Cash and Rota dashboards, pointed at /api/custom-dashboards
// (hs_dashboards rows with kind = 'custom'). Each widget still needs view on
// its own module (components/dashboards/widgetTypes.jsx).

import { LayoutTemplate } from 'lucide-react'
import { inRole } from '@/components/InRole'
import { DashboardPage } from '@/pages/HSDashboard'

export const CUSTOM_DASHBOARD_CONFIG = {
  apiBase:      '/custom-dashboards',
  keyPrefix:    'custom',
  moduleKey:    'custom_dashboard',
  title:        'Dashboards',
  says:         'Screens of your own, with anything on them.',
  icon:         LayoutTemplate,
  primaryGroup: null,
  defaultNav:   'day',
  emptyText:    'A dashboard starts empty and takes cards from any area: checks, cash, the rota, reports.',
}

export default inRole('custom_dashboard', CUSTOM_DASHBOARD_CONFIG.title, () => <DashboardPage config={CUSTOM_DASHBOARD_CONFIG} />)
