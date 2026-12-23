// src/pages/Checklists.jsx
//
// Checklists (/checklists): a venue's own lists of jobs (opening, closing,
// cleaning), each done every day, week or month. Two tabs:
//   To do   the checklists due on a day; tapping one opens it to tick (Use)
//   Set up  the checklists themselves, in the order staff see them, and the
//           tasks on each (Manage)
// A tick saves by itself (components/checklists/shared.jsx). What the page
// says about the day is components/checklists/checklistWords.js.

import { useEffect, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, ChevronRight, ClipboardList, Loader2, Pencil } from 'lucide-react'
import { useApi } from '@/lib/api'
import { FREQUENCY_LABELS, periodLabel, ChecklistRunPanel } from '@/components/checklists/shared'
import { dueSentence, runState, whenWords } from '@/components/checklists/checklistWords'
import { HsSettingsButton, ClosedDayNotice } from '@/components/hs/HsSettings'
import { inRole } from '@/components/InRole'
import { usePermission } from '@/hooks/usePermission'
import { usePageVenue } from '@/components/layout/venue'
import { useVenueDay, NewDayNote } from '@/components/hs/venueDay'
import {
  Btn, Chip, ConfirmDelete, DateButton, Drawer, EmptyPage, ErrorNote, Field, IconBtn, Modal, PageHeader, Pick, SaveRow,
  SortableRows, Tabs, ViewOnly, inputCls,
} from '@/components/kit'

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const Spinner = () => <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />

// ── To do ────────────────────────────────────────────────────────────────────

function ToDo({ venueId, date, q, onSetUp }) {
  const [running, setRunning] = useState(null)
  const due = q.data ?? []
  if (q.isLoading) return <Spinner />
  if (q.error) return <ErrorNote error={q.error} />
  if (!due.length) {
    return (
      <EmptyPage icon={ClipboardList} title="No checklists here yet"
        text={onSetUp ? 'Opening, closing, cleaning: make a list of jobs once, and it is here to tick every day, week or month.' : 'Someone with Manage on Checklists can make the first one.'}>
        {onSetUp && <Btn kind="main" onClick={onSetUp}><Plus className="w-4 h-4" /> Make a checklist</Btn>}
      </EmptyPage>
    )
  }
  // Daily checklists on a day the venue is closed (H&S settings, follow the
  // opening days) go last, under their own heading; they can still be ticked.
  const groups = new Map()
  for (const d of due.filter(x => !x.not_required)) {
    const key = d.template.department || ''
    groups.set(key, [...(groups.get(key) ?? []), d])
  }
  const closed = due.filter(x => x.not_required)
  const named = [...groups.keys()].some(Boolean)
  return (
    <div className="space-y-5">
      <ClosedDayNotice venueId={venueId} date={date} />
      {[...groups, ...(closed.length ? [['Not needed: closed on this day', closed]] : [])].map(([name, rows]) => (
        <section key={name} className="space-y-2">
          {(named || rows === closed) && <h2 className="text-base font-extrabold">{name || 'Everyone'}</h2>}
          <div className="rounded-xl border bg-background divide-y overflow-hidden">
            {rows.map(d => {
              const s = runState(d)
              return (
                // kit-ok: a whole row that opens a checklist to tick
                <button key={d.template.id} type="button" onClick={() => setRunning(d.template)} data-testid="checklist-due"
                  className="w-full flex items-center gap-3 px-4 py-3 min-h-[64px] text-left hover:bg-muted touch-manipulation">
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold">{d.template.name}</span>
                    <span className="block text-sm text-muted-foreground">
                      {periodLabel(d.template.frequency, d.period_start)}{s.total ? ', ' + s.done + ' of ' + s.total + ' ticked' : ''}
                    </span>
                  </span>
                  <Chip tone={s.tone}>{s.label}</Chip>
                  <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                </button>
              )
            })}
          </div>
        </section>
      ))}
      {running && (
        <Modal title={running.name} onClose={() => setRunning(null)} dirty={false} testid="checklist-run"
          footer={<Btn onClick={() => setRunning(null)}>Close</Btn>}>
          <ChecklistRunPanel template={running} date={date} />
        </Modal>
      )}
    </div>
  )
}

// ── Set up ───────────────────────────────────────────────────────────────────

const blank = { name: '', department: '', frequency: 'daily', due_day_of_week: 1, due_day_of_month: 1 }
const shape = t => ({ name: t.name, department: t.department ?? '', frequency: t.frequency, due_day_of_week: t.due_day_of_week ?? 1, due_day_of_month: t.due_day_of_month ?? 1 })
const toSend = f => ({
  name: f.name.trim(), department: f.department.trim() || null, frequency: f.frequency,
  due_day_of_week: f.frequency === 'weekly' ? Number(f.due_day_of_week) : null,
  due_day_of_month: f.frequency === 'monthly' ? Number(f.due_day_of_month) : null,
})

