// src/pages/Tables.jsx: the Tables page (/tables), one venue's.
// The tables in their order (drag to change it: the Timeline's rows follow it,
// and so does which tables are next to each other), the sections, the tables
// that join for a bigger party, and the ones that never do.

import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Ban, Link2, Pencil, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import { cn } from '@/lib/utils'
import { usePageVenue } from '@/components/layout/venue'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import {
  Btn, Check, Chip, ConfirmDelete, EmptyPage, ErrorNote, Field, IconBtn, Note, NumberBox, PageHeader, Pick, Section, SortableRows, inputCls,
} from '@/components/kit'

const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many)
const guests = t => (t.min_covers === t.max_covers ? plural(t.max_covers, 'guest', 'guests') : t.min_covers + ' to ' + t.max_covers + ' guests')
const byOrder = (a, b) => a.sort_order - b.sort_order || a.label.localeCompare(b.label)
// Every query of the page starts with its name and the venue.
// `names`: every list the change shows in. A table's name is in the joins, the pairs and the bookings too.
const TABLE_SHOWS_IN = ['tables', 'combinations', 'disallowed-pairs', 'bookings']
const useSaved = (venueId, ...names) => {
  const qc = useQueryClient()
  return () => names.forEach(n => qc.invalidateQueries({ queryKey: [n, venueId] }))
}

/** The two boxes a table and a join share: from how many guests, to how many. */
function Seats({ min, max, onMin, onMax }) {
  return (
    <Field group label="Guests" className="w-52">
      <div className="flex items-center gap-2">
        <NumberBox value={min} min={1} onChange={onMin} ariaLabel="Guests, from" className="w-20" />
        <span className="text-sm">to</span>
        <NumberBox value={max} min={1} onChange={onMax} ariaLabel="Guests, to" className="w-20" />
      </div>
    </Field>
  )
}
const seatsProblem = f => (!f.min_covers || !f.max_covers ? 'Say how many guests it seats.' : f.max_covers < f.min_covers ? 'The most guests can\'t be fewer than the fewest.' : null)

