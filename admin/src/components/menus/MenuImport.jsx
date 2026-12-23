// src/components/menus/MenuImport.jsx
//
// A new menu from photos or a PDF (Menus > From a photo or PDF, and the venue
// setup wizard's Menu step). Three steps in one panel:
//   1. Add the files (drop, choose, or take photos on a phone or tablet).
//      Photos are shrunk here (prepareFile()); PDFs go as they are.
//   2. Pepper reads them (POST /api/ai/menus/read, about a minute); the
//      person checks what was read: the menu's name and venue, each section
//      and dish (name, price, description), and removes anything wrong.
//   3. Make the menu (POST /api/ai/menus/import): a draft, not live until
//      published, with allergens and option groups matched to the group's own.
//
//   <MenuImport venues={venues} venueId={id|null} onCreated={result => ...} onCancel={...} />
//   <MenuImportModal ... />  the same in a window

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Camera, ChevronDown, ChevronRight, FileText, Plus, Sparkles, Trash2, Upload, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { FileDropArea } from '@/components/FileDropArea'
import { useAiStatus } from '@/components/ai/ChatView'
import { prepareFile, sizeText } from '@/components/ai/attachments'
import { Input, TextArea, PriceInput } from '@/components/menus/shared'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { photoCapture } from '../../lib/officeApp'
import { Btn, Field, IconBtn, Modal, Note, Pick } from '@/components/kit'

const IS_TOUCH = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0
const ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,image/heic,application/pdf,.pdf'
const MAX_FILES = 10
const errText = e => e?.body?.error || e?.message || 'Something went wrong'
let nextKey = 1
const key = () => 'k' + nextKey++

const money = p => (p == null ? '' : '£' + Number(p).toFixed(2))

function readBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).slice(String(r.result).indexOf(',') + 1))
    r.onerror = () => reject(new Error(file.name + ' couldn\'t be read here.'))
    r.readAsDataURL(file)
  })
}

/** Elapsed seconds while busy. */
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

const withKeys = sections => sections.map(s => ({ ...s, key: key(), open: true, dishes: s.dishes.map(d => ({ ...d, key: key() })) }))

function dishExtras(d) {
  const parts = []
  for (const o of d.options || []) {
    parts.push(o.group + ': ' + o.choices.map(c => c.name + (c.price != null ? ' ' + (o.mode === 'extra' ? '+' : '') + money(c.price) : '')).join(', '))
  }
  if (d.allergens?.length) parts.push('Allergens: ' + d.allergens.map(a => a.name + (a.level === 'may_contain' ? ' (may contain)' : a.level === 'removable' ? ' (can be left out)' : '')).join(', '))
  if (d.dietary?.length) parts.push(d.dietary.join(', '))
  if (d.calories) parts.push(d.calories + ' kcal')
  return parts
}

function DishRow({ d, onChange, onRemove }) {
  const [more, setMore] = useState(false)
  const extras = dishExtras(d)
  return (
    <li className="py-2 space-y-1.5" data-testid="mi-dish">
      <div className="flex items-center gap-2">
        <Input value={d.name} onChange={e => onChange({ name: e.target.value })} aria-label="Dish name" className="flex-1 min-w-0" />
        {!(d.options || []).some(o => o.mode === 'base') && (
          <PriceInput pence={d.price != null ? Math.round(d.price * 100) : null} aria-label={'Price of ' + d.name}
            onChange={p => onChange({ price: p == null ? undefined : p / 100 })} className="w-24 shrink-0" placeholder="Price" />
        )}
        <IconBtn icon={more ? ChevronDown : ChevronRight} label={(more ? 'Fold ' : 'Describe ') + (d.name || 'this dish')} onClick={() => setMore(m => !m)} aria-expanded={more} />
        <IconBtn icon={Trash2} label={'Remove ' + d.name} danger onClick={onRemove} />
      </div>
      {(more || d.description) && (more
        ? <TextArea rows={2} value={d.description || ''} onChange={e => onChange({ description: e.target.value || undefined })} aria-label={'Description of ' + d.name} />
        : <p className="text-sm text-muted-foreground line-clamp-2">{d.description}</p>)}
      {extras.length > 0 && <p className="text-sm text-muted-foreground">{extras.join(', ')}</p>}
    </li>
  )
}

