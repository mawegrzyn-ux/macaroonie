// src/pages/RotaDashboard.jsx
//
// Rota Dashboard (/rota-dashboard, `rota_dashboard` module). Same
// DashboardPage engine as the H&S and Cash dashboards, pointed at
// /api/rota-dashboards (hs_dashboards rows with kind = 'rota', migration
// 106). Rota widgets (components/staff/rotaWidgets.jsx) read the week and a
// selected day (tap a day heading on the rota grid widget); since migration
// 152 the dashboard can hold any other widget too.

import { CalendarDays } from 'lucide-react'
import { inRole } from '@/components/InRole'
import { DashboardPage } from '@/pages/HSDashboard'

export const ROTA_DASHBOARD_CONFIG = {
  apiBase:      '/rota-dashboards',
  keyPrefix:    'rota',
  moduleKey:    'rota_dashboard',
  title:        'Rota dashboard',
  says:         'Who is on, pay and tips on one screen.',
  icon:         CalendarDays,
  primaryGroup: 'rota',
  defaultNav:   'week',
  emptyText:    'Put the week\'s rota, who is on, pay and tips on one screen.',
}

export default inRole('rota_dashboard', ROTA_DASHBOARD_CONFIG.title, () => <DashboardPage config={ROTA_DASHBOARD_CONFIG} />)
