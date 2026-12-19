// src/components/testing/TestsFilters.jsx
//
// The Tests tab's search box and filter chips (docs/TESTING.md C9): area,
// where it runs, what it needs, and whether it wipes a database. Each sits in
// the page's address, so a filtered list has its own link; Search goes to the
// results at /testing/tests?q=. show: 'all' on the list, 'files' on a suite
// (the filters that pick its files: area and wipes), 'search' elsewhere.

import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { RUNS, NEEDS, FILTER_KEYS } from './words'

function Chip({ on, onClick, children, testid }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} data-testid={testid}
      className={cn('min-h-[48px] px-3 rounded-full border text-sm touch-manipulation inline-flex items-center gap-1.5',
        on ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-muted')}>
      {children}
    </button>
  )
}

export default function TestsFilters({ areas = [], show = 'all' }) {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const [q, setQ] = useState(params.get('q') || '')
  useEffect(() => { setQ(params.get('q') || '') }, [params])

  const set = (key, value) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value); else next.delete(key)
    next.delete('q')
    setParams(next)
  }
  const toggle = (key, value) => set(key, params.get(key) === value ? null : value)
  const any = FILTER_KEYS.some(k => params.get(k))
  const all = show === 'all'

  const search = e => {
    e.preventDefault()
    const words = q.trim()
    if (words.length < 2) return
    navigate('/testing/tests?q=' + encodeURIComponent(words))
  }

  return (
    <div className="space-y-3">
      <form onSubmit={search} className="flex gap-2" role="search">
        <label className="relative flex-1">
          <span className="sr-only">Find a test by its name or file</span>
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Find a test by its name or file"
            data-testid="tests-search" className="w-full min-h-[48px] pl-9 pr-3 rounded-md border bg-background text-sm touch-manipulation" />
        </label>
        <button type="submit" disabled={q.trim().length < 2}
          className="min-h-[48px] px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium touch-manipulation disabled:opacity-50">
          Search
        </button>
      </form>

      {show !== 'search' && (
        <div className="flex flex-wrap items-center gap-2" data-testid="tests-filters">
          <label className="inline-flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Area</span>
            <select value={params.get('area') || ''} onChange={e => set('area', e.target.value)} data-testid="filter-area"
              className={cn('min-h-[48px] rounded-full border px-3 text-sm touch-manipulation',
                params.get('area') ? 'bg-primary text-primary-foreground border-primary' : 'bg-background')}>
              <option value="">Any area</option>
              {areas.map(a => <option key={a.area} value={a.area}>{a.area === 'none' ? 'No area' : a.area} ({a.tests.toLocaleString('en-GB')})</option>)}
            </select>
          </label>
          {all && <span className="text-sm text-muted-foreground ml-2">Runs</span>}
          {all && Object.entries(RUNS).map(([k, label]) => (
            <Chip key={k} on={params.get('runs') === k} onClick={() => toggle('runs', k)} testid={'filter-runs-' + k}>{label}</Chip>
          ))}
          {all && <span className="text-sm text-muted-foreground ml-2">Needs</span>}
          {all && Object.entries(NEEDS).map(([k, label]) => (
            <Chip key={k} on={params.get('needs') === k} onClick={() => toggle('needs', k)} testid={'filter-needs-' + k}>{label}</Chip>
          ))}
          <Chip on={params.get('wipes') === '1'} onClick={() => toggle('wipes', '1')} testid="filter-wipes">Wipes a database</Chip>
          {any && (
            <button type="button" onClick={() => setParams(new URLSearchParams())}
              className="min-h-[48px] px-3 text-sm underline touch-manipulation inline-flex items-center gap-1">
              <X className="w-4 h-4" /> Clear filters
            </button>
          )}
        </div>
      )}
    </div>
  )
}
