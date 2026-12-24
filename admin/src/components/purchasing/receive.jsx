// src/components/purchasing/receive.jsx
//
// Booking a delivery in, made for somebody at the back door with a driver waiting:
// what came (everything as ordered in one tap, then change what didn't), the
// temperatures, the checks, then Book it in, in the bar that stays at the foot. The
// supplier's invoice can be read first (invoice.jsx). It writes the venue's food
// safety delivery check. The same form corrects a delivery booked in before, and
// takes one that came without an order (its lines are what arrived).
//
// Everything typed is kept on this device until it is saved (receiveKeep.js), so a
// phone that sleeps, a page loaded again or a wrong tap loses nothing, and a save whose
// answer never came is looked up before it is sent again. Two people at one delivery:
// the form works on the order as it was when it opened, and that goes with it
// (po.stamp). Once somebody else has booked it in or corrected it theirs stays, and this
// one says who and when; once the order was changed the person sees it first, then
// carries on. Book it in is never a dead button: with something left to do it goes to it
// and says what.

import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Circle, PackageCheck, Sparkles, WifiOff } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useLeaveQuestion, useUnsavedWork } from '@/components/layout/leaveGuard'
import { Ask, Btn, Chip, ConfirmDelete, DateButton, ErrorNote, Field, Note, Section, Segmented, inputCls, pickedCls } from '@/components/kit'
import { answersNow } from '@/components/kit/rules'
import { TempKeypadModal } from '@/components/foodSafety/shared'
import { useAiStatus } from '@/components/ai/ChatView'
import { QtyStepper, NumInput, StorageBadge, money, fmtDate, IS_TOUCH, CodeTag } from '@/components/purchasing/shared'
import { orderTotals, fmtNum, receiveStatusFor, RECEIVE_STATUSES, addDays, nowAt, arrivedQty, withArrived } from '@shared/procurement.js'
import { leaveGuarded } from '@shared/signIn.js'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import {
  InvoiceReader, readingToForm, extraOf, extraProblem, InvoiceLineNote, ExtrasSection, ItemPickModal, manualExtra,
  priceTyped,
} from '@/components/purchasing/invoice'
import { OrdersHead } from './head'
import { EndBar, useOnline } from './deliveryParts'
import { TEMP_WORDS, bookingLeft, bookingSays, count, nearTime, packWords, readOver, tempProblem } from './deliveryWords'
import { beforeAgain, dropKept, formFromKept, formToKeep, keep, keepKey, keptFor, takenSays } from './receiveKeep'
import { gotIn, tempsOf } from './receiveAgain'

// How far back a delivery without an order can be booked in (as the API).
const NO_ORDER_DAYS = 31
const COLD = ['chilled', 'frozen']

/**
 * The form as it opens: what was ordered, or what was booked in before. Nothing is ticked on an order not booked in
 * yet; one booked in was counted (`changed`), so an invoice read for it later says what was charged and changes no count.
 */
function startForm(po) {
  const prev = po.delivery_check
  const temps = tempsOf(po)
  // A word the quantity says by itself isn't held: 3 of 4 typed on a line that came in full is Short, not OK.
  const said = l => (l.receive_status && l.receive_status !== (po.no_order ? 'ok' : receiveStatusFor(l.qty, l.received_qty)) ? l.receive_status : null)
  return {
    rows: Object.fromEntries(po.lines.map(l => [l.id, {
      received_qty: arrivedQty(l.received_qty ?? (l.added_on_receipt ? 0 : l.qty), l.receive_status), status: said(l), note: l.receive_note || '',
      ticked: po.status === 'received', changed: po.status === 'received',
    }])),
    chk: {
      packaging_ok: prev?.packaging_ok ?? true, damage_ok: prev?.damage_ok ?? true, quality_ok: prev?.quality_ok ?? true,
      accepted: prev?.accepted ?? true, corrective_action: prev?.corrective_action || '',
      chilled_temp_c: temps.chilled, frozen_temp_c: temps.frozen,
    },
    notes: po.receive_notes || '', day: po.delivery_date, ref: po.supplier_ref || '',
    // The invoice Pepper read (migration 197): what it says for each ordered line, its lines that weren't
    // ordered, the ordered lines it doesn't mention.
    reading: null, lineInv: {}, extras: [], missing: [],
  }
}

function YesNo({ label, value, onChange }) {
  return (
    <div className="flex items-center gap-3 py-1">
      <span className="flex-1 text-sm">{label}</span>
      <Segmented label={label} value={value} onChange={onChange} options={[{ value: true, label: 'Yes' }, { value: false, label: 'No' }]} />
    </div>
  )
}

