// src/pages/IssueLog.jsx
//
// Report a problem (/issues, module issue_log): anyone with Manage says what
// is wrong in a few words, and everyone sees what became of it. A platform
// admin answers here (where it stands, what became of it), puts one on the
// Backlog, and can look at every restaurant group's. The words are
// components/platform/feedbackWords.js; the priority is worked out by the API
// from how many it stops and how soon it is needed.

import { useEffect, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, ChevronRight, Loader2, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import {
  answerWords, CATEGORIES, dayWords, IMPACTS, isOpenProblem, PRIORITY, priorityOf, PROBLEM_STATUS, problemsIn, problemsSentence, URGENCIES, wordOf,
} from '@/components/platform/feedbackWords'
import {
  Btn, Chip, Drawer, EmptyPage, ErrorNote, Field, Modal, Note, PageHeader, Pick, SaveRow, Segmented, Tabs, ViewOnly, inputCls,
} from '@/components/kit'

// The API sends 50 unless it is asked for more.
const MOST = 200

function ReportProblem({ onClose, onSent }) {
  const api = useApi()
  const qc = useQueryClient()
  const [title, setTitle] = useState('')
  const [desc, setDesc] = useState('')
  const [category, setCategory] = useState('incident')
  const [impact, setImpact] = useState('low')
  const [urgency, setUrgency] = useState('low')
  const send = useMutation({
    mutationFn: () => api.post('/issues', { title: title.trim(), description: desc.trim() || null, category, impact, urgency }),
    onSuccess: row => { qc.invalidateQueries({ queryKey: ['issues'] }); onSent(row) },
  })
  const priority = PRIORITY[priorityOf(impact, urgency)]
  return (
    <Modal title="Report a problem" onClose={onClose} dirty={!!(title.trim() || desc.trim())}
      footer={<>
        <Btn kind="main" type="submit" form="report-problem" busy={send.isPending} disabled={!title.trim()}>Send the report</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>}>
      <form id="report-problem" className="space-y-4" onSubmit={e => { e.preventDefault(); if (title.trim() && !send.isPending) send.mutate() }}>
        <Field label="What is wrong?">
          <input value={title} onChange={e => setTitle(e.target.value)} maxLength={300} className={inputCls} placeholder="e.g. The kitchen printer stopped at lunch" />
        </Field>
        <Field label="Anything that helps us find it (optional)">
          <textarea value={desc} onChange={e => setDesc(e.target.value)} rows={4} className={cn(inputCls, 'h-auto py-2')} placeholder="Which venue, when it started, what you had just done" />
        </Field>
        <Field label="What is it?"><Pick value={category} onChange={setCategory} options={CATEGORIES} className="w-full" /></Field>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Who does it stop?"><Pick value={impact} onChange={setImpact} options={IMPACTS} className="w-full" /></Field>
          <Field label="When do you need it?"><Pick value={urgency} onChange={setUrgency} options={URGENCIES} className="w-full" /></Field>
        </div>
        <p className="text-sm text-muted-foreground flex items-center gap-2">We will treat it as <Chip tone={priority.tone}>{priority.label}</Chip></p>
        <ErrorNote error={send.error} />
      </form>
    </Modal>
  )
}

function Fact({ label, children }) {
  return (
    <div className="flex flex-wrap gap-x-3 py-2 text-sm">
      <dt className="w-40 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="flex-1 min-w-[10rem] font-medium">{children}</dd>
    </div>
  )
}

/** What a platform admin answers, with its own Save. */
function Answer({ issue, onDirty }) {
  const api = useApi()
  const qc = useQueryClient()
  const [status, setStatus] = useState(issue.status)
  const [notes, setNotes] = useState(issue.resolution_notes ?? '')
  const dirty = status !== issue.status || (notes || null) !== (issue.resolution_notes || null)
  const change = row => qc.setQueriesData({ queryKey: ['issues'] }, list => (Array.isArray(list) ? list.map(i => (i.id === row.id ? { ...i, ...row } : i)) : list))
  const refresh = () => qc.invalidateQueries({ queryKey: ['issues'] })
  const save = useMutation({
    mutationFn: () => api.patch('/issues/' + issue.id, { status, resolution_notes: notes || null }),
    onSuccess: change,
    onSettled: refresh,
  })
  const promote = useMutation({
    mutationFn: () => api.post('/issues/' + issue.id + '/promote'),
    onSuccess: r => { change(r.issue); qc.invalidateQueries({ queryKey: ['backlog'] }) },
    onSettled: refresh,
  })
  useEffect(() => { onDirty(dirty) }, [dirty, onDirty])
  return (
    <div className="rounded-xl bg-accent p-4 space-y-4">
      <h3 className="text-base font-bold">Your answer</h3>
      <Field label="Where it stands">
        <Pick value={status} onChange={setStatus} options={Object.entries(PROBLEM_STATUS).map(([value, s]) => ({ value, label: s.label }))} className="w-full" />
      </Field>
      <Field label="What became of it" hint="The restaurant group reads this.">
        <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={4} className={cn(inputCls, 'h-auto py-2')} />
      </Field>
      <SaveRow dirty={dirty} mutation={save} mine={!(save.isSuccess && dirty)} onSave={() => save.mutate()} label="Save changes" />
      <div className="border-t pt-4 space-y-2">
        {issue.promoted_to_backlog_id
          ? <p className="text-sm">It is on the Backlog.</p>
          : <Btn busy={promote.isPending} onClick={() => promote.mutate()}>Put it on the Backlog</Btn>}
        <ErrorNote error={promote.error} />
      </div>
    </div>
  )
}

function Problem({ issue, onClose, isPlatformAdmin }) {
  const [dirty, setDirty] = useState(false)
  return (
    <Drawer title={issue.title} onClose={onClose} dirty={dirty}>
      <div className="flex flex-wrap gap-2">
        <Chip tone={PROBLEM_STATUS[issue.status]?.tone}>{PROBLEM_STATUS[issue.status]?.label ?? issue.status}</Chip>
        <Chip tone={PRIORITY[issue.priority]?.tone}>{PRIORITY[issue.priority]?.label ?? issue.priority}</Chip>
      </div>
      {issue.description && <p className="text-base whitespace-pre-wrap break-words">{issue.description}</p>}
      {!isPlatformAdmin && (
        <div className="rounded-xl bg-accent p-4 space-y-1">
          <h3 className="text-base font-bold">What became of it</h3>
          <p className="text-sm whitespace-pre-wrap break-words">{answerWords(issue)}</p>
        </div>
      )}
      <dl className="divide-y">
        {issue.tenant_name && <Fact label="From">{issue.tenant_name}</Fact>}
        <Fact label="Reported">{dayWords(issue.created_at)}</Fact>
        {issue.resolved_at && !isOpenProblem(issue) && <Fact label="Finished">{dayWords(issue.resolved_at)}</Fact>}
        <Fact label="What it is">{wordOf(CATEGORIES, issue.category)}</Fact>
        <Fact label="Who it stops">{wordOf(IMPACTS, issue.impact)}</Fact>
        <Fact label="Needed">{wordOf(URGENCIES, issue.urgency)}</Fact>
        {issue.promoted_to_backlog_id && !isPlatformAdmin && <Fact label="Being built">It is on our list of work.</Fact>}
      </dl>
      {isPlatformAdmin && <Answer issue={issue} onDirty={setDirty} />}
    </Drawer>
  )
}

function IssueLog() {
  const api = useApi()
  const perm = usePermission('issue_log')
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 120_000 })
  const isPlatformAdmin = me?.is_platform_admin ?? false
  // Platform admins: this restaurant group's problems, or every group's.
  const [allGroups, setAllGroups] = useState(false)
  const everyGroup = isPlatformAdmin && allGroups
  const [view, setView] = useState('open')
  const [adding, setAdding] = useState(false)
  const [sent, setSent] = useState(null)
  const [openId, setOpenId] = useState(null)

  const { data: issues, isLoading, error } = useQuery({
    queryKey: ['issues', 'all', everyGroup],
    queryFn: () => api.get('/issues?limit=' + MOST + (everyGroup ? '&scope=all' : '')),
    enabled: !!me,
  })
  const shown = problemsIn(issues || [], view)
  const open = issues?.find(i => i.id === openId)
  const scope = (
    <Segmented value={allGroups} label="Whose problems" onChange={v => { setAllGroups(v); setOpenId(null) }}
      options={[{ value: false, label: 'This restaurant group' }, { value: true, label: 'All restaurant groups' }]} />
  )
  const add = <Btn kind="main" onClick={() => { setSent(null); setAdding(true) }}><Plus className="w-4 h-4" /> Report a problem</Btn>

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Report a problem" says={issues ? problemsSentence(issues) : ' '}>
        <ViewOnly perm={perm} />
        {perm.canManage && issues?.length > 0 && add}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-4xl space-y-4">
          {sent && <Note tone="done" testid="problem-sent">Sent. &quot;{sent.title}&quot; is in the list below, and this page says what becomes of it.</Note>}
          <ErrorNote error={error} />
          {isPlatformAdmin && !issues?.length && scope}
          {isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
          {issues && !issues.length && (
            <EmptyPage icon={AlertCircle} title="No problems reported" text="Something broken, or not working the way it should? Say so in a few words and we look into it.">
              {perm.canManage && add}
            </EmptyPage>
          )}
          {issues?.length > 0 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Tabs value={view} onChange={v => { setSent(null); setView(v) }} label="Problems" testid="problem-tabs"
                  tabs={[{ key: 'open', label: 'Open', count: problemsIn(issues, 'open').length }, { key: 'done', label: 'Finished' }, { key: 'all', label: 'All' }]} />
                {isPlatformAdmin && scope}
              </div>
              {!shown.length && <p className="text-sm text-muted-foreground">{view === 'open' ? 'Nothing is open.' : 'Nothing is finished yet.'}</p>}
              {shown.length > 0 && (
                <div className="rounded-xl border divide-y overflow-hidden" data-testid="problem-list">
                  {shown.map(issue => (
                    // kit-ok: the whole row opens the problem
                    <button key={issue.id} type="button" onClick={() => setOpenId(issue.id)} data-testid="problem-row"
                      className="w-full min-h-[64px] px-4 py-3 flex items-center gap-3 text-left bg-background hover:bg-accent touch-manipulation">
                      <span className="flex-1 min-w-0">
                        <span className="block text-base font-semibold break-words">{issue.title}</span>
                        <span className="block text-sm text-muted-foreground">
                          Reported {dayWords(issue.created_at)}{everyGroup && issue.tenant_name ? ' by ' + issue.tenant_name : ''}
                        </span>
                      </span>
                      {isOpenProblem(issue) && ['p1', 'p2'].includes(issue.priority) && <Chip tone={PRIORITY[issue.priority].tone}>{PRIORITY[issue.priority].label}</Chip>}
                      <Chip tone={PROBLEM_STATUS[issue.status]?.tone}>{PROBLEM_STATUS[issue.status]?.label ?? issue.status}</Chip>
                      <ChevronRight className="w-5 h-5 shrink-0 text-muted-foreground" />
                    </button>
                  ))}
                </div>
              )}
              {issues.length >= MOST && <p className="text-sm text-muted-foreground">Only the newest {MOST} are shown.</p>}
            </>
          )}
        </div>
      </div>
      {adding && <ReportProblem onClose={() => setAdding(false)} onSent={row => { setAdding(false); setView('open'); setSent(row) }} />}
      {open && <Problem key={open.id} issue={open} onClose={() => setOpenId(null)} isPlatformAdmin={isPlatformAdmin} />}
    </div>
  )
}

export default inRole('issue_log', 'Report a problem', IssueLog)
