// src/components/stock/shared.jsx
//
// What the Stock page's tabs, its phone pages and its widgets share: the
// person's stock levels (GET /api/stock/meta), the venue's stock list, counts
// and transfers (one query each, so the tabs and what is said about them read
// the same copy), quantity words, the statuses, the parts drawn in more than
// one tab (finding an item, a line typed in several units, how a figure is
// worked out) and what a settings part holds that isn't saved. Every figure
// is the API's (shared/stock.js); nothing is worked out here but the preview
// of a line's total, by the same entriesToBase().
//
// Outside the area: useStockMeta, useStockList, EntriesEditor, CountStatus
// and matchItem.

import { createContext, useContext, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, Loader2, Plus, ScanLine, Search, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { canScan, scanBarcode } from '@/lib/officeApp'
import { NumInput } from '@/components/purchasing/shared'
import { Btn, Chip, IconBtn, Note, Pick, inputCls } from '@/components/kit'
import { noAnswer, savedBefore } from '@/components/kit/rules'
import { formatBase } from '@shared/procurement.js'
import { entriesToBase, signedBase, MAX_ENTRIES, COUNT_STATUSES, COUNT_KINDS, WASTE_KINDS, TRANSFER_STATUSES } from '@shared/stock.js'
import { pounds } from '@shared/costing.js'

export { formatBase, signedBase, pounds, COUNT_STATUSES, COUNT_KINDS, WASTE_KINDS, TRANSFER_STATUSES }

export const Spinner = () => <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-6" aria-label="Loading" />

// ── The page's opening, said by the tab that is open ─────────

/** { says, tools }: the places in the page's header (pages/Stock.jsx). None on the phone. */
export const StockHeadPlaces = createContext(null)

/** What this tab puts in the page's header: the sentence under its name and, on the right, its tools. Nothing on the phone. */
export function StockHead({ says, children }) {
  const at = useContext(StockHeadPlaces)
  return (
    <>
      {at?.says && createPortal(says || ' ', at.says)}
      {at?.tools && createPortal(children, at.tools)}
    </>
  )
}

// ── Reading ──────────────────────────────────────────────────

/**
 * A save that failed may still have got there: with no answer its list (`list`: transfers, waste,
 * adjustments) is read again and shows it if it did. What the window works on stays as it was until
 * then, or its sums would count that save twice; once it is known to be saved, everything is read again.
 */
export function lookAgain(qc, error, venueId, list) {
  if (savedBefore(error)) qc.invalidateQueries({ queryKey: ['stock'] })
  else if (noAnswer(error)) {
    qc.invalidateQueries({ queryKey: ['stock'], refetchType: 'none' })
    qc.invalidateQueries({ queryKey: ['stock', venueId, list] })
  }
}

export function useStockMeta(venueId) {
  const api = useApi()
  return useQuery({ queryKey: ['stock', 'meta', venueId ?? null], queryFn: () => api.get('/stock/meta' + (venueId ? '?venue_id=' + venueId : '')), staleTime: 60_000 })
}

/** The venue's stock list: every active item with on hand and its count units. */
export function useStockList(venueId, enabled = true) {
  const api = useApi()
  return useQuery({
    queryKey: ['stock', venueId], queryFn: () => api.get('/stock/venues/' + venueId), enabled: !!venueId && enabled,
  })
}

/** The venue's counts: the open ones first, then its last 30. */
export function useCounts(venueId) {
  const api = useApi()
  return useQuery({ queryKey: ['stock', venueId, 'counts'], queryFn: () => api.get(`/stock/venues/${venueId}/counts`), enabled: !!venueId })
}

/** The venue's transfers: { incoming, outgoing, history, can_send, sees_values }. */
export function useTransfers(venueId) {
  const api = useApi()
  return useQuery({ queryKey: ['stock', venueId, 'transfers'], queryFn: () => api.get(`/stock/venues/${venueId}/transfers`), enabled: !!venueId })
}

/** A trading day's waste at the venue (today's with no day). */
export function useWasteDay(venueId, day) {
  const api = useApi()
  return useQuery({
    queryKey: ['stock', venueId, 'waste', day || 'today'],
    queryFn: () => api.get(`/stock/venues/${venueId}/waste` + (day ? '?day=' + day : '')),
    enabled: !!venueId,
  })
}

// ── Words ────────────────────────────────────────────────────

export const when = at => (at ? new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '')
export const whenDay = at => (at ? new Date(at).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '')
export const dayWords = at => (at ? new Date(at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '')
export const qty = (n, unit) => (n == null ? 'not known' : n < 0 ? '-' + formatBase(-n, unit) : formatBase(n, unit))

// ── Statuses ─────────────────────────────────────────────────

const KIND_TONE = { spoilage: 'due', preparation: 'info', plate: 'plain' }

/** A waste reason's WRAP kind as a small badge (phase 4b). */
export function KindBadge({ kind }) {
  return <span data-testid="waste-kind" data-kind={kind}><Chip tone={KIND_TONE[kind]}>{WASTE_KINDS[kind]?.label || kind}</Chip></span>
}

const TRANSFER_TONE = { sent: 'info', received: 'done', cancelled: 'plain' }

/** A transfer's status as a small badge (phase 4b). */
export function TransferStatus({ status }) {
  return <span data-testid="transfer-status" data-status={status}><Chip tone={TRANSFER_TONE[status]}>{status === 'sent' ? 'On its way' : TRANSFER_STATUSES[status] || status}</Chip></span>
}

const COUNT_TONE = { draft: 'info', submitted: 'due', approved: 'done', cancelled: 'plain' }

export function CountStatus({ status }) {
  return <span data-testid="stock-count-status" data-status={status}><Chip tone={COUNT_TONE[status]}>{COUNT_STATUSES[status] || status}</Chip></span>
}

/**
 * A count dated before an approved one at the venue (the API's later_count):
 * on hand starts from each item's last count, so what that later count
 * counted keeps its figures whatever this one says.
 */
export function LaterCountNote({ later }) {
  if (!later) return null
  return (
    <Note testid="stock-count-later">
      A later count, of {when(later.counted_at)}, is already approved. The items it counted keep its figures: this one
      only changes items that count left out.
    </Note>
  )
}

// ── Parts ────────────────────────────────────────────────────

/** How a figure is worked out, behind a tap: the figure and what to do about it come first. */
export function HowItWorks({ label = 'How this is worked out', children, testid }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="space-y-1">
      <Btn kind="quiet" className="-ml-3 h-12" aria-expanded={open} onClick={() => setOpen(!open)}>
        {label}<ChevronDown className={cn('w-4 h-4 transition-transform', open && 'rotate-180')} />
      </Btn>
      {open && <div className="rounded-xl bg-muted px-4 py-3 text-sm space-y-2" data-testid={testid}>{children}</div>}
    </div>
  )
}

/** A name, code or barcode search over stock items (a scan types the barcode in). */
export function matchItem(i, q) {
  const t = String(q || '').trim().toLowerCase()
  if (!t) return true
  const scan = t.replace(/\s+/g, '')
  return i.name.toLowerCase().includes(t) || (i.code || '').toLowerCase().includes(t) || i.barcode === scan || (i.quote_barcodes || []).includes(scan)
}

/** The search box of a stock list, with the Office app's scanner beside it. */
export function FindBox({ value, onChange, placeholder = 'Name, code or barcode', onEnter, scan = true, testid, scanTestid, label = placeholder }) {
  return (
    <div className="flex gap-2 w-full">
      <div className="relative flex-1 min-w-0">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
        <input type="search" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} aria-label={label} data-testid={testid}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); onEnter?.() } }}
          className={cn(inputCls, 'pl-9 pr-12 [&::-webkit-search-cancel-button]:hidden')} />
        {value && <IconBtn icon={X} label="Clear" onClick={() => onChange('')} className="absolute right-0 top-1/2 -translate-y-1/2" />}
      </div>
      {scan && canScan() && (
        <IconBtn icon={ScanLine} label="Scan a barcode" className="border bg-background" data-testid={scanTestid}
          onClick={async () => { const code = await scanBarcode().catch(() => null); if (code) onChange(code) }} />
      )}
    </div>
  )
}

