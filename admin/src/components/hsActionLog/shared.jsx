// src/components/hsActionLog/shared.jsx
//
// H&S Action Log — general facilities/compliance to-do list per venue
// (repairs, records, training, cleaning), migrated from the legacy
// spreadsheet's "ActionLog" tab. HSActionLogPanel is the one implementation
// reused by both the standalone page (HSActionLog.jsx) and the H&S
// Dashboard's action_log widget — same convention as the other
// food-safety/checklist shared panels.

import { useEffect, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Pencil, Loader2, Paperclip, X, Tags, ClipboardCheck } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyFieldset, ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import { MediaLibraryModal } from '@/components/media/MediaLibrary'
import { useFormFill, FilledMark, filledClass } from '@/components/forms/fill'
import {
  Btn, Chip, ConfirmDelete, DateButton, EmptyPage, ErrorNote, Field, IconBtn, Modal, Pick, Segmented, SortableRows, btnCls, inputCls,
} from '@/components/kit'
import { cn } from '@/lib/utils'
import { PRIORITIES, isLate, isToday } from './actionWords'

const todayStr = () => format(new Date(), 'yyyy-MM-dd')

// ── Entry add/edit modal ─────────────────────────────────────────

// A new entry in a form sheet Pepper filled (fill, components/forms/fill.jsx)
// starts from Pepper's values (task, details, category by name, priority,
// assigned to, due date, notes), each marked until the person changes it or
// presses OK; `day` is the sheet's day (the date raised).
function EntryModal({ initial, venueId, categories, onClose, onSave, onDelete, isSaving, error, readOnly, fill = null, day = null }) {
  const v = (!initial && fill?.values) || {}
  const f = initial ? null : fill
  const has = key => v[key] !== undefined && v[key] !== null
  const pepperCat = has('category')
    ? categories.find(c => c.name.toLowerCase() === String(v.category).toLowerCase())
      || categories.find(c => c.name.toLowerCase().includes(String(v.category).toLowerCase()))
    : null
  const [categoryId, setCategoryId] = useState(initial?.category_id ?? pepperCat?.id ?? '')
  const [loggedDate, setLoggedDate] = useState(initial?.logged_date ?? day ?? todayStr())
  const [task, setTask] = useState(initial?.task ?? v.task ?? '')
  const [details, setDetails] = useState(initial?.details ?? v.details ?? '')
  const [assignedTo, setAssignedTo] = useState(initial?.assigned_to ?? v.assigned_to ?? '')
  const [dueDate, setDueDate] = useState(initial?.due_date ?? v.due_date ?? '')
  const [priority, setPriority] = useState(initial?.priority ?? v.priority ?? 'medium')
  const [notes, setNotes] = useState(initial?.notes ?? v.notes ?? '')
  // A field the person changes loses Pepper's mark, and goes into the draft.
  const edit = (key, set, asValue = x => x) => x => { set(x); f?.clear(key); f?.change(key, asValue(x)) }
  const mark = (key, ok = has(key)) => <FilledMark fill={f} k={key} has={ok} />
  const tint = (key, ok = has(key)) => filledClass(f, key, ok)
  const [attachmentMediaId, setAttachmentMediaId] = useState(initial?.attachment_media_id ?? null)
  const [attachmentUrl, setAttachmentUrl] = useState(initial?.attachment_url ?? null)
  const [pickerOpen, setPickerOpen] = useState(false)

  function submit(e) {
    e?.preventDefault()
    if (!task.trim()) return
    onSave({
      venue_id:            venueId,
      category_id:         categoryId || null,
      logged_date:         loggedDate,
      task:                task.trim(),
      details:             details.trim() || null,
      assigned_to:         assignedTo.trim() || null,
      due_date:            dueDate || null,
      priority,
      notes:               notes.trim() || null,
      attachment_media_id: attachmentMediaId,
    })
  }

  const label = (words, key, ok) => <span className="inline-flex flex-wrap items-center gap-2">{words} {mark(key, ok)}</span>
  return (
    <Modal title={readOnly ? initial.task : initial ? 'Change this job' : 'Add a job'} onClose={onClose} testid="hs-action"
      footer={readOnly ? <Btn onClick={onClose}>Close</Btn> : <>
        <Btn kind="main" busy={isSaving} disabled={!task.trim()} onClick={submit} data-testid="hs-action-save">Save</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
        {initial && onDelete && <span className="ml-auto"><ConfirmDelete big label="Delete this job" onConfirm={() => onDelete(initial.id)} /></span>}
      </>}>
      <form onSubmit={submit} className="space-y-4">
        <ReadOnlyFieldset disabled={readOnly} className="space-y-4">
          <Field label={label('What needs doing', 'task')}>
            <input value={task} onChange={e => edit('task', setTask)(e.target.value)} autoFocus={!readOnly}
              placeholder="e.g. Mend the hinge on the kitchen door" className={cn(inputCls, tint('task'))} />
          </Field>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label={label('How important', 'priority')}>
              <Pick label="How important" value={priority} onChange={edit('priority', setPriority)} className={cn('w-full', tint('priority'))}
                options={Object.entries(PRIORITIES).map(([value, p]) => ({ value, label: p.label }))} />
            </Field>
            <Field group label={label('Do it by', 'due_date')}>
              <span className="flex items-center gap-1">
                <DateButton label="Do it by" value={dueDate} onChange={edit('due_date', setDueDate)} placeholder="No date" className={cn('flex-1', tint('due_date'))} />
                {dueDate && <IconBtn icon={X} label="No date" onClick={() => edit('due_date', setDueDate)('')} />}
              </span>
            </Field>
            <Field label={label('Who will do it', 'assigned_to')}>
              <input value={assignedTo} onChange={e => edit('assigned_to', setAssignedTo)(e.target.value)} placeholder="e.g. Mike" className={cn(inputCls, tint('assigned_to'))} />
            </Field>
            <Field label={label('Category', 'category', !!pepperCat)}>
              <Pick label="Category" value={categoryId} onChange={edit('category', setCategoryId, id => categories.find(c => c.id === id)?.name ?? null)} className={cn('w-full', tint('category', !!pepperCat))}
                options={[{ value: '', label: 'None' }, ...categories.map(c => ({ value: c.id, label: c.name }))]} />
            </Field>
          </div>
          <Field label={label('Details', 'details')}>
            <textarea value={details} onChange={e => edit('details', setDetails)(e.target.value)} rows={2} className={cn(inputCls, 'h-auto py-2 resize-y', tint('details'))} />
          </Field>
          <Field label={label('Notes on how it is going', 'notes')}>
            <textarea value={notes} onChange={e => edit('notes', setNotes)(e.target.value)} rows={2} placeholder="What was ordered, who to chase" className={cn(inputCls, 'h-auto py-2 resize-y', tint('notes'))} />
          </Field>
          <Field group label="Raised on">
            <DateButton label="Raised on" value={loggedDate} onChange={v => v && setLoggedDate(v)} />
          </Field>
        </ReadOnlyFieldset>
        <Field group label="Photo">
          {attachmentUrl ? (
            <span className="flex items-center gap-1">
              <a href={attachmentUrl} target="_blank" rel="noreferrer" className={btnCls('plain')}><Paperclip className="w-4 h-4" /> See the photo</a>
              {!readOnly && <IconBtn icon={X} label="Take the photo off" onClick={() => { setAttachmentMediaId(null); setAttachmentUrl(null) }} />}
            </span>
          ) : readOnly ? <p className="text-sm text-muted-foreground">None</p>
            : <Btn onClick={() => setPickerOpen(true)}><Paperclip className="w-4 h-4" /> Add a photo</Btn>}
        </Field>
        <ErrorNote error={error} />
      </form>
      <MediaLibraryModal open={pickerOpen} onClose={() => setPickerOpen(false)} mode="picker" scope="hs_action_log"
        onPick={(url, item) => { setAttachmentMediaId(item.id); setAttachmentUrl(url); setPickerOpen(false) }} />
    </Modal>
  )
}

