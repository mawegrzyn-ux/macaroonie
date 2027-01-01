// src/components/pos/KitchenFlowPanels.jsx
//
// What stands beside the picture in the Kitchen flow designer
// (KitchenFlow.jsx): the flow itself, a box, a link, a timer, Check a dish,
// what can be added, and the windows that make, copy, rename and order flows.
// Words shared with the list and the picture are in kitchenWords.js; the
// rules are shared/pos/kitchen.js.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, ArrowUpDown, Copy, Globe, GripVertical, MapPin, MinusCircle, Pencil, Plus, Settings2, Timer, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Ask, Btn, Check, Chip, ConfirmDelete, ErrorNote, Field, Modal, Note, NumberBox, Pick, Segmented, SortableRows, inputCls } from '@/components/kit'
import { isBumpKind, KIND_LABELS, STATION_KINDS, START, flowName, finishAfter, usedPrepSecs, prepTimeText, togetherBefore } from '@shared/pos/kitchen.js'
import { timerLabel, MAX_TIMERS } from '@shared/pos/kitchenTimers.js'
import { printerPrints } from '@shared/pos/kitchenPrint.js'
import { PRINT_AS, printAsOf } from '@shared/pos/ticketLayout.js'
import { usePrepTimes } from './KitchenPrepTimes'
import { Cards, FindOne, Panel } from './flowParts'
import { Fold, Picks } from './shared'
import { KIND_DOES, KIND_MORE, balanceRule, busyRule, count, linkMode, listWords, offWords, stationLine, targetName, targetWords } from './kitchenWords'

export const KIND_STRIP = { start: '#71717a', prep: '#0ea5e9', expo: '#f59e0b', runner: '#8b5cf6', board: '#059669', balance: '#f43f5e', printer: '#57534e', sleeper: '#6366f1', setter: '#f97316' }

/**
 * The company's kitchen ticket designs, for a printer box's Ticket design
 * (settings.design_id, 28 Nov 2026): GET /pos/print-designs?venue_id= (the
 * query and cache Store tech > Printing uses). { designs, venueDesign (the
 * venue's kitchen ticket design, null = the built-in layout), ready }.
 */
export function useKitchenDesigns(venueId) {
  const api = useApi()
  const q = useQuery({
    queryKey: ['print-designs', venueId || null],
    queryFn: () => api.get('/pos/print-designs' + (venueId ? '?venue_id=' + venueId : '')),
    enabled: !!venueId,
  })
  const designs = (q.data?.designs || []).filter(d => d.kind === 'kitchen')
  const venueDesign = designs.find(d => d.id === q.data?.resolved?.kitchen) || null
  return { designs, venueDesign, ready: !!q.data, error: q.error }
}

/** How the dishes print, in words: one ticket per order, a slip for each dish, a slip for each one. */
export const printAsWords = layout => {
  const label = PRINT_AS.find(p => p.key === printAsOf(layout))?.label || ''
  return label.charAt(0).toLowerCase() + label.slice(1)
}

/**
 * What a printer box prints in: its own design (settings.design_id) when it
 * is one of the company's kitchen designs, else the venue's.
 * -> { own: design | null, design: the one it prints in | null (built-in), name }
 */
export function printerDesignOf(settings, kd) {
  const own = (settings?.design_id && kd.designs.find(d => d.id === settings.design_id)) || null
  const design = own || kd.venueDesign
  return { own, design, name: design?.name || 'the built-in layout' }
}

export const tidyName = v => String(v || '').trim().replace(/\s+/g, ' ')
/** One filter entry, by id or (a shared flow's streams and tills) by name. */
const targetKey = t => t.kind + ':' + (t.name != null ? 'n:' + flowName(t.name) : (t.id || ''))

// ── The flow itself ─────────────────────────────────────────────

const when = at => new Date(at).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export function ThisFlow({ flow, active, inUse, setup, venueId, canManage, dirty, off, onUse, using, useError, onRename, onCopy, onOrder, onDelete, deleting, deleteError }) {
  const [asking, setAsking] = useState(false)
  useEffect(() => setAsking(false), [flow.id, active])
  // A shared flow: the venues using it (it can't be deleted while any does).
  const usedAt = flow.shared ? (setup.kds_locations || []).filter(v => v.active_flow_id === flow.id) : []
  return (
    <Panel title={flow.name} testid="flow-this">
      {active
        ? (
          <p data-testid="flow-in-use">
            <Chip tone="done" className="mr-1.5">In use</Chip>
            The kitchen follows this flow.{setup.kds_flow_switched_at
              ? ' Switched on ' + when(setup.kds_flow_switched_at) + (setup.kds_flow_switched_by ? ' by ' + setup.kds_flow_switched_by : '') + '.'
              : ''}
          </p>
        )
        : <p><Chip className="mr-1.5">Not in use</Chip>The kitchen follows {inUse || 'another flow'}. Switch to this one here, or with the flow button on a kitchen screen.</p>}
      {canManage && !active && (
        asking
          ? (
            <Ask title={'Use ' + flow.name + ' now?'} testid="flow-use-confirm" danger={false} busy={using} error={useError}
              text={'Dishes sent from now follow ' + flow.name + '. Dishes already in the kitchen keep their way.'}
              yes="Yes, use it now" onYes={onUse} onNo={() => setAsking(false)} />
          )
          : (
            <>
              <Btn kind="next" onClick={() => setAsking(true)} disabled={dirty}>Use this flow now</Btn>
              {dirty && <p className="text-muted-foreground">Save or discard the changes first.</p>}
            </>
          )
      )}
      {flow.shared && (
        <p className="flex items-start gap-2" data-testid="flow-shared-note">
          <Globe className="w-4 h-4 shrink-0 mt-1" />
          <span>Shared with every venue. Each box is the venue&apos;s own station of that name.
            {' '}{usedAt.length ? 'In use at ' + listWords(usedAt.map(v => v.name)) + '.' : 'No venue uses it yet.'}</span>
        </p>
      )}
      {off?.length > 0 && <p data-testid="flow-off-line">{listWords(off.map(s => s.name))} {off.length === 1 ? 'isn\'t' : 'aren\'t'} in this flow, so no dish goes there while it is in use.</p>}
      {canManage && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Btn onClick={onRename} disabled={dirty}><Pencil className="w-4 h-4" /> Rename</Btn>
          <Btn onClick={onCopy} disabled={dirty}><Copy className="w-4 h-4" /> Copy</Btn>
          {onOrder && <Btn onClick={onOrder} disabled={dirty}><ArrowUpDown className="w-4 h-4" /> Order the flows</Btn>}
          {!active && !usedAt.some(v => v.id !== venueId) && (
            <ConfirmDelete text="Delete" label="Delete flow" onConfirm={onDelete} disabled={deleting || dirty}
              message={flow.shared ? 'It goes at every venue.' : undefined} />
          )}
        </div>
      )}
      {canManage && active && <p className="text-muted-foreground">The flow in use can&apos;t be deleted.</p>}
      {canManage && !active && usedAt.some(v => v.id !== venueId) && <p className="text-muted-foreground">It is in use at {listWords(usedAt.map(v => v.name))}, so it can&apos;t be deleted.</p>}
      <ErrorNote error={deleteError} />
    </Panel>
  )
}

