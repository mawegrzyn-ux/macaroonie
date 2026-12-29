// A floor or a wall from a photo, in the store designer (docs/RESTAURANT_SCENE.md
// 20): somebody marks a piece of it by its four corners and says how large it is,
// then takes the photo itself, laid flat and made to repeat (shared/scene/photo.js),
// or what Pepper makes of it: the same finish in numbers (POST /api/ai/scene/finish).
// The photo stays in the browser: Media gets the finished piece when it is taken,
// Pepper the piece laid flat when asked.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Camera } from 'lucide-react'
import { FileDropArea } from '@/components/FileDropArea'
import { failWords } from '@/components/ai/PepperAssist'
import { Btn, ErrorNote, Field, Modal, Note, NumberBox, Segmented } from '@/components/kit'
import { usePermission } from '@/hooks/usePermission'
import { useApi } from '@/lib/api'
import { uploadMedia } from '@/lib/fileDrop'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { finishName } from '@shared/scene/finishes.js'
import { coloursOf, isPiece, repeating, shapeOf } from '@shared/scene/photo.js'

const SEEN = 1600 // the photo's long side while it is worked on, in points
const KEPT = 1024 // the finished piece's: what the 3D room shows at most
const SMALL = 320 // the one looked at here
const NAMES = ['Top left', 'Top right', 'Bottom right', 'Bottom left']
const LIGHT = [{ value: 1, label: 'As taken' }, { value: 1.4, label: 'Lighter' }, { value: 1.9, label: 'Much lighter' }]
const PICKED = [{ value: true, label: 'Whole tiles or panels' }, { value: false, label: 'Part of a surface' }]

/** A file as points the browser can read, no larger than it is worked on. */
async function read(file) {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const k = Math.min(1, SEEN / Math.max(img.naturalWidth, img.naturalHeight))
    const [width, height] = [img.naturalWidth, img.naturalHeight].map(v => Math.max(1, Math.round(v * k)))
    const c = Object.assign(document.createElement('canvas'), { width, height })
    const g = c.getContext('2d', { willReadFrequently: true })
    g.fillStyle = '#ffffff'
    g.fillRect(0, 0, width, height)
    g.drawImage(img, 0, 0, width, height)
    return { canvas: c, points: g.getImageData(0, 0, width, height) }
  } finally { URL.revokeObjectURL(url) }
}
const canvasOf = p => { const c = Object.assign(document.createElement('canvas'), { width: p.width, height: p.height }); c.getContext('2d').putImageData(new ImageData(p.data, p.width, p.height), 0, 0); return c }
const jpegOf = (c, how = 0.9) => new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('The photo couldn\'t be made ready.'))), 'image/jpeg', how))
const within = (v, hi) => Math.max(0, Math.min(hi, v))
/** A piece so wide and high in points, its long side `most`. */
const pointsFor = ({ wide, tall }, most) => { const k = most / Math.max(wide, tall); return [wide, tall].map(v => Math.max(16, Math.round(v * k))) }

