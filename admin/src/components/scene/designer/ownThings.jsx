// A group's own things in the store designer (docs/RESTAURANT_SCENE.md 21): the
// list of them, and the window that makes one from a photo. Pepper builds it from
// simple shapes (POST /api/ai/scene/thing) and says which of the designer's own things is
// closest; either is turned round and looked at here before it goes on the plan.
// One from a 3D file is ownModel.jsx.

import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Camera } from 'lucide-react'
import { FileDropArea } from '@/components/FileDropArea'
import { failWords } from '@/components/ai/PepperAssist'
import { Ask, Btn, ErrorNote, Field, Modal, Note, NumberBox, Segmented, inputCls } from '@/components/kit'
import { usePermission } from '@/hooks/usePermission'
import { useApi } from '@/lib/api'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { addThing, emptyRoom, find } from '@shared/scene/edit.js'
import { OWN_NAME, ownThing } from '@shared/scene/own.js'
import { GROUPS } from '@shared/scene/things.js'
import { makePortrait } from '../three/portrait.js'
import { base64Of, jpegOf, readPhoto } from './photoFile'

export const PLACES = [{ value: 'floor', label: 'On the floor' }, { value: 'top', label: 'On a counter' }, { value: 'wall', label: 'On a wall' }, { value: 'ceiling', label: 'From the ceiling' }]
const [SMALL_W, SMALL_H] = [264, 208] // as the pictures of the list are

