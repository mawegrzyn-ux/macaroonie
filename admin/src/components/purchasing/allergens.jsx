// src/components/purchasing/allergens.jsx
//
// A supplier product's allergens (inventory phase 8a, migration 316;
// docs/INVENTORY.md 8.3), opened from a price on Items and prices
// (lazy): each of the 14 allergens as contains, may contain or no, where the
// information came from, or "not known yet". Pepper can read them off the
// product's spec sheet (POST /api/ai/allergens/read): the reading fills the
// form when the person says so (the button's own words say what it puts in, the
// ones the sheet doesn't mention too), and nothing is saved until they tap Save
// (PUT /api/inventory/quotes/:id/allergens, the whole of it).
// The Recipes page's Allergens tab checks each dish's declared allergens
// against these; nothing here changes a dish.
// inventory.spec-reader-more (23 Dec 2026): the reader also takes a Word file
// or a spreadsheet, and reads the energy from the nutrition table; ticked, it
// is saved on the item with the allergens (PATCH /api/inventory/items/:id).

import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Loader2, Sparkles, AlertTriangle } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Check, ErrorNote, Field, Modal, Segmented, btnCls, inputCls } from '@/components/kit'
import { fileToBase64 } from '@/components/purchasing/shared'
import { STANDARD_ALLERGENS } from '@shared/menuTags.js'
import { SPEC_LEVELS, SOURCE_MAX } from '@shared/allergenCheck.js'
import { LABEL_TEXT_MAX, labelTextProblem } from '@shared/foodLabels.js'
import { ASSISTANT_NAME } from '@shared/assistant.js'

const CHOICES = [
  { value: 'contains', label: 'Contains' },
  { value: 'may_contain', label: 'May contain' },
  { value: 'no', label: 'No' },
]
const SPEC_TONE = { contains: 'text-red-700', may_contain: 'text-amber-700', free: 'text-emerald-700', not_said: 'text-muted-foreground' }

const PER_WORDS = { '100g': 'per 100 g', '100ml': 'per 100 ml', each: 'each' }
// The energy read against how the item is kept: per 100 g for an item kept in g, per 100 ml in ml, each in each.
const FITS = { '100g': 'g', '100ml': 'ml', each: 'each' }
function energyFor(e, item) {
  if (!e) return null
  const fits = FITS[e.per] === item.base_unit
  return { ...e, fits, body: e.per === 'each' ? { kcal_each: e.kcal } : { kcal_per_100g: e.kcal } }
}

/** The form from a stored product: { known, levels: { key: 'contains' | 'may_contain' | 'no' }, source, words }. */
function formOf(q) {
  const levels = Object.fromEntries(STANDARD_ALLERGENS.map(a => [a.key, 'no']))
  for (const k of q?.allergens_may_contain || []) levels[k] = 'may_contain'
  for (const k of q?.allergens_contains || []) levels[k] = 'contains'
  return { known: !!q?.allergens_checked_at, levels, source: q?.allergens_source || '', words: q?.ingredients_text || '' }
}

