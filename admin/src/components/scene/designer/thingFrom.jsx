// A thing of the group's own from pictures of it and its maker's PDF, in the store
// designer (docs/RESTAURANT_SCENE.md 21). Pepper says what is shown and reads the
// sizes written there (POST /api/ai/scene/thing/look), builds it from simple shapes
// (POST /api/ai/scene/thing), then looks at a sheet of what it built (sheetOf()) beside
// the pictures and puts it right, a few times at most (shared/scene/making.js). Files
// stay in this browser but for the pictures chosen, which are sent and not kept.

import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Camera, X } from 'lucide-react'
import { FileDropArea } from '@/components/FileDropArea'
import { STOPPED_WORDS, failWords } from '@/components/ai/PepperAssist'
import { Btn, Check, ErrorNote, Field, IconBtn, Modal, Note, Segmented, inputCls } from '@/components/kit'
import { useApi } from '@/lib/api'
import { isPdfFile, pickFiles } from '@/lib/fileDrop'
import { cn } from '@/lib/utils'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { MAX_LOOKED, MAX_PICTURES, PAGE_WORDS, ROUNDS, improve } from '@shared/scene/making.js'
import { OWN_NAME, ownThing } from '@shared/scene/own.js'
import { GROUPS } from '@shared/scene/things.js'
import { sheetOf } from '../three/portrait.js'
import { openDrawing } from './drawingFile.js'
import { FromMedia } from './fromMedia'
import { Cm, PLACES, Turning, alone, keepOnList } from './ownThings'
import { base64Of, jpegOf } from './photoFile'

const [SEEN, MANY, THUMB] = [1568, 1120, 320] // long sides, in points: as sent, with more than three, in the list
const HEAVIEST = 1500 * 1024 // of one as sent, in base64
const MOST_FILES = 20
const SIDES = [['wide', 'Width, cm'], ['deep', 'Depth, cm'], ['high', 'Height, cm']]
const NONE = { wide: undefined, deep: undefined, high: undefined }

/** What Pepper found closest, in the size and colours of the one in the photo. */
function closestThing(c) {
  const t = c && GROUPS.flatMap(g => g.things).find(x => x.key === c.key)
  return t ? { ...t, size: c.size, z: c.z, options: { ...t.options, ...(c.look ? { look: c.look } : {}) } } : null
}

const urlOf = canvas => canvas.toDataURL('image/jpeg', 0.8)
const dataOf = url => url.split(',')[1]
/** A picture or a page as it is sent. */
async function sent(item, long) {
  const canvas = await item.source.draw(long)
  let picture
  for (const how of [0.86, 0.7, 0.5]) { picture = await base64Of(await jpegOf(canvas, how)); if (picture.length <= HEAVIEST) break }
  return { picture, page: item.page != null, words: item.page != null ? (await item.source.words(item.page).catch(() => '')).slice(0, PAGE_WORDS) : '' }
}
const sendAll = async items => { const out = []; for (const i of items) out.push(await sent(i, items.length > 3 ? MANY : SEEN)); return out }