/** How to draw, and how a dish picks its way. */
export function HowTo({ canManage, shared, timers, onTimer }) {
  return (
    <>
      <p className="text-sm text-muted-foreground px-1">
        {canManage
          ? 'Tap a box or a link to change it. To send dishes on, tap the dot on a box, then the box they go to next. Drag a box to move it.'
          : 'Tap a box or a link to see what it does.'}
      </p>
      <Fold id="flow-how" title="How a dish picks its way" says="The link that names it most closely wins." testid="flow-how">
        <ol className="list-decimal pl-5 text-sm space-y-0.5">
          <li>A link that names the dish.</li>
          <li>One that names its section.</li>
          <li>The till or kiosk it was sent from.</li>
          <li>Its revenue stream, then its order type.</li>
          <li>A link for all but some dishes.</li>
          <li>A link for every dish.</li>
        </ol>
        <p className="text-sm text-muted-foreground">Two links that are just as close both apply: from the pass to the board and to a runner at once. Links to printers are judged on their own, so a printer still gets a dish that another link sends to a station.</p>
        {shared && <p className="text-sm text-muted-foreground">A venue without a station of a box&apos;s name skips that box&apos;s links.</p>}
      </Fold>
      <Fold id="flow-timers" title="Timers" says={timers.length ? count(timers.length, 'timer') + ' on this flow.' : 'None on this flow.'} testid="flow-timers">
        <p className="text-sm text-muted-foreground">
          A timer measures how long dishes take from one point to a box someone taps, against a target. It is a dotted purple line on the picture and changes nothing in the kitchen. The figures are in Till reports, Kitchen.
        </p>
        {canManage && (
          <Btn onClick={onTimer} disabled={timers.length >= MAX_TIMERS} data-testid="flow-add-timer"><Timer className="w-4 h-4" /> Add a timer</Btn>
        )}
        {timers.length >= MAX_TIMERS && <p className="text-sm text-muted-foreground">A flow has at most {MAX_TIMERS} timers.</p>}
      </Fold>
    </>
  )
}

/** Make, copy or rename a flow. */
export function FlowModal({ mode, venueId, venueName, flow, onClose, onSaved }) {
  const api = useApi()
  const first = mode === 'rename' ? flow.name : mode === 'copy' ? ('Copy of ' + flow.name).slice(0, 40) : ''
  const [name, setName] = useState(first)
  // Where it's used: this venue only, or every venue (a copy starts like the flow it copies).
  const [where, setWhere] = useState(mode === 'copy' && flow.shared ? 'all' : 'here')
  const save = useMutation({
    mutationFn: () => mode === 'rename'
      ? api.patch(`/pos/kds-flows/${flow.id}`, { name: name.trim() })
      : api.post(`/pos/venues/${venueId}/kds-flows`, { name: name.trim(), copy_from: mode === 'copy' ? flow.id : null, shared: where === 'all' }),
    onSuccess: onSaved,
  })
  const title = mode === 'rename' ? 'Rename ' + flow.name : mode === 'copy' ? 'Copy ' + flow.name : 'New kitchen flow'
  return (
    <Modal title={title} onClose={onClose} dirty={name !== first} testid="flow-modal"
      footer={<>
        <Btn kind="main" busy={save.isPending} disabled={!name.trim()} onClick={() => save.mutate()}>
          {mode === 'rename' ? 'Save the name' : mode === 'copy' ? 'Make the copy' : 'Make the flow'}
        </Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>}>
      <Field label="Name" hint="Kitchen screens list the flows by name, so say when it is for.">
        <input className={inputCls} value={name} maxLength={40} autoFocus onChange={e => setName(e.target.value)} placeholder="e.g. Busy night, One cook, Grill down"
          onKeyDown={e => { if (e.key === 'Enter' && name.trim() && !save.isPending) save.mutate() }} />
      </Field>
      {mode !== 'rename' && (
        <Field label="Who can use it" group>
          <Segmented value={where} onChange={setWhere} label="Who can use it"
            options={[{ value: 'here', label: 'Only ' + venueName }, { value: 'all', label: 'Every venue' }]} />
        </Field>
      )}
      {mode !== 'rename' && where === 'all' && (
        <p className="text-sm text-muted-foreground" data-testid="flow-modal-shared">
          Each box is the venue&apos;s own station of that name, so dishes go to each venue&apos;s own Grill, Pass and so on. Revenue streams and tills are matched by name too.
        </p>
      )}
      {mode === 'new' && <p className="text-sm text-muted-foreground">It starts empty, and the kitchen doesn&apos;t follow it until you switch to it. To start from the one you are looking at, use Copy.</p>}
      {mode === 'copy' && (
        <p className="text-sm text-muted-foreground">
          It has the same boxes and links as {flow.name}, ready to change. The kitchen doesn&apos;t follow it until you switch to it.
          {where === 'all' && !flow.shared && ' Its stations become boxes by name, and its tills and revenue streams go by theirs.'}
          {where === 'here' && flow.shared && ' Its boxes become ' + venueName + '\'s stations of those names, and boxes it has no station for are left out.'}
        </p>
      )}
      <ErrorNote error={save.error} />
    </Modal>
  )
}