// ── A table ───────────────────────────────────────────────────────────
function TableForm({ venueId, table = null, sections, onDone }) {
  const api = useApi()
  const saved = useSaved(venueId, ...TABLE_SHOWS_IN)
  const [f, setF] = useState(() => ({
    label: table?.label ?? '', section_id: table?.section_id ?? null, min_covers: table?.min_covers ?? 2, max_covers: table?.max_covers ?? 4, is_active: table?.is_active ?? true,
  }))
  const [start] = useState(f)
  const dirty = JSON.stringify(f) !== JSON.stringify(start)
  useUnsavedWork(dirty)
  const save = useMutation({
    mutationFn: () => {
      const body = { ...f, label: f.label.trim() }
      return table ? api.patch(`/venues/${venueId}/tables/${table.id}`, body) : api.post(`/venues/${venueId}/tables`, body)
    },
    onSuccess: () => { saved(); onDone() },
  })
  const problem = !f.label.trim() ? 'Give it a name.' : seatsProblem(f)
  return (
    <form className="rounded-xl bg-background p-4 space-y-4" data-testid="table-form" onSubmit={e => { e.preventDefault(); if (!problem) save.mutate() }}>
      <div className="flex flex-wrap gap-3">
        <Field label="Name" className="flex-1 min-w-[9rem]">
          <input value={f.label} maxLength={50} onChange={e => setF({ ...f, label: e.target.value })} placeholder="T1, Bar 3, Window" className={inputCls} autoFocus={!table} />
        </Field>
        <Seats min={f.min_covers} max={f.max_covers} onMin={v => setF({ ...f, min_covers: v })} onMax={v => setF({ ...f, max_covers: v })} />
        <Field label="Section" className="flex-1 min-w-[10rem]">
          <Pick value={f.section_id ?? ''} onChange={v => setF({ ...f, section_id: v || null })} className="w-full">
            <option value="">No section</option>
            {sections.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Pick>
        </Field>
      </div>
      {table && <Check checked={f.is_active} onChange={v => setF({ ...f, is_active: v })} label="In use" hint="Off: nobody can be booked on it. Bookings already on it stay." />}
      <ErrorNote error={save.error} />
      <div className="flex flex-wrap items-center gap-2">
        <Btn kind="main" type="submit" busy={save.isPending} disabled={!!problem || (!!table && !dirty)}>{table ? 'Save' : 'Add the table'}</Btn>
        <Btn onClick={onDone}>Cancel</Btn>
        {problem && dirty && <span className="text-sm text-amber-800">{problem}</span>}
      </div>
    </form>
  )
}

function TableRow({ table, canManage, onEdit, onOff, busy }) {
  return (
    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 min-h-[52px]', !table.is_active && 'text-muted-foreground')} data-testid="table-row">
      <p className="text-base font-bold min-w-[4rem] break-words">{table.label}</p>
      <p className="text-sm text-muted-foreground flex-1 min-w-[8rem]">{guests(table)}{table.section_name && ', ' + table.section_name}</p>
      {!table.is_active && <Chip>Not in use</Chip>}
      {canManage && (
        <span className="flex items-center">
          <IconBtn icon={Pencil} label={'Change ' + table.label} onClick={onEdit} />
          {table.is_active && (
            <ConfirmDelete label={'Take ' + table.label + ' out of use'} confirmLabel="Yes, take it out" disabled={busy} onConfirm={onOff}
              message={'Nobody can be booked on ' + table.label + ' any more. Bookings already on it stay, and you can put it back in use.'} />
          )}
        </span>
      )}
    </div>
  )
}

// ── Tables that join ──────────────────────────────────────────────────
// Why a join is there and still not used by itself, in words. rules: the
// venue's booking rules; tables: in the page's order; never: the pairs.
export function joinWarnings(ids, { tables, rules, never }) {
  if (ids.length < 2) return []
  const out = []
  if (never.some(p => ids.includes(p.table_id_a) && ids.includes(p.table_id_b))) out.push({ late: true, text: 'Two of these are under Never join, so they are never joined for a booking.' })
  const picked = tables.filter(t => ids.includes(t.id))
  if (rules && !rules.allow_cross_section_combo && new Set(picked.map(t => t.section_id).filter(Boolean)).size > 1) {
    out.push({ text: 'They are in different sections, so staff can pick them but a booking never gets them by itself.', rule: true })
  }
  const at = ids.map(id => tables.findIndex(t => t.id === id)).filter(i => i >= 0).sort((a, b) => a - b)
  if (rules && !rules.allow_non_adjacent_combo && at.some((n, i) => i > 0 && n !== at[i - 1] + 1)) {
    out.push({ text: 'They aren\'t next to each other in the list, so staff can pick them but a booking never gets them by itself.', rule: true })
  }
  return out
}

/** The tables to tap, each with its seats. */
function PickTables({ tables, picked, onChange }) {
  return (
    <div className="flex flex-wrap gap-2">
      {tables.map(t => {
        const on = picked.includes(t.id)
        return (
          // kit-ok: a table to tap, one of any number
          <button key={t.id} type="button" aria-pressed={on} onClick={() => onChange(on ? picked.filter(x => x !== t.id) : [...picked, t.id])}
            className={cn('min-h-[52px] min-w-[64px] rounded-xl border px-3 py-1 text-left touch-manipulation', on ? 'bg-foreground text-background border-foreground' : 'bg-background hover:bg-accent')}>
            <span className="block font-bold leading-tight">{t.label}</span>
            <span className={cn('block text-xs', !on && 'text-muted-foreground')}>{guests(t)}</span>
          </button>
        )
      })}
    </div>
  )
}

function JoinForm({ venueId, tables, join = null, rules, never, onDone }) {
  const api = useApi()
  const saved = useSaved(venueId, 'combinations')
  const [ids, setIds] = useState(() => (join?.members ?? []).map(m => m.table_id))
  const [name, setName] = useState(join?.name ?? '')
  const [seats, setSeats] = useState(join ? { min_covers: join.min_covers, max_covers: join.max_covers } : null)
  const picked = tables.filter(t => ids.includes(t.id))
  // Until someone says otherwise it is named after its tables, and seats what they seat together.
  const own = {
    name: picked.map(t => t.label).join(' + '),
    max_covers: picked.reduce((n, t) => n + t.max_covers, 0) || null,
    min_covers: picked.length ? Math.max(...picked.map(t => t.max_covers)) + 1 : null,
  }
  if (own.min_covers > own.max_covers) own.min_covers = own.max_covers
  const now = { min_covers: seats?.min_covers ?? own.min_covers, max_covers: seats?.max_covers ?? own.max_covers }
  useUnsavedWork(join ? name !== join.name || now.min_covers !== join.min_covers || now.max_covers !== join.max_covers : ids.length > 0)
  const save = useMutation({
    mutationFn: () => {
      const body = { name: name.trim() || own.name, ...now }
      return join ? api.patch(`/venues/${venueId}/combinations/${join.id}`, body) : api.post(`/venues/${venueId}/combinations`, { ...body, table_ids: ids })
    },
    onSuccess: () => { saved(); onDone() },
  })
  const problem = ids.length < 2 ? 'Tap the tables that join, two or more.' : seatsProblem(now)
  return (
    <form className="rounded-xl bg-background p-4 space-y-4" data-testid="join-form" onSubmit={e => { e.preventDefault(); if (!problem) save.mutate() }}>
      {!join && <PickTables tables={tables.filter(t => t.is_active)} picked={ids} onChange={setIds} />}
      {(join || ids.length >= 2) && (
        <div className="flex flex-wrap gap-3">
          <Seats min={now.min_covers} max={now.max_covers} onMin={v => setSeats({ ...now, min_covers: v })} onMax={v => setSeats({ ...now, max_covers: v })} />
          <Field label="Name" className="flex-1 min-w-[9rem]">
            <input value={name} maxLength={100} onChange={e => setName(e.target.value)} placeholder={own.name} className={inputCls} />
          </Field>
        </div>
      )}
      {joinWarnings(ids, { tables, rules, never }).map(w => (
        <Note key={w.text} tone={w.late ? 'late' : 'due'}>
          {w.text}{w.rule && <> Change that in <Link to="/rules" className="underline font-medium">Booking rules</Link>, Joining tables.</>}
        </Note>
      ))}
      <ErrorNote error={save.error} />
      <div className="flex flex-wrap items-center gap-2">
        <Btn kind="main" type="submit" busy={save.isPending} disabled={!!problem}>{join ? 'Save' : 'Add the join'}</Btn>
        <Btn onClick={onDone}>Cancel</Btn>
        {problem && <span className="text-sm text-muted-foreground">{problem}</span>}
      </div>
    </form>
  )
}

function Joins({ venueId, tables, joins, rules, never, canManage }) {
  const api = useApi()
  const saved = useSaved(venueId, 'combinations')
  const [open, setOpen] = useState(null)          // 'new' or a join's id
  const remove = useMutation({ mutationFn: id => api.delete(`/venues/${venueId}/combinations/${id}`), onSuccess: saved })
  const form = { venueId, tables, rules, never, onDone: () => setOpen(null) }
  return (
    <Section title="Tables that join" hint="For a party bigger than one table." bodyClass="space-y-2" testid="joins"
      actions={canManage && open !== 'new' && <Btn onClick={() => setOpen('new')}><Plus className="w-4 h-4" /> Add</Btn>}>
      {open === 'new' && <JoinForm {...form} />}
      {!joins.length && open !== 'new' && <p className="text-sm text-muted-foreground">None yet. Say which tables you push together.</p>}
      <ErrorNote error={remove.error} />
      {joins.map(c => (open === c.id ? <JoinForm key={c.id} join={c} {...form} /> : (
        <div key={c.id} className={cn('flex items-center gap-3 rounded-xl bg-background pl-4 pr-1 py-1 min-h-[56px]', !c.is_active && 'opacity-60')}>
          <Link2 className="w-5 h-5 shrink-0 text-muted-foreground" />
          <div className="flex-1 min-w-0">
            <p className="text-base font-semibold break-words">{c.name}</p>
            <p className="text-sm text-muted-foreground">{guests(c)}{(c.members ?? []).length > 0 && ': ' + c.members.map(m => m.label).join(' and ')}</p>
          </div>
          {canManage && (
            <span className="flex items-center shrink-0">
              <IconBtn icon={Pencil} label={'Change ' + c.name} onClick={() => setOpen(c.id)} />
              <ConfirmDelete label={'Delete ' + c.name} disabled={remove.isPending} onConfirm={() => remove.mutate(c.id)} />
            </span>
          )}
        </div>
      )))}
    </Section>
  )
}

// ── Tables that never join ────────────────────────────────────────────
function Never({ venueId, tables, pairs, canManage }) {
  const api = useApi()
  const saved = useSaved(venueId, 'disallowed-pairs')
  const [adding, setAdding] = useState(false)
  const [ids, setIds] = useState([])
  const done = () => { saved(); setAdding(false); setIds([]) }
  const add = useMutation({ mutationFn: () => api.post(`/venues/${venueId}/disallowed-pairs`, { table_id_a: ids[0], table_id_b: ids[1] }), onSuccess: done })
  const remove = useMutation({ mutationFn: id => api.delete(`/venues/${venueId}/disallowed-pairs/${id}`), onSuccess: saved })
  return (
    <Section title="Never join" hint="Two tables with a pillar or a door between them." bodyClass="space-y-2" testid="never-join"
      actions={canManage && !adding && <Btn onClick={() => { add.reset(); setAdding(true) }}><Plus className="w-4 h-4" /> Add</Btn>}>
      {adding && (
        <div className="rounded-xl bg-background p-4 space-y-4">
          {/* The last two tapped. */}
          <PickTables tables={tables.filter(t => t.is_active)} picked={ids} onChange={next => setIds(next.slice(-2))} />
          <ErrorNote error={add.error} />
          <div className="flex flex-wrap items-center gap-2">
            <Btn kind="main" busy={add.isPending} disabled={ids.length !== 2} onClick={() => add.mutate()}>Never join these</Btn>
            <Btn onClick={() => { setAdding(false); setIds([]) }}>Cancel</Btn>
            {ids.length !== 2 && <span className="text-sm text-muted-foreground">Tap two tables.</span>}
          </div>
        </div>
      )}
      {!pairs.length && !adding && <p className="text-sm text-muted-foreground">None: any tables may join.</p>}
      <ErrorNote error={remove.error} />
      {pairs.map(p => (
        <div key={p.id} className="flex items-center gap-3 rounded-xl bg-background pl-4 pr-1 py-1 min-h-[56px]">
          <Ban className="w-5 h-5 shrink-0 text-muted-foreground" />
          <p className="flex-1 min-w-0 text-base"><span className="font-semibold">{p.label_a}</span> with <span className="font-semibold">{p.label_b}</span></p>
          {canManage && <ConfirmDelete label={'Let ' + p.label_a + ' and ' + p.label_b + ' join'} confirmLabel="Yes, let them join" disabled={remove.isPending} onConfirm={() => remove.mutate(p.id)} />}
        </div>
      ))}
    </Section>
  )
}

// ── Sections ──────────────────────────────────────────────────────────
function Sections({ venueId, sections, tables, canManage }) {
  const api = useApi()
  const saved = useSaved(venueId, 'sections')
  const [name, setName] = useState('')
  const add = useMutation({
    mutationFn: () => api.post(`/venues/${venueId}/sections`, { name: name.trim(), sort_order: sections.length }),
    onSuccess: () => { saved(); setName('') },
  })
  return (
    <Section title="Sections" hint="Parts of the room, such as Main floor or Terrace." bodyClass="space-y-3" testid="sections">
      {sections.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {sections.map(s => (
            <li key={s.id} className="rounded-full bg-background px-4 py-2 text-sm">
              <span className="font-semibold">{s.name}</span> <span className="text-muted-foreground">{plural(tables.filter(t => t.section_id === s.id && t.is_active).length, 'table', 'tables')}</span>
            </li>
          ))}
        </ul>
      )}
      {!sections.length && !canManage && <p className="text-sm text-muted-foreground">None.</p>}
      {canManage && (
        <form className="flex items-center gap-2" onSubmit={e => { e.preventDefault(); if (name.trim()) add.mutate() }}>
          <input value={name} maxLength={100} onChange={e => setName(e.target.value)} aria-label="New section" placeholder="New section" className={cn(inputCls, 'flex-1 min-w-0')} />
          <Btn type="submit" busy={add.isPending} disabled={!name.trim()}>Add</Btn>
        </form>
      )}
      <ErrorNote error={add.error} />
    </Section>
  )
}

