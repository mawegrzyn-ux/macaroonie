// src/pages/ReportSchedules.jsx
//
// Schedules (/reports/schedules): the reports emailed by themselves (api
// routes/reportSchedules.js). Each person sees their own; Manage on Reports
// adds Everyone's. `?report=<id>` narrows the list to one report's schedules
// (a report's More: Schedules of this report) and offers a new one for it.
//
// A schedule sends as its owner, with what the owner's role sees, checked at
// every run. Changing someone else's schedule (Manage) makes it the person's
// own: the window says so before Save. Pausing stops it (its owner, or
// Manage); Resume checks it again as its owner first. Send now sends it once,
// whatever its condition, without moving its next email. Each send is on Past
// runs (/reports/runs?schedule=<id>). The page's words are
// components/reports/scheduleWords.js.

import { useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, CalendarDays, History, Loader2, Pause, Pencil, Play, Plus, Send } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { Ask, Btn, Chip, ConfirmDelete, EmptyPage, Note, PageHeader, Segmented, ViewOnly, btnCls } from '@/components/kit'
import { answersNow } from '@/components/kit/rules'
import { Problems, reportPath, retryUnlessRefused } from '@/components/reports/shared'
import { ScheduleWindow } from '@/components/reports/ScheduleWindow'
import { LAST, choicesText, savedSentence, schedulesSentence, whenText } from '@/components/reports/scheduleWords'

const plural = (n, one, many) => (n === 1 ? '1 ' + one : n + ' ' + many)
const quiet = 'text-sm text-muted-foreground'

