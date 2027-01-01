// src/components/pos/KitchenFlow.jsx
//
// Store tech > Kitchen flow designer (/pos/kitchen-flow): the picture of how
// dishes move through the kitchen (docs/POS.md section 9; the rules are
// shared/pos/kitchen.js, the API PUT /pos/kds-flows/:id). It draws its own
// page: the sentence and Save at the top, the flows, the picture with what is
// tapped in it beside (KitchenFlowPanels.jsx), then the flow step by step in
// words (flowSteps() in kitchenWords.js), so it can be followed without
// reading the picture.
//
// A venue can have several flows (migration 177: a busy night, one cook,
// the grill down); one is in use. The tabs pick the flow to look at or change;
// Use this flow now puts it in use (a kitchen screen's flow button does the
// same). Dishes follow the flow in use when they are sent and keep that way.
//
// Boxes are Orders in (the till and online orders) and the venue's stations.
// A link says dishes go on from one box to the next; its filter (dishes,
// sections, revenue streams, order types, tills) says which dishes take it.
// From each box a dish takes the links whose filter names it most closely, so
// a burger can go Prep 1 > Prep 2 > Expo 1 while the fries go Prep 1 > Expo 1.
// A link set to All but some (exclude, migration 204) takes every dish its
// filter doesn't name, after the links that name the dish and before a link
// with no filter.
//
// Drag a box to move it. Drag a box's dot onto another box to link them, or
// tap the dot then tap the next box. Tap a link to choose which dishes take
// it, a box for what it does. Add a box lists this venue's stations that
// aren't in the flow (off_station_ids, migration 182: not drawn, nothing links
// to them, no dish goes there while the flow is in use) and something new: a
// tap adds it, dragging it onto the picture puts it there. Nothing is saved
// until Save the flow, but a new station is made at once, as in Kitchen
// screens.
//
// A flow can be shared by every venue (migration 192): its boxes are named
// stations, and at each venue a box is that venue's station with the same
// name (resolveSharedFlow()), so one flow sends every venue's dishes to its
// own Grill and Pass. A shared flow's revenue stream and till filters are
// names too. A box shows whether this venue has its station, and its panel
// lists every venue with Add it for those that don't.
//
// A Sleeper set to Finish together (migration 323) holds the dishes sent
// together so they finish together, by the prep times of the stations after
// it (KitchenPrepTimes.jsx): its panel says which dishes have no prep time
// (not held) in the flow in use, and Check a dish says how long the dish is
// held there and why.
//
// Timers (migration 265, shared/pos/kitchenTimers.js) are dotted arrows
// under the boxes: Add a timer, tap where it starts (Orders in, or a box:
// when a dish reaches it or is done there), then the box where it ends (one
// someone taps: prep, expo or runner). Each has a target in minutes and
// counts per dish or per ticket; the figures are in Till reports, Kitchen.
// Timers are saved with the flow and change nothing on the kitchen screens.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ChevronRight, CookingPot, GripVertical, Maximize2, Minimize2, Plus, Redo2, Route, Timer, Undo2, Wand2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { othersSaved, useUndo } from '@/components/layout/designer'
import { Btn, Chip, EmptyPage, IconBtn, Note, PageLink, SaveRow, Section, Segmented, ViewOnly } from '@/components/kit'
import { sameValue } from '@shared/editHistory.js'
import { flowHere } from '@shared/pos/flowChange.js'
import { flowProblems, flowWarnings, dishRoute, KIND_LABELS, START, isBumpKind, resolveSharedFlow, boxProblems, flowName } from '@shared/pos/kitchen.js'
import { normaliseTimers, timerProblems, timerLabel, canEndTimer, newTimerId, DEFAULT_TIMER_TARGET } from '@shared/pos/kitchenTimers.js'
import { boxWords, flowDepths, flowPageSentence, flowSentence, flowSteps, freeName, isExcept, linkLabel } from './kitchenWords'
import {
  AddPanel, CheckPanel, FlowModal, HowTo, KIND_STRIP, LinkPanel, NodePanel, OrderFlowsModal, PickNote, PlacesNote, ThisFlow, TimerPanel, tidyName,
} from './KitchenFlowPanels'
import { TechPage } from './TechPage'

export { KIND_STRIP, printAsWords, printerDesignOf, useKitchenDesigns } from './KitchenFlowPanels'

const NODE_W = 196
const NODE_H = 84      // its name and two lines of what it does
const COL = 350          // room between columns for the link labels
const ROW = 100
const PAD = 28
const TIMER_COLOUR = '#7c3aed'
// Timers run in lanes under every box, one lane each, so a label never sits on a box.
const TIMER_GAP = 44
const TIMER_STEP = 48

const KIND_STYLE = {
  start: 'border-zinc-500',
  prep: 'border-sky-500',
  expo: 'border-amber-500',
  runner: 'border-violet-500',
  board: 'border-emerald-600',
  balance: 'border-rose-500 border-dashed',
  printer: 'border-stone-600',
  sleeper: 'border-indigo-500 border-dotted',
  setter: 'border-orange-500 border-double',
}
let keySeq = 0
const newKey = () => 'new-' + (++keySeq) + '-' + Math.random().toString(36).slice(2, 7)
const nodeKey = id => id || START
// A shared flow's new box id (the API wants a uuid).
function newUuid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  const b = globalThis.crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('')
  return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20)
}

/** A location's stations by flowName(), the first of each name, one in use before one switched off (as flowHere()). */
function stationsByName(stations) {
  const out = {}
  for (const s of stations || []) if (!out[flowName(s.name)] || (s.is_active !== false && out[flowName(s.name)].is_active === false)) out[flowName(s.name)] = s
  return out
}

// A saved link as the designer edits it (key = its id while unsaved).
const linkDraft = l => ({ key: l.id, from: l.from || null, to: l.to, targets: l.targets || [], exclude: !!l.exclude, always: !!l.always })

/** What a save of a flow changes, from the setup or from what the save answered. */
const savedParts = f => ({ links: f.links || [], layout: f.layout || {}, off: f.off_station_ids || [], boxes: f.boxes || [], timers: f.timers || [] })

function seedDraft(setup, flow) {
  if (flow?.shared) {
    // A shared flow: its own boxes, whatever this location has.
    const boxes = flow.boxes || []
    const ids = new Set(boxes.map(b => b.id))
    const links = (flow.links || [])
      .filter(l => ids.has(l.to) && (!l.from || ids.has(l.from)))
      .map(linkDraft)
    return { boxes, links, off: [], layout: placeMissing({ ...(flow.layout || {}) }, boxes, links), timers: timersAt(flow.timers, ids) }
  }
  const ids = new Set(setup.kds_stations.map(s => s.id))
  // Stations this flow leaves out (deleted ones forgotten).
  const off = (flow?.off_station_ids || []).filter(id => ids.has(id))
  const here = id => ids.has(id) && !off.includes(id)
  const links = (flow?.links || [])
    .filter(l => here(l.to) && (!l.from || here(l.from)))
    .map(linkDraft)
  const inFlow = setup.kds_stations.filter(s => !off.includes(s.id))
  return { links, off, layout: placeMissing({ ...(flow?.layout || {}) }, inFlow, links), timers: timersAt(flow?.timers, new Set(inFlow.map(s => s.id))) }
}