export function OrderFlowsModal({ venueId, flows, activeId, onClose, onSaved }) {
  const api = useApi()
  const own = flows.filter(f => !f.shared)
  const shared = flows.filter(f => f.shared)
  const reorder = useMutation({
    mutationFn: ({ ids, isShared }) => api.put(isShared ? '/pos/kds-flows/shared/order' : `/pos/venues/${venueId}/kds-flows/order`, { ids }),
    onSettled: onSaved,
  })
  const row = f => (
    <div className="flex items-center gap-2 min-h-[48px]" data-testid="flow-order-row">
      <span className="flex-1 min-w-0 break-words text-sm font-medium">{f.name}</span>
      {f.id === activeId && <Chip tone="done">In use</Chip>}
    </div>
  )
  return (
    <Modal title="Order the kitchen flows" onClose={onClose} dirty={false}>
      <p className="text-sm text-muted-foreground">Drag to change the order. It is kept as you drop. Kitchen screens list this venue&apos;s own flows first, then the shared ones.</p>
      {own.length > 0 && (
        <div className="space-y-1.5" data-testid="flow-order-own">
          {shared.length > 0 && <p className="text-sm font-semibold">This venue&apos;s own</p>}
          <SortableRows items={own} onReorder={ids => reorder.mutate({ ids, isShared: false })} renderItem={row} />
        </div>
      )}
      {shared.length > 0 && (
        <div className="space-y-1.5" data-testid="flow-order-shared">
          <p className="text-sm font-semibold">Shared, in the same order at every venue</p>
          <SortableRows items={shared} onReorder={ids => reorder.mutate({ ids, isShared: true })} renderItem={row} />
        </div>
      )}
      <ErrorNote error={reorder.error} />
    </Modal>
  )
}

// ── Adding a box ────────────────────────────────────────────────

/**
 * Something to add: a tap adds it, and dragging it by its grip onto the
 * picture puts it where it is dropped. onDrag(point | null): where the finger
 * is, onDrop(point): where it let go (both in the window).
 */
function AddRow({ name, hint, colour, onTap, onDrag, onDrop, testid }) {
  const at = useRef(null)
  const down = e => {
    if (e.button && e.button !== 0) return
    at.current = { x: e.clientX, y: e.clientY, moved: false }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  const move = e => {
    const g = at.current
    if (!g) return
    if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) > 6) g.moved = true
    if (g.moved) onDrag({ x: e.clientX, y: e.clientY, name, colour })
  }
  const up = e => {
    const g = at.current
    at.current = null
    onDrag(null)
    if (!g) return
    if (g.moved) onDrop({ x: e.clientX, y: e.clientY })
    else onTap()
  }
  return (
    <div className="flex items-stretch rounded-xl border bg-background overflow-hidden" data-testid={testid}>
      <span onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { at.current = null; onDrag(null) }} style={{ touchAction: 'none' }} aria-hidden="true"
        className="w-12 shrink-0 flex items-center justify-center text-muted-foreground cursor-grab"><GripVertical className="w-4 h-4" /></span>
      {/* kit-ok: a whole row that adds a box */}
      <button type="button" onClick={onTap} className="flex-1 min-w-0 text-left py-2 pr-3 min-h-[52px] flex items-center gap-2.5 hover:bg-muted touch-manipulation">
        <span className="w-1.5 self-stretch rounded-full shrink-0" style={{ background: colour }} />
        <span className="min-w-0">
          <span className="block text-sm font-semibold">{name}</span>
          {hint && <span className="block text-sm text-muted-foreground">{hint}</span>}
        </span>
      </button>
    </div>
  )
}

/** What can go on the picture: this venue's stations that aren't on it, then something new. */
export function AddPanel({ stations, shared, onStation, onKind, onDrag, onClose }) {
  return (
    <Panel title="Add a box" onClose={onClose} testid="flow-add">
      <p className="text-muted-foreground">Tap one to add it, or drag it by its grip to where you want it.</p>
      {stations.length > 0 && (
        <div className="space-y-2" data-testid="flow-off">
          <p className="font-semibold">Your stations not in this flow</p>
          {stations.map(st => (
            <AddRow key={st.id} name={st.name} hint={KIND_LABELS[st.kind]} colour={st.colour || KIND_STRIP[st.kind]} testid="flow-add-station" onDrag={onDrag}
              onTap={() => onStation(st)} onDrop={p => onStation(st, p)} />
          ))}
        </div>
      )}
      <div className="space-y-2">
        <p className="font-semibold">{shared ? 'Something new' : 'A new station'}</p>
        {STATION_KINDS.map(k => (
          <AddRow key={k} name={KIND_LABELS[k]} hint={KIND_DOES[k]} colour={KIND_STRIP[k]} testid={'flow-add-' + k} onDrag={onDrag}
            onTap={() => onKind(k)} onDrop={p => onKind(k, p)} />
        ))}
      </div>
    </Panel>
  )
}

// ── A shared flow at each venue ─────────────────────────────────

/** Adds the stations a venue lacks for a shared flow's boxes (by name, with the box's kind). */
function useAddStations(venueId) {
  const api = useApi()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ placeId, boxes }) => {
      for (const b of boxes) await api.post(`/pos/venues/${placeId}/kds-stations`, { name: tidyName(b.name), kind: b.kind })
    },
    // Also after one of several was refused: the ones made are there.
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['pos-setup', venueId] })
      qc.invalidateQueries({ queryKey: ['prep-times'] })
    },
  })
}

