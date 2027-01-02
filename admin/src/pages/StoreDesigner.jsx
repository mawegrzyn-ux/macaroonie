// src/pages/StoreDesigner.jsx
//
// The store designer (/live-restaurant/designer, docs/RESTAURANT_SCENE.md 9),
// for Store tech at Manage: the venue's floor plan changed on the page. The
// floor from above (PlanSheet), one level at a time, the room in 3D (Room3d), or
// both, each to build in; the things or the rooms to add on the left, what is
// picked on the right. Nothing changes for others until
// Save, which goes through the route a plan's file does and says which version
// this one was made from, so a colleague's save is never written over unseen. The drawing
// a level was made from (designer/drawing.jsx) lies under it on the sheet and is saved beside the plan.

import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Store } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { DesignerBar, useUndo } from '@/components/layout/designer'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { Ask, Btn, EmptyPage, ErrorNote, Note, Segmented } from '@/components/kit'
import { usePosVenue } from '@/components/pos/shared'
import PlanSheet from '@/components/scene/designer/PlanSheet'
import Room3d from '@/components/scene/designer/Room3d'
import { Floor, Picked, Problems, Several, StartFrom } from '@/components/scene/designer/panels'
import { AddThings } from '@/components/scene/designer/things'
import { Brand } from '@/components/scene/designer/finishes'
import { Styles } from '@/components/scene/designer/styles'
import { DrawingCard, FromDrawing } from '@/components/scene/designer/drawing'
import { AddRooms, Levels, PickedPart, ROOM_FULL } from '@/components/scene/designer/rooms'
import { LevelButtons } from '@/components/scene/View'
import { useOwnModels } from '@/components/scene/ownModels'
import { addFreezer, addThing, barePlan, copyOf, find, moveTo, boxOf, peopleOn, problemsOf, without } from '@shared/scene/edit.js'
import { copyAll, groupOf, groupThem, moveAll, tapped, toggled, ungroup, withGroup, withoutAll } from '@shared/scene/several.js'
import { groundOf } from '@shared/scene/levels.js'
import { lostPlaces } from '@shared/scene/places.js'
import { MAX_THINGS } from '@shared/scene/sizes.js'
import { addRoom, moveCorner, moveRoom, moveWall, roomOf, wallById } from '@shared/scene/rooms.js'
import { areaOf, crossesItself, far, inside, triangles } from '@shared/scene/shape.js'
import { GROUPS } from '@shared/scene/things.js'

const WAYS_GROUP = 'Stairs, lifts and floors'
const NONE = []
const FULL = `A plan holds ${MAX_THINGS} things at most.`

// How it is seen, as this browser had it last. The 3D room is where most start.
const VIEWS = [{ value: 'plan', label: 'Plan' }, { value: '3d', label: '3D' }, { value: 'both', label: 'Both' }]
const VIEW_KEY = 'maca_designer_view'
function lastView() { try { const v = localStorage.getItem(VIEW_KEY); return VIEWS.some(o => o.value === v) ? v : '3d' } catch { return '3d' } }

export default function StoreDesigner() {
  const { venueId, venue, isLoading } = usePosVenue()
  if (!isLoading && !venueId) return <div className="h-full overflow-y-auto p-6"><EmptyPage icon={Store} title="No venue yet" text="Add a venue first, then draw its floor." /></div>
  return venueId ? <Loading key={venueId} venueId={venueId} venue={venue} /> : null
}

