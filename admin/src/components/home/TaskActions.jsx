// src/components/home/TaskActions.jsx
//
// The task store on Home and the phone's Today (Pepper-first step 5b,
// migration 278, POST /api/ops/tasks): under a task, More opens its actions,
// each with its own Save (Standard Design Rule 5):
//   Assign   pick a team member who can do it (GET /api/ops/tasks/people)
//   Snooze   a preset (shared/todayTasks.js SNOOZE_PRESETS) or a time today
//   Skip     a reason is required: one of SKIP_REASONS or the person's own
//            words (decision 7)
//   Done     only the kinds the feed can't see finish (MANUAL_DONE_KINDS)
// SetAside lists what is off today's list (skipped, snoozed, done by hand)
// with Bring back. SkippedToday is Home's small card of the day's skips by
// site for managers (GET /api/ops/skips; never who skipped: decision 8).

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { MoreHorizontal, UserRound, AlarmClock, SkipForward, CheckCircle2, X, Loader2, Undo2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, ErrorNote, Field, IconBtn, Pick, Section, inputCls, pickedCls } from '@/components/kit'
import { SNOOZE_PRESETS, SKIP_REASONS, MANUAL_DONE_KINDS, REASON_MAX } from '@shared/todayTasks.js'

/** Sends one change to a task and refreshes the feed. */
function useTaskChange(d) {
  const api = useApi()
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  async function send(body) {
    setBusy(true); setError(null)
    try {
      await api.post('/ops/tasks', { venue_id: d.venue.id, date: d.date, ...body })
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['ops-today'] }),
        qc.invalidateQueries({ queryKey: ['ops-skips'] }),
      ])
      return true
    } catch (e) {
      setError(e)
      return false
    } finally {
      setBusy(false)
    }
  }
  return { send, busy, error }
}

/** Who a task is given to, on its row. */
export function TaskOwner({ owner }) {
  if (!owner) return null
  return (
    <span className="inline-flex items-center gap-1 text-xs rounded-full border bg-muted/50 px-2 py-0.5 mt-1" data-testid="today-task-owner">
      <UserRound className="w-3.5 h-3.5" aria-hidden="true" /> {owner.me ? 'You' : owner.name}
    </span>
  )
}

/** The More button on a task row; `open` and `onToggle` come from the row. */
export function TaskMoreButton({ open, onToggle }) {
  return (
    <IconBtn icon={MoreHorizontal} label="More for this task" onClick={onToggle} aria-expanded={open} data-testid="today-task-more" className={cn('border bg-background', open && 'bg-accent')} />
  )
}

/** The actions under a task: Assign, Snooze, Skip (and Done where it applies), each saved on its own. */
export function TaskActions({ t, d, onClose }) {
  const [mode, setMode] = useState(null)
  const manualDone = MANUAL_DONE_KINDS.includes(t.kind)
  const change = useTaskChange(d)
  const tabs = [
    { value: 'assign', label: 'Give it to someone', icon: UserRound },
    ...(d.is_today ? [{ value: 'snooze', label: 'Later', icon: AlarmClock }] : []),
    { value: 'skip', label: 'Skip today', icon: SkipForward },
    ...(manualDone ? [{ value: 'done', label: 'Mark done', icon: CheckCircle2 }] : []),
  ].map(x => ({ ...x, testid: 'today-task-' + x.value }))
  const finish = ok => { if (ok) onClose() }
  return (
    <div className="w-full rounded-lg border bg-background p-3 space-y-3" data-testid="today-task-actions">
      <div className="flex items-start gap-2">
        <Choices value={mode} options={tabs} onChange={setMode} label="What to do with it" />
        <IconBtn icon={X} label="Close" onClick={onClose} className="ml-auto" />
      </div>
      {mode === 'assign' && <AssignForm t={t} d={d} change={change} onDone={finish} />}
      {mode === 'snooze' && <SnoozeForm t={t} change={change} onDone={finish} />}
      {mode === 'skip' && <SkipForm t={t} change={change} onDone={finish} />}
      {mode === 'done' && <DoneForm t={t} change={change} onDone={finish} />}
      {change.error && <div data-testid="today-task-error"><ErrorNote error={change.error} /></div>}
    </div>
  )
}