/** Which boxes each venue has no station for (its links are left out there), with Add them. */
export function PlacesNote({ places, venueId, canManage }) {
  const add = useAddStations(venueId)
  const short = places.filter(p => p.missing.length || p.differs.length)
  if (!places.length) return null
  if (!short.length) return <p className="text-sm text-muted-foreground flex items-center gap-2" data-testid="flow-places"><MapPin className="w-4 h-4 shrink-0" /> Every venue has a station for each box.</p>
  return (
    <Note testid="flow-places" className="space-y-2">
      {short.map(p => (
        <div key={p.id} className="flex flex-wrap items-center gap-2" data-testid="flow-place">
          <span className="flex-1 min-w-[12rem]">
            {p.missing.length > 0 && <><b>{p.name}</b> has no {listWords(p.missing.map(b => b.name), 'or')}, so those links are left out there. </>}
            {p.differs.map(d => (
              <span key={d.box.id}>At <b>{p.name}</b>, {d.station.name} is set up as {KIND_LABELS[d.station.kind]} and works as one. </span>
            ))}
          </span>
          {canManage && p.missing.length > 0 && (
            <Btn className="text-foreground" busy={add.isPending && add.variables?.placeId === p.id} disabled={add.isPending} onClick={() => add.mutate({ placeId: p.id, boxes: p.missing })}>
              <Plus className="w-4 h-4" /> Add {p.missing.length === 1 ? 'it' : 'them'} at {p.name}
            </Btn>
          )}
        </div>
      ))}
      <ErrorNote error={add.error} />
    </Note>
  )
}

// ── A timer ─────────────────────────────────────────────────────

export function TimerPanel({ timer: t, names, nameOf, canManage, onChange, onRemove, onClose }) {
  const from = nameOf(t.from === START ? null : t.from)
  const to = nameOf(t.to)
  return (
    <Panel title={timerLabel(t, names)} onClose={onClose} testid="flow-timer-panel">
      <p className="text-muted-foreground">
        How long dishes take from {t.from === START ? 'the order being sent' : from} to being tapped done at {to}. It changes nothing in the kitchen. The figures are in Till reports, Kitchen.
      </p>
      {canManage ? (
        <>
          <Field label="Name" hint="Leave it empty to use the two boxes' names.">
            <input className={inputCls} value={t.name} maxLength={40} placeholder={from + ' to ' + to}
              onChange={e => onChange({ name: e.target.value })} data-testid="flow-timer-name" />
          </Field>
          {t.from !== START && (
            <Field group label="It starts when">
              <Segmented value={t.from_when} onChange={v => onChange({ from_when: v })} label="It starts when"
                options={[{ value: 'reached', label: 'A dish gets there' }, { value: 'done', label: 'It is tapped done' }]} />
            </Field>
          )}
          <Field group label="It times" hint={t.per === 'ticket'
            ? 'One time for an order: from its first dish to start, to its last one tapped done at ' + to + '.'
            : 'One time for each dish that passes both boxes.'}>
            <Segmented value={t.per} onChange={v => onChange({ per: v })} label="It times"
              options={[{ value: 'dish', label: 'Each dish' }, { value: 'ticket', label: 'Each ticket' }]} />
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            It should take
            <NumberBox value={t.target_mins} min={1} max={240} ariaLabel="Target in minutes" onChange={v => onChange({ target_mins: v })} className="w-20" />
            minutes or less.
          </div>
          {!t.target_mins && <p className="text-red-700">Type a target, from 1 to 240 minutes.</p>}
          <ConfirmDelete text="Take the timer out" label="Remove timer" confirmLabel="Yes, take it out" onConfirm={onRemove} />
        </>
      ) : (
        <p>It starts {t.from === START ? 'when the order is sent' : t.from_when === 'done' ? 'when ' + from + ' is done' : 'when a dish reaches ' + from}, times {t.per === 'ticket' ? 'each ticket' : 'each dish'}, and should take {count(t.target_mins, 'minute')} or less.</p>
      )}
    </Panel>
  )
}

// ── A link ──────────────────────────────────────────────────────