function Details({ form, set, departments, focus }) {
  const days = Array.from({ length: 28 }, (_, i) => ({ value: i + 1, label: String(i + 1) }))
  return (
    <div className="space-y-4">
      <Field label="Name">
        <input value={form.name} onChange={e => set({ name: e.target.value })} autoFocus={focus} maxLength={200} placeholder="e.g. Kitchen opening" className={inputCls} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="How often">
          <Pick label="How often" value={form.frequency} onChange={v => set({ frequency: v })} className="w-full"
            options={Object.entries(FREQUENCY_LABELS).map(([value]) => ({ value, label: { daily: 'Every day', weekly: 'Every week', monthly: 'Every month' }[value] }))} />
        </Field>
        {form.frequency === 'weekly' && (
          <Field label="Best done by">
            <Pick label="Best done by" value={form.due_day_of_week} onChange={v => set({ due_day_of_week: v })} className="w-full" options={WEEKDAYS.map((label, value) => ({ value, label }))} />
          </Field>
        )}
        {form.frequency === 'monthly' && (
          <Field label="Best done by day">
            <Pick label="Best done by day" value={form.due_day_of_month} onChange={v => set({ due_day_of_month: v })} className="w-full" options={days} />
          </Field>
        )}
      </div>
      {form.frequency !== 'daily' && <p className="text-sm text-muted-foreground -mt-2">It can be ticked all {form.frequency === 'weekly' ? 'week' : 'month'}. The day is a reminder.</p>}
      <Field label="Who does it" hint="Lists with the same name here sit together.">
        <input value={form.department} onChange={e => set({ department: e.target.value })} maxLength={100} list="checklist-departments" placeholder="e.g. Kitchen, Bar, Front of house" className={inputCls} />
        <datalist id="checklist-departments">{departments.map(d => <option key={d} value={d} />)}</datalist>
      </Field>
    </div>
  )
}

function NewChecklist({ venueId, departments, onClose, onMade }) {
  const api = useApi()
  const [form, setForm] = useState(blank)
  const make = useMutation({ mutationFn: () => api.post('/checklists/templates', { venue_id: venueId, ...toSend(form) }), onSuccess: onMade })
  return (
    <Modal title="New checklist" onClose={onClose}
      footer={<><Btn kind="main" busy={make.isPending} disabled={!form.name.trim()} onClick={() => make.mutate()}>Next: its tasks</Btn><Btn onClick={onClose}>Cancel</Btn></>}>
      <Details form={form} set={p => setForm(f => ({ ...f, ...p }))} departments={departments} focus />
      <ErrorNote error={make.error} />
    </Modal>
  )
}