/** A few choices, each a button of its own that wraps on a phone: a reason is too long for Segmented. Tapping the picked one puts it back. */
function Choices({ value, options, onChange, label, testid }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map(({ value: v, label: words, icon: Icon, testid: id }) => (
        <Btn key={v} aria-pressed={value === v} onClick={() => onChange(value === v ? null : v)} data-testid={id || testid}
          className={cn('h-auto min-h-[48px] max-w-full shrink py-1.5 text-left', value === v && pickedCls)}>
          {Icon && <Icon className="w-4 h-4 shrink-0" />}{words}
        </Btn>
      ))}
    </div>
  )
}

const SaveButton = ({ busy, disabled, onClick, label = 'Save', testId }) =>
  <Btn kind="main" onClick={onClick} busy={busy} disabled={disabled} data-testid={testId}>{label}</Btn>

function AssignForm({ t, d, change, onDone }) {
  const api = useApi()
  const people = useQuery({
    queryKey: ['ops-task-people', d.venue.id, d.date, t.key],
    queryFn: () => api.get('/ops/tasks/people?venue_id=' + d.venue.id + '&date=' + d.date + '&key=' + encodeURIComponent(t.key)),
    staleTime: 60_000,
  })
  const [pick, setPick] = useState(t.owner?.id || '')
  const list = people.data?.people || []
  return (
    <div className="space-y-2" data-testid="today-assign">
      <Field label="Who does it" hint="Only people whose role can do it are here.">
        {people.isLoading ? <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />
          : <Pick value={pick} onChange={setPick} className="w-full" data-testid="today-assign-pick"
              options={[{ value: '', label: 'Nobody' }, ...list.map(p => ({ value: p.id, label: p.me ? p.name + ' (you)' : p.name }))]} />}
      </Field>
      <ErrorNote error={people.error} />
      <SaveButton busy={change.busy} disabled={pick === (t.owner?.id || '')} testId="today-assign-save"
        onClick={async () => onDone(await change.send({ key: t.key, action: 'assign', owner_id: pick || null }))} />
    </div>
  )
}

function SnoozeForm({ t, change, onDone }) {
  const [preset, setPreset] = useState(null)
  const [until, setUntil] = useState('')
  const ready = !!preset || /^\d{2}:\d{2}$/.test(until)
  return (
    <div className="space-y-2" data-testid="today-snooze">
      <Field group label="Take it off the list for">
        <span className="flex flex-wrap items-center gap-2 text-sm">
          <Choices value={preset} label="How long" onChange={k => { setPreset(k); setUntil('') }}
            options={SNOOZE_PRESETS.map(p => ({ value: p.key, label: p.label, testid: 'today-snooze-' + p.key }))} />
          or until
          <input type="time" value={until} onChange={e => { setUntil(e.target.value); setPreset(null) }} aria-label="Until" data-testid="today-snooze-until" className={cn(inputCls, 'w-auto')} />
        </span>
      </Field>
      <SaveButton busy={change.busy} disabled={!ready} label="Bring it back then" testId="today-snooze-save"
        onClick={async () => {
          const p = SNOOZE_PRESETS.find(x => x.key === preset)
          onDone(await change.send({ key: t.key, action: 'snooze', ...(p ? { minutes: p.minutes } : { until }) }))
        }} />
    </div>
  )
}