export function MenuImport({ venues = [], venueId = null, hideVenue = false, onCreated, onCancel, className }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: ai } = useAiStatus()
  const canAi = !!ai?.can_chat

  const [files, setFiles] = useState([])         // { key, file, preview }
  const [hint, setHint] = useState('')
  const [reading, setReading] = useState(false)
  const [error, setError] = useState(null)
  const [draft, setDraft] = useState(null)       // { name, tagline, service_times, venue_id, sections, notes }
  const [making, setMaking] = useState(false)
  const [result, setResult] = useState(null)
  const fileRef = useRef(null)
  const camRef = useRef(null)
  const elapsed = useElapsed(reading)

  useEffect(() => () => files.forEach(f => f.preview && URL.revokeObjectURL(f.preview)), []) // eslint-disable-line react-hooks/exhaustive-deps

  async function add(list) {
    setError(null)
    const room = MAX_FILES - files.length
    if (room <= 0) { setError('Up to ' + MAX_FILES + ' files at a time.'); return }
    const next = []
    for (const f of [...list].slice(0, room)) {
      if (!/^image\//.test(f.type) && f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name)) { setError(f.name + ' isn\'t a photo or a PDF.'); continue }
      const ready = await prepareFile(f)
      next.push({ key: key(), file: ready, preview: /^image\//.test(ready.type) ? URL.createObjectURL(ready) : null })
    }
    setFiles(fs => [...fs, ...next])
  }

  async function read() {
    setReading(true)
    setError(null)
    try {
      const payload = []
      for (const f of files) payload.push({ name: f.file.name, data: await readBase64(f.file) })
      const res = await api.post('/ai/menus/read', { files: payload, hint: hint.trim(), venue_id: venueId || null })
      if (!res?.menu?.sections) throw new Error(ASSISTANT_NAME + '\'s answer didn\'t arrive. Try again.')
      setDraft({ ...res.menu, venue_id: venueId || '', sections: withKeys(res.menu.sections), notes: res.notes || '' })
    } catch (e) {
      setError(errText(e))
    } finally {
      setReading(false)
    }
  }

  const counts = useMemo(() => draft ? {
    sections: draft.sections.length,
    dishes: draft.sections.reduce((n, s) => n + s.dishes.length, 0),
    unpriced: draft.sections.reduce((n, s) => n + s.dishes.filter(d => d.price == null && !(d.options || []).some(o => o.mode === 'base')).length, 0),
  } : null, [draft])

  const setSection = (sk, patch) => setDraft(d => ({ ...d, sections: d.sections.map(s => (s.key === sk ? { ...s, ...patch } : s)) }))
  const setDish = (sk, dk, patch) => setDraft(d => ({
    ...d, sections: d.sections.map(s => (s.key === sk ? { ...s, dishes: s.dishes.map(x => (x.key === dk ? { ...x, ...patch } : x)) } : s)),
  }))

  async function make() {
    setMaking(true)
    setError(null)
    try {
      const sections = draft.sections.filter(s => s.dishes.length).map(s => ({
        section: s.section.trim() || 'Menu', ...(s.subtitle ? { subtitle: s.subtitle } : {}),
        dishes: s.dishes.filter(x => x.name.trim()).map(({ key: _k, ...x }) => ({ ...x, name: x.name.trim() })),
      }))
      const res = await api.post('/ai/menus/import', {
        name: draft.name.trim(), venue_id: draft.venue_id || null,
        tagline: draft.tagline || undefined, service_times: draft.service_times || undefined, sections,
      })
      qc.invalidateQueries({ queryKey: ['menus'] })
      setResult(res)
      onCreated?.(res)
    } catch (e) {
      setError(errText(e))
    } finally {
      setMaking(false)
    }
  }

  if (!canAi && ai) {
    return (
      <div className={cn('rounded-xl bg-muted p-4 text-sm', className)} data-testid="mi-no-ai">
        Reading a menu from a file needs {ASSISTANT_NAME}, which isn&apos;t available
        {ai.configured === false ? ' here' : !ai.enabled ? ': it is switched off for your group, in ' + ASSISTANT_NAME + '\'s settings' : ' in your role'}.
        You can still make the menu by hand on Menus.
      </div>
    )
  }

  if (result) {
    return (
      <div className={cn('space-y-3', className)} data-testid="mi-done">
        <p className="text-sm">
          <strong>{result.name}</strong> is made with {result.dishes} {result.dishes === 1 ? 'dish' : 'dishes'} in {result.sections} {result.sections === 1 ? 'section' : 'sections'}.
          Guests don&apos;t see it yet: check it on Menus, add photos, then publish it.
        </p>
        {(result.new_option_groups?.length > 0 || result.warnings?.length > 0) && (
          <Note>{(result.warnings || []).map((w, i) => <span key={i} className="block">{w}</span>)}</Note>
        )}
      </div>
    )
  }

  if (!draft) {
    return (
      <div className={cn('space-y-3', className)} data-testid="mi-files">
        <FileDropArea onFiles={add} onRefused={setError} disabled={reading} kinds={['image', 'pdf']} label="Drop to add">
          <div className="rounded-xl border-2 border-dashed bg-muted p-3">
            {files.length === 0 ? (
              <div className="h-28 flex flex-col items-center justify-center text-center text-sm text-muted-foreground gap-1">
                <FileText className="w-6 h-6" />
                <span className="text-base font-semibold text-foreground">Photos or a PDF of your menu</span>
                <span>Drop them here or choose them below. Several pages are fine, in order.</span>
              </div>
            ) : (
              <ul className="grid grid-cols-3 sm:grid-cols-5 gap-2" data-testid="mi-file-list">
                {files.map((f, i) => (
                  <li key={f.key} className="relative rounded-md border bg-background overflow-hidden aspect-[3/4] flex items-center justify-center">
                    {f.preview
                      ? <img src={f.preview} alt={'Page ' + (i + 1)} className="w-full h-full object-cover" draggable={false} />
                      : <span className="text-xs text-center px-1 break-all"><FileText className="w-5 h-5 mx-auto mb-1" />{f.file.name}</span>}
                    <span className="absolute left-1 bottom-1 text-xs bg-background/90 rounded px-1">{i + 1}, {sizeText(f.file.size)}</span>
                    <IconBtn icon={X} label={'Remove ' + f.file.name} disabled={reading} onClick={() => setFiles(fs => fs.filter(x => x.key !== f.key))} className="absolute top-1 right-1 bg-background/90" />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </FileDropArea>
        <input ref={fileRef} type="file" accept={ACCEPT} multiple className="sr-only" data-testid="mi-file-input"
          onChange={e => { const l = [...(e.target.files || [])]; e.target.value = ''; add(l) }} />
        <input ref={camRef} type="file" accept="image/*" capture={photoCapture()} className="sr-only"
          onChange={e => { const l = [...(e.target.files || [])]; e.target.value = ''; add(l) }} />
        <div className="flex flex-wrap gap-2 relative">
          <Btn kind={files.length ? 'plain' : 'next'} onClick={() => fileRef.current?.click()} disabled={reading}><Upload className="w-4 h-4" /> {files.length ? 'Add more' : 'Choose files'}</Btn>
          {IS_TOUCH && <Btn onClick={() => camRef.current?.click()} disabled={reading}><Camera className="w-4 h-4" /> Take a photo</Btn>}
        </div>
        <Field label={'Anything ' + ASSISTANT_NAME + ' should know?'} hint="Only the dinner pages, say, or that the prices are for eating in.">
          <Input value={hint} onChange={e => setHint(e.target.value.slice(0, 1000))} disabled={reading} data-testid="mi-hint" />
        </Field>
        {error && <Note tone="late" testid="mi-error"><span role="alert">{error}</span></Note>}
        <div className="flex flex-wrap items-center gap-2">
          <Btn kind="main" onClick={read} busy={reading} disabled={!files.length} data-testid="mi-read">
            {!reading && <Sparkles className="w-4 h-4" />}
            {reading ? ASSISTANT_NAME + ' is reading it, ' + elapsed + ' s' : 'Read the menu'}
          </Btn>
          {onCancel && <Btn onClick={onCancel} disabled={reading}>Cancel</Btn>}
          {reading && <p className="text-sm text-muted-foreground">A long menu takes a minute or two.</p>}
        </div>
      </div>
    )
  }

  return (
    <div className={cn('space-y-4', className)} data-testid="mi-review">
      <p className="text-sm">
        {ASSISTANT_NAME} read {counts.dishes} {counts.dishes === 1 ? 'dish' : 'dishes'} in {counts.sections} {counts.sections === 1 ? 'section' : 'sections'}.
        Check the names and prices, take out what isn&apos;t right, then make the menu.
        {counts.unpriced > 0 && <> <span className="text-amber-800">{counts.unpriced} without a price.</span></>}
      </p>
      {draft.notes && (
        <Note testid="mi-notes">{draft.notes}</Note>
      )}
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Menu name"><Input value={draft.name} onChange={e => setDraft(d => ({ ...d, name: e.target.value }))} data-testid="mi-name" /></Field>
        {!hideVenue && (
          <Field label="For">
            <Pick value={draft.venue_id} label="For" className="w-full" data-testid="mi-venue" onChange={v => setDraft(d => ({ ...d, venue_id: v }))}
              options={[{ value: '', label: 'Every venue' }, ...venues.map(v => ({ value: v.id, label: v.name }))]} />
          </Field>
        )}
        <Field label="A line under its name"><Input value={draft.tagline || ''} onChange={e => setDraft(d => ({ ...d, tagline: e.target.value }))} /></Field>
        <Field label="When it is served"><Input value={draft.service_times || ''} onChange={e => setDraft(d => ({ ...d, service_times: e.target.value }))} placeholder="e.g. Mon-Sat 5-10pm" /></Field>
      </div>
      <div className="space-y-3">
        {draft.sections.map(s => (
          <div key={s.key} className="rounded-xl bg-muted" data-testid="mi-section">
            <div className="flex items-center gap-2 px-3 py-2">
              <Input value={s.section} onChange={e => setSection(s.key, { section: e.target.value })} aria-label="Section title" className="flex-1 min-w-0 font-medium" />
              <span className="text-sm text-muted-foreground shrink-0">{s.dishes.length} {s.dishes.length === 1 ? 'dish' : 'dishes'}</span>
              <IconBtn icon={s.open ? ChevronDown : ChevronRight} label={(s.open ? 'Fold ' : 'Open ') + s.section} onClick={() => setSection(s.key, { open: !s.open })} aria-expanded={s.open} />
              <IconBtn icon={Trash2} label={'Remove the section ' + s.section} danger onClick={() => setDraft(d => ({ ...d, sections: d.sections.filter(x => x.key !== s.key) }))} />
            </div>
            {s.open && (
              <ul className="divide-y px-3 bg-background border-x border-b rounded-b-xl">
                {s.dishes.map(d => (
                  <DishRow key={d.key} d={d} onChange={patch => setDish(s.key, d.key, patch)}
                    onRemove={() => setSection(s.key, { dishes: s.dishes.filter(x => x.key !== d.key) })} />
                ))}
                <li className="py-2">
                  <Btn onClick={() => setSection(s.key, { dishes: [...s.dishes, { key: key(), name: '', allergens: [], dietary: [], options: [] }] })}><Plus className="w-4 h-4" /> Add a dish</Btn>
                </li>
              </ul>
            )}
          </div>
        ))}
      </div>
      {error && <Note tone="late" testid="mi-error"><span role="alert">{error}</span></Note>}
      <div className="flex flex-wrap items-center gap-2">
        <Btn kind="main" onClick={make} busy={making} disabled={!draft.name.trim() || !counts.dishes} data-testid="mi-make">Make the menu</Btn>
        <Btn onClick={() => { setDraft(null); setError(null) }} disabled={making}>Read other files</Btn>
      </div>
    </div>
  )
}

export function MenuImportModal({ onClose, onCreated, ...props }) {
  const [done, setDone] = useState(null)
  return (
    <Modal wide title="New menu from a photo or PDF" onClose={onClose} dirty={done ? false : undefined}
      footer={done && <>
        <Btn kind="main" onClick={() => onCreated?.(done)} data-testid="mi-open">Open the menu</Btn>
        <Btn onClick={onClose}>Close</Btn>
      </>}>
      <MenuImport {...props} onCancel={onClose} onCreated={r => setDone(r)} />
    </Modal>
  )
}