// ── Category management modal ────────────────────────────────────

function CategoriesModal({ categories, onClose, mutations }) {
  const [name, setName] = useState('')
  const [editing, setEditing] = useState(null)   // { id, name }
  return (
    <Modal title="Categories" onClose={onClose} dirty={!!name.trim() || !!editing}>
      <p className="text-sm text-muted-foreground">Sort jobs by kind, for example Repairs, Cleaning or Training. Drag to put them in order. Changes save at once.</p>
      {categories.length > 0 && (
        <SortableRows items={categories} onReorder={ids => mutations.reorder.mutate(ids)} renderItem={c => editing?.id === c.id ? (
          <form className="flex flex-wrap items-center gap-2 py-1" onSubmit={e => { e.preventDefault(); if (editing.name.trim()) mutations.rename.mutate({ id: c.id, name: editing.name.trim() }, { onSuccess: () => setEditing(null) }) }}>
            <input value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })} autoFocus aria-label="Category" className={cn(inputCls, 'flex-1 min-w-[10rem]')} />
            <Btn type="submit" kind="main" disabled={!editing.name.trim()}>Save</Btn>
            <Btn onClick={() => setEditing(null)}>Cancel</Btn>
          </form>
        ) : (
          <div className="flex items-center gap-1">
            <span className="flex-1 min-w-0 text-sm">{c.name}</span>
            <IconBtn icon={Pencil} label={'Rename ' + c.name} onClick={() => setEditing({ id: c.id, name: c.name })} />
            <ConfirmDelete label={'Delete ' + c.name} onConfirm={() => mutations.deactivate.mutate(c.id)} />
          </div>
        )} />
      )}
      <form onSubmit={e => { e.preventDefault(); if (name.trim()) mutations.create.mutate(name.trim(), { onSuccess: () => setName('') }) }} className="flex gap-2">
        <input value={name} onChange={e => setName(e.target.value)} aria-label="A new category" placeholder="e.g. Repairs" className={cn(inputCls, 'flex-1')} />
        <Btn type="submit" busy={mutations.create.isPending} disabled={!name.trim()}><Plus className="w-4 h-4" /> Add</Btn>
      </form>
      <ErrorNote error={Object.values(mutations).find(m => m.error)?.error} />
    </Modal>
  )
}

