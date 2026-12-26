// src/pages/StoreDesigner.jsx
//
// The store designer (/live-restaurant/designer, docs/RESTAURANT_SCENE.md 9),
// for Store tech at Manage: the venue's floor plan changed on the page. The
// floor from above (PlanSheet) with the room in 3D beside it, the things to add
// on the left, what is picked on the right. Nothing changes for others until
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
import { Btn, EmptyPage, ErrorNote, Note } from '@/components/kit'
import { usePosVenue } from '@/components/pos/shared'
import PlanSheet from '@/components/scene/designer/PlanSheet'
import Room3d from '@/components/scene/designer/Room3d'
import { AddThings, Floor, Picked, StartFrom } from '@/components/scene/designer/panels'
import { addThing, copyOf, find, moveTo, boxOf, peopleOn, problemsOf, without } from '@shared/scene/edit.js'
import { lostPlaces } from '@shared/scene/places.js'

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
  const [starting, setStarting] = useState(!saved && !locked)
  const history = useUndo(plan, setPlan, { key: venueId, off: locked })
  const middle = useRef([0, 0])
  const dirty = !locked && !!plan && JSON.stringify(plan) !== JSON.stringify(base.plan)
  useUnsavedWork(dirty)

  // Where people stand follows each change, while it is left to (spots.auto).
  const put = next => setPlan(peopleOn(next))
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
    const { plan: next, id } = addThing(plan, thing, middle.current)
    put(next)
    setPicked(id)
  }
  function copy() { const { plan: next, id } = copyOf(plan, picked); put(next); setPicked(id) }
  function remove() { put(without(plan, picked)); setPicked(null) }

  const keys = useRef(null)
  keys.current = e => {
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
          {!locked && <div className="min-[960px]:w-40 lg:w-48 xl:w-56 shrink-0 flex flex-col min-h-0">{full ? <Note>A plan holds {MAX_THINGS} things at most.</Note> : <AddThings onAdd={add} />}</div>}
          <PlanSheet plan={plan} picked={picked} onPick={setPicked} onPlan={put} wrong={wrong} middle={middle} locked={locked} />
          <div className="min-[960px]:w-72 lg:w-80 xl:w-96 shrink-0 flex flex-col gap-4 min-[960px]:overflow-y-auto min-h-0 [&>*]:shrink-0">
            <Room3d plan={plan} onPick={setPicked} />
            {item && !locked
              ? <Picked key={item.id} plan={plan} item={item} onPlan={put} onCopy={copy} onRemove={remove} />
              : <Floor plan={plan} problems={problems} onPlan={put} onPick={setPicked} locked={locked} />}
          </div>
        </div>
      )}
      {starting && <StartFrom venueId={venueId} first={!plan} onStart={p => { setPicked(null); setStarting(false); put(p) }} onClose={() => (plan ? setStarting(false) : back())} />}
    </div>
  )
}
