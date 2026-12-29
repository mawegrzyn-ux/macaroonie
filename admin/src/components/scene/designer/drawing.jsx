// A floor plan from a drawing, in the store designer (docs/RESTAURANT_SCENE.md
// 22): somebody opens a photo, a picture, a PDF or a DXF file of the place, marks the
// floor plan on it and says how long one line of it really is. Then they trace it
// themselves, with the drawing under the plan, or Pepper reads it first
// (POST /api/ai/scene/plan) and shared/scene/drawing.js makes a plan of what was read, to look
// at over the drawing before it goes on the page. The file stays in the browser: only the
// piece that was marked is kept, when the plan is saved.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, FileUp } from 'lucide-react'
import { failWords } from '@/components/ai/PepperAssist'
import { Ask, Btn, Check, ConfirmDelete, ErrorNote, Field, IconBtn, Modal, Note, NumberBox, Pick, Section, Segmented, Switch, inputCls } from '@/components/kit'
import { usePermission } from '@/hooks/usePermission'
import { useApi } from '@/lib/api'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { DRAWING_LETTERS, WIDEST_DRAWING, alignedTo, inkOf, onto, planFrom, scaleDraft, scaleOf } from '@shared/scene/drawing.js'
import { CUTS } from '@shared/scene/floor.js'
import { nextTo } from '@shared/scene/levels.js'
import { flatten, shapeOf } from '@shared/scene/photo.js'
import { far } from '@shared/scene/shape.js'
import { Corners } from './corners'
import { gridOn, openDrawing, planOn } from './drawingFile'
import { base64Of, canvasOf, jpegOf } from './photoFile'

const LOOKED = 1500  // points of the long side a drawing is marked on
const READ = 1568    // what Pepper gets: the most the API takes
const KEPT = 2400    // what lies under the plan
const PER = [{ value: 1, label: 'millimetres' }, { value: 10, label: 'centimetres' }, { value: 1000, label: 'metres' }]
const HOW = [{ value: true, label: 'Straight' }, { value: false, label: 'At a slant' }]
const metres = mm => (mm / 1000).toFixed(mm < 9950 ? 2 : 1)

/** What is kept of it: a JPEG that holds itself, smaller until it fits. */
async function keptOf(canvas) {
  for (const [long, how] of [[KEPT, 0.8], [1900, 0.72], [1500, 0.65], [1100, 0.6]]) {
    const k = Math.min(1, long / Math.max(canvas.width, canvas.height))
    const c = Object.assign(document.createElement('canvas'), { width: Math.round(canvas.width * k), height: Math.round(canvas.height * k) })
    const g = c.getContext('2d')
    g.imageSmoothingQuality = 'high'
    g.drawImage(canvas, 0, 0, c.width, c.height)
    const url = 'data:image/jpeg;base64,' + await base64Of(await jpegOf(c, how))
    if (url.length <= DRAWING_LETTERS) return url
  }
  throw new Error('That drawing is too full to keep. Mark a smaller part of it.')
}

const pointsIn = c => c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height)
/** The piece that was marked, upright, its long side at most `long`. */
async function pieceOf(source, looked, corners, straight, off, long) {
  if (!straight) {
    const shape = shapeOf(corners, [looked.width, looked.height])
    const most = Math.min(long, Math.round(Math.max(far(corners[0], corners[1]), far(corners[3], corners[2]), far(corners[1], corners[2]), far(corners[0], corners[3])) * 1.2))
    return canvasOf(flatten(pointsIn(looked), corners, ...(shape >= 1 ? [most, Math.max(16, Math.round(most / shape))] : [Math.max(16, Math.round(most * shape)), most])))
  }
  const box = [corners[0][0] / looked.width, corners[0][1] / looked.height, (corners[2][0] - corners[0][0]) / looked.width, (corners[2][1] - corners[0][1]) / looked.height]
  return source.draw(long, box, { off })
}

