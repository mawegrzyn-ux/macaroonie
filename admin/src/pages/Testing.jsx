// src/pages/Testing.jsx
//
// The Testing page, platform admins only (docs/TESTING.md Part 2, step C1).
// One tab for now, Tests: every test and check in the code at the commit the
// server has checked out, by group and suite, then a suite's files by area,
// then a file's tests with their lines. Every level has its own address:
//
//   /testing, /testing/tests             the suites, with the filters in the query
//   /testing/tests?q=words               tests found by name or file
//   /testing/tests/:suite                a suite's files
//   /testing/tests/:suite/<file path>    a file's tests (?test=<name> marks one)
//
// The list is read from the code, never run here: results come with C2.
// API: /api/platform/testing (api/src/routes/testing.js).

import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import TestsHeader from '@/components/testing/TestsHeader'
import TestsFilters from '@/components/testing/TestsFilters'
import SuiteList from '@/components/testing/SuiteList'
import SuiteView from '@/components/testing/SuiteView'
import FileView from '@/components/testing/FileView'
import SearchResults from '@/components/testing/SearchResults'
import { filterQuery } from '@/components/testing/words'

/** Ask again every 30 seconds while the server's commit has no list yet. */
const waiting = q => {
  const l = q.state.data?.list
  return l && (!l.commit || (l.checked_out && l.checked_out !== l.commit)) ? 30_000 : false
}

export default function Testing() {
  const api = useApi()
  const { suite, '*': path } = useParams()
  const [params] = useSearchParams()
  const q = (params.get('q') || '').trim()
  const keep = filterQuery(params)

  const { data: me, isLoading: meLoading } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 120_000 })
  const isPlatformAdmin = !!me?.is_platform_admin

  // The header's list: never filtered. The suites under the filters.
  const { data: whole, error: wholeError } = useQuery({
    queryKey: ['testing-list', ''],
    queryFn: () => api.get('/platform/testing/tests'),
    enabled: isPlatformAdmin,
    refetchInterval: waiting,
  })
  const listView = !suite && !q
  const { data: shown, isLoading: shownLoading } = useQuery({
    queryKey: ['testing-list', keep],
    queryFn: () => api.get('/platform/testing/tests' + keep),
    enabled: isPlatformAdmin && listView && !!keep,
  })

  if (meLoading) return <div className="flex justify-center items-center h-full"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
  if (!isPlatformAdmin) {
    return (
      <div className="flex items-center justify-center h-full text-sm text-muted-foreground">
        Platform admin access required.
      </div>
    )
  }

  const list = keep ? shown : whole
  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex items-center justify-between px-6 max-lg:notouch:pl-14 h-14 border-b shrink-0 bg-background">
        <div className="min-w-0">
          <h1 className="font-semibold">Testing</h1>
          <p className="text-xs text-muted-foreground truncate">Every test and check in the code, read from the commit the server has checked out</p>
        </div>
      </div>
      <div className="flex gap-1 px-6 max-lg:notouch:pl-14 border-b shrink-0 bg-background" role="tablist">
        <Link to="/testing/tests" role="tab" aria-selected="true"
          className="h-12 px-4 inline-flex items-center text-sm font-medium border-b-2 border-primary touch-manipulation">
          Tests
        </Link>
      </div>

      <div className="flex-1 overflow-y-auto bg-page">
        <div className="max-w-5xl mx-auto p-6 space-y-6">
          {wholeError && <p className="text-sm text-red-700">{wholeError.message}</p>}
          {whole && <TestsHeader list={whole.list} totals={whole.totals} groups={whole.groups} />}
          {whole?.list?.commit && (
            <TestsFilters areas={whole.filters?.areas || []} show={listView ? 'all' : suite && !path ? 'files' : 'search'} />
          )}

          {q && !suite ? <SearchResults q={q} />
            : suite && path ? <FileView suite={suite} path={path} />
            : suite ? <SuiteView suite={suite} />
            : !list ? (keep && shownLoading) || !whole ? <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div> : null
            : list.list?.commit ? <SuiteList groups={list.groups} filtered={list.filtered} />
            : null}
        </div>
      </div>
    </div>
  )
}