function ScheduleCard({ s, me, everyone, onEdit, onChanged }) {
  const api = useApi()
  const qc = useQueryClient()
  const [busy, setBusy] = useState(null)       // 'pause' | 'resume' | 'send' | 'delete'
  const [error, setError] = useState(null)     // { title, error }
  const [asking, setAsking] = useState(false)  // Send now: are you sure?
  const [sent, setSent] = useState(null)       // what Send now answered
  // Pause turns into Resume under the finger, and back: a double tap doesn't press both.
  const flippedAt = useRef(0)
  const flip = (...args) => { if (answersNow(flippedAt.current, Date.now())) act(...args).then(() => { flippedAt.current = Date.now() }) }
  const ref = '/reports/schedules/' + encodeURIComponent(s.id)

  const act = async (what, path, title) => {
    setBusy(what)
    setError(null)
    setSent(null)
    try {
      const out = await api.post(ref + path, {})
      setBusy(null)
      onChanged(out.schedule)
      return out
    } catch (e) {
      setBusy(null)
      setError({ title, error: e })
      // A send that failed still changed its last status: show it.
      qc.invalidateQueries({ queryKey: ['report-schedules'] })
      return null
    }
  }
  const send = async () => {
    setAsking(false)
    const out = await act('send', '/send', 'It wasn\'t sent')
    if (out) {
      setSent(out)
      qc.invalidateQueries({ queryKey: ['report-runs'] })
    }
  }
  const remove = async () => {
    setBusy('delete')
    setError(null)
    try {
      await api.delete(ref)
      qc.invalidateQueries({ queryKey: ['report-schedules'] })
    } catch (e) {
      setBusy(null)
      setError({ title: 'The schedule wasn\'t deleted', error: e })
    }
  }
  const edit = () => { setSent(null); setError(null); onEdit(s) }

  const outside = s.recipients.filter(r => r.outside).length
  const gone = s.recipients.filter(r => !r.outside && !r.on_team).length
  const last = s.last_status ? LAST[s.last_status] || { tone: 'plain', word: s.last_status } : null

  return (
    <li className="rounded-xl border bg-background overflow-hidden" data-testid="schedule-card" data-id={s.id} data-enabled={s.enabled ? '1' : '0'}>
      <div className="px-4 py-3 section-head flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold flex-1 min-w-[12rem] break-words" data-testid="schedule-name">{s.name || s.report.name}</h2>
        {s.sending && <Chip tone="info" testid="schedule-sending"><Loader2 className="w-3 h-3 mr-1 animate-spin" /> Sending now</Chip>}
        {!s.enabled && <Chip tone="due" testid="schedule-paused">Paused</Chip>}
        {(s.last_status === 'failed' || s.last_status === 'partly') && <Chip tone={last.tone} testid="schedule-last-chip">{last.word} last time</Chip>}
      </div>
      <div className="p-4 space-y-3">
        <div className="space-y-1">
          <p className="text-base" data-testid="schedule-sentence">{savedSentence(s, me)}</p>
          <p className={quiet} data-testid="schedule-timing">
            {s.enabled
              ? s.next_run_at ? <span data-testid="schedule-next">The next goes {whenText(s.next_run_at, s.time_zone)}.</span> : 'It never comes round.'
              : <span data-testid="schedule-paused-why">{s.paused_reason ? s.paused_reason + '.' : 'Nothing is sent until it is resumed.'}</span>}
            {last && (
              <span data-testid="schedule-last" data-status={s.last_status}>
                {' '}Last time{s.last_run_at ? ', ' + whenText(s.last_run_at, s.time_zone) : ''}: {last.word.toLowerCase()}{last.why ? ', ' + last.why : ''}.
                {s.failures > 1 && <span className="text-red-700"> Not sent the last {s.failures} times.</span>}
              </span>
            )}
          </p>
          {s.choices.length > 0 && <p className={quiet} data-testid="schedule-choices">{choicesText(s.choices)}</p>}
          {outside > 0 && (
            <p className={quiet} data-testid="schedule-outside">{plural(outside, 'address is', 'addresses are')} outside the team{s.personal_outside ? ', with people\'s details in their copies' : ''}.</p>
          )}
          {everyone && <p className={quiet} data-testid="schedule-owner">It sends as {s.mine ? 'you' : s.owner_email || 'someone on the team'}.</p>}
        </div>

        {s.last_error && (s.last_status === 'failed' || s.last_status === 'partly' || !s.enabled) && (
          <Note tone="late" testid="schedule-error">{s.last_error}</Note>
        )}
        {gone > 0 && (
          <Note testid="schedule-gone">{plural(gone, 'person', 'people')} it goes to {gone === 1 ? 'isn\'t' : 'aren\'t'} on the team any more, so they get nothing.</Note>
        )}

        {sent && (
          <div role="status" data-testid="schedule-sent" data-status={sent.status}>
            <Note tone={sent.status === 'partly' ? 'due' : 'done'}>
              {sent.status === 'partly' ? 'Sent to ' + sent.sent + ' of ' + sent.to + '. ' + (sent.error || '') : 'Sent to ' + plural(sent.sent, 'person', 'people') + '.'}
              {sent.kept ? ' The file is kept for you on Past runs.' : ''}
            </Note>
          </div>
        )}
        {error && <Problems error={error.error} title={error.title} />}

        {asking ? (
          <Ask title="Send it now?" text={'It goes to everyone it goes to, once' + (s.condition.when !== 'always' ? ', whatever its condition' : '') + '. Its usual times stay as they are.'}
            yes="Yes, send it" no="Not now" danger={false} onYes={send} onNo={() => setAsking(false)} testid="schedule-send" />
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {s.can_change && <Btn onClick={edit} disabled={!!busy} data-testid="schedule-edit"><Pencil className="w-4 h-4" /> Change</Btn>}
            {s.can_pause && s.enabled && (
              <Btn onClick={() => flip('pause', '/pause', 'It wasn\'t paused')} disabled={!!busy} busy={busy === 'pause'} data-testid="schedule-pause">{busy !== 'pause' && <Pause className="w-4 h-4" />} Pause</Btn>
            )}
            {s.can_change && !s.enabled && (
              <Btn onClick={() => flip('resume', '/resume', 'It wasn\'t resumed')} disabled={!!busy} busy={busy === 'resume'} data-testid="schedule-resume">{busy !== 'resume' && <Play className="w-4 h-4" />} Resume</Btn>
            )}
            {s.can_send && (
              <Btn onClick={() => { setSent(null); setAsking(true) }} disabled={!!busy || s.sending} busy={busy === 'send'} data-testid="schedule-send">{busy !== 'send' && <Send className="w-4 h-4" />} Send now</Btn>
            )}
            <Link to={'/reports/runs?schedule=' + encodeURIComponent(s.id)} data-testid="schedule-runs" className={btnCls('quiet')}><History className="w-4 h-4" /> Past runs</Link>
            {s.report.id && <Link to={reportPath(s.report.id)} data-testid="schedule-report" className={btnCls('quiet')}>Open the report</Link>}
            {s.can_delete && (
              <span className="ml-auto" data-testid="schedule-delete">
                <ConfirmDelete onConfirm={remove} disabled={!!busy || s.sending} label="Delete this schedule" confirmLabel="Yes, delete it" />
              </span>
            )}
          </div>
        )}
      </div>
    </li>
  )
}

