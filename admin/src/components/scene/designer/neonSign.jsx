// A neon sign from a picture, in the store designer (docs/RESTAURANT_SCENE.md 28):
// a photo of one that is on, or a logo or a drawing. What is tubes is found in this browser
// (shared/scene/neon.js) and only that goes to Media, once the sign is added.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Camera } from 'lucide-react'
import { FileDropArea } from '@/components/FileDropArea'
import { Btn, ErrorNote, Field, Modal, Note, Segmented, inputCls } from '@/components/kit'
import { useApi } from '@/lib/api'
import { uploadMedia } from '@/lib/fileDrop'
import { NEON_SIZES, neonFrom, neonThing } from '@shared/scene/neon.js'
import { OWN_NAME, ownThing } from '@shared/scene/own.js'
import { flatten, shapeOf } from '@shared/scene/photo.js'
import { dropPicture, putPicture } from '../three/models.js'
import { Corners } from './corners'
import { Colour } from './finishes'
import { FromMedia } from './fromMedia'
import { Cm, Turning, keepOnList } from './ownThings'
import { canvasOf } from './photoFile'

const WORKED = 900 // points of its long side: more than the 3D room shows of one
const GLOW = [{ value: 0, label: 'Tubes only' }, { value: 0.35, label: 'A little' }, { value: 0.8, label: 'More' }]
const TUBES = [{ value: 'outline', label: 'Along its edges' }, { value: 'filled', label: 'All of it' }]
const nameOf = file => file.name.replace(/\.[^.]*$/, '').replace(/[_-]+/g, ' ').trim().slice(0, OWN_NAME - 5)

/** A picture with what is see-through in it left so. */
async function opened(file) {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    // A drawing may have no size of its own.
    const [w, h] = [img.naturalWidth || WORKED, img.naturalHeight || WORKED]
    const k = Math.min(/svg/.test(file.type) ? Infinity : 1, WORKED / Math.max(w, h))
    const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) })
    const g = c.getContext('2d', { willReadFrequently: true })
    g.drawImage(img, 0, 0, c.width, c.height)
    const points = g.getImageData(0, 0, c.width, c.height)
    let clear = false
    for (let i = 3; i < points.data.length && !clear; i += 4 * 5) clear = points.data[i] < 128
    return { canvas: c, points, clear }
  } finally { URL.revokeObjectURL(url) }
}
const pngOf = c => new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('The sign couldn\'t be made ready.'))), 'image/png'))