// ── The page ──────────────────────────────────────────────────────────
const NONE = []       // one empty list while something loads: a new one each time would draw for ever

export default function Tables() {
  const api = useApi()
  const { canManage } = usePermission('tables')
  const [open, setOpen] = useState(null)          // 'new' or a table's id
  const { data: venues = NONE } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const [venueId] = usePageVenue(venues, { onPick: () => setOpen(null) })
  const useOf = (key, path) => useQuery({ queryKey: [key, venueId], queryFn: () => api.get(`/venues/${venueId}/${path}`), enabled: !!venueId })
  const { data: sections = NONE } = useOf('sections', 'sections')
  const { data: joins = NONE } = useOf('combinations', 'combinations')
  const { data: never = NONE } = useOf('disallowed-pairs', 'disallowed-pairs')
  const { data: rules } = useOf('booking-rules', 'rules')
  const list = useOf('tables', 'tables')
  const tables = useMemo(() => (list.data ?? NONE).filter(t => !t.is_unallocated).sort(byOrder), [list.data])

  const saved = useSaved(venueId, ...TABLE_SHOWS_IN)
  const reorder = useMutation({ mutationFn: ids => api.patch(`/venues/${venueId}/tables/reorder`, { ids }), onSettled: saved })
  const off = useMutation({ mutationFn: id => api.delete(`/venues/${venueId}/tables/${id}`), onSuccess: saved })

  const used = tables.filter(t => t.is_active)
  const says = !list.data ? null : !used.length ? 'No tables yet, so nobody can be given one.'
    : plural(used.length, 'table', 'tables') + ' for up to ' + plural(used.reduce((n, t) => n + t.max_covers, 0), 'guest', 'guests') + '.'

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Tables" says={says}>
        {canManage && <Btn kind="main" disabled={!venueId} onClick={() => setOpen('new')} data-testid="add-table"><Plus className="w-4 h-4" /> Add a table</Btn>}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pb-8 pt-2 space-y-4">
        {!canManage && <ReadOnlyNotice what="the tables" />}
        <ErrorNote error={list.error} />
        {list.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
        {list.data && (
          <div key={venueId} className="grid gap-5 items-start min-[1000px]:grid-cols-[minmax(0,1fr)_minmax(0,21rem)] xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
            <Section title="Your tables" testid="tables" bodyClass="space-y-3"
              hint={canManage && tables.length > 1 ? 'Drag them into the order they stand in. The Timeline shows them in this order, and tables that follow each other count as next to each other.' : null}
              actions={reorder.isPending && <span className="text-sm text-muted-foreground" role="status">Saving the order…</span>}>
              {open === 'new' && <TableForm venueId={venueId} sections={sections} onDone={() => setOpen(null)} />}
              <ErrorNote error={reorder.error || off.error} />
              {!tables.length && open !== 'new' && (
                <EmptyPage title="No tables yet" text="Add the tables guests sit at, with how many each one seats.">
                  {canManage && <Btn kind="main" onClick={() => setOpen('new')}><Plus className="w-4 h-4" /> Add the first table</Btn>}
                </EmptyPage>
              )}
              {tables.length > 0 && (
                <SortableRows items={tables} locked={!canManage} onReorder={ids => reorder.mutate(ids)}
                  renderItem={t => (open === t.id
                    ? <TableForm venueId={venueId} table={t} sections={sections} onDone={() => setOpen(null)} />
                    : <TableRow table={t} canManage={canManage} onEdit={() => setOpen(t.id)} onOff={() => off.mutate(t.id)} busy={off.isPending} />)} />
              )}
            </Section>
            <div className="space-y-5 min-w-0">
              <Joins venueId={venueId} tables={tables} joins={joins} rules={rules} never={never} canManage={canManage} />
              <Never venueId={venueId} tables={tables} pairs={never} canManage={canManage} />
              <Sections venueId={venueId} sections={sections} tables={tables} canManage={canManage} />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