function ReportSchedules() {
  const api = useApi()
  const qc = useQueryClient()
  const [search, setSearch] = useSearchParams()
  const perm = usePermission('reports')
  const { canUse, canManage } = perm
  const report = search.get('report') || ''
  const everyone = search.get('scope') === 'all' && canManage
  const change = patch => {
    const next = new URLSearchParams(search)
    for (const [k, v] of Object.entries(patch)) {
      if (v == null || v === '') next.delete(k)
      else next.set(k, v)
    }
    setSearch(next, { replace: true })
  }

  const query = new URLSearchParams()
  if (everyone) query.set('scope', 'all')
  if (report) query.set('report', report)
  const listQ = useQuery({
    queryKey: ['report-schedules', query.toString()],
    queryFn: () => api.get('/reports/schedules' + (query.toString() ? '?' + query : '')),
    retry: retryUnlessRefused,
    staleTime: 0,
    // A send in progress: look again in a moment.
    refetchInterval: q => (q.state.data?.schedules || []).some(s => s.sending) ? 5000 : false,
  })
  const reportQ = useQuery({
    queryKey: ['report', report],
    queryFn: () => api.get('/reports/' + encodeURIComponent(report)),
    enabled: !!report,
    retry: retryUnlessRefused,
  })
  const schedules = listQ.data?.schedules || []
  const [editing, setEditing] = useState(null)   // a schedule, or 'new'
  const [saved, setSaved] = useState(null)        // the schedule just saved

  const changed = next => {
    if (next) {
      qc.setQueryData(['report-schedules', query.toString()], old => old
        ? { ...old, schedules: old.schedules.map(x => (x.id === next.id ? next : x)) }
        : old)
    }
    qc.invalidateQueries({ queryKey: ['report-schedules'] })
  }
  const reportName = reportQ.data?.report?.name
  // Who is looking, for "you" among the people a schedule goes to.
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 60_000 })
  const canNew = !!report && canUse && !!reportQ.data?.report?.runs

  return (
    <div className="flex flex-col h-full overflow-hidden" data-testid="report-schedules-page">
      <PageHeader title="Schedules" says={<span data-testid="report-schedules-about">{listQ.data ? schedulesSentence(schedules, { everyone }) : ' '}</span>}>
        <ViewOnly perm={perm} level="canUse" />
        <Link to="/reports" data-testid="report-schedules-back" className={btnCls()}><ArrowLeft className="w-4 h-4" /> Reports</Link>
        {canNew && schedules.length > 0 && (
          <Btn kind="main" onClick={() => { setSaved(null); setEditing('new') }} data-testid="schedules-new"><Plus className="w-4 h-4" /> New schedule</Btn>
        )}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-4xl space-y-4">
          {canManage && (
            <Segmented value={everyone ? 'all' : 'mine'} onChange={v => change({ scope: v === 'all' ? 'all' : null })} label="Whose schedules"
              options={[{ value: 'mine', label: 'Mine', testid: 'schedules-mine' }, { value: 'all', label: 'Everyone\'s', testid: 'schedules-everyone' }]} />
          )}

          {report && (
            <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="schedules-narrowed">
              <span>Only the ones for <span className="font-semibold">{reportName || 'one report'}</span>.</span>
              <Btn kind="quiet" onClick={() => change({ report: null })} data-testid="schedules-show-all">Show every schedule</Btn>
            </div>
          )}

          {saved && (
            <div role="status" data-testid="schedules-saved">
              <Note tone="done">
                Saved. {savedSentence(saved, me?.email)}{' '}
                {saved.enabled && saved.next_run_at ? 'The next goes ' + whenText(saved.next_run_at, saved.time_zone) + '.' : saved.enabled ? '' : 'It is paused, so nothing is sent until it is resumed.'}
              </Note>
            </div>
          )}

          <Problems error={listQ.error || reportQ.error} title={listQ.error ? 'The schedules can\'t be shown' : 'That report can\'t be opened'} />
          {listQ.isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" data-testid="schedules-loading" />}

          {listQ.data && !schedules.length && (
            <EmptyPage icon={CalendarDays} testid="schedules-none" title={report ? (everyone ? 'This report isn\'t sent by itself yet' : 'You haven\'t scheduled this report yet') : 'Have a report sent to you'}
              text={canNew ? 'Pick the days, the time and who gets it. It then goes by itself, with the latest figures.'
                : 'Every Monday morning, say, with last week\'s figures.' + (canUse ? ' Open a report, tap More, then Schedule this report.' : ' Someone with Use on Reports can set one up.')}>
              {canNew
                ? <Btn kind="main" onClick={() => { setSaved(null); setEditing('new') }} data-testid="schedules-none-new"><Plus className="w-4 h-4" /> Schedule it</Btn>
                : canUse && <Link to="/reports" className={btnCls('main')}>Pick a report</Link>}
            </EmptyPage>
          )}

          {schedules.length > 0 && (
            <ul className="space-y-3" data-testid="schedules-list">
              {schedules.map(s => (
                <ScheduleCard key={s.id} s={s} me={me?.email} everyone={everyone} onChanged={changed}
                  onEdit={x => { setSaved(null); setEditing(x) }} />
              ))}
            </ul>
          )}
          {schedules.length > 0 && !report && canUse && (
            <p className={quiet}>To add one, open a report on <Link to="/reports" className="inline-block py-3.5 -my-3.5 underline underline-offset-2">Reports</Link>, tap More, then Schedule this report.</p>
          )}
        </div>
      </div>

      {editing && (
        <ScheduleWindow
          reportId={editing === 'new' ? report : editing.report.id}
          schedule={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={s => { setEditing(null); setSaved(s); changed(s) }} />
      )}
    </div>
  )
}

export default inRole('reports', 'Reports', ReportSchedules)
