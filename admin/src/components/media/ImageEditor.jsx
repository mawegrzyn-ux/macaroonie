// src/components/media/ImageEditor.jsx
//
// Crop, turn or flip a picture from Media, in a window. Saving makes a new
// picture beside the old one, or changes the picture itself (its id stays, its
// address is new).
//
// Cropping is react-easy-crop's; turning and flipping are drawn on a canvas
// when it is saved. The shapes are SHAPES (mediaWords.js): "As it is" keeps
// the picture's own shape, turned with it.

import { useState, useCallback } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import Cropper from 'react-easy-crop'
import { FlipHorizontal, FlipVertical, RotateCw, RotateCcw } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Ask, Btn, ErrorNote, Field, Modal, Segmented } from '@/components/kit'
import { SHAPES, notUploaded } from './mediaWords'

const START = { x: 0, y: 0 }

export function ImageEditor({ item, onClose, onSaved }) {
  const api = useApi()
  const qc  = useQueryClient()

  const [crop, setCrop] = useState(START)
  const [closer, setCloser] = useState(1)
  const [shape, setShape] = useState('own')
  const [rotation, setRotation] = useState(0)
  const [flipH, setFlipH] = useState(false)
  const [flipV, setFlipV] = useState(false)
  const [media, setMedia] = useState(null)       // the picture as drawn, before it is turned: its size and its own
  const [frame, setFrame] = useState(null)       // the frame as drawn
  const [area, setArea] = useState(null)         // what is inside the frame, in the picture's pixels
  const [asking, setAsking] = useState(false)

  const turned = rotation % 180 !== 0
  const natural = media?.naturalHeight ? media.naturalWidth / media.naturalHeight : 4 / 3
  const own = turned ? 1 / natural : natural
  const aspect = SHAPES.find(s => s.key === shape)?.value ?? own
  const changed = shape !== 'own' || rotation !== 0 || flipH || flipV || closer !== 1
  // A wide picture turned is taller than the box it is drawn in: it is drawn
  // small enough that the frame can still hold all of it.
  const across = media && (turned ? media.height : media.width), down = media && (turned ? media.width : media.height)
  const fit = frame && media ? Math.min(1, Math.max(frame.width / across, frame.height / down)) : 1
  const zoom = fit * closer

  const onCropComplete = useCallback((_, pixels) => setArea(pixels), [])
  const turn = by => { setRotation(r => (r + by) % 360); setCrop(START) }
  const reset = () => { setCrop(START); setCloser(1); setShape('own'); setRotation(0); setFlipH(false); setFlipV(false) }

  const save = useMutation({
    mutationFn: async how => {
      const blob = await getEditedBlob(item.url, area, rotation, flipH, flipV, item.mimetype)
      const file = new File([blob], how === 'new' ? renameForEdit(item.filename, blob.type) : item.filename, { type: blob.type })
      return how === 'new'
        ? api.upload('/media/items/upload', file, { scope: item.scope, ...(item.category_id ? { category_id: item.category_id } : {}) })
        : api.upload(`/media/items/${item.id}/replace`, file, {})
    },
    onSuccess: (saved, how) => {
      qc.invalidateQueries({ queryKey: ['media-items'] })
      qc.invalidateQueries({ queryKey: ['media-categories'] })
      onSaved?.({ ...saved, category_name: item.category_name }, how)
      onClose()
    },
    onError: () => setAsking(false),
  })

  return (
    <Modal title={'Crop or turn ' + item.filename} onClose={onClose} wide dirty={changed} testid="image-editor"
      footer={<>
        <Btn kind="main" busy={save.isPending} disabled={!area || !changed || asking} onClick={() => save.mutate('new')}>Save as a new picture</Btn>
        <Btn disabled={!area || !changed || save.isPending || asking} onClick={() => { save.reset(); setAsking(true) }}>Change this picture</Btn>
        <Btn kind="quiet" onClick={onClose} disabled={save.isPending}>Cancel</Btn>
      </>}>
      <div className="relative h-[38vh] min-h-[220px] bg-ground rounded-xl overflow-hidden">
        <Cropper image={item.url} crop={crop} zoom={zoom} aspect={aspect} rotation={rotation}
          transform={`translate(${crop.x}px, ${crop.y}px) rotate(${rotation}deg) scale(${flipH ? -1 : 1}, ${flipV ? -1 : 1}) scale(${zoom})`}
          minZoom={fit} maxZoom={fit * 3} onCropChange={setCrop} onZoomChange={z => setCloser(Math.min(3, Math.max(1, z / fit)))}
          onCropComplete={onCropComplete} setMediaSize={setMedia} onCropSizeChange={setFrame}
          showGrid objectFit="contain" />
      </div>
      <p className="text-xs text-muted-foreground" role="status" data-testid="image-editor-size">
        {area ? 'Drag the picture to choose the part. It comes out ' + area.width + ' by ' + area.height + ' pixels.' : 'Loading the picture'}
      </p>
      {asking && (
        <Ask title={'Change ' + item.filename + ' itself?'} yes="Yes, change it" onYes={() => save.mutate('replace')} onNo={() => setAsking(false)} busy={save.isPending}
          text="Pages, menus and screens that show the old one go on showing it until you pick the picture there again. Only galleries and gift voucher cards follow by themselves." />
      )}
      {save.error && <ErrorNote error={save.error.status || save.error.body ? notUploaded(save.error) : save.error} />}
      <Field group label="Shape">
        <Segmented label="Shape" value={shape} onChange={setShape} options={SHAPES.map(s => ({ value: s.key, label: s.label }))} />
      </Field>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <Field group label="Turn">
          <div className="flex gap-2">
            <Btn onClick={() => turn(270)}><RotateCcw className="w-4 h-4" /> Left</Btn>
            <Btn onClick={() => turn(90)}><RotateCw className="w-4 h-4" /> Right</Btn>
          </div>
        </Field>
        <Field group label="Flip">
          <div className="flex gap-2">
            <Btn onClick={() => setFlipH(v => !v)} aria-pressed={flipH}><FlipHorizontal className="w-4 h-4" /> Left to right</Btn>
            <Btn onClick={() => setFlipV(v => !v)} aria-pressed={flipV}><FlipVertical className="w-4 h-4" /> Top to bottom</Btn>
          </div>
        </Field>
        <label className="block flex-1 min-w-[10rem]">
          <span className="block text-sm font-medium">Closer</span>
          <input type="range" min={1} max={3} step={0.05} value={closer} onChange={e => setCloser(Number(e.target.value))}
            className="w-full h-12 touch-manipulation accent-[hsl(var(--primary-ink,var(--primary)))]" />
        </label>
        {changed && <Btn kind="quiet" onClick={reset}>Start again</Btn>}
      </div>
    </Modal>
  )
}