/** The plan saved now, once: what is on the page after that is the person's. */
function Loading({ venueId, venue }) {
  const api = useApi()
  useOwnModels()
  const { canManage } = usePermission('pos_setup')
  const live = useQuery({ queryKey: ['scene-designer', venueId], queryFn: () => api.get('/scene/venues/' + venueId), staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false })
  const version = live.data?.plan_version
  const saved = useQuery({ queryKey: ['scene-designer-plan', venueId], queryFn: () => api.get(`/scene/venues/${venueId}/plan`), enabled: !!version, staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false })
  const drawn = useQuery({ queryKey: ['scene-designer-drawings', venueId], queryFn: () => api.get(`/scene/venues/${venueId}/drawings`), enabled: canManage, staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false })
  const error = live.error || saved.error || drawn.error
  if (error) return <div className="p-6"><ErrorNote error={error} /></div>
  if (!live.data || (version && !saved.data) || (canManage && !drawn.data)) return <p className="p-6 text-sm text-muted-foreground">Opening the floor plan...</p>
  return <Designer venueId={venueId} venue={venue} live={live.data} saved={saved.data || null} drawn={drawn.data?.drawings || []} />
}

const sameDrawings = (a, b) => a === b || (a.length === b.length && a.every(d => { const e = b.find(x => x.level === d.level); return e && ['picture', 'x', 'y', 'wide', 'deep'].every(k => e[k] === d[k]) }))

