// src/pages/StoreDesigner.jsx
//
// The store designer (/live-restaurant/designer, docs/RESTAURANT_SCENE.md 9),
// for Store tech at Manage: the venue's floor plan changed on the page. The
// floor from above (PlanSheet), one level at a time, the room in 3D (Room3d), or
// both, each to build in; the things or the rooms to add on the left, what is
// picked on the right. Nothing changes for others until
// Save, which goes through the route a plan's file does and says which version
// this one was made from, so a colleague's save is never written over unseen.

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
import { Floor, Picked, Problems, StartFrom } from '@/components/scene/designer/panels'
import { AddThings } from '@/components/scene/designer/things'
import { Brand } from '@/components/scene/designer/finishes'
import { Styles } from '@/components/scene/designer/styles'
import { AddRooms, Levels, PickedPart, ROOM_FULL } from '@/components/scene/designer/rooms'
import { LevelButtons } from '@/components/scene/View'
import { addThing, copyOf, find, moveTo, boxOf, peopleOn, problemsOf, without } from '@shared/scene/edit.js'
import { groundOf } from '@shared/scene/levels.js'
import { lostPlaces } from '@shared/scene/places.js'
import { MAX_THINGS } from '@shared/scene/sizes.js'
import { addRoom, moveCorner, moveRoom, moveWall, roomOf, wallById } from '@shared/scene/rooms.js'
import { crossesItself, far } from '@shared/scene/shape.js'

const WAYS_GROUP = 'Between levels'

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
  const live = useQuery({ queryKey: ['scene-designer', venueId], queryFn: () => api.get('/scene/venues/' + venueId), staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false })
  const version = live.data?.plan_version
  const saved = useQuery({ queryKey: ['scene-designer-plan', venueId], queryFn: () => api.get(`/scene/venues/${venueId}/plan`), enabled: !!version, staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false })
  if (live.error || saved.error) return <div className="p-6"><ErrorNote error={live.error || saved.error} /></div>
  if (!live.data || (version && !saved.data)) return <p className="p-6 text-sm text-muted-foreground">Opening the floor plan...</p>
  return <Designer venueId={venueId} venue={venue} live={live.data} saved={saved.data || null} />
}