export function LinkPanel({ link, lk, setup, shared, canManage, nameOf, fromBalance, boxSettings, siblings, onChange, onRemove, onClose }) {
  const [q, setQ] = useState('')
  // Which dishes: every, only these, all but these. The last two with nothing picked yet still take every dish,
  // so the one tapped is kept here. Else the link says it (linkMode()): Undo changes the link under this panel.
  const [tapped, setTapped] = useState(null)
  const mode = linkMode(link, tapped)
  const kept = useRef([]) // what was picked, for a change of mind after Every dish
  const title = nameOf(link.from) + ' to ' + nameOf(link.to)
  const remove = canManage && <ConfirmDelete text="Take the link out" label="Remove link" confirmLabel="Yes, take it out" onConfirm={onRemove} />
  if (fromBalance) {
    return (
      <Panel title={title} onClose={onClose} testid="flow-link-panel">
        <p>
          {nameOf(link.from)} shares its tickets between the stations it is linked to: each one goes to {balanceRule(boxSettings)}. So these links take every dish it gets.
          {busyRule(boxSettings, setup) && ' ' + busyRule(boxSettings, setup)}
        </p>
        {remove}
      </Panel>
    )
  }
  // A filter entry is { kind, id }, or (a shared flow's streams and tills) { kind, name }.
  const has = t => link.targets.some(x => targetKey(x) === targetKey(t))
  const toggle = t => {
    setTapped(mode)
    onChange({ targets: has(t) ? link.targets.filter(x => targetKey(x) !== targetKey(t)) : [...link.targets, t], exclude: mode === 'except' })
  }
  const pickMode = v => {
    setTapped(v)
    if (v === 'every') { if (link.targets.length) kept.current = link.targets; onChange({ targets: [], exclude: false }) }
    else onChange({ exclude: v === 'except', targets: link.targets.length ? link.targets : kept.current })
  }
  const term = q.trim().toLowerCase()
  const matches = term.length >= 2 ? [
    ...(setup.sections || []).filter(s => s.title.toLowerCase().includes(term) && !has({ kind: 'section', id: s.id })).slice(0, 6)
      .map(s => ({ key: 'section' + s.id, kind: 'section', id: s.id, name: 'Every dish in ' + s.title, sub: lk.sections[s.id]?.menu })),
    ...(setup.items || []).filter(i => i.name.toLowerCase().includes(term) && !has({ kind: 'item', id: i.id })).slice(0, 8)
      .map(i => ({ key: 'item' + i.id, kind: 'item', id: i.id, name: i.name, sub: lk.sections[i.section_id]?.title })),
  ] : []
  // Streams and tills: this venue's by id, or (shared) every venue's names.
  const names = setup.kds_shared_names || {}
  const picks = (kind, own) => (shared
    ? (names[kind] || []).map(n => ({ key: n, label: n, target: { kind, name: n } }))
    : own.map(x => ({ key: x.id, label: x.name, target: { kind, id: x.id } })))
    .map(x => ({ ...x, on: has(x.target) }))
  const streams = picks('revenue_stream', (setup.revenue_streams || []).filter(r => r.is_active !== false))
  const devices = picks('device', lk.deviceList)
  const types = (setup.order_types || []).filter(t => t.is_active !== false).map(t => ({ key: t.id, label: t.name, target: { kind: 'order_type', id: t.id }, on: has({ kind: 'order_type', id: t.id }) }))
  const group = (label, options, testid) => options.length > 0 && (
    <Field group label={label}>
      <div data-testid={testid}><Picks label={label} options={options.map(o => ({ value: o.key, label: o.label }))} value={options.filter(o => o.on).map(o => o.key)} onToggle={k => toggle(options.find(o => o.key === k).target)} /></div>
    </Field>
  )
  const except = mode === 'except'
  const closer = siblings.length > 0 && !link.always
  return (
    <Panel title={title} onClose={onClose} testid="flow-link-panel">
      <div className="space-y-3" data-testid="flow-link-which">
        <Field group label="Which dishes go this way?">
          {canManage
            ? (
              <Segmented value={mode} onChange={pickMode} label="Which dishes go this way?" testid="flow-link-mode"
                options={[{ value: 'every', label: 'Every dish' }, { value: 'only', label: 'Only some' }, { value: 'except', label: 'All but some' }]} />
            )
            : <p>{link.targets.length ? (except ? 'Every dish but these:' : 'Only these:') : 'Every dish.'}</p>}
        </Field>
        {link.targets.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {link.targets.map(t => (canManage
              ? (
                <Btn key={targetKey(t)} onClick={() => toggle(t)} aria-label={'Take out ' + targetName(t, lk)} data-testid="flow-link-target" className="rounded-full max-w-full">
                  <span className="truncate">{targetWords(t, lk)}</span> <X className="w-4 h-4 shrink-0" />
                </Btn>
              )
              : <Chip key={targetKey(t)} testid="flow-link-target">{targetWords(t, lk)}</Chip>))}
          </div>
        )}
        {canManage && mode !== 'every' && !link.targets.length && <Note>Nothing picked yet, so every dish goes this way. Pick {except ? 'the ones that don\'t' : 'the ones that do'} below.</Note>}
        {closer && (
          <p className="text-muted-foreground">A dish that another link from {nameOf(link.from)} names more closely goes that way instead.</p>
        )}
      </div>
      {canManage && mode !== 'every' && (
        <>
          <Field group label="Dishes and sections">
            <FindOne value={q} onChange={setQ} rows={matches} label="Find a section or dish" onPick={m => { toggle({ kind: m.kind, id: m.id }); setQ('') }} />
          </Field>
          {group('Order types', types)}
          {group(shared ? 'Sent from the till or kiosk called' : 'Sent from', devices, 'flow-link-devices')}
          {group(shared ? 'The revenue stream called' : 'Revenue streams', streams)}
        </>
      )}
      {canManage
        ? (
          <Check label="Go this way as well as the others" testid="flow-link-always" checked={!!link.always} onChange={v => onChange({ always: v })}
            hint={'Its dishes always take this link too, whatever the other links from ' + nameOf(link.from) + ' decide.'} />
        )
        : link.always && <p className="font-medium" data-testid="flow-link-always-on">Its dishes always take this link too, whatever the other links from {nameOf(link.from)} decide.</p>}
      {remove}
    </Panel>
  )
}

// ── A box ───────────────────────────────────────────────────────

