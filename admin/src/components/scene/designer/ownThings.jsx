// A group's own things in the store designer (docs/RESTAURANT_SCENE.md 21): the
// list of them, and what the windows that make one share: the thing to turn round, its
// sizes, keeping it. One from pictures or a PDF is thingFrom.jsx, one from a 3D file ownModel.jsx.

import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Ask, Btn, ErrorNote, Field, Modal, Note, NumberBox, inputCls } from '@/components/kit'
import { usePermission } from '@/hooks/usePermission'
import { useApi } from '@/lib/api'
import { addThing, emptyRoom, find } from '@shared/scene/edit.js'
import { OWN_NAME } from '@shared/scene/own.js'
import { makePortrait } from '../three/portrait.js'

export const PLACES = [{ value: 'floor', label: 'On the floor' }, { value: 'top', label: 'On a counter' }, { value: 'wall', label: 'On a wall' }, { value: 'ceiling', label: 'From the ceiling' }]
const [SMALL_W, SMALL_H] = [264, 208] // as the pictures of the list are

/** A thing of the list as it stands on a plan, for its picture. */
export function alone(thing) {
  const { plan, id } = addThing(emptyRoom({ wide: 24000, deep: 24000 }), thing, [12000, 12000])
  return { ...find(plan, id), faces: 'south' }
}
/** One thing in 3D, to drag round. `hold`: gets its picture() for whoever keeps it. */
export function Turning({ thing, brand, hold }) {
  const at = useRef(null)
  const portrait = useRef(null)
  const from = useRef(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    // A canvas of its own each time: one that was let go can't be drawn on again.
    const canvas = document.createElement('canvas')
    canvas.style.cssText = 'display:block;width:100%;height:100%;pointer-events:none'
    at.current.appendChild(canvas)
    try { portrait.current = makePortrait(canvas, brand) } catch (e) { console.warn('No 3D here', e); setFailed(true); return undefined }
    hold.current = portrait.current
    const seen = new ResizeObserver(() => portrait.current?.draw())
    seen.observe(at.current)
    return () => { seen.disconnect(); portrait.current.dispose(); portrait.current = null; hold.current = null; canvas.remove() }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { portrait.current?.show(alone(thing), thing.on); at.current?.scrollIntoView({ block: 'nearest' }) }, [thing])
  if (failed) return <Note>This browser can&apos;t draw in 3D, so there is nothing to look at here.</Note>
  const key = e => {
    const by = { ArrowLeft: [-0.2, 0], ArrowRight: [0.2, 0], ArrowUp: [0, 0.15], ArrowDown: [0, -0.15] }[e.key]
    if (by) { e.preventDefault(); portrait.current?.turn(...by) }
  }
  return (
    <div ref={at} role="img" aria-label="The thing in 3D. Drag it, or use the arrow keys, to turn it." tabIndex={0} data-testid="own-portrait"
      className="h-72 w-full overflow-hidden rounded-lg border touch-none cursor-grab active:cursor-grabbing outline-none focus-visible:ring-4 focus-visible:ring-primary" onKeyDown={key}
      onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); from.current = [e.clientX, e.clientY] }}
      onPointerMove={e => { if (!from.current) return; const [x, y] = from.current; from.current = [e.clientX, e.clientY]; portrait.current?.turn((x - e.clientX) * 0.01, (e.clientY - y) * 0.008) }}
      onPointerUp={() => { from.current = null }} onPointerCancel={() => { from.current = null }} />
  )
}

export const Cm = ({ label, value, onChange, testid }) => <div data-testid={testid}><Field label={label}><NumberBox value={value == null ? null : Math.round(value) / 10} decimals={1} min={2} max={1200} className="w-full" onChange={v => onChange(v == null ? null : v * 10)} /></Field></div>

/** Puts one on the group's list with its picture: its row. */
export async function keepOnList({ api, qc, name, thing, portrait }) {
  const { key, name: _, ...rest } = thing
  const row = await api.post('/scene/things', { name, thing: rest, picture: portrait?.picture(SMALL_W, SMALL_H) ?? null })
  qc.setQueryData(['scene-things'], old => (old ? { things: [row, ...old.things] } : old))
  qc.invalidateQueries({ queryKey: ['scene-things'] })
  return row
}

/** Taking things off the group's list, one at a time, or giving one another name. */
export function TidyOwn({ rows, onDone }) {
  const api = useApi()
  const qc = useQueryClient()
  const canUse = usePermission('pos_setup').canManage
  const [sure, setSure] = useState(null)
  const [typed, setTyped] = useState({})
  const again = () => qc.invalidateQueries({ queryKey: ['scene-things'] })
  const off = useMutation({ mutationFn: id => api.delete('/scene/things/' + id), onSuccess: () => { setSure(null); again() } })
  const call = useMutation({ mutationFn: ({ id, name }) => api.patch('/scene/things/' + id, { name }), onSuccess: (_, { id }) => { setTyped(t => ({ ...t, [id]: undefined })); again() } })
  return (
    <Modal title="Your own things" onClose={onDone} dirty={Object.values(typed).some(v => v !== undefined)} testid="own-tidy">
      <p className="text-sm">Taking one off the list leaves it on the plans that have it.</p>
      <ErrorNote error={off.error || call.error} />
      <ul className="space-y-3">
        {rows.map(r => (
          <li key={r.id} className="space-y-2 rounded-lg border p-3">
            <div className="flex items-center gap-3">
              {r.picture && <img src={r.picture} alt="" className="h-14 w-[4.5rem] shrink-0 rounded-md object-cover" />}
              <input value={typed[r.id] ?? r.name} maxLength={OWN_NAME} aria-label={'Name of ' + r.name} disabled={!canUse} onChange={e => setTyped(t => ({ ...t, [r.id]: e.target.value === r.name ? undefined : e.target.value }))} className={inputCls} />
            </div>
            {sure === r.id ? <Ask title={`Take ${r.name} off the list?`} yes="Yes, take it off" no="Keep it" busy={off.isPending} onYes={() => off.mutate(r.id)} onNo={() => setSure(null)} />
              : <div className="flex flex-wrap gap-2">
                {typed[r.id] !== undefined && <Btn kind="next" disabled={!typed[r.id].trim()} busy={call.isPending && call.variables.id === r.id} onClick={() => call.mutate({ id: r.id, name: typed[r.id].trim() })}>Save name</Btn>}
                <Btn disabled={!canUse} onClick={() => setSure(r.id)}>Take off the list</Btn>
              </div>}
          </li>
        ))}
      </ul>
    </Modal>
  )
}
