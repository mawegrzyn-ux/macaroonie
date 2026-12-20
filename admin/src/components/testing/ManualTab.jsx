// src/components/testing/ManualTab.jsx
//
// The Testing page's Manual checks tab (docs/TESTING.md C3): the checks a
// person does by hand, from the registry (scripts/testing/suites.json, kind
// manual), each with its last result and its changes since the last run.
//
//   /testing/manual            every manual check: its status, last result
//                              (a word in its colour), when and by whom,
//                              and its changes since the last run
//   /testing/manual/:check     one check: what it proves, its steps, areas
//                              and the evidence it needs; the merges since its
//                              last run; Record a run (ManualRecord.jsx); its
//                              runs with their evidence, Correct and Delete
//
// API: GET /api/platform/testing/manual (routes/testing.js).

import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronRight, Loader2, CircleCheck, CircleX, CircleAlert, CircleSlash, CircleDashed, GitMerge, Image as ImageIcon, FileText, Pencil, Trash2, Plus, RotateCw } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { BackLink, Tag } from './parts'
import { plural, short, day, clock, ago, runsWords, NEEDS } from './words'
import { MANUAL_RESULT, CHECK_STATUS, testedWords, sizeWords, isImage, refusalWords } from './manualWords'
import ManualRecord from './ManualRecord'

const TONES = {
  pass: 'border-green-300 bg-green-50 text-green-800',
  fail: 'border-red-300 bg-red-50 text-red-800',
  wait: 'border-amber-300 bg-amber-50 text-amber-900',
  off: 'border-slate-300 bg-slate-50 text-slate-700',
}
const RESULT_ICONS = { passed: CircleCheck, failed: CircleX, partly: CircleAlert, could_not_run: CircleSlash }
const linkClass = 'inline-flex items-center min-h-[48px] font-medium text-primary underline-offset-2 hover:underline touch-manipulation'
const checkLink = id => '/testing/manual/' + encodeURIComponent(id)

/** The registry's words with their `code` spans (commands, file names) drawn as code. */
function Words({ text }) {
  return String(text).split('`').map((part, i) => (i % 2
    ? <code key={i} className="font-mono text-xs bg-muted/50 rounded px-1 py-0.5 break-all">{part}</code>
    : <span key={i}>{part}</span>))
}

/** A run's result as a word in its colour, with its icon. Never run when there is none. */
export function ManualResult({ result, testid }) {
  const r = MANUAL_RESULT[result]
  const Icon = RESULT_ICONS[result] || CircleDashed
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full border font-medium whitespace-nowrap px-2 py-0.5 text-xs', TONES[r?.tone || 'off'])}
      data-testid={testid} data-result={result || 'none'}>
      <Icon className="w-3.5 h-3.5" aria-hidden="true" /> {r?.word || 'Never run'}
    </span>
  )
}

/** The changes since the last run, as a word in its colour (none found on a history cut short is grey, not green). */
function DueBadge({ due, testid }) {
  const tone = due.state === 'counted' ? (due.changes ? 'wait' : due.at_least ? 'off' : 'pass') : due.state === 'never' ? 'wait' : 'off'
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs', TONES[tone])} data-testid={testid} data-state={due.state}>
      <GitMerge className="w-3.5 h-3.5" aria-hidden="true" /> {due.headline}
    </span>
  )
}

/** The check's id from the address; a cut-off or typed link that is not valid escapes stays as it is. */
function checkIdOf(pathname) {
  const seg = pathname.replace(/\/+$/, '').split('/')[3] || ''
  try { return decodeURIComponent(seg) || null } catch { return seg || null }
}

const retryClass = 'min-h-[48px] px-4 rounded-md border bg-background text-sm font-medium inline-flex items-center gap-2 touch-manipulation hover:bg-muted/40'

