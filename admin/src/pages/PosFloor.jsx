// src/pages/PosFloor.jsx
//
// Floor plan (/pos/floor, pos_setup): the till's table map. A venue has
// floor areas (Restaurant, Terrace, ...), each a grid of width x height
// units. Tables come from the Tables page; here they're placed, sized,
// shaped and turned, with walls, a bar, plants and labels around them.
// Drag to move, the corner handle to resize, everything snaps to half a
// unit. One explicit Save per area (PUT /pos/floor-areas/:id/layout), Undo
// and Redo until then (shared/editHistory.js); a fresh copy from the server
// never replaces work not saved.
// The till draws the same plan (pos/src/screens/Floor.jsx): rotation 90 /
// 270 swaps width and height, x / y is the top-left of what's drawn.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Circle, GlassWater, LayoutPanelTop, Loader2, Minus, Plus, Redo2, RotateCw, Settings2, Sprout, Square, Trash2, Type, Undo2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { Btn, Chip, EmptyPage, ErrorNote, Field, IconBtn, Note, NumberBox, Pick, Section, Segmented, Tabs, ViewOnly, WorkBar, inputCls } from '@/components/kit'
import { EditWindow, GoTo, usePosSetup, usePosVenue } from '@/components/pos/shared'
import { floorSentence, metres } from '@/components/pos/tillWords'
import { useLeaveQuestion, useUnsavedWork } from '@/components/layout/leaveGuard'
import { canRedo, canUndo, change, redo, sameValue, startHistory, undo } from '@shared/editHistory.js'

const SNAP = 0.5
const snap = v => Math.round(v / SNAP) * SNAP
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const turned = t => t.rotation === 90 || t.rotation === 270
const drawnSize = t => (turned(t) ? { w: t.h, h: t.w } : { w: t.w, h: t.h })
const newId = () => 'd' + Math.random().toString(36).slice(2, 10)

const DECOR = [
  { kind: 'wall', label: 'Wall', icon: Minus, w: 6, h: 0.5 },
  { kind: 'bar', label: 'Bar', icon: GlassWater, w: 6, h: 2, text: 'Bar' },
  { kind: 'plant', label: 'Plant', icon: Sprout, w: 1, h: 1 },
  { kind: 'label', label: 'Label', icon: Type, w: 4, h: 1, text: 'Label' },
]

function defaultSize(table) {
  const c = Number(table.max_covers) || 2
  if (c <= 2) return { w: 2, h: 2 }
  if (c <= 4) return { w: 3, h: 3 }
  if (c <= 6) return { w: 4, h: 3 }
  return { w: 6, h: 3 }
}
// The same sizes to pick from, in words.
const SIZES = [2, 4, 6, 8].map(n => ({ value: String(n), label: n === 8 ? '8 or more' : String(n), ...defaultSize({ max_covers: n }) }))

function overlaps(a, b) {
  const A = drawnSize(a), B = drawnSize(b)
  return a.x < b.x + B.w && b.x < a.x + A.w && a.y < b.y + B.h && b.y < a.y + A.h
}

/** First free spot for a new table, or something round the tables, on the area. */
function freeSpot(area, placed, size) {
  for (let y = 1; y + size.h <= area.height; y += 1) {
    for (let x = 1; x + size.w <= area.width; x += 1) {
      const probe = { x, y, ...size, rotation: 0 }
      if (!placed.some(p => overlaps(probe, p))) return { x, y }
    }
  }
  return { x: 0, y: 0 }
}

function fitInto(area, el) {
  const s = drawnSize(el)
  return { ...el, x: clamp(el.x, 0, Math.max(0, area.width - s.w)), y: clamp(el.y, 0, Math.max(0, area.height - s.h)) }
}

function draftFor(area, setup) {
  return {
    tables: setup.tables.filter(t => t.floor_area_id === area.id).map(t => fitInto(area, {
      id: t.id, x: Number(t.x) || 0, y: Number(t.y) || 0,
      w: Number(t.w) || defaultSize(t).w, h: Number(t.h) || defaultSize(t).h,
      shape: t.shape || 'rect', rotation: t.rotation || 0,
    })),
    decor: (area.decor || []).map(d => ({ ...d })),
  }
}

// Two plans are the same whatever order their tables come in.
const plain = d => ({ tables: [...d.tables].sort((a, b) => (a.id < b.id ? -1 : 1)), decor: d.decor.map(x => ({ ...x, text: x.text || null })) })
const same = (a, b) => sameValue(plain(a), plain(b))