/** The tasks on a checklist. Each change here saves at once; the details below have their own Save. onHolds(true) while a task is typed and not added or saved. */
function Tasks({ template, onChanged, onHolds }) {
  const api = useApi()
  const qc = useQueryClient()
  const base = `/checklists/templates/${template.id}/items`
  const [label, setLabel] = useState('')
  const [paste, setPaste] = useState(null)      // null | the text
  const [editing, setEditing] = useState(null)  // { id, label }
  const holds = !!(label.trim() || paste?.trim() || editing)
  useEffect(() => onHolds(holds), [holds, onHolds])
  const q = useQuery({ queryKey: ['checklist-items', template.id], queryFn: () => api.get(base) })
  const items = q.data ?? []
  const done = () => { qc.invalidateQueries({ queryKey: ['checklist-items', template.id] }); onChanged() }
  const add = useMutation({
    // One at a time, in order: each takes the next place.
    mutationFn: async lines => { let n = items.length; for (const l of lines) await api.post(base, { label: l, sort_order: n++ }) },
    onSuccess: () => { setLabel(''); setPaste(null) },
    onSettled: done,
  })
  const change = useMutation({ mutationFn: ({ id, label: l }) => api.patch(`${base}/${id}`, { label: l }), onSuccess: () => { setEditing(null); done() } })
  const remove = useMutation({ mutationFn: id => api.delete(`${base}/${id}`), onSuccess: done })
  const order = useMutation({ mutationFn: ids => api.put(`${base}/reorder`, { ids }), onSettled: done })
  const lines = (paste ?? '').split('\n').map(l => l.trim()).filter(Boolean)
  return (
    <section className="space-y-3" data-testid="checklist-tasks">
      <div>
        <h3 className="text-base font-extrabold">Tasks</h3>
        <p className="text-sm text-muted-foreground">In the order staff see them: drag to move one. Changes here save at once.</p>
      </div>
      {q.isLoading ? <Spinner /> : items.length > 0 && (
        <SortableRows items={items} onReorder={ids => order.mutate(ids)} renderItem={it => editing?.id === it.id ? (
          <form className="flex-1 flex flex-wrap items-center gap-2 py-1" onSubmit={e => { e.preventDefault(); if (editing.label.trim()) change.mutate({ id: it.id, label: editing.label.trim() }) }}>
            <input value={editing.label} onChange={e => setEditing({ ...editing, label: e.target.value })} autoFocus maxLength={300} aria-label="Task" className={inputCls + ' flex-1 min-w-[12rem]'} />
            <Btn type="submit" kind="main" busy={change.isPending} disabled={!editing.label.trim()}>Save</Btn>
            <Btn onClick={() => setEditing(null)}>Cancel</Btn>
          </form>
        ) : (
          <div className="flex items-center gap-1">
            <span className="flex-1 min-w-0 text-sm py-2">{it.label}</span>
            <IconBtn icon={Pencil} label={'Change ' + it.label} onClick={() => setEditing({ id: it.id, label: it.label })} />
            <ConfirmDelete label={'Delete ' + it.label} disabled={remove.isPending} onConfirm={() => remove.mutate(it.id)} />
          </div>
        )} />
      )}
      {paste == null ? (
        <>
          <form className="flex gap-2" onSubmit={e => { e.preventDefault(); if (label.trim()) add.mutate([label.trim()]) }}>
            <input value={label} onChange={e => setLabel(e.target.value)} maxLength={300} aria-label="A new task" placeholder="e.g. Check the fridge temperatures" className={inputCls + ' flex-1'} />
            <Btn type="submit" busy={add.isPending} disabled={!label.trim()}><Plus className="w-4 h-4" /> Add task</Btn>
          </form>
          <Btn kind="quiet" onClick={() => setPaste('')}>Paste a whole list</Btn>
        </>
      ) : (
        <div className="space-y-2">
          <Field label="One task on each line">
            <textarea value={paste} onChange={e => setPaste(e.target.value)} rows={6} autoFocus className={inputCls + ' h-auto py-2 resize-y'}
              placeholder={'Switch on the equipment and check it works\nCheck use-by dates and move older stock forward\nRestock blue paper'} />
          </Field>
          <div className="flex gap-2">
            <Btn kind="main" busy={add.isPending} disabled={!lines.length} onClick={() => add.mutate(lines)}>{lines.length > 1 ? 'Add ' + lines.length + ' tasks' : 'Add it'}</Btn>
            <Btn onClick={() => setPaste(null)}>Cancel</Btn>
          </div>
        </div>
      )}
      <ErrorNote error={add.error || change.error || remove.error || order.error || q.error} />
    </section>
  )
}

/** One checklist: what it is (with its Save), its tasks, and Delete. */
function ChecklistDrawer({ template, departments, onChanged, onClose }) {
  const api = useApi()
  const [form, setForm] = useState(() => shape(template))
  const [saved, setSaved] = useState(() => shape(template))
  const [taskHeld, setTaskHeld] = useState(false)
  const dirty = JSON.stringify(toSend(form)) !== JSON.stringify(toSend(saved))
  const save = useMutation({
    mutationFn: f => api.patch(`/checklists/templates/${template.id}`, toSend(f)),
    // What was sent, not what is in the boxes now: they may have changed while it was on its way.
    onSuccess: (_, sent) => { setSaved(sent); onChanged() },
  })
  const remove = useMutation({ mutationFn: () => api.delete(`/checklists/templates/${template.id}`), onSuccess: () => { onChanged(); onClose() } })
  return (
    <Drawer title={saved.name} subtitle={whenWords({ ...toSend(saved) })} onClose={onClose} dirty={dirty || taskHeld}>
      <div className="space-y-6">
        <Tasks template={template} onChanged={onChanged} onHolds={setTaskHeld} />
        <section className="space-y-4 border-t pt-5">
          <h3 className="text-base font-extrabold">About this checklist</h3>
          <Details form={form} set={p => setForm(f => ({ ...f, ...p }))} departments={departments} />
          <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate(form)} disabled={!form.name.trim()} />
        </section>
        <section className="border-t pt-5 space-y-2">
          <ConfirmDelete big text="Delete this checklist" onConfirm={() => remove.mutate()} disabled={remove.isPending} message="It goes from every day's list." />
          <ErrorNote error={remove.error} />
        </section>
      </div>
    </Drawer>
  )
}

