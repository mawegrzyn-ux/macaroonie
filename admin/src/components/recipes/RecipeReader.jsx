// src/components/recipes/RecipeReader.jsx
//
// Read recipes in (inventory phase 3, docs/INVENTORY.md 5.6): the Recipes
// page's "Read recipes" (Recipes manage), loaded on its own (React.lazy).
// Three steps, said at the top (Steps):
//   1. Give Pepper your recipes: photos of recipe cards (taken with the phone's camera
//      in the office app or a browser), PDFs, a spreadsheet (Excel or CSV),
//      or text pasted in. One file can hold several recipes.
//      Pepper reads them (POST /api/ai/recipes/read, up to a minute or two).
//   2. Check what it read: each recipe with its lines, each line's match
//      (matched, suggested, not found) with the words read. The person
//      accepts a suggestion or picks an item or prep recipe, adds a missing
//      item to the inventory in place (Supplier orders setup manage), leaves a line
//      out, unticks a recipe, and adds the drafts (POST /api/recipes/drafts).
//      Nothing is guessed: a line not matched goes into the recipe's notes in
//      the words read. Drafts Pepper read are costed as partly costed ("not
//      checked yet") until someone makes them live.
//   3. Added: the drafts, each a tap from its page to be checked.
//
//   <RecipeReader onClose={() => ...} onOpen={id => ...} />

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Camera, ChefHat, ChevronDown, ChevronLeft, ChevronRight, FileText, Package, Plus, Search, Sparkles, Upload, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { useLeaveQuestion, useUnsavedWork } from '@/components/layout/leaveGuard'
import { prepareFile, sizeText } from '@/components/ai/attachments'
import { Ask, Btn, Check, Chip, EmptyPage, ErrorNote, Field, IconBtn, Note, Pick, Segmented, errorText, inputCls } from '@/components/kit'
import { answersNow } from '@/components/kit/rules'
import { NumInput } from '@/components/purchasing/shared'
import { Fold, Frame, Waiting, rowCls, unitLabel, usePickers } from './shared'
import { addSays, linesRead, readSentence } from './recipeWords'
import { UNITS } from '@shared/procurement.js'
import { YIELD_UNITS, unitChoices, recipeUnitChoices, readLineKept } from '@shared/costing.js'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { photoCapture } from '../../lib/officeApp'

const IS_TOUCH = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0
const ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,image/heic,application/pdf,.pdf,.xlsx,.xls,.csv,.tsv,.txt,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const MAX_FILES = 10
const MAX_TEXT = 60000
let seq = 1
const key = () => 'r' + seq++

const okFile = f => /^image\//.test(f.type) || f.type === 'application/pdf' || /\.(pdf|xlsx|xls|csv|tsv|txt|docx)$/i.test(f.name)

function readBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).slice(String(r.result).indexOf(',') + 1))
    r.onerror = () => reject(new Error(file.name + ' couldn\'t be read here.'))
    r.readAsDataURL(file)
  })
}

function useElapsed(on) {
  const [s, setS] = useState(0)
  useEffect(() => {
    if (!on) { setS(0); return undefined }
    const t0 = Date.now()
    const id = setInterval(() => setS(Math.round((Date.now() - t0) / 1000)), 1000)
    return () => clearInterval(id)
  }, [on])
  return s
}

/** The standard unit an item kept in this unit's kind is kept in (a new item's "counted in"). */
const baseFor = unit => (UNITS[unit]?.kind === 'mass' ? 'g' : UNITS[unit]?.kind === 'volume' ? 'ml' : 'each')

/** The reading as the review holds it: keys, a tick per recipe, a state per line. */
function toDraft(read) {
  const keys = read.recipes.map(() => key())
  return read.recipes.map((r, i) => ({
    ...r, key: keys[i], keep: true, open: true,
    lines: r.lines.map(l => ({
      ...l, key: key(), out: false,
      // A recipe of this reading is named by its key, so unticking it can be seen.
      match: l.match.kind === 'new' ? { ...l.match, new_key: keys[l.match.new_idx] } : l.match,
    })),
  }))
}

/** A line is saved as a line only when it is matched (or picked) and has a quantity: readLineKept(), as Pepper's card. */
const lineReady = (l, draft) => readLineKept(l, l.match.kind === 'new' ? draft.find(r => r.key === l.match.new_key && r.keep) ?? null : null)

