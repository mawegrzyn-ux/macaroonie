// src/pages/StoreDesigner.jsx
//
// The store designer (/live-restaurant/designer, docs/RESTAURANT_SCENE.md 9),
// for Store tech at Manage: the venue's floor plan changed on the page. The
// floor from above (PlanSheet), one level at a time, with it in 3D beside it, the
// things or the rooms to add on the left, what is picked on the right. Nothing changes for others until
// Save, which goes through the route a plan's file does and says which version
// this one was made from, so a colleague's save is never written over unseen.

import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Store } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { DesignerBar, useUndo } from '@/components/layout/designer'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { Btn, EmptyPage, ErrorNote, Note, Segmented } from '@/components/kit'
import { usePosVenue } from '@/components/pos/shared'
import PlanSheet from '@/components/scene/designer/PlanSheet'
import Room3d from '@/components/scene/designer/Room3d'
import { AddThings, Floor, Picked, Problems, StartFrom } from '@/components/scene/designer/panels'
import { AddRooms, Levels, PickedPart } from '@/components/scene/designer/rooms'
import { LevelButtons } from '@/components/scene/View'
import { addThing, copyOf, find, moveTo, boxOf, peopleOn, problemsOf, without } from '@shared/scene/edit.js'
import { groundOf } from '@shared/scene/levels.js'
import { lostPlaces } from '@shared/scene/places.js'
import { addRoom, roomOf, wallById } from '@shared/scene/rooms.js'
import { crossesItself, far } from '@shared/scene/shape.js'

