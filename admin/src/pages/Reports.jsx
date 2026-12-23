// src/pages/Reports.jsx
//
// Reports (/reports): every report the person can open. Somebody comes here
// to open one they know, or to find one by what they want to know. So: a box
// that takes their own words (findReports() in reportWords.js), their starred
// reports, their own and the team's, then the ones that come with Macaroonie
// as the parts of the business they are about. A part opens as a list of its
// reports (?area=till) and the words typed are in the address too (?q=), so
// Back from a report comes back to the same list; the report's own Back does
// the same (the row's link state).
//
// A report opens in the viewer (/reports/:id); New report (with Use on
// Reports) opens the builder (/reports/new). A starter the person's role
// can't run (it reports on an area they have no access to) is listed with
// what it needs, so they know it exists.

import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  BadgePercent, BarChart3, CalendarDays, CalendarRange, ChefHat, ChevronLeft, ChevronRight, CloudSun, FileBarChart, Files, Gift, Globe, Heart,
  History, LayoutTemplate, Loader2, Lock, MonitorSmartphone, Package, Plus, Receipt, Search, ShieldCheck, ShoppingBag, Smartphone, Sparkles, Star,
  Truck, Users, UtensilsCrossed, Wallet, X,
} from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { Btn, Chip, EmptyPage, ErrorNote, IconBtn, PageHeader, ViewOnly, btnCls, inputCls } from '@/components/kit'
import { StarButton, reportPath, retryUnlessRefused } from '@/components/reports/shared'
import { areasShown, findReports, foundSentence, needsWords, reportLine, reportsSentence } from '@/components/reports/reportWords'
import { cn } from '@/lib/utils'

const ICONS = {
  till: Receipt, online: ShoppingBag, bookings: CalendarRange, cash: Wallet, staff: Users, kitchen: ChefHat, kiosks: MonitorSmartphone, loyalty: Heart,
  vouchers: Gift, purchasing: Truck, recipes: BadgePercent, stock: Package, safety: ShieldCheck, guests: Star, menus: UtensilsCrossed, website: Globe,
  local: CloudSun, tech: Smartphone, pepper: Sparkles, shared: BarChart3,
}

// One report: its name down the left so a list reads by name, what it tells
// you beside it, its star on the right. `area`: the part it is about, said
// where the list holds more than one.
function ReportRow({ r, area, list, onStarError }) {
  const line = reportLine(r, area)
  const cls = 'flex-1 min-w-0 grid gap-x-6 gap-y-0.5 items-center px-4 py-2 min-h-[56px] sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]'
  const words = (
    <>
      <span className="text-base font-semibold leading-snug break-words">{r.name}</span>
      <span className="min-w-0 text-sm text-muted-foreground leading-snug">
        {r.description && <span className="line-clamp-2" title={r.description}>{r.description}</span>}
        {line && <span className="block text-xs mt-0.5 break-words">{line}</span>}
        {!r.runs && <Chip testid="report-needs" className="mt-1 gap-1.5"><Lock className="w-3 h-3 shrink-0" />{needsWords(r)}</Chip>}
      </span>
    </>
  )
  return (
    <li className="flex items-center gap-1 pr-1" data-testid="report-card" data-id={r.id} data-runs={r.runs ? '1' : '0'}>
      {r.runs
        ? <Link to={reportPath(r.id)} state={{ list }} className={cn(cls, 'touch-manipulation hover:bg-muted')}>{words}</Link>
        : <div className={cls}>{words}</div>}
      <StarButton report={r} onError={onStarError} />
    </li>
  )
}

// A list of them under a heading.
function ReportList({ title, items, areaNames, list, onStarError, testid, area }) {
  if (!items.length) return null
  return (
    <section data-testid={testid} data-area={area}>
      {title && <h2 className="text-lg font-bold mb-2">{title}</h2>}
      <ul className="rounded-xl border bg-background divide-y overflow-hidden">
        {items.map(r => <ReportRow key={r.id} r={r} area={areaNames?.[r.area]} list={list} onStarError={onStarError} />)}
      </ul>
    </section>
  )
}

