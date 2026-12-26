// src/pages/mobile/MobileExpenses.jsx
//
// Phone-first petty cash page: a week (Mon-Sun) of expenses with week to
// week navigation, each day's list, and add / edit (with a receipt photo)
// per day. Reuses the same API endpoints as CashRecon.jsx's ExpensesSection
// (POST/PUT/DELETE .../cash-recon/expenses[/:id][/receipt]) and reads the
// week from week-detail through useReconWeek(), the same data the Cash
// Dashboard's widgets use. PettyCashPanel (one day) is kept for the Cash
// Dashboard's petty cash widget.

import { useState, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { format, addDays, parseISO } from 'date-fns'
import { Plus, X, Camera, Trash2, ReceiptText, ChevronLeft, ChevronRight, Lock } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn, openPicker } from '@/lib/utils'
import { PaidByCardToggle, CardBadge, useReconWeek, getMonday } from '@/pages/CashRecon'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import { ReadReceiptButton, ReceiptNote } from '@/components/cashRecon/ReceiptRead'
import { SplitEditor, SplitOffer, startParts } from '@/components/cashRecon/SplitReceipt'
import { StatementButton } from '@/components/cashRecon/StatementRead'
import { Btn, btnCls } from '@/components/kit'
import { ItemList, ItemsField, changedItems } from '@/components/cashRecon/ReceiptItems'
import { ReceiptThumb, ReceiptViewer, isPdf, useReceiptViewer } from '@/components/cashRecon/ReceiptViewer'
import { cleanItems } from '@shared/cashExpenses.js'
import { pageLink } from '@shared/nav/links.js'
import { useFormFill, FilledMark, filledClass } from '@/components/forms/fill'
import { photoCapture } from '../../lib/officeApp'

function todayStr() {
  return format(new Date(), 'yyyy-MM-dd')
}

function fmt(n) {
  return `£${Number(n || 0).toFixed(2)}`
}