export function NodePanel({ id, venueId, station, box, boxes, setup, links, nameOf, labelOf, canManage, onEdit, onLink, onLinkInto, onTakeOut, onBox, onPick, onClose }) {
  const out = links.filter(l => (l.from || START) === id)
  const into = links.filter(l => l.to === id)
  const s = station?.settings || {}
  const [asking, setAsking] = useState(false)
  const linkCount = out.length + into.length
  const kind = box ? box.kind : station?.kind
  const add = useAddStations(venueId)
  // A printer box's ticket design, named when it isn't the venue's.
  const kd = useKitchenDesigns(station?.kind === 'printer' ? venueId : null)
  const printsIn = printerDesignOf(s, kd)
  const printer = (setup.printers || []).find(p => p.id === s.printer_id)?.name
  const nameClash = box && tidyName(box.name) && (boxes || []).some(b => b.id !== box.id && flowName(b.name) === flowName(box.name))
  return (
    <Panel title={nameOf(id)} onClose={onClose} testid="flow-node-panel">
      {id === START && <p>Every order from the till, the kiosks and online starts here.</p>}
      {kind && !box && <p><b>{KIND_LABELS[kind]}.</b> {KIND_DOES[kind]}</p>}
      {box && (
        <div className="space-y-3" data-testid="flow-box-edit">
          {canManage
            ? (
              <>
                <Field label="Box name" hint="Each venue uses its own station of this name.">
                  <input className={inputCls} value={box.name} maxLength={40} onChange={e => onBox({ name: e.target.value })} aria-label="Box name" data-testid="flow-box-name" />
                </Field>
                {nameClash && <p className="text-red-700">Another box has this name.</p>}
                <Fold id="flow-box-kind" title="What it is" says={KIND_LABELS[box.kind] + '. ' + KIND_DOES[box.kind]}>
                  <Cards className="sm:grid-cols-1" value={box.kind} onChange={k => onBox({ kind: k })} label="Kind" options={STATION_KINDS.map(k => ({ value: k, label: KIND_LABELS[k], hint: KIND_DOES[k], colour: KIND_STRIP[k] }))} />
                  <p className="text-sm text-muted-foreground">This is for drawing and checking the flow. Each venue&apos;s station works as its own kind.</p>
                </Fold>
              </>
            )
            : <p><b>{KIND_LABELS[box.kind]}.</b> {KIND_DOES[box.kind]}</p>}
          <div className="space-y-1.5" data-testid="flow-box-places">
            <p className="font-semibold">At each venue</p>
            {(setup.kds_locations || []).map(v => {
              const st = v.stations.find(x => flowName(x.name) === flowName(box.name))
              return (
                <div key={v.id} className="flex flex-wrap items-center gap-2 rounded-lg border bg-background px-3 py-1.5 min-h-[48px]" data-testid="flow-box-place">
                  <span className="flex-1 min-w-[9rem]">
                    <span className="font-medium">{v.name}</span>
                    <span className="block text-muted-foreground">
                      {st
                        ? 'Uses its ' + st.name + (st.kind !== box.kind ? ', set up as ' + KIND_LABELS[st.kind] : '') + (!st.is_active ? ', not in use now' : '')
                        : 'Has no ' + (tidyName(box.name) || 'station of this name') + ', so its links are left out'}
                    </span>
                  </span>
                  {!st && canManage && (
                    <Btn busy={add.isPending && add.variables?.placeId === v.id} disabled={add.isPending || !tidyName(box.name)} onClick={() => add.mutate({ placeId: v.id, boxes: [box] })}>
                      <Plus className="w-4 h-4" /> Add it
                    </Btn>
                  )}
                </div>
              )
            })}
            <ErrorNote error={add.error} />
          </div>
        </div>
      )}
      {station && (
        <div className="space-y-1" data-testid={{ balance: 'flow-balance-note', sleeper: 'flow-sleeper-note', setter: 'flow-setter-note', printer: 'flow-printer-note' }[station.kind]}>
          {box && <p className="font-semibold">At this venue</p>}
          {!station.is_active && <p><Chip tone="due">Not in use</Chip> {offWords(station.kind)[0].toUpperCase() + offWords(station.kind).slice(1)}.</p>}
          <p>{stationLine(station, setup, { printer })}</p>
          {station.kind === 'printer' && kd.ready && (printsIn.own || printAsOf(printsIn.design?.layout) !== 'order') && (
            <p data-testid="flow-printer-design">{printsIn.own ? 'Its own ticket design is ' + printsIn.own.name : 'The venue\'s kitchen design is ' + printsIn.name}, which prints {printAsWords(printsIn.design?.layout)}.</p>
          )}
          {station.kind === 'sleeper' && s.hold_mode === 'together' && <TogetherNote venueId={venueId} station={station} />}
        </div>
      )}
      {[
        id !== START && ['Dishes come from', into, l => nameOf(l.from), onLinkInto, 'Pick where from'],
        kind !== 'board' && ['Dishes go on to', out, l => nameOf(l.to), onLink, 'Pick where to'],
      ].filter(Boolean).map(([label, list, name, onAdd, add]) => (
        <div key={label} className="space-y-1.5">
          <p className="font-semibold">{label}</p>
          {!list.length && <p className="text-muted-foreground">{onAdd === onLinkInto ? 'Nowhere yet, so no dish gets here.' : kind === 'printer' || kind === 'runner' || kind === 'expo' ? 'Nowhere: this is the end of the way.' : 'Nowhere yet.'}</p>}
          {list.map(l => (
            <Btn key={l.key} onClick={() => onPick(l.key)} className="w-full h-auto min-h-[48px] py-2 justify-start text-left whitespace-normal">
              <span className="min-w-0 flex-1"><span className="block font-semibold">{name(l)}</span><span className="block text-muted-foreground">{labelOf(l)}</span></span>
              <ArrowRight className="w-4 h-4 shrink-0 text-muted-foreground" />
            </Btn>
          ))}
          {canManage && <Btn kind={list.length ? 'quiet' : 'next'} onClick={onAdd} data-testid={onAdd === onLinkInto ? 'flow-link-into' : 'flow-link-on'}><Plus className="w-4 h-4" /> {add}</Btn>}
        </div>
      ))}
      {canManage && (
        <div className="flex flex-wrap gap-2">
          {station && <Btn onClick={() => onEdit(station)}><Settings2 className="w-4 h-4" /> Settings{box ? ' here' : ''}</Btn>}
          {(station || box) && !asking && <Btn onClick={() => setAsking(true)}><MinusCircle className="w-4 h-4" /> Take it out</Btn>}
        </div>
      )}
      {canManage && asking && (
        <Ask title={'Take ' + nameOf(id) + ' out of this flow?'} testid="flow-take-out"
          text={(linkCount ? (linkCount === 1 ? 'Its link goes' : 'Its ' + linkCount + ' links go') + ' with it. ' : '')
            + (box ? 'It goes from this flow at every venue. The stations and their screens stay for other flows.' : 'No dish goes there while this flow is in use. The station and its screens stay for your other flows.')
            + ' Nothing changes until you save the flow.'}
          yes="Yes, take it out" no="Keep it" onYes={onTakeOut} onNo={() => setAsking(false)} />
      )}
      {kind && (
        <Fold id="flow-node-how" title="How it works" testid="flow-node-how">
          <p className="text-sm">{KIND_MORE[kind]}</p>
          {kind === 'printer' && (
            <p className="text-sm">Dishes on hold print as HOLD, then FIRE when their course is fired. With a link from Orders in and one from the pass, it prints when the dish is sent and again when the pass is done with it. Links that bring a dish at the same moment print it once. Check a dish says when it prints.</p>
          )}
          {kind === 'sleeper' && s.hold_mode !== 'together' && <p className="text-sm">Give the links into it a filter, like Delivery orders, so only those wait, and link Orders in straight to the stations for everything else. A dish made again doesn&apos;t wait again.</p>}
          {kind === 'setter' && <p className="text-sm">Put it before a station to say the dish is there, or after one to say it has left.</p>}
          {kind === 'board' && <p className="text-sm">To show it, add an Order status part to a signage screen&apos;s board and pick {nameOf(id)}.</p>}
        </Fold>
      )}
    </Panel>
  )
}