/** POST /recipes/drafts's body from the review. */
export function draftsBody(draft) {
  return {
    source: 'reader',
    recipes: draft.filter(r => r.keep && r.name.trim()).map(r => ({
      key: r.key, name: r.name.trim(), kind: r.kind, category: r.category || null, code: r.code || null,
      portions: r.kind === 'dish' ? (Number(r.portions) > 0 ? Number(r.portions) : 1) : null,
      yield_qty: r.kind === 'prep' && Number(r.yield_qty) > 0 && r.yield_unit ? Number(r.yield_qty) : null,
      yield_unit: r.kind === 'prep' && Number(r.yield_qty) > 0 && r.yield_unit ? r.yield_unit : null,
      loss_pct: r.kind === 'prep' ? Number(r.loss_pct || 0) : 0,
      method: r.method || null, notes: r.notes || null,
      lines: r.lines.filter(l => lineReady(l, draft)).map(l => ({
        ...(l.match.kind === 'item' ? { item_id: l.match.item_id } : l.match.kind === 'recipe' ? { sub_recipe_id: l.match.sub_recipe_id } : { new_key: l.match.new_key }),
        qty: Number(l.qty), unit: String(l.unit || 'each').trim() || 'each', note: l.note || null,
      })),
      left_out: r.lines.filter(l => !lineReady(l, draft)).map(l => l.words),
    })),
  }
}