// ── Main panel ────────────────────────────────────────────────────

// In a form sheet (the 'hs_action' form, Pepper-first step 3e) `startNew`
// opens a new entry at once on the sheet's day, with Pepper's values (or a
// draft's) in it.
// `quiet`: the page's header says View only.
export function HSActionLogPanel({ venueId, startNew = false, day = null, quiet = false }) {
  const api = useApi()
  const qc = useQueryClient()
  // H&S Action Log = View: the list and each action can be read, nothing
  // can be added, ticked or changed. Use adds, changes and ticks off actions;
  // deleting one and the categories need Manage.
  const { canUse, canManage } = usePermission('hs_action_log')
  const readOnly = !canUse
  const [status, setStatus] = useState('open')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [entryModal, setEntryModal] = useState(null) // 'new' | entry row | null
  const [categoriesOpen, setCategoriesOpen] = useState(false)
  const fill = useFormFill()
  const opened = useRef(false)

  const enabled = !!venueId

  const { data: categories = [] } = useQuery({
    queryKey: ['hs-action-categories'],
    queryFn: () => api.get('/hs-action-log/categories'),
    enabled,
  })

  const { data: entries = [], isLoading, error } = useQuery({
    queryKey: ['hs-action-log', venueId, status, categoryFilter],
    queryFn: () => api.get(`/hs-action-log/entries?venue_id=${venueId}&status=${status}${categoryFilter ? `&category_id=${categoryFilter}` : ''}`),
    enabled,
  })

  const invalidateEntries = () => qc.invalidateQueries({ queryKey: ['hs-action-log'] })

  const createEntry = useMutation({
    mutationFn: body => api.post('/hs-action-log/entries', body),
    onSuccess: (_, body) => { invalidateEntries(); setEntryModal(null); fill?.saved('Added: ' + body.task, 'new:' + body.task) },
  })
  const patchEntry = useMutation({
    mutationFn: ({ id, ...body }) => api.patch(`/hs-action-log/entries/${id}`, body),
    onSuccess: (_, body) => { invalidateEntries(); setEntryModal(null); fill?.saved('Changed: ' + body.task, 'entry:' + body.id) },
  })
  const deleteEntry = useMutation({
    mutationFn: id => api.delete(`/hs-action-log/entries/${id}`),
    onSuccess: () => { invalidateEntries(); setEntryModal(null) },
  })
  const toggleComplete = useMutation({
    mutationFn: ({ id, is_completed }) => api.patch(`/hs-action-log/entries/${id}/complete`, { is_completed }),
    onSuccess: invalidateEntries,
  })

  const invalidateCategories = () => qc.invalidateQueries({ queryKey: ['hs-action-categories'] })
  const categoryMutations = {
    create:     useMutation({ mutationFn: name => api.post('/hs-action-log/categories', { name }), onSuccess: invalidateCategories }),
    rename:     useMutation({ mutationFn: ({ id, name }) => api.patch(`/hs-action-log/categories/${id}`, { name }), onSuccess: invalidateCategories }),
    deactivate: useMutation({ mutationFn: id => api.delete(`/hs-action-log/categories/${id}`), onSuccess: invalidateCategories }),
    reorder:    useMutation({ mutationFn: ids => api.patch('/hs-action-log/categories/reorder', { ids }), onSuccess: invalidateCategories }),
  }

  // Each window starts with no answer from the one before it.
  const openEntry = entry => {
    for (const m of [createEntry, patchEntry, deleteEntry]) m.reset()
    setEntryModal(entry)
  }
  function handleSave(body) {
    if (entryModal === 'new') createEntry.mutate(body)
    else patchEntry.mutate({ id: entryModal.id, ...body })
  }

  useEffect(() => {
    if (opened.current || readOnly || !enabled) return
    if (!startNew && !(fill && Object.keys(fill.values).length)) return
    opened.current = true
    setEntryModal('new')
  }, [startNew, fill, readOnly, enabled])

  if (!enabled) return null

  const today = todayStr()
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented value={status} onChange={setStatus} label="Which jobs" options={[{ value: 'open', label: 'To do' }, { value: 'completed', label: 'Done' }, { value: 'all', label: 'All' }]} />
        {categories.length > 0 && (
          <Pick label="Category" value={categoryFilter} onChange={setCategoryFilter} options={[{ value: '', label: 'Every category' }, ...categories.map(c => ({ value: c.id, label: c.name }))]} />
        )}
        <span className="flex-1" />
        {canManage && <Btn kind="quiet" onClick={() => setCategoriesOpen(true)}><Tags className="w-4 h-4" /> Categories</Btn>}
        {!readOnly && <Btn kind="main" onClick={() => openEntry('new')} data-testid="hs-action-add"><Plus className="w-4 h-4" /> Add a job</Btn>}
      </div>
      {readOnly && !quiet && <ReadOnlyNotice what="the action log" />}
      <ErrorNote error={toggleComplete.error || error} />

      {isLoading ? <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />
        : entries.length === 0 ? (
          <EmptyPage icon={ClipboardCheck} title={status === 'completed' ? 'Nothing done yet' : categoryFilter ? 'Nothing in this category' : 'Nothing needs doing'}
            text={status === 'completed' ? 'Jobs you tick off are kept here.' : 'A broken hinge, a certificate to renew, a deep clean: add it here so it gets done and there is a record.'} />
        ) : (
          <div className="rounded-xl border bg-background divide-y overflow-hidden">
            {entries.map(entry => {
              const p = PRIORITIES[entry.priority]
              const late = isLate(entry, today)
              return (
                <div key={entry.id} className="flex items-stretch" data-testid="hs-action-row">
                  <label className={cn('w-14 shrink-0 flex items-center justify-center touch-manipulation', !readOnly && 'cursor-pointer')}>
                    {/* kit-ok: the tick box of a row, 56 px to tap */}
                    <input type="checkbox" checked={!!entry.is_completed} disabled={readOnly || toggleComplete.isPending} aria-label={'Done: ' + entry.task} className="w-6 h-6"
                      onChange={() => toggleComplete.mutate({ id: entry.id, is_completed: !entry.is_completed })} />
                  </label>
                  {/* kit-ok: a whole row that opens a job */}
                  <button type="button" onClick={() => openEntry(entry)} className="flex-1 min-w-0 min-h-[64px] flex flex-wrap items-center gap-x-3 gap-y-1 py-3 pr-4 text-left hover:bg-muted touch-manipulation">
                    <span className="flex-1 min-w-[12rem]">
                      <span className={cn('block text-sm font-semibold', entry.is_completed && 'line-through text-muted-foreground')}>
                        {entry.task} {entry.attachment_url && <Paperclip className="inline w-3.5 h-3.5 text-muted-foreground" aria-label="has a photo" />}
                      </span>
                      <span className="block text-sm text-muted-foreground">
                        {[entry.assigned_to && 'For ' + entry.assigned_to, entry.category_name, 'raised ' + format(parseISO(entry.logged_date), 'd MMM yyyy')].filter(Boolean).join(', ')}
                      </span>
                    </span>
                    {entry.due_date && !entry.is_completed && (
                      <Chip tone={late ? 'late' : isToday(entry, today) ? 'due' : 'plain'}>{late ? 'Late: due ' : isToday(entry, today) ? 'Due today' : 'By '}{!isToday(entry, today) && format(parseISO(entry.due_date), 'd MMM')}</Chip>
                    )}
                    {p && <Chip tone={p.tone}>{p.label}</Chip>}
                  </button>
                </div>
              )
            })}
          </div>
        )}

      {entryModal && (
        <EntryModal
          initial={entryModal === 'new' ? null : entryModal}
          venueId={venueId}
          categories={categories}
          onClose={() => setEntryModal(null)}
          onSave={handleSave}
          onDelete={canManage ? id => deleteEntry.mutate(id) : null}
          isSaving={createEntry.isPending || patchEntry.isPending}
          error={createEntry.error || patchEntry.error || deleteEntry.error}
          readOnly={readOnly}
          fill={fill}
          day={day}
        />
      )}

      {categoriesOpen && (
        <CategoriesModal categories={categories} onClose={() => setCategoriesOpen(false)} mutations={categoryMutations} />
      )}
    </div>
  )
}