/**
 * Pick one of a list: type a name, a code or a barcode, or scan it; Enter
 * takes the only match. A short list (or `lately`, [{ id, name }] things
 * picked lately) is there to tap with nothing typed. `idOf` reads an entry's
 * id, `more` its small line, `match` its search.
 */
export function ItemFinder({ items, onPick, idOf = i => i.item_id, match = matchItem, more, lately, latelyWords = 'Lately', placeholder, scan = true, testid, pickTestid, scanTestid }) {
  const [search, setSearch] = useState('')
  const asked = search.trim()
  const all = asked ? items.filter(i => match(i, search)) : items.length <= 8 ? items : []
  const found = all.slice(0, 8)
  const pick = i => { setSearch(''); onPick(i) }
  const chips = !asked && !found.length && lately?.length > 0
  return (
    <div className="space-y-2">
      <FindBox value={search} onChange={setSearch} placeholder={placeholder} scan={scan} testid={testid} scanTestid={scanTestid}
        onEnter={() => { if (asked && all.length === 1) pick(all[0]) }} />
      {chips && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] text-muted-foreground">{latelyWords}</span>
          {lately.map(i => <Btn key={idOf(i)} onClick={() => pick(i)} className="h-12" data-testid={pickTestid}>{i.name}</Btn>)}
        </div>
      )}
      {found.length > 0 && (
        <div className="rounded-xl border divide-y bg-background overflow-hidden">
          {found.map(i => (
            // kit-ok: a whole row that picks an item
            <button key={idOf(i)} type="button" onClick={() => pick(i)} data-testid={pickTestid}
              className="w-full flex items-center gap-3 text-left px-3 py-2 text-sm hover:bg-muted min-h-[48px] touch-manipulation">
              <span className="flex-1 min-w-0"><span className="font-medium">{i.name}</span>{more && <span className="block text-[13px] text-muted-foreground">{more(i)}</span>}</span>
              <Plus className="w-4 h-4 text-muted-foreground shrink-0" />
            </button>
          ))}
        </div>
      )}
      {asked && all.length > found.length && <p className="text-[13px] text-muted-foreground">{all.length - found.length} more match. Type a little more.</p>}
      {asked && !found.length && <p className="text-sm text-muted-foreground">Nothing matches &quot;{asked}&quot;.</p>}
    </div>
  )
}

