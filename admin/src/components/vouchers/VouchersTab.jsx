// src/components/vouchers/VouchersTab.jsx
//
// The Gift vouchers page's Vouchers tab (gift vouchers step V2): find a
// voucher, and see at once what is left on it and how it stands. The find
// box comes first (number, last 4 characters, a name or a whole email: a
// code typed or scanned, whole or with a character wrong, is searched by its
// last 4 only, searchText(), so it never goes into an address; that is why
// it looks when asked and not as someone types). Then the figures (GET
// /api/vouchers/summary, put away while someone is looking for one), the
// filters behind one button, and the list (GET /api/vouchers, the code's last
// 4 only). A row opens the voucher's drawer (VoucherDrawer.jsx,
// ?voucher=<id>). Issue vouchers is the page's own button (pages/Vouchers.jsx).

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Search, SlidersHorizontal, Ticket, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, EmptyPage, ErrorNote, IconBtn, Note, Pick, inputCls } from '@/components/kit'
import { searchText, NEVER_SOLD_WORDS, STATUS_WORDS, KIND_WORDS, SELL_WORDS } from '@shared/vouchers.js'
import { RowArrow, Spinner, StateChip, listCls, rowCls } from './parts'
import { plural, untilLine, valueLine, voucherFigures, whoseLine } from './voucherWords'

// never_sold: cancelled before it was ever sold (neverSold()); Cancelled then lists vouchers that were sold (web merge fixes).
const STATUS_FILTERS = ['active', 'frozen', 'used', 'expired', 'cancelled', 'pending', 'inactive', 'never_sold']
const FILTER_WORDS = { ...STATUS_WORDS, pending: 'Not paid yet', never_sold: NEVER_SOLD_WORDS }
const any = (label, rows) => [{ value: '', label }, ...rows]
const PAGE = 50
const MAX_ROWS = 200