/** A flow's timers whose ends are among these boxes (a box removed takes its timers). */
function timersAt(timers, ids) {
  return normaliseTimers(timers).filter(t => (t.from === START || ids.has(t.from)) && ids.has(t.to))
}

/**
 * A timer's dotted arrow: down from under its start box to its lane (lane i
 * under the lowest box, `floor`), along it, and up into its end box. The
 * lines pass behind boxes on the way; the label sits in the lane.
 */
function timerPath(a, b, i, floor) {
  const s = { x: a.x + NODE_W * 0.35, y: a.y + NODE_H }
  const e = { x: b.x + NODE_W * 0.65, y: b.y + NODE_H + 2 }
  const low = floor + TIMER_GAP + i * TIMER_STEP
  const r = Math.min(14, Math.abs(e.x - s.x) / 2) * (e.x >= s.x ? 1 : -1)
  return {
    d: `M ${s.x} ${s.y} L ${s.x} ${low - Math.abs(r)} Q ${s.x} ${low} ${s.x + r} ${low} L ${e.x - r} ${low} Q ${e.x} ${low} ${e.x} ${low - Math.abs(r)} L ${e.x} ${e.y}`,
    mid: { x: (s.x + e.x) / 2, y: low },
  }
}

/**
 * Gives every box without a place one (its Tidy place, moved down until it
 * overlaps nothing), so boxes stay put while links are added.
 */
function placeMissing(layout, stations, links) {
  const ids = [START, ...stations.map(s => s.id)]
  if (ids.every(id => layout[id])) return layout
  const tidy = tidyLayout(stations, links)
  const out = { ...layout }
  const clash = (p, id) => ids.some(o => o !== id && out[o] && Math.abs(out[o].x - p.x) < NODE_W + 20 && Math.abs(out[o].y - p.y) < NODE_H + 16)
  for (const id of ids) {
    if (out[id]) continue
    const p = { ...(tidy[id] || { x: PAD, y: PAD }) }
    for (let n = 0; n < 60 && clash(p, id); n++) p.y += ROW
    out[id] = p
  }
  return out
}

// Where a box on no dish's way yet goes: preps first, then expos, then runners and boards.
const KIND_COL = { prep: 1, expo: 2, runner: 3, board: 3 }

/** Columns by the longest way from Orders in; stations on no way yet by kind. */
export function tidyLayout(stations, links) {
  const depth = flowDepths(stations, links)
  const cols = {}
  for (const s of stations) {
    const d = depth[s.id] ?? KIND_COL[s.kind] ?? 1
    ;(cols[d] = cols[d] || []).push(s.id)
  }
  const out = {}
  for (const [d, list] of Object.entries(cols)) list.forEach((id, i) => { out[id] = { x: PAD + Number(d) * COL, y: PAD + i * ROW } })
  out[START] = { x: PAD, y: PAD + (((cols[1] || []).length || 1) - 1) * ROW / 2 }
  return out
}

function bezier(a, b) {
  const dx = Math.max(48, Math.abs(b.x - a.x) / 2)
  const c1 = { x: a.x + dx, y: a.y }
  const c2 = { x: b.x - dx, y: b.y }
  const at = t => {
    const u = 1 - t
    const p = k => u * u * u * a[k] + 3 * u * u * t * c1[k] + 3 * u * t * t * c2[k] + t * t * t * b[k]
    return { x: p('x'), y: p('y') }
  }
  return { d: `M ${a.x} ${a.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${b.x} ${b.y}`, at }
}

/**
 * Where each link's words sit: on its line, in the middle unless a box or
 * another link's words are there, then the nearest clear spot along it.
 */
const ALONG = Array.from({ length: 41 }, (_, i) => 0.5 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.02) // the middle first, then out to both ends
function placeLabels(links, pos, wordsOf) {
  const boxes = Object.values(pos)
  const out = {}, taken = []
  const way = l => ({ a: pos[nodeKey(l.from)], b: pos[l.to] })
  const long = l => { const { a, b } = way(l); return Math.abs(b.x - a.x) + Math.abs(b.y - a.y) }
  // The short ones first: a long one has more line to choose from.
  for (const l of links.filter(x => way(x).a && way(x).b).sort((x, y) => long(x) - long(y))) {
    const { a, b } = way(l)
    const { at } = bezier({ x: a.x + NODE_W, y: a.y + NODE_H / 2 }, { x: b.x, y: b.y + NODE_H / 2 })
    const half = Math.min(75, 16 + wordsOf(l).length * 3.7)
    const free = p => !boxes.some(n => p.x + half > n.x && p.x - half < n.x + NODE_W && p.y > n.y - 16 && p.y < n.y + NODE_H + 16)
      && !taken.some(o => Math.abs(o.x - p.x) < half + o.half && Math.abs(o.y - p.y) < 38)
    const spot = ALONG.map(at).find(free) || at(0.5)
    out[l.key] = spot
    taken.push({ ...spot, half })
  }
  return out
}

function useLookups(setup) {
  return useMemo(() => {
    const menus = Object.fromEntries((setup.menus || []).map(m => [m.id, m]))
    const sections = Object.fromEntries((setup.sections || []).map(s => [s.id, { ...s, menu: menus[s.menu_id]?.name || '' }]))
    const items = Object.fromEntries((setup.items || []).map(i => [i.id, i]))
    const streams = Object.fromEntries((setup.revenue_streams || []).map(r => [r.id, r]))
    const types = Object.fromEntries((setup.order_types || []).map(t => [t.id, t]))
    // This location's tills and kiosks (the Sent from filter).
    const deviceList = (setup.devices || []).filter(d => (d.kind === 'terminal' || d.kind === 'kiosk') && !d.revoked_at)
    const devices = Object.fromEntries(deviceList.map(d => [d.id, d]))
    return { sections, items, streams, types, devices, deviceList }
  }, [setup.menus, setup.sections, setup.items, setup.revenue_streams, setup.order_types, setup.devices])
}

// A pill on the picture is 36 px to see and 48 to tap.
const HIT = "before:absolute before:inset-x-0 before:-inset-y-1.5 before:content-['']"
// A tool that is on.
const ON = 'bg-foreground text-background border-foreground hover:bg-foreground office:hover:bg-foreground'

// ── The page ────────────────────────────────────────────────────