function SkipForm({ t, change, onDone }) {
  const [choice, setChoice] = useState(null)
  const [own, setOwn] = useState('')
  const reason = (choice === 'own' ? own : choice || '').replace(/\s+/g, ' ').trim()
  return (
    <div className="space-y-2" data-testid="today-skip">
      <Field group label="Why is it skipped today?" hint={t.compliance ? 'Kept with the day\'s records.' : null}>
        <Choices value={choice} label="Why" onChange={setChoice} testid="today-skip-reason"
          options={[...SKIP_REASONS, 'own'].map(x => ({ value: x, label: x === 'own' ? 'Something else' : x }))} />
      </Field>
      {choice === 'own' && (
        <textarea value={own} onChange={e => setOwn(e.target.value)} maxLength={REASON_MAX} rows={2} data-testid="today-skip-own"
          aria-label="Why" placeholder="Say why" className={cn(inputCls, 'h-auto py-2')} />
      )}
      <SaveButton busy={change.busy} disabled={!reason} label="Skip for today" testId="today-skip-save"
        onClick={async () => onDone(await change.send({ key: t.key, action: 'skip', reason }))} />
    </div>
  )
}

function DoneForm({ t, change, onDone }) {
  return (
    <div className="space-y-2" data-testid="today-done">
      <p className="text-sm">Mark it done for today. It comes back if it is still there tomorrow.</p>
      <SaveButton busy={change.busy} label="Mark done" testId="today-done-save"
        onClick={async () => onDone(await change.send({ key: t.key, action: 'done' }))} />
    </div>
  )
}

const ASIDE_WORDS = { skipped: 'Skipped', snoozed: 'Off the list', done: 'Done' }
const UNDO = { skipped: 'unskip', snoozed: 'unsnooze', done: 'undone' }

/** What is off today's list: skipped (with why), snoozed (until when), done by hand; each can be brought back. */
export function SetAside({ d }) {
  const change = useTaskChange(d)
  const [open, setOpen] = useState(false)
  const list = d.aside || []
  if (!list.length) return null
  return (
    <Section title={'Off today\'s list: ' + list.length} testid="today-aside" bodyClass={open ? 'p-0' : 'hidden'}
      actions={<Btn onClick={() => setOpen(!open)} aria-expanded={open} data-testid="today-aside-toggle">{open ? 'Hide' : 'Show'}</Btn>}>
      {open && (
        <ul className="divide-y bg-background">
          {list.map(t => (
            <li key={t.key} className="flex flex-wrap items-center gap-3 px-4 py-2" data-testid="today-aside-task" data-state={t.state}>
              <div className="flex-1 min-w-[10rem]">
                <p className="font-medium leading-snug">{t.title}</p>
                <p className="text-sm text-muted-foreground">
                  {ASIDE_WORDS[t.state]}{t.state === 'snoozed' && t.until_text ? ' ' + t.until_text : ''}{t.reason ? ': ' + t.reason : ''}
                </p>
              </div>
              {t.can_change && (
                <Btn disabled={change.busy} onClick={() => change.send({ key: t.key, action: UNDO[t.state] })} data-testid="today-aside-back"><Undo2 className="w-4 h-4" /> Bring back</Btn>
              )}
            </li>
          ))}
        </ul>
      )}
      {change.error && <div className="p-4"><ErrorNote error={change.error} /></div>}
    </Section>
  )
}

/** Home's "Skipped today": the day's skips with their reasons, by site, for managers (decision 8: never by person). */
export function SkippedToday() {
  const api = useApi()
  const q = useQuery({ queryKey: ['ops-skips'], queryFn: () => api.get('/ops/skips'), staleTime: 60_000, refetchInterval: 120_000 })
  const s = q.data
  if (!s?.can_see || !s.total) return null   // nothing skipped: nothing to read
  return (
    <Section title="Skipped today" testid="home-skipped" bodyClass="p-0">
        <ul className="divide-y bg-background">
          {s.sites.map(site => (
            <li key={site.venue_id} className="px-4 py-2" data-testid="home-skipped-site">
              <p className="text-sm font-semibold">{site.venue_name}</p>
              <ul className="mt-1 space-y-1">
                {site.skips.map(k => (
                  <li key={k.key} className="text-sm" data-testid="home-skipped-task">
                    <span className="font-medium">{k.title}</span>
                    <span className="text-muted-foreground">: {k.reason}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
    </Section>
  )
}