/** The pictures and pages brought here, onChange(true) when some come or go and () when only the ticks change: each { id, name, url, source, page }; `ticked` ids are what it is built from. */
function usePictures(onChange) {
  const [items, setItems] = useState([])
  const [ticked, setTicked] = useState([])
  const [pdfs, setPdfs] = useState([]) // { id, name, source, pages, seen }
  const [refused, setRefused] = useState(null)
  const [opening, setOpening] = useState(false)
  const next = useRef(1)
  const open = useRef([])
  useEffect(() => () => open.current.forEach(s => s.close?.()), [])

  async function pagesOf(pdf, from) {
    const out = []
    for (let n = from + 1; n <= Math.min(pdf.pages, from + MAX_LOOKED); n += 1) {
      const source = await pdf.source.turnTo(n)
      out.push({ id: next.current++, of: pdf.id, page: n, name: 'Page ' + n + ' of ' + pdf.name, source, url: urlOf(await source.draw(THUMB)) })
    }
    return out
  }
  const work = async job => {
    setRefused(null)
    setOpening(true)
    try { await job() } catch (e) { setRefused(e?.message || 'That file can\'t be opened.') } finally { setOpening(false) }
  }
  const add = files => work(async () => {
    let bad = null
    const [came, tick] = [[], []]
    for (const file of pickFiles(files, ['image', 'pdf']).slice(0, MOST_FILES)) {
      try {
        const source = await openDrawing(file)
        if (isPdfFile(file)) {
          open.current.push(source)
          const pdf = { id: next.current++, name: file.name, source, pages: source.pages }
          const pages = await pagesOf(pdf, 0)
          came.push(...pages)
          if (pages.length === 1) tick.push(pages[0].id)
          setPdfs(all => [...all, { ...pdf, seen: pages.length }])
        } else {
          if (Math.min(...source.size) < 64) throw new Error('That picture is too small. Take one closer to the thing.')
          const id = next.current++
          came.push({ id, name: file.name, source, url: urlOf(await source.draw(THUMB)) })
          tick.push(id)
        }
      } catch (e) { bad = e }
    }
    setItems(all => [...all, ...came])
    setTicked(all => [...all, ...tick].slice(0, MAX_PICTURES))
    if (came.length) onChange(true)
    if (bad) throw bad
  })
  const more = pdf => work(async () => {
    const pages = await pagesOf(pdf, pdf.seen)
    // After the pages of the same file that are there.
    setItems(all => { const at = all.findLastIndex(i => i.of === pdf.id) + 1; return at ? [...all.slice(0, at), ...pages, ...all.slice(at)] : [...all, ...pages] })
    setPdfs(all => all.map(p => (p.id === pdf.id ? { ...p, seen: p.seen + pages.length } : p)))
  })
  const tick = ids => { setTicked(ids.slice(0, MAX_PICTURES)); onChange() }
  const drop = id => {
    const item = items.find(i => i.id === id)
    const gone = i => (item.of ? i.of === item.of : i.id === id) // a PDF goes whole
    setPdfs(all => all.filter(p => p.id !== item.of))
    setTicked(all => all.filter(t => !items.some(i => i.id === t && gone(i))))
    setItems(all => all.filter(i => !gone(i)))
    onChange(true)
  }
  return { items, ticked, pdfs, refused, setRefused, opening, add, more, tick, drop, chosen: ticked.map(id => items.find(i => i.id === id)).filter(Boolean) }
}

/** The pictures to tick, a PDF's pages among them. */
function Pictures({ pictures, off }) {
  const { items, ticked, pdfs, tick, drop, more } = pictures
  const full = ticked.length >= MAX_PICTURES
  return (
    <div className="space-y-3" data-testid="own-pictures">
      <ul className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(9rem,1fr))]">
        {items.map(i => (
          <li key={i.id} className="space-y-1 rounded-lg border p-2">
            <img src={i.url} alt={i.name} className="h-32 w-full rounded-md bg-white object-contain" />
            <div className="flex items-center justify-between">
              <Check checked={ticked.includes(i.id)} disabled={off || (full && !ticked.includes(i.id))} label={i.of ? 'Page ' + i.page : 'Use it'} testid="own-tick"
                onChange={v => tick(v ? [...ticked, i.id] : ticked.filter(t => t !== i.id))} />
              {(!i.of || i.page === 1) && <IconBtn icon={X} label={i.of ? 'Take this PDF away' : 'Take this picture away'} disabled={off} onClick={() => drop(i.id)} />}
            </div>
          </li>
        ))}
      </ul>
      {pdfs.filter(p => p.seen < p.pages).map(p => <Btn key={p.id} disabled={off} onClick={() => more(p)} data-testid="own-more">Show more pages ({p.seen} of {p.pages} shown)</Btn>)}
      {full && <p className="text-sm">{MAX_PICTURES} is the most it is built from. Untick one to use another.</p>}
    </div>
  )
}

const inCm = v => Math.round(v) / 10
const sizesOf = f => SIDES.filter(([k]) => f[k]).map(([k, label]) => label.split(',')[0].toLowerCase() + ' ' + inCm(f[k])).join(', ')

/** onAdd(thing) puts it on the plan. `brand`: the group's colours. `limited`: this person has
 *  certain venues only, so it goes on the plan and not on the group's list. */