/** The photo with its four corners to move, by finger, mouse or arrow keys. */
function Corners({ photo, corners, onMove, off }) {
  const box = useRef(null)
  const near = useRef(null)
  const [held, setHeld] = useState(null)
  const { width: W, height: H } = photo.canvas
  const show = useRef(null)
  useEffect(() => { show.current.getContext('2d').drawImage(photo.canvas, 0, 0) }, [photo])
  // What is under the finger, larger, in the corner away from it.
  useEffect(() => {
    if (held == null || !near.current) return
    const g = near.current.getContext('2d')
    const [x, y] = corners[held]
    const r = Math.max(W, H) / 22
    g.fillStyle = '#555'
    g.fillRect(0, 0, 160, 160)
    g.drawImage(photo.canvas, x - r, y - r, r * 2, r * 2, 0, 0, 160, 160)
    g.strokeStyle = '#fff'; g.lineWidth = 3; g.strokeRect(78, 78, 4, 4)
    g.strokeStyle = '#111'; g.lineWidth = 1; g.beginPath(); g.moveTo(80, 0); g.lineTo(80, 160); g.moveTo(0, 80); g.lineTo(160, 80); g.stroke()
  }, [held, corners, photo, W, H])
  const put = (i, x, y) => { const next = corners.map((c, k) => (k === i ? [within(x, W), within(y, H)] : c)); if (isPiece(next)) onMove(next) }
  const start = (i, e) => {
    if (off) return
    e.preventDefault()
    e.currentTarget.focus()
    e.currentTarget.setPointerCapture(e.pointerId)
    setHeld(i)
  }
  const move = (i, e) => {
    if (held !== i) return
    const b = box.current.getBoundingClientRect()
    put(i, (e.clientX - b.left) / b.width * W, (e.clientY - b.top) / b.height * H)
  }
  const key = (i, e) => {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (!by || off) return
    e.preventDefault()
    const far = e.shiftKey ? 10 : 1
    put(i, corners[i][0] + by[0] * far, corners[i][1] + by[1] * far)
  }
  const pts = corners.map(([x, y]) => `${x / W * 100},${y / H * 100}`)
  const away = held != null && corners[held][0] < W / 2 ? 'right-2' : 'left-2'
  return (
    <div className="flex justify-center">
      <div ref={box} className="relative select-none" style={{ width: `min(100%, ${44 * W / H}vh)` }} data-testid="photo-box">
        <canvas ref={show} width={W} height={H} className="block w-full rounded-lg" aria-label="Your photo" role="img" />
        <svg className="absolute inset-0 h-full w-full pointer-events-none" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <path d={`M0,0H100V100H0Z M${pts.join('L')}Z`} fillRule="evenodd" fill="rgb(0 0 0 / 0.45)" />
          <polygon points={pts.join(' ')} fill="none" stroke="#fff" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>
        {corners.map(([x, y], i) => (
          // kit-ok: a corner to drag on the photo
          <button key={NAMES[i]} type="button" aria-label={NAMES[i] + ' corner'} disabled={off} onPointerDown={e => start(i, e)} onPointerMove={e => move(i, e)} onPointerUp={() => setHeld(null)} onPointerCancel={() => setHeld(null)} onKeyDown={e => key(i, e)}
            className="absolute h-12 w-12 -translate-x-1/2 -translate-y-1/2 touch-none flex items-center justify-center rounded-full outline-none group" style={{ left: `${x / W * 100}%`, top: `${y / H * 100}%` }} data-testid={'photo-corner-' + i}>
            <span className="h-6 w-6 rounded-full border-[3px] border-white bg-black/50 shadow group-focus-visible:ring-4 group-focus-visible:ring-primary" />
          </button>
        ))}
        {held != null && <canvas ref={near} width={160} height={160} className={'absolute top-2 h-28 w-28 rounded-full border-4 border-white shadow-lg pointer-events-none ' + away} aria-hidden />}
      </div>
    </div>
  )
}

/** The piece as it goes on again and again, `across` millimetres of it. */
function Again({ tile, size, across, className }) {
  const at = useRef(null)
  useEffect(() => {
    const c = at.current
    const g = c.getContext('2d')
    const [w, h] = [c.width = c.clientWidth * 2, c.height = c.clientHeight * 2]
    const k = w / across
    const [tw, th] = [size.wide * k, size.tall * k]
    for (let y = 0; y < h; y += th) for (let x = 0; x < w; x += tw) g.drawImage(tile, x, y, tw + 0.5, th + 0.5)
  }, [tile, size, across])
  return <canvas ref={at} className={className} role="img" aria-label="The photo, repeated" />
}

const Cm = ({ label, value, onChange, testid }) => <div data-testid={testid}><Field label={label}><NumberBox value={value == null ? null : Math.round(value) / 10} decimals={1} min={0} max={2000} className="w-full" onChange={v => onChange(v != null && v >= 2 ? v * 10 : null)} /></Field></div>

