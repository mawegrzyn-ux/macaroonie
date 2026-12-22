// src/components/vouchers/VouchersTab.jsx
//
// The Gift vouchers page's Vouchers tab (gift vouchers step V2): the record
// of every voucher. Totals (outstanding, sold and redeemed this month,
// expiring in 30 days; GET /api/vouchers/summary), a search (number, last 4
// characters, a name or a whole email: a code typed or scanned, whole or with
// a character wrong, is searched by its last 4 only, searchText(), so it
// never goes into an address), filters,
// the list (GET /api/vouchers, the code's last 4 only) and, for an owner or
// admin with Manage, Issue vouchers (components/vouchers/IssueModal.jsx).
// A row opens the voucher's drawer (components/vouchers/VoucherDrawer.jsx,
// ?voucher=<id>).

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Search, Plus, Loader2, Wallet, TrendingUp, TrendingDown, CalendarClock, ChevronRight, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ErrorNote, inputCls } from '@/components/staff/shared'
import { searchText, leftWords, neverSold, NEVER_SOLD_WORDS, STATUS_WORDS, KIND_WORDS, SELL_WORDS, dayWords } from '@shared/vouchers.js'
import { Card, StatusChip, Note, btn, primaryBtn, pounds } from './parts'
import IssueModal from './IssueModal'

export const STATE_TONE = { active: 'green', frozen: 'amber', pending: 'blue', inactive: 'muted', used: 'muted', expired: 'muted', cancelled: 'muted' }
// never_sold: cancelled before it was ever sold (neverSold()); Cancelled then lists vouchers that were sold (web merge fixes).
const STATUS_FILTERS = ['active', 'frozen', 'used', 'expired', 'cancelled', 'pending', 'inactive', 'never_sold']
const FILTER_WORDS = { ...STATUS_WORDS, never_sold: NEVER_SOLD_WORDS }
/** The states whose expiry date means something: until when it can be spent, or when it lapsed. */
export const LIVE = ['active', 'frozen', 'expired']
const PAGE = 50
const MAX_ROWS = 200

/**
 * What is left on a voucher, in a line: "£30 left of £50", "£30 left (sold
 * for £25)" once an adjust added more than it sold for (leftWords(), the
 * drawer's rule too), "Unused, £45", "Used". An item voucher cancelled or
 * expired shows its value only: nothing on the row says whether it was used
 * before, and its status says what happened. A sale not paid yet (pending:
 * a till's, V6) has nothing on it: "£25 when paid", never "£0 left of £25"
 * (wave 3 merge fixes). One cancelled before it was ever sold (neverSold():
 * a website purchase given up, a till's sale taken off, a printed card
 * cancelled with its batch) is "Never sold", whatever its form (website
 * steps' merge fixes: a given-up website purchase read "£0 left of £50").
 */
export function valueLine(v) {
  // A printed card not sold yet (V4): nothing on it; its batch's value, if it has one, comes with the sale.
  if (v.status === 'inactive') return v.kind !== 'item' && v.face_value_pence ? pounds(v.face_value_pence) + ' when sold' : 'Not sold yet'
  // Being sold: the value goes on when the sale is paid (a card with no value printed has none until then).
  if (v.status === 'pending') return v.face_value_pence ? pounds(v.face_value_pence) + ' when paid' : 'Not paid yet'
  if (neverSold(v)) return NEVER_SOLD_WORDS
  if (v.kind === 'item') {
    if (Number(v.uses_left) > 0) return 'Unused, ' + pounds(v.face_value_pence)
    return v.state === 'used' ? 'Used' : pounds(v.face_value_pence)
  }
  return pounds(v.balance_pence) + ' ' + leftWords(v.balance_pence, v.face_value_pence)
}

/** Where it was sold: "Office", "Till at Ware", "Website". */
export function soldLine(v) {
  if (!v.sold_channel) return 'Not sold yet'
  return SELL_WORDS[v.sold_channel] + (v.sold_venue_name ? ' at ' + v.sold_venue_name : '')
}

function Total({ icon: Icon, label, pence, sub, testId, onClick, active }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag type={onClick ? 'button' : undefined} onClick={onClick} data-testid={testId}
      className={cn('rounded-xl border bg-background p-3 text-left min-h-[88px] flex flex-col gap-1',
        onClick && 'touch-manipulation hover:bg-muted/60', active && 'ring-2 ring-primary')}>
      <span className="text-xs text-muted-foreground inline-flex items-center gap-1.5"><Icon className="w-4 h-4" /> {label}</span>
      <span className="text-xl font-semibold tabular-nums" data-testid={testId && testId + '-value'}>{pounds(pence)}</span>
      {sub && <span className="text-xs text-muted-foreground">{sub}</span>}
    </Tag>
  )
}

