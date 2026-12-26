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
import { SplitEditor, SplitOffer, startParts } from '@/components/cashRecon/SplitReceipt'
import { StatementButton } from '@/components/cashRecon/StatementRead'
import { ItemList, ItemsField, changedItems } from '@/components/cashRecon/ReceiptItems'
import { ReceiptThumb, ReceiptViewer, isPdf, useReceiptViewer } from '@/components/cashRecon/ReceiptViewer'
import { cleanItems } from '@shared/cashExpenses.js'
import { AmountInput, CardBadge, CashReadOnly, PaidByCardToggle, TextInput, fmt, parseNum } from './parts'

const BLANK = { description: '', category_id: null, amount: '', vat_amount: '', paid_by_card: false, notes: '', items: [] }
const formOf = e => ({
  description: e.description, category_id: e.category_id ?? null, amount: e.amount ?? '', vat_amount: e.vat_amount ?? '',
  paid_by_card: !!e.paid_by_card, notes: e.notes ?? '', items: cleanItems(e.items),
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
  const addReceipt = (id, file) => run(id, async () => { put(id, await api.upload(`${base}/${id}/receipt`, file)) })
  const removeReceipt = id => run(id, async () => { await api.delete(`${base}/${id}/receipt`); put(id, { receipt_url: null, receipt_small_url: null }) })
  const remove = id => run(id, async () => { await api.delete(`${base}/${id}`); setExpenses(p => p.filter(e => e.id !== id)) })

  const dated = useMemo(() => expenses.map(e => ({ ...e, date })), [expenses, date])
  const receipts = useReceiptViewer({
    venueId, expenses: dated, categories: config?.expense_categories, canChange: !readOnly || receiptsOnly,
    onItems: list => { list.forEach(({ id, items }) => put(id, { items })); onSaved?.() },
  })

  return (
    <Section title="Petty cash" hint="Paid out of the till, with the receipt." testid="cash-expenses"
      actions={<span className="text-sm font-semibold tabular-nums">{fmt(total)}</span>} bodyClass="space-y-2">
      {!expenses.length && open !== 'new' && <p className="text-sm text-muted-foreground">Nothing was paid out of the till.</p>}

      {expenses.map(exp => {
        if (open === exp.id) {
          return <ExpenseForm key={exp.id} venueId={venueId} date={date} expense={exp} categories={categories} api={api} base={base}
            onTyping={onTyping} onKept={keep} onClose={() => setOpen(null)} onDone={saved => { saved.forEach(keep); setOpen(null); onSaved?.() }} />
        }
        const cat = catById[exp.category_id]
        return (
          <div key={exp.id} className="rounded-lg border bg-background p-3 space-y-2" data-expense={exp.id}>
            <div className="flex flex-wrap items-start gap-3">
              {exp.receipt_url && <ReceiptThumb expense={exp} onOpen={() => receipts.open(exp)} />}
              <div className="flex-1 min-w-[8rem]">
                <p className="text-sm font-semibold">{exp.description}</p>
                <p className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
                  {cat && <span style={catStyle(cat)} className="rounded-full border px-2 py-0.5 text-xs text-foreground">{cat.name}</span>}
                  {!cat && exp.category}
                  {exp.paid_by_card && <CardBadge />}
                  {exp.notes}
                </p>
                <ItemList items={exp.items} amount={exp.amount} className="mt-1" />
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
              <Ask title={'Remove the receipt for ' + exp.description + '?'} text={expenses.some(e => e.id !== exp.id && e.receipt_url === exp.receipt_url) ? 'The other parts of this receipt keep the photo.' : 'The photo is deleted. You can add another.'} yes="Yes, remove it" testid="receipt-remove-ask"
                onYes={() => { setAsking(null); removeReceipt(exp.id) }} onNo={() => setAsking(null)} />
            )}
            {error?.id === exp.id && <ErrorNote error={error.error} />}
          </div>
        )
      })}

      {readOnly ? null : open === 'new'
        ? <ExpenseForm venueId={venueId} date={date} categories={categories} api={api} base={base}
            onTyping={onTyping} onKept={keep} onClose={() => setOpen(null)} onDone={made => { made.forEach(keep); setOpen(null); onSaved?.() }} />
        : (
          <div className="flex flex-wrap items-start gap-2">
            <Btn className="h-12" onClick={() => { setError(null); setOpen('new') }} data-testid="expense-add"><Plus className="w-4 h-4" /> Add an expense</Btn>
            <StatementButton venueId={venueId} categories={categories} date={date} onSaved={rows => { rows.filter(r => r.date === date).forEach(keep); onSaved?.() }} />
          </div>
        )}
      {receipts.viewer}
    </Section>
  )
}

