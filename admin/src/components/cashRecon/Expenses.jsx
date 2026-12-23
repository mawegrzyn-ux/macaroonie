// src/components/cashRecon/Expenses.jsx
//
// A day's petty cash: each expense paid out of the till, with its receipt.
// `receiptsOnly`: read-only because the day is sent in, when the API still
// takes a receipt.

import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Camera, Pencil, Plus, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { photoCapture } from '@/lib/officeApp'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { Ask, Btn, ConfirmDelete, ErrorNote, Field, IconBtn, Section } from '@/components/kit'
import { ReadReceiptButton, ReceiptNote, applyReceipt } from '@/components/cashRecon/ReceiptRead'
import { AmountInput, CardBadge, CashReadOnly, PaidByCardToggle, TextInput, fmt, parseNum } from './parts'

const BLANK = { description: '', category_id: null, amount: '', vat_amount: '', paid_by_card: false, notes: '' }
const formOf = e => ({
  description: e.description, category_id: e.category_id ?? null, amount: e.amount ?? '', vat_amount: e.vat_amount ?? '',
  paid_by_card: !!e.paid_by_card, notes: e.notes ?? '',
})
const catStyle = (c, on = true) => (on && c?.colour ? { backgroundColor: c.colour + '22', borderColor: c.colour + '99' } : {})