export function ThingFrom({ brand, limited, onAdd, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const input = useRef(null)
  const portrait = useRef(null)
  const run = useRef(0) // the go whose answers still count
  const kept = useRef(null) // the pictures as sent: the same to the letter each time, so they are read again for little
  const [what, setWhat] = useState('')
  const [on, setOn] = useState('floor')
  const [typed, setTyped] = useState(NONE) // millimetres; null: left out on purpose
  const [read, setRead] = useState(null)   // { found, at }: what was read off the pictures
  const [builds, setBuilds] = useState([]) // what came of each go, the last one last: a change can be taken back
  const [work, setWork] = useState(null)   // { doing, round, shown, fixed }
  const [failed, setFailed] = useState(null)
  const [show, setShow] = useState('built')
  const [name, setName] = useState(null)
  const [change, setChange] = useState('')
  const [big, setBig] = useState(null)
  const pictures = usePictures(files => { kept.current = null; if (files) setRead(null); setFailed(null) })
  const { items, chosen } = pictures
  const it = read?.found[read.at]
  const size = Object.fromEntries(SIDES.map(([k]) => [k, typed[k] !== undefined ? typed[k] : it?.[k] ?? null]))
  const now = work ? work.shown : builds.at(-1)
  const closest = closestThing(now?.closest)
  const which = now && (!now.thing || (show === 'closest' && closest)) ? 'closest' : 'built'
  const thing = !now ? null : which === 'closest' ? closest : now.thing
  const sized = size.wide || size.deep || size.high

  const pages = items.filter(i => i.of)
  // Pages somebody ticked are the ones to read; with none ticked, the last ones shown.
  const toRead = chosen.some(i => i.of) || !pages.length ? chosen : [...chosen, ...pages.slice(-(MAX_LOOKED - chosen.length))]
  const look = useMutation({
    mutationFn: async () => { const mine = run.current; const said = await api.post('/ai/scene/thing/look', { pictures: await sendAll(toRead), what: what.trim() }); return mine === run.current ? { ...said, from: toRead.map(i => i.id) } : null },
    onSuccess: said => { if (said) { setRead({ ...said, at: null }); if (said.found.length === 1) take(said, 0) } },
  })
  function take(said, at) {
    const f = said.found[at]
    if (read?.at != null && read.at !== at) setTyped(NONE) // those were another thing's
    const mine = f.pictures.map(n => said.from[n])
    pictures.tick([...new Set([...mine, ...chosen.filter(i => !i.of).map(i => i.id)])])
    setRead({ ...said, at })
    setWhat(w => (w.trim() && said.found.length === 1 ? w : f.name))
  }

  const known = { what: what.trim(), on, ...size }
  async function make(more) {
    const mine = run.current += 1
    const there = () => mine === run.current
    const before = builds.at(-1)
    const asked = before?.asked || []
    setFailed(null)
    setWork({ doing: more ? 'changing' : 'building', shown: before || null, fixed: [] })
    try {
      kept.current ||= await sendAll(chosen)
      const ask = extra => api.post('/ai/scene/thing', { pictures: kept.current, ...known, ...extra })
      const drawn = async t => dataOf(await sheetOf(alone(t), t.on, brand))
      const first = await ask(more ? { asked: asked.slice(-6), again: { made: before.thing.options.made, change: more, drawn: await drawn(before.thing).catch(() => null) } } : {})
      if (!there()) return
      const all = more ? [...asked, more].slice(-6) : asked
      setChange('')
      setShow('built')
      setName(n => n ?? first.name)
      let [best, error] = [first, null]
      if (first.thing) {
        const part = v => ({ made: v.it.thing.options.made, drawn: v.drawn })
        ;({ best, error } = await improve({
          first, rounds: more ? ROUNDS.asked : ROUNDS.built, stopped: () => !there(), draw: v => drawn(v.thing),
          tell: t => there() && setWork(w => ({ doing: t.doing === 'fixed' ? 'looking' : t.doing, round: t.round, rounds: more ? ROUNDS.asked : ROUNDS.built, shown: { ...t.shown, asked: all }, fixed: [...(w?.fixed || []), ...t.wrong] })),
          ask: async ({ now: a, before: b, last }) => { const said = await ask({ asked: all, check: { now: part(a), before: b && part(b), last } }); return { ...said, next: said.thing && { name: said.name, thing: said.thing, closest: said.closest || first.closest, differs: said.differs } } },
        }))
      }
      if (!there()) return
      setBuilds(list => [...list, { ...best, asked: all }].slice(-6))
      if (error) setFailed(ASSISTANT_NAME + ' couldn\'t look at it again, so this is how far it got. ' + failWords(error))
    } catch (e) { if (there()) setFailed(failWords(e)) }
    if (there()) setWork(null)
  }
  /** What is shown stays, once there is one of this go. */
  function stop() {
    run.current += 1
    if (work.round) setBuilds(list => [...list, work.shown].slice(-6))
    else setFailed(STOPPED_WORDS)
    setWork(null)
  }
  useEffect(() => () => { run.current += 1 }, [])

  const add = useMutation({
    mutationFn: async () => {
      if (which === 'closest') return thing
      const called = (name || now.name).trim().slice(0, OWN_NAME)
      if (limited) return { ...thing, name: called }
      return ownThing(await keepOnList({ api, qc, name: called, thing, portrait: portrait.current }))
    },
    onSuccess: t => { onAdd(t); onClose() },
  })
  const busy = !!work || look.isPending || add.isPending || pictures.opening
  const over = () => { setBuilds([]); setName(null); setFailed(null) }
  const seen = chosen.find(i => i.id === big) || chosen[0]
  const readFirst = pages.length > 0 && !read && !sized
  return (
    <Modal wide title="A thing from pictures or a PDF" onClose={onClose} dirty={items.length > 0} saving={add.isPending} testid="own-window">
      <FileDropArea onFiles={pictures.add} onRefused={pictures.setRefused} kinds={['image', 'pdf']} label="Drop to use these" disabled={busy || !!now} className="space-y-4">
        {!items.length && (
          <div className="space-y-2 text-sm">
            <p>Add photos of the thing alone, from the front, a side and a little above, or its maker&apos;s PDF with drawings and sizes. {ASSISTANT_NAME} builds it from simple shapes, looks at what it built and puts it right.</p>
            <p>That goes well for boxy things such as fridges, counters, shelves, ovens and tables. Soft or uneven ones, such as a padded armchair or a plant, come out plain: look in the list first, or add a 3D model.</p>
          </div>
        )}
        {items.length > 0 && !now && <Pictures pictures={pictures} off={busy} />}
        {now && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              {seen && <img src={seen.url} alt={seen.name} className="h-72 w-full rounded-lg border bg-white object-contain" data-testid="own-seen" />}
              {chosen.length > 1 && <Segmented label="Picture to look at" value={seen.id} onChange={setBig} options={chosen.map((i, n) => ({ value: i.id, label: i.of ? 'Page ' + i.page : 'Picture ' + (n + 1) }))} />}
            </div>
            {thing && <Turning thing={thing} brand={brand} hold={portrait} />}
          </div>
        )}
        {pictures.refused && <Note>{pictures.refused}</Note>}
        {!now && (
          <div className="flex flex-wrap gap-2">
            <Btn disabled={busy} busy={pictures.opening} onClick={() => input.current.click()} data-testid="own-choose"><Camera className="h-4 w-4" />{items.length ? 'Add more' : 'Add photos or a PDF'}</Btn>
            <FromMedia onFiles={pictures.add} onRefused={pictures.setRefused} disabled={busy} testid="own-media" />
          </div>
        )}
        <input ref={input} type="file" accept="image/*,application/pdf,.pdf" multiple className="hidden" onChange={e => { pictures.add([...e.target.files]); e.target.value = '' }} data-testid="own-file" />
      </FileDropArea>
      {items.length > 0 && !now && (
        <div className="space-y-4">
          <Field label="What is it?" hint={'Such as tall fridge or menu holder. Say which one when there are several things in the pictures.'}><input value={what} maxLength={120} disabled={busy} onChange={e => setWhat(e.target.value)} className={inputCls} data-testid="own-what" /></Field>
          {read && !read.found.length && <Note>{ASSISTANT_NAME} found nothing it could build there. Try other pages or pictures.</Note>}
          {read?.found.length > 1 && (
            <Field label="Which one?" hint="One at a time. Open this window again for the next." group>
              <div className="flex flex-col gap-2" role="group" aria-label="Which one?" data-testid="own-found">
                {read.found.map((f, i) => <Btn key={i} disabled={busy} aria-pressed={read.at === i} onClick={() => take(read, i)} className={cn('h-auto min-h-12 justify-start py-2 text-left', read.at === i && 'border-foreground ring-1 ring-foreground')}><span>{f.name}{sizesOf(f) && <span className="block text-[13px] font-normal">{sizesOf(f)} cm</span>}</span></Btn>)}
              </div>
            </Field>
          )}
          <div>
            <div className="grid grid-cols-3 gap-2">
              {SIDES.map(([k, label]) => <Cm key={k} label={label} value={size[k]} onChange={v => setTyped(s => ({ ...s, [k]: v }))} testid={'own-' + k} />)}
            </div>
            <p className="mt-2 text-sm" data-testid="own-sizes">{it && sizesOf(it) ? <>Read from the pictures{it.says && <>: <strong>{it.says}</strong></>}. Check them; what you type counts.</>
              : it ? 'No sizes are written there. Type at least one of them.' : sized ? 'What you leave out is judged from the pictures.' : 'Type at least one of them' + (toRead.length ? ', or have ' + ASSISTANT_NAME + ' read them where they are written.' : '.')}</p>
          </div>
          <Field label="Where it goes" group><Segmented label="Where it goes" value={on} onChange={setOn} options={PLACES} disabled={busy} testid="own-on" /></Field>
          {look.error && !look.isPending && <Note>{failWords(look.error)}</Note>}
          <div className="flex flex-wrap gap-2">
            {!read?.found.length && <Btn kind={readFirst ? 'main' : 'plain'} disabled={busy || !toRead.length} busy={look.isPending} onClick={() => look.mutate()} data-testid="own-look">{pages.length ? 'Find it and read its sizes' : 'Read its sizes'}</Btn>}
            {!readFirst && <Btn kind="main" disabled={busy || !sized || !chosen.length || (read?.found.length > 1 && read.at == null)} onClick={() => make()} data-testid="own-build">Build it</Btn>}
          </div>
          {!chosen.length && sized && <p className="text-sm">Tick at least one picture or page to build it from.</p>}
        </div>
      )}
      {look.isPending && <p className="text-sm" role="status">{ASSISTANT_NAME} is reading {toRead.length === 1 ? 'it' : 'the ' + toRead.length + ' pictures'}. That can take a minute.</p>}
      {work && (
        <div className="space-y-2 rounded-lg border p-3" data-testid="own-work">
          <p className="text-sm font-medium" role="status">{{
            building: ASSISTANT_NAME + ' is building it. That can take two minutes.', changing: ASSISTANT_NAME + ' is changing it. That can take two minutes.',
            looking: 'Look ' + work.round + ' of ' + work.rounds + ': ' + ASSISTANT_NAME + ' holds it against your pictures from four sides. Each look can take a minute or two.',
            comparing: ASSISTANT_NAME + ' is choosing the better of the last two.',
          }[work.doing]}</p>
          {work.fixed.length > 0 && <div className="text-sm"><p>Put right so far:</p><ul className="list-disc pl-5">{work.fixed.map((f, i) => <li key={i}>{f}</li>)}</ul></div>}
          <Btn onClick={stop} data-testid="own-stop">{work.round ? 'Stop and keep this one' : 'Stop'}</Btn>
        </div>
      )}
      {failed && !work && <Note testid="own-failed">{failed}</Note>}
      {now && thing && !work && (
        <div className="space-y-4" data-testid="own-result">
          {now.thing && closest && <Segmented label="Which one" value={which} onChange={setShow} disabled={busy} testid="own-which" options={[{ value: 'built', label: 'Built from your pictures' }, { value: 'closest', label: 'Closest in the list' }]} />}
          {which === 'closest' ? <p className="text-sm">{!now.thing && 'It couldn\'t be built from the pictures. '}{closest.name} from the list, in the size{now.closest.look ? ' and colours' : ''} of yours{closest.file ? ', as near as its shape allows' : ''}.</p> : <>
            {now.differs && <p className="text-sm">Different from your pictures: {now.differs}</p>}
            <Field label="Name"><input value={name ?? ''} maxLength={OWN_NAME} disabled={busy} onChange={e => setName(e.target.value)} className={inputCls} data-testid="own-name" /></Field>
            <Field label="What should be different?" hint={'Say what is wrong and ' + ASSISTANT_NAME + ' changes it. Colours are easier to change once it is on the plan.'}>
              <textarea value={change} maxLength={400} rows={2} disabled={busy} onChange={e => setChange(e.target.value)} placeholder="The legs are thinner, and there are three shelves" className={inputCls + ' h-auto py-2'} data-testid="own-change" />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Btn disabled={busy || !change.trim()} onClick={() => make(change.trim())} data-testid="own-again">Change it</Btn>
              {builds.length > 1 && <Btn disabled={busy} onClick={() => setBuilds(all => all.slice(0, -1))} data-testid="own-before">Back to the one before</Btn>}
              <Btn disabled={busy} onClick={over} data-testid="own-over">Other pictures or sizes</Btn>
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