export default function ManualTab() {
  const api = useApi()
  const { pathname } = useLocation()
  const id = checkIdOf(pathname)
  const { data, isLoading, error, refetch, isFetching, dataUpdatedAt } = useQuery({
    queryKey: ['testing-manual'],
    queryFn: () => api.get('/platform/testing/manual'),
    // The job counts the changes within a minute of a new commit or run.
    refetchInterval: q => (q.state.data?.checks || []).some(c => c.due?.stale) ? 20_000 : false,
  })
  if (isLoading) {
    return <p className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Loading the manual checks</p>
  }
  // Nothing loaded yet: the whole tab says so. Once loaded, a failed re-read
  // keeps the page (and any open panel, with what was typed) and says so above it.
  if (!data) {
    return (
      <div className="py-6 space-y-3" role="alert" data-testid="manual-load-error">
        <p className="text-sm text-red-700">The manual checks could not be loaded: {error?.message || 'no answer from the server'}.</p>
        <button type="button" onClick={() => refetch()} disabled={isFetching} className={retryClass} data-testid="manual-retry">
          <RotateCw className={cn('w-4 h-4', isFetching && 'animate-spin')} aria-hidden="true" /> Try again
        </button>
      </div>
    )
  }
  const stale = error && (
    <div className="flex flex-wrap items-center gap-3 rounded-md border border-amber-300 bg-amber-50 text-amber-900 px-3 py-2 text-sm" role="status" data-testid="manual-refresh-failed">
      <span className="flex-1 min-w-[12rem]">Could not refresh the list: showing what was loaded at {new Date(dataUpdatedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}.</span>
      <button type="button" onClick={() => refetch()} disabled={isFetching} className={retryClass} data-testid="manual-retry">
        <RotateCw className={cn('w-4 h-4', isFetching && 'animate-spin')} aria-hidden="true" /> Try again
      </button>
    </div>
  )
  if (id) {
    const check = data.checks.find(c => c.id === id)
    if (!check) {
      return (
        <div className="space-y-4">
          {stale}
          <BackLink to="/testing/manual">All manual checks</BackLink>
          <p className="text-sm border rounded-xl bg-background px-5 py-4" data-testid="manual-missing">
            There is no manual check <span className="font-mono">{id}</span> in the list, and no runs of one are kept.
          </p>
        </div>
      )
    }
    return <div className="space-y-4">{stale}<CheckView check={check} data={data} /></div>
  }
  return <div className="space-y-4">{stale}<CheckList data={data} /></div>
}

function CheckList({ data }) {
  const counts = {}
  for (const c of data.checks) if (!c.removed) counts[c.status] = (counts[c.status] || 0) + 1
  const listed = data.checks.filter(c => !c.removed).length
  return (
    <div className="space-y-6">
      <section className="border rounded-xl bg-background overflow-hidden" data-testid="manual-intro">
        <div className="px-5 py-3 section-head"><h2 className="text-sm font-semibold">Manual checks</h2></div>
        <div className="px-5 py-4 text-sm space-y-2">
          <p>
            Checks a person does by hand: on a printer, a phone, at a venue, or with a tool run in the office. Open one for its steps,
            then Record a run with what you saw and a photo or screenshot as evidence.
          </p>
          <p className="text-muted-foreground">
            {listed ? plural(listed, 'check') + ': ' + Object.entries(CHECK_STATUS).filter(([k]) => counts[k]).map(([k, v]) => counts[k] + ' ' + v.word.toLowerCase()).join(', ') + '.' : ''}
            {' '}Changes since the last run are the merges on main that touched the check&apos;s areas, counted for the commit the server runs
            {data.list.commit ? <> (<span className="font-mono">{short(data.list.commit)}</span>)</> : null}.
          </p>
        </div>
      </section>
      {!data.checks.length ? (
        <p className="text-sm text-muted-foreground text-center py-10 border rounded-xl bg-background" data-testid="manual-empty">
          No manual checks are listed yet. The list is made from the registry within a minute of the server starting on a new commit.
        </p>
      ) : (
        <section className="border rounded-xl bg-background overflow-hidden">
          <ul className="divide-y" data-testid="manual-list">
            {data.checks.map(c => (
              <li key={c.id}>
                <Link to={checkLink(c.id)} data-testid={'manual-row-' + c.id}
                  className="flex items-center gap-3 px-5 py-3 min-h-[64px] hover:bg-muted/30 touch-manipulation">
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-sm break-words">{c.name}</span>
                      {c.removed ? <Tag tone="warn">No longer in the registry</Tag> : c.status !== 'ready' && <Tag>{CHECK_STATUS[c.status]?.word || c.status}</Tag>}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <ManualResult result={c.last?.result} testid="manual-row-result" />
                      {c.last && <span>{ago(c.last.recorded_at)} by {c.last.recorded_by || 'a platform admin'}: {testedWords(c.last)}</span>}
                      {!c.removed && c.due.state !== 'never' && <DueBadge due={c.due} testid="manual-row-due" />}
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function CheckView({ check: c, data }) {
  const [recording, setRecording] = useState(false)
  const [notice, setNotice] = useState(null)
  const status = CHECK_STATUS[c.status]
  return (
    <div className="space-y-6">
      <BackLink to="/testing/manual">All manual checks</BackLink>
      <section className="border rounded-xl overflow-hidden bg-background" data-testid="manual-facts">
        <div className="px-5 py-3 section-head flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold flex-1 min-w-0 break-words">{c.name}</h2>
          {c.removed ? <Tag tone="warn">No longer in the registry</Tag> : status && <Tag>{status.word}</Tag>}
        </div>
        <dl className="px-5 py-4 grid grid-cols-1 md:grid-cols-[11rem_1fr] gap-x-4 gap-y-2 text-sm">
          {c.proves && <><dt className="text-muted-foreground">What it proves</dt><dd><Words text={c.proves} /></dd></>}
          {status && <><dt className="text-muted-foreground">Status</dt><dd>{status.means}</dd></>}
          <dt className="text-muted-foreground">Last result</dt>
          <dd className="flex flex-wrap items-center gap-2" data-testid="manual-last">
            <ManualResult result={c.last?.result} />
            {c.last ? <span>{clock(c.last.recorded_at)}, by {c.last.recorded_by || 'a platform admin'}: {testedWords(c.last)}</span> : <span className="text-muted-foreground">No run recorded in the last {data.limits.keep_months} months.</span>}
          </dd>
          <dt className="text-muted-foreground">Areas</dt>
          <dd>{c.areas.length ? c.areas.join(', ') : 'None'}{c.paths.length ? <span className="text-muted-foreground">; and files matching <span className="font-mono text-xs">{c.paths.join(', ')}</span></span> : null}</dd>
          {c.evidence && <><dt className="text-muted-foreground">Evidence it needs</dt><dd><Words text={c.evidence} /></dd></>}
          {c.command && <><dt className="text-muted-foreground">Command</dt><dd className="font-mono text-xs break-all">{c.command}</dd></>}
          {c.tool && <><dt className="text-muted-foreground">Tool</dt><dd><Link className={cn(linkClass, '-my-3.5')} to={'/testing/tests/' + encodeURIComponent(c.tool)}>{c.tool}</Link>, in the Tests tab</dd></>}
          {c.needs.length > 0 && <><dt className="text-muted-foreground">Needs</dt><dd>{c.needs.map(n => NEEDS[n] || n).join(', ')}</dd></>}
          {c.runs_where?.where && <><dt className="text-muted-foreground">When</dt><dd>{runsWords(c.runs_where).word}{runsWords(c.runs_where).rest}</dd></>}
          {c.docs && <><dt className="text-muted-foreground">Written up in</dt><dd className="font-mono text-xs break-all">{c.docs}</dd></>}
        </dl>
      </section>

      {!c.removed && (
        <section className="border rounded-xl overflow-hidden bg-background" data-testid="manual-steps">
          <div className="px-5 py-3 section-head"><h2 className="text-sm font-semibold">Steps</h2></div>
          {c.steps.length ? (
            <ol className="px-5 py-4 space-y-2 text-sm list-decimal pl-10">
              {c.steps.map((s, i) => <li key={i} className="break-words"><Words text={s} /></li>)}
            </ol>
          ) : (
            <p className="px-5 py-4 text-sm text-muted-foreground">Its steps are not written yet. What it proves and the evidence it needs are above.</p>
          )}
        </section>
      )}

      {!c.removed && <ChangesCard due={c.due} />}

      <section className="border rounded-xl overflow-hidden bg-background" data-testid="manual-runs">
        <div className="px-5 py-3 section-head flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold">Runs</h2>
          <span className="text-xs">{c.runs_total > c.runs.length ? `The last ${c.runs.length} of ${plural(c.runs_total, 'run')}` : plural(c.runs_total, 'run')}; kept {data.limits.keep_months} months</span>
        </div>
        <div className="p-5 space-y-4">
          {notice && <p className="rounded-md border border-green-300 bg-green-50 text-green-800 px-3 py-2 text-sm" role="status" data-testid="manual-notice">{notice}</p>}
          {!c.removed && (recording ? (
            <ManualRecord check={c} checkedOut={data.checked_out || data.list.commit} limits={data.limits}
              onCancel={() => setRecording(false)}
              onDone={r => { setRecording(false); setNotice('Run saved' + (r?.run?.evidence?.length ? ' with ' + plural(r.run.evidence.length, 'file') : '') + '.') }} />
          ) : (
            <button type="button" onClick={() => { setRecording(true); setNotice(null) }} data-testid="manual-record-button"
              className="min-h-[48px] px-5 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-2 touch-manipulation">
              <Plus className="w-4 h-4" aria-hidden="true" /> Record a run
            </button>
          ))}
          {!c.runs.length ? (
            <p className="text-sm text-muted-foreground" data-testid="manual-no-runs">No runs recorded yet.</p>
          ) : (
            <ul className="divide-y border rounded-lg" data-testid="manual-run-list">
              {c.runs.map(r => <RunRow key={r.id} run={r} check={c} data={data} onNotice={setNotice} />)}
            </ul>
          )}
        </div>
      </section>
    </div>
  )
}

/** The merges since the last run that touched the check's areas, with each subject, short sha and date. */
function ChangesCard({ due }) {
  const [all, setAll] = useState(false)
  const shown = all ? due.merges : due.merges.slice(0, 8)
  return (
    <section className="border rounded-xl overflow-hidden bg-background" data-testid="manual-changes">
      <div className="px-5 py-3 section-head"><h2 className="text-sm font-semibold">Changes since the last run</h2></div>
      <div className="px-5 py-4 space-y-2 text-sm">
        <p className="text-base font-semibold" data-testid="manual-due-headline">{due.headline}</p>
        {due.state === 'counted' && (
          <p className="text-muted-foreground">
            Merges on main that changed a file in its areas, {due.since_sha ? <>since commit <span className="font-mono">{short(due.since_sha)}</span></> : <>since {day(due.since_at)}</>}.
          </p>
        )}
        {due.state === 'never' && <p className="text-muted-foreground">Once a run is recorded, the merges after it that touch its areas are counted here.</p>}
        {due.note && <p className="text-muted-foreground" data-testid="manual-due-note">{due.note}</p>}
        {due.stale && due.state !== 'pending' && <p className="text-xs text-muted-foreground">Counted for an earlier commit or run: counted again within a minute.</p>}
        {due.state === 'pending' && <p className="text-xs text-muted-foreground">Counted within a minute.</p>}
        {shown.length > 0 && (
          <ul className="divide-y border rounded-md" data-testid="manual-merges">
            {shown.map(m => (
              <li key={m.sha} className="px-3 py-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="flex-1 min-w-[12rem] break-words">{m.subject}</span>
                <span className="font-mono text-xs">{short(m.sha)}</span>
                <span className="text-xs text-muted-foreground">{day(m.date)}</span>
              </li>
            ))}
          </ul>
        )}
        {due.merges.length > 8 && (
          <button type="button" onClick={() => setAll(a => !a)} className={linkClass}>{all ? 'Show fewer' : 'Show all ' + due.merges.length}</button>
        )}
        {due.changes > due.merges.length && <p className="text-xs text-muted-foreground">The newest {due.merges.length} are kept.</p>}
      </div>
    </section>
  )
}

function RunRow({ run: r, check, data, onNotice }) {
  const api = useApi()
  const qc = useQueryClient()
  const [correcting, setCorrecting] = useState(false)
  // Why the panel opened again: the run changed meanwhile, and shows now as it is.
  const [changed, setChanged] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [problem, setProblem] = useState(null)
  const remove = useMutation({
    mutationFn: () => api.delete('/platform/testing/manual/runs/' + r.id, { confirm: true }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['testing-manual'] }); onNotice('Run deleted, with its files.') },
    onError: err => { qc.invalidateQueries({ queryKey: ['testing-manual'] }); setProblem(refusalWords(err, 'delete')) },
  })
  if (correcting) {
    // Keyed by the run's version: when the list comes back with the run as it
    // is now, the panel opens again on that, with why.
    return (
      <li className="p-3">
        <ManualRecord key={r.version} check={check} run={r} checkedOut={data.checked_out || data.list.commit} limits={data.limits}
          first={changed} onChanged={setChanged}
          onCancel={() => { setCorrecting(false); setChanged(null) }}
          onDone={() => { setCorrecting(false); setChanged(null); onNotice('Correction saved.') }} />
      </li>
    )
  }
  return (
    <li className="px-4 py-3 space-y-2 text-sm" data-testid="manual-run" data-run={r.id}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <ManualResult result={r.result} testid="manual-run-result" />
        <span className={cn(r.tested_kind === 'commit' && 'font-mono text-xs')}>{testedWords(r)}</span>
        <span className="text-muted-foreground">{clock(r.recorded_at)}, by {r.recorded_by || 'a platform admin'}</span>
      </div>
      {r.place && <p><span className="text-muted-foreground">Where:</span> {r.place}</p>}
      {r.notes && <p className="whitespace-pre-wrap break-words">{r.notes}</p>}
      {r.corrected_at && <p className="text-xs text-muted-foreground">Corrected {clock(r.corrected_at)} by {r.corrected_by || 'a platform admin'}.</p>}
      {r.evidence.length > 0 && (
        <ul className="flex flex-col gap-1" data-testid="manual-evidence">
          {r.evidence.map(f => <EvidenceFile key={f.id} runId={r.id} file={f} />)}
        </ul>
      )}
      {problem && <p className="rounded-md border border-red-300 bg-red-50 text-red-800 px-3 py-2" role="alert">{problem}</p>}
      {confirmDelete ? (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-red-300 bg-red-50 px-3 py-2" data-testid="manual-delete-confirm">
          <span className="text-sm text-red-800 flex-1 min-w-[12rem]">
            Delete this run{r.evidence.length ? ' and its ' + plural(r.evidence.length, 'file') : ''}?{!r.mine ? ` ${r.recorded_by || 'Another platform admin'} recorded it.` : ''} This can&apos;t be undone.
          </span>
          <button type="button" onClick={() => remove.mutate()} disabled={remove.isPending} data-testid="manual-delete-yes"
            className="min-h-[48px] px-4 rounded-md bg-destructive text-destructive-foreground text-sm font-medium touch-manipulation">
            {remove.isPending ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : 'Yes, delete'}
          </button>
          <button type="button" onClick={() => setConfirmDelete(false)} className="min-h-[48px] px-4 rounded-md border text-sm touch-manipulation">Cancel</button>
        </div>
      ) : !check.removed && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => { setCorrecting(true); setProblem(null) }} data-testid="manual-correct"
            className="min-h-[48px] px-4 rounded-md border text-sm font-medium inline-flex items-center gap-2 touch-manipulation hover:bg-muted/40">
            <Pencil className="w-4 h-4" aria-hidden="true" /> Correct
          </button>
          <button type="button" onClick={() => { setConfirmDelete(true); setProblem(null) }} data-testid="manual-delete"
            className="min-h-[48px] px-4 rounded-md border text-sm font-medium text-destructive inline-flex items-center gap-2 touch-manipulation hover:bg-destructive/10">
            <Trash2 className="w-4 h-4" aria-hidden="true" /> Delete
          </button>
        </div>
      )}
      {check.removed && !confirmDelete && (
        <button type="button" onClick={() => setConfirmDelete(true)} data-testid="manual-delete"
          className="min-h-[48px] px-4 rounded-md border text-sm font-medium text-destructive touch-manipulation">Delete</button>
      )}
    </li>
  )
}

/** One evidence file: a picture opens in the row; anything else is saved. Fetched with the admin's sign-in, never by an address of its own. */
function EvidenceFile({ runId, file: f }) {
  const api = useApi()
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState(null)
  const [problem, setProblem] = useState(null)
  const path = '/platform/testing/manual/runs/' + runId + '/evidence/' + f.id
  useEffect(() => {
    if (!open || url) return
    let gone = false
    api.blob(path).then(b => { if (!gone) setUrl(URL.createObjectURL(b)) }).catch(err => setProblem(refusalWords(err, 'open')))
    return () => { gone = true }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  const image = isImage(f.type)
  return (
    <li data-testid="manual-evidence-file">
      <button type="button" data-testid="manual-evidence-open"
        onClick={() => { setProblem(null); if (image) setOpen(o => !o); else api.download(path, f.name).catch(err => setProblem(refusalWords(err, 'open'))) }}
        className="min-h-[48px] inline-flex items-center gap-2 text-left text-primary font-medium underline-offset-2 hover:underline touch-manipulation">
        {image ? <ImageIcon className="w-4 h-4 shrink-0" aria-hidden="true" /> : <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />}
        <span className="break-all">{f.name}</span>
        <span className="text-xs text-muted-foreground font-normal whitespace-nowrap">{sizeWords(f.size)}{image ? (open ? ', hide' : ', show') : ', save'}</span>
      </button>
      {open && (url
        ? <img src={url} alt={f.name} className="mt-1 max-h-96 max-w-full rounded-md border object-contain bg-muted/20" data-testid="manual-evidence-image" />
        : !problem && <p className="text-xs text-muted-foreground flex items-center gap-1"><Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" /> Opening</p>)}
      {problem && <p className="text-xs text-red-700" role="alert">{problem}</p>}
    </li>
  )
}