// The parts of the business the reports are about: each opens as a list.
function Areas({ areas }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {areas.map(a => {
        const Icon = ICONS[a.key] || FileBarChart
        return (
          <li key={a.key}>
            <Link to={{ search: '?area=' + encodeURIComponent(a.key) }} data-testid="area-chip" data-area={a.key}
              className="h-full flex items-start gap-3 rounded-xl bg-muted hover:bg-accent px-4 py-3 min-h-[88px] touch-manipulation">
              <Icon className="w-6 h-6 mt-0.5 text-muted-foreground shrink-0" />
              <span className="flex-1 min-w-0">
                <span className="block text-base font-bold leading-snug">{a.label} <span className="text-sm font-normal text-muted-foreground tabular-nums">{a.count}</span></span>
                <span className="text-sm text-muted-foreground leading-snug line-clamp-2">{a.examples}</span>
                {a.shut && <Chip className="mt-1 gap-1.5 bg-background"><Lock className="w-3 h-3" />Not in your role</Chip>}
              </span>
              <ChevronRight className="w-4 h-4 mt-1 text-muted-foreground shrink-0" />
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

function Reports() {
  const api = useApi()
  const perm = usePermission('reports')
  const { data, isLoading, error } = useQuery({ queryKey: ['reports'], queryFn: () => api.get('/reports'), retry: retryUnlessRefused })
  const [params, setParams] = useSearchParams()
  const [starError, setStarError] = useState(null)
  const q = params.get('q') || ''
  const setQ = words => setParams(p => { const next = new URLSearchParams(p); if (words) next.set('q', words); else next.delete('q'); return next }, { replace: true })

  const saved = useMemo(() => data?.reports || [], [data])
  const starters = useMemo(() => data?.starters || [], [data])
  const all = useMemo(() => [...saved, ...starters], [saved, starters])
  const areaNames = useMemo(() => Object.fromEntries((data?.areas || []).map(a => [a.key, a.label])), [data])
  const areas = useMemo(() => areasShown(data?.areas, starters), [data, starters])
  const looking = !!q.trim()
  const result = useMemo(() => (looking ? findReports(all, q, areaNames) : null), [looking, all, q, areaNames])
  // One part's reports. An address with a part there is no report on shows them all.
  const area = !looking && areas.find(a => a.key === params.get('area'))
  // A starred report is at the top, so it isn't said twice; in one part's list they all are, in their places.
  const own = saved.filter(r => (area ? r.area === area.key : !r.starred))
  const lists = { list: params.toString(), onStarError: setStarError }

  return (
    <div className="h-full flex flex-col overflow-hidden" data-testid="reports-page">
      <PageHeader title="Reports" says={data ? reportsSentence(data) : 'Your own figures, ready to read.'}>
        <ViewOnly perm={perm} level="canUse" />
        <Link to="/reports/runs" data-testid="reports-runs" title="What you ran, downloaded, printed, kept a file of or emailed" className={btnCls()}><History className="w-4 h-4" /> Past runs</Link>
        <Link to="/reports/schedules" data-testid="reports-schedules" title="Reports emailed on a schedule" className={btnCls()}><CalendarDays className="w-4 h-4" /> Schedules</Link>
        {data?.can_use && <Link to="/reports/new" data-testid="reports-new" className={btnCls('main')}><Plus className="w-4 h-4" /> New report</Link>}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-5xl space-y-6">
          <div className="relative max-w-2xl">
            <Search className="w-5 h-5 text-muted-foreground absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input type="search" value={q} onChange={e => setQ(e.target.value)} aria-label="Find a report" placeholder="What do you want to know? Try tips, no-shows or best sellers"
              data-testid="reports-search" className={cn(inputCls, 'h-14 pl-12 pr-14 [&::-webkit-search-cancel-button]:hidden')} />
            {q && <IconBtn icon={X} label="Clear the search" onClick={() => setQ('')} className="absolute right-1 top-1" />}
          </div>

          {isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
          <ErrorNote error={error} />
          <ErrorNote error={starError && 'The star wasn\'t kept. ' + (starError.body?.error || starError.message || 'Try again.')} />

          {result && data && (result.found.length ? (
            <div className="space-y-2">
              <p className="text-sm" role="status" data-testid="reports-found">{foundSentence(result, q)}</p>
              <ReportList items={result.found} areaNames={areaNames} {...lists} />
            </div>
          ) : (
            <EmptyPage icon={Search} title={foundSentence(result, q)} text={data.can_use ? 'Try another word, or make a report of your own.' : 'Try another word, or look through them all.'} testid="reports-none">
              <Btn onClick={() => setQ('')}>Show every report</Btn>
              {data.can_use && <Link to="/reports/new" className={btnCls()}>Make a report</Link>}
            </EmptyPage>
          ))}

          {data && !looking && (
            <>
              {area && (
                <div className="flex flex-wrap items-center gap-3" data-testid="reports-area">
                  <Link to="/reports" className={btnCls()} data-testid="reports-area-back"><ChevronLeft className="w-4 h-4" /> All reports</Link>
                  <h2 className="text-xl font-extrabold">{area.label}</h2>
                </div>
              )}
              {!area && <ReportList testid="reports-starred" title="Starred" items={all.filter(r => r.starred)} areaNames={areaNames} {...lists} />}
              <ReportList testid="reports-mine" title="Your reports" items={own.filter(r => r.mine)} areaNames={area ? null : areaNames} {...lists} />
              <ReportList testid="reports-team" title="From your team" items={own.filter(r => !r.mine)} areaNames={area ? null : areaNames} {...lists} />
              {starters.length > 0 && (
                <section data-testid="reports-starters" className="space-y-3">
                  {area ? (
                    <ReportList testid="reports-starter-area" area={area.key} title={own.length ? 'Starter reports' : null} items={starters.filter(r => r.area === area.key)} {...lists} />
                  ) : (
                    <>
                      <div>
                        <h2 className="text-lg font-bold">Starter reports</h2>
                        <p className="text-sm text-muted-foreground">
                          They come with Macaroonie, ready to use. Open one and pick its dates and venues.{data.can_use && ' To change one, open it and tap Customise: that makes one of your own.'}
                        </p>
                      </div>
                      <Areas areas={areas} />
                    </>
                  )}
                </section>
              )}
              {!all.length && (
                <EmptyPage icon={FileBarChart} title="No reports yet" text="A report answers a question about your own figures, such as sales by day.">
                  {data.can_use && <Link to="/reports/new" className={btnCls()}>Make the first one</Link>}
                </EmptyPage>
              )}
              {!area && (
                <section>
                  <h2 className="text-lg font-bold mb-2">On paper</h2>
                  <div className="flex flex-wrap gap-2">
                    {data.can_use && <Link to="/reports/new-page" data-testid="reports-new-page" title="Several reports on one page, to read and print as one" className={btnCls()}><Files className="w-4 h-4" /> Put several reports on one page</Link>}
                    <Link to="/reports/layouts" data-testid="reports-layouts" title="How reports look on paper and in a PDF" className={btnCls()}><LayoutTemplate className="w-4 h-4" /> Layouts: how they look on paper</Link>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export default inRole('reports', 'Reports', Reports)