/** The form of one expense: a new one (or the parts of one receipt), or `expense` to change it. The photo goes up once it is saved. onDone gets a list. */
function ExpenseForm({ venueId, date, expense, categories, api, base, onTyping, onKept, onClose, onDone }) {
  const [form, setForm] = useState(() => (expense ? formOf(expense) : BLANK))
  const [had] = useState(form.items)       // the items it opened with
  const [photo, setPhoto] = useState(null) // { file, preview }
  const [read, setRead] = useState(null)   // what Pepper read off the receipt
  const [split, setSplit] = useState(null) // { on, parts } once it was split; the parts stay when it goes back to one
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [saved, setSaved] = useState(null) // saved, with its photo refused: only the photo is tried again
  const [looking, setLooking] = useState(false) // at the photo picked, or the receipt kept
  const file = useRef(null)
  const typing = !!photo || JSON.stringify(form) !== JSON.stringify(saved ? formOf(saved) : expense ? formOf(expense) : BLANK)
  useUnsavedWork(typing)
  useEffect(() => { onTyping?.(typing); return () => onTyping?.(false) }, [typing]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = patch => setForm(p => ({ ...p, ...patch }))
  const ready = form.description?.trim() && String(form.amount).trim() !== ''
  const clearPhoto = () => setPhoto(p => { if (p?.preview) URL.revokeObjectURL(p.preview); return null })
  const pick = f => { if (f) setPhoto({ file: f, preview: URL.createObjectURL(f) }) }
  const close = () => { clearPhoto(); if (saved) onDone([saved]); else onClose() }

  async function save() {
    setSaving(true); setError(null)
    let row = saved
    try {
      const { items, ...rest } = form
      const body = { ...rest, ...(expense ? changedItems(items, had) : { items }), amount: parseNum(form.amount), vat_amount: parseNum(form.vat_amount) }
      row = expense ? await api.put(`${base}/${expense.id}`, body) : row ? await api.put(`${base}/${row.id}`, body) : await api.post(base, { ...body, date })
      setSaved(row); onKept(row)
      if (photo?.file) row = { ...row, ...await api.upload(`${base}/${row.id}/receipt`, photo.file) }
      clearPhoto()
      onDone([row])
    } catch (e) {
      setError(row ? new Error('The expense is saved, but not its photo. ' + (e?.body?.error || 'Try the photo again.')) : e)
      setSaving(false)
    }
  }

  const maySplit = !expense && !saved && parseNum(form.amount) > 0
  const splitUp = () => setSplit(p => ({ on: true, parts: p?.parts ?? startParts({ read, form }) }))
  if (split?.on) {
    return (
      <div className="rounded-lg border-2 border-foreground bg-background p-4" data-testid="expense-form">
        <SplitEditor venueId={venueId} date={date} total={parseNum(form.amount)} vat={parseNum(form.vat_amount)} file={photo?.file} categories={categories}
          common={{ paid_by_card: !!form.paid_by_card, notes: form.notes || null }}
          parts={split.parts} setParts={fn => setSplit(p => ({ ...p, parts: fn(p.parts) }))} onBack={() => setSplit(p => ({ ...p, on: false }))}
          onKept={rows => rows.forEach(onKept)} onDone={rows => { clearPhoto(); onDone(rows) }} />
      </div>
    )
  }

  return (
    <div className="rounded-lg border-2 border-foreground bg-background p-4 space-y-3" data-testid="expense-form">
      <ReadReceiptButton venueId={venueId} onRead={(r, f) => { setForm(p => applyReceipt(p, r)); pick(f); setRead(r); setSplit(null) }} />
      <ReceiptNote read={read} date={date} />
      {maySplit && <SplitOffer read={read} amount={form.amount} categories={categories} onSplit={splitUp} />}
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
      <ItemsField items={form.items} amount={form.amount} onChange={items => set({ items })} />
      <PaidByCardToggle checked={!!form.paid_by_card} onChange={v => set({ paid_by_card: v })} />
      <Field label="Note"><TextInput value={form.notes ?? ''} onChange={v => set({ notes: v })} /></Field>
      <div className="flex flex-wrap items-center gap-3">
        <input type="file" accept="image/*" capture={photoCapture()} ref={file} className="hidden" onChange={e => { pick(e.target.files[0]); e.target.value = '' }} />
        {photo && (
          <span className="inline-flex items-center gap-1">
            <ReceiptThumb expense={{ description: form.description || 'this expense', receipt_url: photo.preview, receipt_small_url: isPdf(null, photo.file) ? null : photo.preview, file: photo.file }}
              className="h-20 w-20" onOpen={() => setLooking(true)} />
            <IconBtn icon={X} label="Take the photo off" onClick={clearPhoto} />
          </span>
        )}
        <Btn onClick={() => file.current?.click()}><Camera className="w-4 h-4" /> {photo || expense?.receipt_url ? 'Another photo' : 'Add a photo of the receipt'}</Btn>
      </div>
      {looking && photo && (
        <ReceiptViewer receipts={[{ key: 'photo', date: null, file: photo.file, receipt_url: photo.preview, amount: parseNum(form.amount), parts: [{ ...form, items: cleanItems(form.items) }] }]} at={0} onClose={() => setLooking(false)} />
      )}
      <ErrorNote error={error} />
      <div className="flex flex-wrap gap-2">
        <Btn kind="main" busy={saving} disabled={!ready} onClick={save} data-testid="expense-save">{expense ? 'Save' : 'Add it'}</Btn>
        {maySplit && <Btn disabled={saving} onClick={splitUp} data-testid="split-by-hand">Split it into parts</Btn>}
        <Btn disabled={saving} onClick={close}>{saved && !expense ? 'Keep it without the photo' : 'Cancel'}</Btn>
      </div>
    </div>
  )
}