// ──────────────────────────────────────────────────────────
// Canvas-based crop + rotate + flip → Blob.
// rotation is in degrees (multiples of 1° accepted, but UI emits 90° steps).
// ──────────────────────────────────────────────────────────

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload  = () => resolve(img)
    img.onerror = () => reject(new Error('The picture couldn\'t be opened to change it. Try again.'))
    img.src = src
  })
}

function rad(deg) { return (deg * Math.PI) / 180 }

async function getEditedBlob(imageUrl, pixelCrop, rotation, flipH, flipV, mime = 'image/png') {
  const img = await loadImage(imageUrl)
  // The picture is drawn turned and flipped on a canvas as big as it is then,
  // and the part in the frame is cut from that: pixelCrop counts from the top
  // left of the turned picture, not of the picture as it was (react-easy-crop's
  // computeCroppedArea()), so nothing is added to it. Adding the difference
  // saved another part than the one shown, for any turned picture that isn't
  // square.

  const rotRad = rad(rotation)
  const sin = Math.abs(Math.sin(rotRad))
  const cos = Math.abs(Math.cos(rotRad))
  const w = img.naturalWidth
  const h = img.naturalHeight
  const expW = Math.floor(w * cos + h * sin)
  const expH = Math.floor(w * sin + h * cos)

  const exp = document.createElement('canvas')
  exp.width  = expW
  exp.height = expH
  const ectx = exp.getContext('2d')
  if (!ectx) throw new Error('This browser can\'t change pictures.')
  ectx.imageSmoothingQuality = 'high'

  ectx.translate(expW / 2, expH / 2)
  ectx.rotate(rotRad)
  ectx.scale(flipH ? -1 : 1, flipV ? -1 : 1)
  ectx.drawImage(img, -w / 2, -h / 2)

  // Crop
  const out = document.createElement('canvas')
  out.width  = Math.max(1, Math.round(pixelCrop.width))
  out.height = Math.max(1, Math.round(pixelCrop.height))
  const octx = out.getContext('2d')
  if (!octx) throw new Error('This browser can\'t change pictures.')
  octx.imageSmoothingQuality = 'high'

  octx.drawImage(
    exp,
    Math.round(pixelCrop.x),
    Math.round(pixelCrop.y),
    Math.round(pixelCrop.width),
    Math.round(pixelCrop.height),
    0, 0,
    out.width, out.height,
  )

  // The picture's own kind, but for one a canvas can't write (GIF, SVG, ICO): PNG.
  const outMime = (mime === 'image/jpeg' || mime === 'image/webp') ? mime : 'image/png'
  const quality = outMime === 'image/jpeg' ? 0.92 : undefined

  return new Promise((resolve, reject) => {
    out.toBlob(b => {
      if (b) resolve(b)
      else reject(new Error('That part couldn\'t be saved. Try a smaller one.'))
    }, outMime, quality)
  })
}

// "soup.jpg" is "soup-edited.jpg"; one that came out as another kind says so ("logo.svg", "logo-edited.png").
const EXT = { 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/png': 'png' }
function renameForEdit(name, type) {
  const dot = name.lastIndexOf('.')
  const base = dot > 0 ? name.slice(0, dot) : name, was = dot > 0 ? name.slice(dot + 1) : ''
  const ext = EXT[type] || was
  return base + '-edited' + (ext ? '.' + (ext === 'jpg' && /^jpe?g$/i.test(was) ? was : ext) : '')
}