// A new expense in a form sheet Pepper filled (components/forms/fill.jsx)
// starts from Pepper's values (description, amount, VAT, category by name,
// paid by card, notes), each marked until the person changes it or presses OK.
function ExpenseModal({ venueId, date, categories, initial, onClose, onSave, onSplit, onDelete, isSaving, isDeleting }) {
  const isEdit = !!initial
  const sheetFill = useFormFill()
  const fill = isEdit ? null : sheetFill
  const v = fill?.values || {}
  const has = key => v[key] !== undefined && v[key] !== null
  const pepperCat = has('category')
    ? categories.find(c => c.name.toLowerCase() === String(v.category).toLowerCase())
      || categories.find(c => c.name.toLowerCase().includes(String(v.category).toLowerCase()))
    : null
  const [description, setDescription] = useState(initial?.description ?? v.description ?? '')
  const [categoryId, setCategoryId] = useState(initial?.category_id ?? pepperCat?.id ?? null)
  const [amount, setAmount] = useState(initial?.amount != null ? String(initial.amount) : v.amount != null ? String(v.amount) : '')
  const [vatAmount, setVatAmount] = useState(initial?.vat_amount != null ? String(initial.vat_amount) : v.vat_amount != null ? String(v.vat_amount) : '')
  const [notes, setNotes] = useState(initial?.notes ?? v.notes ?? '')
  const [paidByCard, setPaidByCard] = useState(isEdit ? !!initial?.paid_by_card : !!v.paid_by_card)
  const [items, setItems] = useState(() => cleanItems(initial?.items))
  const [looking, setLooking] = useState(false) // at the receipt, over this window
  // A field the person changes loses Pepper's mark, and goes into the draft.
  const edit = (key, set, asValue = x => x) => x => { set(x); fill?.clear(key); fill?.change(key, asValue(x)) }
  const asNum = x => (x === '' ? null : Number(x))
  const [photo, setPhoto] = useState(null) // { file, preview }
  const [read, setRead] = useState(null)    // what Pepper read off the receipt
  const [onReceiptDay, setOnReceiptDay] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [split, setSplit] = useState(null) // { on, parts } once it was split; the parts stay when it goes back to one
  const fileRef = useRef(null)

  useEffect(() => () => { if (photo?.preview) URL.revokeObjectURL(photo.preview) }, [photo])

  function pickPhoto(file) {
    if (!file) return
    if (photo?.preview) URL.revokeObjectURL(photo.preview)
    setPhoto({ file, preview: URL.createObjectURL(file) })
  }

  function takeReceipt(r, file) {
    if (r.description) setDescription(r.description)
    if (r.amount != null) setAmount(String(r.amount))
    if (r.vat_amount != null) setVatAmount(String(r.vat_amount))
    if (r.paid_by_card != null) setPaidByCard(r.paid_by_card)
    if (r.category_id) setCategoryId(r.category_id)
    if (r.items?.length) setItems(r.items)
    pickPhoto(file)
    setRead(r)
    setOnReceiptDay(false)
    setSplit(null)
  }

  const canSave = description.trim().length > 0 && amount !== ''
  const maySplit = !isEdit && !isSaving && Number(amount) > 0
  const splitUp = () => setSplit(p => ({ on: true, parts: p?.parts ?? startParts({ read, form: { description, category_id: categoryId, amount, items } }) }))
  const otherDay = !isEdit && read?.date && read.date !== date ? read.date : null

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div className="bg-background rounded-xl shadow-xl w-full max-w-sm max-h-[85vh] overflow-y-auto p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">{isEdit ? 'Edit expense' : split?.on ? 'Split the receipt' : 'Add expense'}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="w-12 h-12 -mr-3 flex items-center justify-center rounded-lg hover:bg-accent touch-manipulation"><X className="w-5 h-5" /></button>
        </div>

        {split?.on ? (
          <SplitEditor venueId={venueId} date={(onReceiptDay && otherDay) || date} total={Number(amount) || 0} vat={Number(vatAmount) || 0} file={photo?.file} categories={categories}
            common={{ paid_by_card: paidByCard, notes: notes.trim() || null }}
            parts={split.parts} setParts={fn => setSplit(p => ({ ...p, parts: fn(p.parts) }))} onBack={() => setSplit(p => ({ ...p, on: false }))}
            onKept={rows => onSplit(rows, false)} onDone={rows => onSplit(rows, true)} />
        ) : (
        <div className="space-y-4">
          <ReadReceiptButton venueId={venueId} onRead={takeReceipt} />
          <ReceiptNote read={read} date={date} />
          {maySplit && <SplitOffer read={read} amount={amount} categories={categories} onSplit={splitUp} />}
          {otherDay && (
            <label className="flex items-center gap-2 text-sm min-h-[44px] touch-manipulation">
              <input type="checkbox" checked={onReceiptDay} onChange={e => setOnReceiptDay(e.target.checked)} className="w-5 h-5" />
              Put it on {format(parseISO(otherDay), 'EEE d MMM')} instead
            </label>
          )}
          <div>
            <label className="flex flex-wrap items-center gap-2 text-sm font-medium mb-1">Description * <FilledMark fill={fill} k="description" has={has('description')} /></label>
            <input value={description} onChange={e => edit('description', setDescription)(e.target.value)} autoFocus
              placeholder="e.g. Bar mop delivery"
              className={cn('w-full border rounded-lg px-3 py-2.5 text-sm bg-background min-h-[44px]', filledClass(fill, 'description', has('description')))} />
          </div>

          {categories.length > 0 && (
            <div>
              <label className="flex flex-wrap items-center gap-2 text-sm font-medium mb-1.5">Category <FilledMark fill={fill} k="category" has={!!pepperCat} /></label>
              <div className={cn('flex flex-wrap gap-1.5 rounded-lg', filledClass(fill, 'category', !!pepperCat))}>
                {categories.map(cat => {
                  const active = categoryId === cat.id
                  return (
                    <button key={cat.id} type="button" onClick={() => edit('category', setCategoryId, id => categories.find(c => c.id === id)?.name ?? null)(active ? null : cat.id)}
                      style={active && cat.colour ? { backgroundColor: cat.colour + '33', borderColor: cat.colour, color: cat.colour } : {}}
                      className={cn(
                        'h-9 px-3 rounded-full text-xs font-medium border touch-manipulation',
                        active ? 'bg-primary/10 border-primary text-primary' : 'bg-background text-muted-foreground hover:bg-muted',
                      )}>
                      {cat.name}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium mb-1">Gross amount *</label>
              <input type="number" step="0.01" min="0" inputMode="decimal" value={amount}
                onChange={e => edit('amount', setAmount, asNum)(e.target.value)} placeholder="0.00"
                className={cn('w-full border rounded-lg px-3 py-2.5 text-sm bg-background min-h-[44px] font-mono', filledClass(fill, 'amount', has('amount')))} />
              <FilledMark fill={fill} k="amount" has={has('amount')} className="mt-1" />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">VAT amount</label>
              <input type="number" step="0.01" min="0" inputMode="decimal" value={vatAmount}
                onChange={e => edit('vat_amount', setVatAmount, asNum)(e.target.value)} placeholder="0.00"
                className={cn('w-full border rounded-lg px-3 py-2.5 text-sm bg-background min-h-[44px] font-mono', filledClass(fill, 'vat_amount', has('vat_amount')))} />
              <FilledMark fill={fill} k="vat_amount" has={has('vat_amount')} className="mt-1" />
            </div>
          </div>

          <ItemsField items={items} amount={amount} onChange={setItems} />

          <div className={cn('rounded-lg', filledClass(fill, 'paid_by_card', has('paid_by_card')))}>
            <PaidByCardToggle checked={paidByCard} onChange={edit('paid_by_card', setPaidByCard)} />
          </div>
          <FilledMark fill={fill} k="paid_by_card" has={has('paid_by_card')} />

          <div>
            <label className="flex flex-wrap items-center gap-2 text-sm font-medium mb-1">Notes (optional) <FilledMark fill={fill} k="notes" has={has('notes')} /></label>
            <textarea value={notes} onChange={e => edit('notes', setNotes)(e.target.value)} rows={2}
              className={cn('w-full border rounded-lg px-3 py-2.5 text-sm bg-background resize-none', filledClass(fill, 'notes', has('notes')))} />
          </div>

          <div>
            <label className="block text-sm font-medium mb-1.5">Receipt photo</label>
            <input type="file" accept="image/*" capture={photoCapture()} ref={fileRef} className="hidden"
              onChange={e => pickPhoto(e.target.files[0])} />
            {/* The photo big enough to read the receipt, with Retake (and Remove for a new one). */}
            {photo?.preview || initial?.receipt_url ? (
              <div className="space-y-2" data-testid="expense-photo">
                {isPdf(photo ? null : initial.receipt_url, photo?.file)
                  ? <ReceiptThumb expense={{ description: description || 'this expense', receipt_url: photo?.preview || initial.receipt_url, file: photo?.file || { type: 'application/pdf' } }} onOpen={() => setLooking(true)} className="h-20 w-20" />
                  : (
                    <button type="button" onClick={() => setLooking(true)} aria-label="Look at the receipt closer" className="block w-full rounded-lg border bg-muted/40 touch-manipulation overflow-hidden">
                      <img src={photo?.preview || initial.receipt_url} alt={photo ? 'Receipt preview' : 'Receipt'} className="block w-full max-h-[60vh] object-contain" />
                    </button>
                  )}
                {looking && (
                  <ReceiptViewer at={0} onClose={() => setLooking(false)} receipts={[{
                    key: 'photo', date: photo ? null : date, file: photo?.file, receipt_url: photo?.preview || initial.receipt_url, amount: Number(amount) || 0,
                    parts: [{ description, amount: Number(amount) || 0, vat_amount: vatAmount, paid_by_card: paidByCard, notes, category_name: categories.find(c => c.id === categoryId)?.name, items: cleanItems(items) }],
                  }]} />
                )}
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => fileRef.current?.click()} data-testid="expense-photo-retake"
                    className="inline-flex items-center justify-center gap-2 min-h-[48px] px-3 rounded-lg border text-sm font-medium touch-manipulation hover:bg-muted">
                    <Camera className="w-4 h-4" /> Retake
                  </button>
                  {photo ? (
                    <button type="button" onClick={() => { if (fileRef.current) fileRef.current.value = ''; setPhoto(null) }} data-testid="expense-photo-remove"
                      className="inline-flex items-center justify-center gap-2 min-h-[48px] px-3 rounded-lg border text-sm font-medium text-destructive touch-manipulation hover:bg-destructive/5">
                      <X className="w-4 h-4" /> {initial?.receipt_url ? 'Keep the old one' : 'Remove'}
                    </button>
                  ) : <span />}
                </div>
              </div>
            ) : (
              <button type="button" onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-2 h-11 px-3 rounded-lg border text-sm text-muted-foreground touch-manipulation hover:bg-muted">
                <Camera className="w-4 h-4" /> Take photo
              </button>
            )}
          </div>

          <button type="button" disabled={!canSave || isSaving}
            onClick={() => onSave({ description: description.trim(), category_id: categoryId, amount: Number(amount) || 0, vat_amount: Number(vatAmount) || 0, paid_by_card: paidByCard, notes: notes.trim() || null, ...(isEdit ? changedItems(items, initial.items) : { items: cleanItems(items) }) }, photo?.file, onReceiptDay ? otherDay : null)}
            className="w-full bg-primary text-primary-foreground rounded-lg px-4 py-2.5 text-sm font-medium min-h-[44px] disabled:opacity-50 touch-manipulation">
            {isSaving ? 'Saving…' : isEdit ? 'Save changes' : 'Add expense'}
          </button>
          {maySplit && <Btn className="w-full h-12" onClick={splitUp} data-testid="split-by-hand">Split it into parts</Btn>}

          {isEdit && (
            initial.receipt_url ? (
              <p className="text-xs text-muted-foreground text-center">
                Remove the receipt photo before deleting this expense.
              </p>
            ) : confirmDelete ? (
              <div className="flex gap-2">
                <button type="button" onClick={() => onDelete(initial.id)} disabled={isDeleting}
                  className="flex-1 bg-destructive text-destructive-foreground rounded-lg px-4 py-2.5 text-sm font-medium min-h-[44px] disabled:opacity-50 touch-manipulation">
                  {isDeleting ? 'Deleting…' : 'Confirm delete'}
                </button>
                <button type="button" onClick={() => setConfirmDelete(false)}
                  className="flex-1 border rounded-lg px-4 py-2.5 text-sm min-h-[44px] touch-manipulation">
                  Cancel
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirmDelete(true)}
                className="w-full text-destructive text-sm font-medium py-2 min-h-[44px] hover:bg-destructive/5 rounded-lg flex items-center justify-center gap-1.5 touch-manipulation">
                <Trash2 className="w-3.5 h-3.5" /> Delete this expense
              </button>
            )
          )}
        </div>
        )}
      </div>
    </div>
  )
}

// Create / update / delete for any day of a venue. Refreshes the day query
// (PettyCashPanel) and week-detail (the week list, week grid and dashboard
// balance widgets).
function useExpenseActions(venueId, onDone, onSaved = null) {
  const api = useApi()
  const qc = useQueryClient()
  const invalidate = date => {
    qc.invalidateQueries({ queryKey: ['cash-recon-daily', venueId, date] })
    qc.invalidateQueries({ queryKey: ['cash-recon-week-detail', venueId] })
  }
  const upload = async (id, photoFile) => {
    if (!photoFile) return
    try { await api.upload(`/venues/${venueId}/cash-recon/expenses/${id}/receipt`, photoFile) } catch {}
  }
  const create = useMutation({
    mutationFn: async ({ date, body, photoFile }) => {
      const created = await api.post(`/venues/${venueId}/cash-recon/expenses`, { ...body, date })
      await upload(created.id, photoFile)
      return created
    },
    onSuccess: (_, v) => { invalidate(v.date); onDone(); onSaved?.(v.body, false) },
  })
  const update = useMutation({
    mutationFn: async ({ id, body, photoFile }) => {
      const updated = await api.put(`/venues/${venueId}/cash-recon/expenses/${id}`, body)
      await upload(id, photoFile)
      return updated
    },
    onSuccess: (_, v) => { invalidate(v.date); onDone(); onSaved?.(v.body, true) },
  })
  const remove = useMutation({
    mutationFn: ({ id }) => api.delete(`/venues/${venueId}/cash-recon/expenses/${id}`),
    onSuccess: (_, v) => { invalidate(v.date); onDone() },
  })
  // The parts of one receipt, saved by the split editor itself: kept, then done.
  const split = (rows, finished) => {
    invalidate(rows[0].date)
    if (!finished) return
    onDone()
    rows.forEach(r => onSaved?.(r, false))
  }
  return { create, update, remove, split, invalidate, error: create.error || update.error || remove.error }
}

// Opens ExpenseModal for `target` ({ date, expense | null }) and saves it.
function ExpenseEditor({ venueId, categories, target, onClose, actions }) {
  if (!target) return null
  const { date, expense } = target
  return (
    <ExpenseModal
      venueId={venueId}
      date={date}
      categories={categories}
      initial={expense}
      onClose={onClose}
      onSave={(body, photoFile, onDate) => expense
        ? actions.update.mutate({ id: expense.id, date, body, photoFile })
        : actions.create.mutate({ date: onDate || date, body, photoFile })}
      onSplit={actions.split}
      onDelete={id => actions.remove.mutate({ id, date })}
      isSaving={actions.create.isPending || actions.update.isPending}
      isDeleting={actions.remove.isPending}
    />
  )
}

// The receipt opens in the viewer, the rest of the row opens the expense.
function ExpenseRow({ exp, cat, onClick, onReceipt }) {
  const body = (
    <>
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-medium break-words">{exp.description}</span>
        {cat && <span className="block text-xs text-muted-foreground truncate">{cat.name}</span>}
        {exp.paid_by_card && <span className="block mt-0.5"><CardBadge /></span>}
      </span>
      <span className="text-right shrink-0">
        <span className="block text-sm font-semibold">{fmt(exp.amount)}</span>
        {Number(exp.vat_amount) > 0 && <span className="block text-[11px] text-muted-foreground">VAT {fmt(exp.vat_amount)}</span>}
      </span>
    </>
  )
  const cls = 'flex-1 min-w-0 flex items-center gap-3 text-left min-h-[48px] rounded-md'
  return (
    <div className="border rounded-lg px-3 py-2 bg-background" data-expense={exp.id}>
      <div className="flex items-center gap-3">
        <ReceiptThumb expense={exp} onOpen={onReceipt} className="h-12 w-12" />
        {onClick
          ? <button type="button" onClick={onClick} className={cn(cls, 'hover:bg-accent touch-manipulation')}>{body}</button>
          : <div className={cls}>{body}</div>}
      </div>
      <ItemList items={exp.items} amount={exp.amount} limit={4} className="mt-1 pl-[3.75rem]" />
    </div>
  )
}

// One venue + date: day totals, expense list, add / edit. Exported so the
// Cash Recon Dashboard's petty cash widget renders exactly the same panel.
// listOnly: the day's expenses without an Add of its own (the form sheet adds
// one with the plain form above it, Pepper-first 8A3); a row still opens to
// change it or add its receipt.
export function PettyCashPanel({ venueId, date, listOnly = false }) {
  const api = useApi()
  const { canUse } = usePermission('cash_recon')
  // In a form sheet with Pepper's values (or a draft), a new expense opens with them.
  const fill = useFormFill()
  const [target, setTarget] = useState(null) // { date, expense | null }
  const opened = useRef(false)
  useEffect(() => {
    if (listOnly || opened.current || !canUse || !fill || !Object.keys(fill.values).length) return
    opened.current = true
    setTarget({ date, expense: null })
  }, [canUse, fill, date, listOnly])
  const actions = useExpenseActions(venueId, () => setTarget(null), (body, saved) =>
    fill?.saved((saved ? 'Changed: ' : '') + body.description + ' ' + fmt(body.amount)))

  const { data: config } = useQuery({
    queryKey: ['cash-recon-config', venueId],
    queryFn: () => api.get(`/venues/${venueId}/cash-recon/config`),
    enabled: !!venueId,
  })

  const { data: daily } = useQuery({
    queryKey: ['cash-recon-daily', venueId, date],
    queryFn: () => api.get(`/venues/${venueId}/cash-recon/daily/${date}`),
    enabled: !!venueId && !!date,
  })

  const categories = (config?.expense_categories ?? []).filter(c => c.is_active)
  const catById = Object.fromEntries((config?.expense_categories ?? []).map(c => [c.id, c]))
  const expenses = daily?.expenses ?? []
  // Card-paid expenses never left the till, so they don't count toward the
  // cash total (same rule as CashRecon.jsx's day view).
  const total     = expenses.filter(e => !e.paid_by_card).reduce((s, e) => s + Number(e.amount || 0), 0)
  const cardTotal = expenses.filter(e =>  e.paid_by_card).reduce((s, e) => s + Number(e.amount || 0), 0)
  const isSubmitted = daily?.status === 'submitted'
  const receipts = useReceiptViewer({ venueId, expenses: expenses.map(e => ({ ...e, date })), categories: config?.expense_categories, canChange: canUse, onItems: () => actions.invalidate(date) })

  return (
    <div className="space-y-3">
      <div className="rounded-lg border px-3 py-2.5 space-y-1">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium">Cash total for this day</span>
          <span className="text-sm font-semibold">{fmt(total)}</span>
        </div>
        {cardTotal > 0 && (
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs">Paid by card (not in recon)</span>
            <span className="text-xs font-medium">{fmt(cardTotal)}</span>
          </div>
        )}
      </div>

      {isSubmitted && (
        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          This day is already sent in. An owner or admin can open it again on Cash-up in the office.
        </p>
      )}

      {expenses.length === 0 ? (
        <p className="text-sm text-muted-foreground py-8 text-center">No expenses logged for this day.</p>
      ) : (
        <div className="space-y-2">
          {expenses.map(exp => (
            <ExpenseRow key={exp.id} exp={exp} cat={exp.category_id ? catById[exp.category_id] : null}
              onReceipt={() => receipts.open(exp)} onClick={canUse ? () => setTarget({ date, expense: exp }) : null} />
          ))}
        </div>
      )}

      {canUse && !isSubmitted && !listOnly && (
        <button type="button" onClick={() => setTarget({ date, expense: null })}
          className="w-full inline-flex items-center justify-center gap-2 bg-primary text-primary-foreground rounded-lg px-4 py-2.5 text-sm font-medium min-h-[48px] touch-manipulation">
          <Plus className="w-4 h-4" /> Add expense
        </button>
      )}

      <ExpenseEditor venueId={venueId} categories={categories} target={target} onClose={() => setTarget(null)} actions={actions} />
      {receipts.viewer}
    </div>
  )
}

// The whole week (Mon-Sun) for one venue: week totals, then each day's
// expenses with its own Add button. Submitted days are read-only.
function WeekExpensesPanel({ venueId, weekStart }) {
  const { canUse } = usePermission('cash_recon')
  const [target, setTarget] = useState(null)
  const actions = useExpenseActions(venueId, () => setTarget(null))
  const { config, detail, isLoading } = useReconWeek(venueId, weekStart)

  const categories = (config?.expense_categories ?? []).filter(c => c.is_active)
  const catById = Object.fromEntries((config?.expense_categories ?? []).map(c => [c.id, c]))
  const today = todayStr()
  const dates = detail?.dates ?? Array.from({ length: 7 }, (_, i) => format(addDays(parseISO(weekStart), i), 'yyyy-MM-dd'))
  const open = Array.isArray(detail?.open_dates) ? new Set(detail.open_dates) : null
  const all = dates.flatMap(d => (detail?.days?.[d]?.expenses ?? []).map(e => ({ ...e, date: d })))
  const receipts = useReceiptViewer({ venueId, expenses: all, categories: config?.expense_categories, canChange: canUse, onItems: () => dates.forEach(actions.invalidate) })
  const sum = rows => rows.reduce((s, e) => s + Number(e.amount || 0), 0)
  const cashTotal = sum(all.filter(e => !e.paid_by_card))
  const cardTotal = sum(all.filter(e => e.paid_by_card))
  const vatTotal  = all.reduce((s, e) => s + Number(e.vat_amount || 0), 0)

  if (isLoading && !detail) return <p className="text-sm text-muted-foreground py-8 text-center">Loading…</p>

  return (
    <div className="space-y-3">
      {!canUse && <ReadOnlyNotice what="the expenses" />}
      <div className="rounded-lg border px-3 py-2.5 space-y-1">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium">Cash total for the week</span>
          <span className="text-sm font-semibold">{fmt(cashTotal)}</span>
        </div>
        {cardTotal > 0 && (
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs">Paid by card (not in recon)</span>
            <span className="text-xs font-medium">{fmt(cardTotal)}</span>
          </div>
        )}
        {vatTotal > 0 && (
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs">VAT included</span>
            <span className="text-xs font-medium">{fmt(vatTotal)}</span>
          </div>
        )}
        <p className="text-[11px] text-muted-foreground">{all.length} expense{all.length === 1 ? '' : 's'} this week</p>
      </div>

      <Link to={pageLink('/cash-recon/receipts', { venue: venueId, week: weekStart }).replace('/cash-recon/receipts', '/mobile/expenses/receipts')}
        className={btnCls('plain', 'w-full h-12')} data-testid="all-receipts"><ReceiptText className="w-4 h-4" /> See the receipts on one page</Link>
      {canUse && <StatementButton venueId={venueId} categories={categories} />}

      {dates.map(date => {
        const day = detail?.days?.[date]
        const expenses = day?.expenses ?? []
        const submitted = day?.status === 'submitted'
        const closed = open && !open.has(date)
        const dayCash = sum(expenses.filter(e => !e.paid_by_card))
        return (
          <section key={date} className={cn('rounded-xl border overflow-hidden', date === today && 'border-primary')}>
            <div className="flex items-center gap-2 px-3 py-2 bg-muted/40 border-b">
              <span className="flex-1 min-w-0">
                <span className="text-sm font-semibold">{format(parseISO(date), 'EEE d MMM')}</span>
                {date === today && <span className="ml-1.5 text-[11px] text-primary font-medium">Today</span>}
                {closed && <span className="ml-1.5 text-[11px] text-muted-foreground">Closed</span>}
                {submitted && (
                  <span className="ml-1.5 inline-flex items-center gap-0.5 text-[11px] text-amber-700">
                    <Lock className="w-3 h-3" /> Submitted
                  </span>
                )}
              </span>
              <span className="text-sm font-semibold tabular-nums">{expenses.length ? fmt(dayCash) : ''}</span>
              {canUse && !submitted && (
                <button type="button" onClick={() => setTarget({ date, expense: null })}
                  aria-label={`Add expense on ${format(parseISO(date), 'EEEE d MMMM')}`}
                  className="h-11 px-3 rounded-lg border bg-background text-sm font-medium inline-flex items-center gap-1 touch-manipulation hover:bg-muted">
                  <Plus className="w-4 h-4" /> Add
                </button>
              )}
            </div>
            {expenses.length > 0 && (
              <div className="p-2 space-y-2">
                {expenses.map(exp => (
                  <ExpenseRow key={exp.id} exp={exp} cat={exp.category_id ? catById[exp.category_id] : null}
                    onReceipt={() => receipts.open(exp)} onClick={submitted || !canUse ? null : () => setTarget({ date, expense: exp })} />
                ))}
              </div>
            )}
          </section>
        )
      })}

      {dates.some(d => detail?.days?.[d]?.status === 'submitted') && (
        <p className="text-xs text-muted-foreground">
          A day that is sent in is locked. An owner or admin can open it again on Cash-up in the office.
        </p>
      )}
      {actions.error && <p className="text-xs text-red-700">{actions.error.message || 'Could not save'}</p>}

      <ExpenseEditor venueId={venueId} categories={categories} target={target} onClose={() => setTarget(null)} actions={actions} />
      {receipts.viewer}
    </div>
  )
}

export default function MobileExpenses() {
  const api = useApi()

  const [venueId, setVenueId] = useState('')
  const [weekStart, setWeekStart] = useState(() => getMonday(new Date()))
  const thisWeek = getMonday(new Date())
  const shift = n => setWeekStart(w => format(addDays(parseISO(w), n * 7), 'yyyy-MM-dd'))
  const weekEnd = format(addDays(parseISO(weekStart), 6), 'yyyy-MM-dd')

  const { data: venues = [] } = useQuery({
    queryKey: ['venues'],
    queryFn: () => api.get('/venues'),
  })
  useEffect(() => {
    if (!venueId && venues.length) setVenueId(venues[0].id)
  }, [venues, venueId])

  const label = `${format(parseISO(weekStart), 'd MMM')} – ${format(parseISO(weekEnd), 'd MMM yyyy')}`

  return (
    <div className="p-3 pb-8 space-y-3">
      {venues.length > 0 && (
        <select value={venueId} onChange={e => setVenueId(e.target.value)}
          className="w-full border rounded-lg px-3 py-2 text-sm bg-background min-h-[44px] touch-manipulation">
          {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
      )}

      <div className="flex items-center gap-2">
        <button type="button" onClick={() => shift(-1)} aria-label="Previous week"
          className="h-11 w-11 shrink-0 rounded-lg border flex items-center justify-center touch-manipulation hover:bg-muted">
          <ChevronLeft className="w-5 h-5" />
        </button>
        <div className="relative flex-1 min-w-0">
          <button type="button" className="w-full h-11 px-3 text-sm font-medium rounded-lg border touch-manipulation text-center truncate">
            {weekStart === thisWeek ? `This week · ${label}` : label}
          </button>
          <input type="date" value={weekStart} aria-label="Jump to a week" onClick={openPicker}
            onChange={e => e.target.value && setWeekStart(getMonday(parseISO(e.target.value)))}
            className="absolute inset-0 opacity-0 cursor-pointer w-full" />
        </div>
        <button type="button" onClick={() => shift(1)} aria-label="Next week"
          className="h-11 w-11 shrink-0 rounded-lg border flex items-center justify-center touch-manipulation hover:bg-muted">
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>
      {weekStart !== thisWeek && (
        <button type="button" onClick={() => setWeekStart(thisWeek)}
          className="w-full h-10 rounded-lg text-sm text-primary font-medium touch-manipulation hover:bg-muted">
          Back to this week
        </button>
      )}

      {venueId && <WeekExpensesPanel venueId={venueId} weekStart={weekStart} />}
    </div>
  )
}