// `onTyping(true)` while a form here holds something not added yet: the day
// waits for it before it is sent in.
export function ExpensesSection({ venueId, date, expenses, setExpenses, onSaved, onTyping, config, receiptsOnly = false }) {
  const api = useApi()
  const qc = useQueryClient()
  const readOnly = useContext(CashReadOnly)
  const [open, setOpen] = useState(null)     // 'new' or an expense's id while its form shows
  const [busy, setBusy] = useState({})       // { id: true } while its receipt is sent or taken off
  const [error, setError] = useState(null)   // { id, error } where something was refused
  const [asking, setAsking] = useState(null) // the expense whose receipt is about to go
  const files = useRef({})
  const base = `/venues/${venueId}/cash-recon/expenses`
  const total = expenses.reduce((s, e) => s + (e.paid_by_card ? 0 : parseNum(e.amount)), 0)
  const catById = useMemo(() => Object.fromEntries((config?.expense_categories ?? []).map(c => [c.id, c])), [config])
  const categories = useMemo(() => (config?.expense_categories ?? []).filter(c => c.is_active), [config])

  // One change to one expense: what it was refused for is said on its row.
  async function run(id, work) {
    setBusy(p => ({ ...p, [id]: true })); setError(null)
    try { await work(); onSaved?.() } catch (e) {
      setError({ id, error: e })
      // Sent in meanwhile: the day locks once it is read again.
      if (e?.status === 422) qc.invalidateQueries({ queryKey: ['cash-recon-daily', venueId, date] })
    }
    setBusy(p => ({ ...p, [id]: false }))
  }
  const put = (id, patch) => setExpenses(p => p.map(e => (e.id === id ? { ...e, ...patch } : e)))
  // In the day's list as soon as the server has it, before its photo goes up:
  // the day's own save sends the whole list, and one left out is deleted.
  const keep = row => setExpenses(p => (p.some(e => e.id === row.id) ? p.map(e => (e.id === row.id ? { ...e, ...row } : e)) : [...p, row]))
  const addReceipt = (id, file) => run(id, async () => { put(id, { receipt_url: (await api.upload(`${base}/${id}/receipt`, file)).receipt_url }) })
  const removeReceipt = id => run(id, async () => { await api.delete(`${base}/${id}/receipt`); put(id, { receipt_url: null }) })
  const remove = id => run(id, async () => { await api.delete(`${base}/${id}`); setExpenses(p => p.filter(e => e.id !== id)) })

  return (
    <Section title="Petty cash" hint="Paid out of the till, with the receipt." testid="cash-expenses"
      actions={<span className="text-sm font-semibold tabular-nums">{fmt(total)}</span>} bodyClass="space-y-2">
      {!expenses.length && open !== 'new' && <p className="text-sm text-muted-foreground">Nothing was paid out of the till.</p>}

      {expenses.map(exp => {
        if (open === exp.id) {
          return <ExpenseForm key={exp.id} venueId={venueId} date={date} expense={exp} categories={categories} api={api} base={base}
            onTyping={onTyping} onKept={keep} onClose={() => setOpen(null)} onDone={saved => { keep(saved); setOpen(null); onSaved?.() }} />
        }
        const cat = catById[exp.category_id]
        return (
          <div key={exp.id} className="rounded-lg border bg-background p-3 space-y-2" data-expense={exp.id}>
            <div className="flex flex-wrap items-start gap-3">
              {exp.receipt_url && (
                <a href={exp.receipt_url} target="_blank" rel="noopener noreferrer" aria-label={'The receipt for ' + exp.description}>
                  <img src={exp.receipt_url} alt="" className="h-14 w-14 object-cover rounded-lg border" />
                </a>
              )}
              <div className="flex-1 min-w-[8rem]">
                <p className="text-sm font-semibold">{exp.description}</p>
                <p className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
                  {cat && <span style={catStyle(cat)} className="rounded-full border px-2 py-0.5 text-xs text-foreground">{cat.name}</span>}
                  {!cat && exp.category}
                  {exp.paid_by_card && <CardBadge />}
                  {exp.notes}
                </p>
              </div>
              <div className="text-right tabular-nums shrink-0">
                <p className="text-base font-semibold">{fmt(exp.amount)}</p>
                {parseNum(exp.vat_amount) > 0 && <p className="text-xs text-muted-foreground">VAT {fmt(exp.vat_amount)}</p>}
              </div>
            </div>
            {(!readOnly || receiptsOnly) && (
              <div className="flex flex-wrap items-center gap-2">
                {exp.receipt_url
                  ? <Btn kind="quiet" disabled={busy[exp.id]} onClick={() => setAsking(exp.id)}>Remove the receipt</Btn>
                  : (
                    <>
                      <input type="file" accept="image/*" capture={photoCapture()} ref={el => { files.current[exp.id] = el }} className="hidden"
                        onChange={e => { const f = e.target.files[0]; e.target.value = ''; if (f) addReceipt(exp.id, f) }} />
                      <Btn busy={busy[exp.id]} onClick={() => files.current[exp.id]?.click()}><Camera className="w-4 h-4" /> Add the receipt</Btn>
                    </>
                  )}
                {!readOnly && (
                  <span className="ml-auto flex items-center gap-1">
                    <IconBtn icon={Pencil} label={'Change ' + exp.description} onClick={() => { setError(null); setOpen(exp.id) }} />
                    <ConfirmDelete label={'Delete ' + exp.description} disabled={busy[exp.id] || !!exp.receipt_url} onConfirm={() => remove(exp.id)} />
                  </span>
                )}
              </div>
            )}
            {!readOnly && exp.receipt_url && <p className="text-xs text-muted-foreground">To delete it, remove the receipt first.</p>}
            {asking === exp.id && (
              <Ask title={'Remove the receipt for ' + exp.description + '?'} text="The photo is deleted. You can add another." yes="Yes, remove it" testid="receipt-remove-ask"
                onYes={() => { setAsking(null); removeReceipt(exp.id) }} onNo={() => setAsking(null)} />
            )}
            {error?.id === exp.id && <ErrorNote error={error.error} />}
          </div>
        )
      })}

      {readOnly ? null : open === 'new'
        ? <ExpenseForm venueId={venueId} date={date} categories={categories} api={api} base={base}
            onTyping={onTyping} onKept={keep} onClose={() => setOpen(null)} onDone={made => { keep(made); setOpen(null); onSaved?.() }} />
        : <Btn onClick={() => { setError(null); setOpen('new') }} data-testid="expense-add"><Plus className="w-4 h-4" /> Add an expense</Btn>}
    </Section>
  )
}