/**
 * The window. `plan` null: a new one is made. `kept`: a drawing that lies under the plan already
 * ({ picture, x, y, wide, deep }), to have it read. onPlan(plan, drawing): a plan to put on the page
 * with the drawing under it; onTrace(drawing): the drawing alone. A drawing is
 * { picture, x, y, wide, deep }, millimetres on the plan.
 */
export function FromDrawing({ plan, level, kept = null, onPlan, onTrace, onClose }) {
  const api = useApi()
  const pepper = usePermission('ai_assistant').canView
  const input = useRef(null)
  const [step, setStep] = useState(kept ? 'size' : 'file')
  const [refused, setRefused] = useState(null)
  const [opening, setOpening] = useState(false)
  const [source, setSource] = useState(null)
  const [page, setPage] = useState(1)
  const [off, setOff] = useState(() => new Set()) // layers of a DXF that are left out
  const [looked, setLooked] = useState(null)       // the drawing to mark
  const [corners, setCorners] = useState(null)
  const [straight, setStraight] = useState(true)
  const [flat, setFlat] = useState(null)           // the marked piece: { canvas, mm (a point's, when the file says) }
  const [ends, setEnds] = useState(null)           // the line that is measured, on it
  const [typed, setTyped] = useState(null)         // how long that is, millimetres
  const [down, setDown] = useState(null)           // a second line, for a photo at a slant, and how long that is
  const [typedDown, setTypedDown] = useState(null)
  const [per, setPer] = useState(1)
  const [says, setSays] = useState('')
  const [change, setChange] = useState('')
  const [said, setSaid] = useState(null)           // what Pepper read: { draft, mm it was read at, wide, missing }
  const [sure, setSure] = useState(false)
  const shown = useRef(null)

  // Every page of a PDF is the same file: it is let go when another is opened, or with the window.
  const close = source?.close
  useEffect(() => () => close?.(), [close])

  const line = flat && ends ? far(...ends) : 0
  const long = typed ?? (flat?.mm ? Math.round(line * flat.mm) : null)
  const scale = flat && ends ? scaleOf([ends, long], down ? [down, typedDown] : []) : null
  const size = scale && [flat.canvas.width * scale[0], flat.canvas.height * scale[1]]
  const [across, deep] = size || []
  // The piece with points that are as deep as they are wide.
  const even = useMemo(() => {
    if (!across) return null
    const { canvas } = flat
    if (Math.abs(across / deep / (canvas.width / canvas.height) - 1) < 0.002) return { canvas, mm: across / canvas.width }
    const k = READ / Math.max(across, deep)
    const c = Object.assign(document.createElement('canvas'), { width: Math.round(across * k), height: Math.round(deep * k) })
    const g = c.getContext('2d', { willReadFrequently: true })
    g.imageSmoothingQuality = 'high'
    g.drawImage(canvas, 0, 0, c.width, c.height)
    return { canvas: c, mm: across / c.width }
  }, [flat, across, deep])
  const mm = even?.mm
  const wrong = size && (Math.max(...size) > WIDEST_DRAWING ? 'large' : Math.min(...size) < 1000 ? 'small' : null)

  function begin(canvas, known, slant = false) {
    setFlat({ canvas, mm: known })
    setDown(slant ? [[canvas.width / 2, canvas.height * 0.2], [canvas.width / 2, canvas.height * 0.8]] : null)
    setTypedDown(null)
    setEnds([[canvas.width * 0.15, canvas.height / 2], [canvas.width * 0.85, canvas.height / 2]])
    setTyped(null)
    setSaid(null)
    setStep('size')
  }
  // One that is kept already comes as it lies under the plan.
  useEffect(() => {
    if (!kept) return
    const img = new Image()
    img.src = kept.picture
    img.decode().then(() => {
      const k = Math.min(1, READ / Math.max(img.width, img.height))
      const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) })
      c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0, c.width, c.height)
      begin(c, kept.wide / c.width)
    }).catch(() => { setRefused('The drawing can\'t be opened. Choose the file again.'); setStep('file') })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function look(from, without = off) {
    const c = await from.draw(LOOKED, undefined, { off: without })
    setLooked(c)
    return c
  }
  const allOf = c => [[0, 0], [c.width, 0], [c.width, c.height], [0, c.height]]
  async function onFile(file) {
    if (!file) return
    setRefused(null)
    setOpening(true)
    try {
      const s = await openDrawing(file)
      const none = new Set()
      const c = await look(s, none)
      setOff(none); setSource(s); setPage(1); setStraight(true); setCorners(allOf(c)); setSaid(null); setStep('mark')
    } catch (e) { setRefused(e.message) } finally { setOpening(false) }
  }
  async function toPage(n) {
    setOpening(true)
    try { const s = await source.turnTo(n); const c = await look(s); setPage(n); setLooked(c); setCorners(allOf(c)); setSource(s) } catch { setRefused('That page can\'t be shown.') } finally { setOpening(false) }
  }
  function layer(name, on) { const next = new Set(off); if (on) next.delete(name); else next.add(name); setOff(next); look(source, next) }
  const marked = useMutation({
    mutationFn: () => pieceOf(source, looked, corners, straight, off, READ),
    // A DXF has real sizes in it: how large the piece is follows from how much of it was marked.
    onSuccess: c => begin(c, source.unit ? (corners[1][0] - corners[0][0]) / looked.width * source.size[0] * source.unit / c.width : null, !straight),
  })

  // The plan of what was read, at the size the drawing has now.
  const made = useMemo(() => {
    if (!said || !even) return null
    const draft = onto(scaleDraft(said.draft, [across / said.size[0], deep / said.size[1]]), inkOf(pointsIn(even.canvas), even.mm))
    const own = plan?.rooms.some(r => r.level === level)
    const beside = own ? level : plan && (nextTo(plan, level, -1) || nextTo(plan, level, 1))?.id
    const at = beside ? alignedTo(plan, beside, draft).map(Math.round) : [0, 0]
    const out = planFrom(draft, plan ? { base: plan, level, at } : {})
    return out && { ...out, draft, at, level: plan ? level : out.plan.levels[0].id }
  }, [said, even, across, deep, plan, level])
  useEffect(() => {
    if (step !== 'read' || !made || !shown.current) return
    const c = planOn(even.canvas, made.plan, made.level, mm, { at: made.at })
    Object.assign(shown.current, { width: c.width, height: c.height })
    shown.current.getContext('2d').drawImage(c, 0, 0)
  }, [step, made, even, mm])

  const asking = useRef(0)
  const ask = useMutation({
    mutationFn: async again => {
      const mine = ++asking.current
      const jpeg = async c => base64Of(await jpegOf(c, 0.88))
      const { canvas } = even
      const body = {
        picture: await jpeg(canvas), grid: await jpeg(gridOn(canvas)), width: canvas.width, height: canvas.height, mm: Math.round(mm * 10000) / 10000, says,
        ...(again ? { again: { draft: made.draft, change, drawn: await jpeg(planOn(canvas, made.plan, made.level, mm, { at: made.at, faint: 0.6 })) } } : {}),
      }
      const answer = await api.post('/ai/scene/plan', body)
      return mine === asking.current ? { ...answer, size } : null
    },
    onSuccess: answer => { if (answer) { setSaid(answer); setChange(''); setSure(false); setStep('read') } },
  })
  const give = useMutation({
    mutationFn: async what => {
      // Sharper than what was read, straight from the file while it is open.
      const canvas = source && straight ? await pieceOf(source, looked, corners, true, off, KEPT) : even.canvas
      const from = kept && !source ? kept : { picture: await keptOf(canvas) }
      return { what, drawing: { picture: from.picture, wide: Math.round(size[0]), deep: Math.round(size[1]) } }
    },
    onSuccess: ({ what, drawing }) => (what === 'plan' ? onPlan(made.plan, { ...drawing, x: made.at[0], y: made.at[1] }) : onTrace({ ...drawing, x: kept?.x ?? 0, y: kept?.y ?? 0 })),
  })
  const busy = opening || marked.isPending || ask.isPending || give.isPending
  const here = made?.plan.items.filter(i => i.level === made.level) || []
  const holes = here.filter(i => CUTS.has(i.kind)).length
  const rooms = made?.plan.rooms.filter(r => r.level === made.level).length || 0
  const count = (n, one, many) => n + ' ' + (n === 1 ? one : many)
  // By the sizes written on it, when they don't agree with the line that was measured.
  const other = said?.wide && size && Math.abs(said.wide - size[0]) / size[0] > 0.05 ? said.wide : null
  const holds = plan && (plan.rooms.some(r => r.level === level) || plan.items.some(i => i.level === level && !i.joins))

  const length = (value, set) => <NumberBox key={per} value={value == null ? null : Math.round(value / per * 1000) / 1000} decimals={per === 1 ? 0 : per === 10 ? 1 : 3} max={200000} onChange={v => set(v > 0 ? v * per : null)} />
  const choose = <Btn kind={step === 'file' ? 'main' : 'plain'} busy={opening && step === 'file'} disabled={busy} onClick={() => input.current.click()} data-testid="drawing-choose"><FileUp className="h-4 w-4" />{step === 'file' ? 'Choose a drawing' : 'Another drawing'}</Btn>
  const trace = kind => <Btn kind={kind} busy={give.isPending && give.variables === 'trace'} disabled={busy || !size || !!wrong} onClick={() => give.mutate('trace')} data-testid="drawing-trace">Trace it yourself</Btn>
  const footer = step === 'mark' ? <>
    <Btn kind="main" busy={marked.isPending} disabled={busy} onClick={() => marked.mutate()} data-testid="drawing-marked">Next: how large it is</Btn>{choose}
  </> : step === 'size' ? <>
    {pepper && <Btn kind="main" busy={ask.isPending} disabled={busy || !size || !!wrong} onClick={() => ask.mutate(false)} data-testid="drawing-ask">Let {ASSISTANT_NAME} draw it</Btn>}
    {!kept || !pepper ? trace(pepper ? 'next' : 'main') : null}
    {source ? <Btn disabled={busy} onClick={() => setStep('mark')}>Back</Btn> : choose}
  </> : step === 'read' && !sure ? <>
    <Btn kind="main" busy={give.isPending} disabled={busy || !made} onClick={() => (holds ? setSure(true) : give.mutate('plan'))} data-testid="drawing-take">Put it on the plan</Btn>
    <Btn disabled={busy} onClick={() => setStep('size')}>Back</Btn>
  </> : null

  return (
    <Modal wide title={step === 'read' ? 'What ' + ASSISTANT_NAME + ' read' : 'From a drawing'} onClose={onClose} dirty={!!source || !!said} saving={give.isPending} footer={footer} testid="drawing-window">
      {step === 'file' && <div className="space-y-3">
        <p className="text-sm">Use an architect&apos;s or a kitchen supplier&apos;s plan, a printout you photographed, or your own sketch, seen from above. It can be a photo, a picture, a PDF or a DXF file. A DWG has to be saved as a DXF or a PDF first.</p>
        <p className="text-sm">You need to know how long one line on it really is. The drawing is kept with this venue, for people who can change its floor plan.</p>
        {choose}
      </div>}
      {refused && <Note testid="drawing-refused">{refused}</Note>}

      {step === 'mark' && looked && <>
        <p className="text-sm">Drag the corners round the floor plan itself, one floor only. Leave the sizes written round it in, and the title and lists out.</p>
        {source.pages > 1 && (
          <div className="flex items-center gap-2" data-testid="drawing-pages">
            <IconBtn icon={ChevronLeft} label="The page before" disabled={busy || page < 2} onClick={() => toPage(page - 1)} />
            <p className="text-sm">Page {page} of {source.pages}</p>
            <IconBtn icon={ChevronRight} label="The next page" disabled={busy || page >= source.pages} onClick={() => toPage(page + 1)} />
          </div>
        )}
        {source.kind === 'picture' && <Field label="How it was photographed" group><Segmented label="How it was photographed" value={straight} disabled={busy} onChange={v => { setStraight(v); if (v) { const [xs, ys] = [0, 1].map(k => corners.map(c => c[k])); const [a, b, c, d] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; setCorners([[a, b], [c, b], [c, d], [a, d]]) } }} options={HOW} /></Field>}
        {!straight && <p className="text-sm">Put each corner on a corner of the building or of the sheet, so it can be laid flat.</p>}
        <Corners picture={looked} points={corners} onMove={setCorners} off={busy} square={straight} label="Your drawing" high={source.kind === 'picture' ? 42 : 48} />
        {source.layers.length > 1 && (
          <Section title="What to leave out" hint="The file has these layers. Take out what isn't walls, doors or equipment.">
            <div className="max-h-56 overflow-y-auto">{source.layers.map(l => <Check key={l.name} checked={!off.has(l.name)} onChange={on => layer(l.name, on)} label={l.name || 'No name'} disabled={busy} />)}</div>
          </Section>
        )}
        <ErrorNote error={marked.error} />
      </>}

      {step === 'size' && !flat && <p className="text-sm">Opening the drawing...</p>}
      {step === 'size' && flat && <>
        <p className="text-sm">{flat.mm ? (source?.said === false ? 'The file doesn\'t say in what it was measured, so check this: the line is this long, if we have it right.' : 'This is how large the drawing says it is. Move the line to check it, and type its length if it isn\'t right.')
          : 'Drag the two ends of the blue line along something you know the length of: the longest size written on the drawing, or a wall you measured.'}
          {down && ' A photo taken at a slant hides how deep things are, so put the green line along a length you know the other way.'}</p>
        <Corners picture={flat.canvas} points={down ? [...ends, ...down] : ends} lines onMove={p => { setEnds(p.slice(0, 2)); if (down) setDown(p.slice(2)) }} off={busy} label="The piece you marked" high={down ? 40 : 46} />
        <div className="flex flex-wrap items-end gap-3">
          <div data-testid="drawing-long"><Field label={down ? 'How long the blue line really is' : 'How long that line really is'}>{length(long, setTyped)}</Field></div>
          {down && <div data-testid="drawing-down"><Field label="How long the green line really is">{length(typedDown, setTypedDown)}</Field></div>}
          <Pick label="Measured in" value={per} onChange={v => setPer(Number(v))} options={PER} />
        </div>
        {size && !wrong && <p className="text-sm" data-testid="drawing-size">This piece is {metres(size[0])} m across and {metres(size[1])} m deep{down && !typedDown ? ', and how deep is a guess until you measure the green line' : ''}.</p>}
        {!size && long > 0 && typedDown > 0 && <Note>Those two lengths don&apos;t go together. Check both, and that the lines run different ways.</Note>}
        {wrong === 'large' && <Note>That makes it {metres(Math.max(...size))} metres across, and a floor can be {WIDEST_DRAWING / 1000}. Check the length, or go back and mark one floor only.</Note>}
        {wrong === 'small' && <Note>That makes it {metres(Math.min(...size))} metres. Check the length and what it is measured in.</Note>}
        {pepper ? <Field label={'Anything ' + ASSISTANT_NAME + ' should know'} hint="For example: only the ground floor, the counter is moving to the left wall."><input className={inputCls} value={says} maxLength={400} disabled={busy} onChange={e => setSays(e.target.value)} data-testid="drawing-says" /></Field>
          : <p className="text-sm">Your role can&apos;t use {ASSISTANT_NAME}, so trace it yourself: the drawing lies under the plan.</p>}
        {ask.isPending && <p className="text-sm" role="status">{ASSISTANT_NAME} is reading the drawing. This can take a few minutes, so keep this window open.</p>}
        {ask.error && !ask.isPending && <Note testid="drawing-failed">{failWords(ask.error)}</Note>}
      </>}

      {step === 'read' && !made && <Note>There is no room left of it at this size. Go back and check the length.</Note>}
      {step === 'read' && made && <>
        <p className="text-sm" data-testid="drawing-count">{count(rooms, 'room', 'rooms')}, {count(holes, 'door or window', 'doors and windows')} and {count(here.length - holes, 'thing', 'things')}, drawn over your drawing. Check the walls first: the rest is quick to move after.</p>
        <canvas ref={shown} className="block w-full rounded-lg border" role="img" aria-label={'What ' + ASSISTANT_NAME + ' read, over your drawing'} data-testid="drawing-shown" />
        {other && (
          <Note testid="drawing-other">
            <p>By the sizes written on it this piece is {metres(other)} m across. By the line you measured it is {metres(size[0])} m.</p>
            <div className="pt-2"><Btn className="text-foreground" disabled={busy} onClick={() => { setTyped(long * other / size[0]); if (typedDown) setTypedDown(typedDown * other / size[0]) }}>Use {metres(other)} m</Btn></div>
          </Note>
        )}
        {(made.left.length > 0 || said.missing) && (
          <div className="text-sm space-y-1" data-testid="drawing-left">
            {made.left.length > 0 && <p>Not placed: {made.left.join(', ')}.</p>}
            {said.missing && <p>{ASSISTANT_NAME} wasn&apos;t sure of: {said.missing}</p>}
          </div>
        )}
        {sure ? (
          <Ask title="Put this in place of what is on this level?" text="Its rooms, walls and things go. Stairs and lifts stay. Undo brings it back." yes="Yes, put it on the plan" onYes={() => give.mutate('plan')} onNo={() => setSure(false)} busy={give.isPending} testid="drawing-sure" />
        ) : (
          <div className="flex flex-wrap items-end gap-3">
            <Field label="What should be different" className="flex-1 min-w-[14rem]"><input className={inputCls} value={change} maxLength={400} disabled={busy} onChange={e => setChange(e.target.value)} data-testid="drawing-change" /></Field>
            <Btn busy={ask.isPending} disabled={busy} onClick={() => ask.mutate(true)} data-testid="drawing-again">Draw it again</Btn>
          </div>
        )}
        {ask.isPending && <p className="text-sm" role="status">{ASSISTANT_NAME} is reading the drawing again. This can take a few minutes, so keep this window open.</p>}
        {ask.error && !ask.isPending && <Note testid="drawing-failed">{failWords(ask.error)}</Note>}
      </>}
      <ErrorNote error={give.error} />
      <input ref={input} type="file" accept="image/*,.pdf,application/pdf,.dxf,.dwg" className="hidden" onChange={e => { onFile(e.target.files[0]); e.target.value = '' }} data-testid="drawing-file" />
    </Modal>
  )
}

/** The drawing under this level, in the column beside the plan. */
export function DrawingCard({ shown, onShown, moving, onMoving, onRead, onAnother, onRemove }) {
  const pepper = usePermission('ai_assistant').canView
  return (
    <Section title="The drawing under this level" testid="designer-drawing-card" actions={<Switch checked={shown} onChange={onShown} label="Show the drawing" testid="drawing-show" />}>
      <p className="text-sm">{shown ? 'Seen on the plan here, never in the live restaurant.' : 'Hidden. Switch it on to trace it.'}</p>
      <div className="flex flex-wrap gap-2">
        <Btn disabled={!shown} onClick={() => onMoving(!moving)} data-testid="drawing-move">{moving ? 'Done moving' : 'Move it'}</Btn>
        {pepper && <Btn onClick={onRead} data-testid="drawing-read">Let {ASSISTANT_NAME} draw it</Btn>}
        <Btn onClick={onAnother}>Another drawing</Btn>
        <ConfirmDelete text="Take it away" label="Take the drawing away" confirmLabel="Yes, take it away" onConfirm={onRemove} />
      </div>
    </Section>
  )
}