function Designer({ venueId, venue, live, saved, drawn }) {
  const api = useApi()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const perm = usePermission('pos_setup')
  const locked = !perm.canManage
  const [base, setBase] = useState({ version: saved?.version ?? null, plan: saved?.plan ?? null, drawings: drawn })
  const [plan, setPlan] = useState(base.plan)
  const [drawings, setDrawings] = useState(drawn)  // what each level is made from, under it on the sheet
  const [underlay, setUnderlay] = useState(true)   // seen, or hidden for now
  const [moving, setMoving] = useState(false)      // a drag moves the drawing
  const [reading, setReading] = useState(null)     // the window: { fresh } for a new plan, { kept } for the drawing that is there
  const [blank, setBlank] = useState(null)         // a new plan while its first room is traced
  const [wanted, setPicked] = useState(NONE)       // the ids of what is picked
  const [several, setSeveral] = useState(false)    // a tap adds one more to it
  const [seen, setSeen] = useState(lastView)       // 'plan', '3d' or 'both'
  const [at, setAt] = useState(null)               // the level on the page
  const [mode, setMode] = useState('things')       // what is changed: the 'things' or the 'rooms'
  const [part, setPart] = useState(null)           // what of the rooms is picked (PlanSheet)
  const [drawing, setDrawing] = useState(null)     // a room being drawn: its corners so far
  const [fit, setFit] = useState(0)                // the sheet shows the whole floor when this changes
  const [starting, setStarting] = useState(!saved && !locked)
  const [group, setGroup] = useState(undefined)    // the things offered, when something points to them
  const [says, setSays] = useState(null)           // why the last change wasn't made
  const [dropping, setDropping] = useState(false)  // asks before a room half drawn goes
  const history = useUndo(plan, setPlan, { key: venueId, off: locked || !!drawing })
  const middle = useRef([0, 0])
  const planDirty = !locked && !!plan && JSON.stringify(plan) !== JSON.stringify(base.plan)
  const dirty = planDirty || (!locked && !!plan && !sameDrawings(drawings, base.drawings))
  useUnsavedWork(dirty)

  // Where people stand follows each change, while it is left to (spots.auto).
  const put = next => { setSays(null); setPlan(peopleOn(next)) }
  /** A change made with a button or a number: one that couldn't be made says so. */
  const tryPut = next => (next === plan ? setSays(ROOM_FULL) : put(next))
  const letGo = () => { setPicked(NONE); setSeveral(false); setPart(null); setSays(null) }
  const page = blank || plan // what is on the page
  const level = page && (page.levels.some(l => l.id === at) ? at : groundOf(page))
  const under = !locked && drawings.find(d => d.level === level)
  // Undo may have taken away what was picked.
  const picked = useMemo(() => { const left = plan ? wanted.filter(id => find(plan, id)) : NONE; return left.length === wanted.length ? wanted : left }, [plan, wanted])
  const mine = plan && part && (part.kind === 'wall' ? wallById(plan, part.wall) : roomOf(plan, part.room) && (part.i == null || part.i < roomOf(plan, part.room).outline.length)) ? part : null
  function toLevel(id) { setAt(id); setMoving(false); letGo(); setFit(n => n + 1) }
  function see(to) { setSeen(to); if (to === '3d' && mode === 'rooms') change('things'); setFit(n => n + 1); try { localStorage.setItem(VIEW_KEY, to) } catch { /* not kept */ } }
  /** Rooms are changed on the plan: it comes beside the 3D room for that. */
  function toRooms() { setMode('rooms'); if (seen === '3d') { setSeen('both'); setFit(n => n + 1) } }
  function change(to) { if (to === 'rooms') toRooms(); else setMode(to); letGo() }
  /** A thing picked in the 3D room, where every level may be on view. */
  function tapIn3d(hits, adds) {
    const i = hits.length > 0 && find(plan, hits[0])
    setMode('things'); setPart(null)
    // What is picked together is on one level: on another it begins again.
    if (i && i.level !== level && !i.joins?.includes(level)) { setAt(i.level); setFit(n => n + 1); setSays(null); return setPicked(withGroup(plan, [i.id])) }
    return tap(hits, adds)
  }
  /** A tap on these things, the smallest first: they are picked, or with `adds` one more is. */
  function tap(hits, adds) {
    setSays(null)
    if (!adds) setPicked(tapped(plan, picked, hits))
    else if (hits.length) setPicked(toggled(plan, picked, hits[0]))
  }
  const takeBack = () => { setDropping(false); setDrawing(d => (d ? d.slice(0, -1) : d)) }
  function dropDrawing() { if (drawing.length > 2 && !dropping) return setDropping(true); setDropping(false); setDrawing(null); if (blank) { setBlank(null); setDrawings(base.drawings); setFit(n => n + 1); if (!plan) setStarting(true) } }
  /** What a problem is about, shown on its level. */
  function show(p) {
    if (p.level !== level) toLevel(p.level)
    // A level nobody can get to wants stairs or a lift; one with no room, a room.
    if (!p.id && !p.room && !p.wall) { if (plan.rooms.some(r => r.level === p.level)) { setMode('things'); setGroup(WAYS_GROUP) } else toRooms(); return }
    if (p.room || p.wall) { toRooms(); setPicked(NONE); setSeveral(false); setPart(p.room ? { kind: 'room', room: p.room } : { kind: 'wall', wall: p.wall }) } else if (p.id) { setMode('things'); setSeveral(false); setPicked([p.id]) }
  }
  /** A wall or a floor tapped in the 3D room, to say what it is made of: the plan needn't be there for that. */
  function paint(p) {
    const on = p.kind === 'wall' ? wallById(plan, p.wall) : roomOf(plan, p.room)
    if (on.level !== level) { setAt(on.level); setFit(n => n + 1) }
    setPicked(NONE); setSays(null); setPart(p)
    if (seen === 'both') setMode('rooms')
  }
  const lay = (on, d) => setDrawings(all => [...all.filter(x => x.level !== on), ...(d ? [{ level: on, ...d }] : [])])
  /** A plan Pepper read off a drawing, on the page with the drawing under it. */
  function fromDrawing(next, d) {
    const on = reading.fresh ? groundOf(next) : level
    if (reading.fresh) setAt(null)
    lay(on, d)
    setReading(null); setStarting(false); setUnderlay(true); letGo()
    toRooms()
    put(next)
    setFit(n => n + 1)
  }
  /** A drawing to trace: a level with nothing on it yet starts with its first room, else the drawing is moved under what is there. */
  function traceIt(d) {
    const first = reading.fresh ? barePlan(plan?.name || 'My restaurant') : null
    if (first) setAt(null)
    lay(first ? groundOf(first) : level, d)
    setReading(null); setStarting(false); setUnderlay(true); letGo()
    setMode('rooms')
    if (seen === '3d' || (first && seen !== 'plan')) setSeen(first ? 'plan' : 'both')
    if (first) { setBlank({ ...first, view: [d.x - 300, d.y - 300, d.x + d.wide + 300, d.y + d.deep + 300] }); setDrawing([]) } else if (plan.rooms.some(r => r.level === level)) setMoving(true)
    else setDrawing([])
    setFit(n => n + 1)
  }
  function draw(corners, done) {
    setDropping(false)
    if (!done || crossesItself(corners)) return setDrawing(corners)
    const { plan: next, id } = addRoom(page, level, corners, { at: [0, 1].map(k => Math.min(...corners.map(p => p[k]))) })
    if (!id) { setDrawing(corners); return setSays(ROOM_FULL) }
    setDrawing(null)
    setBlank(null)
    put(next)
    setPart({ kind: 'room', room: id })
  }
  const calm = useDeferredValue(plan)
  const problems = useMemo(() => (calm ? problemsOf(calm) : []), [calm])
  const wrong = useMemo(() => new Set(problems.map(p => p.id)), [problems])
  const item = picked.length === 1 ? find(plan, picked[0]) : null
  const lost = useMemo(() => {
    if (!plan) return 0
    const kinds = new Map(live.devices.map(d => [d.id, d.kind]))
    return lostPlaces(plan, live.links.map(l => ({ place: l.place, takes: l.screen_id ? 'screen' : kinds.get(l.device_id) }))).length
  }, [plan, live])

  const save = useMutation({
    mutationFn: async ({ sent, under: ds, over }) => {
      // The drawings first: they change nothing for others, so a plan that isn't saved after leaves no harm.
      if (!sameDrawings(ds, base.drawings)) {
        const were = new Map(base.drawings.map(d => [d.level, d.picture]))
        await api.put(`/scene/venues/${venueId}/drawings`, { drawings: ds.map(({ level: on, picture, x, y, wide, deep }) => ({ level: on, x, y, wide, deep, ...(were.get(on) === picture ? {} : { picture }) })) })
        setBase(b => ({ ...b, drawings: ds }))
      }
      if (sent === base.plan || JSON.stringify(sent) === JSON.stringify(base.plan)) return null
      return api.put(`/scene/venues/${venueId}/plan`, { plan: sent, ...(over ? {} : { base: base.version }) })
    },
    onSuccess: (row, { sent }) => {
      if (!row) return
      setBase(b => ({ ...b, version: row.version, plan: sent }))
      qc.setQueryData(['scene-plan', venueId, row.version], { plan: sent, ...row })
      qc.invalidateQueries({ queryKey: ['scene', venueId] })
      qc.invalidateQueries({ queryKey: ['scene-plan-versions', venueId] })
    },
  })
  const clash = save.error?.body?.code === 'plan_changed'
  const theirs = useMutation({
    mutationFn: () => api.get(`/scene/venues/${venueId}/plan`),
    onSuccess: row => { save.reset(); setPicked(NONE); history.startOver(() => { setBase(b => ({ ...b, version: row.version, plan: row.plan })); setPlan(row.plan) }) },
  })

  function add(thing, where = middle.current) {
    const { plan: next, id } = addThing(plan, thing, where, level)
    if (!id) return
    put(next)
    setSeveral(false)
    setPicked([id])
  }
  /** A thing of the list that is added from the rooms' side: a piece of wall. */
  function addThere(key) {
    if (plan.items.length >= MAX_THINGS) return setSays(FULL)
    setMode('things'); setPart(null)
    add(GROUPS.flatMap(g => g.things).find(t => t.key === key))
  }
  /** A hole in a room's floor, or a part of it that is higher: in its middle, and picked. */
  function addIn(key, { outline }) {
    if (plan.items.length >= MAX_THINGS) return setSays(FULL)
    setMode('things'); setPart(null)
    const mean = pts => [0, 1].map(k => pts.reduce((n, p) => n + p[k], 0) / pts.length)
    const mid = mean(outline)
    add(GROUPS.flatMap(g => g.things).find(t => t.key === key), inside(outline, mid) ? mid : mean(triangles(outline).sort((a, b) => areaOf(b) - areaOf(a))[0]))
  }
  function copy() {
    if (plan.items.length + picked.length > MAX_THINGS) return setSays(FULL)
    const { plan: next, ids } = item ? (({ plan: p, id }) => ({ plan: p, ids: [id] }))(copyOf(plan, item.id)) : copyAll(plan, picked)
    put(next)
    setSeveral(false)
    setPicked(ids)
  }
  function remove() { put(item ? without(plan, item.id) : withoutAll(plan, picked)); setPicked(NONE); setSeveral(false) }
  /** A freezer that is reached through the cold room that is picked, kept together with it. */
  function freezer() {
    if (plan.items.length >= MAX_THINGS) return setSays(FULL)
    const { plan: next, id } = addFreezer(plan, item.id)
    const ids = withGroup(next, [item.id, id])
    put(groupThem(next, ids))
    setPicked(ids)
  }
  function makeGroup() { put(groupThem(plan, picked)); setSeveral(false) }

  const keys = useRef(null)
  keys.current = e => {
    const elsewhere = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target?.tagName) || document.querySelector('[role="dialog"], [role="alertdialog"]')
    if (drawing && !elsewhere) {
      if (e.key === 'Escape') dropDrawing()
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); takeBack() }
      return
    }
    if (e.key === 'Escape' && !elsewhere) { setMoving(false); return letGo() }
    if (moving && under && !elsewhere && e.key.startsWith('Arrow')) { e.preventDefault(); const n = e.shiftKey ? 100 : 10; const by = { ArrowLeft: [-n, 0], ArrowRight: [n, 0], ArrowUp: [0, -n], ArrowDown: [0, n] }[e.key]; return lay(level, { ...under, x: under.x + by[0], y: under.y + by[1] }) }
    if (locked || !(picked.length || mine) || e.ctrlKey || e.metaKey || e.altKey || elsewhere) return
    const step = { ArrowLeft: [-50, 0], ArrowRight: [50, 0], ArrowUp: [0, -50], ArrowDown: [0, 50] }[e.key]
    if (!step && (e.key !== 'Delete' || !picked.length)) return
    e.preventDefault()
    if (!picked.length) {
      const by = p => [p[0] + step[0], p[1] + step[1]]
      if (mine.kind === 'corner') put(moveCorner(plan, mine.room, mine.i, by(roomOf(plan, mine.room).outline[mine.i])))
      else if (mine.kind === 'room') put(moveRoom(plan, mine.room, step))
      else if (mine.kind === 'wall') put(moveWall(plan, mine.wall, step))
      return
    }
    if (!step) return remove()
    if (!item) return put(moveAll(plan, picked, step).plan)
    const { mid } = boxOf(item)
    put(moveTo(plan, item.id, [mid[0] + step[0], mid[1] + step[1]], 0).plan)
  }
  useEffect(() => {
    const on = e => keys.current(e)
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])

  const back = () => navigate('/live-restaurant')
  const full = plan?.items.length >= MAX_THINGS
  const save0 = over => save.mutate({ sent: plan, under: drawings.filter(d => plan.levels.some(l => l.id === d.level)), over })
  const room = large => plan && <Room3d key={large} large={large} plan={plan} level={level} picked={picked} several={several} onSeveral={setSeveral} onTap={tapIn3d} onPick={setPicked} onGroup={makeGroup} onUngroup={() => put(ungroup(plan, picked))} part={mine} onPart={paint} onPlan={put} onLevel={id => (id === level ? null : toLevel(id))} onCopy={copy} onRemove={remove} middle={large ? middle : null} wrong={wrong} locked={locked || !!drawing} />
  return (
    <Brand.Provider value={live.brand}><div className="h-full flex flex-col overflow-hidden" data-testid="store-designer">
      <DesignerBar name={page?.name || 'Floor plan'} back="Live restaurant" onBack={back} dirty={dirty} history={drawing ? { undo: takeBack, redo: () => {}, canUndo: drawing.length > 0, canRedo: false } : history} perm={perm}
        save={clash ? { ...save, isError: false } : save} onSave={() => save0(false)} saveTestid="designer-save" saveOff={!plan || !!drawing}
        onDiscard={base.plan ? () => { setPicked(NONE); setMoving(false); setDrawings(base.drawings); setPlan(base.plan) } : null}>
        {page && <Segmented label="How to see it" value={seen} onChange={see} disabled={!!drawing} testid="designer-view" options={VIEWS} />}
      </DesignerBar>
      {clash && (
        <div className="px-4 pb-2 office:px-6 shrink-0">
          <Note testid="designer-clash">
            <p>Someone else saved this floor plan while you were changing it, so yours isn&apos;t saved. Both are kept: the one that is replaced is under Saved before.</p>
            <div className="flex flex-wrap gap-2 pt-2">
              <Btn className="text-foreground" busy={save.isPending} onClick={() => save0(true)}>Save mine in its place</Btn>
              <Btn className="text-foreground" busy={theirs.isPending} onClick={() => theirs.mutate()}>Show theirs and lose mine</Btn>
            </div>
            <ErrorNote error={theirs.error} />
          </Note>
        </div>
      )}
      {dirty && lost > 0 && <div className="px-4 pb-2 office:px-6 shrink-0"><Note testid="designer-lost">{lost === 1 ? '1 device loses its place when you save: this plan has no such place for it.' : `${lost} devices lose their places when you save: this plan has no such places for them.`}</Note></div>}
      {!page && !starting && !reading && <div className="p-6"><EmptyPage icon={Store} title="No floor plan yet" text={`Nobody has drawn ${venue?.name || 'this venue'} yet.`} /></div>}
      {page && (
        <div className="flex-1 min-h-0 flex flex-col min-[960px]:flex-row gap-4 px-4 pb-4 office:px-6 overflow-y-auto min-[960px]:overflow-hidden">
          {!locked && (
            <div className={cn('min-[960px]:w-40 shrink-0 flex flex-col gap-3 min-h-0', seen === '3d' ? 'xl:w-60' : 'lg:w-48 xl:w-60')}>
              <Segmented label="What to change" className="shrink-0" value={mode} onChange={change} disabled={!!drawing || moving} testid="designer-mode" options={[{ value: 'things', label: 'Things' }, { value: 'rooms', label: 'Rooms' }]} />
              {mode === 'rooms' ? <AddRooms plan={page} level={level} busy={!!drawing || moving} onDrawing={() => setReading({})} onFull={() => setSays(ROOM_FULL)} onAdded={(next, p) => { put(next); setPart(p); setFit(n => n + 1) }} onDraw={() => { setPart(null); setDrawing([]) }} onThing={addThere} />
                : full && !blank ? <Note>{FULL}</Note> : <AddThings key={group} plan={page} first={group} onAdd={add} onLevels={letGo} alone={page.levels.length < 2} />}
            </div>
          )}
          {seen === '3d' && room(true)}
          {seen !== '3d' && <PlanSheet plan={page} level={level} picked={picked} several={several} onSeveral={setSeveral} onTap={tap} onPick={ids => { setSays(null); setPicked(ids) }} onPlan={put} wrong={wrong} middle={middle} locked={locked} mode={mode} part={mine} onPart={setPart} draw={drawing} onDraw={draw} fit={fit} drawing={underlay && under ? under : null} moving={moving} onDrawing={p => lay(level, { ...under, ...p })}>
            {page.levels.length > 1 && !drawing && <LevelButtons levels={page.levels} value={level} onPick={toLevel} single />}
            {moving && (
              <div className="absolute inset-x-2 bottom-16 mx-auto w-fit max-w-[calc(100%-1rem)] rounded-xl border bg-background shadow-lg p-3 flex flex-wrap items-center gap-3" data-testid="designer-moving">
                <p className="text-sm">Drag the drawing until its walls lie on yours.</p>
                <Btn kind="next" onClick={() => setMoving(false)}>Done moving</Btn>
              </div>
            )}
            {drawing && (
              <div className="absolute inset-x-2 bottom-16 mx-auto w-fit max-w-[calc(100%-1rem)] rounded-xl border bg-background shadow-lg p-3 space-y-2" data-testid="designer-draw">
                <p className="text-sm">{!drawing.length ? 'Tap the plan where the first corner goes.' : drawing.length < 3 ? 'Tap where the next corner goes.' : crossesItself(drawing) ? 'Its walls cross each other. Take the last corner back.' : 'Tap the next corner, or the first one to finish.'}</p>
                {dropping ? (
                  <Ask title="Drop this room?" text={`Its ${drawing.length} corners go.`} yes="Yes, drop it" no="Keep drawing" onYes={dropDrawing} onNo={() => setDropping(false)} />
                ) : <div className="flex flex-wrap gap-2">
                  <Btn kind="next" disabled={drawing.length < 3 || crossesItself(drawing) || far(drawing[0], drawing.at(-1)) < 50} onClick={() => draw(drawing, true)}>Finish the room</Btn>
                  <Btn disabled={!drawing.length} onClick={takeBack}>Take the last one back</Btn>
                  <Btn onClick={dropDrawing}>Cancel</Btn>
                </div>}
              </div>
            )}
          </PlanSheet>}
          <div className={cn('min-[960px]:w-72 shrink-0 flex flex-col gap-4 min-[960px]:overflow-y-auto min-h-0 [&>*]:shrink-0', seen === '3d' ? '2xl:w-80' : 'lg:w-80 xl:w-96')}>
            {seen === 'both' && room(false)}
            {says && !locked && <Note testid="designer-says">{says}</Note>}
            {!locked && (several || picked.length > 1) && <Several plan={plan} picked={picked} picking={several} onPlan={put} onPick={setPicked} onOne={id => { setSeveral(false); setPicked([id]) }} onGroup={makeGroup} onUngroup={() => put(ungroup(plan, picked))} onCopy={copy} onRemove={remove} onDone={letGo} />}
            {item && !locked && !several && <Picked key={item.id} plan={plan} item={item} group={groupOf(plan, item.id)?.length || 0} onPlan={put} onCopy={copy} onRemove={remove} onDone={letGo} onMore={() => setSeveral(true)} onWhole={() => setPicked(withGroup(plan, picked))} onLeave={() => put(ungroup(plan, picked))} onFreezer={freezer} />}
            {mine && !locked && <PickedPart key={[mine.kind, mine.room, mine.i, mine.wall].join()} plan={plan} part={mine} onPlan={tryPut} onPart={setPart} onThing={addIn} onDone={letGo} />}
            {(!(picked.length || several || mine) && !drawing) || locked ? <>
              {under && <DrawingCard shown={underlay} onShown={v => { setUnderlay(v); setMoving(false) }} moving={moving} onMoving={v => { setMoving(v); if (v && seen === '3d') see('both') }} onRead={() => setReading({ kept: under })} onAnother={() => setReading({})} onRemove={() => { setMoving(false); lay(level, null) }} />}
              {problems.length > 0 && <Problems problems={problems} onPick={show} />}
              <Levels plan={plan} level={level} onPlan={tryPut} onLevel={toLevel} locked={locked} />
              {!locked && <Styles plan={plan} level={level} onPlan={put} />}
              {!problems.length && <Problems problems={problems} onPick={show} />}
              <Floor plan={plan} onPlan={put} locked={locked} onAnother={() => setStarting(true)} />
            </> : null}
          </div>
        </div>
      )}
      {starting && <StartFrom venueId={venueId} first={!plan} onDrawing={() => { setStarting(false); setReading({ fresh: true }) }} onStart={p => { setPicked(NONE); setPart(null); setDrawing(null); setAt(null); setFit(n => n + 1); setStarting(false); put(p) }} onClose={() => (plan ? setStarting(false) : back())} />}
      {reading && <FromDrawing plan={reading.fresh ? null : plan} level={level} kept={reading.kept} onPlan={fromDrawing} onTrace={traceIt} onClose={() => { setReading(null); if (reading.fresh) setStarting(true) }} />}
    </div></Brand.Provider>
  )
}
