// src/components/checklists/shared.jsx
//
// Pieces shared between the Checklists page's To do tab, the H&S Dashboard's
// checklist widget and the form sheet: all need the exact same tick-and-save
// panel for a single checklist occurrence, so it lives here once rather than
// being copied.

import { useState, useEffect, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, CheckCheck } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { cn } from '@/lib/utils'
import { format } from 'date-fns'
import { Btn, ErrorNote, Note, errorText, inputCls } from '@/components/kit'
import { useFormFill, FilledMark, filledClass } from '@/components/forms/fill'
import { doByWords, dueOn } from '../../../../shared/checklistDue.js'
import { shownTicks } from './checklistWords'

const NOTES_AUTOSAVE_DEBOUNCE_MS = 800

export const FREQUENCY_LABELS = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly' }

export function periodLabel(frequency, periodStart) {
  const d = new Date(periodStart + 'T12:00:00')
  if (frequency === 'monthly') return format(d, 'MMMM yyyy')
  if (frequency === 'weekly') return `Week of ${format(d, 'd MMM')}`
  return format(d, 'EEEE d MMM')
}

// Tick-list + notes for one checklist occurrence (a single day/week/month
// period of one template). Ticks and notes autosave. There is no separate
// "complete" step: the API marks the occurrence completed as soon as every
// task is ticked (and back to in progress when one is unticked). "Tick
// all" ticks every task in one save. Self-contained data fetching so it can
// be dropped into a modal (Checklists page) or a dashboard card (H&S
// Dashboard) without prop drilling. The host draws the checklist's name.
//
// `hideHeader` moves the Tick all action out of this component: the parent
// (the dashboard widget card's own title bar) gets
// `onStateChange({ isCompleted, isPending, tickAll, untickAll })` and
// renders a compact action there. Without `hideHeader`, the Tick all
// button sits above the list and `onStateChange` is unused.
//
// What is tapped or typed belongs to one checklist on one day: another day
// starts afresh, after what was typed here is sent.
export function ChecklistRunPanel(props) {
  return <Run key={props.template.id + ':' + props.date} {...props} />
}

