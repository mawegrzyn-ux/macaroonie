// src/pages/Testing.jsx
//
// The Testing page, platform admins only (docs/TESTING.md Part 2). Seven tabs,
// each with its own address:
//
//   /testing, /testing/tools      Tools: each tool that tests Macaroonie on
//                                 GitHub, its state on main and latest run
//   /testing/runs                 Runs: every run recorded from GitHub, with
//                                 the filters in the query
//   /testing/runs/:id             one run: jobs, steps, log tail, results
//   /testing/tests...             Tests: every test and check in the code (C1)
//   /testing/manual, /testing/manual/:check
//                                 Manual checks: the checks done by hand, their
//                                 runs and evidence, Record a run (C3)
//   /testing/trends?days=         Trends: pass rates, time, CI's slowest part and
//                                 the simulator's p95 over 7, 30 or 90 days (wave 2)
//   /testing/estimates?days=&area= Estimates: each piece of work, thought and
//                                 taken, by week and area
//   /testing/settings             Settings: the read-only GitHub key, what is mailed
//
// Runs are read from GitHub by the test-runs job (api/src/jobs/test-runs.js)
// with the key saved on Settings; nothing here starts a run (wave 1).
// API: /api/platform/testing (api/src/routes/testing.js).

import { Link, useLocation } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import ToolsTab from '@/components/testing/ToolsTab'
import RunsTab from '@/components/testing/RunsTab'
import RunView from '@/components/testing/RunView'
import TestsTab from '@/components/testing/TestsTab'
import TrendsTab from '@/components/testing/TrendsTab'
import EstimatesTab from '@/components/testing/EstimatesTab'
import ManualTab from '@/components/testing/ManualTab'
import SettingsTab from '@/components/testing/SettingsTab'

const TABS = [
  { id: 'tools', label: 'Tools', to: '/testing/tools' },
  { id: 'runs', label: 'Runs', to: '/testing/runs' },
  { id: 'tests', label: 'Tests', to: '/testing/tests' },
  { id: 'manual', label: 'Manual checks', to: '/testing/manual' },
  { id: 'trends', label: 'Trends', to: '/testing/trends' },
  { id: 'estimates', label: 'Estimates', to: '/testing/estimates' },
  { id: 'settings', label: 'Settings', to: '/testing/settings' },
]

/** The tab and view an address shows: /testing alone is Tools. */
function viewOf(pathname) {
  const parts = pathname.replace(/\/+$/, '').split('/').slice(2)
  const tab = TABS.some(t => t.id === parts[0]) ? parts[0] : 'tools'
  return { tab, run: tab === 'runs' && parts.length > 1 }
}

export default function Testing() {
  const api = useApi()
  const { pathname } = useLocation()
  const { data: me, isLoading: meLoading } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 120_000 })
  const isPlatformAdmin = !!me?.is_platform_admin
  const { tab, run } = viewOf(pathname)

  if (meLoading) return <div className="flex justify-center items-center h-full"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
  if (!isPlatformAdmin) {
    return (
      <div className="flex items-center justify-center h-full text-sm text-muted-foreground">
        Platform admin access required.
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex items-center justify-between px-6 h-14 border-b shrink-0 bg-background">
        <div className="min-w-0">
          <h1 className="font-semibold">Testing</h1>
          <p className="text-xs text-muted-foreground truncate">The tools that test Macaroonie on GitHub, their runs, every test and check in the code, the checks done by hand, and how long work took against its estimate</p>
        </div>
      </div>
      <div className="flex gap-1 px-6 border-b shrink-0 bg-background overflow-x-auto" role="tablist" data-testid="testing-tabs">
        {TABS.map(t => (
          <Link key={t.id} to={t.to} role="tab" aria-selected={tab === t.id} data-testid={'testing-tab-' + t.id}
            className={cn('h-12 px-4 inline-flex items-center text-sm font-medium border-b-2 touch-manipulation whitespace-nowrap',
              tab === t.id ? 'border-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
            {t.label}
          </Link>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto bg-page">
        <div className="max-w-5xl mx-auto p-6">
          {tab === 'tools' ? <ToolsTab />
            : tab === 'runs' ? (run ? <RunView /> : <RunsTab />)
            : tab === 'settings' ? <SettingsTab />
            : tab === 'trends' ? <TrendsTab />
            : tab === 'estimates' ? <EstimatesTab />
            : tab === 'manual' ? <ManualTab />
            : <TestsTab />}
        </div>
      </div>
    </div>
  )
}