/** test: the button that opens the test kitchen. */
export default function KitchenFlow({ venueId, setup, canManage, onStation, test }) {
  const api = useApi()
  const qc = useQueryClient()
  const perm = usePermission('pos_setup')
  const leave = useLeaveQuestion()
  const flows = setup.kds_flows || []
  const activeId = setup.kds_active_flow_id
  const [flowId, setFlowId] = useState(activeId)
  const flow = flows.find(f => f.id === flowId) || flows.find(f => f.id === activeId) || flows[0] || null
  const [dirty, setDirty] = useState(false)
  const [full, setFull] = useState(false)
  const [modal, setModal] = useState(null)            // 'new' | 'copy' | 'rename' | 'order'
  // The prep times view's dishes for each Sleeper and station come from the
  // flow in use (any venue's, for a shared flow), so it is refreshed too.
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['pos-setup', venueId] })
    qc.invalidateQueries({ queryKey: ['prep-times'] })
  }
  const useNow = useMutation({
    mutationFn: id => api.put(`/pos/venues/${venueId}/kds-flows/active`, { flow_id: id }),
    onSuccess: refresh,
  })
  const remove = useMutation({
    mutationFn: id => api.delete(`/pos/kds-flows/${id}`),
    onSuccess: () => { setFlowId(activeId); refresh() },
  })
  const says = flowPageSentence({ flows, activeId })
  if (!flow) {
    return (
      <TechPage readOnly says={says} tools={<ViewOnly perm={perm} />}>
        <EmptyPage icon={Route} title="No kitchen flow yet" text="A flow appears here once this venue has a station: add one under Kitchen screens." />
      </TechPage>
    )
  }
  const picker = (
    <div className="flex flex-wrap items-center gap-2" data-testid="flow-bar">
      <Segmented value={flow.id} label="Kitchen flows" className="max-w-full"
        onChange={id => id !== flow.id && leave(() => { setFlowId(id); useNow.reset(); remove.reset() })}
        options={flows.map(f => ({
          value: f.id, testid: 'flow-tab',
          label: <><span className="truncate max-w-[14rem]">{f.name}</span>{f.id === activeId && <Chip tone="done">In use</Chip>}{f.shared && <span className="font-normal opacity-80">every venue</span>}</>,
        }))} />
      {canManage && <Btn onClick={() => leave(() => setModal('new'))}><Plus className="w-4 h-4" /> New flow</Btn>}
    </div>
  )
  const thisFlow = off => (
    <ThisFlow flow={flow} active={flow.id === activeId} inUse={flows.find(f => f.id === activeId)?.name} setup={setup} venueId={venueId} canManage={canManage} dirty={dirty} off={off}
      onUse={() => useNow.mutate(flow.id)} using={useNow.isPending} useError={useNow.error}
      onRename={() => setModal('rename')} onCopy={() => setModal('copy')} onOrder={flows.length > 1 ? () => setModal('order') : null}
      onDelete={() => remove.mutate(flow.id)} deleting={remove.isPending} deleteError={remove.error} />
  )
  return (
    <>
      <FlowDesigner key={flow.id} venueId={venueId} setup={setup} flow={flow} active={flows.find(f => f.id === activeId)} canManage={canManage} perm={perm} says={says} test={test}
        onStation={onStation} picker={picker} thisFlow={thisFlow} full={full} setFull={setFull} onDirty={setDirty} />
      {(modal === 'new' || modal === 'copy' || modal === 'rename') && (
        <FlowModal mode={modal} venueId={venueId} venueName={setup.venue?.name || 'this venue'} flow={flow} onClose={() => setModal(null)}
          onSaved={out => { setModal(null); if (modal !== 'rename') setFlowId(out.id); refresh() }} />
      )}
      {modal === 'order' && <OrderFlowsModal venueId={venueId} flows={flows} activeId={activeId} onClose={() => setModal(null)} onSaved={refresh} />}
    </>
  )
}