export default function RecipeReader({ onClose, onOpen }) {
  const api = useApi()
  const qc = useQueryClient()
  const leave = useLeaveQuestion()
  const { data: ai, isLoading: asking } = useQuery({ queryKey: ['ai-status'], queryFn: () => api.get('/ai/status'), staleTime: 60_000 })
  const { data: pickers } = usePickers()
  const setup = usePermission('purchasing_setup')
  const [files, setFiles] = useState([])
  const [text, setText] = useState('')
  const [hint, setHint] = useState('')
  const [reading, setReading] = useState(false)
  const [error, setError] = useState(null)
  const [read, setRead] = useState(null)       // { notes, counts, items_listed, items_total, preps_listed, preps_total }
  const [draft, setDraft] = useState(null)
  const [saving, setSaving] = useState(false)
  const [made, setMade] = useState(null)
  const [over, setOver] = useState(false)
  // Leaving the check asks first ('close': back to Recipes, 'again': read something else): a reading is paid for and takes minutes.
  const [leaving, setLeaving] = useState(null)
  const fileRef = useRef(null)
  const camRef = useRef(null)
  const elapsed = useElapsed(reading)
  const canAi = !!ai?.can_chat
  // The menu, the search and a closed tab ask too.
  useUnsavedWork(!made && (!!draft || reading || files.length > 0 || !!text.trim()))

  useEffect(() => () => files.forEach(f => f.preview && URL.revokeObjectURL(f.preview)), []) // eslint-disable-line react-hooks/exhaustive-deps

  async function add(list) {
    setError(null)
    const room = MAX_FILES - files.length
    if (room <= 0) { setError('Up to ' + MAX_FILES + ' files at a time.'); return }
    const next = []
    for (const f of [...list].slice(0, room)) {
      if (!okFile(f)) { setError(f.name + ' isn\'t a photo, a PDF, a Word file or a spreadsheet.'); continue }
      const ready = /^image\//.test(f.type) ? await prepareFile(f) : f
      next.push({ key: key(), file: ready, preview: /^image\//.test(ready.type) ? URL.createObjectURL(ready) : null })
    }
    setFiles(fs => [...fs, ...next])
  }

  async function doRead() {
    setReading(true)
    setError(null)
    try {
      const payload = []
      for (const f of files) payload.push({ name: f.file.name, data: await readBase64(f.file) })
      const res = await api.post('/ai/recipes/read', { files: payload, text: text.trim(), hint: hint.trim() })
      if (!Array.isArray(res?.recipes)) throw new Error(ASSISTANT_NAME + '\'s answer didn\'t arrive. Try again.')
      setRead({ notes: res.notes, counts: res.counts, items_listed: res.items_listed, items_total: res.items_total, preps_listed: res.preps_listed, preps_total: res.preps_total })
      setDraft(toDraft(res))
      setLeaving(null)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setReading(false)
    }
  }

  const setRecipe = (rk, patch) => setDraft(d => d.map(r => (r.key === rk ? { ...r, ...patch } : r)))
  const setLine = (rk, lk, patch) => setDraft(d => d.map(r => (r.key === rk ? { ...r, lines: r.lines.map(l => (l.key === lk ? { ...l, ...patch } : l)) } : r)))
  // An item added to the inventory here: every line not matched with the same words takes it too.
  const takeNewItem = (item, what) => setDraft(d => d.map(r => ({
    ...r,
    lines: r.lines.map(l => (l.match.state !== 'matched' && l.what.trim().toLowerCase() === what.trim().toLowerCase()
      ? { ...l, match: { state: 'matched', kind: 'item', item_id: item.id, name: item.name, how: 'added' }, unit_problem: null }
      : l)),
  })))

  // A tap here moves what is under the finger (a line taken in, one left out): the second of a double tap does nothing.
  const tappedAt = useRef(0)
  const tap = fn => () => {
    if (!answersNow(tappedAt.current, Date.now())) return
    tappedAt.current = Date.now()
    fn()
  }

  const summary = useMemo(() => {
    if (!draft) return null
    const kept = draft.filter(r => r.keep)
    const lines = kept.flatMap(r => r.lines)
    return {
      recipes: kept.length,
      ready: lines.filter(l => lineReady(l, draft)).length,
      out: lines.filter(l => !lineReady(l, draft)).length,
      unnamed: kept.some(r => !r.name.trim()),
    }
  }, [draft])

  async function save() {
    setSaving(true)
    setError(null)
    try {
      const res = await api.post('/recipes/drafts', draftsBody(draft))
      qc.invalidateQueries({ queryKey: ['recipes'] })
      qc.invalidateQueries({ queryKey: ['recipe-pickers'] })
      qc.invalidateQueries({ queryKey: ['recipe-coverage'] })
      setMade(res.made)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setSaving(false)
    }
  }

  const readAgain = () => { setDraft(null); setRead(null); setError(null); setLeaving(null) }
  const back = onClick => <Btn onClick={onClick} disabled={saving} data-testid="reader-back"><ChevronLeft className="w-4 h-4" /> All recipes</Btn>
  const wrong = error && <div data-testid="reader-error"><ErrorNote error={error} /></div>

  if (asking) return <Frame title="Read recipes" tools={back(onClose)}><Waiting /></Frame>
  if (ai && !canAi) {
    return (
      <Frame title="Read recipes" says="Recipes you already have, read in from photos or a file." tools={back(onClose)}>
        <EmptyPage icon={Sparkles} title={ASSISTANT_NAME + ' can\'t read recipes for you yet'} testid="reader-no-ai"
          text={(ai.configured === false ? ASSISTANT_NAME + ' isn\'t set up on this server.' : !ai.enabled ? ASSISTANT_NAME + ' is switched off for your group. It is switched on under Pepper, Settings.' : ASSISTANT_NAME + ' isn\'t in your role. Ask an owner or admin.')
            + ' You can still type recipes in with New recipe.'} />
      </Frame>
    )
  }

  if (made) {
    return (
      <Frame key="done" title={made.length + (made.length === 1 ? ' draft recipe added' : ' draft recipes added')} testid="reader-done" tools={back(onClose)}
        says="Open each one, check it against its card and set it to Live.">
        <Steps at={3} />
        <ul className="divide-y rounded-xl border overflow-hidden">
          {made.map(m => (
            <li key={m.id}>
              {/* kit-ok: the whole row is one tap target */}
              <button type="button" onClick={() => onOpen(m.id)} className={rowCls} data-testid="reader-made">
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold break-words">{m.name}</span>
                  <span className="block text-sm text-muted-foreground">{m.kind === 'prep' ? 'Prep recipe' : 'Dish'}</span>
                </span>
                <ChevronRight className="w-5 h-5 text-muted-foreground shrink-0" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted-foreground">
          Until then each shows as partly costed, not checked yet. Lines that weren&apos;t matched are in the recipe&apos;s notes.
        </p>
      </Frame>
    )
  }

  if (!draft) {
    return (
      <Frame key="files" title="Read recipes" testid="reader-files" tools={back(() => leave(onClose))}
        says={'Give ' + ASSISTANT_NAME + ' the recipes you already have. You check everything before it is added.'}>
        <Steps at={1} />
        <div
          onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
          onDrop={e => { e.preventDefault(); setOver(false); if (!reading) add([...(e.dataTransfer.files || [])]) }}
          className={cn('rounded-xl border-2 border-dashed bg-muted p-4 space-y-3', over && 'border-foreground')}>
          {files.length === 0 ? (
            <div className="py-4 flex flex-col items-center text-center gap-1">
              <FileText className="w-6 h-6 text-muted-foreground" />
              <span className="font-semibold">Drop photos, a PDF, a Word file or a spreadsheet here</span>
              <span className="text-sm text-muted-foreground">One file can hold several recipes.</span>
            </div>
          ) : (
            <ul className="grid grid-cols-3 sm:grid-cols-5 gap-2" data-testid="reader-file-list">
              {files.map((f, i) => (
                <li key={f.key} className="relative rounded-lg border bg-background overflow-hidden aspect-[3/4] flex items-center justify-center">
                  {f.preview
                    ? <img src={f.preview} alt={'Page ' + (i + 1)} className="w-full h-full object-cover" draggable={false} />
                    : <span className="text-sm text-center px-1 break-all"><FileText className="w-5 h-5 mx-auto mb-1" />{f.file.name}</span>}
                  <span className="absolute left-1 bottom-1 text-xs bg-background/90 rounded px-1">{i + 1}: {sizeText(f.file.size)}</span>
                  <IconBtn icon={X} label={'Remove ' + f.file.name} disabled={reading} className="absolute top-1 right-1 bg-background border"
                    onClick={() => { if (f.preview) URL.revokeObjectURL(f.preview); setFiles(fs => fs.filter(x => x.key !== f.key)) }} />
                </li>
              ))}
            </ul>
          )}
          <div className={cn('flex flex-wrap gap-2', !files.length && 'justify-center')}>
            <Btn onClick={() => fileRef.current?.click()} disabled={reading} data-testid="reader-choose"><Upload className="w-4 h-4" /> Choose files</Btn>
            {IS_TOUCH && <Btn onClick={() => camRef.current?.click()} disabled={reading} data-testid="reader-photo"><Camera className="w-4 h-4" /> Take a photo</Btn>}
          </div>
          {/* kit-ok: hidden, opened by the buttons above */}
          <input ref={fileRef} type="file" accept={ACCEPT} multiple className="sr-only" tabIndex={-1} aria-label="Choose files" data-testid="reader-file-input"
            onChange={e => { const l = [...(e.target.files || [])]; e.target.value = ''; add(l) }} />
          {/* kit-ok: hidden, opened by the buttons above */}
          <input ref={camRef} type="file" accept="image/*" capture={photoCapture()} className="sr-only" tabIndex={-1} aria-label="Take a photo" data-testid="reader-camera-input"
            onChange={e => { const l = [...(e.target.files || [])]; e.target.value = ''; add(l) }} />
        </div>
        <Field label="Or paste them in" hint="As they are written: a name, then each ingredient on its own line.">
          <textarea rows={6} className={cn(inputCls, 'h-auto py-2')} value={text} maxLength={MAX_TEXT} disabled={reading}
            onChange={e => setText(e.target.value)} placeholder={'Burger sauce (makes 1 litre)\n600 ml mayonnaise\n200 g gherkins, chopped\n...'} data-testid="reader-text" />
        </Field>
        <Field label={'Anything ' + ASSISTANT_NAME + ' should know? You can leave it empty.'} hint="Such as: the quantities are for 10 portions; only the mains.">
          <input className={inputCls} value={hint} maxLength={1000} onChange={e => setHint(e.target.value)} disabled={reading} data-testid="reader-hint" />
        </Field>
        {wrong}
        <div className="flex flex-wrap items-center gap-3">
          <Btn kind="main" busy={reading} onClick={doRead} disabled={!files.length && !text.trim()} data-testid="reader-read">
            {!reading && <Sparkles className="w-4 h-4" />}
            {reading ? ASSISTANT_NAME + ' is reading, ' + elapsed + ' s' : 'Read with ' + ASSISTANT_NAME}
          </Btn>
          {reading && <span className="text-sm text-muted-foreground" role="status">A long sheet takes a minute or two.</span>}
        </div>
      </Frame>
    )
  }

  return (
    <Frame key="review" title={'Check what ' + ASSISTANT_NAME + ' read'} says={readSentence(read.counts)} testid="reader-review" tools={back(() => setLeaving('close'))} foot={(
      <div className="max-w-4xl space-y-2">
        {/* Leaving throws the reading away: asked here first (design rule 6). */}
        {leaving && (
          <div data-testid="reader-leave-ask">
            <Ask key={leaving} title="Leave this check?" text={'What ' + ASSISTANT_NAME + ' read and everything you picked here is lost.'}
              yes={leaving === 'close' ? 'Yes, leave' : 'Yes, read something else'} no="Stay" onYes={leaving === 'close' ? onClose : readAgain} onNo={() => setLeaving(null)} testid="reader-leave" />
          </div>
        )}
        {wrong}
        <div className="flex flex-wrap items-center gap-3">
          <Btn kind="main" busy={saving} onClick={save} disabled={!summary.recipes || summary.unnamed} data-testid="reader-save">
            Add {summary.recipes} draft {summary.recipes === 1 ? 'recipe' : 'recipes'}
          </Btn>
          <span className="text-sm flex-1 min-w-[12rem]" data-testid="reader-summary">{addSays(summary)}</span>
          <Btn onClick={() => setLeaving('again')} disabled={saving} data-testid="reader-again">Read something else</Btn>
        </div>
      </div>
    )}>
      <Steps at={2} />
      {read.notes && <Note testid="reader-notes">{read.notes}</Note>}
      {draft.map(r => (
        <ReadRecipe key={r.key} r={r} draft={draft} pickers={pickers} canAddItem={setup.canManage} tap={tap}
          onChange={patch => setRecipe(r.key, patch)} onLine={(lk, patch) => setLine(r.key, lk, patch)} onNewItem={takeNewItem} />
      ))}
      {(read.items_total > read.items_listed || read.preps_total > read.preps_listed) && (
        <p className="text-sm text-muted-foreground" data-testid="reader-listed">
          {ASSISTANT_NAME} was shown the first {[
            read.items_total > read.items_listed ? read.items_listed + ' of your ' + read.items_total + ' items' : null,
            read.preps_total > read.preps_listed ? read.preps_listed + ' of your ' + read.preps_total + ' prep recipes' : null,
          ].filter(Boolean).join(' and ')}. Lines for the others were matched by their code or name here.
        </p>
      )}
    </Frame>
  )
}

const STEPS = ['Give ' + ASSISTANT_NAME + ' your recipes', 'Check what it read', 'Add them']

function Steps({ at }) {
  return (
    <ol className="flex flex-wrap gap-x-6 gap-y-2" data-testid="reader-steps">
      {STEPS.map((words, i) => (
        <li key={words} aria-current={i + 1 === at ? 'step' : undefined} className={cn('flex items-center gap-2 text-sm', i + 1 === at ? 'font-semibold' : 'text-muted-foreground')}>
          <span className={cn('w-7 h-7 rounded-full flex items-center justify-center tabular-nums', i + 1 === at ? 'bg-foreground text-background' : 'bg-muted')}>{i + 1}</span>{words}
        </li>
      ))}
    </ol>
  )
}

function ReadRecipe({ r, draft, pickers, canAddItem, tap, onChange, onLine, onNewItem }) {
  const counts = { matched: 0, suggested: 0, not_found: 0, out: 0 }
  for (const l of r.lines) counts[l.out ? 'out' : l.match.state]++
  // Prep recipes of this reading a line can name (ticked, not this one).
  const own = draft.filter(x => x.key !== r.key && x.kind === 'prep' && x.keep)
  return (
    <section className="rounded-xl bg-muted" data-testid="reader-recipe" data-name={r.name}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-3">
        <Check checked={r.keep} onChange={v => onChange({ keep: v })} label="Add it" testid="reader-keep" />
        <input className={cn(inputCls, 'flex-1 min-w-[10rem] w-auto font-semibold')} value={r.name} maxLength={200} aria-label="Recipe name" disabled={!r.keep}
          onChange={e => onChange({ name: e.target.value })} data-testid="reader-name" />
        <Segmented value={r.kind} onChange={v => onChange({ kind: v })} disabled={!r.keep} label={'Is ' + (r.name || 'it') + ' a dish or prep'} options={[{ value: 'dish', label: 'Dish' }, { value: 'prep', label: 'Prep' }]} testid="reader-kind" />
        {r.keep && <IconBtn icon={r.open ? ChevronDown : ChevronRight} label={r.open ? 'Fold ' + r.name : 'Open ' + r.name} aria-expanded={r.open} onClick={() => onChange({ open: !r.open })} />}
      </div>
      <p className="px-4 pt-1 pb-3 text-sm text-muted-foreground" data-testid="reader-recipe-counts">
        {r.keep ? linesRead(r.lines.length, counts) : 'It won\'t be added.'}
      </p>
      {r.open && r.keep && (
        <div className="px-4 pb-4 space-y-4">
          {r.existing && <Note testid="reader-existing">You already have a recipe called {r.existing.name}. This adds another one beside it.</Note>}
          {r.kind === 'dish' ? (
            <Field label="Portions it makes">
              <NumInput value={r.portions} onChange={v => onChange({ portions: v })} className="w-28" />
            </Field>
          ) : (
            <div className="flex flex-wrap gap-3">
              <Field label="One batch makes">
                <NumInput value={r.yield_qty} onChange={v => onChange({ yield_qty: v })} className="w-28" data-testid="reader-yield-qty" />
              </Field>
              <Field label="Made in">
                <Pick value={r.yield_unit || ''} onChange={v => onChange({ yield_unit: v || null })} label="Made in" data-testid="reader-yield-unit"
                  options={[{ value: '', label: 'Pick one' }, ...YIELD_UNITS.map(u => ({ value: u, label: u === 'l' ? 'litres' : unitLabel(u) }))]} />
              </Field>
            </div>
          )}
          <ul className="divide-y rounded-xl border overflow-hidden">
            {r.lines.map(l => (
              <ReadLine key={l.key} l={l} own={own} pickers={pickers} canAddItem={canAddItem} tap={tap}
                onChange={patch => onLine(l.key, patch)} onNewItem={onNewItem} />
            ))}
            {!r.lines.length && <li className="p-3 text-sm text-muted-foreground bg-background">No lines were read.</li>}
          </ul>
          {(r.method || r.notes) && (
            <Fold id={'read-method-' + r.key} className="border bg-background" title={r.method ? 'Method' : 'Notes'} says={r.method && r.notes ? 'With notes' : ''}>
              {r.method && <p className="whitespace-pre-wrap text-sm">{r.method}</p>}
              {r.notes && <p className="text-sm text-muted-foreground">Notes: {r.notes}</p>}
            </Fold>
          )}
        </div>
      )}
    </section>
  )
}

const HOW_WORD = { pepper: 'Matched by ' + ASSISTANT_NAME + '.', code: 'Matched by its code.', name: 'Matched by its name.', picked: 'You picked it.', added: 'Added to Items and prices.' }

function ReadLine({ l, own, pickers, canAddItem, tap, onChange, onNewItem }) {
  const [picking, setPicking] = useState(false)
  const [adding, setAdding] = useState(false)
  const m = l.match
  const items = pickers?.items || []
  const preps = pickers?.recipes || []
  const item = m.kind === 'item' ? items.find(i => i.id === m.item_id) : null
  const prep = m.kind === 'recipe' ? preps.find(p => p.id === m.sub_recipe_id) : null
  const ownPrep = m.kind === 'new' ? own.find(x => x.key === m.new_key) : null
  const lost = m.kind === 'new' && !ownPrep
  const state = l.out ? 'not_found' : lost ? 'not_found' : m.state
  const choices = item ? unitChoices(item) : prep ? recipeUnitChoices(prep) : ownPrep ? recipeUnitChoices({ kind: 'prep', yield_unit: ownPrep.yield_unit }) : []
  const units = [...new Set([...(l.unit ? [l.unit] : []), ...choices])]
  const pick = x => {
    onChange({ match: { state: 'matched', how: 'picked', ...x }, unit_problem: null, out: false })
    setPicking(false)
  }
  if (l.out) {
    return (
      <li className="px-4 py-2 flex flex-wrap items-center gap-3 bg-background" data-testid="reader-line" data-state={state}>
        <span className="flex-1 min-w-[12rem] text-sm">
          <span className="block font-semibold text-muted-foreground">Left out: {l.words}</span>
          <span className="block text-muted-foreground">It is kept in the notes.</span>
        </span>
        <Btn onClick={tap(() => onChange({ out: false }))} data-testid="reader-put-back">Put it back</Btn>
      </li>
    )
  }
  const found = m.state !== 'not_found' && !lost
  const done = m.state === 'matched' && !lost
  // A matched line's two buttons sit on its own row; one that needs an answer has them under it.
  const change = (
    <>
      <Btn kind={done ? 'quiet' : 'plain'} onClick={tap(() => { setPicking(p => !p); setAdding(false) })} aria-expanded={picking} data-testid="reader-pick">{done ? 'Change' : 'Pick one'}</Btn>
      {!done && canAddItem && (
        <Btn onClick={tap(() => { setAdding(a => !a); setPicking(false) })} aria-expanded={adding} data-testid="reader-add-item"><Plus className="w-4 h-4" /> Add to Items and prices</Btn>
      )}
      <Btn kind="quiet" onClick={tap(() => onChange({ out: true }))} data-testid="reader-leave-out">Leave out</Btn>
    </>
  )
  return (
    <li className="px-4 py-3 space-y-2 bg-background" data-testid="reader-line" data-state={state}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex-1 min-w-[12rem]">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold">
            {found && (m.kind === 'item' ? <Package className="w-4 h-4 text-muted-foreground shrink-0" /> : <ChefHat className="w-4 h-4 text-muted-foreground shrink-0" />)}
            <span className="break-words min-w-0">{found ? m.name + (m.kind === 'new' ? ' (read here)' : '') + (m.state === 'suggested' ? '?' : '') : lost ? m.name + ' isn\'t being added' : 'Nothing is called ' + l.what}</span>
            {state === 'suggested' && <Chip tone="due">Suggested</Chip>}
            {state === 'not_found' && <Chip tone="late">Not found</Chip>}
          </span>
          <span className="block text-sm text-muted-foreground">Read as: {l.words}{state === 'matched' && HOW_WORD[m.how] ? '. ' + HOW_WORD[m.how] : ''}</span>
        </span>
        <NumInput value={l.qty} onChange={v => onChange({ qty: v })} className={cn('w-24', !(Number(l.qty) > 0) && 'border-amber-500')} aria-label={'How much ' + l.what} data-testid="reader-qty" />
        {units.length ? (
          <Pick value={l.unit} onChange={v => onChange({ unit: v, unit_problem: null })} label={'Unit for ' + l.what} className="w-36" data-testid="reader-unit"
            options={units.map(u => ({ value: u, label: unitLabel(u) + (u === l.unit && !choices.includes(u) && choices.length ? ' (as read)' : '') }))} />
        ) : (
          <input className={cn(inputCls, 'w-32')} value={l.unit} maxLength={30} onChange={e => onChange({ unit: e.target.value })} aria-label={'Unit for ' + l.what} data-testid="reader-unit" />
        )}
        {done && change}
      </div>
      {!(Number(l.qty) > 0) && <p className="text-sm text-amber-800">It doesn&apos;t say how much. Give it an amount, or it goes into the notes.</p>}
      {l.unit_problem && m.state === 'matched' && <p className="text-sm text-amber-800">{l.unit_problem}. It is kept as read and has no cost until the item has that size, or pick another unit.</p>}
      {!done && <div className="flex flex-wrap gap-2">
        {m.state === 'suggested' && (
          <Btn kind="next" onClick={tap(() => onChange({ match: { ...m, state: 'matched', how: m.how } }))} data-testid="reader-accept">Use {m.name}</Btn>
        )}
        {m.state === 'suggested' && l.candidates.slice(1).map(c => (
          <Btn key={c.item_id || c.sub_recipe_id} onClick={tap(() => pick({ kind: c.kind, item_id: c.item_id, sub_recipe_id: c.sub_recipe_id, name: c.name }))}>Use {c.name}</Btn>
        ))}
        {change}
      </div>}
      {!done && !canAddItem && (
        <p className="text-sm text-muted-foreground" data-testid="reader-ask">Not on Items and prices? Ask someone with Supplier orders setup to add it, then pick it here, or leave the line out.</p>
      )}
      {picking && (
        <PickThing items={items} preps={preps} own={own} start={l.what} onPick={x => tap(() => pick(x))()} onCancel={() => setPicking(false)} />
      )}
      {adding && (
        <AddItem what={l.what} unit={l.unit} onAdded={it => { onNewItem(it, l.what); setAdding(false) }} onCancel={() => setAdding(false)} />
      )}
    </li>
  )
}

/** A search over inventory items, prep recipes and this reading's own prep recipes. */
function PickThing({ items, preps, own, start, onPick, onCancel }) {
  const [q, setQ] = useState(start.split(/[\s,]+/).filter(w => w.length > 2).slice(0, 2).join(' '))
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const all = [
    ...own.map(x => ({ kind: 'new', new_key: x.key, id: x.key, name: x.name, hint: 'Prep recipe, read here' })),
    ...preps.filter(p => p.is_active !== false).map(p => ({ kind: 'recipe', sub_recipe_id: p.id, id: p.id, name: p.name, hint: 'Prep recipe' })),
    ...items.filter(i => i.is_active !== false).map(i => ({ kind: 'item', item_id: i.id, id: i.id, name: i.name, hint: 'In ' + (i.unit_choices || []).map(unitLabel).join(', ') })),
  ]
  const hits = words.length ? all.filter(x => words.every(w => x.name.toLowerCase().includes(w))).slice(0, 8) : []
  return (
    <div className="space-y-2 rounded-xl bg-muted p-3" data-testid="reader-picker">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input className={cn(inputCls, 'pl-9')} value={q} onChange={e => setQ(e.target.value)} placeholder="Search items and prep recipes" aria-label="Search items and prep recipes" autoFocus />
        </div>
        <Btn kind="quiet" onClick={onCancel}>Cancel</Btn>
      </div>
      {words.length > 0 && !hits.length && <p className="text-sm text-muted-foreground px-1">Nothing is called that.</p>}
      {hits.length > 0 && (
        <div className="rounded-lg border divide-y overflow-hidden">
          {hits.map(x => (
            // kit-ok: the whole row is one tap target
            <button key={x.kind + x.id} type="button" onClick={() => onPick({ kind: x.kind, item_id: x.item_id, sub_recipe_id: x.sub_recipe_id, new_key: x.new_key, name: x.name })}
              className={rowCls} data-testid="reader-pick-hit">
              {x.kind === 'item' ? <Package className="w-4 h-4 text-muted-foreground shrink-0" /> : <ChefHat className="w-4 h-4 text-muted-foreground shrink-0" />}
              <span className="flex-1 min-w-0 text-sm font-medium break-words">{x.name}</span>
              <span className="text-sm text-muted-foreground">{x.hint}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** A missing item added to the inventory in place (Supplier orders setup manage): its name and what it is kept in. */
function AddItem({ what, unit, onAdded, onCancel }) {
  const api = useApi()
  const qc = useQueryClient()
  const [name, setName] = useState(what.charAt(0).toUpperCase() + what.slice(1))
  const [base, setBase] = useState(baseFor(unit))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  async function save() {
    setSaving(true)
    setError(null)
    try {
      const it = await api.post('/inventory/items', { name: name.trim(), base_unit: base })
      qc.invalidateQueries({ queryKey: ['recipe-pickers'] })
      onAdded(it)
    } catch (e) {
      setError(e)
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="rounded-xl bg-muted p-3 space-y-3" data-testid="reader-add-form">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Its name on Items and prices" className="flex-1 min-w-[12rem]">
          <input className={inputCls} value={name} maxLength={200} onChange={e => setName(e.target.value)} data-testid="reader-add-name" />
        </Field>
        <Field label="Counted in" group>
          <Segmented value={base} onChange={setBase} label="Counted in" options={[{ value: 'g', label: 'Weight' }, { value: 'ml', label: 'Volume' }, { value: 'each', label: 'Each' }]} />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Btn kind="next" busy={saving} onClick={save} disabled={!name.trim()} data-testid="reader-add-save">Add to Items and prices</Btn>
        <Btn kind="quiet" onClick={onCancel}>Cancel</Btn>
      </div>
      <p className="text-sm text-muted-foreground">Its supplier prices are added on the Items and prices page. Until then the line has no cost.</p>
      <ErrorNote error={error} />
    </div>
  )
}