const MAX_THINGS = 400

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
  const [at, setAt] = useState(null)               // the level on the page
  const [mode, setMode] = useState('things')       // what is changed: the 'things' or the 'rooms'
  const [part, setPart] = useState(null)           // what of the rooms is picked (PlanSheet)
  const [drawing, setDrawing] = useState(null)     // a room being drawn: its corners so far
  const [fit, setFit] = useState(0)                // the sheet shows the whole floor when this changes
  const [starting, setStarting] = useState(!saved && !locked)
  const history = useUndo(plan, setPlan, { key: venueId, off: locked })
  const middle = useRef([0, 0])
  const dirty = !locked && !!plan && JSON.stringify(plan) !== JSON.stringify(base.plan)
  useUnsavedWork(dirty)

  // Where people stand follows each change, while it is left to (spots.auto).
  const put = next => setPlan(peopleOn(next))
  const level = plan && (plan.levels.some(l => l.id === at) ? at : groundOf(plan))
  // Undo may have taken away what was picked.
  const mine = plan && part && (part.kind === 'wall' ? wallById(plan, part.wall) : roomOf(plan, part.room) && (part.i == null || part.i < roomOf(plan, part.room).outline.length)) ? part : null
  function toLevel(id) { setAt(id); setPicked(null); setPart(null); setDrawing(null); setFit(n => n + 1) }
  function change(to) { setMode(to); setPicked(null); setPart(null); setDrawing(null) }
  /** What a problem is about, shown on its level. */
  function show(p) {
    if (p.level !== level) toLevel(p.level)
    if (p.room || p.wall) { setMode('rooms'); setPicked(null); setPart(p.room ? { kind: 'room', room: p.room } : { kind: 'wall', wall: p.wall }) } else if (p.id) { setMode('things'); setPicked(p.id) }
  }
  function draw(corners, done) {
    if (!done) return setDrawing(corners)
    const { plan: next, id } = addRoom(plan, level, corners, { at: [0, 1].map(k => Math.min(...corners.map(p => p[k]))) })
    setDrawing(null)
    if (id) { put(next); setPart({ kind: 'room', room: id }) }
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
    if (drawing && e.key === 'Escape') { setDrawing(null); return }
    if (locked || !item || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target?.tagName) || document.querySelector('[role="dialog"], [role="alertdialog"]')) return
    const step = { ArrowLeft: [-50, 0], ArrowRight: [50, 0], ArrowUp: [0, -50], ArrowDown: [0, 50] }[e.key]
    if (!step && e.key !== 'Delete') return
    e.preventDefault()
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
  return (
    <div className="h-full flex flex-col overflow-hidden" data-testid="store-designer">
      <DesignerBar name={plan?.name || 'Floor plan'} back="Live restaurant" onBack={back} dirty={dirty} history={history} perm={perm}
        save={clash ? { ...save, isError: false } : save} onSave={() => save.mutate({ sent: plan })} saveTestid="designer-save" saveOff={!plan}
        onDiscard={base.plan ? () => { setPicked(null); setPlan(base.plan) } : null}>
        {!locked && plan && <Btn onClick={() => setStarting(true)}>Start from another</Btn>}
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
            <div className="min-[960px]:w-40 lg:w-48 xl:w-56 shrink-0 flex flex-col gap-3 min-h-0">
              <Segmented label="What to change" value={mode} onChange={change} testid="designer-mode" options={[{ value: 'things', label: 'Things' }, { value: 'rooms', label: 'Rooms' }]} />
              {mode === 'rooms' ? <AddRooms plan={plan} level={level} onAdded={(next, p) => { put(next); setPart(p); setFit(n => n + 1) }} onDraw={() => { setPart(null); setDrawing([]) }} />
                : full ? <Note>A plan holds {MAX_THINGS} things at most.</Note> : <AddThings onAdd={add} alone={plan.levels.length < 2} />}
            </div>
          )}
          <PlanSheet plan={plan} level={level} picked={picked} onPick={setPicked} onPlan={put} wrong={wrong} middle={middle} locked={locked} mode={mode} part={mine} onPart={setPart} draw={drawing} onDraw={draw} fit={fit}>
            {plan.levels.length > 1 && <LevelButtons levels={plan.levels} value={level} onPick={toLevel} single />}
            {drawing && (
              <div className="absolute inset-x-2 bottom-16 mx-auto w-fit max-w-[calc(100%-1rem)] rounded-xl border bg-background shadow-lg p-3 space-y-2" data-testid="designer-draw">
                <p className="text-sm">{!drawing.length ? 'Tap the plan where the first corner goes.' : drawing.length < 3 ? 'Tap where the next corner goes.' : crossesItself(drawing) ? 'Its walls cross each other. Take the last corner back.' : 'Tap the next corner, or the first one to finish.'}</p>
                <div className="flex flex-wrap gap-2">
                  <Btn kind="next" disabled={drawing.length < 3 || crossesItself(drawing) || far(drawing[0], drawing.at(-1)) < 50} onClick={() => draw(drawing, true)}>Finish the room</Btn>
                  <Btn disabled={!drawing.length} onClick={() => setDrawing(drawing.slice(0, -1))}>Take the last one back</Btn>
                  <Btn onClick={() => setDrawing(null)}>Cancel</Btn>
                </div>
              </div>
            )}
          </PlanSheet>
          <div className="min-[960px]:w-72 lg:w-80 xl:w-96 shrink-0 flex flex-col gap-4 min-[960px]:overflow-y-auto min-h-0 [&>*]:shrink-0">
            <Room3d plan={plan} level={level} onPick={id => { setMode('things'); setPart(null); setPicked(id) }} />
            {item && !locked && <Picked key={item.id} plan={plan} item={item} onPlan={put} onCopy={copy} onRemove={remove} />}
            {mine && !locked && <PickedPart plan={plan} part={mine} onPlan={put} onPart={setPart} />}
            {!(item || mine) || locked ? <>
              {problems.length > 0 && <Problems problems={problems} onPick={show} />}
              <Levels plan={plan} level={level} onPlan={put} onLevel={toLevel} locked={locked} />
              {!problems.length && <Problems problems={problems} onPick={show} />}
              <Floor plan={plan} onPlan={put} locked={locked} />
            </> : null}
          </div>
        </div>
      )}
      {starting && <StartFrom venueId={venueId} first={!plan} onStart={p => { setPicked(null); setPart(null); setDrawing(null); setAt(null); setFit(n => n + 1); setStarting(false); put(p) }} onClose={() => (plan ? setStarting(false) : back())} />}
    </div>
  )
}