const unitOptions = units => units.map(u => ({ value: u.key, label: u.label }))

/** A quantity and its unit side by side, the box big enough to hit with a thumb. */
export function QtyUnit({ qty: n, unit, units, onQty, onUnit, disabled, label, qtyTestid, unitTestid, big = false, className, ...rest }) {
  return (
    <span className={cn('flex items-center gap-2 min-w-0', className)}>
      <NumInput value={n ?? null} onChange={onQty} disabled={disabled} aria-label={label} data-testid={qtyTestid} onFocus={e => e.target.select()} {...rest}
        className={cn('shrink-0 font-semibold text-center', big ? 'w-28 h-14 text-xl' : 'w-24 text-base')} />
      <Pick value={unit || ''} onChange={onUnit} disabled={disabled} label={'Unit of ' + label} data-testid={unitTestid} options={unitOptions(units)}
        className={cn('flex-1 min-w-0 max-w-[14rem]', big && 'h-14')} />
    </span>
  )
}

/** Enter in a count's box goes to the next one down the sheet. */
function nextBox(e) {
  if (e.key !== 'Enter') return
  e.preventDefault()
  const boxes = [...(e.currentTarget.closest('[data-count-lines]')?.querySelectorAll('[data-testid="stock-entry-qty"]') || [])]
  boxes[boxes.indexOf(e.currentTarget) + 1]?.focus()
}

/**
 * A line typed in several units: each entry a quantity and one of the
 * item's units (standard, its own, its packs), up to MAX_ENTRIES; the total
 * in the item's base unit beside them. onChange(entries) on every change.
 */