export function QuoteAllergensModal({ item, quote, canEdit, onClose, onSaved }) {
  const api = useApi()
  const [start] = useState(() => formOf(quote))
  const [f, setF] = useState(start)
  const [reading, setReading] = useState(null)
  // The energy read, saved on the item when ticked: it fits the unit the item is kept in.
  const [energyUse, setEnergyUse] = useState(false)
  const energy = reading?.used ? energyFor(reading.energy, item) : null
  const { data: ai } = useQuery({ queryKey: ['ai-status'], queryFn: () => api.get('/ai/status'), staleTime: 60_000, enabled: canEdit })
  const dirty = JSON.stringify(f) !== JSON.stringify(start)
  const save = useMutation({
    mutationFn: () => api.put(`/inventory/quotes/${quote.id}/allergens`, {
      known: f.known,
      contains: STANDARD_ALLERGENS.filter(a => f.levels[a.key] === 'contains').map(a => a.key),
      may_contain: STANDARD_ALLERGENS.filter(a => f.levels[a.key] === 'may_contain').map(a => a.key),
      source: f.known ? f.source.trim() || null : null,
      ingredients_text: f.words.trim() || null,
    }),
    onSuccess: async saved => {
      // The item with the energy on it is the later copy of the two.
      if (energy?.fits && energyUse) {
        saved = await api.patch('/inventory/items/' + item.id, { ...energy.body, kcal_source: (ASSISTANT_NAME + ' read the spec sheet' + (reading.product_name ? ' of ' + reading.product_name : '')).slice(0, 200) })
      }
      onSaved(saved)
    },
  })
  const read = useMutation({
    mutationFn: async files => {
      const list = await Promise.all([...files].slice(0, 4).map(async file => ({ name: file.name, data: await fileToBase64(file) })))
      return api.post('/ai/allergens/read', { quote_id: quote.id, files: list })
    },
    onSuccess: r => { setReading(r); setEnergyUse(item.kcal_per_100g == null && item.kcal_each == null) },
  })
  const unsaid = reading ? STANDARD_ALLERGENS.filter(a => !['contains', 'may_contain', 'free'].includes(reading.allergens[a.key]?.level)).length : 0
  const useReading = () => {
    const levels = { ...f.levels }
    for (const a of STANDARD_ALLERGENS) {
      const l = reading.allergens[a.key]?.level
      levels[a.key] = l === 'contains' || l === 'may_contain' ? l : 'no'
    }
    setF(x => ({ ...x, known: true, levels, source: (ASSISTANT_NAME + ' read the spec sheet' + (reading.product_name ? ' of ' + reading.product_name : '')).slice(0, SOURCE_MAX) }))
    setReading(r => ({ ...r, used: true }))
  }
  const setLevel = (key, v) => setF(x => ({ ...x, levels: { ...x.levels, [key]: v } }))
  const supplier = quote.supplier_name

  const wordsProblem = labelTextProblem(f.words)
  const canSave = !wordsProblem && (dirty || (energy?.fits && energyUse))
  return (
    <Modal title={'Allergens in ' + (quote.product_name || item.name) + ' from ' + supplier} onClose={onClose} dirty={canEdit && canSave} testid="quote-allergens-window"
      footer={canEdit ? <>
        <Btn kind="main" disabled={!canSave || read.isPending} busy={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: onClose })} data-testid="quote-allergens-save">Save</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
        {save.error && <div className="basis-full"><ErrorNote error={save.error} /></div>}
      </> : null}>
      <p className="text-sm">
        From its spec sheet or its label. Another supplier&apos;s can be different, so each price has its own. Every dish made with it is checked
        against this on the Recipes page; no dish is changed.
      </p>
      {canEdit && ai?.can_chat && (
        <div className="rounded-xl bg-muted p-4 space-y-3" data-testid="quote-allergens-read">
          <p className="text-sm">{ASSISTANT_NAME} can read the spec sheet for you: a PDF, a photo, Word or a spreadsheet.</p>
          <label className={cn(btnCls('plain', 'h-12'), read.isPending ? 'opacity-50' : 'cursor-pointer', 'focus-within:ring-2 focus-within:ring-primary/40')}>
            {read.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            {read.isPending ? `${ASSISTANT_NAME} is reading it` : reading ? 'Read another' : 'Choose the spec sheet'}
            <input type="file" className="sr-only" accept="application/pdf,image/jpeg,image/png,image/webp,image/gif,.docx,.xlsx,.xls,.csv" multiple
              disabled={read.isPending} onChange={e => { if (e.target.files?.length) read.mutate(e.target.files); e.target.value = '' }}
              data-testid="quote-allergens-file" />
          </label>
          <ErrorNote error={read.error} />
          {reading && (
            <div className="space-y-3" data-testid="quote-allergens-reading">
              <p className="text-sm font-semibold">
                {ASSISTANT_NAME} read {reading.product_name || 'it'}: it answers {reading.said} of the 14
              </p>
              <ul className="grid sm:grid-cols-2 gap-x-4 gap-y-1 text-[13px]">
                {STANDARD_ALLERGENS.map(a => {
                  const r = reading.allergens[a.key] || { level: 'not_said', words: '' }
                  return (
                    <li key={a.key} className="flex gap-2">
                      <span className="font-medium w-24 shrink-0">{a.label}</span>
                      <span className={SPEC_TONE[r.level]}>{SPEC_LEVELS[r.level]}{r.words ? ': ' + r.words : ''}</span>
                    </li>
                  )
                })}
              </ul>
              {reading.energy && (
                <p className="text-[13px]" data-testid="quote-allergens-energy">
                  Energy: {reading.energy.kcal} kcal {PER_WORDS[reading.energy.per]}{reading.energy.words ? ' (' + reading.energy.words + ')' : ''}
                </p>
              )}
              {reading.notes && <p className="text-[13px] text-amber-800 flex gap-2"><AlertTriangle className="w-4 h-4 shrink-0" />{reading.notes}</p>}
              {!reading.used ? (
                <>
                  <p className="text-sm" data-testid="quote-allergens-use-says">
                    Use this reading puts these answers in the list below, in place of what is there
                    {unsaid > 0 && <strong>, and sets the {unsaid === 1 ? 'one' : unsaid} the sheet doesn&apos;t mention to No</strong>}. Nothing is saved until you tap Save.
                  </p>
                  <Btn onClick={useReading} data-testid="quote-allergens-use">Use this reading</Btn>
                </>
              ) : (
                <p className="text-sm text-sky-900" role="status">
                  It is in the list below. Check it against the sheet{unsaid > 0 ? ', above all the ' + (unsaid === 1 ? 'one' : unsaid) + ' it didn\'t mention, now set to No,' : ''} then tap Save.
                </p>
              )}
            </div>
          )}
        </div>
      )}
      {energy && (
        energy.fits
          ? <Check checked={energyUse} onChange={setEnergyUse} disabled={!canEdit} label={'Save its energy too: ' + energy.kcal + ' kcal ' + PER_WORDS[energy.per]}
              hint={'On ' + item.name + ', whoever it comes from.' + (item.kcal_per_100g != null || item.kcal_each != null ? ' It takes the place of the figure it has.' : '')} />
          : <p className="text-sm text-amber-800" data-testid="quote-allergens-energy-misfit">The sheet gives its energy {PER_WORDS[energy.per]}, but {item.name} is kept in {item.base_unit}. Put it in by hand under Units and yield.</p>
      )}
      <Check checked={!f.known} onChange={v => setF(x => ({ ...x, known: !v }))} disabled={!canEdit} label="Not known yet"
        hint={f.known ? null : 'The allergen check shows it as something to find out. Take the tick off to fill it in.'} />
      {f.known && (
        <>
          {!start.known && canEdit && !reading?.used && <p className="text-sm text-amber-800" data-testid="quote-allergens-all-no">Each one starts at No. Go through all 14 before you save.</p>}
          <div className="divide-y rounded-xl border" data-testid="quote-allergens-list">
            {STANDARD_ALLERGENS.map(a => (
              <div key={a.key} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                <span className="text-sm font-medium">{a.label}</span>
                <Segmented value={f.levels[a.key]} options={CHOICES} onChange={v => setLevel(a.key, v)} disabled={!canEdit} label={a.label} testid={'quote-allergen-' + a.key} />
              </div>
            ))}
          </div>
          <Field label="Where this came from" hint="The spec sheet's date or version, for example.">
            <input className={inputCls} value={f.source} maxLength={SOURCE_MAX} disabled={!canEdit} onChange={e => setF(x => ({ ...x, source: e.target.value }))}
              placeholder={canEdit ? `${supplier} spec sheet, ${new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}` : undefined} />
          </Field>
        </>
      )}
      <Field label="Its ingredients, as the pack says" error={wordsProblem} hint={wordsProblem ? null : 'For food labels. Copy them from the pack. The allergens above are put in bold for you.'}>
        <textarea className={cn(inputCls, 'h-auto min-h-[5rem] py-2')} rows={3} value={f.words} maxLength={LABEL_TEXT_MAX} disabled={!canEdit} onChange={e => setF(x => ({ ...x, words: e.target.value }))}
          placeholder={canEdit ? 'Wheat flour, water, butter (milk), yeast, salt' : undefined} data-testid="quote-label-words" />
      </Field>
      {canEdit && !f.words && <Btn onClick={() => setF(x => ({ ...x, words: quote.product_name || item.name }))} data-testid="quote-label-name">It is one thing: write &quot;{quote.product_name || item.name}&quot;</Btn>}
      {quote.allergens_checked_at && (
        <p className="text-[13px] text-muted-foreground">
          Last saved {new Date(quote.allergens_checked_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
          {quote.allergens_checked_by ? ` by ${quote.allergens_checked_by}` : ''}.
        </p>
      )}
    </Modal>
  )
}
