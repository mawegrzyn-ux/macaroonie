// src/components/testing/SuiteList.jsx
//
// The Tests tab by suite (docs/TESTING.md Part 2, section 2): one card per
// group (unit tests, API tests, other pipeline checks, run by hand, office
// test tools, device trials), each suite a row with where it runs, what it
// needs, whether it wipes, and its files and tests. A row opens the suite.

import { Link, useSearchParams } from 'react-router-dom'
import { ChevronRight, Database } from 'lucide-react'
import { RUNS, NEEDS, unitOf, plural, suiteLink, filterQuery } from './words'

export default function SuiteList({ groups, filtered }) {
  const [params] = useSearchParams()
  const keep = filterQuery(params)
  const shown = groups.filter(g => g.suites.length)
  if (!shown.length) {
    return (
      <p className="text-sm text-muted-foreground text-center py-10 border rounded-xl bg-background">
        {filtered ? 'Nothing matches these filters.' : 'No suites listed.'}
      </p>
    )
  }
  return (
    <div className="space-y-6">
      {shown.map(g => (
        <section key={g.id} className="border rounded-xl overflow-hidden bg-background" data-testid={'group-' + g.id}>
          <div className="px-5 py-3 section-head flex items-baseline justify-between gap-3">
            <h2 className="text-sm font-semibold">{g.name}</h2>
            <span className="text-xs">{groupCount(g)}</span>
          </div>
          <ul className="divide-y">
            {g.suites.map(s => (
              <li key={s.id}>
                <Link to={suiteLink(s.id, keep)} data-testid={'suite-' + s.id}
                  className="flex items-center gap-3 px-5 py-3 min-h-[56px] hover:bg-muted/50 touch-manipulation">
                  <div className="flex-1 min-w-0">
                    <div className="font-medium text-sm truncate">{s.name}</div>
                    <div className="text-xs text-muted-foreground flex flex-wrap gap-x-3 gap-y-1 mt-0.5">
                      <span>{RUNS[s.runs?.where] || 'Where it runs is not set'}</span>
                      <span>Needs {(s.needs || []).length ? s.needs.map(n => NEEDS[n] || n).join(', ') : 'nothing'}</span>
                      {s.wipes && <span className="inline-flex items-center gap-1 text-amber-800"><Database className="w-3 h-3" /> Wipes a database</span>}
                    </div>
                  </div>
                  <div className="text-right text-sm shrink-0">
                    <div className="font-medium tabular-nums">{unitOf(s.kind, s.tests)}</div>
                    {s.kind !== 'tool' && <div className="text-xs text-muted-foreground tabular-nums">{plural(s.files, 'file')}</div>}
                  </div>
                  <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

function groupCount(g) {
  if (g.counts === 'suites') return plural(g.suites.length, 'tool')
  const unit = g.id === 'pipeline' ? 'check' : g.id === 'trials' ? 'trial' : 'test'
  return plural(g.tests, unit) + ' in ' + plural(g.files, 'file')
}