function Run({ template, date, hideHeader = false, onStateChange }) {
  const api = useApi()
  const qc = useQueryClient()
  // Checklists = View: ticks and notes are shown, nothing can be changed.
  // Use (or Manage) ticks and writes notes.
  const readOnly = !usePermission('checklists').canUse
  // In a form sheet: what was saved, for the chat's summary (components/forms/fill.jsx).
  const fill = useFormFill()
  // Only what was done here and isn't kept yet: everything else on screen is
  // the list as the server has it, so somebody else's tick shows, and stays.
  const [tapped, setTapped] = useState({})     // task id -> ticked or not
  const [typed, setTyped] = useState(null)     // the notes as typed here, or null
  const [lost, setLost] = useState(null)       // what a save that failed held, in words

  const { data, isLoading, error } = useQuery({
    queryKey: ['checklist-instance', template.id, date],
    queryFn: () => api.get(`/checklists/instance?template_id=${template.id}&date=${date}`),
  })
  const items = data?.items ?? []
  const checks = shownTicks(items, data?.item_values ?? {}, tapped)
  const notes = typed ?? data?.instance?.notes ?? ''

  // Deliberately invalidates every cached DATE for this template, not just
  // the one just saved — a weekly/monthly instance is shared across many
  // calendar dates (all mapping to the same period_start server-side), so
  // saving on one date must not leave another already-visited date in the
  // same week/month showing stale, pre-save tick state.
  const refresh = () => {
    for (const key of ['checklists-due', 'dashboard-hs-status-today', 'dashboard-hs-status-week']) qc.invalidateQueries({ queryKey: [key] })
    return qc.invalidateQueries({ queryKey: ['checklist-instance', template.id] })
  }

  // ticks: { task id: ticked }, notes: the words; only what changed is sent.
  // One at a time (scope), so an untick can't overtake the tick before it.
  const left = useRef(0)         // saves not back yet
  const reads = useRef(0)
  const waiting = useRef(null)   // notes not sent yet
  const save = useMutation({
    scope: { id: 'checklist:' + template.id },
    onMutate: () => { left.current++; setLost(null) },
    mutationFn: ({ ticks = {}, notes: words }) => api.put('/checklists/instance', {
      template_id: template.id, date,
      items: Object.entries(ticks).map(([id, checked]) => ({ template_item_id: id, checked })),
      ...(words === undefined ? {} : { notes: words.trim() || null }),
    }),
    onSuccess: () => fill?.saved(template.name + ': ' + items.filter(it => checks[it.id]).length + ' of ' + items.length + ' ticked', 'checklist'),
    onError: (failed, { ticks = {}, notes: words }) => {
      const ids = Object.keys(ticks)
      setLost((words !== undefined ? "The notes weren't saved. "
        : ids.length > 1 ? ids.length + " ticks weren't saved. " : '"' + items.find(it => it.id === ids[0])?.label + "\" wasn't saved. ") + errorText(failed))
      // Sent again on leaving the box or closing the list.
      if (words !== undefined) waiting.current ??= words
    },
    onSettled: () => { left.current--; readAgain() },
  })
  // Once the last save is back and the list is read again, it is the truth: a
  // tick that wasn't kept goes back to how it was.
  async function readAgain() {
    const mine = ++reads.current
    await refresh()
    if (!left.current && mine === reads.current) setTapped({})
  }

  // Pepper's ticks (open_form's checklist values): the task is marked, not
  // ticked, until the person presses OK or ticks it themselves (both save).
  const pepperTicks = new Set((fill?.values?.ticked ?? []).map(t => t.id))
  const pepperTick = id => pepperTicks.has(id) && !checks[id] && fill.filled('ticked:' + id)

  // Pepper's notes show in an empty box, marked, until OK saves them or the person types.
  const pepperNotes = !readOnly && fill?.values?.notes && fill.filled('notes') && !notes ? fill.values.notes : null

  function tick(ticks) {
    if (!Object.keys(ticks).length) return
    setTapped(t => ({ ...t, ...ticks }))
    save.mutate({ ticks })
  }
  function toggleCheck(itemId, checked) {
    // Ticking a task Pepper marked is the person's own tick: the mark goes and it saves.
    if (pepperTick(itemId)) fill.clear('ticked:' + itemId)
    tick({ [itemId]: checked })
  }
  const setAll = checked => tick(Object.fromEntries(items.filter(it => checks[it.id] !== checked).map(it => [it.id, checked])))

  // Notes go a moment after the last letter, on leaving the box, and when the
  // list closes with some still waiting.
  const timer = useRef(null)
  function flushNotes() {
    clearTimeout(timer.current)
    const words = waiting.current
    waiting.current = null
    if (words !== null) save.mutate({ notes: words })
  }
  function handleNotesChange(value) {
    setTyped(value)
    waiting.current = value
    clearTimeout(timer.current)
    timer.current = setTimeout(flushNotes, NOTES_AUTOSAVE_DEBOUNCE_MS)
  }
  const flush = useRef(flushNotes)
  flush.current = flushNotes
  useEffect(() => () => flush.current(), [])

  const checkedCount = items.filter(it => checks[it.id]).length
  const totalCount = items.length
  // From the ticks on screen, so the header flips the moment the last box is
  // ticked rather than after the save comes back.
  const isCompleted = totalCount > 0 && checkedCount === totalCount

  // hideHeader means the parent (the H&S Dashboard widget card) draws its
  // own title bar and wants Tick all there — hand it what it needs.
  const all = useRef(setAll)
  all.current = setAll
  useEffect(() => {
    if (!hideHeader || !data) return
    onStateChange?.({
      isCompleted, isPending: save.isPending, hasItems: totalCount > 0, readOnly,
      tickAll: () => all.current(true),
      untickAll: () => all.current(false),
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hideHeader, !!data, isCompleted, totalCount, readOnly, save.isPending, data?.period_start, data?.instance?.id])

  return (
    <>
      <div className="flex items-center justify-between gap-3 mb-4">
        <p className="text-sm text-muted-foreground">
          {[periodLabel(template.frequency, data?.period_start ?? date), totalCount > 0 && checkedCount + ' of ' + totalCount + ' ticked',
            data?.template && doByWords(dueOn(data.template, date, isCompleted))].filter(Boolean).join(', ')}
        </p>
        {!hideHeader && !readOnly && totalCount > 0 && !isCompleted && (
          <Btn onClick={() => setAll(true)} disabled={save.isPending}><CheckCheck className="w-4 h-4" /> Tick all</Btn>
        )}
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground py-6">Loading…</p>
      ) : !data ? <ErrorNote error={error} /> : (
        <>
          {isCompleted && (
            <Note tone="done" className="mb-3">
              {data.instance?.status === 'completed'
                ? 'Done by ' + (data.instance.completed_by || 'someone') + (data.instance.completed_at ? ', ' + format(new Date(data.instance.completed_at), 'd MMM, HH:mm') : '') + '.'
                : 'All done.'}
            </Note>
          )}

          <ul className="border rounded-lg divide-y mb-3">
            {items.map(it => {
              const mine = !readOnly && pepperTick(it.id)
              return (
                <li key={it.id} className={cn('flex flex-wrap items-center gap-x-2', filledClass(fill, 'ticked:' + it.id, mine))}>
                  <label className={cn('flex-1 flex items-start gap-3 px-3 py-3 touch-manipulation min-h-[48px]', readOnly ? 'cursor-default' : 'cursor-pointer')}>
                    <input type="checkbox" checked={checks[it.id]} disabled={readOnly}
                      onChange={e => toggleCheck(it.id, e.target.checked)}
                      className="mt-0.5 w-5 h-5 shrink-0 touch-manipulation" />
                    <span className="text-sm leading-snug">{it.label}</span>
                  </label>
                  <FilledMark fill={fill} k={'ticked:' + it.id} has={mine} className="px-3 pb-2" onAccept={() => tick({ [it.id]: true })} />
                </li>
              )
            })}
          </ul>

          <label className="flex flex-wrap items-center gap-2 text-xs font-medium mb-1">Notes
            <FilledMark fill={fill} k="notes" has={!!pepperNotes}
              onAccept={() => { setTyped(pepperNotes); save.mutate({ notes: pepperNotes }) }} />
          </label>
          <textarea value={pepperNotes ?? notes} readOnly={readOnly}
            onChange={e => { if (pepperNotes) fill.clear('notes'); handleNotesChange(e.target.value) }}
            onBlur={flushNotes}
            rows={2}
            className={cn(inputCls, 'h-auto py-2.5 resize-none mb-4', filledClass(fill, 'notes', !!pepperNotes))} />

          <ErrorNote error={lost} />
        </>
      )}
    </>
  )
}