/**
 * A Finish together Sleeper's panel: what it does, and the dishes going
 * through it in the flow in use with no prep time (not held), from the prep
 * times view (kitchenSvc.js prepTimesView()).
 */
function TogetherNote({ venueId, station }) {
  const q = usePrepTimes(venueId)
  const z = (q.data?.sleepers || []).find(x => x.id === station.id)
  const names = Object.fromEntries((q.data?.dishes || []).map(d => [d.id, d.name]))
  const sleeperName = Object.fromEntries((q.data?.sleepers || []).map(x => [x.id, x.name]))
  // A dish another Finish together Sleeper holds first goes straight through this one.
  const mine = (z?.dishes || []).filter(d => !d.before)
  const none = mine.filter(d => d.finish_secs == null)
  const first = [...new Set((z?.dishes || []).map(d => d.before).filter(Boolean))]
  return (
    <>
      <p className="text-muted-foreground">The slowest dish goes straight on and each quicker one waits the difference, by the prep times of the stations after it. The times are under Kitchen screens, Prep times.</p>
      {first.length > 0 && (
        <p className="text-amber-800" data-testid="flow-sleeper-before">
          {listWords(first.map(id => sleeperName[id] || 'Another Sleeper'))} {first.length === 1 ? 'holds its' : 'hold their'} dishes first, so those go straight through here.
        </p>
      )}
      {z && (none.length
        ? <p className="text-amber-800" data-testid="flow-sleeper-untimed">Not held in the flow in use, because they have no prep time: {none.slice(0, 8).map(d => names[d.item_id] || 'a dish').join(', ')}{none.length > 8 ? ' and ' + (none.length - 8) + ' more' : ''}.</p>
        : mine.length > 0 && <p data-testid="flow-sleeper-untimed">Every dish going through it has a prep time.</p>)}
      <ErrorNote error={q.error} />
    </>
  )
}

// ── Check a dish ────────────────────────────────────────────────

/**
 * What a Finish together Sleeper does with the dish Check a dish looks at:
 * its time to finish after the Sleeper (finishAfter(), the same rule the
 * kitchen holds it by, with the times used now) or why it isn't held.
 */
function togetherWords(route, itemId, sid, cfg, nameOf) {
  const first = togetherBefore(route, sid, cfg)
  if (first) return 'At ' + nameOf(sid) + ' it goes straight on, because ' + nameOf(first) + ' has held it already.'
  const f = finishAfter(route, itemId, sid, cfg)
  const cap = cfg.stations[sid]?.settings?.delay_mins
  if (f.secs == null) return 'At ' + nameOf(sid) + ' it isn\'t held: it has no prep time at ' + listWords(f.missing.map(nameOf)) + '. Give it one under Kitchen screens, Prep times.'
  if (!f.prep.length) return 'At ' + nameOf(sid) + ' it waits for the slowest dish sent with it, ' + cap + ' minutes at most: there is nothing to make after it.'
  const parts = f.prep.map(p => nameOf(p.station_id) + ' ' + prepTimeText(p.prep_secs) + (p.extra_secs ? ' and ' + (p.extra_secs / 60) + ' min extra' : ''))
  return 'At ' + nameOf(sid) + ' it needs ' + prepTimeText(f.secs) + ' to finish (' + listWords(parts) + '). Sent with slower dishes it waits the difference, ' + cap + ' minutes at most.'
}

/**
 * When printer `id` prints the dish, in words, from printerPrints()
 * (shared/pos/kitchenPrint.js): one phrase per ticket, so arrows that bring
 * the dish at the same moment (one through a Setter) are one print, and a
 * Splitter's stations are one or the other.
 */
function printWays(route, id, nameOf, kindOf) {
  const names = ids => ids.map(nameOf).join(' or ')
  const moment = ids => (ids[0] === START ? 'it is sent' : names(ids) + (kindOf(ids[0]) === 'sleeper' ? ' sends it on' : ' is done with it'))
  const ticket = at => (at.length === 1 ? 'when ' + moment(at[0]) : 'once ' + at.map(names).join(' and ') + ' are done with it')
  const outcomes = printerPrints(route, id, kindOf)
  if (!outcomes.some(o => o.prints.length)) return nameOf(id) + ' doesn\'t print it.'
  return nameOf(id) + ' prints it ' + outcomes.map(o => {
    const when = o.prints.length ? o.prints.map(ticket).join(', and again ') : 'not at all'
    const pick = o.if && Object.entries(o.if).map(([box, ids]) => nameOf(box) + ' sends it to ' + names(ids)).join(' and ')
    return when + (pick ? ' if ' + pick : '')
  }).join('; ') + '.'
}

