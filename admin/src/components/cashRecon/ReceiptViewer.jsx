// src/components/cashRecon/ReceiptViewer.jsx
//
// The receipt viewer: the one way a petty cash receipt is looked at (the
// receipts page, the day, the phone, the dashboard's widgets). It opens over
// the page, which stays as it was. The picture zooms (pinch, the wheel with
// Ctrl, the buttons, a double tap), moves and turns; a long thin till receipt
// opens wide enough to read, from its top. What it was for, the amount and the
// items are beside it, or under it on a phone.
//
//   const receipts = useReceiptViewer({ venueId, expenses, categories, canChange, onItems })
//   <ReceiptThumb expense={e} onOpen={() => receipts.open(e)} />
//   {receipts.viewer}
//     expenses     with `date`; the viewer goes through the ones with a receipt
//     onItems      [{ id, items }] once a change of the items is saved
//   <ReceiptViewer receipts at onAt onClose />   one drawn by hand: a photo not saved yet
//
// A PDF shows in the browser's own reader where it has one that works in a
// page (a computer); elsewhere, as for a file that can't be opened, it says so
// and offers the file. The sums are receiptView.js's.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { format, parseISO } from 'date-fns'
import {
  ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Download, ExternalLink, FileText, Loader2, Maximize, Receipt, RotateCw, ScanLine, X, ZoomIn, ZoomOut,
} from 'lucide-react'
import { byReceipt, cleanItems } from '@shared/cashExpenses.js'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Chip, ErrorNote, IconBtn, Note, btnCls } from '@/components/kit'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { useAiStatus } from '@/components/ai/ChatView'
import { ItemList, ItemsField } from './ReceiptItems'
import { hold, isLong, opening, toRead, whole, wholeScale, zoomed } from './receiptView'
import { CardBadge, CashReadOnly, fmt, parseNum } from './parts'

export const isPdf = (url, file) => file?.type === 'application/pdf' || /\.pdf($|[?#])/i.test(url || '')

/** The receipt in a list: its small picture to tap, or a mark that there is none. */
export function ReceiptThumb({ expense: e, onOpen, className }) {
  const box = cn('h-14 w-14 shrink-0 rounded-lg border overflow-hidden flex items-center justify-center bg-muted text-muted-foreground', className)
  if (!e.receipt_url) return <span className={cn(box, 'border-dashed bg-transparent')} data-testid="no-receipt"><Receipt className="w-5 h-5" /></span>
  const small = e.receipt_small_url || (isPdf(e.receipt_url, e.file) ? null : e.receipt_url)
  return (
    // kit-ok: the receipt itself is the button
    <button type="button" onClick={onOpen} aria-label={'Open the receipt for ' + e.description} className={cn(box, 'touch-manipulation hover:border-foreground')} data-testid="receipt-thumb">
      {small ? <img src={small} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover object-top" />
        : <span className="flex flex-col items-center text-[13px] font-medium"><FileText className="w-5 h-5" />PDF</span>}
    </button>
  )
}

export function useReceiptViewer({ venueId, expenses, categories, canChange = false, onItems }) {
  const [key, setKey] = useState(null)
  const list = useMemo(() => {
    const names = Object.fromEntries((categories ?? []).map(c => [c.id, c.name]))
    return byReceipt(expenses.map(e => ({ ...e, category_name: e.category_name ?? names[e.category_id] ?? e.category ?? null }))).filter(r => r.receipt_url)
  }, [expenses, categories])
  const at = list.findIndex(r => r.key === key)
  return {
    open: e => setKey(list.find(r => r.parts.some(p => p.id === e.id))?.key ?? null),
    viewer: at < 0 ? null : (
      <ReceiptViewer venueId={venueId} receipts={list} at={at} onAt={i => setKey(list[i].key)} onClose={() => setKey(null)} canChange={canChange} onItems={onItems} />
    ),
  }
}

const REACH = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled])'
const typingIn = el => /^(INPUT|TEXTAREA|SELECT)$/.test(el?.tagName ?? '')