function SetUp({ venueId, making, onMaking }) {
  const api = useApi()
  const qc = useQueryClient()
  const [open, setOpen] = useState(null)
  const q = useQuery({ queryKey: ['checklist-templates', venueId], queryFn: () => api.get(`/checklists/templates?venue_id=${venueId}`) })
  const list = q.data ?? []
  const changed = () => { qc.invalidateQueries({ queryKey: ['checklist-templates'] }); qc.invalidateQueries({ queryKey: ['checklists-due'] }) }
  const order = useMutation({ mutationFn: ids => api.put('/checklists/templates/reorder', { venue_id: venueId, ids }), onSettled: changed })
  const departments = [...new Set(list.map(t => t.department).filter(Boolean))].sort()
  return (
    <div className="space-y-3">
      {q.isLoading ? <Spinner /> : q.error ? <ErrorNote error={q.error} /> : !list.length ? (
        <EmptyPage icon={ClipboardList} title="No checklists here yet" text="Make one for each round of jobs: opening the kitchen, closing the bar, the weekly deep clean.">
          <Btn kind="main" onClick={() => onMaking(true)}><Plus className="w-4 h-4" /> Make a checklist</Btn>
        </EmptyPage>
      ) : (
        <>
          <SortableRows items={list} onReorder={ids => order.mutate(ids)} renderItem={t => (
            // kit-ok: a whole row that opens a checklist
            <button type="button" onClick={() => setOpen(t)} data-testid="checklist-row" className="w-full flex items-center gap-3 px-2 py-2 min-h-[56px] text-left rounded-lg hover:bg-muted touch-manipulation">
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-semibold">{t.name}</span>
                <span className="block text-sm text-muted-foreground">{[whenWords(t), t.department].filter(Boolean).join(', ')}</span>
              </span>
              {t.item_count ? <span className="text-sm text-muted-foreground">{t.item_count} {t.item_count === 1 ? 'task' : 'tasks'}</span> : <Chip tone="due">No tasks yet</Chip>}
              <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
            </button>
          )} />
          <p className="text-sm text-muted-foreground">Tap one to change it or its tasks. Drag them into the order staff see.</p>
          <ErrorNote error={order.error} />
        </>
      )}
      {making && <NewChecklist venueId={venueId} departments={departments} onClose={() => onMaking(false)} onMade={t => { changed(); onMaking(false); setOpen(t) }} />}
      {open && <ChecklistDrawer key={open.id} template={open} departments={departments} onChanged={changed} onClose={() => setOpen(null)} />}
    </div>
  )
}

// ── The page ─────────────────────────────────────────────────────────────────

function Checklists() {
  const api = useApi()
  const perm = usePermission('checklists')
  const { data: venues = [] } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const [venueId] = usePageVenue(venues)
  const day = useVenueDay(venues.find(v => v.id === venueId))
  const { date } = day
  const [tab, setTab] = useState('todo')
  const [making, setMaking] = useState(false)
  const shown = perm.canManage ? tab : 'todo'
  const due = useQuery({
    queryKey: ['checklists-due', venueId, date],
    queryFn: () => api.get(`/checklists/due?venue_id=${venueId}&date=${date}`),
    enabled: !!venueId,
  })
  const says = shown === 'setup' ? 'The lists of jobs for this venue, and the tasks on each.' : due.data ? dueSentence(due.data) : ' '
  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Checklists" says={says}>
        <ViewOnly perm={perm} level="canUse" />
        {shown === 'todo' && <DateButton value={date} onChange={day.pick} label="Day" text={date === day.today ? 'Today' : undefined} />}
        <HsSettingsButton venueId={venueId || null} />
        {shown === 'setup' && <Btn kind="main" onClick={() => setMaking(true)}><Plus className="w-4 h-4" /> New checklist</Btn>}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-3xl space-y-4">
          {perm.canManage && <Tabs value={shown} onChange={setTab} label="Checklists" tabs={[{ key: 'todo', label: 'To do' }, { key: 'setup', label: 'Set up' }]} />}
          {!venueId ? (venues.length ? null : <EmptyPage icon={ClipboardList} title="Add a venue first" text="Each venue has its own checklists." />)
            : shown === 'todo' ? (
              <>
                <NewDayNote day={day} />
                <ToDo venueId={venueId} date={date} q={due} onSetUp={perm.canManage ? () => { setTab('setup'); setMaking(true) } : null} />
              </>
            )
            : <SetUp key={venueId} venueId={venueId} making={making} onMaking={setMaking} />}
        </div>
      </div>
    </div>
  )
}

export default inRole('checklists', 'Checklists', Checklists)
