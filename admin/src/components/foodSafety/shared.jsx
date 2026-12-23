// src/components/foodSafety/shared.jsx
//
// Pieces shared between the Food safety page's own tabs and the H&S
// Dashboard's widgets — both need the exact same equipment ×
// capture-time grid, delivery/hold/cooking check logs and their
// logging forms, so they live here once rather than being copied.

import { useState, useEffect, useRef, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, X, AlertTriangle, Check, Minus, Trash2, GripVertical, Sparkles } from 'lucide-react'
import {
  DndContext, closestCenter, PointerSensor, TouchSensor, useSensor, useSensors,
} from '@dnd-kit/core'
import {
  SortableContext, verticalListSortingStrategy, useSortable, arrayMove,
} from '@dnd-kit/sortable'
import { restrictToVerticalAxis, restrictToParentElement } from '@dnd-kit/modifiers'
import { CSS } from '@dnd-kit/utilities'
import { format } from 'date-fns'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice, ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { useFormFill, FilledMark, PepperMark, FILLED_CLASS, filledClass } from '@/components/forms/fill'

const AUTOSAVE_DEBOUNCE_MS = 600

// Food safety logs = View: readings are shown, nothing can be logged or
// changed (the API refuses it too). Use logs and corrects readings, deliveries
// and corrective actions; deleting a cooking reading and the setup (H&S
// settings) need Manage.
function useFoodSafetyReadOnly() {
  return !usePermission('food_safety').canUse
}

// A logged reading as plain text, coloured like the editable cell (red =
// out of range with no corrective action, amber = out of range, actioned).
function ReadingDisplay({ log }) {
  const out = log?.is_within_range === false
  return (
    <span title={out && log.corrective_action ? `Out of range — corrective action logged: ${log.corrective_action}` : undefined}
      className={cn(
        'inline-flex w-16 items-center justify-center text-sm font-semibold border rounded-lg px-1 py-2 min-h-[40px] bg-muted/30',
        out && !log.corrective_action && 'border-red-400 bg-red-50 text-red-700',
        out && log.corrective_action && 'border-amber-300 bg-amber-50 text-amber-700',
      )}>
      {log?.temperature_c != null ? String(log.temperature_c) : '—'}
    </span>
  )
}

// Same detection used by NewBookingModal's covers stepper — some touch
// devices' native on-screen keyboard doesn't reliably appear for a
// text/number input (confirmed absent entirely on some Linux/Chrome
// tablet builds; this is a platform limitation outside a web app's
// control, not something inputMode can fix). TempCell/HoldCell fall back
// to this same custom keypad pattern rather than depending on the OS.
const IS_TOUCH = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0

// Full-screen centred modal (not an anchored popover) so it's never
// clipped by the temp-check table's own scroll container regardless of
// which row/column it's opened from. Supports one optional decimal place
// and a leading minus sign (freezer readings run negative).
export function TempKeypadModal({ label, initialValue, onConfirm, onClose }) {
  const [draft, setDraft] = useState(initialValue != null && initialValue !== '' ? String(initialValue) : '')

  function press(key) {
    if (key === '±') {
      setDraft(v => v.startsWith('-') ? v.slice(1) : (v ? `-${v}` : '-'))
    } else if (key === '.') {
      setDraft(v => v.includes('.') ? v : (v === '' || v === '-' ? `${v}0.` : `${v}.`))
    } else {
      setDraft(v => (v === '0' ? key : v + key))
    }
  }
  function backspace() { setDraft(v => v.slice(0, -1)) }
  function confirm() {
    const n = parseFloat(draft)
    onConfirm(Number.isNaN(n) ? null : n)
  }

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '±', '0', '.']

  return (
    <div className="fixed inset-0 bg-black/40 z-[100] flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-background rounded-2xl shadow-2xl w-full max-w-xs p-5" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <p className="text-sm font-medium text-muted-foreground truncate">{label}</p>
          <button type="button" onClick={onClose} className="p-1.5 rounded hover:bg-accent shrink-0"><X className="w-4 h-4" /></button>
        </div>
        <div className="text-center text-3xl font-bold mb-3 py-2 rounded-xl bg-muted/40 min-h-[3rem] flex items-center justify-center">
          {draft !== '' ? `${draft}°C` : <span className="text-muted-foreground text-2xl">—</span>}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {keys.map(k => (
            <button key={k} type="button" onClick={() => press(k)}
              className="h-14 rounded-xl text-xl font-medium border hover:bg-accent active:scale-95 transition-all touch-manipulation select-none">
              {k}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2 mt-2">
          <button type="button" onClick={backspace}
            className="h-14 rounded-xl text-xl font-medium border text-destructive hover:bg-destructive/10 active:scale-95 transition-all touch-manipulation">
            ⌫
          </button>
          <button type="button" onClick={confirm}
            className="h-14 rounded-xl text-base font-medium border bg-primary text-primary-foreground border-primary active:scale-95 transition-all touch-manipulation">
            Confirm
          </button>
        </div>
      </div>
    </div>
  )
}

export const TYPE_LABELS = {
  fridge: 'Fridge', freezer: 'Freezer', hot_hold: 'Hot hold',
  cold_hold: 'Cold hold', other: 'Other',
}

export function timeLabel(t) {
  return t ? t.slice(0, 5) : ''
}

export function Badge({ ok, children }) {
  return (
    <span className={cn(
      'inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium',
      ok === true  && 'bg-green-100 text-green-800',
      ok === false && 'bg-red-100 text-red-800',
      ok == null   && 'bg-slate-100 text-slate-600',
    )}>
      {ok === true && <Check className="w-3 h-3" />}
      {ok === false && <AlertTriangle className="w-3 h-3" />}
      {children}
    </span>
  )
}

// One equipment × capture-time cell: pre-filled with today's already-logged
// reading (if any) and always directly editable — no modal, no save button.
// Plus/minus steppers either side for tablet use; any change (typing or a
// stepper tap) autosaves after a short debounce, and immediately on blur —
// including out-of-range values, which save immediately with no popup.
// A reading that's out of range and still missing a corrective action is
// flagged red; once a corrective action has been recorded (via the
// end-of-day review, see EndOfDayReview below) it's flagged amber instead,
// so the "still needs attention" cases stay visually distinct.
// In a form sheet Pepper filled (components/forms/fill.jsx), `proposed` is
// the reading the person said: shown marked, saved only when they press OK or
// change it, never by being placed.
export function TempCell({ equipment, captureTime, existingLog, onSave, isSaving, readOnly, proposed = null, fill = null, fillKey = null }) {
  const pending = proposed != null && !!fill && fill.filled(fillKey)
  const pendingRef = useRef(pending)
  pendingRef.current = pending
  // Pre-fill with the lower end of the equipment's normal range (rather
  // than leaving the field blank behind a ghost placeholder) so the
  // operator starts from a plausible passing reading and only needs to
  // nudge the +/- steppers or overtype it — this is a display default
  // only, nothing is saved until the field is actually touched (typed
  // into, stepped, or blurred), so an untouched cell still has no log row.
  const [value, setValue] = useState(() => pending ? String(proposed)
    : existingLog?.temperature_c != null ? String(existingLog.temperature_c)
      : (equipment.min_temp_c != null ? String(equipment.min_temp_c) : ''))
  const timerRef = useRef(null)

  // Resync from the server value after a save round-trips — but never
  // while the operator is mid-edit, since this effect only fires when the
  // *existing log itself* changes, nor over Pepper's reading still waiting.
  useEffect(() => {
    if (pendingRef.current) return
    setValue(existingLog?.temperature_c != null ? String(existingLog.temperature_c)
      : (equipment.min_temp_c != null ? String(equipment.min_temp_c) : ''))
  }, [existingLog?.id, existingLog?.temperature_c, equipment.min_temp_c])

  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current) }, [])

  function attemptSave(raw) {
    if (raw === '') return
    const temp = Number(raw)
    if (Number.isNaN(temp)) return
    if (pendingRef.current) fill.clear(fillKey)
    onSave({
      venue_id: equipment.venue_id,
      equipment_id: equipment.id,
      capture_time_id: captureTime?.id ?? null,
      temperature_c: temp,
      // Carry forward any corrective action already on this slot (e.g. from
      // the end-of-day review) rather than wiping it out on every re-touch
      // of the stepper — a plain autosave here isn't the place to collect
      // a fresh one.
      corrective_action: existingLog?.corrective_action ?? null,
      notes: existingLog?.notes ?? null,
    })
  }

  function scheduleSave(raw) {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => attemptSave(raw), AUTOSAVE_DEBOUNCE_MS)
  }

  function flushSave() {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null }
    attemptSave(value)
  }

  function bump(delta) {
    const current = value === '' ? (equipment.target_temp_c ?? 0) : Number(value)
    const next = String(Math.round((current + delta) * 10) / 10)
    setValue(next)
    scheduleSave(next)
  }

  const isCurrentReading = value === (existingLog?.temperature_c != null ? String(existingLog.temperature_c) : '')
  const unresolved = isCurrentReading && existingLog?.is_within_range === false && !existingLog?.corrective_action
  const resolved   = isCurrentReading && existingLog?.is_within_range === false && !!existingLog?.corrective_action
  const [showKeypad, setShowKeypad] = useState(false)
  const cellClass = cn(
    'w-16 text-center text-sm font-semibold border rounded-lg px-1 py-2 bg-background min-h-[40px] touch-manipulation',
    unresolved && 'border-red-400 bg-red-50 text-red-700',
    resolved && 'border-amber-300 bg-amber-50 text-amber-700',
    pending && FILLED_CLASS,
    isSaving && 'opacity-60',
  )
  const cellTitle = resolved ? `Out of range — corrective action logged: ${existingLog.corrective_action}` : undefined
  if (readOnly) return <ReadingDisplay log={existingLog} />

  return (
    <div className="flex flex-col items-start gap-1">
    <div className="flex items-center gap-1">
      <button type="button" onClick={() => bump(-0.5)}
        className="w-10 h-10 shrink-0 rounded-lg border flex items-center justify-center hover:bg-accent touch-manipulation"
        aria-label={`Decrease ${equipment.name} temperature`}>
        <Minus className="w-4 h-4" />
      </button>
      {/* Some touch devices (confirmed on at least one Linux/Chrome tablet
          build) never bring up their on-screen keyboard for a text/number
          input — a platform limitation outside this app's control. Route
          touch devices through the same custom keypad already used for
          covers entry instead of depending on the OS keyboard. */}
      {IS_TOUCH ? (
        <button type="button" onClick={() => setShowKeypad(true)} title={cellTitle} className={cellClass}>
          {value !== '' ? value : '—'}
        </button>
      ) : (
        <input type="number" step="0.1" inputMode="decimal" value={value}
          onChange={e => { setValue(e.target.value); scheduleSave(e.target.value) }}
          onBlur={flushSave}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
          title={cellTitle}
          className={cellClass} />
      )}
      <button type="button" onClick={() => bump(0.5)}
        className="w-10 h-10 shrink-0 rounded-lg border flex items-center justify-center hover:bg-accent touch-manipulation"
        aria-label={`Increase ${equipment.name} temperature`}>
        <Plus className="w-4 h-4" />
      </button>
      {showKeypad && (
        <TempKeypadModal
          label={`${equipment.name}${captureTime ? ` — ${captureTime.label || timeLabel(captureTime.time_of_day)}` : ''}`}
          initialValue={value}
          onConfirm={n => {
            const s = n == null ? '' : String(n)
            setValue(s)
            if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null }
            attemptSave(s)
            setShowKeypad(false)
          }}
          onClose={() => setShowKeypad(false)}
        />
      )}
    </div>
    <FilledMark fill={fill} k={fillKey} has={pending} onAccept={() => attemptSave(value)} />
    </div>
  )
}