export function ReceiptViewer({ venueId, receipts, at, onAt, onClose, canChange = false, onItems }) {
  const receipt = receipts[at]
  const box = useRef(null)
  const stage = useRef(null)
  const [more, setMore] = useState(false)      // the details, opened up on a phone
  const [dirty, setDirty] = useState(false)    // items changed here and not saved
  const [leaving, setLeaving] = useState(null) // where to, once they say so
  const go = to => { if (dirty) setLeaving(() => to); else to() }
  const move = n => { if (receipts[at + n]) go(() => onAt(at + n)) }
  const close = () => go(onClose)
  const keys = useRef(null)
  useUnsavedWork(dirty)

  keys.current = e => {
    if (e.key === 'Escape') { e.preventDefault(); if (leaving) setLeaving(null); else close(); return }
    if (e.key === 'Tab') {
      const items = [...box.current.querySelectorAll(REACH)].filter(el => el.getClientRects().length)
      const i = items.indexOf(document.activeElement)
      const last = e.shiftKey ? i <= 0 : i < 0 || i === items.length - 1
      if (last) { e.preventDefault(); items[e.shiftKey ? items.length - 1 : 0]?.focus() }
      return
    }
    if (typingIn(e.target) || e.ctrlKey || e.metaKey || e.altKey) return
    const act = { ArrowLeft: () => move(-1), ArrowRight: () => move(1), '+': () => stage.current?.zoom(1.5), '=': () => stage.current?.zoom(1.5), '-': () => stage.current?.zoom(1 / 1.5), r: () => stage.current?.turn(),
      ArrowUp: () => stage.current?.by(0, 80), ArrowDown: () => stage.current?.by(0, -80) }[e.key]
    if (act) { e.preventDefault(); act() }
  }
  useEffect(() => {
    const before = document.activeElement
    box.current?.focus({ preventScroll: true })
    // Before a window this opened over hears the key: Escape closes only the viewer.
    const onKey = e => { keys.current(e); if (e.key === 'Escape' || e.key === 'Tab') e.stopPropagation() }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      if (before?.isConnected) before.focus?.({ preventScroll: true })
    }
  }, [])

  const [first] = receipt.parts
  const name = receipt.parts.map(p => p.description).filter(Boolean).join(', ') || 'Receipt'
  const pdf = isPdf(receipt.receipt_url, receipt.file)
  const quiet = e => e.stopPropagation()

  return createPortal(
    <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={'The receipt for ' + name} data-testid="receipt-viewer"
      onClick={quiet} onPointerDown={quiet} onTouchStart={quiet} onMouseDown={quiet}
      // kit-ok: the whole screen is the picture's
      className="fixed inset-0 !m-0 z-[70] bg-background flex flex-col outline-none"
      style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="flex items-center gap-1 px-2 py-1 border-b shrink-0">
        <p className="flex-1 min-w-0 px-2 truncate text-base font-semibold">{receipt.date ? format(parseISO(receipt.date), 'EEE d MMM yyyy') : 'Not saved yet'}</p>
        {receipts.length > 1 && (
          <span className="flex items-center shrink-0">
            <IconBtn icon={ChevronLeft} label="The receipt before" disabled={at === 0} onClick={() => move(-1)} />
            <span className="text-sm tabular-nums whitespace-nowrap" data-testid="receipt-place">{at + 1} of {receipts.length}</span>
            <IconBtn icon={ChevronRight} label="The next receipt" disabled={at === receipts.length - 1} onClick={() => move(1)} />
          </span>
        )}
        <IconBtn icon={X} label="Close the receipt" onClick={close} />
      </div>
      {leaving && (
        <div role="alertdialog" aria-label="Leave without saving the items?" className="shrink-0 border-b border-amber-300 bg-amber-50 text-amber-900 px-4 py-2 flex flex-wrap items-center gap-2">
          <p className="text-sm flex-1 min-w-[12rem]">The items you changed aren&apos;t saved.</p>
          <Btn className="h-12 text-foreground" onClick={() => setLeaving(null)}>Keep editing</Btn>
          <Btn kind="danger" className="h-12" onClick={() => { setDirty(false); setLeaving(null); leaving() }}>Leave without saving</Btn>
        </div>
      )}

      <div className="flex-1 min-h-0 flex flex-col min-[900px]:flex-row">
        {pdf ? <PdfStage url={receipt.receipt_url} /> : <PictureStage key={receipt.receipt_url} control={stage} url={receipt.receipt_url} name={name} />}

        <div className={cn('shrink-0 border-t bg-background flex flex-col min-h-0 min-[900px]:border-t-0 min-[900px]:border-l min-[900px]:w-[23rem] min-[900px]:max-h-none', more ? 'max-h-[62%]' : 'max-h-[40%]')}>
          {/* kit-ok: the whole line opens the details, on a phone only */}
          <button type="button" aria-expanded={more} onClick={() => setMore(!more)} data-testid="receipt-more"
            className="min-[900px]:hidden flex items-center gap-3 min-h-[56px] px-4 text-left touch-manipulation">
            <span className="flex-1 min-w-0 truncate text-base font-semibold">{more ? 'Hide the details' : name}</span>
            {!more && <span className="text-base font-semibold tabular-nums">{fmt(receipt.amount)}</span>}
            {more ? <ChevronDown className="w-5 h-5" /> : <ChevronUp className="w-5 h-5" />}
          </button>
          <div className={cn('overflow-y-auto px-4 pb-4 space-y-4 min-[900px]:pt-4 min-[900px]:block', !more && 'hidden')} data-testid="receipt-details">
            {/* canChange says who may: a day that is sent in is read-only, and takes the items. */}
            <CashReadOnly.Provider value={false}>
              <Details key={receipt.key} venueId={venueId} receipt={receipt} canChange={canChange && !!first?.id} onItems={onItems} onDirty={setDirty} />
            </CashReadOnly.Provider>
            {!receipt.file && (
              <div className="flex flex-wrap gap-2 border-t pt-4">
                <a href={receipt.receipt_url} target="_blank" rel="noopener noreferrer" className={btnCls('plain', 'h-12')}><ExternalLink className="w-4 h-4" /> Open the file</a>
                <a href={receipt.receipt_url} download className={btnCls('plain', 'h-12')}><Download className="w-4 h-4" /> Download</a>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** What it was for, first in one line, then the items, for each part of the receipt. */
function Details({ venueId, receipt, canChange, onItems, onDirty }) {
  const api = useApi()
  const { data: ai } = useAiStatus()
  // The next receipt may show by the time an answer comes: this one's is over.
  const here = useRef(true)
  useEffect(() => { here.current = true; return () => { here.current = false } }, [])
  const [draft, setDraft] = useState(null) // { [expense id]: items } while they are being changed
  const [read, setRead] = useState(false)  // the draft is Pepper's reading
  const [busy, setBusy] = useState(null)   // 'read' or 'save'
  const [error, setError] = useState(null)
  // What was saved here, until the list it came from is read again.
  const [kept, setKept] = useState({})
  const parts = receipt.parts.map(p => (kept[p.id] ? { ...p, items: kept[p.id] } : p))
  const split = parts.length > 1
  const none = parts.every(p => !p.items?.length)
  const start = (items, byPepper = false) => { setDraft(items); setRead(byPepper); setError(null); onDirty(byPepper) }
  const stop = () => { setDraft(null); setError(null); onDirty(false) }
  const change = next => { setDraft(next); onDirty(true) }

  async function run(what, work) {
    setBusy(what); setError(null)
    try { await work() } catch (e) { if (here.current) setError(e) }
    if (here.current) setBusy(null)
  }
  const readThem = () => run('read', async () => {
    const { expenses } = await api.post('/ai/receipts/items', { venue_id: venueId, expense_id: parts[0].id })
    if (here.current) start({ ...Object.fromEntries(parts.map(p => [p.id, []])), ...Object.fromEntries(expenses.map(e => [e.id, e.items])) }, true)
  })
  const save = () => run('save', async () => {
    const { expenses } = await api.put(`/venues/${venueId}/cash-recon/expenses/items`, { expenses: parts.map(p => ({ id: p.id, items: cleanItems(draft[p.id]) })) })
    if (here.current) { setKept(Object.fromEntries(expenses.map(e => [e.id, e.items]))); stop() }
    onItems?.(expenses)
  })

  return (
    <div className="space-y-4">
      {split && <p className="flex justify-between gap-3 text-base font-semibold"><span>One receipt, {parts.length} expenses</span><span className="tabular-nums">{fmt(receipt.amount)}</span></p>}
      {draft && read && <Note tone="info">{ASSISTANT_NAME} read these off the receipt. Check them, then save.</Note>}
      {parts.map((p, n) => (
        <div key={p.id ?? n} className={cn('space-y-2', split && 'rounded-lg border p-3')} data-testid="receipt-part">
          <div className="flex items-start gap-3 text-base font-semibold">
            <p className="flex-1 min-w-0 break-words">{p.description || 'Not described yet'}</p>
            <p className="tabular-nums shrink-0">{fmt(p.amount)}</p>
          </div>
          <p className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
            {p.category_name && <Chip>{p.category_name}</Chip>}
            {p.paid_by_card ? <CardBadge /> : <Chip>From the till</Chip>}
            {parseNum(p.vat_amount) > 0 && <span className="tabular-nums">VAT {fmt(p.vat_amount)}</span>}
          </p>
          {p.notes && <p className="text-sm text-muted-foreground break-words">{p.notes}</p>}
          {draft
            ? (
              <fieldset disabled={busy === 'save'} className="min-w-0">
                <ItemsField open items={draft[p.id]} amount={p.amount} onChange={items => change({ ...draft, [p.id]: items })}
                  parts={parts.map((x, i) => ({ id: x.id, label: x.description || 'Part ' + (i + 1), here: x.id === p.id }))}
                  onMove={(i, to) => change({ ...draft, [p.id]: draft[p.id].filter((_, x) => x !== i), [to]: [...draft[to], draft[p.id][i]] })} />
              </fieldset>
            )
            : <ItemList items={p.items} amount={p.amount} limit={30} />}
        </div>
      ))}
      <ErrorNote error={error} />
      {canChange && (draft
        ? (
          <div className="flex flex-wrap gap-2">
            <Btn kind="main" className="h-12" busy={busy === 'save'} onClick={save} data-testid="items-save">Save the items</Btn>
            <Btn className="h-12" disabled={!!busy} onClick={stop}>Cancel</Btn>
          </div>
        )
        : (
          <div className="flex flex-wrap gap-2">
            {none && ai?.can_chat && <Btn kind="next" className="h-12" busy={busy === 'read'} onClick={readThem} data-testid="items-read">{busy !== 'read' && <ScanLine className="w-4 h-4" />}{busy === 'read' ? 'Reading the items…' : 'Read the items off the receipt'}</Btn>}
            <Btn className="h-12" disabled={!!busy} onClick={() => start(Object.fromEntries(parts.map(p => [p.id, p.items ?? []])))} data-testid="items-change">{none ? 'Type the items' : 'Change the items'}</Btn>
          </div>
        ))}
    </div>
  )
}

function Unshown({ children }) {
  return (
    <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-3 bg-muted p-6 text-center" data-testid="receipt-unshown">
      <FileText className="w-10 h-10 text-muted-foreground" />
      <p className="text-base max-w-sm">{children}</p>
    </div>
  )
}

function PdfStage({ url }) {
  const inPage = navigator.pdfViewerEnabled && window.matchMedia?.('(pointer: fine)').matches
  if (inPage) return <iframe src={url} title="The receipt" className="flex-1 min-h-0 min-w-0 w-full bg-muted" data-testid="receipt-pdf" />
  return (
    <Unshown>
      This receipt is a PDF, which can&apos;t be shown here.
      <a href={url} target="_blank" rel="noopener noreferrer" className={btnCls('next', 'h-12 mt-3 flex')}><ExternalLink className="w-4 h-4" /> Open the PDF</a>
    </Unshown>
  )
}

function PictureStage({ control, url, name }) {
  const el = useRef(null)
  const [pic, setPic] = useState(null)     // { w, h } once it is loaded
  const [failed, setFailed] = useState(false)
  const [room, setRoom] = useState(null)   // the stage's { w, h }
  const [view, setView] = useState(null)
  const fitted = useRef('open')            // how it was last fitted, kept when the stage changes size
  const fingers = useRef(new Map())
  const tap = useRef(null)
  const live = useRef({})
  live.current = { pic, room }

  useLayoutEffect(() => {
    const measure = () => setRoom({ w: el.current.clientWidth, h: el.current.clientHeight })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el.current)
    return () => ro.disconnect()
  }, [])
  // Opened, or the stage changed (the phone was turned, the details opened).
  useEffect(() => {
    if (!pic || !room?.w || !room?.h) return
    setView(v => (!v || fitted.current === 'open' ? opening(pic, room, v?.turn) : fitted.current === 'whole' ? whole(pic, room, v.turn) : hold(v, pic, room)))
  }, [pic, room])

  const change = fn => setView(v => (v ? fn(v, live.current.pic, live.current.room) : v))
  const zoom = (by, at = { x: 0, y: 0 }) => { fitted.current = 'own'; change((v, p, r) => zoomed(v, by, at, p, r)) }
  const by = (dx, dy) => { fitted.current = 'own'; change((v, p, r) => hold({ ...v, x: v.x + dx, y: v.y + dy }, p, r)) }
  const turn = () => { fitted.current = 'open'; change((v, p, r) => opening(p, r, (v.turn + 1) % 4)) }
  // All of it, or back to reading it.
  const isWhole = view && pic && room && view.scale <= wholeScale(pic, room, view.turn) * 1.01
  const fit = () => { fitted.current = isWhole ? 'own' : 'whole'; change((v, p, r) => (isWhole ? toRead : whole)(p, r, v.turn)) }
  control.current = { zoom, by, turn }

  // The wheel moves it, with Ctrl (or a trackpad's pinch) it zooms. Not
  // React's onWheel, which can't stop the page behind from zooming.
  useEffect(() => {
    const node = el.current
    const onWheel = e => {
      e.preventDefault()
      const b = node.getBoundingClientRect()
      if (e.ctrlKey || e.metaKey) zoom(Math.exp(-e.deltaY / 200), { x: e.clientX - b.left - b.width / 2, y: e.clientY - b.top - b.height / 2 })
      else by(-e.deltaX, -e.deltaY)
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const from = e => { const b = el.current.getBoundingClientRect(); return { x: e.clientX - b.left - b.width / 2, y: e.clientY - b.top - b.height / 2 } }
  const spread = () => { const [a, b] = [...fingers.current.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }
  function down(e) {
    if (e.button) return
    el.current.setPointerCapture?.(e.pointerId)
    fingers.current.set(e.pointerId, from(e))
    tap.current = fingers.current.size === 1 ? { ...from(e), at: Date.now(), last: tap.current?.done } : null
  }
  function moved(e) {
    if (!fingers.current.has(e.pointerId)) return
    const two = fingers.current.size === 2
    const was = two ? spread() : fingers.current.get(e.pointerId)
    fingers.current.set(e.pointerId, from(e))
    if (fingers.current.size > 2) return
    const now = two ? spread() : from(e)
    if (tap.current && Math.hypot(now.x - tap.current.x, now.y - tap.current.y) > 8) tap.current = null
    if (two) zoom(now.d / was.d, was)
    by(now.x - was.x, now.y - was.y)
  }
  function up(e) {
    fingers.current.delete(e.pointerId)
    const t = tap.current
    if (!t || e.type === 'pointercancel' || Date.now() - t.at > 400) return
    // The second of two quick taps: closer at that place, or all of it again.
    if (t.last && Date.now() - t.last < 350) {
      tap.current = null
      if (isWhole) zoom(2.5, t); else { fitted.current = 'whole'; change((v, p, r) => whole(p, r, v.turn)) }
    } else tap.current = { done: Date.now() }
  }

  const long = pic && room && view && isLong(pic, room, view.turn)
  return (
    <div className="flex-1 min-h-0 min-w-0 flex flex-col bg-muted">
      <div ref={el} onPointerDown={down} onPointerMove={moved} onPointerUp={up} onPointerCancel={up} data-testid="receipt-stage"
        data-scale={view?.scale.toFixed(3)} data-turn={view?.turn} data-x={view && Math.round(view.x)} data-y={view && Math.round(view.y)}
        className="relative flex-1 min-h-0 overflow-hidden touch-none select-none cursor-grab active:cursor-grabbing">
        {!failed && (
          <img src={url} alt={'The receipt for ' + name} draggable={false} onError={() => setFailed(true)}
            onLoad={e => setPic({ w: e.currentTarget.naturalWidth || 1, h: e.currentTarget.naturalHeight || 1 })}
            className={cn('absolute left-1/2 top-1/2 max-w-none pointer-events-none', !view && 'invisible')}
            style={pic && view ? { width: pic.w, height: pic.h, marginLeft: -pic.w / 2, marginTop: -pic.h / 2, transform: `translate(${view.x}px, ${view.y}px) rotate(${view.turn * 90}deg) scale(${view.scale})` } : undefined} />
        )}
        {!pic && !failed && <span role="status" className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-5 h-5 animate-spin" /> Opening the receipt…</span>}
        {failed && <div className="absolute inset-0 flex"><Unshown>This picture can&apos;t be opened. Try the file itself: Open the file, with the details.</Unshown></div>}
      </div>
      {!failed && (
        <div className="flex items-center justify-center gap-1 border-t bg-background px-2 py-1 shrink-0" role="group" aria-label="The picture">
          <IconBtn icon={ZoomOut} label="Smaller" disabled={!view || isWhole} onClick={() => zoom(1 / 1.5)} />
          <IconBtn icon={ZoomIn} label="Bigger" disabled={!view} onClick={() => zoom(1.5)} />
          <Btn kind="quiet" className="h-12" disabled={!view || (isWhole && !long)} onClick={fit} data-testid="receipt-fit"><Maximize className="w-4 h-4" /> {isWhole && long ? 'Read it' : 'All of it'}</Btn>
          <Btn kind="quiet" className="h-12" disabled={!view} onClick={turn} data-testid="receipt-turn"><RotateCw className="w-4 h-4" /> Turn</Btn>
        </div>
      )}
    </div>
  )
}
