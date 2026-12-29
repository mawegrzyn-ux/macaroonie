// A 3D model of a group's own in the store designer (docs/RESTAURANT_SCENE.md
// 23): the window that takes a GLB file. It is read and made small here (glb.js), turned
// the right way, given its size and what it stands on, and only what that makes is sent.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowUpFromLine, RotateCcw, Upload } from 'lucide-react'
import { Btn, Check, ErrorNote, Field, Modal, Note, Segmented, inputCls } from '@/components/kit'
import { useApi } from '@/lib/api'
import { ownModelThing } from '@shared/scene/model.js'
import { OWN_NAME, ownThing } from '@shared/scene/own.js'
import { dropModel, putModel } from '../three/models.js'
import { Cm, PLACES, Turning, keepOnList } from './ownThings'

const LONGEST = [20, 8000] // millimetres: outside it a file's own size is no size of a thing in a restaurant
const [LEAST, MOST] = [10, 12000]
const nameOf = file => file.name.replace(/\.[^.]*$/, '').replace(/[_-]+/g, ' ').trim().slice(0, OWN_NAME)

export function ThingFromModel({ brand, limited, onAdd, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const input = useRef(null)
  const portrait = useRef(null)
  const lib = useRef(null) // glb.js, once a file was picked
  const [reading, setReading] = useState(false)
  const [refused, setRefused] = useState(null)
  const [model, setModel] = useState(null)
  const [way, setWay] = useState(null) // which way it stands: null as the file has it
  const [size, setSize] = useState([null, null, null]) // [wide, high, deep], millimetres
  const [keeps, setKeeps] = useState(true)
  const [on, setOn] = useState('floor')
  const [name, setName] = useState('')
  const [mine, setMine] = useState(false)
  const [shown, setShown] = useState(null) // the id it is drawn by until it is kept

  const stood = useMemo(() => model && lib.current.stood(model, way || undefined), [model, way])
  useEffect(() => {
    if (!stood) return undefined
    const id = crypto.randomUUID()
    let gone = false
    putModel(id, stood.bytes).then(() => { if (gone) dropModel(id); else setShown(id) }, e => { console.warn('The model can\'t be drawn', e); if (!gone) { setModel(null); setRefused('That model can\'t be drawn here. Save it as GLB again and try once more.') } })
    return () => { gone = true }
  }, [stood])
  // The one before goes when the next is drawn.
  useEffect(() => () => { if (shown) dropModel(shown) }, [shown])

  const natural = stood && stood.size.map(v => v * 1000)
  const whole = size.every(v => v >= LEAST && v <= MOST)
  const drawnAs = whole ? size : natural?.map(v => Math.max(LEAST, v * 600 / Math.max(...natural)))
  const thing = useMemo(() => (shown && drawnAs ? ownModelThing(name, { id: shown, faces: model.faces }, drawnAs, on) : null), [shown, String(drawnAs), on]) // eslint-disable-line react-hooks/exhaustive-deps

  async function onFiles([file]) {
    if (!file) return
    setRefused(null); setReading(true)
    try {
      lib.current = await import('./glb.js')
      const read = await lib.current.readModel(file)
      const mm = read.size.map(v => v * 1000)
      setShown(null); setWay(null); setModel(read); setName(nameOf(file)); setMine(false); add.reset()
      setSize(Math.max(...mm) >= LONGEST[0] && Math.max(...mm) <= LONGEST[1] ? mm.map(v => Math.max(LEAST, Math.round(v))) : [null, null, null])
    } catch (e) {
      if (!e.says) console.warn('The model can\'t be read', e)
      setRefused(e.says || 'That file can\'t be read as a 3D model. Save it as GLB and try again.')
    } finally { setReading(false) }
  }
  function sized(k, v) {
    if (v == null || !keeps) { setSize(s => s.map((was, i) => (i === k ? v : was))); return }
    setSize(natural.map((n, i) => (i === k ? v : Math.max(LEAST, Math.round(n * v / Math.max(natural[k], 1e-6))))))
  }
  function turn(up) {
    setWay(was => (up ? lib.current.stoodUp : lib.current.turnedOn)(was || lib.current.AS_IS))
    setSize(([w, h, d]) => (up ? [w, d, h] : [d, h, w]))
    portrait.current?.home()
  }

  const add = useMutation({
    mutationFn: async () => {
      const called = name.trim().slice(0, OWN_NAME)
      const kept = await api.upload('/scene/models', new File([stood.bytes], 'model.bin', { type: 'application/octet-stream' }), { licence: 'yes' })
      await putModel(kept.id, stood.bytes)
      const it = ownModelThing(called, kept, size, on)
      return limited ? it : ownThing(await keepOnList({ api, qc, name: called, thing: it, portrait: portrait.current }))
    },
    onSuccess: t => { onAdd(t); onClose() },
  })
  const busy = reading || add.isPending
  const fields = [[0, 'Width, cm', 'wide'], [2, 'Depth, cm', 'deep'], [1, 'Height, cm', 'high']]
  return (
    <Modal wide title="Add a 3D model" onClose={onClose} dirty={!!model} saving={add.isPending} testid="model-window">
      <div className="space-y-4">
        {!model && <p className="text-sm">Choose a GLB file of up to 100 MB. Many makers of furniture and equipment have one for what they sell, and most 3D programs can save one.</p>}
        {model && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              {thing ? <Turning thing={thing} brand={brand} hold={portrait} /> : <div className="h-72 rounded-lg border bg-muted" />}
              <p className="text-sm">Its front should look towards you.</p>
              <div className="flex flex-wrap gap-2">
                <Btn disabled={busy} onClick={() => turn(false)} data-testid="model-turn"><RotateCcw className="h-4 w-4" />Turn it</Btn>
                <Btn disabled={busy} onClick={() => turn(true)} data-testid="model-tip"><ArrowUpFromLine className="h-4 w-4" />Stand it up</Btn>
              </div>
            </div>
            <div className="space-y-3">
              <Field label="Name"><input value={name} maxLength={OWN_NAME} disabled={busy} onChange={e => setName(e.target.value)} className={inputCls} data-testid="model-name" /></Field>
              <div className="grid grid-cols-3 gap-2">
                {fields.map(([k, label, key]) => <Cm key={k} label={label} value={size[k]} onChange={v => sized(k, v)} testid={'model-' + key} />)}
              </div>
              <Check label="Keep its shape" hint="Type one size and the others follow." checked={keeps} onChange={setKeeps} disabled={busy} testid="model-keeps" />
              {!whole && <p className="text-sm">{size.some(v => v > MOST) ? 'The most is 12 metres.' : 'The file doesn\'t say how large it is. Type its width, depth or height.'}</p>}
              <Field label="Where it goes" group><Segmented label="Where it goes" value={on} onChange={setOn} options={PLACES} disabled={busy} testid="model-on" /></Field>
              {model.before > model.faces * 1.3 && <p className="text-sm">It has more detail than a room full of things can show, so it was made simpler.</p>}
              {model.missing && <Note>Some of its pictures are in other files, so they are missing here. Save it as GLB, which has everything in one file.</Note>}
            </div>
          </div>
        )}
        {refused && <Note>{refused}</Note>}
        <Btn kind={model ? 'plain' : 'main'} busy={reading} disabled={busy} onClick={() => input.current.click()} data-testid="model-choose"><Upload className="h-4 w-4" />{model ? 'Another file' : 'Choose a file'}</Btn>
        <input ref={input} type="file" accept=".glb,.gltf,model/gltf-binary" className="hidden" onChange={e => { onFiles([...e.target.files]); e.target.value = '' }} data-testid="model-file" />
      </div>
      {reading && <p className="text-sm" role="status">Reading it. A large one takes a while.</p>}
      {model && (
        <div className="space-y-3">
          <Check label="I have the right to use this model" hint="Free ones often ask you to name who made it." checked={mine} onChange={setMine} disabled={busy} testid="model-mine" />
          <Btn kind="main" disabled={busy || !mine || !whole || !name.trim() || !thing} busy={add.isPending} onClick={() => add.mutate()} data-testid="model-add">Add it to the plan</Btn>
          <p className="text-sm">{limited ? 'It goes on this plan. Only your group sees it.' : 'It goes on this plan and on your list, for every venue. Only your group sees it.'}</p>
          <ErrorNote error={add.error} />
        </div>
      )}
    </Modal>
  )
}