// Full equipment × capture-time grid for one venue/date — the entire "Today"
// experience (data fetching, inline entry) as a single drop-in component.
// Out-of-range readings save immediately, same as any other value — a
// corrective action can be attached later via EndOfDayReview rather than
// gating the save itself. Used by the Food safety page's Today tab and by
// the H&S Dashboard's temperature-check widget card.
export function TempChecksTable({ venueId, date, emptyState, showType = true }) {
  const api = useApi()
  const qc = useQueryClient()
  const readOnly = useFoodSafetyReadOnly()
  // Pepper's readings in a form sheet (components/forms/fill.jsx), by fridge and check time.
  const fill = useFormFill()
  const proposalOf = (eqId, ctId) => (fill?.values?.readings || [])
    .find(r => r.equipment_id === eqId && (r.capture_time_id ?? null) === (ctId ?? null))

  const enabled = !!venueId

  const { data: equipment = [], isLoading } = useQuery({
    queryKey: ['fs-equipment', venueId],
    queryFn: () => api.get(`/food-safety/equipment?venue_id=${venueId}`),
    enabled,
  })
  const { data: captureTimes = [] } = useQuery({
    queryKey: ['fs-capture-times', venueId],
    queryFn: () => api.get(`/food-safety/capture-times?venue_id=${venueId}`),
    enabled,
  })
  const { data: tempLogs = [] } = useQuery({
    queryKey: ['fs-temp-logs', venueId, date],
    queryFn: () => api.get(`/food-safety/temp-logs?venue_id=${venueId}&date=${date}`),
    enabled,
  })

  const createTemp = useMutation({
    mutationFn: body => api.post('/food-safety/temp-logs', body),
    onSuccess: (_, body) => {
      qc.invalidateQueries({ queryKey: ['fs-temp-logs', venueId, date] })
      const eq = equipment.find(e => e.id === body.equipment_id)
      fill?.saved((eq?.name || 'Reading') + ' ' + body.temperature_c + '°C')
    },
  })

  if (!enabled) return null
  if (isLoading) return <p className="text-sm text-muted-foreground py-8 text-center">Loading…</p>
  if (equipment.length === 0) {
    return emptyState ?? <p className="text-sm text-muted-foreground py-8 text-center">No equipment configured for this venue yet.</p>
  }

  // One column per configured capture time (Food safety → Equipment tab sets
  // these up — any label, any number, e.g. 8AM/12PM/4PM/10PM). With none
  // configured, fall back to a single ad-hoc "Today" column.
  const columns = captureTimes.length > 0 ? captureTimes : [null]

  return (
    <div className="border rounded-xl overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 border-b">
          <tr>
            <th className="text-left px-4 py-3 font-medium text-muted-foreground sticky left-0 bg-muted max-w-[110px] sm:max-w-none">Equipment</th>
            {showType && <th className="text-left px-4 py-3 font-medium text-muted-foreground hidden sm:table-cell">Type</th>}
            <th className="text-left px-4 py-3 font-medium text-muted-foreground hidden sm:table-cell">Range</th>
            {columns.map(ct => (
              <th key={ct?.id ?? 'adhoc'} className="text-left px-4 py-3 font-medium text-muted-foreground whitespace-nowrap">
                {ct ? <>{ct.label}<span className="block font-normal text-[11px]">{timeLabel(ct.time_of_day)}</span></> : 'Today'}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {equipment.map(eq => (
            <tr key={eq.id} className="border-b last:border-0">
              <td className="px-4 py-3 font-medium sticky left-0 bg-background whitespace-normal break-words max-w-[110px] sm:max-w-none sm:whitespace-nowrap">{eq.name}</td>
              {showType && <td className="px-4 py-3 text-muted-foreground hidden sm:table-cell">{TYPE_LABELS[eq.equipment_type]}</td>}
              <td className="px-4 py-3 text-muted-foreground text-xs whitespace-nowrap hidden sm:table-cell">
                {eq.min_temp_c ?? '—'} … {eq.max_temp_c ?? '—'}°C
              </td>
              {columns.map(ct => {
                const existingLog = tempLogs.find(l => l.equipment_id === eq.id
                  && (ct ? l.capture_time_id === ct.id : l.capture_time_id == null))
                return (
                  <td key={ct?.id ?? 'adhoc'} className="px-3 py-2">
                    <TempCell
                      equipment={eq}
                      captureTime={ct}
                      existingLog={existingLog}
                      onSave={body => createTemp.mutate(body)}
                      isSaving={createTemp.isPending}
                      readOnly={readOnly}
                      proposed={proposalOf(eq.id, ct?.id)?.temp ?? null}
                      fill={fill}
                      fillKey={'readings:' + eq.id + ':' + (ct?.id ?? '')}
                    />
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ── Delivery checks ─────────────────────────────────────────────

// In a form sheet Pepper filled (fill, components/forms/fill.jsx) it starts
// from Pepper's values (supplier, product_temp, accepted, corrective_action,
// notes), each marked until the person changes it or presses OK.
export function DeliveryModal({ venueId, onClose, onSave, isSaving, fill = null }) {
  const v = fill?.values || {}
  const [vendor, setVendor] = useState(v.supplier ?? '')
  const [packaging, setPackaging] = useState(true)
  const [damage, setDamage] = useState(true)
  const [quality, setQuality] = useState(true)
  const [tempOk, setTempOk] = useState(true)
  const [prodTemp, setProdTemp] = useState(v.product_temp != null ? String(v.product_temp) : '')
  const [accepted, setAccepted] = useState(v.accepted ?? true)
  const [action, setAction] = useState(v.corrective_action ?? '')
  const [notes, setNotes] = useState(v.notes ?? '')
  // A field the person changes loses Pepper's mark, and goes into the draft.
  const edit = (key, set, asValue = x => x) => x => { set(x); fill?.clear(key); fill?.change(key, asValue(x)) }
  const has = key => v[key] !== undefined && v[key] !== null

  function submit(e) {
    e.preventDefault()
    if (!vendor.trim()) return
    onSave({
      venue_id: venueId,
      vendor_name: vendor.trim(),
      packaging_ok: packaging,
      damage_ok: damage,
      quality_ok: quality,
      temp_ok: tempOk,
      product_temp_c: prodTemp !== '' ? Number(prodTemp) : null,
      accepted,
      corrective_action: action.trim() || null,
      notes: notes.trim() || null,
    })
  }

  const Tick = ({ label, value, onChange }) => (
    <label className="flex items-center gap-2 text-sm cursor-pointer">
      <input type="checkbox" checked={value} onChange={e => onChange(e.target.checked)} className="rounded" />
      {label}
    </label>
  )

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div className="bg-background rounded-xl shadow-xl w-full max-w-md max-h-[90vh] overflow-y-auto p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">Delivery check</h2>
          <button type="button" onClick={onClose} className="p-1.5 rounded hover:bg-accent"><X className="w-4 h-4" /></button>
        </div>
        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="flex flex-wrap items-center gap-2 text-sm font-medium mb-1">Vendor * <FilledMark fill={fill} k="supplier" has={has('supplier')} /></label>
            <input value={vendor} onChange={e => edit('supplier', setVendor)(e.target.value)} required
              className={cn('w-full border rounded px-3 py-2 text-sm bg-background min-h-[44px]', filledClass(fill, 'supplier', has('supplier')))} placeholder="Supplier name" />
          </div>
          <div className="space-y-2 border rounded p-3">
            <p className="text-xs font-medium text-muted-foreground uppercase">Quality ticks</p>
            <Tick label="Packaging OK" value={packaging} onChange={setPackaging} />
            <Tick label="No damage" value={damage} onChange={setDamage} />
            <Tick label="Quality OK" value={quality} onChange={setQuality} />
            <Tick label="Temperature OK" value={tempOk} onChange={setTempOk} />
          </div>
          <div>
            <label className="flex flex-wrap items-center gap-2 text-sm font-medium mb-1">Product temp °C <FilledMark fill={fill} k="product_temp" has={has('product_temp')} /></label>
            <input type="number" step="0.1" value={prodTemp}
              onChange={e => edit('product_temp', setProdTemp, x => (x === '' ? null : Number(x)))(e.target.value)}
              className={cn('w-full border rounded px-3 py-2 text-sm bg-background min-h-[44px]', filledClass(fill, 'product_temp', has('product_temp')))} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className={cn('flex items-center gap-2 text-sm cursor-pointer rounded px-1', filledClass(fill, 'accepted', has('accepted')))}>
              <input type="checkbox" checked={accepted} onChange={e => edit('accepted', setAccepted)(e.target.checked)} className="rounded" />
              Accepted
            </label>
            <FilledMark fill={fill} k="accepted" has={has('accepted')} />
          </div>
          <div>
            <label className="flex flex-wrap items-center gap-2 text-sm font-medium mb-1">Corrective action <FilledMark fill={fill} k="corrective_action" has={has('corrective_action')} /></label>
            <input value={action} onChange={e => edit('corrective_action', setAction)(e.target.value)}
              className={cn('w-full border rounded px-3 py-2 text-sm bg-background min-h-[44px]', filledClass(fill, 'corrective_action', has('corrective_action')))} />
          </div>
          <div>
            <label className="flex flex-wrap items-center gap-2 text-sm font-medium mb-1">Notes <FilledMark fill={fill} k="notes" has={has('notes')} /></label>
            <textarea value={notes} onChange={e => edit('notes', setNotes)(e.target.value)} rows={2}
              className={cn('w-full border rounded px-3 py-2 text-sm bg-background resize-none', filledClass(fill, 'notes', has('notes')))} />
          </div>
          <div className="flex gap-2 pt-2">
            <button type="submit" disabled={isSaving || !vendor.trim()}
              className="flex-1 bg-primary text-primary-foreground rounded px-4 py-2 text-sm font-medium min-h-[44px] disabled:opacity-50">
              {isSaving ? 'Saving…' : 'Save check'}
            </button>
            <button type="button" onClick={onClose} className="px-4 py-2 border rounded text-sm min-h-[44px]">Cancel</button>
          </div>
        </form>
      </div>
    </div>
  )
}

// Delivery log for one venue/date, with its own "New check" trigger — the
// entire delivery-checks experience as a single drop-in component. Used by
// the Food safety page's Deliveries tab and the H&S Dashboard's delivery
// widget.
export function DeliveryChecksPanel({ venueId, date, emptyState }) {
  const api = useApi()
  const qc = useQueryClient()
  const readOnly = useFoodSafetyReadOnly()
  // In a form sheet with Pepper's values (or a draft), the new check opens with them.
  const fill = useFormFill()
  const [showModal, setShowModal] = useState(false)
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current || readOnly || !fill || !Object.keys(fill.values).length) return
    opened.current = true
    setShowModal(true)
  }, [readOnly, fill])

  const enabled = !!venueId
  const { data: deliveries = [], isLoading } = useQuery({
    queryKey: ['fs-deliveries', venueId, date],
    queryFn: () => api.get(`/food-safety/deliveries?venue_id=${venueId}&date=${date}`),
    enabled,
  })

  const createDelivery = useMutation({
    // The panel's own day: without it the route takes the server's (UTC) date.
    mutationFn: body => api.post('/food-safety/deliveries', { delivery_date: date, ...body }),
    onSuccess: (_, body) => {
      qc.invalidateQueries({ queryKey: ['fs-deliveries', venueId, date] })
      setShowModal(false)
      fill?.saved(body.vendor_name + ': ' + (body.accepted ? 'accepted' : 'rejected') +
        (body.product_temp_c != null ? ', ' + body.product_temp_c + '°C' : ''))
    },
  })

  if (!enabled) return null

  return (
    <>
      <div className="flex justify-between items-center mb-3 gap-2">
        <p className="text-xs text-muted-foreground">{deliveries.length} logged today</p>
        {!readOnly && (
          <button type="button" onClick={() => setShowModal(true)}
            className="inline-flex items-center gap-1.5 bg-primary text-primary-foreground rounded-lg px-3 py-2 text-xs font-medium min-h-[36px] touch-manipulation">
            <Plus className="w-3.5 h-3.5" /> New check
          </button>
        )}
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground py-6 text-center">Loading…</p>
      ) : deliveries.length === 0 ? (
        emptyState ?? <p className="text-sm text-muted-foreground py-6 text-center">No deliveries logged for this date.</p>
      ) : (
        <div className="border rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 border-b">
              <tr>
                <th className="text-left px-4 py-3 font-medium text-muted-foreground">Vendor</th>
                <th className="text-left px-4 py-3 font-medium text-muted-foreground">Checks</th>
                <th className="text-left px-4 py-3 font-medium text-muted-foreground">Temp</th>
                <th className="text-left px-4 py-3 font-medium text-muted-foreground">Status</th>
              </tr>
            </thead>
            <tbody>
              {deliveries.map(d => (
                <tr key={d.id} className="border-b last:border-0">
                  <td className="px-4 py-3 font-medium">{d.vendor_name}</td>
                  <td className="px-4 py-3 text-xs space-x-1">
                    <Badge ok={d.packaging_ok}>Pkg</Badge>
                    <Badge ok={d.damage_ok}>Dmg</Badge>
                    <Badge ok={d.quality_ok}>Qty</Badge>
                    <Badge ok={d.temp_ok}>T°</Badge>
                  </td>
                  <td className="px-4 py-3">{d.product_temp_c != null ? `${d.product_temp_c}°C` : '—'}</td>
                  <td className="px-4 py-3">
                    <Badge ok={d.accepted}>{d.accepted ? 'Accepted' : 'Rejected'}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showModal && (
        <DeliveryModal
          venueId={venueId}
          onClose={() => setShowModal(false)}
          onSave={body => createDelivery.mutate(body)}
          isSaving={createDelivery.isPending}
          fill={fill}
        />
      )}
    </>
  )
}

function mondayOf(dateStr) {
  const d = new Date(dateStr + 'T00:00:00Z')
  const day = d.getUTCDay() // 0=Sun..6=Sat
  const diff = (day === 0 ? -6 : 1) - day
  d.setUTCDate(d.getUTCDate() + diff)
  return d.toISOString().slice(0, 10)
}
function addDaysISO(dateStr, days) {
  const d = new Date(dateStr + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

// A delivery's date as YYYY-MM-DD, whatever shape the API sent it in.
function deliveryDay(d) {
  return String(d.delivery_date || '').slice(0, 10)
}

function emptyDeliveryForm(date) {
  return {
    id: null, delivery_date: date, vendor_name: '',
    packaging_ok: true, damage_ok: true, quality_ok: true, temp_ok: true,
    product_temp_c: '', accepted: true, corrective_action: '', notes: '',
  }
}

function DeliveryTick({ label, value, onChange }) {
  return (
    <label className="flex items-center gap-2 text-sm cursor-pointer touch-manipulation min-h-[36px]">
      <input type="checkbox" checked={value} onChange={e => onChange(e.target.checked)} className="rounded w-4 h-4" />
      {label}
    </label>
  )
}

// Full delivery-checks experience for one venue: an always-visible entry
// form (new or editing) on the left, and the current week's logged
// deliveries on the right — clicking one loads it into the form so it can
// be corrected without re-typing everything. Replaces the old
// modal-per-entry flow for the Food safety page's Deliveries tab
// (DeliveryChecksPanel/DeliveryModal above stay as they are, still used by
// the H&S Dashboard's compact delivery-checks widget).
export function DeliveryChecksBoard({ venueId, date }) {
  const api = useApi()
  const qc = useQueryClient()
  const readOnly = useFoodSafetyReadOnly()
  const [form, setForm] = useState(() => emptyDeliveryForm(date))

  const weekStart = mondayOf(date)
  const weekEnd = addDaysISO(weekStart, 6)

  const enabled = !!venueId
  const { data: deliveries = [], isLoading } = useQuery({
    queryKey: ['fs-deliveries-week', venueId, weekStart],
    queryFn: () => api.get(`/food-safety/deliveries?venue_id=${venueId}&from=${weekStart}&to=${weekEnd}&limit=200`),
    enabled,
  })

  const createDelivery = useMutation({
    mutationFn: body => api.post('/food-safety/deliveries', body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['fs-deliveries-week', venueId, weekStart] })
      setForm(emptyDeliveryForm(date))
    },
  })
  const updateDelivery = useMutation({
    mutationFn: ({ id, ...body }) => api.patch(`/food-safety/deliveries/${id}`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['fs-deliveries-week', venueId, weekStart] }),
  })

  // Re-anchor to the newly selected date's week whenever the page's date
  // picker moves — but never clobber an in-progress edit or partially
  // filled new entry.
  useEffect(() => {
    setForm(f => (f.id ? f : emptyDeliveryForm(date)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date])

  if (!enabled) return null

  function loadIntoForm(d) {
    setForm({
      id: d.id, delivery_date: deliveryDay(d), vendor_name: d.vendor_name,
      packaging_ok: d.packaging_ok, damage_ok: d.damage_ok, quality_ok: d.quality_ok, temp_ok: d.temp_ok,
      product_temp_c: d.product_temp_c ?? '', accepted: d.accepted,
      corrective_action: d.corrective_action ?? '', notes: d.notes ?? '',
    })
  }

  function submit(e) {
    e.preventDefault()
    if (!form.vendor_name.trim()) return
    const body = {
      venue_id: venueId,
      delivery_date: form.delivery_date,
      vendor_name: form.vendor_name.trim(),
      packaging_ok: form.packaging_ok,
      damage_ok: form.damage_ok,
      quality_ok: form.quality_ok,
      temp_ok: form.temp_ok,
      product_temp_c: form.product_temp_c !== '' ? Number(form.product_temp_c) : null,
      accepted: form.accepted,
      corrective_action: form.corrective_action.trim() || null,
      notes: form.notes.trim() || null,
    }
    if (form.id) updateDelivery.mutate({ id: form.id, ...body })
    else createDelivery.mutate(body)
  }

  const isSaving = createDelivery.isPending || updateDelivery.isPending
  const isEditing = !!form.id

  return (
    <div className="flex flex-col lg:flex-row gap-4">
      <form onSubmit={submit} className="flex-1 min-w-0 border rounded-xl p-4 space-y-3 h-fit">
        {readOnly && <ReadOnlyNotice what="delivery checks" />}
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-sm">
            {readOnly
              ? (isEditing ? form.vendor_name || 'Delivery' : 'Tap a delivery to see its check')
              : isEditing ? `Editing — ${form.vendor_name || 'delivery'}` : 'New delivery check'}
          </h3>
          {isEditing && !readOnly && (
            <button type="button" onClick={() => setForm(emptyDeliveryForm(date))} className="text-xs text-muted-foreground hover:underline touch-manipulation">
              Cancel edit
            </button>
          )}
        </div>
        <ReadOnlyFieldset disabled={readOnly} className="space-y-3">
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium mb-1">Date *</label>
            <input type="date" value={form.delivery_date} required
              onChange={e => setForm(f => ({ ...f, delivery_date: e.target.value }))}
              className="w-full border rounded px-3 py-2 text-sm bg-background min-h-[44px]" />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Vendor *</label>
            <input value={form.vendor_name} required placeholder="Supplier name"
              onChange={e => setForm(f => ({ ...f, vendor_name: e.target.value }))}
              className="w-full border rounded px-3 py-2 text-sm bg-background min-h-[44px]" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 border rounded p-3">
          <DeliveryTick label="Packaging OK" value={form.packaging_ok} onChange={v => setForm(f => ({ ...f, packaging_ok: v }))} />
          <DeliveryTick label="No damage" value={form.damage_ok} onChange={v => setForm(f => ({ ...f, damage_ok: v }))} />
          <DeliveryTick label="Quality OK" value={form.quality_ok} onChange={v => setForm(f => ({ ...f, quality_ok: v }))} />
          <DeliveryTick label="Temperature OK" value={form.temp_ok} onChange={v => setForm(f => ({ ...f, temp_ok: v }))} />
        </div>
        <div className="grid sm:grid-cols-2 gap-3 items-end">
          <div>
            <label className="block text-sm font-medium mb-1">Product temp °C</label>
            <input type="number" step="0.1" value={form.product_temp_c}
              onChange={e => setForm(f => ({ ...f, product_temp_c: e.target.value }))}
              className="w-full border rounded px-3 py-2 text-sm bg-background min-h-[44px]" />
          </div>
          <div className="pb-2.5">
            <DeliveryTick label="Accepted" value={form.accepted} onChange={v => setForm(f => ({ ...f, accepted: v }))} />
          </div>
        </div>
        <div>
          <label className="block text-sm font-medium mb-1">Corrective action</label>
          <input value={form.corrective_action}
            onChange={e => setForm(f => ({ ...f, corrective_action: e.target.value }))}
            className="w-full border rounded px-3 py-2 text-sm bg-background min-h-[44px]" />
        </div>
        <div>
          <label className="block text-sm font-medium mb-1">Notes</label>
          <textarea value={form.notes} rows={2}
            onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
            className="w-full border rounded px-3 py-2 text-sm bg-background resize-none" />
        </div>
        </ReadOnlyFieldset>
        {!readOnly && (
          <button type="submit" disabled={isSaving || !form.vendor_name.trim()}
            className="w-full bg-primary text-primary-foreground rounded-lg px-4 py-2 text-sm font-medium min-h-[44px] disabled:opacity-50 touch-manipulation">
            {isSaving ? 'Saving…' : isEditing ? 'Save changes' : 'Log delivery'}
          </button>
        )}
      </form>

      <div className="lg:w-80 shrink-0 border rounded-xl p-3 space-y-2 max-h-[640px] overflow-y-auto">
        <p className="text-xs font-semibold text-muted-foreground uppercase">
          This week · {format(new Date(weekStart + 'T12:00:00'), 'd MMM')}–{format(new Date(weekEnd + 'T12:00:00'), 'd MMM')}
        </p>
        {isLoading ? (
          <p className="text-sm text-muted-foreground py-4 text-center">Loading…</p>
        ) : deliveries.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4 text-center">No deliveries logged this week.</p>
        ) : (
          <ul className="space-y-1.5">
            {deliveries.map(d => (
              <li key={d.id}>
                <button type="button" onClick={() => loadIntoForm(d)}
                  className={cn(
                    'w-full text-left flex items-center justify-between gap-2 text-sm border rounded-lg px-3 py-2 touch-manipulation hover:bg-accent min-h-[44px]',
                    form.id === d.id && 'border-primary bg-primary/5',
                  )}>
                  <span className="min-w-0">
                    <span className="block font-medium truncate">{d.vendor_name}</span>
                    <span className="block text-[11px] text-muted-foreground">{format(new Date(deliveryDay(d) + 'T12:00:00'), 'EEE d MMM')}</span>
                  </span>
                  <Badge ok={d.accepted}>{d.accepted ? 'OK' : 'Rejected'}</Badge>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

// ── Hot / cold hold checks ───────────────────────────────────────
//
// "Fridges-style" setup — named stations with their own target/min/max,
// kept as their own tab/concept rather than folded into fs_equipment.
// HoldCell/HoldChecksTable mirror TempCell/TempChecksTable exactly, just
// posting station_id instead of equipment_id — a deliberate small
// duplication (see CLAUDE.md's architecture notes) rather than a shared
// abstraction, since Holds is meant to stay organisationally distinct
// from Equipment even though the interaction pattern is identical.

export const HOLD_TYPE_LABELS = { hot_hold: 'Hot hold', cold_hold: 'Cold hold' }

export function HoldStationModal({ initial, venueId, onClose, onSave, isSaving }) {
  const DEFAULTS = {
    hot_hold:  { target: 63, min: 63, max: 100 },
    cold_hold: { target: 5,  min: -2, max: 8 },
  }
  const [name, setName] = useState(initial?.name ?? '')
  const [holdType, setHoldType] = useState(initial?.hold_type ?? 'hot_hold')
  const [target, setTarget] = useState(initial?.target_temp_c ?? DEFAULTS.hot_hold.target)
  const [min, setMin] = useState(initial?.min_temp_c ?? DEFAULTS.hot_hold.min)
  const [max, setMax] = useState(initial?.max_temp_c ?? DEFAULTS.hot_hold.max)
  const [location, setLocation] = useState(initial?.location ?? '')
  const [notes, setNotes] = useState(initial?.notes ?? '')

  function applyType(t) {
    setHoldType(t)
    const d = DEFAULTS[t]
    setTarget(d.target)
    setMin(d.min)
    setMax(d.max)
  }

  function submit(e) {
    e.preventDefault()
    if (!name.trim()) return
    onSave({
      venue_id: venueId,
      name: name.trim(),
      hold_type: holdType,
      target_temp_c: target != null && target !== '' ? Number(target) : null,
      min_temp_c: min != null && min !== '' ? Number(min) : null,
      max_temp_c: max != null && max !== '' ? Number(max) : null,
      location: location.trim() || null,
      notes: notes.trim() || null,
    })
  }

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div className="bg-background rounded-xl shadow-xl w-full max-w-md max-h-[90vh] overflow-y-auto p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">{initial ? 'Edit hold station' : 'Add hold station'}</h2>
          <button type="button" onClick={onClose} className="p-1.5 rounded hover:bg-accent"><X className="w-4 h-4" /></button>
        </div>
        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="block text-sm font-medium mb-1">Name *</label>
            <input value={name} onChange={e => setName(e.target.value)} required autoFocus
              className="w-full border rounded px-3 py-2 text-sm bg-background min-h-[44px]"
              placeholder="Bain-marie 1 / Salad bar" />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Type</label>
            <select value={holdType} onChange={e => applyType(e.target.value)}
              className="w-full border rounded px-3 py-2 text-sm bg-background min-h-[44px]">
              {Object.entries(HOLD_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-xs font-medium mb-1">Target °C</label>
              <input type="number" step="0.1" value={target ?? ''} onChange={e => setTarget(e.target.value)}
                className="w-full border rounded px-2 py-2 text-sm bg-background min-h-[44px]" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Min °C</label>
              <input type="number" step="0.1" value={min ?? ''} onChange={e => setMin(e.target.value)}
                className="w-full border rounded px-2 py-2 text-sm bg-background min-h-[44px]" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Max °C</label>
              <input type="number" step="0.1" value={max ?? ''} onChange={e => setMax(e.target.value)}
                className="w-full border rounded px-2 py-2 text-sm bg-background min-h-[44px]" />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Location</label>
            <input value={location} onChange={e => setLocation(e.target.value)}
              className="w-full border rounded px-3 py-2 text-sm bg-background min-h-[44px]"
              placeholder="Kitchen / Front counter" />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Notes</label>
            <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2}
              className="w-full border rounded px-3 py-2 text-sm bg-background resize-none" />
          </div>
          <div className="flex gap-2 pt-2">
            <button type="submit" disabled={isSaving || !name.trim()}
              className="flex-1 bg-primary text-primary-foreground rounded px-4 py-2 text-sm font-medium min-h-[44px] disabled:opacity-50">
              {isSaving ? 'Saving…' : 'Save'}
            </button>
            <button type="button" onClick={onClose} className="px-4 py-2 border rounded text-sm min-h-[44px]">Cancel</button>
          </div>
        </form>
      </div>
    </div>
  )
}

export function HoldCaptureTimeModal({ initial, venueId, onClose, onSave, isSaving }) {
  const [label, setLabel] = useState(initial?.label ?? '')
  const [time, setTime] = useState(initial ? timeLabel(initial.time_of_day) : '12:00')

  function submit(e) {
    e.preventDefault()
    if (!label.trim() || !time) return
    onSave({ venue_id: venueId, label: label.trim(), time_of_day: time })
  }

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div className="bg-background rounded-xl shadow-xl w-full max-w-sm p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">{initial ? 'Edit capture time' : 'Add capture time'}</h2>
          <button type="button" onClick={onClose} className="p-1.5 rounded hover:bg-accent"><X className="w-4 h-4" /></button>
        </div>
        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="block text-sm font-medium mb-1">Label *</label>
            <input value={label} onChange={e => setLabel(e.target.value)} required
              placeholder="e.g. Lunch service"
              className="w-full border rounded px-3 py-2 text-sm bg-background min-h-[44px]" autoFocus />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Time *</label>
            <input type="time" value={time} onChange={e => setTime(e.target.value)} required
              className="w-full border rounded px-3 py-2 text-sm bg-background min-h-[44px]" />
          </div>
          <div className="flex gap-2 pt-2">
            <button type="submit" disabled={isSaving || !label.trim()}
              className="flex-1 bg-primary text-primary-foreground rounded px-4 py-2 text-sm font-medium min-h-[44px] disabled:opacity-50">
              {isSaving ? 'Saving…' : 'Save'}
            </button>
            <button type="button" onClick={onClose} className="px-4 py-2 border rounded text-sm min-h-[44px]">Cancel</button>
          </div>
        </form>
      </div>
    </div>
  )
}

// One hold station × capture-time cell — identical interaction to TempCell
// (autosave on type/stepper, debounced, out-of-range saves immediately —
// see the note on TempCell) but posts station_id instead of equipment_id.
function HoldCell({ station, captureTime, existingLog, onSave, isSaving, readOnly, proposed = null, fill = null, fillKey = null }) {
  // Pepper's reading waits for OK or a change, as in TempCell.
  const pending = proposed != null && !!fill && fill.filled(fillKey)
  const pendingRef = useRef(pending)
  pendingRef.current = pending
  // Same lower-end-of-range pre-fill as TempCell — see its comment.
  const [value, setValue] = useState(() => pending ? String(proposed)
    : existingLog?.temperature_c != null ? String(existingLog.temperature_c)
      : (station.min_temp_c != null ? String(station.min_temp_c) : ''))
  const timerRef = useRef(null)

  useEffect(() => {
    if (pendingRef.current) return
    setValue(existingLog?.temperature_c != null ? String(existingLog.temperature_c)
      : (station.min_temp_c != null ? String(station.min_temp_c) : ''))
  }, [existingLog?.id, existingLog?.temperature_c, station.min_temp_c])

  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current) }, [])

  function attemptSave(raw) {
    if (raw === '') return
    const temp = Number(raw)
    if (Number.isNaN(temp)) return
    if (pendingRef.current) fill.clear(fillKey)
    onSave({
      venue_id: station.venue_id,
      station_id: station.id,
      capture_time_id: captureTime?.id ?? null,
      temperature_c: temp,
      corrective_action: existingLog?.corrective_action ?? null,
      notes: existingLog?.notes ?? null,
    })
  }

  function scheduleSave(raw) {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => attemptSave(raw), AUTOSAVE_DEBOUNCE_MS)
  }

  function flushSave() {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null }
    attemptSave(value)
  }

  function bump(delta) {
    const current = value === '' ? (station.target_temp_c ?? 0) : Number(value)
    const next = String(Math.round((current + delta) * 10) / 10)
    setValue(next)
    scheduleSave(next)
  }

  const isCurrentReading = value === (existingLog?.temperature_c != null ? String(existingLog.temperature_c) : '')
  const unresolved = isCurrentReading && existingLog?.is_within_range === false && !existingLog?.corrective_action
  const resolved   = isCurrentReading && existingLog?.is_within_range === false && !!existingLog?.corrective_action
  const [showKeypad, setShowKeypad] = useState(false)
  const cellClass = cn(
    'w-16 text-center text-sm font-semibold border rounded-lg px-1 py-2 bg-background min-h-[40px] touch-manipulation',
    unresolved && 'border-red-400 bg-red-50 text-red-700',
    resolved && 'border-amber-300 bg-amber-50 text-amber-700',
    pending && FILLED_CLASS,
    isSaving && 'opacity-60',
  )
  const cellTitle = resolved ? `Out of range — corrective action logged: ${existingLog.corrective_action}` : undefined
  if (readOnly) return <ReadingDisplay log={existingLog} />

  return (
    <div className="flex flex-col items-start gap-1">
    <div className="flex items-center gap-1">
      <button type="button" onClick={() => bump(-0.5)}
        className="w-10 h-10 shrink-0 rounded-lg border flex items-center justify-center hover:bg-accent touch-manipulation"
        aria-label={`Decrease ${station.name} temperature`}>
        <Minus className="w-4 h-4" />
      </button>
      {/* See TempCell's comment — same custom keypad fallback for touch
          devices whose on-screen keyboard doesn't reliably appear. */}
      {IS_TOUCH ? (
        <button type="button" onClick={() => setShowKeypad(true)} title={cellTitle} className={cellClass}>
          {value !== '' ? value : '—'}
        </button>
      ) : (
        <input type="number" step="0.1" inputMode="decimal" value={value}
          onChange={e => { setValue(e.target.value); scheduleSave(e.target.value) }}
          onBlur={flushSave}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
          title={cellTitle}
          className={cellClass} />
      )}
      <button type="button" onClick={() => bump(0.5)}
        className="w-10 h-10 shrink-0 rounded-lg border flex items-center justify-center hover:bg-accent touch-manipulation"
        aria-label={`Increase ${station.name} temperature`}>
        <Plus className="w-4 h-4" />
      </button>
      {showKeypad && (
        <TempKeypadModal
          label={`${station.name}${captureTime ? ` — ${captureTime.label || timeLabel(captureTime.time_of_day)}` : ''}`}
          initialValue={value}
          onConfirm={n => {
            const s = n == null ? '' : String(n)
            setValue(s)
            if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null }
            attemptSave(s)
            setShowKeypad(false)
          }}
          onClose={() => setShowKeypad(false)}
        />
      )}
    </div>
    <FilledMark fill={fill} k={fillKey} has={pending} onAccept={() => attemptSave(value)} />
    </div>
  )
}

// Full hold-station × capture-time grid for one venue/date — the grid-only
// piece (station/capture-time management stays on the Food safety page's
// Holds tab, same split as Equipment vs TempChecksTable). Used by the
// Holds tab and the H&S Dashboard's hold-checks widget.
export function HoldChecksTable({ venueId, date, emptyState, showType = true }) {
  const api = useApi()
  const qc = useQueryClient()
  const readOnly = useFoodSafetyReadOnly()
  // Pepper's readings in a form sheet, by station and check time (as TempChecksTable).
  const fill = useFormFill()
  const proposalOf = (stId, ctId) => (fill?.values?.readings || [])
    .find(r => r.station_id === stId && (r.capture_time_id ?? null) === (ctId ?? null))

  const enabled = !!venueId

  const { data: stations = [], isLoading } = useQuery({
    queryKey: ['fs-hold-stations', venueId],
    queryFn: () => api.get(`/food-safety/hold-stations?venue_id=${venueId}`),
    enabled,
  })
  const { data: captureTimes = [] } = useQuery({
    queryKey: ['fs-hold-capture-times', venueId],
    queryFn: () => api.get(`/food-safety/hold-capture-times?venue_id=${venueId}`),
    enabled,
  })
  const { data: logs = [] } = useQuery({
    queryKey: ['fs-holds', venueId, date],
    queryFn: () => api.get(`/food-safety/holds?venue_id=${venueId}&date=${date}`),
    enabled,
  })

  const createHold = useMutation({
    mutationFn: body => api.post('/food-safety/holds', body),
    onSuccess: (_, body) => {
      qc.invalidateQueries({ queryKey: ['fs-holds', venueId, date] })
      const st = stations.find(x => x.id === body.station_id)
      fill?.saved((st?.name || 'Reading') + ' ' + body.temperature_c + '°C')
    },
  })

  if (!enabled) return null
  if (isLoading) return <p className="text-sm text-muted-foreground py-8 text-center">Loading…</p>
  if (stations.length === 0) {
    return emptyState ?? <p className="text-sm text-muted-foreground py-8 text-center">No hold stations configured for this venue yet.</p>
  }

  const columns = captureTimes.length > 0 ? captureTimes : [null]

  return (
    <div className="border rounded-xl overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 border-b">
          <tr>
            <th className="text-left px-4 py-3 font-medium text-muted-foreground sticky left-0 bg-muted max-w-[110px] sm:max-w-none">Station</th>
            {showType && <th className="text-left px-4 py-3 font-medium text-muted-foreground hidden sm:table-cell">Type</th>}
            <th className="text-left px-4 py-3 font-medium text-muted-foreground hidden sm:table-cell">Range</th>
            {columns.map(ct => (
              <th key={ct?.id ?? 'adhoc'} className="text-left px-4 py-3 font-medium text-muted-foreground whitespace-nowrap">
                {ct ? <>{ct.label}<span className="block font-normal text-[11px]">{timeLabel(ct.time_of_day)}</span></> : 'Today'}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {stations.map(st => (
            <tr key={st.id} className="border-b last:border-0">
              <td className="px-4 py-3 font-medium sticky left-0 bg-background whitespace-normal break-words max-w-[110px] sm:max-w-none sm:whitespace-nowrap">{st.name}</td>
              {showType && <td className="px-4 py-3 text-muted-foreground hidden sm:table-cell">{HOLD_TYPE_LABELS[st.hold_type]}</td>}
              <td className="px-4 py-3 text-muted-foreground text-xs whitespace-nowrap hidden sm:table-cell">
                {st.min_temp_c ?? '—'} … {st.max_temp_c ?? '—'}°C
              </td>
              {columns.map(ct => {
                const existingLog = logs.find(l => l.station_id === st.id
                  && (ct ? l.capture_time_id === ct.id : l.capture_time_id == null))
                return (
                  <td key={ct?.id ?? 'adhoc'} className="px-3 py-2">
                    <HoldCell
                      station={st}
                      captureTime={ct}
                      existingLog={existingLog}
                      onSave={body => createHold.mutate(body)}
                      isSaving={createHold.isPending}
                      readOnly={readOnly}
                      proposed={proposalOf(st.id, ct?.id)?.temp ?? null}
                      fill={fill}
                      fillKey={'readings:' + st.id + ':' + (ct?.id ?? '')}
                    />
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ── Cooking / reheat checks ──────────────────────────────────────
//
// Categories as tabs, dishes as buttons — click a dish, log its
// core temperature (steppers + optional corrective-action note), no
// typing a dish name each time. The dishes come from the venue's published
// menus, its own cooking list, or both (H&S settings, Cooking items;
// GET /food-safety/cooking/items). "Sessions" (set up in H&S settings, drag
// to set their order) define how many times a day this happens and
// how many items must be checked each time to meet criteria. The session
// a reading belongs to is picked in the temperature pop-up. A live
// "today's checks" side panel, grouped by session with each session's
// progress, works like a till receipt while working through service.

function CookingSessionForm({ initial, onCancel, onSave, isSaving }) {
  const [label, setLabel] = useState(initial?.label ?? '')
  const [time, setTime] = useState(initial?.time_of_day ? timeLabel(initial.time_of_day) : '')
  const [count, setCount] = useState(initial?.required_items_count ?? 1)

  function submit(e) {
    e.preventDefault()
    if (!label.trim()) return
    onSave({ label: label.trim(), time_of_day: time || null, required_items_count: Number(count) || 1 })
  }

  return (
    <form onSubmit={submit} className="space-y-2 border rounded-lg p-3">
      <div>
        <label className="block text-xs font-medium mb-1">Label *</label>
        <input value={label} onChange={e => setLabel(e.target.value)} required autoFocus
          placeholder="e.g. Lunch service"
          className="w-full border rounded px-2 py-1.5 text-sm bg-background min-h-[40px]" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-xs font-medium mb-1">Time (optional)</label>
          <input type="time" value={time} onChange={e => setTime(e.target.value)}
            className="w-full border rounded px-2 py-1.5 text-sm bg-background min-h-[40px]" />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Items required</label>
          <input type="number" min={1} value={count} onChange={e => setCount(e.target.value)}
            className="w-full border rounded px-2 py-1.5 text-sm bg-background min-h-[40px]" />
        </div>
      </div>
      <div className="flex gap-2 pt-1">
        <button type="submit" disabled={isSaving || !label.trim()}
          className="flex-1 bg-primary text-primary-foreground rounded px-3 py-2 text-sm font-medium min-h-[40px] disabled:opacity-50">
          {isSaving ? 'Saving…' : 'Save'}
        </button>
        <button type="button" onClick={onCancel} className="px-3 py-2 border rounded text-sm min-h-[40px]">Cancel</button>
      </div>
    </form>
  )
}

function SortableSessionRow({ session: s, confirming, removing, onEdit, onRemove, onConfirmRemove, onCancelRemove }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: s.id })
  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 }
  return (
    <li ref={setNodeRef} style={style} className="flex items-center gap-2 pl-1 pr-3 py-2 bg-background">
      <button type="button" {...attributes} {...listeners}
        className="w-10 h-10 shrink-0 flex items-center justify-center text-muted-foreground cursor-grab active:cursor-grabbing touch-manipulation"
        title="Drag to reorder" aria-label={`Move ${s.label}`}>
        <GripVertical className="w-4 h-4" />
      </button>
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-medium">{s.label}</span>
        <span className="block text-xs text-muted-foreground">
          {s.time_of_day ? `${timeLabel(s.time_of_day)} · ` : ''}{s.required_items_count} item{s.required_items_count === 1 ? '' : 's'} required
        </span>
      </span>
      {confirming ? (
        <>
          <button type="button" onClick={onConfirmRemove} disabled={removing}
            className="text-xs font-medium rounded px-2 min-h-[36px] bg-destructive text-destructive-foreground touch-manipulation disabled:opacity-50">
            Yes, remove
          </button>
          <button type="button" onClick={onCancelRemove}
            className="text-xs rounded px-2 min-h-[36px] border touch-manipulation">Cancel</button>
        </>
      ) : (
        <>
          <button type="button" onClick={onEdit} className="text-xs text-primary hover:underline px-1 min-h-[36px] touch-manipulation">Edit</button>
          <button type="button" onClick={onRemove} className="text-xs text-red-600 hover:underline px-1 min-h-[36px] touch-manipulation">Remove</button>
        </>
      )}
    </li>
  )
}

// Cooking sessions setup, shown in H&S settings (components/hs/HsSetup.jsx).
export function CookingSessionsSettings({ venueId }) {
  const api = useApi()
  const qc = useQueryClient()
  const [form, setForm] = useState(null) // 'new' | session row | null

  const { data: sessions = [] } = useQuery({
    queryKey: ['fs-cooking-sessions', venueId],
    queryFn: () => api.get(`/food-safety/cooking-sessions?venue_id=${venueId}`),
  })

  const invalidate = () => qc.invalidateQueries({ queryKey: ['fs-cooking-sessions', venueId] })
  const create = useMutation({
    mutationFn: body => api.post('/food-safety/cooking-sessions', body),
    onSuccess: () => { invalidate(); setForm(null) },
  })
  const patch = useMutation({
    mutationFn: ({ id, ...body }) => api.patch(`/food-safety/cooking-sessions/${id}`, body),
    onSuccess: () => { invalidate(); setForm(null) },
  })
  const deactivate = useMutation({
    mutationFn: id => api.delete(`/food-safety/cooking-sessions/${id}`),
    onSuccess: () => { invalidate(); setConfirmRemove(null) },
  })
  const [confirmRemove, setConfirmRemove] = useState(null)
  const reorder = useMutation({
    mutationFn: ids => api.patch('/food-safety/cooking-sessions/reorder', { ids }),
    onError: invalidate,
  })
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor,   { activationConstraint: { delay: 150, tolerance: 6 } }),
  )
  function onDragEnd({ active, over }) {
    if (!over || active.id === over.id) return
    const next = arrayMove(sessions, sessions.findIndex(s => s.id === active.id), sessions.findIndex(s => s.id === over.id))
    qc.setQueryData(['fs-cooking-sessions', venueId], next)
    reorder.mutate(next.map(s => s.id))
  }

  return (
    <div>
      <div>
        <p className="text-sm text-muted-foreground mb-4">
          How many times a day cooking checks happen, and how many items must be checked each time to meet criteria.
          Drag the handle to change the order.
        </p>

        {sessions.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4">No sessions yet.</p>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}
            modifiers={[restrictToVerticalAxis, restrictToParentElement]}>
            <SortableContext items={sessions.map(s => s.id)} strategy={verticalListSortingStrategy}>
              <ul className="border rounded-lg divide-y mb-3">
                {sessions.map(s => (
                  <SortableSessionRow key={s.id} session={s}
                    confirming={confirmRemove === s.id}
                    removing={deactivate.isPending}
                    onEdit={() => setForm(s)}
                    onRemove={() => setConfirmRemove(s.id)}
                    onConfirmRemove={() => deactivate.mutate(s.id)}
                    onCancelRemove={() => setConfirmRemove(null)} />
                ))}
              </ul>
            </SortableContext>
          </DndContext>
        )}

        {form ? (
          <CookingSessionForm
            initial={form === 'new' ? null : form}
            isSaving={create.isPending || patch.isPending}
            onCancel={() => setForm(null)}
            onSave={body => form === 'new'
              ? create.mutate({ venue_id: venueId, ...body })
              : patch.mutate({ id: form.id, ...body })}
          />
        ) : (
          <button type="button" onClick={() => setForm('new')}
            className="inline-flex items-center gap-2 bg-primary text-primary-foreground rounded-lg px-4 py-2 text-sm font-medium min-h-[44px] touch-manipulation">
            <Plus className="w-4 h-4" /> Add session
          </button>
        )}
      </div>
    </div>
  )
}

// The temperature-entry modal for a clicked menu item (or a custom
// off-menu dish). Autosaves like TempCell/HoldCell: the first interaction
// (a stepper tap, typing a temp, or — for a custom dish — naming it)
// creates the check; every change after that debounces a PATCH onto the
// same row rather than creating another one. Closing the modal (X or
// Done) flushes any pending change first, since unmounting would
// otherwise drop it. There's no Cancel — once something's been logged,
// closing just stops editing it rather than undoing it.
function CookingEntryModal({ target, venueId, date, sessions, defaultSessionId, onSessionPicked, onClose, onCreate, onUpdate, onDelete, isDeleting, isSaving }) {
  // Editing an already-logged check (opened by tapping it in the "Today's
  // checks" list) pre-fills from that check and, since checkId is already
  // set, every save below routes to onUpdate instead of onCreate.
  // Pepper's reading (target.proposed, from a form sheet it filled) starts
  // the pop-up marked, and is saved only once the person presses OK or
  // changes it: closing with it untouched saves nothing.
  const proposed = target.proposed ?? null
  const [pepperPending, setPepperPending] = useState(!!proposed)
  const pendingRef = useRef(!!proposed)
  const touch = () => { pendingRef.current = false; setPepperPending(false) }
  const [temp, setTemp] = useState(() =>
    target.existingCheck ? String(target.existingCheck.core_temp_c) : proposed ? String(proposed.temp) : '75')
  const [note, setNote] = useState(() => target.existingCheck?.corrective_action ?? proposed?.action ?? '')
  const [customName, setCustomName] = useState(() => (target.custom && proposed ? proposed.name : ''))
  const [checkId, setCheckId] = useState(() => target.existingCheck?.id ?? null)
  const [sessionId, setSessionId] = useState(() =>
    target.existingCheck ? (target.existingCheck.session_id ?? '') : (proposed?.session_id || defaultSessionId || ''))
  // The debounced save reads the session from here, so a session picked
  // while a save is pending is the one it uses.
  const sessionRef = useRef(sessionId)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const timerRef = useRef(null)

  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current) }, [])

  // A new reading being created: a second persist() before it comes back
  // (OK, then the close button) would create it twice.
  const creatingRef = useRef(false)
  function persist(rawTemp, rawNote) {
    if (pendingRef.current || creatingRef.current) return
    if (rawTemp === '') return
    const coreTemp = Number(rawTemp)
    if (Number.isNaN(coreTemp)) return
    if (checkId) {
      onUpdate(checkId, { core_temp_c: coreTemp, corrective_action: rawNote.trim() || null })
      return
    }
    if (target.custom && !customName.trim()) return
    creatingRef.current = true
    onCreate({
      venue_id: venueId,
      check_date: date,
      session_id: sessionRef.current || null,
      menu_item_id: !target.custom && target.kind !== 'own' ? target.itemId : null,
      cooking_item_id: !target.custom && target.kind === 'own' ? target.itemId : null,
      dish_name: target.custom ? customName.trim() : null,
      core_temp_c: coreTemp,
      corrective_action: rawNote.trim() || null,
    }, id => { creatingRef.current = false; if (id) setCheckId(id) })
  }

  function scheduleSave(rawTemp, rawNote) {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => persist(rawTemp, rawNote), AUTOSAVE_DEBOUNCE_MS)
  }

  function flushSave() {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null }
    persist(temp, note)
  }

  function close() { flushSave(); onClose() }

  // Picking a session: a reading already saved moves to it straight away;
  // otherwise it is used when the reading is first saved.
  function pickSession(id) {
    setSessionId(id)
    sessionRef.current = id
    onSessionPicked?.(id)
    if (checkId) onUpdate(checkId, { session_id: id || null })
  }

  function bump(delta) {
    touch()
    setTemp(prev => {
      const current = prev === '' ? 75 : Number(prev)
      const next = String(Math.round((current + delta) * 10) / 10)
      scheduleSave(next, note)
      return next
    })
  }

  const [showKeypad, setShowKeypad] = useState(false)

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div className="bg-background rounded-xl shadow-xl w-full max-w-sm max-h-[85vh] overflow-y-auto p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">{target.custom ? 'Log a dish' : target.itemName}</h2>
          <button type="button" onClick={close} className="p-1.5 rounded hover:bg-accent"><X className="w-4 h-4" /></button>
        </div>
        <div className="space-y-4">
          {sessions.length > 0 && (
            <div>
              <p className="text-sm font-medium mb-1.5">Session</p>
              <div className="flex flex-wrap gap-1.5">
                {sessions.map(s => (
                  <button key={s.id} type="button" onClick={() => pickSession(s.id)}
                    aria-pressed={sessionId === s.id}
                    className={cn(
                      'rounded-lg border px-3 min-h-[44px] text-sm font-medium touch-manipulation',
                      sessionId === s.id ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-accent',
                    )}>
                    {s.label}
                  </button>
                ))}
                {target.existingCheck && !target.existingCheck.session_id && !sessionId && (
                  <span className="text-xs text-muted-foreground self-center">No session yet</span>
                )}
              </div>
            </div>
          )}
          {target.custom && (
            <div>
              <label className="block text-sm font-medium mb-1">Dish name *</label>
              <input value={customName} onChange={e => setCustomName(e.target.value)}
                onBlur={() => { if (!checkId) persist(temp, note) }} required autoFocus
                className="w-full border rounded px-3 py-2 text-sm bg-background min-h-[44px]" />
            </div>
          )}
          <div>
            <label className="block text-sm font-medium mb-2 text-center">Core temperature °C</label>
            <div className="flex items-center justify-center gap-3">
              <button type="button" onClick={() => bump(-1)}
                className="w-12 h-12 shrink-0 rounded-lg border flex items-center justify-center hover:bg-accent touch-manipulation"
                aria-label="Decrease temperature">
                <Minus className="w-5 h-5" />
              </button>
              {/* See TempCell's comment — same custom keypad fallback for
                  touch devices whose on-screen keyboard doesn't reliably appear. */}
              {IS_TOUCH ? (
                <button type="button" onClick={() => setShowKeypad(true)} data-testid="cooking-temp"
                  className={cn('w-24 text-center text-xl font-semibold border rounded-lg px-2 py-2 bg-background min-h-[48px] touch-manipulation', pepperPending && FILLED_CLASS)}>
                  {temp !== '' ? temp : '—'}
                </button>
              ) : (
                <input type="number" step="0.1" inputMode="decimal" value={temp}
                  onChange={e => { touch(); setTemp(e.target.value); scheduleSave(e.target.value, note) }}
                  onBlur={flushSave} data-testid="cooking-temp"
                  className={cn('w-24 text-center text-xl font-semibold border rounded-lg px-2 py-2 bg-background min-h-[48px]', pepperPending && FILLED_CLASS)} />
              )}
              <button type="button" onClick={() => bump(1)}
                className="w-12 h-12 shrink-0 rounded-lg border flex items-center justify-center hover:bg-accent touch-manipulation"
                aria-label="Increase temperature">
                <Plus className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-muted-foreground text-center mt-1">SFBB target: ≥75°C for 30 seconds (or FSA equivalents)</p>
            {pepperPending && (
              <div className="flex justify-center mt-2">
                <PepperMark k="checks" onAccept={() => { touch(); persist(temp, note) }} />
              </div>
            )}
          </div>
          {showKeypad && (
            <TempKeypadModal
              label={target.custom ? (customName || 'Log a dish') : target.itemName}
              initialValue={temp}
              onConfirm={n => {
                const s = n == null ? '' : String(n)
                touch()
                setTemp(s)
                if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null }
                persist(s, note)
                setShowKeypad(false)
              }}
              onClose={() => setShowKeypad(false)}
            />
          )}
          <div>
            <label className="block text-sm font-medium mb-1">Corrective action (optional)</label>
            <textarea value={note}
              onChange={e => { touch(); setNote(e.target.value); scheduleSave(temp, e.target.value) }}
              onBlur={flushSave} rows={2}
              placeholder="e.g. Returned to heat for a further 5 minutes"
              className="w-full border rounded px-3 py-2 text-sm bg-background resize-none" />
          </div>
          <button type="button" onClick={close}
            className="w-full bg-primary text-primary-foreground rounded px-4 py-2 text-sm font-medium min-h-[44px] disabled:opacity-50" disabled={isSaving}>
            {isSaving ? 'Saving…' : 'Done'}
          </button>
          {checkId && onDelete && (
            confirmDelete ? (
              <div className="flex gap-2">
                <button type="button" onClick={() => onDelete(checkId)} disabled={isDeleting}
                  className="flex-1 bg-destructive text-destructive-foreground rounded px-4 py-2 text-sm font-medium min-h-[44px] disabled:opacity-50">
                  {isDeleting ? 'Deleting…' : 'Confirm delete'}
                </button>
                <button type="button" onClick={() => setConfirmDelete(false)}
                  className="flex-1 border rounded px-4 py-2 text-sm font-medium min-h-[44px]">
                  Cancel
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirmDelete(true)}
                className="w-full text-destructive text-sm font-medium py-2 min-h-[44px] hover:bg-destructive/5 rounded flex items-center justify-center gap-1.5">
                <Trash2 className="w-3.5 h-3.5" /> Delete this reading
              </button>
            )
          )}
        </div>
      </div>
    </div>
  )
}

// The session a new reading goes into when the pop-up opens: on today's
// date, the latest session whose time has come (else the first by time);
// otherwise, or when no session has a time, the first in the list.
function sessionForNow(sessions, date) {
  if (!sessions.length) return ''
  const timed = sessions.filter(s => s.time_of_day).sort((a, b) => a.time_of_day.localeCompare(b.time_of_day))
  if (!timed.length || date !== format(new Date(), 'yyyy-MM-dd')) return sessions[0].id
  const now = format(new Date(), 'HH:mm:ss')
  const started = timed.filter(s => s.time_of_day <= now)
  return (started.length ? started[started.length - 1] : timed[0]).id
}

// Full cooking-checks experience for one venue/date: category tabs + dish
// buttons (menus and/or the venue's own list), the temp-entry modal (where the reading's session is
// picked), and a live "today's checks" side panel grouped by session with
// each session's required-count progress. Used by the Food safety page's
// Cooking tab and the H&S Dashboard's cooking-checks widget.
export function CookingChecksPanel({ venueId, date }) {
  const api = useApi()
  const qc = useQueryClient()
  const readOnly = useFoodSafetyReadOnly()
  // Deleting a reading needs Manage; Use can correct one but not remove it.
  const canDelete = usePermission('food_safety').canManage
  // The last session picked in the pop-up, reused for the next reading.
  const [lastSessionId, setLastSessionId] = useState('')
  const [activeSectionId, setActiveSectionId] = useState('')
  const [entryTarget, setEntryTarget] = useState(null)

  const enabled = !!venueId

  const { data: sessions = [] } = useQuery({
    queryKey: ['fs-cooking-sessions', venueId],
    queryFn: () => api.get(`/food-safety/cooking-sessions?venue_id=${venueId}`),
    enabled,
  })

  useEffect(() => {
    if (lastSessionId && !sessions.some(s => s.id === lastSessionId)) setLastSessionId('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessions])

  const { data: picker } = useQuery({
    queryKey: ['fs-cooking-items', venueId],
    queryFn: () => api.get(`/food-safety/cooking/items?venue_id=${venueId}`),
    enabled,
  })
  const sections = useMemo(() => picker?.sections ?? [], [picker])
  const itemSource = picker?.item_source ?? 'menus'

  useEffect(() => {
    if (activeSectionId && !sections.some(s => s.id === activeSectionId)) setActiveSectionId('')
    if (!activeSectionId && sections.length) setActiveSectionId(sections[0].id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sections])

  const { data: checks = [] } = useQuery({
    queryKey: ['fs-cooking', venueId, date],
    queryFn: () => api.get(`/food-safety/cooking?venue_id=${venueId}&date=${date}`),
    enabled,
  })

  // In a form sheet: what was saved, for the chat's summary (components/forms/fill.jsx).
  const fill = useFormFill()
  const cookedLine = body => (body.dish_name || 'Dish') + (body.core_temp_c != null ? ' ' + body.core_temp_c + '°C' : '')
  const createCheck = useMutation({
    mutationFn: body => api.post('/food-safety/cooking', body),
    onSuccess: (row, body) => { qc.invalidateQueries({ queryKey: ['fs-cooking', venueId, date] }); fill?.saved(cookedLine({ ...body, ...(row || {}) })) },
  })
  const updateCheck = useMutation({
    mutationFn: ({ id, ...body }) => api.patch(`/food-safety/cooking/${id}`, body),
    onSuccess: (row, body) => { qc.invalidateQueries({ queryKey: ['fs-cooking', venueId, date] }); fill?.saved(cookedLine({ ...body, ...(row || {}) }), 'cooking:' + body.id) },
  })
  const deleteCheck = useMutation({
    mutationFn: id => api.delete(`/food-safety/cooking/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['fs-cooking', venueId, date] })
      setEntryTarget(null)
    },
  })

  if (!enabled) return null

  const activeSection = sections.find(s => s.id === activeSectionId) ?? null
  // Pepper's readings in a form sheet it filled (open_form's cooking values):
  // each opens the pop-up with its reading, marked until saved.
  const proposals = (fill?.values?.checks ?? []).filter(c => fill.filled('checks:' + c.key))
  const openProposal = c => setEntryTarget(c.item_id
    ? { itemId: c.item_id, itemName: c.name, kind: c.kind, proposed: c }
    : { custom: true, proposed: c })

  // Today's checks by session, in the sessions' order; readings with no
  // session (or one since removed) come last.
  const groups = sessions.map(s => ({
    key: s.id, label: s.label, required: s.required_items_count,
    checks: checks.filter(c => c.session_id === s.id),
  }))
  const known = new Set(sessions.map(s => s.id))
  const others = checks.filter(c => !c.session_id || !known.has(c.session_id))
  for (const c of others) {
    const key = c.session_id || 'none'
    let g = groups.find(x => x.key === key)
    if (!g) groups.push(g = { key, label: c.session_label || 'No session', required: null, checks: [] })
    g.checks.push(c)
  }
  const shownGroups = groups.filter(g => g.checks.length || g.required != null)

  return (
    <div className="flex flex-col lg:flex-row gap-4">
      {readOnly ? (
        <div className="flex-1 min-w-0">
          <ReadOnlyNotice what="cooking checks" />
        </div>
      ) : (
      <div className="flex-1 min-w-0 space-y-3">
        {proposals.length > 0 && (
          <div className="rounded-xl border border-violet-300 bg-violet-50 p-3 space-y-2" data-testid="pepper-cooking">
            <p className="text-sm font-medium text-violet-800 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 shrink-0" /> Filled by Pepper: open each to check it, then press OK to save it
            </p>
            <div className="flex flex-wrap gap-2">
              {proposals.map(c => (
                <button key={c.key} type="button" onClick={() => openProposal(c)} data-testid="pepper-cooking-check"
                  className="rounded-lg border border-violet-300 bg-background px-3 min-h-[48px] text-sm font-medium text-left touch-manipulation hover:bg-violet-100">
                  {c.name} <span className="tabular-nums">{c.temp}°C</span>
                  {c.session && <span className="text-xs text-muted-foreground"> · {c.session}</span>}
                </button>
              ))}
            </div>
          </div>
        )}
        {sessions.length === 0 && (
          <p className="text-sm text-muted-foreground">No cooking sessions yet. Add them in H&amp;S settings, Cooking sessions.</p>
        )}

        {sections.length === 0 ? (
          <p className="text-sm text-muted-foreground py-8 text-center border rounded-xl px-4">
            {itemSource === 'menus'
              ? 'No dishes on a published menu yet. Build one on the Menus page, or add your own items in H&S settings, Cooking items.'
              : itemSource === 'own'
                ? 'No cooking items yet. Add them in H&S settings, Cooking items.'
                : 'No dishes yet. Publish a menu, or add your own items in H&S settings, Cooking items.'}
            {' '}You can still log a dish below.
          </p>
        ) : (
          <>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {sections.map(s => (
                <button key={s.id} type="button" onClick={() => setActiveSectionId(s.id)}
                  className={cn(
                    'shrink-0 rounded-lg border px-3 py-3 min-h-[52px] text-sm font-medium whitespace-nowrap touch-manipulation',
                    s.id === activeSectionId
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-background text-muted-foreground hover:text-foreground hover:border-primary/40',
                  )}>
                  {s.title}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 gap-2">
              {(activeSection?.items ?? []).map(item => {
                const countToday = checks.filter(c =>
                  item.kind === 'own' ? c.cooking_item_id === item.id : c.menu_item_id === item.id).length
                return (
                  <button key={item.id} type="button"
                    onClick={() => setEntryTarget({ itemId: item.id, itemName: item.name, kind: item.kind })}
                    className="relative border rounded-lg px-2 py-4 min-h-[72px] text-sm font-medium text-center flex items-center justify-center bg-muted/60 hover:bg-accent hover:border-primary/40 touch-manipulation">
                    {item.name}
                    {countToday > 0 && (
                      <span className="absolute top-1 right-1 text-[10px] font-semibold bg-primary text-primary-foreground rounded-full w-4 h-4 flex items-center justify-center">
                        {countToday}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </>
        )}

        <button type="button" onClick={() => setEntryTarget({ custom: true })}
          className="text-xs text-primary hover:underline">
          + Log a dish not on the list
        </button>
      </div>
      )}

      <div className="lg:w-72 shrink-0 border rounded-xl p-3 space-y-2 max-h-[420px] overflow-y-auto">
        <p className="text-xs font-semibold text-muted-foreground uppercase">Today's checks ({checks.length})</p>
        {shownGroups.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4 text-center">None yet</p>
        ) : shownGroups.map(g => {
          const met = g.required != null && g.checks.length >= g.required
          return (
            <div key={g.key} className="pt-1">
              <div className="flex items-center justify-between gap-2 border-b pb-1 mb-1">
                <span className="text-sm font-semibold truncate">{g.label}</span>
                {g.required != null ? (
                  <span className={cn(
                    'shrink-0 inline-flex items-center gap-1 text-[11px] font-medium rounded-full px-2 py-0.5',
                    met ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800',
                  )}>
                    {met ? <Check className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                    {g.checks.length}/{g.required}
                  </span>
                ) : (
                  <span className="shrink-0 text-[11px] text-muted-foreground">{g.checks.length}</span>
                )}
              </div>
              {g.checks.length === 0 ? (
                <p className="text-xs text-muted-foreground py-1">None yet</p>
              ) : (
                <ul className="space-y-1">
                  {g.checks.map(c => (
                    <li key={c.id}>
                      <button type="button" disabled={readOnly}
                        onClick={() => setEntryTarget({ itemName: c.dish_name, existingCheck: c })}
                        className="w-full flex items-center justify-between gap-2 text-sm text-left rounded-lg px-1.5 py-1 -mx-1.5 min-h-[44px] touch-manipulation hover:bg-accent disabled:hover:bg-transparent disabled:cursor-default"
                        title={readOnly ? (c.corrective_action ? `Corrective action: ${c.corrective_action}` : undefined) : 'Tap to edit this reading'}>
                        <span className="min-w-0">
                          <span className="block font-medium truncate">{c.dish_name}</span>
                          <span className="block text-[11px] text-muted-foreground">
                            {format(new Date(c.recorded_at), 'HH:mm')}
                          </span>
                        </span>
                        <Badge ok={c.is_within_range}>{c.core_temp_c}°C</Badge>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )
        })}
      </div>

      {entryTarget && !readOnly && (
        <CookingEntryModal
          target={entryTarget}
          venueId={venueId}
          date={date}
          sessions={sessions}
          defaultSessionId={lastSessionId || sessionForNow(sessions, date)}
          onSessionPicked={setLastSessionId}
          onClose={() => setEntryTarget(null)}
          onCreate={(body, cb) => createCheck.mutate(body, {
            onSuccess: row => {
              cb(row.id)
              // Pepper's reading is saved: its line in the list goes.
              if (entryTarget.proposed) fill?.clear('checks:' + entryTarget.proposed.key)
            },
            // A failed create lets the pop-up try again (its own error shows above).
            onError: () => cb(null),
          })}
          onUpdate={(id, body) => updateCheck.mutate({ id, ...body })}
          onDelete={canDelete ? id => deleteCheck.mutate(id) : null}
          isDeleting={deleteCheck.isPending}
          isSaving={createCheck.isPending || updateCheck.isPending}
        />
      )}
    </div>
  )
}

// ── End of day review ─────────────────────────────────────────────
//
// Temp checks, hold checks and cooking checks all autosave immediately —
// including out-of-range readings — rather than popping up a corrective-
// action prompt on every stepper tap. Instead, any reading that's out of
// range and still missing a corrective action shows up here: one button,
// visible regardless of which tab is active, that cycles through every
// unresolved reading for the day and collects a corrective action for
// each. "Do this later" closes without losing progress — whatever's left
// stays unresolved (and the badge count reflects it) until reopened.
/** The day's readings out of range with no corrective action yet (fridge,
 *  hold and cooking), each with the route that takes its action: the one
 *  list EndOfDayReview and CorrectiveActionsPanel work through. */
export function useUnresolvedReadings(venueId, date) {
  const api = useApi()
  const enabled = !!venueId

  const { data: tempLogs = [], isLoading: l1 } = useQuery({
    queryKey: ['fs-temp-logs', venueId, date],
    queryFn: () => api.get(`/food-safety/temp-logs?venue_id=${venueId}&date=${date}`),
    enabled,
  })
  const { data: holds = [], isLoading: l2 } = useQuery({
    queryKey: ['fs-holds', venueId, date],
    queryFn: () => api.get(`/food-safety/holds?venue_id=${venueId}&date=${date}`),
    enabled,
  })
  const { data: cooking = [], isLoading: l3 } = useQuery({
    queryKey: ['fs-cooking', venueId, date],
    queryFn: () => api.get(`/food-safety/cooking?venue_id=${venueId}&date=${date}`),
    enabled,
  })

  const unresolved = useMemo(() => {
    const items = []
    for (const l of tempLogs) {
      if (l.is_within_range === false && !l.corrective_action) {
        items.push({
          key: 'temp:' + l.id, name: l.equipment_name, temp: l.temperature_c,
          range: `${l.min_temp_c ?? '—'} to ${l.max_temp_c ?? '—'}°C`,
          endpoint: `/food-safety/temp-logs/${l.id}`, invalidateKey: ['fs-temp-logs', venueId, date],
        })
      }
    }
    for (const h of holds) {
      if (h.is_within_range === false && !h.corrective_action) {
        items.push({
          key: 'hold:' + h.id, name: h.station_name, temp: h.temperature_c,
          range: `${h.min_temp_c ?? '—'} to ${h.max_temp_c ?? '—'}°C`,
          endpoint: `/food-safety/holds/${h.id}`, invalidateKey: ['fs-holds', venueId, date],
        })
      }
    }
    for (const c of cooking) {
      if (c.is_within_range === false && !c.corrective_action) {
        items.push({
          key: 'cooking:' + c.id, name: c.dish_name, temp: c.core_temp_c, range: '75°C or above',
          endpoint: `/food-safety/cooking/${c.id}`, invalidateKey: ['fs-cooking', venueId, date],
        })
      }
    }
    return items
  }, [tempLogs, holds, cooking, venueId, date])
  return { unresolved, isLoading: enabled && (l1 || l2 || l3) }
}

export function EndOfDayReview({ venueId, date }) {
  const api = useApi()
  const qc = useQueryClient()
  const readOnly = useFoodSafetyReadOnly()
  const [open, setOpen] = useState(false)
  const [index, setIndex] = useState(0)
  const [action, setAction] = useState('')

  const enabled = !!venueId
  const { unresolved } = useUnresolvedReadings(venueId, date)

  const patch = useMutation({
    mutationFn: ({ endpoint, body }) => api.patch(endpoint, body),
    onSuccess: (_, { invalidateKey }) => qc.invalidateQueries({ queryKey: invalidateKey }),
  })

  if (!enabled) return null

  function openReview() {
    setIndex(0)
    setAction('')
    setOpen(true)
  }

  const current = unresolved[index]
  const isLast = index + 1 >= unresolved.length

  function confirmAndNext() {
    if (!current || !action.trim()) return
    patch.mutate({ endpoint: current.endpoint, body: { corrective_action: action.trim() } }, {
      onSuccess: () => {
        setAction('')
        if (isLast) setOpen(false)
        else setIndex(i => i + 1)
      },
    })
  }

  return (
    <>
      <button type="button" onClick={openReview} disabled={unresolved.length === 0 || readOnly}
        className={cn(
          'inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium min-h-[44px] touch-manipulation',
          unresolved.length > 0 ? 'bg-red-600 text-white hover:bg-red-700 disabled:hover:bg-red-600 disabled:cursor-default' : 'bg-emerald-50 text-emerald-700 cursor-default',
        )}>
        {unresolved.length > 0 ? <AlertTriangle className="w-4 h-4" /> : <Check className="w-4 h-4" />}
        {unresolved.length > 0
          ? (readOnly ? `${unresolved.length} need a corrective action` : `End of day review (${unresolved.length})`)
          : 'End of day — all clear'}
      </button>

      {open && current && (
        <div className="fixed inset-0 bg-black/60 z-[60] flex items-center justify-center p-4">
          <div className="bg-background rounded-xl shadow-xl w-full max-w-md p-6 border-2 border-red-200">
            <div className="flex items-center justify-between mb-1">
              <div className="flex items-center gap-2 text-red-700">
                <AlertTriangle className="w-5 h-5" />
                <h2 className="text-lg font-semibold">Reading was out of range</h2>
              </div>
              <span className="text-xs text-muted-foreground shrink-0">{index + 1} of {unresolved.length}</span>
            </div>
            <p className="text-sm text-muted-foreground mb-4">
              {current.name} was logged at <strong>{current.temp}°C</strong>, outside the allowed {current.range} range.
              Add a comment on what action was taken.
            </p>
            <label className="block text-sm font-medium mb-1">Corrective action *</label>
            <textarea value={action} onChange={e => setAction(e.target.value)} rows={3} autoFocus
              placeholder="e.g. Adjusted thermostat, moved stock to backup unit, called engineer"
              className="w-full border rounded px-3 py-2 text-sm bg-background resize-none mb-4" />
            <div className="flex gap-2">
              <button type="button" disabled={!action.trim() || patch.isPending} onClick={confirmAndNext}
                className="flex-1 bg-red-600 text-white rounded px-4 py-2 text-sm font-medium min-h-[44px] disabled:opacity-50">
                {patch.isPending ? 'Saving…' : isLast ? 'Confirm & finish' : 'Confirm & next'}
              </button>
              <button type="button" onClick={() => setOpen(false)} disabled={patch.isPending}
                className="px-4 py-2 border rounded text-sm min-h-[44px]">Do this later</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

// The day's corrective actions in one panel (the form sheet's 'corrective'
// form, Pepper-first step 3e): every reading still out of range with no
// action, from the same list as EndOfDayReview, each with its own box and
// Save. In a sheet Pepper filled, its action goes in the box of the reading
// it names (fridge, station or dish; the first when it names none), marked.
export function CorrectiveActionsPanel({ venueId, date }) {
  const api = useApi()
  const qc = useQueryClient()
  const readOnly = useFoodSafetyReadOnly()
  const fill = useFormFill()
  const { unresolved, isLoading } = useUnresolvedReadings(venueId, date)
  const [texts, setTexts] = useState({})
  const placed = useRef(false)
  const pepperKey = useMemo(() => {
    const v = fill?.values
    if (!v?.action || !unresolved.length) return null
    const want = String(v.reading || '').trim().toLowerCase()
    const hit = want
      ? unresolved.find(u => String(u.name).toLowerCase() === want) || unresolved.find(u => String(u.name).toLowerCase().includes(want))
      : unresolved[0]
    return hit?.key ?? null
  }, [fill, unresolved])
  useEffect(() => {
    if (placed.current || !pepperKey) return
    placed.current = true
    setTexts(t => ({ ...t, [pepperKey]: fill.values.action }))
  }, [pepperKey, fill])

  const patch = useMutation({
    mutationFn: ({ item, text }) => api.patch(item.endpoint, { corrective_action: text }),
    onSuccess: (_, { item, text }) => {
      qc.invalidateQueries({ queryKey: item.invalidateKey })
      fill?.saved(item.name + ': ' + text, item.key)
    },
  })

  if (!venueId) return null
  if (isLoading) return <p className="text-sm text-muted-foreground py-8 text-center">Loading…</p>
  if (!unresolved.length) {
    return (
      <p className="text-sm py-8 text-center text-emerald-700 flex items-center justify-center gap-2" data-testid="corrective-none">
        <Check className="w-4 h-4" /> Every reading that day is in range or has its corrective action.
      </p>
    )
  }
  return (
    <div className="space-y-3">
      {readOnly && <ReadOnlyNotice what="the corrective actions" />}
      {unresolved.map(item => {
        const text = texts[item.key] ?? ''
        const mine = item.key === pepperKey
        return (
          <div key={item.key} className="rounded-xl border p-3 space-y-2" data-testid="corrective-item">
            <p className="text-sm">
              <span className="font-medium">{item.name}</span> was <strong className="text-red-700">{item.temp}°C</strong>, outside {item.range}.
            </p>
            <label className="flex flex-wrap items-center gap-2 text-sm font-medium">
              Corrective action <FilledMark fill={fill} k="action" has={mine} />
            </label>
            <textarea value={text} rows={2} disabled={readOnly}
              onChange={e => {
                setTexts(t => ({ ...t, [item.key]: e.target.value }))
                if (mine) { fill?.clear('action'); fill?.change('action', e.target.value); fill?.change('reading', item.name) }
              }}
              placeholder="e.g. Adjusted thermostat, moved stock to backup unit, called engineer"
              className={cn('w-full border rounded px-3 py-2 text-sm bg-background resize-none', filledClass(fill, 'action', mine))} />
            {!readOnly && (
              <div className="flex justify-end">
                <button type="button" disabled={!text.trim() || patch.isPending}
                  onClick={() => { fill?.clear('action'); patch.mutate({ item, text: text.trim() }) }}
                  className="bg-primary text-primary-foreground rounded px-4 min-h-[48px] text-sm font-medium disabled:opacity-50 touch-manipulation">
                  {patch.isPending && patch.variables?.item.key === item.key ? 'Saving…' : 'Save'}
                </button>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