/** From a photo: `on` 'floor' or 'wall'. onTake(finish) puts one on; `Piece` draws one made of numbers. */
export function FromPhoto({ on, Piece, onTake, onClose }) {
  const api = useApi()
  const pepper = usePermission('ai_assistant').canView
  const input = useRef(null)
  const [photo, setPhoto] = useState(null)
  const [refused, setRefused] = useState(null)
  const [corners, setCorners] = useState(null)
  const [whole, setWhole] = useState(true)
  const [light, setLight] = useState(1)
  const [wide, setWide] = useState(null)   // millimetres, as typed
  const [high, setHigh] = useState(null)   // the same, when the photo's own answer isn't right
  const [match, setMatch] = useState(null)
  const shape = useMemo(() => (photo ? shapeOf(corners, [photo.canvas.width, photo.canvas.height]) : 1), [photo, corners])
  const tall = high ?? (wide == null ? null : Math.max(20, Math.min(20000, wide / shape)))
  const size = useMemo(() => (wide && tall ? { wide, tall } : null), [wide, tall])
  const make = (s, most) => repeating(photo.points, corners, ...pointsFor(s, most), whole, light)
  // The one to look at, a moment after the last corner moved.
  const [piece, setPiece] = useState(null)
  useEffect(() => {
    setPiece(null)
    if (!photo || !size) return undefined
    const t = setTimeout(() => { const { picture, part } = make(size, SMALL); setPiece({ tile: canvasOf(picture), size: { wide: size.wide * part[0], tall: size.tall * part[1] } }) }, 150)
    return () => clearTimeout(t)
  }, [photo, corners, size, whole, light]) // eslint-disable-line react-hooks/exhaustive-deps
  const changed = set => v => { set(v); setMatch(null); asked.current += 1 }

  const asked = useRef(0)
  const ask = useMutation({
    mutationFn: async () => {
      const flat = repeating(photo.points, corners, ...pointsFor(size, KEPT), true, light).picture
      const blob = await jpegOf(canvasOf(flat), 0.85)
      const picture = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = no; r.readAsDataURL(blob) })
      const mine = asked.current
      const said = await api.post('/ai/scene/finish', { on, wide: Math.round(size.wide), tall: Math.round(size.tall), colours: coloursOf(flat), picture })
      return mine === asked.current ? said : null // the piece was changed meanwhile: it isn't its answer
    },
    onSuccess: setMatch,
  })
  const keep = useMutation({
    mutationFn: async () => {
      const { picture, part } = make(size, KEPT)
      const blob = await jpegOf(canvasOf(picture), 0.9)
      const item = await uploadMedia(api, new File([blob], on === 'floor' ? 'Floor from a photo.jpg' : 'Wall from a photo.jpg', { type: 'image/jpeg' }), 'shared')
      return { sort: 'picture', image: item.url, wide: Math.max(20, Math.min(20000, Math.round(size.wide * part[0]))), shine: 'satin', relief: true }
    },
    onSuccess: look => { onTake(look); onClose() },
  })
  const busy = ask.isPending || keep.isPending

  async function onFiles([file]) {
    if (!file) return
    setRefused(null)
    try {
      const p = await read(file)
      const [w, h] = [p.canvas.width, p.canvas.height]
      if (Math.min(w, h) < 64) { setRefused('That photo is too small. Take one closer to the ' + on + '.'); return }
      setPhoto(p); setMatch(null); setHigh(null)
      setCorners([[0.15, 0.15], [0.85, 0.15], [0.85, 0.85], [0.15, 0.85]].map(([x, y]) => [x * w, y * h]))
    } catch { setRefused('This browser can\'t open that file. Save it as a JPG or PNG and try again.') }
  }
  const choose = (
    <Btn disabled={busy} onClick={() => input.current.click()} data-testid="photo-choose"><Camera className="h-4 w-4" />{photo ? 'Another photo' : 'Take or choose a photo'}</Btn>
  )
  return (
    <Modal wide title={on === 'floor' ? 'Floor from a photo' : 'Wall from a photo'} onClose={onClose} dirty={!!photo} saving={keep.isPending} testid="photo-window">
      <FileDropArea onFiles={onFiles} onRefused={setRefused} disabled={busy} className="space-y-4">
        {!photo && <p className="text-sm">Stand straight in front of the {on === 'floor' ? 'floor' : 'wall or panel'} where the light is even, without your shadow on it. Measure what you photograph: a photo doesn&apos;t say how large things are.</p>}
        {photo && <p className="text-sm">Drag the four corners round a piece you have measured. {whole ? 'Take a few whole tiles, from the middle of a joint to the middle of a joint, so they go on without a break.' : 'Take as much as you can that looks the same all over: its edges fade into each other.'}</p>}
        {photo && <Corners photo={photo} corners={corners} onMove={changed(setCorners)} off={busy} />}
        {choose}
        {refused && <Note>{refused}</Note>}
        <input ref={input} type="file" accept="image/*" className="hidden" onChange={e => { onFiles([...e.target.files]); e.target.value = '' }} data-testid="photo-file" />
      </FileDropArea>
      {photo && (
        <>
          <div className="flex flex-wrap gap-4">
            <Field label="What you marked" group><Segmented label="What you marked" value={whole} onChange={changed(setWhole)} options={PICKED} disabled={busy} /></Field>
            <Field label="Light" group><Segmented label="Light" value={light} onChange={changed(setLight)} options={LIGHT} disabled={busy} /></Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Cm label="How wide it is, cm" value={wide} onChange={changed(setWide)} testid="photo-wide" />
            <Cm label="How high it is, cm" value={tall} onChange={changed(setHigh)} testid="photo-high" />
          </div>
          <p className="text-sm">{wide == null ? 'Type how wide the piece you marked really is.' : high == null ? 'The height is worked out from the photo. Type it if yours is different.' : 'Both as you typed them.'}</p>
        </>
      )}
      {size && (
        <div className="grid gap-4 sm:grid-cols-2">
          <section className="space-y-3 rounded-xl border p-3" data-testid="photo-own">
            <h3 className="font-semibold">Your photo</h3>
            {piece ? <Again {...piece} across={Math.max(size.wide * 2.5, 600)} className="block w-full h-36 rounded-lg border" /> : <div className="h-36 rounded-lg border bg-muted" />}
            <p className="text-sm">Just as it is, laid flat and repeated. Best for patterned tiles, stone and real wood. Raised parts look flatter than they are.</p>
            <Btn disabled={busy || !piece} busy={keep.isPending} onClick={() => keep.mutate()} data-testid="photo-use">Use your photo</Btn>
            <ErrorNote error={keep.error} />
          </section>
          <section className="space-y-3 rounded-xl border p-3" data-testid="photo-match">
            <h3 className="font-semibold">Matched by {ASSISTANT_NAME}</h3>
            {match?.look ? <Piece look={match.look} across={Math.max(size.wide * 2.5, 600)} className="h-36" /> : <div className="h-36 rounded-lg border bg-muted flex items-center justify-center text-center text-sm p-3">{ask.isPending ? ASSISTANT_NAME + ' is looking at it...' : match ? 'Nothing here is close enough. Use your photo.' : ASSISTANT_NAME + ' looks at your photo when you tap Match it.'}</div>}
            {match ? (
              <div className="text-sm space-y-1">
                <p className="font-medium">{match.what || (match.look && finishName(match.look))}</p>
                {match.look && <p>{finishName(match.look)}{match.fits === 'good' ? '.' : match.fits === 'near' ? '. Close, not the same.' : '. Not very like it.'}</p>}
                {match.differs && <p>{match.differs}</p>}
              </div>
            ) : <p className="text-sm">The same finish set up for you: always sharp, and every colour and size can be changed. Best for plain tiles, brick, boards, slats and sheets.</p>}
            {match?.look ? <Btn disabled={busy} onClick={() => { onTake(match.look); onClose() }} data-testid="photo-use-match">Use the match</Btn>
              : pepper ? <Btn disabled={busy || !!match} busy={ask.isPending} onClick={() => ask.mutate()} data-testid="photo-ask">Match it</Btn>
                : <p className="text-sm">Your role can&apos;t use {ASSISTANT_NAME}. Ask the person who sets up roles.</p>}
            {ask.error && !ask.isPending && <Note>{failWords(ask.error)}</Note>}
          </section>
        </div>
      )}
    </Modal>
  )
}
