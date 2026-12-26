// src/components/cashRecon/SplitReceipt.jsx
//
// One receipt as several expenses: food and cleaning on one supermarket
// receipt. Used by the day's petty cash (Expenses.jsx) and the phone's
// expense window (pages/mobile/MobileExpenses.jsx).
//
//   <SplitOffer read amount categories onSplit />   after a receipt with parts is read
//   startParts({ read, form })            the parts to begin with: Pepper's, or
//                                         what was typed and an empty one
//   <SplitEditor ... />                   each part's words, category, amount and
//                                         VAT and items (a line can go to another
//                                         part), what is left to share out, one Save
//
// Whether it adds up is splitState()'s to say (shared/cashExpenses.js). Each
// part has an id from the start, so Save after an answer that got lost adds
// nothing twice, and the parts share the one photo.

import { useEffect, useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { cleanItems, splitState } from '@shared/cashExpenses.js'
import { useApi } from '@/lib/api'
import { Btn, ErrorNote, Field, IconBtn, Note, Pick } from '@/components/kit'
import { ItemsField } from './ReceiptItems'
import { AmountInput, TextInput, fmt, parseNum } from './parts'

const pence = n => Math.round(n * 100)
const part = (o = {}) => ({ id: crypto.randomUUID(), description: '', category_id: null, amount: '', vat_amount: '', items: [], ...o })
const text = n => (n == null ? '' : Number(n).toFixed(2))

/** No answer came back, so nobody knows whether it was saved. */
export const lostAnswer = e => !!e && (!e.status || e.status >= 500)
export const LOST_WORDS = 'No answer came back, so it may or may not be saved. Press Save again to make sure: nothing is added twice.'

export function CategoryPick({ value, onChange, categories, label = 'Category', className }) {
  return (
    <Pick label={label} value={value ?? ''} onChange={v => onChange(v || null)} className={className}>
      <option value="">No category</option>
      {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
    </Pick>
  )
}

/** Pepper's parts, with the lines as the person put them right: each on the part that has it, else the biggest. */
function asTyped(read, items) {
  if (JSON.stringify(items) === JSON.stringify(cleanItems(read.items))) return read.parts
  const biggest = read.parts.reduce((a, b) => (b.amount > a.amount ? b : a))
  const home = i => read.parts.find(p => p.items?.some(x => x.what === i.what)) ?? read.parts.find(p => p.items?.some(x => x.amount !== null && x.amount === i.amount)) ?? biggest
  return read.parts.map(p => ({ ...p, items: items.filter(i => home(i) === p) }))
}

export function startParts({ read, form }) {
  if (read?.parts?.length > 1 && pence(read.amount) === pence(parseNum(form.amount))) {
    const parts = asTyped(read, cleanItems(form.items))
    return parts.map(p => part({ ...p, amount: text(p.amount), vat_amount: text(p.vat_amount) }))
  }
  return [part({ description: form.description || '', category_id: form.category_id ?? null, items: form.items ?? [] }), part()]
}

export function SplitOffer({ read, amount, categories, onSplit }) {
  const [no, setNo] = useState(null) // the reading someone kept as one
  if (!(read?.parts?.length > 1) || no === read || pence(read.amount) !== pence(parseNum(amount))) return null
  const name = p => categories.find(c => c.id === p.category_id)?.name || p.description || 'something else'
  const said = read.parts.map(p => name(p) + ' ' + fmt(p.amount))
  return (
    <Note tone="info" testid="split-offer">
      <p><span className="font-semibold">There is more than one kind of thing on this receipt:</span> {said.slice(0, -1).join(', ')} and {said.at(-1)}.</p>
      <div className="flex flex-wrap gap-2 mt-2">
        <Btn kind="next" className="h-12 text-foreground" onClick={onSplit} data-testid="split-start">Split it into {read.parts.length}</Btn>
        <Btn className="h-12 text-foreground" onClick={() => setNo(read)}>Keep it as one</Btn>
      </div>
    </Note>
  )
}

const WHY = {
  few: 'Add another part.',
  amount: 'Give every part an amount.',
  vat: 'A part\'s VAT can\'t be more than its amount.',
  description: 'Say what each part was for.',
}

/**
 * total, vat     the receipt's, as numbers
 * common         what every part has alike: { paid_by_card, notes }
 * file           the receipt's photo, or null
 * onKept(rows)   as soon as they are saved, before the photo goes up
 * onDone(rows)   saved, with their receipt_url
 */
export function SplitEditor({ venueId, date, total, vat, common, file, categories, parts, setParts, onBack, onKept, onDone }) {
  const api = useApi()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [saved, setSaved] = useState(null) // saved, with their photo refused: only the photo is tried again
  // Split by hand from the foot of the form: begin at the first part.
  const top = useRef(null)
  useEffect(() => { top.current?.scrollIntoView({ block: 'start' }) }, [])
  const base = `/venues/${venueId}/cash-recon/expenses`
  const set = (id, patch) => setParts(list => list.map(p => (p.id === id ? { ...p, ...patch } : p)))
  const figures = parts.map(p => ({ ...p, amount: parseNum(p.amount), vat_amount: parseNum(p.vat_amount) }))
  const at = splitState({ total, vat, parts: figures })
  // A line that belongs to another part of the receipt.
  const moveItem = (from, i, to) => setParts(list => {
    const item = list.find(p => p.id === from).items[i]
    return list.map(p => (p.id === from ? { ...p, items: p.items.filter((_, n) => n !== i) } : p.id === to ? { ...p, items: [...p.items, item] } : p))
  })
  const lost = lostAnswer(error) && !saved
  const held = saving || lost || !!saved

  async function save() {
    setSaving(true); setError(null)
    let rows = saved
    try {
      if (!rows) {
        rows = (await api.post(base + '/several', {
          expenses: figures.map(p => ({ id: p.id, date, description: p.description.trim(), category_id: p.category_id, amount: p.amount, vat_amount: p.vat_amount, items: p.items, ...common })),
        })).expenses
        setSaved(rows); onKept?.(rows)
      }
      if (file) {
        const kept = await api.upload(`${base}/${rows[0].id}/receipt?also=${rows.slice(1).map(r => r.id).join(',')}`, file)
        rows = rows.map(r => ({ ...r, ...kept }))
      }
      onDone(rows)
    } catch (e) {
      setError(e); setSaving(false)
    }
  }

  return (
    <div ref={top} className="space-y-3 scroll-mt-20" data-testid="split-editor">
      <div>
        <p className="text-base font-semibold">{fmt(total)} as {parts.length} expenses</p>
        <p className="text-sm text-muted-foreground">Each is saved on its own{file ? ', with the same photo of the receipt' : ''}.</p>
      </div>
      <fieldset disabled={held} className="space-y-3 min-w-0">
        {parts.map((p, i) => (
          <div key={p.id} role="group" aria-label={'Part ' + (i + 1)} className="rounded-lg border bg-background p-3 space-y-3" data-testid="split-part">
            <div className="flex items-center justify-between gap-2 min-h-[48px]">
              <p className="text-sm font-semibold">Part {i + 1}</p>
              {parts.length > 2 && <IconBtn icon={X} label={'Take part ' + (i + 1) + ' off'} onClick={() => setParts(list => list.filter(x => x.id !== p.id))} />}
            </div>
            <Field label="What for"><TextInput value={p.description} onChange={v => set(p.id, { description: v })} /></Field>
            {categories.length > 0 && <Field label="Category"><CategoryPick value={p.category_id} onChange={v => set(p.id, { category_id: v })} categories={categories} className="w-full h-12" /></Field>}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Amount, with VAT"><AmountInput value={p.amount} onChange={v => set(p.id, { amount: v })} /></Field>
              <Field label="Of which VAT"><AmountInput value={p.vat_amount} onChange={v => set(p.id, { vat_amount: v })} /></Field>
            </div>
            {at.left > 0 && !figures[i].amount && <Btn className="h-12" onClick={() => set(p.id, { amount: at.left.toFixed(2) })}>Put the {fmt(at.left)} left here</Btn>}
            <ItemsField items={p.items} amount={p.amount} onChange={items => set(p.id, { items })}
              parts={parts.map((x, n) => ({ id: x.id, label: 'Part ' + (n + 1), here: x.id === p.id }))} onMove={(n, to) => moveItem(p.id, n, to)} />
          </div>
        ))}
        <Btn className="h-12" onClick={() => setParts(list => [...list, part()])} data-testid="split-add"><Plus className="w-4 h-4" /> Add a part</Btn>
      </fieldset>

      <div role="status" data-testid="split-left">
        <Note tone={at.left ? 'due' : 'done'}>
          <p className="font-semibold">{at.left > 0 ? fmt(at.left) + ' left to share out.' : at.left < 0 ? fmt(-at.left) + ' too much: the receipt is ' + fmt(total) + '.' : 'It adds up to ' + fmt(total) + '.'}</p>
          {!at.left && WHY[at.why] && <p>{WHY[at.why]}</p>}
          {at.vat_left > 0 && <p>{fmt(at.vat_left)} of its {fmt(vat)} VAT isn&apos;t on a part.</p>}
          {at.vat_left < 0 && <p>The parts have {fmt(-at.vat_left)} more VAT than the receipt.</p>}
        </Note>
      </div>
      {saved ? <ErrorNote error={error && new Error('The expenses are saved, but not their photo. ' + (error.body?.error || 'Try the photo again.'))} />
        : lost ? <Note testid="split-lost">{LOST_WORDS}</Note> : <ErrorNote error={error} />}
      <div className="flex flex-wrap gap-2">
        <Btn kind="main" className="h-12" busy={saving} disabled={!at.ok} onClick={save} data-testid="split-save">
          {saved ? 'Try the photo again' : `Save ${parts.length} expenses`}
        </Btn>
        {saved ? <Btn className="h-12" disabled={saving} onClick={() => onDone(saved)}>Keep them without the photo</Btn>
          : <Btn className="h-12" disabled={saving || lost} onClick={onBack}>Back to one expense</Btn>}
      </div>
    </div>
  )
}