/** The temperature of what came cold: the keypad on a touch screen, a box elsewhere. */
function TempField({ storage, value, onChange, wanted }) {
  const [keypad, setKeypad] = useState(false)
  const { label, limit } = TEMP_WORDS[storage]
  const bad = tempProblem(storage, value)
  return (
    <div data-part={storage}>
      <Field group label={<span className="text-sm">{label}, {limit}</span>}>
        {IS_TOUCH ? (
          <Btn onClick={() => setKeypad(true)} data-testid={'receive-temp-' + storage} aria-label={label + ': ' + (value != null ? value + ' °C' : 'type it')}
            className={cn('w-full h-14 text-lg tabular-nums', bad && 'border-red-500 text-red-700', wanted && 'border-amber-500')}>
            {value != null ? value + ' °C' : 'Tap to type it'}
          </Btn>
        ) : (
          <span className="flex items-center gap-2">
            <NumInput value={value} onChange={onChange} allowNegative aria-label={label + ' in °C'} data-testid={'receive-temp-' + storage}
              className={cn('w-28', bad && 'border-red-500 text-red-700', wanted && 'border-amber-500')} />
            <span className="text-sm">°C</span>
          </span>
        )}
      </Field>
      {bad && <p className="text-[13px] text-red-700 mt-1" role="alert">{bad}</p>}
      {keypad && <TempKeypadModal label={label} initialValue={value} onClose={() => setKeypad(false)} onConfirm={v => { onChange(v); setKeypad(false) }} />}
    </div>
  )
}

/** One ordered line: tick it as it came, or say what was different. */
function ArrivedLine({ l, r, auto, noOrder, wanted, missing, set, children }) {
  const status = r.status || auto
  const [open, setOpen] = useState(false)
  const came = Number(r.received_qty) || 0
  // A line that came without being ordered has nothing to be short of.
  const ordered = l.added_on_receipt ? null : l.qty
  const off = status !== 'ok' || (ordered != null && came !== ordered)
  // Not delivered is none of it; any other answer after that starts from what was ordered.
  const pick = key => set({
    ...(key === 'missing' ? { received_qty: 0 } : came === 0 && ordered ? { received_qty: ordered } : {}),
    status: key === 'missing' || (came !== 0 && key === auto) || (came === 0 && key === 'ok') ? null : key, ticked: true, changed: true,
  })
  const name = (
    <>
      <span className="block text-base font-semibold leading-snug">{l.item_name} <StorageBadge storage={l.storage} />{l.added_on_receipt && <NotOrderedBadge />}</span>
      {l.product_name && l.product_name !== l.item_name && <span className="block text-[13px]">{l.product_name}</span>}
      <span className="block text-[13px] text-muted-foreground">{packWords(l.pack_label)} <CodeTag code={l.supplier_code} /></span>
    </>
  )
  if (noOrder) {
    return (
      <div className="px-4 py-3 space-y-2" data-testid="receive-line">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[160px]">
            {name}
            {!(came > 0) && <span className="block text-[13px] text-red-700">Comes off the delivery when you save</span>}
          </div>
          <QtyStepper value={r.received_qty} onChange={v => set({ ...withArrived(r, v), changed: true })} label={l.item_name} />
        </div>
        {children}
      </div>
    )
  }
  return (
    <div className={cn('py-1', wanted && !r.ticked && 'bg-amber-50')} data-testid="receive-line" data-ticked={!!r.ticked}>
      <div className="flex items-center pr-2 sm:pr-3">
        {/* kit-ok: the whole line is one tap target, for wet hands */}
        <button type="button" onClick={() => set({ ticked: !r.ticked })} aria-pressed={!!r.ticked} data-testid="receive-tick"
          className="flex-1 min-w-0 text-left pl-3 sm:pl-4 pr-2 py-2 min-h-[60px] flex items-center gap-3 touch-manipulation">
          {r.ticked ? <CheckCircle2 className={cn('w-8 h-8 shrink-0', off ? 'text-amber-600' : 'text-emerald-700')} aria-label="Ticked" /> : <Circle className="w-8 h-8 shrink-0 text-muted-foreground/60" aria-label="Not ticked" />}
          <span className="flex-1 min-w-0">
            {name}
            {off && <span className="block text-[13px] font-medium text-amber-800">{RECEIVE_STATUSES.find(s => s.key === status)?.label}{r.note ? ': ' + r.note : ''}</span>}
            {missing && <span className="block text-[13px] text-amber-800">Not on the invoice. Did it come?</span>}
          </span>
          <span className="text-right shrink-0">
            <span className={cn('block text-xl font-bold tabular-nums leading-tight', off && 'text-amber-800')}>{fmtNum(came)}</span>
            {ordered != null && came !== ordered && <span className="block text-[13px] text-muted-foreground tabular-nums">of {fmtNum(ordered)}</span>}
          </span>
        </button>
        <Btn kind="quiet" onClick={() => setOpen(!open)} aria-expanded={open} data-testid="receive-change" aria-label={(open ? 'Done with ' : 'Change ') + l.item_name}>{open ? 'Done' : 'Change'}</Btn>
      </div>
      {open && (
        <div className="pl-4 sm:pl-[3.75rem] pr-4 pb-3 space-y-3" data-testid="receive-changing">
          <Field group label={'How many came?' + (ordered != null ? ' ' + fmtNum(ordered) + (ordered === 1 ? ' was' : ' were') + ' ordered.' : '')}>
            <QtyStepper value={r.received_qty} onChange={v => set({ ...withArrived(r, v), ticked: true, changed: true })} label={l.item_name} />
          </Field>
          <div className="flex flex-wrap gap-2" role="group" aria-label={'How ' + l.item_name + ' came'}>
            {RECEIVE_STATUSES.map(s => (
              <Btn key={s.key} aria-pressed={status === s.key} data-testid="receive-status" data-status={s.key} className={cn('px-3', status === s.key && pickedCls)}
                onClick={() => pick(s.key)}>{s.label}</Btn>
            ))}
          </div>
          {status !== 'ok' && (
            <Field label={status === 'substituted' ? 'What came instead?' : 'Note (optional)'}>
              <input className={inputCls} value={r.note} maxLength={500} onChange={e => set({ note: e.target.value })} placeholder={status === 'substituted' ? '' : 'e.g. Credit asked for'} />
            </Field>
          )}
        </div>
      )}
      {children && <div className="px-4 sm:pl-[3.75rem] pb-3">{children}</div>}
    </div>
  )
}