function FlowDesigner({ venueId, setup, flow, active, canManage, perm, says, test, onStation, picker, thisFlow, full, setFull, onDirty }) {
  const api = useApi()
  const qc = useQueryClient()
  const lk = useLookups(setup)
  const stations = setup.kds_stations
  const shared = !!flow.shared
  const here = useMemo(() => stationsByName(stations), [stations])
  const [draft, setDraft] = useState(() => seedDraft(setup, flow))
  const now = useRef(draft)
  now.current = draft
  // A shared flow's boxes as nodes: each with this location's station of its name (or none).
  const boxNodes = useMemo(() => (shared ? draft.boxes.map(b => {
    const st = here[flowName(b.name)] || null
    return { id: b.id, name: b.name, kind: b.kind, is_active: st ? st.is_active : true, colour: st?.colour, settings: st?.settings || {}, here: st }
  }) : []), [shared, draft.boxes, here])
  const byId = useMemo(() => Object.fromEntries((shared ? boxNodes : stations).map(s => [s.id, s])), [shared, boxNodes, stations])
  const nameOf = id => (id && id !== START ? (byId[id] ? byId[id].name || 'a box with no name' : 'a removed station') : 'Orders in')
  // The boxes of a draft: a shared flow's own, else the location's stations not left out.
  const nodesOf = d => (shared ? d.boxes : stations.filter(s => !d.off.includes(s.id)))
  const inFlowOf = off => stations.filter(s => !off.includes(s.id))

  const inFlow = useMemo(() => (shared ? boxNodes : inFlowOf(draft.off)), [shared, boxNodes, stations, draft.off]) // eslint-disable-line react-hooks/exhaustive-deps
  const offStations = useMemo(() => (shared ? [] : stations.filter(s => draft.off.includes(s.id))), [shared, stations, draft.off])
  // What is saved (or was, for a flow never laid out: its boxes in their first places); Undo goes over the draft.
  const [base, setBase] = useState(draft)
  const dirty = draft !== base && JSON.stringify(draft) !== JSON.stringify(base)
  const history = useUndo(draft, setDraft, { key: stations.map(s => s.id).join(), off: !canManage })
  // The saved copy, taken in without a step to undo.
  const takeIn = (next, d = next) => { setBase(next); history.quietly(() => setDraft(d)) }
  // Someone else's: there is no way back past it (historyAfter() in layout/undoRule.js).
  const takeTheirs = next => { setBase(next); history.startOver(() => setDraft(next)) }
  const [selected, setSelected] = useState(null)     // { link: key } | { node: id }
  const [connectFrom, setConnectFrom] = useState(null)
  const [connectInto, setConnectInto] = useState(null)
  const [refused, setRefused] = useState(null)        // why the last link drawn wasn't made
  const [timerPick, setTimerPick] = useState(null)    // { from: null | id } while adding a timer
  const [wire, setWire] = useState(null)              // { from, x, y } while dragging a new link
  const [checking, setChecking] = useState(false)
  const [adding, setAdding] = useState(false)
  const [carried, setCarried] = useState(null)        // { x, y, name, colour }: a box dragged from Add a box
  const [check, setCheck] = useState(() => ({ item_id: '', order_type_id: (setup.order_types || []).find(t => t.is_active)?.id || '', revenue_stream_id: '', device_id: '' }))
  const [saved, setSaved] = useState(false)           // since it was opened
  // A new station being made from Add a box: the ones there were, and where it was dropped.
  const waiting = useRef(null)
  // A flow that has never been laid out arranges itself as links are added,
  // until a box is moved by hand (or places are saved).
  const [autoTidy, setAutoTidy] = useState(() => !Object.keys(flow.layout || {}).length)
  // The flow bar can't open another flow while this one has unsaved changes.
  useEffect(() => { onDirty(dirty) }, [dirty]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onDirty(false), []) // eslint-disable-line react-hooks/exhaustive-deps

  // A change from elsewhere (station added, removed, saved flow): take it in,
  // keeping an unsaved draft but dropping links to stations that are gone.
  const stationKey = stations.map(s => s.id).join(',')
  const flowKey = JSON.stringify(savedParts(flow)) + '|' + stationKey
  // The flow as the server last had it here, to tell someone else's save from this page's own.
  const known = useRef({ flow: savedParts(flow), stations: stationKey })
  const [others, setOthers] = useState(false)
  useEffect(() => {
    const was = known.current
    known.current = { flow: savedParts(flow), stations: stationKey }
    // The station made from Add a box: picked, and put where it was dropped.
    const fresh = !shared && waiting.current ? stations.filter(s => !waiting.current.ids.has(s.id)) : []
    const at = fresh.length === 1 ? waiting.current.at : null
    if (fresh.length) { waiting.current = null; setSelected({ node: fresh[0].id }); setAdding(false) }
    if (at) setAutoTidy(false)
    const put = d => (at ? { ...d, layout: { ...d.layout, [fresh[0].id]: at } } : d)
    const seed = seedDraft(setup, flow)
    // A station added or taken off changes the flow with it: that isn't someone else's save.
    const theirs = was.stations === stationKey && !sameValue(was.flow, known.current.flow)
    if (!dirty) {
      if (theirs) takeTheirs(seed)
      else takeIn(seed, put(seed))
      setOthers(false)
      return
    }
    // Discard goes back to what is saved now.
    setBase(seed)
    if (theirs) setOthers(true)
    // A shared flow's boxes don't change with this venue's stations.
    if (shared) return
    setDraft(d => {
      const off = d.off.filter(id => byId[id])
      const links = d.links.filter(l => byId[l.to] && (!l.from || byId[l.from]))
      const timers = timersAt(d.timers, new Set(inFlowOf(off).map(s => s.id)))
      return put({ links, off, layout: placeMissing(d.layout, inFlowOf(off), links), timers })
    })
  }, [flowKey]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!full) return
    const f = e => { if (e.key === 'Escape' && !e.defaultPrevented) setFull(false) }
    window.addEventListener('keydown', f)
    return () => window.removeEventListener('keydown', f)
  }, [full])

  // Where every box of a draft is: what is drawn, and what is saved.
  const placesOf = d => Object.fromEntries([START, ...nodesOf(d).map(s => s.id)].map(id => [id, d.layout[id] || { x: PAD, y: PAD }]))
  const pos = useMemo(() => placesOf(draft), [draft, inFlow]) // eslint-disable-line react-hooks/exhaustive-deps
  const width = Math.max(720, ...Object.values(pos).map(p => p.x + NODE_W + PAD + 40))
  // The timers' lanes start under the lowest box.
  const floor = Math.max(...Object.values(pos).map(p => p.y + NODE_H))
  const timerRoom = draft.timers.length ? TIMER_GAP + (draft.timers.length - 1) * TIMER_STEP + 36 : 0
  const height = Math.max(380, ...Object.values(pos).map(p => p.y + NODE_H + PAD), floor + timerRoom)

  const problems = useMemo(() => [
    ...(shared ? [...boxProblems(draft.boxes), ...flowProblems(draft.boxes, draft.links)] : flowProblems(stations, draft.links)),
    ...timerProblems(draft.timers, Object.fromEntries(inFlow.map(n => [n.id, { name: n.name, kind: n.kind }]))),
  ], [shared, draft.boxes, stations, draft.links, draft.timers, inFlow])
  const warnings = useMemo(() => flowWarnings(inFlow, draft.links), [inFlow, draft.links])
  // A shared flow at every venue: which boxes each has no station for.
  const places = useMemo(() => (shared ? (setup.kds_locations || []).map(v => {
    const r = resolveSharedFlow({ boxes: draft.boxes, links: [] }, { stations: v.stations })
    return { ...v, missing: r.missing, differs: r.differs }
  }) : []), [shared, setup.kds_locations, draft.boxes])

  const change = fn => setDraft(d => fn(d))
  const changeLinks = fn => change(d => {
    const links = fn(d.links)
    return { ...d, links, layout: autoTidy ? tidyLayout(nodesOf(d), links) : d.layout }
  })
  // Why dishes can't go on from one box to another, or null.
  const whyNot = (from, to) => (to === START ? 'Every dish starts at Orders in. Pick a box it goes to after that.'
    : from !== START && byId[from]?.kind === 'board' ? 'Nothing goes on from an order ready board.'
      // A Splitter shares between stations that bump.
      : from !== START && byId[from]?.kind === 'balance' && !isBumpKind(byId[to]?.kind) ? 'A Splitter shares tickets between stations with a screen: prep stations, an expo or runners.'
        : null)
  const addLink = (from, to) => {
    const f = from === START ? null : from
    if (!to || to === from) return
    const why = whyNot(from, to)
    if (why) { show(); setRefused(why); return }
    const existing = draft.links.find(l => (l.from || null) === f && l.to === to)
    if (existing) { show({ link: existing.key }); return }
    const key = newKey()
    changeLinks(links => [...links, { key, from: f, to, targets: [], exclude: false, always: false }])
    show({ link: key })
  }
  const updateLink = (key, patch) => change(d => ({ ...d, links: d.links.map(l => (l.key === key ? { ...l, ...patch } : l)) }))
  // One thing at a time beside the picture.
  const show = pick => { setSelected(pick || null); setConnectFrom(null); setConnectInto(null); setTimerPick(null); setAdding(false); setRefused(null) }
  const pickNode = id => show({ node: id })
  const removeLink = key => { changeLinks(links => links.filter(l => l.key !== key)); setSelected(null) }
  // Out of this flow: its links in this flow go; the station stays for the others.
  const takeOut = id => {
    change(d => ({ ...d, links: d.links.filter(l => l.to !== id && l.from !== id), off: [...d.off, id], timers: d.timers.filter(t => t.from !== id && t.to !== id) }))
    setSelected(null)
  }
  // Back into the flow (at: where it was dropped).
  const putBack = (id, at) => {
    if (at) setAutoTidy(false)
    change(d => {
      const off = d.off.filter(x => x !== id)
      return { ...d, off, layout: placeMissing(at ? { ...d.layout, [id]: at } : d.layout, inFlowOf(off), d.links) }
    })
    pickNode(id)
  }
  // A shared flow's boxes: add (one of this location's stations, or a new
  // name), change the name or kind, remove with its links.
  const addBox = ({ name, kind }, at) => {
    const id = newUuid()
    if (at) setAutoTidy(false)
    change(d => {
      const boxes = [...d.boxes, { id, name, kind }]
      return { ...d, boxes, layout: placeMissing(at ? { ...d.layout, [id]: at } : d.layout, boxes, d.links) }
    })
    pickNode(id)
  }
  // From Add a box: tapped (no point) or dropped on the picture. One dropped beside it isn't added.
  const placeAt = p => {
    const r = wrapRef.current?.getBoundingClientRect(), c = canvasRef.current?.getBoundingClientRect()
    if (!r || !c || p.x < r.left || p.x > r.right || p.y < r.top || p.y > r.bottom) return null
    return { x: Math.max(6, Math.round(p.x - c.left - NODE_W / 2)), y: Math.max(6, Math.round(p.y - c.top - NODE_H / 2)) }
  }
  const addStation = (st, p) => {
    const at = p ? placeAt(p) : null
    if (p && !at) return
    if (shared) addBox({ name: tidyName(st.name), kind: st.kind }, at)
    else putBack(st.id, at)
  }
  const addKind = (kind, p) => {
    const at = p ? placeAt(p) : null
    if (p && !at) return
    if (shared) return addBox({ name: freeName(KIND_LABELS[kind], draft.boxes), kind }, at)
    waiting.current = { ids: new Set(stations.map(s => s.id)), at }
    onStation({ kind })
  }
  const updateBox = (id, patch) => change(d => ({ ...d, boxes: d.boxes.map(b => (b.id === id ? { ...b, ...patch } : b)) }))
  const removeBox = id => {
    change(d => {
      const { [id]: _gone, ...layout } = d.layout
      return { ...d, boxes: d.boxes.filter(b => b.id !== id), links: d.links.filter(l => l.to !== id && l.from !== id), layout, timers: d.timers.filter(t => t.from !== id && t.to !== id) }
    })
    setSelected(null)
  }

  // Timers: tap where one starts, then the box someone taps where it ends.
  const startTimer = () => { show(); setTimerPick({ from: null }); setChecking(false) }
  const pickForTimer = id => {
    if (!timerPick.from) { setTimerPick({ from: id }); return }
    if (id === START || id === timerPick.from || !canEndTimer(byId[id]?.kind)) return
    const t = { id: newTimerId(), name: '', from: timerPick.from, from_when: 'reached', to: id, per: 'dish', target_mins: DEFAULT_TIMER_TARGET }
    change(d => ({ ...d, timers: [...d.timers, t] }))
    setTimerPick(null)
    setSelected({ timer: t.id })
  }
  const updateTimer = (id, patch) => change(d => ({ ...d, timers: d.timers.map(t => (t.id === id ? { ...t, ...patch } : t)) }))
  const removeTimer = id => { change(d => ({ ...d, timers: d.timers.filter(t => t.id !== id) })); setSelected(null) }

  // ── Pointer handling: move boxes, draw links ──
  const canvasRef = useRef(null)
  const wrapRef = useRef(null)
  const drag = useRef(null)
  // Dragging near the edge of the canvas scrolls it, so a link can reach a
  // box that is out of sight.
  const edgeScroll = e => {
    const w = wrapRef.current
    if (!w) return
    const r = w.getBoundingClientRect()
    const step = (d, lo, hi) => (d < lo + 40 ? -14 : d > hi - 40 ? 14 : 0)
    const dx = step(e.clientX, r.left, r.right)
    const dy = step(e.clientY, r.top, r.bottom)
    if (dx || dy) w.scrollBy(dx, dy)
  }
  const point = e => {
    const r = canvasRef.current.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const tapNode = id => {
    if (timerPick) return pickForTimer(id)
    // A link being made: from this box to the one tapped, or into it.
    const [from, to] = connectFrom ? [connectFrom, id] : connectInto ? [id, connectInto] : []
    if (from && from !== to && whyNot(from, to)) return setRefused(whyNot(from, to))
    if (from) { show(); return addLink(from, to) }
    setChecking(false)
    pickNode(id)
  }
  const onNodeDown = (e, id) => {
    if (e.button && e.button !== 0) return
    const pt = point(e)
    drag.current = { kind: 'node', id, off: { x: pt.x - pos[id].x, y: pt.y - pos[id].y }, start: pt, moved: false }
    if (canManage) e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  const onHandleDown = (e, id) => {
    e.stopPropagation()
    if (!canManage) return
    const pt = point(e)
    drag.current = { kind: 'wire', from: id, start: pt, moved: false }
    e.currentTarget.setPointerCapture?.(e.pointerId)
    setWire({ from: id, x: pt.x, y: pt.y })
  }
  const onMove = e => {
    const g = drag.current
    if (!g) return
    const pt = point(e)
    if (!g.moved && Math.hypot(pt.x - g.start.x, pt.y - g.start.y) > 6) g.moved = true
    if (!g.moved) return
    if (canManage) edgeScroll(e)
    if (g.kind === 'node' && canManage) {
      setAutoTidy(false)
      const x = Math.max(6, Math.round(pt.x - g.off.x))
      const y = Math.max(6, Math.round(pt.y - g.off.y))
      change(d => ({ ...d, layout: { ...d.layout, [g.id]: { x, y } } }))
    } else if (g.kind === 'wire') {
      setWire({ from: g.from, x: pt.x, y: pt.y })
    }
  }
  const onUp = e => {
    const g = drag.current
    drag.current = null
    if (!g) return
    if (g.kind === 'wire') {
      setWire(null)
      if (!g.moved) { show(); setConnectFrom(g.from); return }
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-node]')
      if (el) addLink(g.from, el.getAttribute('data-node'))
      return
    }
    if (!g.moved) tapNode(g.id)
  }
  const onCancel = () => { drag.current = null; setWire(null) }

  // ── Check a dish ──
  const checkItem = lk.items[check.item_id]
  // route: the way it takes. drawn: the same way on the picture, with the
  // stations switched off that it passes.
  // closed: a link takes it, but only to stations switched off.
  const { route, drawn, closed } = useMemo(() => {
    if (!checking || !checkItem) return { route: null, drawn: null, closed: false }
    // A meal deal goes where its picks go, as in the kitchen (dishRoute(),
    // every choice it offers: the setup's `picks`).
    const dish = { item_id: checkItem.id, section_id: checkItem.section_id }
    const target = {
      device_id: check.device_id || null,
      revenue_stream_id: check.revenue_stream_id || null, order_type_id: check.order_type_id || null,
    }
    // As the kitchen follows it here (flowHere()). A shared flow's way is then
    // told by its boxes, each this location's station of its name.
    const at = flowHere(shared ? { shared, boxes: draft.boxes, links: draft.links } : { links: draft.links, off_station_ids: draft.off }, setup)
    const boxOf = shared && Object.fromEntries(Object.entries(at.matches).map(([box, st]) => [st, box]))
    const wayOf = cfg => {
      const way = dishRoute(dish, target, cfg, checkItem.picks)
      return shared ? Object.fromEntries(Object.entries(way).filter(([id]) => boxOf[id]).map(([id, preds]) => [boxOf[id], preds.map(p => (p === START ? START : boxOf[p])).filter(Boolean)])) : way
    }
    const all = { ...at.stations, ...Object.fromEntries(Object.entries(at.off).map(([id, kind]) => [id, { kind }])) }
    return { route: wayOf(at), drawn: wayOf({ ...at, show_off: true }), closed: Object.keys(wayOf({ stations: all, flow: at.flow })).length > 0 }
  }, [checking, checkItem, check.order_type_id, check.revenue_stream_id, check.device_id, draft.links, draft.boxes, draft.off, shared, setup])
  const onRoute = (from, to) => !!drawn?.[to]?.includes(nodeKey(from))
  const inRoute = id => !!drawn && (id === START ? Object.keys(drawn).length > 0 : !!drawn[id])

  const save = useMutation({
    mutationFn: draft => api.put(`/pos/kds-flows/${flow.id}`, shared
      ? {
        boxes: draft.boxes.map(b => ({ id: b.id, name: tidyName(b.name), kind: b.kind })),
        links: draft.links.map(l => ({ from: l.from, to: l.to, targets: l.targets, exclude: isExcept(l), always: !!l.always })),
        layout: placesOf(draft),
        timers: normaliseTimers(draft.timers),
      }
      : {
        links: draft.links.map(l => ({ from: l.from, to: l.to, targets: l.targets, exclude: isExcept(l), always: !!l.always })),
        layout: placesOf(draft),
        off_station_ids: draft.off,
        timers: normaliseTimers(draft.timers),
      }),
    onSuccess: (out, sent) => {
      setSaved(true)
      setAutoTidy(false)
      const kept = {
        ...(shared ? { boxes: out.boxes } : {}),
        links: out.links.map(linkDraft),
        off: out.off_station_ids || [],
        layout: out.layout,
        timers: out.timers || [],
      }
      known.current = { ...known.current, flow: savedParts(out) }
      setOthers(false)
      // What was changed while it was saving stays, still to be saved.
      if (now.current === sent) { takeIn(kept); show() } else setBase(kept)
      qc.invalidateQueries({ queryKey: ['pos-setup', venueId] })
      // What each Sleeper holds and each station gets (the prep times view) follows the flow in use.
      qc.invalidateQueries({ queryKey: ['prep-times'] })
    },
  })
  // A step like any other, unless it shows what someone else saved.
  const discard = () => {
    if (others) takeTheirs(base)
    else setDraft(base)
    setOthers(false)
    show()
    save.reset()
  }

  const selLink = selected?.link ? draft.links.find(l => l.key === selected.link) : null
  const selNode = selected?.node || null
  const selTimer = selected?.timer ? draft.timers.find(t => t.id === selected.timer) : null
  const names = Object.fromEntries(inFlow.map(n => [n.id, n.name]))
  const nodes = [{ id: START, name: 'Orders in', kind: 'start', is_active: true }, ...inFlow]
  const kindOf = id => byId[id]?.kind
  const does = n => boxWords(n, {
    here: !shared || n.kind === 'start' || !!n.here,
    printer: (setup.printers || []).find(p => p.id === (n.here || n).settings?.printer_id)?.name,
  })
  // Links to printers are judged on their own, so only links of the same sort make one "Everything else".
  const labelOf = l => linkLabel(l, lk, {
    shared: kindOf(l.from) === 'balance',
    siblings: draft.links.filter(x => (x.from || null) === (l.from || null) && x.key !== l.key && (kindOf(x.to) === 'printer') === (kindOf(l.to) === 'printer')),
  })
  const spots = placeLabels(draft.links, pos, labelOf)
  const steps = flowSteps(inFlow, draft.links, { lk, words: does })

  const canvas = (
    <div ref={wrapRef} className={cn('relative min-w-0 overflow-auto rounded-xl border bg-ground', full ? 'flex-1' : 'flex-1 h-[clamp(420px,calc(100vh-330px),720px)]')}
      data-testid="flow-canvas-wrap">
      <div ref={canvasRef} className="relative" style={{ width, height }} data-testid="flow-canvas"
        onPointerDown={e => { if (e.target === e.currentTarget) show() }}>
        <svg className="absolute inset-0 pointer-events-none" width={width} height={height} aria-hidden="true">
          <defs>
            <marker id="kf-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#52525b" />
            </marker>
            <marker id="kf-arrow-on" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#2563eb" />
            </marker>
            <marker id="kf-timer" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill={TIMER_COLOUR} />
            </marker>
          </defs>
          {draft.timers.map((t, i) => {
            const a = pos[t.from], b = pos[t.to]
            if (!a || !b) return null
            const sel = selTimer?.id === t.id
            return (
              <path key={t.id} d={timerPath(a, b, i, floor).d} fill="none" stroke={TIMER_COLOUR} strokeWidth={sel ? 4 : 3}
                strokeDasharray="0.5 8" strokeLinecap="round" markerEnd="url(#kf-timer)" opacity={route ? 0.3 : sel ? 1 : 0.85}
                data-testid="flow-timer-line" />
            )
          })}
          {draft.links.map(l => {
            const a = pos[nodeKey(l.from)], b = pos[l.to]
            if (!a || !b) return null
            const { d } = bezier({ x: a.x + NODE_W, y: a.y + NODE_H / 2 }, { x: b.x - 2, y: b.y + NODE_H / 2 })
            const on = onRoute(l.from, l.to)
            const sel = selLink?.key === l.key
            return (
              <path key={l.key} d={d} fill="none" strokeWidth={sel || on ? 3.5 : 2}
                stroke={on ? '#2563eb' : sel ? '#111827' : '#71717a'}
                markerEnd={on ? 'url(#kf-arrow-on)' : 'url(#kf-arrow)'} opacity={route && !on ? 0.35 : 1} />
            )
          })}
          {wire && pos[wire.from] && (
            <path d={bezier({ x: pos[wire.from].x + NODE_W, y: pos[wire.from].y + NODE_H / 2 }, { x: wire.x, y: wire.y }).d}
              fill="none" stroke="#2563eb" strokeWidth={2.5} strokeDasharray="6 5" />
          )}
        </svg>

        {draft.timers.map((t, i) => {
          const a = pos[t.from], b = pos[t.to]
          if (!a || !b) return null
          const { mid } = timerPath(a, b, i, floor)
          const sel = selTimer?.id === t.id
          return (
            <div key={t.id} role="button" tabIndex={0} data-testid="flow-timer" data-from={t.from} data-to={t.to}
              onClick={() => { setChecking(false); show({ timer: t.id }) }}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show({ timer: t.id }) } }}
              aria-label={timerLabel(t, names) + ': ' + t.target_mins + ' minutes ' + (t.per === 'ticket' ? 'a ticket' : 'a dish')}
              className={cn('absolute z-10 -translate-x-1/2 -translate-y-1/2 h-9 min-w-[48px] max-w-[170px] px-3 rounded-full border-2 border-dotted text-xs font-medium flex items-center gap-1 cursor-pointer touch-manipulation shadow-sm ' + HIT,
                sel ? 'bg-violet-700 text-white border-violet-700' : 'bg-violet-50 text-violet-900 border-violet-400', route && 'opacity-50')}
              style={{ left: mid.x, top: mid.y }}>
              <Timer className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{(t.name ? t.name + ', ' : '') + t.target_mins + ' min'}</span>
            </div>
          )
        })}

        {draft.links.map(l => {
          const a = pos[nodeKey(l.from)], b = pos[l.to]
          if (!a || !b) return null
          const mid = spots[l.key]
          const on = onRoute(l.from, l.to)
          const sel = selLink?.key === l.key
          return (
            <div key={l.key} role="button" tabIndex={0} data-testid="flow-link" data-from={nodeKey(l.from)} data-to={l.to}
              data-except={isExcept(l) ? 'yes' : undefined} data-always={l.always ? 'yes' : undefined}
              onClick={() => { setChecking(false); show({ link: l.key }) }}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show({ link: l.key }) } }}
              aria-label={nameOf(l.from) + ' to ' + nameOf(l.to) + ': ' + labelOf(l)}
              className={cn('absolute z-10 -translate-x-1/2 -translate-y-1/2 h-9 min-w-[48px] max-w-[150px] px-3 rounded-full border text-xs font-medium flex items-center gap-1 cursor-pointer touch-manipulation shadow-sm ' + HIT,
                sel ? 'bg-zinc-900 text-white border-zinc-900' : on ? 'bg-blue-600 text-white border-blue-600'
                  : l.targets.length ? 'bg-amber-50 border-amber-300' : 'bg-background',
                route && !on && !sel && 'opacity-50')}
              style={{ left: mid.x, top: mid.y }}>
              <span className="truncate">{labelOf(l)}</span>
            </div>
          )
        })}

        {nodes.map(n => {
          const p = pos[n.id]
          const kind = n.kind
          const sel = selNode === n.id
          const pickable = timerPick
            ? (!timerPick.from || (n.id !== START && n.id !== timerPick.from && canEndTimer(kind)))
            : connectFrom ? n.id !== connectFrom && !whyNot(connectFrom, n.id) : connectInto && n.id !== connectInto && !whyNot(n.id, connectInto)
          const timerOut = timerPick && !pickable && n.id !== timerPick.from
          return (
            <div key={n.id} data-node={n.id} data-testid="flow-node" data-kind={kind} role="button" tabIndex={0} aria-label={n.name + ': ' + does(n)}
              onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); tapNode(n.id) } }}
              onPointerDown={e => onNodeDown(e, n.id)} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancel}
              style={{ left: p.x, top: p.y, width: NODE_W, height: NODE_H, touchAction: canManage ? 'none' : 'auto' }}
              data-here={shared && kind !== 'start' ? (n.here ? 'yes' : 'no') : undefined}
              className={cn('absolute rounded-xl border-2 bg-background shadow-sm flex items-stretch select-none touch-manipulation',
                KIND_STYLE[kind], sel && 'ring-4 ring-primary/30', pickable && (timerPick ? 'ring-4 ring-violet-400 cursor-pointer' : 'ring-4 ring-blue-400 cursor-pointer'),
                (connectFrom === n.id || connectInto === n.id) && 'ring-4 ring-blue-600',
                timerPick?.from === n.id && 'ring-4 ring-violet-600', timerOut && 'opacity-40', (!n.is_active || (shared && kind !== 'start' && !n.here)) && 'opacity-50',
                route && !inRoute(n.id) && 'opacity-40', route && inRoute(n.id) && 'ring-4 ring-blue-500')}>
              <div className="w-2 rounded-l-[10px] shrink-0" style={{ background: n.colour || KIND_STRIP[kind] }} />
              {canManage && (
                <div className="w-7 shrink-0 flex items-center justify-center text-muted-foreground cursor-grab" aria-hidden="true">
                  <GripVertical className="w-4 h-4" />
                </div>
              )}
              <div className={cn('flex-1 min-w-0 pr-3 flex flex-col justify-center', !canManage && 'pl-2')}>
                <p className="text-sm font-semibold leading-tight truncate">{n.name || 'No name yet'}</p>
                <p className="text-xs leading-[1.25] text-muted-foreground line-clamp-2 mt-0.5">{does(n)}</p>
              </div>
              {kind !== 'start' && <span className="absolute -left-[7px] top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-zinc-400 border-2 border-background" aria-hidden="true" />}
              {canManage && kind !== 'board' && (
                <div role="button" tabIndex={0} aria-label={'Send dishes on from ' + n.name} data-testid="flow-handle"
                  onPointerDown={e => onHandleDown(e, n.id)} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancel}
                  onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); show(); setConnectFrom(n.id) } }}
                  style={{ touchAction: 'none' }}
                  className="absolute -right-[24px] top-1/2 -translate-y-1/2 w-12 h-12 flex items-center justify-center cursor-crosshair">
                  <span className={cn('w-5 h-5 rounded-full border-2 border-background shadow', connectFrom === n.id ? 'bg-blue-600' : 'bg-zinc-700')} />
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )

  const idle = !connectFrom && !connectInto && !timerPick && !checking && !selLink && !selNode && !selTimer && !adding
  const panel = (
    <div className={cn('md:w-72 xl:w-[21rem] shrink-0 space-y-3', full && 'md:overflow-y-auto')} data-testid="flow-panel">
      {(connectFrom || connectInto) && (
        <PickNote onCancel={() => show()} testid="flow-connect">
          <p className="font-semibold">{connectFrom ? 'Tap the box that dishes go to next from ' + nameOf(connectFrom) + '.' : 'Tap the box that sends dishes to ' + nameOf(connectInto) + '.'}</p>
          {refused && <p className="text-red-700">{refused}</p>}
        </PickNote>
      )}
      {refused && !connectFrom && !connectInto && <Note testid="flow-refused">{refused}</Note>}
      {timerPick && (
        <PickNote onCancel={() => setTimerPick(null)} testid="flow-timer-pick">
          <p className="font-semibold">{timerPick.from
            ? 'Now tap where it ends: a prep station, an expo or a runner, where someone taps dishes done.'
            : 'Tap where the timer starts: Orders in, for when the order is sent, or a box.'}</p>
          {timerPick.from && <p className="text-muted-foreground">It starts at {nameOf(timerPick.from)}.</p>}
        </PickNote>
      )}
      {selTimer && (
        <TimerPanel key={selTimer.id} timer={selTimer} names={names} nameOf={nameOf} canManage={canManage}
          onChange={patch => updateTimer(selTimer.id, patch)} onRemove={() => removeTimer(selTimer.id)} onClose={() => show()} />
      )}
      {checking && (
        <CheckPanel kindOf={kindOf} settingsOf={id => (byId[id]?.here || byId[id])?.settings || {}} setup={setup} lk={lk} shared={shared} check={check} setCheck={setCheck} route={route} closed={closed} skipped={Object.keys(drawn || {}).filter(id => !route[id] && byId[id]?.is_active === false)} nameOf={nameOf} onClose={() => setChecking(false)} />
      )}
      {selLink && (
        <LinkPanel key={selLink.key} link={selLink} lk={lk} setup={setup} shared={shared} canManage={canManage} nameOf={nameOf} fromBalance={kindOf(selLink.from) === 'balance'}
          boxSettings={(byId[selLink.from]?.here || byId[selLink.from])?.settings || {}}
          siblings={draft.links.filter(l => (l.from || null) === (selLink.from || null) && l.key !== selLink.key)}
          onChange={patch => updateLink(selLink.key, patch)} onRemove={() => removeLink(selLink.key)} onClose={() => show()} />
      )}
      {selNode && (
        <NodePanel key={selNode} id={selNode} venueId={venueId} setup={setup} links={draft.links} nameOf={nameOf} labelOf={labelOf} canManage={canManage}
          station={shared ? byId[selNode]?.here || null : byId[selNode]}
          box={shared ? draft.boxes.find(b => b.id === selNode) || null : null}
          boxes={shared ? draft.boxes : null}
          onEdit={st => onStation(st)} onLink={() => { show(); setConnectFrom(selNode) }} onLinkInto={() => { show(); setConnectInto(selNode) }}
          onTakeOut={() => (shared ? removeBox(selNode) : takeOut(selNode))}
          onBox={patch => updateBox(selNode, patch)}
          onPick={key => show({ link: key })} onClose={() => show()} />
      )}
      {adding && (
        <AddPanel shared={shared} stations={shared ? stations.filter(st => !draft.boxes.some(b => flowName(b.name) === flowName(st.name))) : offStations}
          onStation={addStation} onKind={addKind} onDrag={setCarried} onClose={() => setAdding(false)} />
      )}
      {idle && thisFlow(offStations)}
      {idle && <HowTo canManage={canManage} shared={shared} timers={draft.timers} onTimer={startTimer} />}
    </div>
  )

  // Save stays put at the end of the row; what it has to say comes in before it.
  const saveRow = canManage && (
    <div className="[&>div]:flex-row-reverse"><SaveRow label="Save the flow" testid="flow-save" dirty={dirty} mutation={{ ...save, isSuccess: save.isSuccess && !dirty }} disabled={problems.length > 0} onSave={() => save.mutate(draft)}
      refused={problems.length > 0 && <span className="text-red-700">Put right what is marked first</span>}>
      {dirty && <Btn kind="quiet" disabled={save.isPending} onClick={discard}>Discard changes</Btn>}
    </SaveRow></div>
  )
  const tools = (
    <div className="flex flex-wrap items-center gap-2">
      {canManage && (
        <Btn aria-pressed={adding} onClick={() => { const on = !adding; show(); setChecking(false); setAdding(on) }} data-testid="flow-add-box" className={cn(adding && ON)}><Plus className="w-4 h-4" /> Add a box</Btn>
      )}
      <Btn aria-pressed={checking} onClick={() => { show(); setChecking(c => !c) }} data-testid="flow-check-open" className={cn(checking && ON)}><Route className="w-4 h-4" /> Check a dish</Btn>
      {canManage && (
        <Btn onClick={() => change(d => ({ ...d, layout: tidyLayout(nodesOf(d), d.links) }))} data-testid="flow-tidy"><Wand2 className="w-4 h-4" /> Tidy up</Btn>
      )}
      {canManage && (
        <span className="flex items-center">
          <IconBtn icon={Undo2} label="Undo" disabled={!history.canUndo} onClick={history.undo} data-testid="designer-undo" />
          <IconBtn icon={Redo2} label="Redo" disabled={!history.canRedo} onClick={history.redo} data-testid="designer-redo" />
        </span>
      )}
      <Btn onClick={() => setFull(f => !f)}>{full ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />} {full ? 'Leave full screen' : 'Full screen'}</Btn>
    </div>
  )
  const isActive = active?.id === flow.id
  const words = (
    <div className="space-y-1">
      <p className="text-base font-medium" data-testid="flow-sentence">{flowSentence(inFlow, draft.links)}</p>
      {!dirty && saved && (
        <p className="text-sm text-emerald-700" role="status" data-testid="flow-saved-note">
          {isActive ? 'Saved. Dishes sent from now on go this way.' : 'Saved. The kitchen still follows ' + (active?.name || 'another flow') + ' until you switch to this one.'}
        </p>
      )}
    </div>
  )
  const notes = (
    <>
      {canManage && dirty && others && <Note testid="flow-others">{othersSaved('this flow')}</Note>}
      {problems.length > 0 && (
        <Note tone="late" testid="flow-problems" className="space-y-1">
          <p className="font-semibold flex items-center gap-1.5"><AlertTriangle className="w-4 h-4" /> Put this right to save the flow</p>
          {problems.map(p => <p key={p}>{p}{/[.!?]$/.test(p) ? '' : '.'}</p>)}
        </Note>
      )}
      {warnings.length > 0 && <Note testid="flow-warnings" className="space-y-1">{warnings.map(w => <p key={w}>{w}</p>)}</Note>}
      {shared && <PlacesNote places={places} venueId={venueId} canManage={canManage} />}
    </>
  )
  // What is dragged from Add a box, under the finger.
  const ghost = carried && (
    <div className="fixed z-[60] pointer-events-none -translate-x-1/2 -translate-y-1/2 rounded-xl border-2 border-foreground bg-background shadow-xl px-4 py-3 text-sm font-semibold flex items-center gap-2"
      style={{ left: carried.x, top: carried.y }} data-testid="flow-ghost">
      <span className="w-1.5 h-5 rounded-full" style={{ background: carried.colour }} />{carried.name}
    </div>
  )

  if (full) {
    return (
      // kit-ok: the picture on the whole screen
      <div className="fixed inset-0 z-50 bg-background p-3 flex flex-col gap-3 overflow-y-auto" data-testid="flow-full">
        <div className="flex flex-wrap items-center gap-2 shrink-0"><h2 className="text-lg font-extrabold mr-2">{flow.name}</h2>{tools}<span className="flex-1" />{saveRow}</div>
        <div className="flex flex-col md:flex-row gap-3 flex-1 min-h-[420px]">{canvas}{panel}</div>
        {notes}
        {ghost}
      </div>
    )
  }
  return (
    <TechPage readOnly wide says={says} tools={<><ViewOnly perm={perm} />{test}{saveRow}</>}>
      <div className="space-y-4">
        {picker}
        {words}
        {tools}
        <div className="flex flex-col md:flex-row gap-3 items-start">{canvas}{panel}</div>
        {notes}
        <StepList steps={steps} picked={selNode} onPick={id => { setChecking(false); pickNode(id); wrapRef.current?.scrollIntoView({ block: 'center' }) }} />
        <PageLink to="/pos/kitchen" icon={CookingPot} title="Kitchen screens" label="Open" testId="kitchen-screens-link">
          The screens themselves, the stations, prep times, how tickets look and online orders.
        </PageLink>
      </div>
      {ghost}
    </TechPage>
  )
}

/** The flow in words, box by box: the picture for whoever would rather read. */
function StepList({ steps, picked, onPick }) {
  return (
    <Section title="This flow, step by step" testid="flow-steps">
      <ol className="rounded-xl border bg-background divide-y overflow-hidden">
        {steps.map(s => (
          <li key={s.id}>
            {/* kit-ok: a whole row that picks its box on the picture */}
            <button type="button" onClick={() => onPick(s.id)} aria-pressed={picked === s.id} data-testid="flow-step"
              className="w-full text-left flex items-center gap-3 px-4 py-2.5 min-h-[56px] touch-manipulation hover:bg-muted">
              <span className="w-1.5 self-stretch rounded-full shrink-0" style={{ background: KIND_STRIP[s.kind] }} />
              <span className="flex-1 min-w-0">
                <span className="block text-sm"><b>{s.name}</b>. {s.does}.</span>
                {s.goes.length > 0 && <span className="block text-sm text-muted-foreground">{s.goes.join(' ')}</span>}
              </span>
              <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
            </button>
          </li>
        ))}
      </ol>
    </Section>
  )
}
