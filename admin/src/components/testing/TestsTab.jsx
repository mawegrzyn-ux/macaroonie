// src/components/testing/TestsTab.jsx
//
// The Testing page's Tests tab (docs/TESTING.md Part 2, step C1): every test
// and check in the code at the commit the server has checked out, by group
// and suite, then a suite's files by area, then a file's tests with their
// lines. Every level has its own address:
//
//   /testing/tests                       the suites, with the filters in the query
//   /testing/tests?q=words               tests found by name or file
//   /testing/tests/:suite                a suite's files
//   /testing/tests/:suite/<file path>    a file's tests (?test=<name> marks one)
//
// The list is read from the code, never run here. Each test's and file's last
// result on main comes from CI runs read from GitHub (C2: the header's last
// run, a suite's files, a file's tests).
// API: /api/platform/testing/tests (api/src/routes/testing.js).

import { useEffect, useRef } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, RefreshCw, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import TestsHeader from './TestsHeader'
import TestsFilters from './TestsFilters'
import SuiteList from './SuiteList'
import SuiteView from './SuiteView'
import FileView from './FileView'
import SearchResults from './SearchResults'
import { filterQuery } from './words'

/**
 * Ask again every 30 seconds while the server's commit has no list yet, and
 * every 5 minutes while the lister has failed on it (the job tries again 10
 * minutes after a failure).
 */
const waiting = q => {
  const l = q.state.data?.list
  if (!l) return false
  if (l.error && l.error.commit === (l.checked_out || l.error.commit)) return 5 * 60_000
  return !l.commit || (l.checked_out && l.checked_out !== l.commit) ? 30_000 : false
}

/** The queries that show the list's rows: made again when the list moves to a new commit. */
const ROWS = new Set(['testing-suite', 'testing-file', 'testing-search'])
const showsRows = q => ROWS.has(q.queryKey[0]) || (q.queryKey[0] === 'testing-list' && q.queryKey[1] !== '')

export default function TestsTab() {
  const api = useApi()
  const queryClient = useQueryClient()
  const { suite, '*': path } = useParams()
  const [params, setParams] = useSearchParams()
  const q = (params.get('q') || '').trim()
  const keep = filterQuery(params)

  // The header's list: never filtered. The suites under the filters.
  const { data: whole, error: wholeError, refetch, isFetching } = useQuery({
    queryKey: ['testing-list', ''],
    queryFn: () => api.get('/platform/testing/tests'),
    refetchInterval: waiting,
  })
  const listView = !suite && !q
  const { data: shown, isLoading: shownLoading, error: shownError } = useQuery({
    queryKey: ['testing-list', keep],
    queryFn: () => api.get('/platform/testing/tests' + keep),
    enabled: listView && !!keep,
  })

  // When the header's list moves to a new commit, the suite, file, search
  // and filtered list below it are fetched again, so they never show the
  // old commit's rows under the new commit's header.
  const commit = whole?.list?.commit
  const shownCommit = useRef(commit)
  useEffect(() => {
    if (shownCommit.current && commit && commit !== shownCommit.current) queryClient.invalidateQueries({ predicate: showsRows })
    shownCommit.current = commit
  }, [commit, queryClient])

  const list = keep ? shown : whole
  return (
    <div className="space-y-6">
      {wholeError && !whole && (
        <div className="border rounded-xl bg-background px-5 py-4 flex flex-wrap items-center gap-3" role="alert" data-testid="tests-load-error">
          <p className="flex-1 min-w-0 text-sm text-red-700">The Tests list could not be loaded: {wholeError.message}</p>
          <button type="button" onClick={() => refetch()} disabled={isFetching}
            className="min-h-[48px] px-4 rounded-md border bg-background text-sm font-medium inline-flex items-center gap-2 touch-manipulation disabled:opacity-50">
            <RefreshCw className={'w-4 h-4' + (isFetching ? ' animate-spin' : '')} /> Try again
          </button>
        </div>
      )}
      {whole && <TestsHeader list={whole.list} totals={whole.totals} groups={whole.groups} lastMain={whole.last_main} />}
      {whole?.list?.commit ? (
        <TestsFilters areas={whole.filters?.areas || []} show={listView ? 'all' : suite && !path ? 'files' : 'search'} />
      ) : wholeError && !whole ? <TestsFilters show="search" /> : null}

      {q && !suite ? <SearchResults q={q} />
        : suite && path ? <FileView suite={suite} path={path} />
        : suite ? <SuiteView suite={suite} />
        : keep && shownError && !shown ? (
          <div className="border rounded-xl bg-background px-5 py-4 flex flex-wrap items-center gap-3" role="alert" data-testid="filters-error">
            <p className="flex-1 min-w-0 text-sm text-red-700">These filters could not be applied: {shownError.message}</p>
            <button type="button" onClick={() => setParams(new URLSearchParams())}
              className="min-h-[48px] px-4 rounded-md border bg-background text-sm font-medium inline-flex items-center gap-2 touch-manipulation">
              <X className="w-4 h-4" /> Clear filters
            </button>
          </div>
        )
        : !list ? (keep && shownLoading) || (!whole && !wholeError) ? <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div> : null
        : list.list?.commit ? <SuiteList groups={list.groups} filtered={list.filtered} />
        : null}
    </div>
  )
}