/** A thing of the list as it stands on a plan, for its picture. */
function alone(thing) {
  const { plan, id } = addThing(emptyRoom({ wide: 24000, deep: 24000 }), thing, [12000, 12000])
  return { ...find(plan, id), faces: 'south' }
}
/** What Pepper found closest, in the size and colours of the one in the photo. */
function closestThing(c) {
  const t = c && GROUPS.flatMap(g => g.things).find(x => x.key === c.key)
  return t ? { ...t, size: c.size, z: c.z, options: { ...t.options, ...(c.look ? { look: c.look } : {}) } } : null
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

/** From a photo: onAdd(thing) puts it on the plan. `brand`: the group's colours. `limited`: this
 *  person has certain venues only, so it goes on the plan and not on the group's list. */
export function ThingFromPhoto({ brand, limited, onAdd, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const input = useRef(null)
  const portrait = useRef(null)
  const [photo, setPhoto] = useState(null) // { url, picture (as sent) }
  const [refused, setRefused] = useState(null)
  const [what, setWhat] = useState('')
  const [on, setOn] = useState('floor')
  const [size, setSize] = useState({ wide: null, deep: null, high: null })
  const [builds, setBuilds] = useState([]) // each answer, the last one last: a change can be taken back
  const [show, setShow] = useState('built')
  const [name, setName] = useState(null)
  const [change, setChange] = useState('')
  const now = builds.at(-1)
  const closest = closestThing(now?.closest)
  const which = now && (!now.thing || (show === 'closest' && closest)) ? 'closest' : 'built'
  const thing = !now ? null : which === 'closest' ? closest : now.thing

  const ask = useMutation({
    mutationFn: ({ again } = {}) => api.post('/ai/scene/thing', { picture: photo.picture, what: what.trim(), on, ...size, ...(again ? { again } : {}) }),
    onSuccess: said => { setBuilds(all => [...all, said].slice(-6)); setShow('built'); setChange(''); setName(n => n ?? said.name) },
  })
  const add = useMutation({
    mutationFn: async () => {
      if (which === 'closest') return thing
      const called = (name || now.name).trim().slice(0, OWN_NAME)
      if (limited) return { ...thing, name: called }
      return ownThing(await keepOnList({ api, qc, name: called, thing, portrait: portrait.current }))
    },
    onSuccess: t => { onAdd(t); onClose() },
  })
  const busy = ask.isPending || add.isPending
  const again = () => {
    const url = portrait.current?.picture(640, 640, 'image/jpeg', 0.85)
    ask.mutate({ again: { made: now.thing.options.made, change: change.trim(), drawn: url ? url.split(',')[1] : null } })
  }
  async function onFiles([file]) {
    if (!file) return
    setRefused(null)
    try {
      const { canvas } = await readPhoto(file)
      if (Math.min(canvas.width, canvas.height) < 64) { setRefused('That photo is too small. Take one closer to the thing.'); return }
      setPhoto({ url: canvas.toDataURL('image/jpeg', 0.85), picture: await base64Of(await jpegOf(canvas, 0.85)) })
      setBuilds([]); setName(null); ask.reset()
    } catch { setRefused('This browser can\'t open that file. Save it as a JPG or PNG and try again.') }
  }
  const sized = size.wide || size.deep || size.high
  return (
    <Modal wide title="A thing from a photo" onClose={onClose} dirty={!!photo} saving={add.isPending} testid="own-window">
      <FileDropArea onFiles={onFiles} onRefused={setRefused} disabled={busy} className="space-y-4">
        {!photo && <p className="text-sm">Photograph the thing alone, all of it in the picture, from a little to one side and a little above, in even light. Measure it too: a photo doesn&apos;t say how large things are.</p>}
        <div className={photo ? 'grid gap-4 sm:grid-cols-2' : ''}>
          {photo && <img src={photo.url} alt="Your photo" className="h-72 w-full rounded-lg border bg-muted object-contain" />}
          {thing && <Turning thing={thing} brand={brand} hold={portrait} />}
          {photo && !now && (
            <div className="space-y-3">
              <Field label="What is it?" hint="Such as cake stand or menu holder. You can leave it empty."><input value={what} maxLength={120} disabled={busy} onChange={e => setWhat(e.target.value)} className={inputCls} data-testid="own-what" /></Field>
              <div className="grid grid-cols-3 gap-2">
                {[['wide', 'Width, cm'], ['deep', 'Depth, cm'], ['high', 'Height, cm']].map(([k, label]) => <Cm key={k} label={label} value={size[k]} onChange={v => setSize(s => ({ ...s, [k]: v }))} testid={'own-' + k} />)}
              </div>
              <p className="text-sm">{sized ? 'What you leave out is judged from the photo.' : 'Type at least one of them.'}</p>
              <Field label="Where it goes" group><Segmented label="Where it goes" value={on} onChange={setOn} options={PLACES} disabled={busy} testid="own-on" /></Field>
            </div>
          )}
        </div>
        {refused && <Note>{refused}</Note>}
        <div className="flex flex-wrap gap-2">
          {photo && !now && <Btn kind="main" disabled={busy || !sized} busy={ask.isPending} onClick={() => ask.mutate({})} data-testid="own-build">Build it</Btn>}
          <Btn disabled={busy} onClick={() => input.current.click()} data-testid="own-choose"><Camera className="h-4 w-4" />{photo ? 'Another photo' : 'Take or choose a photo'}</Btn>
          {now && <Btn disabled={busy} onClick={() => { setBuilds([]); setName(null) }}>Change its size</Btn>}
        </div>
        <input ref={input} type="file" accept="image/*" className="hidden" onChange={e => { onFiles([...e.target.files]); e.target.value = '' }} data-testid="own-file" />
      </FileDropArea>
      {ask.isPending && <p className="text-sm" role="status">{ASSISTANT_NAME} is {now ? 'changing' : 'building'} it. That can take two minutes.</p>}
      {ask.error && !ask.isPending && <Note>{failWords(ask.error)}</Note>}
      {now && thing && (
        <div className="space-y-4" data-testid="own-result">
          {now.thing && closest && <Segmented label="Which one" value={which} onChange={setShow} disabled={busy} testid="own-which" options={[{ value: 'built', label: 'Built from your photo' }, { value: 'closest', label: 'Closest in the list' }]} />}
          {which === 'closest' ? <p className="text-sm">{!now.thing && 'It couldn\'t be built from the photo. '}{closest.name} from the list, in the size{now.closest.look ? ' and colours' : ''} of yours{closest.file ? ', as near as its shape allows' : ''}.</p> : <>
            {now.differs && <p className="text-sm">Different from your photo: {now.differs}</p>}
            <Field label="Name"><input value={name ?? ''} maxLength={OWN_NAME} disabled={busy} onChange={e => setName(e.target.value)} className={inputCls} data-testid="own-name" /></Field>
            <Field label="What should be different?" hint={'Say what is wrong and ' + ASSISTANT_NAME + ' builds it again. Colours are easier to change once it is on the plan.'}>
              <textarea value={change} maxLength={400} rows={2} disabled={busy} onChange={e => setChange(e.target.value)} placeholder="The legs are thinner, and there are three shelves" className={inputCls + ' h-auto py-2'} data-testid="own-change" />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Btn disabled={busy || !change.trim()} busy={ask.isPending} onClick={again} data-testid="own-again">Build it again</Btn>
              {builds.length > 1 && <Btn disabled={busy} onClick={() => setBuilds(all => all.slice(0, -1))} data-testid="own-before">Back to the one before</Btn>}
            </div>
          </>}
          <Btn kind="main" disabled={busy || (which === 'built' && !(name ?? now.name).trim())} busy={add.isPending} onClick={() => add.mutate()} data-testid="own-add">Add it to the plan</Btn>
          {which === 'built' && <p className="text-sm">{limited ? 'It goes on this plan.' : 'It goes on this plan and on your list, for every venue.'}</p>}
          <ErrorNote error={add.error} />
        </div>
      )}
    </Modal>
  )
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