// The checklist action for a dashboard widget's own title bar, fed by
// ChecklistRunPanel's onStateChange (hideHeader mode): "Tick all" until
// every task is ticked, then an "All done" badge. Tapping the badge offers
// "Untick all" (confirmed), the way back from an accidental Tick all.
export function ChecklistHeaderAction({ state }) {
  const [confirmUntick, setConfirmUntick] = useState(false)
  useEffect(() => { if (!state?.isCompleted) setConfirmUntick(false) }, [state?.isCompleted])
  if (!state?.hasItems) return null
  // View only: just say whether it is done.
  if (state.readOnly) {
    return state.isCompleted
      ? <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 px-1.5 shrink-0"><Check className="w-3.5 h-3.5" /> All done</span>
      : null
  }

  if (!state.isCompleted) {
    return (
      <Btn kind="main" onClick={state.tickAll} disabled={state.isPending}>
        <CheckCheck className="w-3.5 h-3.5" /> Tick all
      </Btn>
    )
  }
  if (confirmUntick) {
    return (
      <div className="flex items-center gap-1 shrink-0">
        <Btn kind="quiet" onClick={() => { state.untickAll(); setConfirmUntick(false) }} disabled={state.isPending}>
          Untick all
        </Btn>
        <Btn onClick={() => setConfirmUntick(false)}>
          Cancel
        </Btn>
      </div>
    )
  }
  return (
    <Btn kind="quiet" onClick={() => setConfirmUntick(true)} title="Tap to untick all">
      <Check className="w-3.5 h-3.5" /> All done
    </Btn>
  )
}