export function NeonSign({ brand, limited, onAdd, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const input = useRef(null)
  const portrait = useRef(null)
  const [photo, setPhoto] = useState(null)
  const [corners, setCorners] = useState(null)
  const [refused, setRefused] = useState(null)
  const [keep, setKeep] = useState(0)
  const [tubes, setTubes] = useState(null) // null: as suits the picture
  const [colour, setColour] = useState(null)
  const [wide, setWide] = useState(1000)
  const [name, setName] = useState('')
  const [sign, setSign] = useState(null) // { url, canvas, sort, lines }: null while it is made, or false when nothing was found
  // A moment after the last change: finding the tubes takes about as long as a blink.
  useEffect(() => {
    if (!photo) return undefined
    const t = setTimeout(() => {
      let from = photo.points
      if (!photo.clear) {
        const shape = shapeOf(corners, [photo.canvas.width, photo.canvas.height])
        const [w, h] = shape > 1 ? [WORKED, WORKED / shape] : [WORKED * shape, WORKED]
        from = flatten(photo.points, corners, Math.max(16, Math.round(w)), Math.max(16, Math.round(h)))
      }
      const found = neonFrom(from, { keep, tubes })
      if (!found) { setSign(false); return }
      const url = 'made-here:' + crypto.randomUUID()
      const canvas = canvasOf(found)
      putPicture(url, canvas)
      setSign({ url, canvas, sort: found.sort, lines: found.lines })
    }, 120)
    return () => clearTimeout(t)
  }, [photo, corners, keep, tubes])
  // The one before goes when the next is drawn.
  useEffect(() => () => { if (sign) dropPicture(sign.url) }, [sign])

  const shape = sign ? sign.canvas.width / sign.canvas.height : 1
  const good = wide != null && wide >= NEON_SIZES[0] && wide <= NEON_SIZES[1] && wide / shape <= NEON_SIZES[1]
  const coloured = t => ({ ...t, options: { ...t.options, ...(colour == null ? {} : { look: { all: colour } }) } })
  const thing = useMemo(() => (sign ? coloured(neonThing('Neon', sign.url, good ? wide : 1000, shape)) : null), [sign, wide, good, colour]) // eslint-disable-line react-hooks/exhaustive-deps

  async function onFiles([file]) {
    if (!file) return
    setRefused(null)
    try {
      const p = await opened(file)
      const [w, h] = [p.canvas.width, p.canvas.height]
      if (Math.min(w, h) < 32) { setRefused('That picture is too small. Use a larger one.'); return }
      setSign(null); setTubes(null); setColour(null); setPhoto(p); add.reset()
      setName(((nameOf(file) || 'My') + ' neon'))
      setCorners([[0.01, 0.01], [0.99, 0.01], [0.99, 0.99], [0.01, 0.99]].map(([x, y]) => [x * w, y * h]))
    } catch { setRefused('This browser can\'t open that file. Save it as a JPG or PNG and try again.') }
  }
  const add = useMutation({
    mutationFn: async () => {
      const called = name.trim().slice(0, OWN_NAME)
      const item = await uploadMedia(api, new File([await pngOf(sign.canvas)], called + '.png', { type: 'image/png' }), 'shared')
      putPicture(item.url, sign.canvas)
      const it = coloured(neonThing(called, item.url, wide, shape))
      return limited ? it : ownThing(await keepOnList({ api, qc, name: called, thing: it, portrait: portrait.current }))
    },
    onSuccess: t => { onAdd(t); onClose() },
  })
  const busy = add.isPending
  return (
    <Modal wide title="A neon sign from a picture" onClose={onClose} dirty={!!photo} saving={busy} testid="neon-window">
      <FileDropArea onFiles={onFiles} onRefused={setRefused} disabled={busy} className="space-y-4">
        {!photo && <p className="text-sm">Choose a logo or a drawing, or a photo of a neon sign that is on. A photo works best taken straight on, with a dark wall behind it.</p>}
        {photo && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              {photo.clear ? <div className="flex h-72 items-center justify-center rounded-lg border bg-neutral-400 p-3"><img src={photo.canvas.toDataURL()} alt="Your picture" className="max-h-full max-w-full object-contain" /></div>
                : <><Corners picture={photo.canvas} points={corners} onMove={setCorners} off={busy} label="Your picture" /><p className="text-sm">Drag the corners round the sign to leave out what is beside it.</p></>}
            </div>
            <div className="space-y-2">
              {thing ? <Turning thing={thing} brand={brand} hold={portrait} /> : <div className="flex h-72 items-center justify-center rounded-lg border bg-muted p-4 text-center text-sm" role="status">{sign === false ? 'No tubes were found there. Mark only the sign, or use a picture where it stands out more from what is behind it.' : 'Finding the tubes...'}</div>}
            </div>
          </div>
        )}
        {refused && <Note>{refused}</Note>}
        <div className="flex flex-wrap gap-2">
          <Btn kind={photo ? 'plain' : 'main'} disabled={busy} onClick={() => input.current.click()} data-testid="neon-choose"><Camera className="h-4 w-4" />{photo ? 'Another picture' : 'Choose a picture'}</Btn>
          <FromMedia onFiles={onFiles} onRefused={setRefused} disabled={busy} testid="neon-media" />
        </div>
        <input ref={input} type="file" accept="image/*" className="hidden" onChange={e => { onFiles([...e.target.files]); e.target.value = '' }} data-testid="neon-file" />
      </FileDropArea>
      {photo && (
        <div className="space-y-4">
          {sign && sign.sort === 'flat' && <Field label="Where the tubes go" group><Segmented label="Where the tubes go" value={tubes || (sign.lines ? 'filled' : 'outline')} onChange={setTubes} options={TUBES} disabled={busy} testid="neon-tubes" /></Field>}
          {(sign === false || sign?.sort === 'lit') && <Field label="Glow kept from the photo" group hint="The sign has a glow of its own here."><Segmented label="Glow kept from the photo" value={keep} onChange={setKeep} options={GLOW} disabled={busy} testid="neon-glow" /></Field>}
          <Colour few label="Colour" value={colour} onChange={setColour} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Cm label="Width, cm" value={wide} onChange={setWide} testid="neon-wide" />
            <Field label="Name"><input value={name} maxLength={OWN_NAME} disabled={busy} onChange={e => setName(e.target.value)} className={inputCls} data-testid="neon-name" /></Field>
          </div>
          <p className="text-sm">{good ? (sign ? `It is ${Math.round(wide / shape / 10)} cm high.` : '') : 'It can be between 10 cm and 8 metres, each way.'}</p>
          <Btn kind="main" disabled={busy || !sign || !good || !name.trim()} busy={busy} onClick={() => add.mutate()} data-testid="neon-add">Add it to the plan</Btn>
          <p className="text-sm">{limited ? 'It goes on this plan.' : 'It goes on this plan and on your list, for every venue.'} The sign is kept in your Media. A picture from your computer or phone is not.</p>
          <ErrorNote error={add.error} />
        </div>
      )}
    </Modal>
  )
}