export function ReceiveForm({ po: live, meta, onClose, onSaved, phone = false }) {
  const api = useApi()
  // The order as it was when this opened. live: as it is now, read again behind the form.
  const [po] = useState(live)
  const qc = useQueryClient()
  const leave = useLeaveQuestion()
  const online = useOnline()
  const { data: ai } = useAiStatus()
  const prices = !!live.show_prices
  const canSetup = !!meta?.can_setup
  // A delivery without an order (migration 238): new (no id yet) or being corrected. Its lines are what
  // arrived; the day it came can be set.
  const noOrder = !!po.no_order
  const isNew = noOrder && !po.id
  const key = keepKey(po)
  const [first] = useState(() => keptFor(po))
  const [start] = useState(() => startForm(po))
  const [f, setF] = useState(() => (first ? formFromKept(first.form, start, po) : start))
  const [fresh] = useState(() => JSON.stringify(start))
  const correcting = !isNew && po.status === 'received'
  const [carriedOn, setCarriedOn] = useState(!!first)
  const [reader, setReader] = useState(false)
  const [adding, setAdding] = useState(false)
  const [tried, setTried] = useState(false)
  const [keptHere, setKeptHere] = useState(true)
  // The last try had no answer and got there after all, and something was changed since.
  const [gotThere, setGotThere] = useState(null)
  // Somebody else booked it in, corrected it or changed the order since this was opened: { by, at, corrected } or { changed }.
  const [taken, setTaken] = useState(null)
  // On the phone, whose pages have no question of their own (leaveGuard.jsx): the way out that waits for one.
  const [leaving, setLeaving] = useState(null)
  const sent = useRef(first?.sent || null)
  const finished = useRef(false)
  const here = useRef(true)
  const openedAt = useRef(Date.now())
  useEffect(() => { here.current = true; return () => { here.current = false } }, [])
  // Book it in was tapped with no connection: it goes by itself when that is back, while the form is open and unchanged.
  const [waits, setWaits] = useState(false)
  const top = useRef(null)
  const now = nowAt(po.timezone)
  useEffect(() => { top.current?.scrollIntoView({ block: 'start' }) }, [])

  // ── Kept on this device ──
  const typed = JSON.stringify(f)
  const touched = typed !== fresh
  const latest = useRef(f)
  latest.current = f
  // later: something was changed after the last try, so there is something to say should that one have got there.
  const later = () => !!sent.current && JSON.stringify(bodyNow.current()) !== JSON.stringify(sent.current.body)
  const remember = () => setKeptHere(keep(key, { form: formToKeep(latest.current, start, po), sent: sent.current, later: later(), stamp: po.stamp, supplier: { id: po.supplier_id, name: po.supplier_name } }))
  useEffect(() => {
    if (finished.current) return
    // Why it was refused may not hold any more once something is changed.
    if (save.error?.status && save.error.status < 500) save.reset()
    setWaits(false)
    if (touched || sent.current) remember()
    else dropKept(key)
  }, [typed])
  // Only a device that can't keep it (a private window) has something to lose.
  useUnsavedWork(touched && !keptHere)
  // A delivery without an order that was sent stays known: it may have got there, and the next try looks for it first.
  const startAgain = () => { if (!isNew) sent.current = null; if (!sent.current) dropKept(key); setF(start); setCarriedOn(false); setTried(false); save.reset() }
  const goOut = go => { if (phone && leaveGuarded(window)) setLeaving(() => go); else leave(go) }

  // The last try got there after all: it is booked in, and nothing is sent again.
  const settled = there => {
    if (finished.current) return
    finished.current = true
    dropKept(key)
    if (!here.current) return
    if (later()) setGotThere(there)
    else onSaved(there)
  }
  const takenBy = x => { setWaits(false); setTaken(x) }
  // Left with no answer and opened again: whether it got there is looked up before anything is typed twice.
  useEffect(() => {
    if (first?.sent) beforeAgain(api, po, first.sent).then(there => { if (there && !save.isPending) settled(there) }, () => { /* no connection: the next try looks */ })
  }, [])
  // The order read again while this is open, and it is something else now.
  useEffect(() => {
    if (isNew || finished.current || save.isPending || live.stamp === po.stamp) return
    if (sent.current && gotIn(live, sent.current.body)) settled(live)
    else takenBy(live.status === 'received' ? { by: live.received_by, at: correcting ? live.updated_at : live.received_at, corrected: correcting } : { changed: true })
  }, [live.stamp])

  // ── What is on the form ──
  const rowOf = l => f.rows[l.id]
  const set = patch => setF(x => ({ ...x, ...(typeof patch === 'function' ? patch(x) : patch) }))
  const setRow = (l, patch) => set(x => ({ rows: { ...x.rows, [l.id]: { ...x.rows[l.id], ...patch } } }))
  const setC = patch => set(x => ({ chk: { ...x.chk, ...patch } }))
  const setExtras = fn => set(x => ({ extras: fn(x.extras) }))
  const { chk, extras, lineInv, missing, reading } = f

  function applyReading(res) {
    const r = readingToForm(po, res)
    set(x => {
      const rows = { ...x.rows }
      // What somebody counted by hand stays: the invoice says what was charged, not what is on the pallet.
      for (const l of po.lines) if (r.rows[l.id]) rows[l.id] = readOver(rows[l.id], r.rows[l.id], { noOrder })
      return {
        reading: { invoice: res.invoice }, rows, lineInv: r.lineInv, missing: r.missing,
        // Products added by hand stay; the invoice's lines come in beside them.
        extras: [...x.extras.filter(e => e.manual), ...r.extras],
        ...(isNew && res.invoice.invoice_number && !x.ref ? { ref: String(res.invoice.invoice_number).slice(0, 100) } : {}),
      }
    })
    setReader(false)
  }
  const readAnother = () => { set(x => ({ reading: null, lineInv: {}, extras: x.extras.filter(e => e.manual), missing: [] })); setReader(true) }
  // A product added by hand to a delivery without an order.
  function addManual(item, quote) {
    setExtras(xs => [...xs, manualExtra('m' + (1 + Math.max(0, ...xs.filter(x => x.manual).map(x => Number(x.key.slice(1)) || 0))), item, quote)])
    setAdding(false)
  }
  function unlink(lineId) {
    set(x => {
      const inv = x.lineInv[lineId]
      if (!inv) return {}
      const rest = Object.fromEntries(Object.entries(x.lineInv).filter(([id]) => id !== lineId))
      const lines = x.reading.invoice.lines
      return {
        lineInv: rest, extras: [...x.extras, ...[inv.idx, ...(inv.others || [])].map(i => extraOf(lines[i]))],
        rows: { ...x.rows, [lineId]: { ...x.rows[lineId], status: null, note: '', ticked: false } }, missing: [...x.missing, lineId],
      }
    })
  }
  // An invoice line said to have come instead of an ordered line.
  function cameInstead(lineId, e) {
    set(x => ({
      lineInv: { ...x.lineInv, [lineId]: { idx: e.idx, price: e.price, description: e.description, code: e.code, pack_text: e.pack_text, qty: e.qty, substitute: true, others: [] } },
      rows: { ...x.rows, [lineId]: { ...x.rows[lineId], received_qty: e.qty, status: 'substituted', note: 'Came as ' + e.description, ticked: true } },
      missing: x.missing.filter(id => id !== lineId),
    }))
  }
  const tickAll = () => set(x => ({ rows: { ...x.rows, ...Object.fromEntries(po.lines.map(l => [l.id, { ...x.rows[l.id], ticked: true }])) } }))

  const added = extras.filter(x => x.mode === 'add' && x.item)
  const arrived = [
    ...po.lines.filter(l => Number(rowOf(l).received_qty) > 0),
    ...added.filter(x => x.qty > 0).map(x => ({ storage: x.item.storage })),
  ]
  const has = { chilled: arrived.some(l => l.storage === 'chilled'), frozen: arrived.some(l => l.storage === 'frozen') }
  const temps = { chilled: chk.chilled_temp_c, frozen: chk.frozen_temp_c }
  const tempBad = COLD.some(k => has[k] && !!tempProblem(k, temps[k]))
  const problem = !chk.packaging_ok || !chk.damage_ok || !chk.quality_ok || tempBad || !chk.accepted
  // A hand-added line at 0 is simply left out.
  const undecided = extras.filter(x => !(x.manual && !(x.qty > 0)) && extraProblem(x)).length
  // Without an order, something has to have arrived.
  const nothing = noOrder && !po.lines.some(l => Number(rowOf(l).received_qty) > 0) && !added.some(x => x.qty > 0)
  const rows = po.lines.map(rowOf)
  const ticked = rows.filter(r => r.ticked).length
  const left = bookingLeft({ noOrder, lines: rows, extras: undecided, nothing, has, temps, problem, done: chk.corrective_action })
  const wants = part => tried && left.some(x => x.key === part)

  // ── Saving ──
  const addLine = x => ({
    item_id: x.item.id, quote_id: x.quote_id || null,
    pack: x.quote_id ? null : { name: x.pack.name || 'pack', count: x.pack.count || 1, qty: x.pack.qty, unit: x.pack.unit },
    received_qty: x.qty, ...(x.idx != null ? { invoice_idx: x.idx } : {}),
    // A price typed by hand (or changed from the price list's) is what was paid.
    ...(prices && (!x.manual || priceTyped(x)) ? { invoice_price: x.price ?? null } : {}),
    note: noOrder
      ? (x.manual || !x.description || x.description === x.item.name ? null : `Invoiced as ${x.description}`.slice(0, 500))
      : `Not ordered: invoiced as ${x.description}`.slice(0, 500),
  })
  const check = () => ({
    packaging_ok: chk.packaging_ok, damage_ok: chk.damage_ok, quality_ok: chk.quality_ok, accepted: chk.accepted,
    chilled_temp_c: has.chilled ? chk.chilled_temp_c : null, frozen_temp_c: has.frozen ? chk.frozen_temp_c : null,
    corrective_action: chk.corrective_action,
  })
  const toSend = () => (isNew ? {
    supplier_id: po.supplier_id, received_date: f.day, supplier_ref: f.ref.trim() || null, notes: f.notes,
    ...(reading ? { invoice_id: reading.invoice.id } : {}),
    lines: added.filter(x => x.qty > 0).map(addLine),
    check: check(),
  } : {
    stamp: po.stamp, notes: f.notes,
    ...(reading ? { invoice_id: reading.invoice.id } : {}),
    ...(noOrder && f.day !== po.delivery_date ? { received_date: f.day } : {}),
    lines: po.lines.map(l => {
      const inv = lineInv[l.id]
      const r = rowOf(l)
      return {
        id: l.id, received_qty: Number(r.received_qty) || 0,
        status: r.status || (noOrder ? 'ok' : receiveStatusFor(l.qty, r.received_qty)),
        note: r.note,
        ...(inv ? { invoice_idx: inv.idx, invoice_idxs: [inv.idx, ...(inv.others || [])], ...(prices ? { invoice_price: inv.price } : {}) } : {}),
      }
    }),
    add: added.filter(x => x.qty > 0).map(addLine),
    check: check(),
  })
  const bodyNow = useRef(toSend)
  bodyNow.current = toSend
  const save = useMutation({
    // With no connection it fails at once and says so, rather than spin: what was typed is kept, and it is tried again.
    networkMode: 'always',
    mutationFn: async () => {
      const body = toSend()
      const there = await beforeAgain(api, po, sent.current)
      if (there) return { saved: there, asSent: !later() }
      sent.current = { at: Date.now(), body }
      remember()
      try {
        return { saved: await (isNew ? api.post(`/purchasing/venues/${po.venue_id}/deliveries`, body) : api.post(`/purchasing/pos/${po.id}/receive`, body)), asSent: true }
      } catch (err) {
        // Refused: nothing was saved. With no answer it may have been, and the next try looks first.
        if (err?.status && err.status < 500) { sent.current = null; remember() }
        const { code, by, at, corrected, own } = err?.body || {}
        if (['booked_in', 'changed_meanwhile'].includes(code)) {
          takenBy(code === 'booked_in' ? { by, at, corrected, own } : { changed: true })
          qc.invalidateQueries({ queryKey: ['purchase-order', po.id] })
        }
        throw err
      }
    },
    onSuccess: ({ saved, asSent }) => {
      if (finished.current) return
      finished.current = true
      dropKept(key)
      if (!here.current) {
        // Left while it was saving: the page they are on now stays, and hears of it.
        for (const k of ['purchase-order', 'purchase-orders', 'fs-deliveries']) qc.invalidateQueries({ queryKey: [k] })
      } else if (asSent) onSaved(saved)
      else setGotThere(saved)
    },
    onError: err => setWaits(!err?.status),
  })
  useEffect(() => { if (online && waits && !taken && !save.isPending) save.mutate() }, [online])
  const goTo = part => top.current?.querySelector('[data-part="' + part + '"]')?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  const bookIn = () => {
    if (finished.current || taken) return
    if (left.length) { setTried(true); goTo(left[0].key) }
    else save.mutate()
  }
  const noAnswer = save.error && !(save.error.status && save.error.status < 500)

  const inv = reading?.invoice
  const charges = inv ? inv.lines.filter(l => l.is_charge) : []
  const what = correcting ? 'Save the correction' : 'Book it in'
  // The day of the food safety check: a correction stays on the day the goods came, which is today when nothing had come yet.
  const had = po.lines.some(l => Number(l.received_qty) > 0)
  const day = noOrder ? f.day : (correcting && had && po.delivery_check?.delivery_date) || now.date
  return (
    <div className={cn('space-y-4 scroll-mt-4', phone && 'pb-44')} role="region" aria-label={correcting ? 'Correct the delivery' : 'Book it in'} data-testid="receive-form" ref={top}>
      <OrdersHead title={(correcting ? 'Correct ' : 'Book in ') + po.supplier_name} says={taken ? '' : bookingSays(po, now)}>
        {/* It opens where Book it in was: the second tap of a double tap on that doesn't close it again. */}
        <Btn onClick={() => { if (answersNow(openedAt.current, Date.now())) goOut(onClose) }} data-testid="receive-back">{isNew ? 'All orders' : 'Back to the order'}</Btn>
      </OrdersHead>
      {leaving && (
        <Ask title="Leave without saving?" testid="receive-leave" text={keptHere ? 'The photos you picked aren\'t read yet, so they are lost. What you typed stays on this device.' : 'What you typed here is lost.'} yes="Yes, leave" no="Stay here"
          onYes={() => { const go = leaving; setLeaving(null); go() }} onNo={() => setLeaving(null)} />
      )}
      {carriedOn && !taken && !gotThere && (
        <Note tone="info" testid="receive-kept">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex-1 min-w-[14rem]">Carrying on from what was typed on this device {nearTime(first.at, now, po.timezone)}.</span>
            <ConfirmDelete text="Start again" label="Start again" confirmLabel="Yes, start again" onConfirm={startAgain} disabled={save.isPending} />
          </div>
        </Note>
      )}
      <fieldset disabled={save.isPending || !!gotThere || !!taken} className="space-y-4 min-w-0">
        {noOrder && (
          <Section title="When it came" testid="no-order-delivery">
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="It arrived on" group>
                <DateButton value={f.day} onChange={v => set({ day: v })} min={addDays(po.today, -NO_ORDER_DAYS)} max={po.today} label="The day it arrived" className="w-full" />
              </Field>
              {isNew && (
                <Field label="Their delivery note or invoice number (optional)">
                  <input className={inputCls} value={f.ref} maxLength={100} onChange={e => set({ ref: e.target.value })} data-testid="no-order-ref" placeholder="e.g. DN-4471" />
                </Field>
              )}
            </div>
          </Section>
        )}

        {/* The invoice, read first: one line until somebody wants it. */}
        {inv ? (
          <Section title="Their invoice">
            <div className="space-y-2" data-testid="inv-summary">
              <p className="text-sm">
                {ASSISTANT_NAME} read {inv.supplier_name ? <strong>{inv.supplier_name}</strong> : 'the invoice'}
                {inv.invoice_number ? ` number ${inv.invoice_number}` : ''}{inv.invoice_date ? `, ${fmtDate(inv.invoice_date)}` : ''}
                {prices && inv.total != null ? `, ${money(inv.total)} in all` : ''}: {count(inv.lines.filter(l => !l.is_charge).length, 'line')}.
                {' '}Check them against what is here.
              </p>
              {inv.notes && <Note>{inv.notes}</Note>}
              {prices && charges.length > 0 && (
                <p className="text-[13px] text-muted-foreground">Also charged: {charges.map(c => `${c.description}${c.line_total != null ? ' ' + money(c.line_total) : ''}`).join(', ')}.</p>
              )}
              <Btn kind="quiet" className="-ml-3" onClick={readAnother}>Read another file</Btn>
            </div>
          </Section>
        ) : reader ? (
          <Section title="Their invoice or delivery note" actions={<Btn kind="quiet" onClick={() => goOut(() => setReader(false))}>Not now</Btn>}>
            <InvoiceReader po={po} onRead={applyReading} />
          </Section>
        ) : ai?.can_chat && (
          <div className="rounded-xl border bg-background px-4 py-3 flex flex-wrap items-center gap-3">
            <p className="flex-1 min-w-[12rem] text-sm">Got their invoice? {ASSISTANT_NAME} can fill this in from a photo of it.</p>
            <Btn onClick={() => setReader(true)} data-testid="inv-open"><Sparkles className="w-4 h-4" />Read the invoice</Btn>
          </div>
        )}

        {po.lines.length > 0 && (
          <div data-part="lines">
            <Section title="What came" bodyClass="p-0"
              actions={!noOrder && (ticked < rows.length
                ? <Btn kind="next" className="w-full sm:w-auto" onClick={tickAll} data-testid="receive-all">
                    <CheckCircle2 className="w-5 h-5" />{ticked ? 'The rest came as ordered' : reading ? 'It all came as it says' : 'Everything came as ordered'}
                  </Btn>
                : <Chip tone="done" testid="receive-all-ticked">All ticked</Chip>)}>
              <div className="divide-y">
                {po.lines.map(l => {
                  const r = rowOf(l)
                  return (
                    <ArrivedLine key={l.id} l={l} r={r} noOrder={noOrder} auto={noOrder ? 'ok' : receiveStatusFor(l.qty, r.received_qty)} wanted={wants('lines')}
                      missing={!!reading && missing.includes(l.id)} set={patch => setRow(l, patch)}>
                      {lineInv[l.id] && (
                        <InvoiceLineNote inv={lineInv[l.id]} line={l} prices={prices} came={Number(r.received_qty) || 0}
                          onPrice={v => set(x => ({ lineInv: { ...x.lineInv, [l.id]: { ...x.lineInv[l.id], price: v } } }))}
                          onUnlink={() => unlink(l.id)} />
                      )}
                    </ArrivedLine>
                  )
                })}
              </div>
            </Section>
          </div>
        )}

        {(extras.length > 0 || noOrder) && (
          <div data-part="extras">
            <ExtrasSection po={po} extras={extras} setExtras={setExtras} prices={prices} canSetup={canSetup}
              lineInv={lineInv} onCameInstead={cameInstead} onAdd={noOrder ? () => setAdding(true) : null} />
          </div>
        )}

        {(has.chilled || has.frozen) && (
          <Section title="How cold is it?" hint="Put the thermometer in or between the packs.">
            <div className="grid sm:grid-cols-2 gap-4">
              {COLD.filter(k => has[k]).map(k => <TempField key={k} storage={k} value={temps[k]} wanted={wants(k)} onChange={v => setC({ [k + '_temp_c']: v })} />)}
            </div>
          </Section>
        )}

        <Section title="Is it fit to take?" hint={'Kept in Food safety as the delivery check for ' + fmtDate(day) + '.'}>
          <div>
            <YesNo label="The packaging is whole and clean" value={chk.packaging_ok} onChange={v => setC({ packaging_ok: v })} />
            <YesNo label="Nothing is damaged" value={chk.damage_ok} onChange={v => setC({ damage_ok: v })} />
            <YesNo label="Quality and dates are fine" value={chk.quality_ok} onChange={v => setC({ quality_ok: v })} />
            <YesNo label="You accept the delivery" value={chk.accepted} onChange={v => setC({ accepted: v })} />
          </div>
          {problem && (
            <div data-part="done">
              <Field label="What was done about it?">
                <input className={cn(inputCls, wants('done') && 'border-amber-500')} value={chk.corrective_action} maxLength={2000} data-testid="receive-done-about"
                  onChange={e => setC({ corrective_action: e.target.value })} placeholder="e.g. Sent back, credit asked for" />
              </Field>
            </div>
          )}
          <Field label="Note (optional)"><input className={inputCls} value={f.notes} maxLength={2000} onChange={e => set({ notes: e.target.value })} /></Field>
        </Section>
      </fieldset>
      {ai && !ai.can_chat && !inv && <InvoiceReader po={po} onRead={applyReading} />}

      {adding && (
        <ItemPickModal po={po} canSetup={canSetup} prices={prices} initialName="" title={`What came from ${po.supplier_name}?`}
          newLabel={mine => (mine.length ? 'Another pack' : 'As it came packed')}
          onClose={() => setAdding(false)} onPick={addManual} />
      )}

      <EndBar phone={phone} testid="receive-bar">
        {gotThere ? (
          <>
            <Note className="basis-full" testid="receive-got-there">Your first try got there after all, so it is booked in. What you changed after it isn&apos;t saved: open the order and correct it.</Note>
            <Btn kind="main" className={cn(phone && 'w-full')} onClick={() => onSaved(gotThere)}>Open the order</Btn>
          </>
        ) : taken ? (
          <>
            <Note tone="late" className="basis-full" testid="receive-taken">{takenSays(taken, now, po.timezone, touched ? keptHere : null)}</Note>
            <Btn kind="main" className={cn(phone && 'w-full')} onClick={() => { finished.current = true; if (!taken.changed) dropKept(key); onClose() }} data-testid="receive-see">{taken.changed ? 'See the order now' : 'See what was booked in'}</Btn>
          </>
        ) : (
          <>
            {!online && (
              <p className="basis-full text-sm text-amber-800 flex items-center gap-2" role="status" data-testid="receive-offline">
                <WifiOff className="w-4 h-4 shrink-0" />{waits ? 'No connection. It is booked in by itself when it is back. Keep this open, or carry on later: nothing is lost.' : 'No connection. Carry on: what you type is kept on this device.'}
              </p>
            )}
            {save.error && (online || !waits) && (
              <div className="basis-full space-y-1" data-testid="receive-error">
                <ErrorNote error={save.error} />
                {noAnswer && keptHere && <p className="text-[13px] text-muted-foreground">What you typed is kept on this device. Trying again never books it in twice.</p>}
              </div>
            )}
            <span role="status" className={cn('text-sm flex-1 min-w-[10rem]', left.length ? (tried ? 'text-amber-800 font-semibold' : 'text-muted-foreground') : 'text-emerald-700 font-medium')} data-testid="receive-left" data-left={left[0]?.key || ''}>
              {left[0]?.text || (!online && waits ? '' : correcting ? 'Ready to save.' : 'Ready to book in.')}
            </span>
            <Btn kind="main" className={cn(phone && 'w-full h-14 text-base')} busy={save.isPending} onClick={bookIn} data-testid="receive-save">
              {!save.isPending && <PackageCheck className="w-5 h-5" />}{noAnswer && online ? 'Try again' : what}
            </Btn>
          </>
        )}
      </EndBar>
    </div>
  )
}

/** A delivery booked in without a purchase order (migration 238). */
export function NoOrderBadge() {
  return <Chip tone="info" testid="no-order-badge">No order</Chip>
}

export function NotOrderedBadge() {
  return <Chip tone="info" className="ml-1 align-middle">Not ordered</Chip>
}

export function NewLineBadge() {
  return <Chip tone="done" className="ml-1 align-middle">New</Chip>
}

/** A line added on receipt as an ordinary line: what arrived, at the invoice's price and VAT where read. */
export function addedAsLine(l) {
  return {
    qty: l.received_qty ?? 0,
    price: l.invoice_price ?? l.price,
    vat_rate: l.invoice_vat_rate ?? l.vat_rate,
  }
}

/** Net and VAT of the lines that arrived without being ordered, or null when there are none. */
export function notOrderedTotals(lines) {
  const added = (lines || []).filter(l => l.added_on_receipt && l.price != null)
  if (!added.length) return null
  const t = orderTotals(added.map(addedAsLine))
  return { net: t.subtotal, vat: t.vat }
}
