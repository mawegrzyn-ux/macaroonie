// src/components/pos/CoursesSection.jsx
//
// Store tech > Courses (company-wide): Starters, Mains, Desserts, ... A
// menu section sets its dishes' course (Menus page, section panel), a dish
// can have its own, and staff can change it on the check. A course "held
// by default" waits to be fired when an earlier course goes to the kitchen.

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, UtensilsCrossed } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Check, Chip, EmptyPage, ErrorNote, Field, IconBtn, SortableRows, inputCls } from '@/components/kit'
import { ColourPick, EditWindow } from './shared'
import { TechPage } from './TechPage'
import { courseSays, coursesSentence } from './tillWords'

function CourseModal({ course, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const [start] = useState({
    name: course?.name || '', short_name: course?.short_name || '',
    hold_by_default: !!course?.hold_by_default, colour: course?.colour || null, is_active: course ? course.is_active : true,
  })
  const [form, setForm] = useState(start)
  const set = patch => setForm(f => ({ ...f, ...patch }))
  const refresh = () => qc.invalidateQueries({ queryKey: ['pos-setup'] })
  const body = () => ({ ...form, name: form.name.trim(), short_name: form.short_name.trim() || null })
  const save = useMutation({
    mutationFn: () => course ? api.patch(`/pos/courses/${course.id}`, body()) : api.post('/pos/courses', body()),
    onSuccess: () => { refresh(); onClose() },
  })
  const remove = useMutation({ mutationFn: () => api.delete(`/pos/courses/${course.id}`), onSuccess: () => { refresh(); onClose() } })
  return (
    <EditWindow title={course ? course.name : 'New course'} isNew={!course} saveLabel={course ? 'Save changes' : 'Add the course'} onClose={onClose}
      dirty={JSON.stringify(form) !== JSON.stringify(start)} problem={form.name.trim() ? null : 'Give it a name.'} save={save} onSave={() => save.mutate()}
      remove={course && {
        label: 'Delete it', title: 'Delete ' + course.name + '?', yes: 'Yes, delete it', mutation: remove,
        text: 'The dishes and menu sections that use it go back to no course. To keep them as they are, untick In use instead.',
      }}>
      <Field label="Name"><input className={inputCls} value={form.name} maxLength={40} autoFocus={!course} onChange={e => set({ name: e.target.value })} placeholder="e.g. Mains" /></Field>
      <Field label="Short name" hint="Printed on kitchen tickets and the check, e.g. MN.">
        <input className={cn(inputCls, 'w-28 uppercase')} value={form.short_name} maxLength={6} onChange={e => set({ short_name: e.target.value })} />
      </Field>
      <Check label="Wait until staff fire it" hint="When it goes with an earlier course, it waits until staff tap Fire a course on the till." checked={form.hold_by_default} onChange={v => set({ hold_by_default: v })} />
      <Field group label="Colour on the till"><ColourPick value={form.colour} onChange={v => set({ colour: v })} /></Field>
      {course && <Check label="In use" hint="Off: the till stops offering it." checked={form.is_active} onChange={v => set({ is_active: v })} />}
    </EditWindow>
  )
}

export default function CoursesSection({ setup, canManage = true }) {
  const api = useApi()
  const qc = useQueryClient()
  const [editing, setEditing] = useState(null)
  const refresh = () => qc.invalidateQueries({ queryKey: ['pos-setup'] })
  const reorder = useMutation({ mutationFn: ids => api.put('/pos/courses/order', { ids }), onSettled: refresh })
  const defaults = useMutation({ mutationFn: () => api.post('/pos/courses/defaults', {}), onSuccess: refresh })
  const { courses } = setup
  const coloured = courses.some(c => c.colour)
  return (
    <TechPage says={coursesSentence(courses)}
      tools={canManage && courses.length > 0 && <Btn kind="main" onClick={() => setEditing('new')}><Plus className="w-4 h-4" /> New course</Btn>}>
      <ErrorNote error={reorder.error || defaults.error} />
      {!courses.length && (
        <EmptyPage icon={UtensilsCrossed} title="No courses yet" text="With courses, staff send the starters and hold the mains until the table is ready.">
          {canManage && <Btn kind="main" onClick={() => defaults.mutate()} busy={defaults.isPending}>Add Drinks, Starters, Mains and Desserts</Btn>}
          {canManage && <Btn onClick={() => setEditing('new')}>Add one of your own</Btn>}
        </EmptyPage>
      )}
      {courses.length > 0 && (
        <SortableRows items={courses} locked={!canManage} onReorder={ids => reorder.mutate(ids)}
          renderItem={c => (
            <div className="flex items-center gap-3 min-h-[56px] py-1">
              {coloured && <span className={cn('w-3 h-8 rounded-full shrink-0', c.colour && 'border')} style={{ background: c.colour || 'transparent' }} />}
              <div className="flex-1 min-w-0">
                <p className="text-base font-semibold flex flex-wrap items-center gap-x-2 break-words">{c.name}{!c.is_active && <Chip>Not in use</Chip>}</p>
                <p className="text-sm text-muted-foreground">{courseSays(c)}</p>
              </div>
              {canManage && <IconBtn icon={Pencil} label={'Change ' + c.name} onClick={() => setEditing(c)} />}
            </div>
          )} />
      )}
      <p className="text-sm text-muted-foreground">The same at every venue. Each menu section picks its course on the Menus page, and staff can change a dish&apos;s course on the till.</p>
      {editing && <CourseModal course={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </TechPage>
  )
}