function AreaModal({ venueId, setup, area, onClose, onSaved }) {
  const api = useApi()
  const qc = useQueryClient()
  const [start] = useState({
    name: area?.name || '', width: area?.width ?? 24, height: area?.height ?? 16, revenue_stream_id: area?.revenue_stream_id || '',
  })
  const [form, setForm] = useState(start)
  const set = patch => setForm(f => ({ ...f, ...patch }))
  const refresh = () => qc.invalidateQueries({ queryKey: ['pos-setup', venueId] })
  const body = () => ({ name: form.name.trim(), width: form.width || 24, height: form.height || 16, revenue_stream_id: form.revenue_stream_id || null })
  const save = useMutation({
    mutationFn: () => area ? api.patch(`/pos/floor-areas/${area.id}`, body()) : api.post(`/pos/venues/${venueId}/floor-areas`, body()),
    onSuccess: row => { refresh(); onSaved?.(row); onClose() },
  })
  const remove = useMutation({ mutationFn: () => api.delete(`/pos/floor-areas/${area.id}`), onSuccess: () => { refresh(); onSaved?.(null); onClose() } })
  return (
    <EditWindow title={area ? area.name : 'New area'} isNew={!area} saveLabel={area ? 'Save changes' : 'Add the area'} onClose={onClose}
      dirty={JSON.stringify(form) !== JSON.stringify(start)} problem={form.name.trim() ? null : 'Give it a name.'} save={save} onSave={() => save.mutate()}
      remove={area && {
        label: 'Delete this area', title: 'Delete ' + area.name + '?', yes: 'Yes, delete it', mutation: remove,
        text: 'Its tables come off the plan, and its walls and labels go. The tables themselves stay.',
      }}>
      <Field label="Name"><input className={inputCls} value={form.name} maxLength={60} autoFocus={!area} onChange={e => set({ name: e.target.value })} placeholder="e.g. Terrace" /></Field>
      <Field group label="How big the room is" hint={'About ' + metres(form.width || 24) + ' by ' + metres(form.height || 16) + '. A square is about half a metre, so a table for two is 2 by 2.'}>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <NumberBox value={form.width} min={6} max={80} onChange={v => set({ width: v })} ariaLabel="Width" className="w-20" /> squares wide and
          <NumberBox value={form.height} min={4} max={60} onChange={v => set({ height: v })} ariaLabel="Depth" className="w-20" /> deep
        </div>
      </Field>
      <Field label="Revenue stream" hint="Checks opened on its tables count their sales here.">
        <Pick value={form.revenue_stream_id} onChange={v => set({ revenue_stream_id: v })} className="w-full"
          options={[{ value: '', label: 'The till\'s own' }, ...setup.revenue_streams.filter(r => r.is_active || r.id === form.revenue_stream_id).map(r => ({ value: r.id, label: r.name }))]} />
      </Field>
    </EditWindow>
  )
}