/** The form of one expense: a new one, or `expense` to change it. The photo goes up once the expense is saved. */
function ExpenseForm({ venueId, date, expense, categories, api, base, onTyping, onKept, onClose, onDone }) {
  const [form, setForm] = useState(() => (expense ? formOf(expense) : BLANK))
  const [photo, setPhoto] = useState(null) // { file, preview }
  const [read, setRead] = useState(null)   // what Pepper read off the receipt
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [saved, setSaved] = useState(null) // saved, with its photo refused: only the photo is tried again
  const file = useRef(null)
  const typing = !!photo || JSON.stringify(form) !== JSON.stringify(saved ? formOf(saved) : expense ? formOf(expense) : BLANK)
  useUnsavedWork(typing)
  useEffect(() => { onTyping?.(typing); return () => onTyping?.(false) }, [typing]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = patch => setForm(p => ({ ...p, ...patch }))
  const ready = form.description?.trim() && String(form.amount).trim() !== ''
  const clearPhoto = () => setPhoto(p => { if (p?.preview) URL.revokeObjectURL(p.preview); return null })
  const pick = f => { if (f) setPhoto({ file: f, preview: URL.createObjectURL(f) }) }
  const close = () => { clearPhoto(); if (saved) onDone(saved); else onClose() }

  async function save() {
    setSaving(true); setError(null)
    let row = saved
    try {
      const body = { ...form, amount: parseNum(form.amount), vat_amount: parseNum(form.vat_amount) }
      row = expense ? await api.put(`${base}/${expense.id}`, body) : row ? await api.put(`${base}/${row.id}`, body) : await api.post(base, { ...body, date })
      setSaved(row); onKept(row)
      if (photo?.file) row = { ...row, receipt_url: (await api.upload(`${base}/${row.id}/receipt`, photo.file)).receipt_url }
      clearPhoto()
      onDone(row)
    } catch (e) {
      setError(row ? new Error('The expense is saved, but not its photo. ' + (e?.body?.error || 'Try the photo again.')) : e)
      setSaving(false)
    }
  }

  return (
    <div className="rounded-lg border-2 border-foreground bg-background p-4 space-y-3" data-testid="expense-form">
      <ReadReceiptButton venueId={venueId} onRead={(r, f) => { setForm(p => applyReceipt(p, r)); pick(f); setRead(r) }} />
      <ReceiptNote read={read} date={date} />
      <Field label="What for"><TextInput value={form.description ?? ''} onChange={v => set({ description: v })} placeholder="Milk, two taxis..." /></Field>
      {categories.length > 0 && (
        <Field label="Category" group>
          <div className="flex flex-wrap gap-2">
            {categories.map(c => {
              const on = form.category_id === c.id
              return (
                // kit-ok: a category in its own colour
                <button key={c.id} type="button" aria-pressed={on} onClick={() => set({ category_id: on ? null : c.id })} style={catStyle(c, on)}
                  className={cn('min-h-[48px] px-4 rounded-lg border text-sm touch-manipulation', on ? 'font-semibold border-2 border-foreground' : 'bg-background hover:bg-muted')}>
                  {c.name}
                </button>
              )
            })}
          </div>
        </Field>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount, with VAT"><AmountInput value={form.amount ?? ''} onChange={v => set({ amount: v })} /></Field>
        <Field label="Of which VAT"><AmountInput value={form.vat_amount ?? ''} onChange={v => set({ vat_amount: v })} /></Field>
      </div>
      <PaidByCardToggle checked={!!form.paid_by_card} onChange={v => set({ paid_by_card: v })} />
      <Field label="Note"><TextInput value={form.notes ?? ''} onChange={v => set({ notes: v })} /></Field>
      <div className="flex flex-wrap items-center gap-3">
        <input type="file" accept="image/*" capture={photoCapture()} ref={file} className="hidden" onChange={e => { pick(e.target.files[0]); e.target.value = '' }} />
        {photo && (
          <span className="inline-flex items-center gap-1">
            <img src={photo.preview} alt="The photo picked" className="h-20 w-20 object-cover rounded-lg border" />
            <IconBtn icon={X} label="Take the photo off" onClick={clearPhoto} />
          </span>
        )}
        <Btn onClick={() => file.current?.click()}><Camera className="w-4 h-4" /> {photo || expense?.receipt_url ? 'Another photo' : 'Add a photo of the receipt'}</Btn>
      </div>
      <ErrorNote error={error} />
      <div className="flex flex-wrap gap-2">
        <Btn kind="main" busy={saving} disabled={!ready} onClick={save} data-testid="expense-save">{expense ? 'Save' : 'Add it'}</Btn>
        <Btn disabled={saving} onClick={close}>{saved && !expense ? 'Keep it without the photo' : 'Cancel'}</Btn>
      </div>
    </div>
  )
}
