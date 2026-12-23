// src/pages/CashDashboard.jsx
//
// Cash Recon Dashboard (/cash-dashboard). Named dashboards per venue, each
// a layout of widgets: days of the week, day and week balances, the editable
// reconciliation grid, wages paid, petty cash, and (since migration 152)
// any other widget too, H&S, menus or rota.
//
// Runs on the same DashboardPage engine as the H&S Dashboard (tabs, edit
// layout, row-spanning grid, full screen), pointed at /api/cash-dashboards
// (hs_dashboards rows with kind = 'cash', migration 101). Cash widgets read
// the week and a selected day from the shared navigator, which the day
// tiles widget sets; see components/cashRecon/widgets.jsx.

import { Wallet } from 'lucide-react'
import { inRole } from '@/components/InRole'
import { DashboardPage } from '@/pages/HSDashboard'

export const CASH_DASHBOARD_CONFIG = {
  apiBase:      '/cash-dashboards',
  keyPrefix:    'cash',
  moduleKey:    'cash_dashboard',
  title:        'Cash dashboard',
  says:         'The week\'s money on one screen.',
  icon:         Wallet,
  primaryGroup: 'cash',
  defaultNav:   'week',
  emptyText:    'Put the week, the balances, wages paid and petty cash on one screen.',
}

export default inRole('cash_dashboard', CASH_DASHBOARD_CONFIG.title, () => <DashboardPage config={CASH_DASHBOARD_CONFIG} />)