/** The plan: tables and decor that drag and resize on a snap grid. */
function Plan({ area, draft, setDraft, selected, setSelected, labels, readOnly }) {
  // Every drag is one step of Undo: its moves share a key.
  const drags = useRef(0)
  const box = useRef(null)
  const [width, setWidth] = useState(800)
  const drag = useRef(null)
  useEffect(() => {
    if (!box.current) return
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    ro.observe(box.current)
    return () => ro.disconnect()
  }, [])
  const scale = clamp(Math.floor(width / area.width), 10, 48)

  function update(kind, id, fn) {
    setDraft(d => ({ ...d, [kind]: d[kind].map(x => (x.id === id ? fn(x) : x)) }), 'drag' + drags.current)
  }
  function start(e, kind, el, mode) {
    if (readOnly) return
    e.stopPropagation()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    setSelected({ kind, id: el.id })
    drags.current++
    drag.current = { kind, id: el.id, mode, sx: e.clientX, sy: e.clientY, orig: { ...el } }
  }
  function move(e) {
    const d = drag.current
    if (!d) return
    const dx = (e.clientX - d.sx) / scale
    const dy = (e.clientY - d.sy) / scale
    update(d.kind, d.id, el => {
      if (d.mode === 'move') return fitInto(area, { ...el, x: snap(d.orig.x + dx), y: snap(d.orig.y + dy) })
      // Resize: the drawn width/height change; map back through the rotation.
      const s = drawnSize(d.orig)
      const minSize = d.kind === 'tables' ? 1 : 0.5
      const dw = clamp(snap(s.w + dx), minSize, Math.min(d.kind === 'tables' ? 20 : 80, area.width - d.orig.x))
      const dh = clamp(snap(s.h + dy), minSize, Math.min(d.kind === 'tables' ? 20 : 60, area.height - d.orig.y))
      return turned(d.orig) ? { ...el, w: dh, h: dw } : { ...el, w: dw, h: dh }
    })
  }
  function end() { drag.current = null }

  const sel = (kind, id) => selected?.kind === kind && selected.id === id
  return (
    <div ref={box} className="w-full overflow-x-auto">
      <div className={cn('relative rounded-xl border bg-background select-none', !readOnly && 'touch-none')}
        style={{
          width: area.width * scale, height: area.height * scale,
          backgroundImage: 'linear-gradient(to right, hsl(var(--border) / .5) 1px, transparent 1px), linear-gradient(to bottom, hsl(var(--border) / .5) 1px, transparent 1px)',
          backgroundSize: `${scale}px ${scale}px`,
        }}
        onPointerMove={move} onPointerUp={end} onPointerCancel={end}
        onPointerDown={() => setSelected(null)}
        data-testid="floor-plan">
        {draft.decor.map(d => (
          <div key={d.id} onPointerDown={e => start(e, 'decor', d, 'move')}
            className={cn('absolute flex items-center justify-center text-sm font-semibold text-muted-foreground touch-none', !readOnly && 'cursor-move',
              d.kind === 'wall' ? 'bg-slate-400' : d.kind === 'bar' ? 'bg-amber-100 border border-amber-300 rounded-lg' : d.kind === 'plant' ? 'bg-green-100 rounded-full' : 'border border-dashed',
              sel('decor', d.id) && 'ring-2 ring-foreground z-10')}
            style={{ left: d.x * scale, top: d.y * scale, width: d.w * scale, height: d.h * scale }}>
            {d.text}
            {sel('decor', d.id) && <Handle onPointerDown={e => start(e, 'decor', d, 'resize')} />}
          </div>
        ))}
        {draft.tables.map(t => {
          const s = drawnSize(t)
          return (
            <div key={t.id} onPointerDown={e => start(e, 'tables', t, 'move')} data-testid={'table-' + labels[t.id]}
              className={cn('absolute flex items-center justify-center bg-primary/10 border-2 border-primary/50 text-sm font-semibold touch-none', !readOnly && 'cursor-move',
                t.shape === 'round' ? 'rounded-full' : 'rounded-[6px]' /* the office's round corners make a table for two a circle */, sel('tables', t.id) && 'ring-2 ring-foreground ring-offset-2 z-10')}
              style={{ left: t.x * scale, top: t.y * scale, width: s.w * scale, height: s.h * scale }}>
              {labels[t.id]}
              {sel('tables', t.id) && <Handle onPointerDown={e => start(e, 'tables', t, 'resize')} />}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** Where the table or thing picked stands, typed: the way to move it without dragging. */
function WhereItStands({ el, onMove }) {
  return (
    <Field group label="Where it stands" hint="In squares, from the corner at the top left.">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="inline-flex items-center gap-2"><NumberBox value={el.x} decimals={1} max={80} onChange={v => v != null && onMove({ x: snap(v) }, 'x')} ariaLabel="From the left" className="w-20" /> from the left</span>
        <span className="inline-flex items-center gap-2"><NumberBox value={el.y} decimals={1} max={60} onChange={v => v != null && onMove({ y: snap(v) }, 'y')} ariaLabel="From the top" className="w-20" /> from the top</span>
      </div>
    </Field>
  )
}

// 48 px to take hold of, less to see.
function Handle({ onPointerDown }) {
  return (
    <span onPointerDown={onPointerDown} aria-label="Resize" role="button" className="absolute -right-6 -bottom-6 w-12 h-12 flex items-center justify-center cursor-nwse-resize touch-none">
      <span className="w-6 h-6 rounded-full bg-foreground border-2 border-white shadow" />
    </span>
  )
}

function PosFloor() {
  const api = useApi()
  const qc = useQueryClient()
  const leave = useLeaveQuestion()
  const { venues, venueId, isLoading: venuesLoading } = usePosVenue()
  const { data: setup, isLoading, error } = usePosSetup(venueId)
  const perm = usePermission('pos_setup')
  const { canManage } = perm
  const [areaId, setAreaId] = useState(null)
  const [editingArea, setEditingArea] = useState(null) // area | 'new' | null
  const [selected, setSelected] = useState(null)
  const areas = setup?.floor_areas || []
  const area = areas.find(a => a.id === areaId) || areas[0] || null
  const fresh = useMemo(() => (area && setup ? draftFor(area, setup) : null), [area, setup])
  // The plan being drawn: { id: its area, base: as the server has it, hist: as it is here with every step back,
  // others: someone else changed the area under changes made here }.
  const [plan, setPlan] = useState(null)
  useEffect(() => {
    if (!fresh) return setPlan(null)
    setPlan(p => {
      if (p?.id !== area.id) return { id: area.id, base: fresh, hist: startHistory(fresh) }
      // A till seen again, a price: the setup came back and this area is as it was.
      if (same(p.base, fresh)) return p
      return same(p.hist.present, p.base) || same(p.hist.present, fresh) ? { ...p, base: fresh, hist: startHistory(fresh) } : { ...p, base: fresh, others: true }
    })
  }, [fresh, area?.id])
  useEffect(() => setSelected(null), [area?.id])
  const ready = !!plan && plan.id === area?.id
  const draft = ready ? plan.hist.present : { tables: [], decor: [] }
  const setDraft = (next, merge = null) => setPlan(p => (p ? { ...p, hist: change(p.hist, next, { merge }) } : p))
  const step = fn => { setPlan(p => ({ ...p, hist: fn(p.hist) })); setSelected(null) }
  const dirty = ready && !same(draft, plan.base)
  useUnsavedWork(canManage && dirty)

  const save = useMutation({
    mutationFn: ({ id, sent }) => api.put(`/pos/floor-areas/${id}/layout`, sent),
    onSuccess: (_, { id, sent }) => {
      // What was saved is what the server has; what was moved meanwhile stays not saved.
      setPlan(p => (p?.id === id ? { ...p, base: sent, others: false } : p))
      qc.invalidateQueries({ queryKey: ['pos-setup', venueId] })
    },
  })
  const mine = save.variables?.id === area?.id
  // A step like any other, unless it shows what someone else saved: a step back from there would put the old plan over theirs.
  const discard = () => {
    if (plan.others) setPlan(p => ({ ...p, hist: startHistory(p.base), others: false }))
    else setDraft(plan.base)
    setSelected(null)
    save.reset()
  }

  const labels = Object.fromEntries((setup?.tables || []).map(t => [t.id, t.label]))
  const areaName = id => areas.find(a => a.id === id)?.name
  const offPlan = (setup?.tables || []).filter(t => !draft.tables.some(p => p.id === t.id))
  const nowhere = offPlan.filter(t => !t.floor_area_id || t.floor_area_id === area?.id).length
  const selTable = selected?.kind === 'tables' ? draft.tables.find(t => t.id === selected.id) : null
  const selDecor = selected?.kind === 'decor' ? draft.decor.find(d => d.id === selected.id) : null

  function place(table) {
    const size = defaultSize(table)
    const spot = freeSpot(area, draft.tables, size)
    setDraft(d => ({ ...d, tables: [...d.tables, { id: table.id, ...spot, ...size, shape: 'rect', rotation: 0 }] }))
    setSelected({ kind: 'tables', id: table.id })
  }
  function addDecor(kind) {
    const def = DECOR.find(d => d.kind === kind)
    const el = fitInto(area, { id: newId(), kind, ...freeSpot(area, [...draft.tables, ...draft.decor], { w: def.w, h: def.h }), w: def.w, h: def.h, text: def.text || null })
    setDraft(d => ({ ...d, decor: [...d.decor, el] }))
    setSelected({ kind: 'decor', id: el.id })
  }
  const changeTable = (patch, merge) => setDraft(d => ({ ...d, tables: d.tables.map(t => (t.id === selTable.id ? fitInto(area, { ...t, ...patch }) : t)) }), merge && merge + selTable.id)
  const changeDecor = (patch, merge) => setDraft(d => ({ ...d, decor: d.decor.map(x => (x.id === selDecor.id ? fitInto(area, { ...x, ...patch }) : x)) }), merge && merge + selDecor.id)
  // A turned table's sides swap: what is typed is what is seen.
  const wide = selTable && drawnSize(selTable)
  const setSide = (side, v) => v && changeTable({ [(side === 'w') !== turned(selTable) ? 'w' : 'h']: snap(v) }, side)
  // Another area, or a window that ends on one: what isn't saved here is asked about, then dropped.
  const away = go => leave(() => { setPlan(p => (p ? { ...p, hist: startHistory(p.base) } : p)); go() })
  const newArea = <Btn kind={areas.length ? 'plain' : 'main'} onClick={() => away(() => setEditingArea('new'))}><Plus className="w-4 h-4" /> {areas.length ? 'New area' : 'Add an area'}</Btn>

  return (
    <div className="flex flex-col h-full overflow-hidden" data-testid="floor-designer" data-dirty={dirty ? '1' : '0'}>
      <WorkBar className="flex-wrap gap-1.5 office:border-b-0" title={area && areas.length === 1 ? 'Floor plan: ' + area.name : 'Floor plan'}>
        {canManage && ready && (
          <span role="status" className="text-sm text-muted-foreground" data-testid="floor-saved">
            {dirty ? <Chip tone="due">Not saved yet</Chip> : save.isSuccess && mine && 'Saved. The tills change straight away.'}
          </span>
        )}
        <ViewOnly perm={perm} />
        {canManage && ready && (
          <>
            <span className="inline-flex">
              <IconBtn icon={Undo2} label="Undo" onClick={() => step(undo)} disabled={!canUndo(plan.hist)} />
              <IconBtn icon={Redo2} label="Redo" onClick={() => step(redo)} disabled={!canRedo(plan.hist)} />
            </span>
            <span className="flex-1" />
            {dirty && <Btn kind="quiet" onClick={discard} disabled={save.isPending}>Discard changes</Btn>}
            <Btn kind={dirty ? 'main' : 'plain'} busy={save.isPending} disabled={!dirty} onClick={() => save.mutate({ id: area.id, sent: draft })}>{dirty ? 'Save changes' : 'Saved'}</Btn>
          </>
        )}
      </WorkBar>
      {save.error && mine && (
        <div className="px-4 sm:px-6 pb-2 shrink-0"><p className="text-sm font-semibold text-red-700 mb-1">The plan wasn&apos;t saved</p><ErrorNote error={save.error} /></div>
      )}
      {plan?.others && dirty && <div className="px-4 sm:px-6 pb-2 shrink-0"><Note>Someone else changed {area.name} while you were working on it. Save changes puts yours in place of theirs. Discard changes shows you theirs.</Note></div>}
      <div className="flex-1 min-h-0 overflow-y-auto min-[1000px]:overflow-hidden min-[1000px]:flex">
        <div className="flex-1 min-w-0 min-[1000px]:overflow-y-auto px-4 sm:pl-6 pt-3 pb-6 space-y-3" style={{ scrollbarGutter: 'stable' }}>
          {!venuesLoading && !venues.length && <p className="text-sm">Add a venue first.</p>}
          <ErrorNote error={error} />
          {(isLoading || venuesLoading) && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
          {setup && !area && (
            <div className="max-w-4xl">
              <EmptyPage icon={LayoutPanelTop} title="No floor plan yet" text="Staff pick a table on the till from a map of the room. Add an area, like Restaurant or Terrace, then put its tables where they stand.">
                {canManage && newArea}
              </EmptyPage>
            </div>
          )}
          {area && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {areas.length > 1 && <Tabs value={area.id} tabs={areas.map(a => ({ key: a.id, label: a.name }))} label="Areas" onChange={id => id !== area.id && away(() => setAreaId(id))} />}
                {canManage && <Btn onClick={() => away(() => setEditingArea(area))}><Settings2 className="w-4 h-4" /> Name and size</Btn>}
                {canManage && newArea}
              </div>
              {ready && <Plan area={area} draft={draft} setDraft={setDraft} selected={selected} setSelected={setSelected} labels={labels} readOnly={!canManage} />}
              <p className="text-sm text-muted-foreground">
                {floorSentence(area, draft.tables.length, nowhere)}
                {canManage && ' Drag a table to move it, and the dot at its corner to change its size.'}
              </p>
            </>
          )}
        </div>

        {canManage && ready && (
          <aside className="shrink-0 min-w-0 min-[1000px]:w-[340px] min-[1000px]:overflow-y-auto px-4 min-[1000px]:pl-2 sm:pr-6 pt-3 pb-10 space-y-4">
            {selTable && (
              <Section title={'Table ' + labels[selTable.id]}>
                <Field group label="Shape">
                  <Segmented value={selTable.shape} label="Shape" onChange={v => changeTable({ shape: v })} options={[{ value: 'rect', label: 'Square', icon: Square }, { value: 'round', label: 'Round', icon: Circle }]} />
                </Field>
                <Field group label="As big as a table for">
                  <Segmented value={SIZES.find(z => z.w === selTable.w && z.h === selTable.h)?.value ?? null} label="As big as a table for" options={SIZES}
                    onChange={v => { const z = SIZES.find(x => x.value === v); changeTable({ w: z.w, h: z.h }) }} />
                </Field>
                <Field group label="Or its own size" hint={'In squares: about ' + metres(wide.w) + ' by ' + metres(wide.h) + '.'}>
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <NumberBox value={wide.w} decimals={1} min={1} max={20} onChange={v => setSide('w', v)} ariaLabel="Table width" className="w-20" /> wide
                    <NumberBox value={wide.h} decimals={1} min={1} max={20} onChange={v => setSide('h', v)} ariaLabel="Table depth" className="w-20" /> deep
                  </div>
                </Field>
                <WhereItStands el={selTable} onMove={changeTable} />
                <div className="flex flex-wrap gap-2">
                  <Btn onClick={() => changeTable({ rotation: (selTable.rotation + 90) % 360 })}><RotateCw className="w-4 h-4" /> Turn it</Btn>
                  <Btn onClick={() => { setDraft(d => ({ ...d, tables: d.tables.filter(t => t.id !== selTable.id) })); setSelected(null) }}><Trash2 className="w-4 h-4" /> Take off the plan</Btn>
                </div>
              </Section>
            )}
            {selDecor && (
              <Section title={DECOR.find(d => d.kind === selDecor.kind)?.label}>
                {(selDecor.kind === 'label' || selDecor.kind === 'bar') && (
                  <Field label="Words on it"><input className={inputCls} value={selDecor.text || ''} maxLength={40} aria-label="Text" onChange={e => changeDecor({ text: e.target.value }, 'text')} /></Field>
                )}
                <Field group label="Size" hint={'In squares: about ' + metres(selDecor.w) + ' by ' + metres(selDecor.h) + '.'}>
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <NumberBox value={selDecor.w} decimals={1} min={0.5} max={80} onChange={v => v && changeDecor({ w: snap(v) }, 'w')} ariaLabel="Width" className="w-20" /> wide
                    <NumberBox value={selDecor.h} decimals={1} min={0.5} max={60} onChange={v => v && changeDecor({ h: snap(v) }, 'h')} ariaLabel="Depth" className="w-20" /> deep
                  </div>
                </Field>
                <WhereItStands el={selDecor} onMove={changeDecor} />
                <Btn onClick={() => { setDraft(d => ({ ...d, decor: d.decor.filter(x => x.id !== selDecor.id) })); setSelected(null) }}><Trash2 className="w-4 h-4" /> Take off the plan</Btn>
              </Section>
            )}
            <Section title="Tables to put on it" hint={offPlan.length ? 'Tap one, then drag it to its place.' : undefined}>
              {!offPlan.length && <p className="text-sm">{setup.tables.length ? 'Every table is on this plan.' : 'This venue has no tables yet.'} Add tables on <GoTo to="/tables">Tables</GoTo>.</p>}
              {offPlan.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {offPlan.map(t => {
                    const says = [t.max_covers && 'up to ' + t.max_covers, t.floor_area_id && t.floor_area_id !== area.id && 'now on ' + areaName(t.floor_area_id)].filter(Boolean).join(', ')
                    return (
                      <Btn key={t.id} onClick={() => place(t)} className="h-auto min-h-[48px] py-1.5 text-left">
                        <span className="min-w-0"><span className="block font-semibold break-words">{t.label}</span>{says && <span className="block font-normal text-muted-foreground">{says}</span>}</span>
                      </Btn>
                    )
                  })}
                </div>
              )}
            </Section>
            <Section title="Around them" hint="So staff see which way round the room is.">
              <div className="flex flex-wrap gap-2">
                {DECOR.map(d => <Btn key={d.kind} onClick={() => addDecor(d.kind)}><d.icon className="w-4 h-4" /> {d.label}</Btn>)}
              </div>
            </Section>
          </aside>
        )}
      </div>
      {canManage && editingArea && setup && (
        <AreaModal venueId={venueId} setup={setup} area={editingArea === 'new' ? null : editingArea}
          onClose={() => setEditingArea(null)} onSaved={row => setAreaId(row?.id || null)} />
      )}
    </div>
  )
}

export default inRole('pos_setup', 'Floor plan', PosFloor)