export function CheckPanel({ setup, lk, shared, check, setCheck, route, skipped, closed, nameOf, kindOf, settingsOf, onClose }) {
  const [q, setQ] = useState('')
  // Finish together Sleepers on the way: the prep times they hold the dish by.
  const togetherIds = Object.keys(route || {}).filter(id => kindOf(id) === 'sleeper' && settingsOf(id).hold_mode === 'together')
  const prep = usePrepTimes(setup.venue?.id, togetherIds.length > 0)
  const prepCfg = useMemo(() => {
    const stations = {}
    for (const id of Object.keys(route || {})) stations[id] = { kind: kindOf(id), settings: settingsOf(id) }
    const prep_times = {}
    // A shared flow's boxes stand for this location's stations of the same name.
    const here = Object.fromEntries([...(setup.kds_stations || [])].sort((a, b) => a.is_active - b.is_active).map(st => [flowName(st.name), st.id]))
    const stationOf = id => (shared ? here[flowName(nameOf(id))] : id)
    for (const id of Object.keys(stations)) {
      if (stations[id].kind !== 'prep') continue
      for (const t of prep.data?.times || []) {
        if (t.station_id !== stationOf(id)) continue
        const secs = usedPrepSecs(t)
        if (secs != null) (prep_times[id] ||= {})[t.item_id] = secs
      }
    }
    return { stations, prep_times }
  }, [route, prep.data, shared, setup.kds_stations]) // eslint-disable-line react-hooks/exhaustive-deps
  const term = q.trim().toLowerCase()
  const rows = (setup.items || []).filter(i => i.name.toLowerCase().includes(term)).slice(0, 8).map(i => ({ key: i.id, name: i.name, sub: lk.sections[i.section_id]?.title }))
  const item = lk.items[check.item_id]
  // The way as steps: boxes at the same distance from Orders in side by side.
  const steps = useMemo(() => {
    if (!route) return []
    const depth = {}
    const d = (id, n = 0) => {
      if (depth[id] != null) return depth[id]
      const preds = (route[id] || []).filter(p => p !== START)
      depth[id] = !preds.length || n > 40 ? 1 : Math.max(...preds.map(p => d(p, n + 1))) + 1
      return depth[id]
    }
    const by = {}
    for (const id of Object.keys(route)) (by[d(id)] = by[d(id)] || []).push(id)
    return Object.keys(by).sort((a, b) => a - b).map(k => by[k])
  }, [route])
  const passes = [...new Set(steps.flat())]
  const put = patch => setCheck(c => ({ ...c, ...patch }))
  return (
    <Panel title="Check a dish" onClose={onClose} testid="flow-check">
      <p className="text-muted-foreground">See the way one dish takes, lit up on the picture.</p>
      <FindOne value={q} onChange={setQ} rows={rows} label={item ? 'Find another dish' : 'Find a dish'} onPick={r => { put({ item_id: r.key }); setQ('') }} />
      <Field label="Order type">
        <Pick className="w-full" value={check.order_type_id} onChange={v => put({ order_type_id: v })}>
          {(setup.order_types || []).filter(t => t.is_active !== false).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </Pick>
      </Field>
      {(setup.revenue_streams || []).length > 0 && (
        <Field label="Revenue stream">
          <Pick className="w-full" value={check.revenue_stream_id} onChange={v => put({ revenue_stream_id: v })}>
            <option value="">Any revenue stream</option>
            {setup.revenue_streams.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Pick>
        </Field>
      )}
      {lk.deviceList.length > 0 && (
        <Field label="Sent from">
          <Pick className="w-full" value={check.device_id} onChange={v => put({ device_id: v })} data-testid="flow-check-device">
            <option value="">Any till or kiosk</option>
            {lk.deviceList.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Pick>
        </Field>
      )}
      {item && route && (
        <div className="rounded-xl bg-muted p-3 space-y-2" data-testid="flow-check-result">
          <p className="text-base font-extrabold">{item.name}</p>
          {!steps.length
            ? <p>{closed ? 'Every station it would go to is switched off' : 'No link takes this dish'}, so it won&apos;t show on any kitchen screen.</p>
            : (
              <ol className="space-y-1">
                <li>Orders in</li>
                {steps.map((ids, i) => {
                  // A Splitter's stations: one of them, not all.
                  const oneOf = ids.length > 1 && ids.every(id => (route[id] || []).some(p => kindOf(p) === 'balance'))
                  const label = id => nameOf(id) + (kindOf(id) !== 'sleeper' ? ''
                    : settingsOf(id).hold_mode === 'together' ? ' (held to finish together)' : ' (waits ' + (settingsOf(id).delay_mins ?? 5) + ' minutes)')
                  return <li key={i} className="flex gap-2"><ArrowRight className="w-4 h-4 mt-1 shrink-0 text-muted-foreground" aria-label="then" /><b>{listWords(ids.map(label), oneOf ? 'or' : 'and')}</b></li>
                })}
              </ol>
            )}
          {steps.length > 0 && !passes.some(id => isBumpKind(kindOf(id))) && <p data-testid="flow-check-unseen">It reaches no station with a kitchen screen.</p>}
          {skipped.length > 0 && <p data-testid="flow-check-skipped">It skips {listWords(skipped.map(nameOf))}, which {skipped.length > 1 ? 'are' : 'is'} switched off.</p>}
          {passes.filter(id => kindOf(id) === 'balance').map(id => (
            <p key={id} data-testid="flow-check-split">
              {nameOf(id)} sends the ticket to {balanceRule(settingsOf(id))}.{busyRule(settingsOf(id), setup) && ' ' + busyRule(settingsOf(id), setup)}
            </p>
          ))}
          {togetherIds.map(id => (
            <p key={id} data-testid="flow-check-together">
              {prep.isLoading ? 'Loading the prep times for ' + nameOf(id) + '…' : togetherWords(route, check.item_id, id, prepCfg, nameOf)}
            </p>
          ))}
          {passes.filter(id => kindOf(id) === 'printer').map(id => <p key={id} data-testid="flow-check-print">{printWays(route, id, nameOf, kindOf)}</p>)}
          {shared && <p className="text-muted-foreground">This is the way at {setup.venue?.name}, with its own stations.</p>}
        </div>
      )}
    </Panel>
  )
}

/** A timer or a link being drawn: what to tap next. */
export function PickNote({ children, onCancel, testid, className }) {
  return (
    <div className={cn('rounded-xl border-2 border-foreground bg-background p-4 space-y-3 text-sm', className)} role="status" data-testid={testid}>
      {children}
      <Btn onClick={onCancel}>Cancel</Btn>
    </div>
  )
}
