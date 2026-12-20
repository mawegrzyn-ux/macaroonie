// src/components/testing/TestsHeader.jsx
//
// The Tests tab's header: the commit the list was made at (the one the
// server has checked out: the list says what is in the code, never what is
// running), when it was made, and the totals. It says when the server has
// checked out a newer commit than the list, when the lister failed on a
// commit and when the job tries it again, and what the lister could not
// place (the CI check fails on the same). Then the last CI run on main
// that reported results (C2): its status, its counts and a link to it.

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { GitCommit, AlertTriangle, Loader2, ChevronDown, ChevronUp } from 'lucide-react'
import { fmt, ago, short, day, clock } from './words'
import { StatusBadge } from './runParts'
import { runLink } from './runWords'

export default function TestsHeader({ list, totals, groups, lastMain }) {
  const [showUnlisted, setShowUnlisted] = useState(false)
  if (!list) return null
  // The lister failed on what the server has checked out: nothing is being
  // made until the job tries again.
  const failedHere = !!list.error && list.error.commit === (list.checked_out || list.error.commit)
  const behind = !!(list.checked_out && list.commit && list.checked_out !== list.commit)
  const newer = behind && !failedHere
  const unlisted = list.unlisted || []

  return (
    <div className="border rounded-xl overflow-hidden bg-background" data-testid="tests-header">
      <div className="px-5 py-3 section-head flex items-center gap-2">
        <GitCommit className="w-4 h-4 shrink-0" />
        <h2 className="text-sm font-semibold">
          {!list.commit ? 'No list yet'
            : behind ? <>Listed at {list.branch || 'commit'} <span className="font-mono">{short(list.commit)}</span>, the code before the last deploy</>
            : <>At {list.branch || 'commit'} <span className="font-mono">{short(list.commit)}</span>, checked out on the server</>}
        </h2>
      </div>
      <div className="px-5 py-4 space-y-2 text-sm">
        {list.commit ? (
          <>
            <p className="text-muted-foreground">
              Listed {ago(list.listed_at)}{list.commit_date ? <> from the code as committed on {day(list.commit_date)}</> : null}.
              {' '}Read from the code at that commit: nothing here has been run. A merge shows here once its deploy has run.
            </p>
            {totals && <p data-testid="tests-totals">{totalsLine(totals, groups)}</p>}
            <LastOnMain run={lastMain} />
          </>
        ) : failedHere ? null : (
          <p className="text-muted-foreground">
            The list is made by the Tests list job within a minute of the server starting on a commit. Look again shortly.
          </p>
        )}
        {newer && (
          <p className="flex items-start gap-2 text-amber-800">
            <Loader2 className="w-4 h-4 mt-0.5 animate-spin shrink-0" />
            <span>The server has checked out <span className="font-mono">{short(list.checked_out)}</span>; its list is being made and shows here within a minute.</span>
          </p>
        )}
        {list.error && (
          <p className="flex items-start gap-2 text-red-700" data-testid="tests-list-error">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>
              The list for <span className="font-mono">{short(list.error.commit)}</span> could not be made ({ago(list.error.at)})
              {list.commit ? ', so this is the last one that could' : ', so there is no list yet'}: {sentence(list.error.text)}
              {list.error.retry_at && <> It is tried again {retryWords(list.error.retry_at)}.</>}
            </span>
          </p>
        )}
        {unlisted.length > 0 && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 text-amber-900">
            <button type="button" onClick={() => setShowUnlisted(v => !v)} aria-expanded={showUnlisted}
              className="w-full min-h-[48px] px-3 flex items-center gap-2 text-left touch-manipulation">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span className="flex-1">{fmt(unlisted.length)} not listed: the CI check fails on {unlisted.length === 1 ? 'it' : 'them'}</span>
              {showUnlisted ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
            {showUnlisted && (
              <ul className="px-3 pb-3 space-y-1 font-mono text-xs break-all">
                {unlisted.map(u => <li key={u}>{u}</li>)}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/** The last CI run on main with results: each test's and file's last result below comes from runs on main. */
function LastOnMain({ run }) {
  if (!run) {
    return (
      <p className="text-muted-foreground" data-testid="tests-last-main">
        No results from main yet: each test&apos;s last result shows here once a CI run on main has been read (with a GitHub key saved on the Settings tab).
      </p>
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1" data-testid="tests-last-main">
      <span>Last results on main:</span>
      <StatusBadge status={run.status} size="sm" />
      <Link to={runLink(run.id)} className="inline-flex items-center min-h-[48px] font-medium text-primary underline-offset-2 hover:underline touch-manipulation">
        CI run {run.run_number || run.gh_run_id}
      </Link>
      <span className="min-w-0">
        {ago(run.created_at)}{run.sha ? <>, at <span className="font-mono">{short(run.sha)}</span></> : null}: {run.result_line || fmt(run.passed) + ' passed'}.
      </span>
    </div>
  )
}

/** The lister's error as a sentence: trimmed, ending with a full stop. */
function sentence(text) {
  const t = String(text || '').trim()
  return /[.!?]$/.test(t) ? t : t + '.'
}

/** "at 14:20", or "within a minute" once that time has passed (the job runs every minute). */
function retryWords(at) {
  return new Date(at).getTime() > Date.now() ? 'at ' + clock(at) : 'within a minute'
}

/**
 * "Automated tests 4,225 in 438 files (unit tests 1,950, API tests 2,275).
 * Other pipeline checks 127. Run by hand 14. ..." in the registry's order of
 * groups. The groups it counts by suite (tools, office tools) give their
 * number of suites.
 */
function totalsLine(totals, groups) {
  const t = totals.groups || {}
  const inLine = name => (/^[A-Z][a-z]/.test(name) ? name[0].toLowerCase() + name.slice(1) : name)
  const auto = (groups || []).filter(g => g.id === 'unit' || g.id === 'api').filter(g => t[g.id])
    .map(g => inLine(g.name) + ' ' + fmt(t[g.id].tests)).join(', ')
  const parts = ['Automated tests ' + fmt(totals.automated?.tests) + ' in ' + fmt(totals.automated?.files) + ' files' + (auto ? ' (' + auto + ')' : '') + '.']
  for (const g of groups || []) {
    if (g.id === 'unit' || g.id === 'api' || !t[g.id]) continue
    parts.push(g.name + ' ' + fmt(g.counts === 'suites' ? t[g.id].suites : t[g.id].tests) + '.')
  }
  return parts.join(' ')
}