/** issued: a number that changes when vouchers were issued, so the list shows everything again with them at the top. */
export default function VouchersTab({ designs, settings, totals, canIssue, issued, onIssue, onSettings, onOpen }) {
  const api = useApi()
  const [typed, setTyped] = useState('')
  const [q, setQ] = useState('')
  const [codeNote, setCodeNote] = useState(null)
  const [status, setStatus] = useState('')
  const [design, setDesign] = useState('')
  const [kind, setKind] = useState('')
  const [channel, setChannel] = useState('')
  const [more, setMore] = useState(false)
  // ?expiring=7 (Today's expiring vouchers card, gift vouchers step P2) opens the list on the
  // vouchers expiring in the next 7 days; the total's tap shows the next 30. 0: off.
  const [params] = useSearchParams()
  const [expiring, setExpiring] = useState(() => (Number(params.get('expiring')) === 7 ? 7 : 0))
  const [limit, setLimit] = useState(PAGE)

  const filters = { q, status, design, kind, channel, expiring: expiring || '', limit }
  const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== '' && v != null).map(([k, v]) => [k, String(v)])).toString()
  const list = useQuery({ queryKey: ['vouchers', 'list', filters], queryFn: () => api.get('/vouchers' + (qs ? '?' + qs : '')), placeholderData: p => p })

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
  const noFilters = () => { setStatus(''); setDesign(''); setKind(''); setChannel(''); setExpiring(0); setLimit(PAGE) }
  // After an issue the list shows everything again, so the new vouchers are at the top.
  useEffect(() => { if (issued) { clear(); noFilters() } }, [issued]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = fn => v => { fn(v); setLimit(PAGE) }
  const rows = list.data?.rows || []
  const picked = [status, design, kind, channel].filter(Boolean).length
  const looking = q || picked || expiring
  const found = list.data && (list.data.more ? 'The newest ' + rows.length + ' vouchers' : plural(rows.length, 'voucher'))
    + (q ? (rows.length === 1 ? ' matches "' : ' match "') + q + '"' : '') + (expiring ? (rows.length === 1 ? ' runs' : ' run') + ' out in the next ' + expiring + ' days' : '')

  return (
    <div className="space-y-4" data-testid="vch-vouchers">
      <form onSubmit={search} className="flex flex-wrap items-center gap-2" role="search">
        <div className="relative flex-1 min-w-[18rem]">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground pointer-events-none" />
          <input value={typed} onChange={e => setTyped(e.target.value)} placeholder="Voucher number, last 4 characters, name or email" aria-label="Find a voucher"
            className={cn(inputCls, 'h-14 pl-12 pr-14 text-base')} data-testid="vch-search" autoComplete="off" spellCheck={false} />
          {(typed || q) && <IconBtn icon={X} label="Clear" onClick={clear} className="absolute right-1 top-1" data-testid="vch-search-clear" />}
        </div>
        <Btn type="submit" kind={list.data && !rows.length && !looking ? 'plain' : 'main'} className="h-14 px-6" data-testid="vch-search-go">Find</Btn>
        <Btn className="h-14" onClick={() => setMore(v => !v)} aria-expanded={more} data-testid="vch-filters"><SlidersHorizontal className="w-4 h-4" /> Filter{picked ? ' (' + picked + ')' : ''}</Btn>
      </form>
      {more && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-muted p-3">
          <Pick value={status} onChange={set(setStatus)} label="Status" data-testid="vch-filter-status" options={any('Any status', STATUS_FILTERS.map(s => ({ value: s, label: FILTER_WORDS[s] })))} />
          <Pick value={design} onChange={set(setDesign)} label="Design" data-testid="vch-filter-design" className="max-w-[16rem]" options={any('Any design', (designs || []).map(d => ({ value: d.id, label: d.name })))} />
          <Pick value={kind} onChange={set(setKind)} label="Kind" data-testid="vch-filter-kind" options={any('Money and item', Object.entries(KIND_WORDS).map(([k, w]) => ({ value: k, label: w + ' vouchers' })))} />
          <Pick value={channel} onChange={set(setChannel)} label="Sold" data-testid="vch-filter-channel" options={any('Sold anywhere', Object.entries(SELL_WORDS).map(([k, w]) => ({ value: k, label: 'Sold: ' + w })))} />
          {picked > 0 && <Btn onClick={noFilters}>Clear the filters</Btn>}
        </div>
      )}
      {codeNote && (
        <Note tone="info" testid="vch-code-note">
          {codeNote.whole ? 'That was a whole code.' : 'That looks like a code with a character wrong, missing or extra.'}{' '}
          Codes are kept secret, so these are the vouchers whose code ends in {codeNote.hint}.
          {!codeNote.whole && ' If yours isn\'t here, check the code and type its last 4 characters.'}
        </Note>
      )}
      <ErrorNote error={totals.error} />
      {totals.data && !q && !picked && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" data-testid="vch-totals">
          {voucherFigures(totals.data).map(t => (
            <div key={t.key} className="rounded-xl bg-muted p-4 flex flex-col items-start gap-1" data-testid={'vch-total-' + t.key}>
              <p className="text-xl font-extrabold tabular-nums leading-tight" data-testid={'vch-total-' + t.key + '-value'}>{t.value}</p>
              <p className="text-sm text-muted-foreground">{t.label}{t.more ? '. ' + t.more : ''}</p>
              {t.key === 'expiring' && (totals.data.expiring.count > 0 || expiring > 0) && (
                <Btn className="mt-1" onClick={() => set(setExpiring)(expiring ? 0 : 30)} aria-pressed={!!expiring} data-testid="vch-expiring-see">{expiring ? 'Show every voucher' : totals.data.expiring.count === 1 ? 'See it' : 'See them'}</Btn>
              )}
            </div>
          ))}
        </div>
      )}
      <ErrorNote error={list.error} />
      {list.isLoading ? <Spinner /> : !list.data ? null : !rows.length ? (
        looking ? (
          <p className="text-base" data-testid="vch-list-empty">
            {q ? <>No voucher matches &quot;{q}&quot;{picked ? ' with these filters' : ''}. Try its number, the last 4 characters of its code, or a whole email address.</>
              : expiring && !picked ? 'No vouchers run out in the next ' + expiring + ' days.' : 'No vouchers match these filters.'}
          </p>
        ) : settings?.enabled ? (
          <EmptyPage icon={Ticket} title="No vouchers yet" text="Every voucher sold on your website, at the till or from the office is here, with what is left on it." testid="vch-list-empty">
            {canIssue && <Btn kind="main" onClick={onIssue}>Issue vouchers</Btn>}
          </EmptyPage>
        ) : (
          <EmptyPage icon={Ticket} title="No vouchers yet" text="Gift vouchers are switched off. Say what you sell in Designs, then switch them on in Settings." testid="vch-list-empty">
            <Btn kind="main" onClick={onSettings}>Open Settings</Btn>
          </EmptyPage>
        )
      ) : (
        <>
          {looking ? <p className="text-sm text-muted-foreground" role="status" data-testid="vch-found">{found}</p> : <h2 className="text-base font-extrabold pt-1">The newest vouchers</h2>}
          <div className={listCls} data-testid="vch-list">
            {rows.map(v => (
              // kit-ok: the whole row opens the voucher
              <button key={v.id} type="button" onClick={() => onOpen(v.id)} data-testid={'vch-row-' + v.id} className={rowCls}>
                <span className="flex-1 min-w-0">
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="text-base font-semibold tabular-nums" data-testid={'vch-row-value-' + v.id}>{valueLine(v)}</span>
                    <StateChip v={v} testid={'vch-row-state-' + v.id} />
                  </span>
                  <span className="block text-sm text-muted-foreground break-words">{whoseLine(v)}</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-sm font-medium tabular-nums">{v.voucher_no}, ends {v.code_hint}</span>
                  <span className="block text-sm text-muted-foreground">{untilLine(v)}</span>
                </span>
                <RowArrow />
              </button>
            ))}
          </div>
          {list.data.more && (limit < MAX_ROWS
            ? <Btn onClick={() => setLimit(l => Math.min(MAX_ROWS, l + PAGE))} data-testid="vch-more">Show more</Btn>
            : <p className="text-sm text-muted-foreground">These are the newest {MAX_ROWS}. Find or filter to see older vouchers.</p>)}
        </>
      )}
    </div>
  )
}