function Designer({ venueId, venue, live, saved }) {
  const api = useApi()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const perm = usePermission('pos_setup')
  const locked = !perm.canManage
  const [base, setBase] = useState({ version: saved?.version ?? null, plan: saved?.plan ?? null })
  const [plan, setPlan] = useState(base.plan)
  const [picked, setPicked] = useState(null)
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
  const dirty = !locked && !!plan && JSON.stringify(plan) !== JSON.stringify(base.plan)
  useUnsavedWork(dirty)

  // Where people stand follows each change, while it is left to (spots.auto).
  const put = next => { setSays(null); setPlan(peopleOn(next)) }
  /** A change made with a button or a number: one that couldn't be made says so. */
  const tryPut = next => (next === plan ? setSays(ROOM_FULL) : put(next))
  const letGo = () => { setPicked(null); setPart(null); setSays(null) }
  const level = plan && (plan.levels.some(l => l.id === at) ? at : groundOf(plan))
  // Undo may have taken away what was picked.
  const mine = plan && part && (part.kind === 'wall' ? wallById(plan, part.wall) : roomOf(plan, part.room) && (part.i == null || part.i < roomOf(plan, part.room).outline.length)) ? part : null
  function toLevel(id) { setAt(id); letGo(); setFit(n => n + 1) }
  function see(to) { setSeen(to); if (to === '3d' && mode === 'rooms') change('things'); setFit(n => n + 1); try { localStorage.setItem(VIEW_KEY, to) } catch { /* not kept */ } }
  /** Rooms are changed on the plan: it comes beside the 3D room for that. */
  function toRooms() { setMode('rooms'); if (seen === '3d') { setSeen('both'); setFit(n => n + 1) } }
  function change(to) { if (to === 'rooms') toRooms(); else setMode(to); letGo() }
  /** A thing picked in the 3D room, where every level may be on view. */
  function pickIn3d(id) {
    const i = id && find(plan, id)
    if (i && i.level !== level && !i.joins?.includes(level)) { setAt(i.level); setFit(n => n + 1) }
    setMode('things'); setPart(null); setSays(null); setPicked(id)
  }
  const takeBack = () => { setDropping(false); setDrawing(d => (d ? d.slice(0, -1) : d)) }
  function dropDrawing() { if (drawing.length > 2 && !dropping) return setDropping(true); setDropping(false); setDrawing(null) }
  /** What a problem is about, shown on its level. */
  function show(p) {
    if (p.level !== level) toLevel(p.level)
    // A level nobody can get to wants stairs or a lift; one with no room, a room.
    if (!p.id && !p.room && !p.wall) { if (plan.rooms.some(r => r.level === p.level)) { setMode('things'); setGroup(WAYS_GROUP) } else toRooms(); return }
    if (p.room || p.wall) { toRooms(); setPicked(null); setPart(p.room ? { kind: 'room', room: p.room } : { kind: 'wall', wall: p.wall }) } else if (p.id) { setMode('things'); setPicked(p.id) }
  }
  /** A wall or a floor tapped in the 3D room, to say what it is made of: the plan needn't be there for that. */
  function paint(p) {
    const on = p.kind === 'wall' ? wallById(plan, p.wall) : roomOf(plan, p.room)
    if (on.level !== level) { setAt(on.level); setFit(n => n + 1) }
    setPicked(null); setSays(null); setPart(p)
    if (seen === 'both') setMode('rooms')
  }
  function draw(corners, done) {
    setDropping(false)
    if (!done || crossesItself(corners)) return setDrawing(corners)
    const { plan: next, id } = addRoom(plan, level, corners, { at: [0, 1].map(k => Math.min(...corners.map(p => p[k]))) })
    if (!id) { setDrawing(corners); return setSays(ROOM_FULL) }
    setDrawing(null)
    put(next)
    setPart({ kind: 'room', room: id })
  }
  const calm = useDeferredValue(plan)
  const problems = useMemo(() => (calm ? problemsOf(calm) : []), [calm])
  const wrong = useMemo(() => new Set(problems.map(p => p.id)), [problems])
  const item = plan && picked ? find(plan, picked) : null
  const lost = useMemo(() => {
    if (!plan) return 0
    const kinds = new Map(live.devices.map(d => [d.id, d.kind]))
    return lostPlaces(plan, live.links.map(l => ({ place: l.place, takes: l.screen_id ? 'screen' : kinds.get(l.device_id) }))).length
  }, [plan, live])

  const save = useMutation({
    mutationFn: ({ sent, over }) => api.put(`/scene/venues/${venueId}/plan`, { plan: sent, ...(over ? {} : { base: base.version }) }),
    onSuccess: (row, { sent }) => {
      setBase({ version: row.version, plan: sent })
      qc.setQueryData(['scene-plan', venueId, row.version], { plan: sent, ...row })
      qc.invalidateQueries({ queryKey: ['scene', venueId] })
      qc.invalidateQueries({ queryKey: ['scene-plan-versions', venueId] })
    },
  })
  const clash = save.error?.body?.code === 'plan_changed'
  const theirs = useMutation({
    mutationFn: () => api.get(`/scene/venues/${venueId}/plan`),
    onSuccess: row => { save.reset(); setPicked(null); history.startOver(() => { setBase({ version: row.version, plan: row.plan }); setPlan(row.plan) }) },
  })

  function add(thing) {
    const { plan: next, id } = addThing(plan, thing, middle.current, level)
    if (!id) return
    put(next)
    setPicked(id)
  }
  function copy() { const { plan: next, id } = copyOf(plan, picked); put(next); setPicked(id) }
  function remove() { put(without(plan, picked)); setPicked(null) }

  const keys = useRef(null)
  keys.current = e => {
    const elsewhere = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target?.tagName) || document.querySelector('[role="dialog"], [role="alertdialog"]')
    if (drawing && !elsewhere) {
      if (e.key === 'Escape') dropDrawing()
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); takeBack() }
      return
    }
    if (e.key === 'Escape' && !elsewhere) return letGo()
    if (locked || !(item || mine) || e.ctrlKey || e.metaKey || e.altKey || elsewhere) return
    const step = { ArrowLeft: [-50, 0], ArrowRight: [50, 0], ArrowUp: [0, -50], ArrowDown: [0, 50] }[e.key]
    if (!step && (e.key !== 'Delete' || !item)) return
    e.preventDefault()
    if (!item) {
      const by = p => [p[0] + step[0], p[1] + step[1]]
      if (mine.kind === 'corner') put(moveCorner(plan, mine.room, mine.i, by(roomOf(plan, mine.room).outline[mine.i])))
      else if (mine.kind === 'room') put(moveRoom(plan, mine.room, step))
      else if (mine.kind === 'wall') put(moveWall(plan, mine.wall, step))
      return
    }
    if (!step) return remove()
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
  const room = large => <Room3d key={large} large={large} plan={plan} level={level} picked={picked} onPick={pickIn3d} part={mine} onPart={paint} onPlan={put} onLevel={id => (id === level ? null : toLevel(id))} onCopy={copy} onRemove={remove} middle={large ? middle : null} wrong={wrong} locked={locked || !!drawing} />
  return (
    <Brand.Provider value={live.brand}><div className="h-full flex flex-col overflow-hidden" data-testid="store-designer">
      <DesignerBar name={plan?.name || 'Floor plan'} back="Live restaurant" onBack={back} dirty={dirty} history={drawing ? { undo: takeBack, redo: () => {}, canUndo: drawing.length > 0, canRedo: false } : history} perm={perm}
        save={clash ? { ...save, isError: false } : save} onSave={() => save.mutate({ sent: plan })} saveTestid="designer-save" saveOff={!plan || !!drawing}
        onDiscard={base.plan ? () => { setPicked(null); setPlan(base.plan) } : null}>
        {plan && <Segmented label="How to see it" value={seen} onChange={see} disabled={!!drawing} testid="designer-view" options={VIEWS} />}
      </DesignerBar>
      {clash && (
        <div className="px-4 pb-2 office:px-6 shrink-0">
          <Note testid="designer-clash">
            <p>Someone else saved this floor plan while you were changing it, so yours isn&apos;t saved. Both are kept: the one that is replaced is under Saved before.</p>
            <div className="flex flex-wrap gap-2 pt-2">
              <Btn className="text-foreground" busy={save.isPending} onClick={() => save.mutate({ sent: plan, over: true })}>Save mine in its place</Btn>
              <Btn className="text-foreground" busy={theirs.isPending} onClick={() => theirs.mutate()}>Show theirs and lose mine</Btn>
            </div>
            <ErrorNote error={theirs.error} />
          </Note>
        </div>
      )}
      {dirty && lost > 0 && <div className="px-4 pb-2 office:px-6 shrink-0"><Note testid="designer-lost">{lost === 1 ? '1 device loses its place when you save: this plan has no such place for it.' : `${lost} devices lose their places when you save: this plan has no such places for them.`}</Note></div>}
      {!plan && !starting && <div className="p-6"><EmptyPage icon={Store} title="No floor plan yet" text={`Nobody has drawn ${venue?.name || 'this venue'} yet.`} /></div>}
      {plan && (
        <div className="flex-1 min-h-0 flex flex-col min-[960px]:flex-row gap-4 px-4 pb-4 office:px-6 overflow-y-auto min-[960px]:overflow-hidden">
          {!locked && (
            <div className={cn('min-[960px]:w-40 shrink-0 flex flex-col gap-3 min-h-0', seen === '3d' ? 'xl:w-60' : 'lg:w-48 xl:w-60')}>
              <Segmented label="What to change" className="shrink-0" value={mode} onChange={change} disabled={!!drawing} testid="designer-mode" options={[{ value: 'things', label: 'Things' }, { value: 'rooms', label: 'Rooms' }]} />
              {mode === 'rooms' ? <AddRooms plan={plan} level={level} busy={!!drawing} onFull={() => setSays(ROOM_FULL)} onAdded={(next, p) => { put(next); setPart(p); setFit(n => n + 1) }} onDraw={() => { setPart(null); setDrawing([]) }} />
                : full ? <Note>A plan holds {MAX_THINGS} things at most.</Note> : <AddThings key={group} plan={plan} first={group} onAdd={add} onLevels={letGo} alone={plan.levels.length < 2} />}
            </div>
          )}
          {seen === '3d' && room(true)}
          {seen !== '3d' && <PlanSheet plan={plan} level={level} picked={picked} onPick={setPicked} onPlan={put} wrong={wrong} middle={middle} locked={locked} mode={mode} part={mine} onPart={setPart} draw={drawing} onDraw={draw} fit={fit}>
            {plan.levels.length > 1 && !drawing && <LevelButtons levels={plan.levels} value={level} onPick={toLevel} single />}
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
            {item && !locked && <Picked key={item.id} plan={plan} item={item} onPlan={put} onCopy={copy} onRemove={remove} onDone={letGo} />}
            {mine && !locked && <PickedPart key={[mine.kind, mine.room, mine.i, mine.wall].join()} plan={plan} part={mine} onPlan={tryPut} onPart={setPart} onDone={letGo} />}
            {(!(item || mine) && !drawing) || locked ? <>
              {problems.length > 0 && <Problems problems={problems} onPick={show} />}
              <Levels plan={plan} level={level} onPlan={tryPut} onLevel={toLevel} locked={locked} />
              {!locked && <Styles plan={plan} level={level} onPlan={put} />}
              {!problems.length && <Problems problems={problems} onPick={show} />}
              <Floor plan={plan} onPlan={put} locked={locked} onAnother={() => setStarting(true)} />
            </> : null}
          </div>
        </div>
      )}
      {starting && <StartFrom venueId={venueId} first={!plan} onStart={p => { setPicked(null); setPart(null); setDrawing(null); setAt(null); setFit(n => n + 1); setStarting(false); put(p) }} onClose={() => (plan ? setStarting(false) : back())} />}
    </div></Brand.Provider>
  )
}