const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many)

export default function VouchersTab({ designs, settings, canManage, isOwnerOrAdmin, onOpen }) {
  const api = useApi()
  const [typed, setTyped] = useState('')
  const [q, setQ] = useState('')
  const [codeNote, setCodeNote] = useState(null)
  const [status, setStatus] = useState('')
  const [design, setDesign] = useState('')
  const [kind, setKind] = useState('')
  const [channel, setChannel] = useState('')
  // ?expiring=7 (Today's expiring vouchers card, gift vouchers step P2) opens the list on the
  // vouchers expiring in the next 7 days; the total's tap shows the next 30. 0: off.
  const [params] = useSearchParams()
  const [expiring, setExpiring] = useState(() => (Number(params.get('expiring')) === 7 ? 7 : 0))
  const [limit, setLimit] = useState(PAGE)
  const [issuing, setIssuing] = useState(false)

  const filters = { q, status, design, kind, channel, expiring: expiring || '', limit }
  const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== '' && v != null).map(([k, v]) => [k, String(v)])).toString()
  const list = useQuery({ queryKey: ['vouchers', 'list', filters], queryFn: () => api.get('/vouchers' + (qs ? '?' + qs : '')), placeholderData: p => p })
  const totals = useQuery({ queryKey: ['vouchers', 'summary'], queryFn: () => api.get('/vouchers/summary') })

  const search = e => {
    e?.preventDefault?.()
    // A code, whole or mistyped, is never sent in an address: search by its last 4 only.
    const asked = searchText(typed)
    if (asked.code) {
      setCodeNote({ hint: asked.q, whole: asked.code === 'whole' })
      setTyped(asked.q)
    } else setCodeNote(null)
    setQ(asked.q)
    setLimit(PAGE)
  }
  const clear = () => { setTyped(''); setQ(''); setCodeNote(null); setLimit(PAGE) }
  // After an issue the list shows everything again, so the new vouchers are at the top.
  const showAll = () => { clear(); setStatus(''); setDesign(''); setKind(''); setChannel(''); setExpiring(0) }
  const set = fn => v => { fn(v); setLimit(PAGE) }
  const t = totals.data
  const rows = list.data?.rows || []
  const filtered = q || status || design || kind || channel || expiring
  const canIssue = canManage && isOwnerOrAdmin

  return (
    <div className="space-y-4" data-testid="vch-vouchers">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" data-testid="vch-totals">
        <Total icon={Wallet} label="Outstanding" pence={t?.outstanding.gross} testId="vch-total-outstanding"
          sub={t ? plural(t.outstanding.count, 'voucher', 'vouchers') + (t.outstanding.spv_vat ? ', ' + pounds(t.outstanding.spv_vat) + ' VAT paid on item vouchers' : '') : ' '} />
        <Total icon={TrendingUp} label="Sold this month" pence={t?.sold.pence} testId="vch-total-sold"
          sub={t ? plural(t.sold.count, 'voucher', 'vouchers') : ' '} />
        <Total icon={TrendingDown} label="Redeemed this month" pence={t?.redeemed.pence} testId="vch-total-redeemed"
          sub={t ? plural(t.redeemed.count, 'time', 'times') : ' '} />
        <Total icon={CalendarClock} label="Expiring in 30 days" pence={t?.expiring.pence} testId="vch-total-expiring"
          sub={t ? plural(t.expiring.count, 'voucher', 'vouchers') + (expiring === 30 ? ', shown below' : expiring === 7 ? ', the next 7 days shown below' : ', tap to see them') : ' '}
          onClick={() => set(setExpiring)(expiring ? 0 : 30)} active={!!expiring} />
      </div>
      <ErrorNote error={totals.error} />

      <Card title="Vouchers" icon={Wallet} testId="vch-list-card"
        actions={canIssue && (
          <button type="button" className={btn} onClick={() => setIssuing(true)} data-testid="vch-issue-open">
            <Plus className="w-4 h-4" /> Issue vouchers
          </button>
        )}>
        <form onSubmit={search} className="flex flex-wrap gap-2" role="search">
          <label className="relative flex-1 min-w-[14rem]">
            <span className="sr-only">Search vouchers</span>
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={typed} onChange={e => setTyped(e.target.value)} placeholder="Voucher number, last 4 characters, name or email"
              className={cn(inputCls, 'h-12 pl-9')} data-testid="vch-search" autoComplete="off" spellCheck={false} />
          </label>
          <button type="submit" className={primaryBtn} data-testid="vch-search-go">Search</button>
          {q && <button type="button" className={btn} onClick={clear} data-testid="vch-search-clear"><X className="w-4 h-4" /> Clear</button>}
        </form>
        {codeNote && (
          <Note tone="blue" testId="vch-code-note">
            {codeNote.whole ? 'That was a whole code.' : 'That looks like a code with a character wrong, missing or extra.'}{' '}
            A code is never searched for, so it can&apos;t end up in a log: showing vouchers ending ...{codeNote.hint}.
            {!codeNote.whole && ' If the voucher isn\'t here, check the code and type its last 4 characters.'}
          </Note>
        )}
        <div className="grid gap-2 grid-cols-2 md:grid-cols-4">
          <select value={status} onChange={e => set(setStatus)(e.target.value)} aria-label="Status" data-testid="vch-filter-status"
            className="h-12 rounded-lg border bg-background px-3 text-sm touch-manipulation min-w-0">
            <option value="">Any status</option>
            {STATUS_FILTERS.map(s => <option key={s} value={s}>{FILTER_WORDS[s]}</option>)}
          </select>
          <select value={design} onChange={e => set(setDesign)(e.target.value)} aria-label="Design" data-testid="vch-filter-design"
            className="h-12 rounded-lg border bg-background px-3 text-sm touch-manipulation min-w-0">
            <option value="">Any design</option>
            {(designs || []).map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <select value={kind} onChange={e => set(setKind)(e.target.value)} aria-label="Kind" data-testid="vch-filter-kind"
            className="h-12 rounded-lg border bg-background px-3 text-sm touch-manipulation min-w-0">
            <option value="">Money and item</option>
            {Object.entries(KIND_WORDS).map(([k, w]) => <option key={k} value={k}>{w} vouchers</option>)}
          </select>
          <select value={channel} onChange={e => set(setChannel)(e.target.value)} aria-label="Sold" data-testid="vch-filter-channel"
            className="h-12 rounded-lg border bg-background px-3 text-sm touch-manipulation min-w-0">
            <option value="">Sold anywhere</option>
            {Object.entries(SELL_WORDS).map(([k, w]) => <option key={k} value={k}>Sold: {w}</option>)}
          </select>
        </div>
        <ErrorNote error={list.error} />
        {list.isLoading ? <Loader2 className="w-5 h-5 animate-spin text-muted-foreground mx-auto my-6" /> : !rows.length ? (
          <p className="text-sm text-muted-foreground py-6 text-center" data-testid="vch-list-empty">
            {filtered ? 'No vouchers match.' : settings?.enabled
              ? 'No vouchers yet.' + (canIssue ? ' Issue one from the office with Issue vouchers.' : '')
              : 'No vouchers yet. Switch gift vouchers on in Settings first.'}
          </p>
        ) : (
          <div className="rounded-xl border divide-y overflow-hidden" data-testid="vch-list">
            {rows.map(v => (
              <button key={v.id} type="button" onClick={() => onOpen(v.id)} data-testid={'vch-row-' + v.id}
                className="w-full min-h-[56px] flex items-center gap-3 text-left px-3 py-2 hover:bg-muted/60 touch-manipulation">
                <span className="flex-1 min-w-0">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-mono text-sm font-medium">{v.voucher_no}</span>
                    <span className="font-mono text-xs text-muted-foreground">...{v.code_hint}</span>
                    <StatusChip tone={STATE_TONE[v.state]} testId={'vch-row-state-' + v.id}>{STATUS_WORDS[v.state]}</StatusChip>
                    <span className="text-sm tabular-nums" data-testid={'vch-row-value-' + v.id}>{valueLine(v)}</span>
                  </span>
                  <span className="block text-xs text-muted-foreground mt-0.5 truncate">
                    {[v.design_name, soldLine(v), v.recipient_name ? 'for ' + v.recipient_name : null,
                      v.expires_on && LIVE.includes(v.state) ? (v.state === 'expired' ? 'expired ' : 'until ') + dayWords(v.expires_on) : null].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
              </button>
            ))}
          </div>
        )}
        {list.data?.more && (limit < MAX_ROWS
          ? <button type="button" className={btn} onClick={() => setLimit(l => Math.min(MAX_ROWS, l + PAGE))} data-testid="vch-more">Show more</button>
          : <p className="text-xs text-muted-foreground">Showing the newest {MAX_ROWS}: search or filter to find older vouchers.</p>)}
      </Card>

      {issuing && <IssueModal designs={designs || []} settings={settings} onClose={() => setIssuing(false)} onIssued={showAll} />}
    </div>
  )
}