export function EntriesEditor({ item, entries, onChange, disabled, testid = 'stock-entries' }) {
  const units = item.units || []
  const list = entries?.length ? entries : [{ qty: null, unit: item.default_unit }]
  const set = (i, patch) => onChange(list.map((e, n) => (n === i ? { ...e, ...patch } : e)))
  const total = entriesToBase(list.filter(e => e.qty != null), units, item)
  // The total, unless it only says again what is in the box ("4 kg").
  const sum = total.qty_base == null ? '' : formatBase(total.qty_base, item.base_unit)
  const says = sum && sum !== list[0].qty + ' ' + units.find(u => u.key === (list[0].unit || item.default_unit))?.label ? sum : ''
  const more = !disabled && list.length < MAX_ENTRIES && list.at(-1)?.qty != null
  return (
    <div className="flex flex-col sm:flex-row-reverse sm:items-start gap-x-3 gap-y-1 w-full sm:w-auto shrink-0" data-testid={testid}>
      <div className="space-y-2 sm:w-[19rem]">
        {list.map((e, i) => (
          <div key={i} className="flex items-center gap-1">
            <QtyUnit big className="flex-1" qty={e.qty} unit={e.unit || item.default_unit} units={units} disabled={disabled} label={item.name + (i ? ' (' + (i + 1) + ')' : '')}
              onQty={v => set(i, { qty: v })} onUnit={unit => set(i, { unit })} qtyTestid="stock-entry-qty" unitTestid="stock-entry-unit" enterKeyHint="next" onKeyDown={nextBox} />
            {list.length > 1 && !disabled && <IconBtn icon={X} label="Take this unit off" onClick={() => onChange(list.filter((_, n) => n !== i))} />}
          </div>
        ))}
      </div>
      {/* Beside the boxes where there is room, its place kept, so the next line never moves as one is typed. */}
      {!disabled && (
        <div className={cn('flex sm:w-36 sm:min-h-[56px] sm:flex-col sm:items-end sm:justify-center items-center gap-x-2', !more && !total.problem && !says && 'hidden sm:flex')}>
          {more && (
            <Btn kind="quiet" className="-ml-3 sm:ml-0 h-12" data-testid="stock-entry-add"
              onClick={() => onChange([...list, { qty: null, unit: units.find(u => u.key !== list.at(-1)?.unit)?.key || item.default_unit }])}>
              <Plus className="w-4 h-4" />Another unit
            </Btn>
          )}
          {says && <span className="text-sm text-muted-foreground tabular-nums sm:px-3" data-testid="stock-entry-total">{says} in all</span>}
          {total.problem && <span className="text-sm text-red-700" role="alert">{total.problem}</span>}
        </div>
      )}
    </div>
  )
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const without = (edits, other) => Object.fromEntries(Object.entries(edits).filter(([k, v]) => !(k in other) || !same(v, other[k])))
/**
 * What a settings part holds over what is saved: only what was changed here
 * is kept, so a fresh copy from the server (another part's save fetches the
 * settings again) never puts the old value back over it, and nothing that is
 * saved is held on to: it would go out again later, over what someone else
 * saved meanwhile. -> { value, dirty, set, sending }
 *   save.mutate(value, sending(value)): once it is saved the boxes show what
 *   the server kept (1.255 as 1.26); what was typed meanwhile stays.
 */
export function useEdits(saved) {
  const [edits, setEdits] = useState({})
  // While a save is on its way, what is put back as it was is a change to it.
  const out = useRef(false)
  return {
    value: saved ? { ...saved, ...edits } : null,
    dirty: !!saved && Object.keys(edits).some(k => !same(edits[k], saved[k])),
    set: patch => setEdits(e => (out.current ? { ...e, ...patch } : without({ ...e, ...patch }, saved || {}))),
    sending: value => {
      out.current = true
      return { onSuccess: () => setEdits(e => without(e, value)), onSettled: () => { out.current = false } }
    },
  }
}
