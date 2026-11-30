// src/components/vouchers/BatchesTab.jsx
//
// The Gift vouchers page's Printed cards tab (gift vouchers step V4,
// migration 328; ?tab=batches, ?batch=<id> opens one). Printed cards are
// made in batches for a print shop or the venue's own printer: each card is
// a voucher with its own code and number, worth nothing until a till sells
// it, and sold and spent at the till only (D24).
//
//   the list     GET /api/vouchers/batches: name, design, cards, value (or set
//                at the sale), how many sold
//   Make a batch (Manage) POST /api/vouchers/batches: a design that is sold
//                and spent at the till, a name, 1 to 1000 cards, a fixed value
//                or set at the sale (batchProblem(), the API's own rule)
//   a batch      GET /api/vouchers/batches/:id: its cards sold and unsold (the
//                last 4 only; a card opens its drawer), its files and their
//                downloads, cancel
//   files        owner or admin with Manage: the print shop's PDF and A4
//                sheets in parts of 100, a CSV of the codes (GET .../print);
//                each download is kept on the batch. The files are as
//                valuable as the cards: the page says so beside them.
//   cancel       owner or admin with Manage, a reason and the typed CANCEL:
//                the unsold cards stop for good (a card on a till's sale not
//                paid yet too), sold ones stay; the files stop, and the
//                record of their downloads stays on show
// Make a batch is drawn into document.body (createPortal), as the drawer and
// the Issue modal are, so its overlay covers the window from the top.
// The API's gates are the real check.

import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Layers, Plus, Loader2, ChevronLeft, ChevronRight, Download, FileText, Grid2x2, Table2, Ban, TriangleAlert } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Modal, Field, ErrorNote, inputCls } from '@/components/staff/shared'
import { PriceInput } from '@/components/menus/shared'
import {
  batchProblem, BATCH_MAX, BATCH_PART, BATCH_FORMAT_WORDS, STATUS_WORDS, CANCEL_WORD, REASON_MAX, dayWords,
} from '@shared/vouchers.js'
import { Card, StatusChip, Note, Segmented, IntInput, btn, primaryBtn, textareaCls, pounds } from './parts'
import { STATE_TONE, valueLine } from './VouchersTab'

const dangerBtn = 'inline-flex items-center justify-center gap-2 min-h-[48px] px-4 rounded-lg bg-destructive text-destructive-foreground text-sm font-medium touch-manipulation disabled:opacity-40'
const when = at => {
  try {
    return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(at))
  } catch { return String(at) }
}
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many)
/** A file's name as the API names it (routes/vouchers.js sends the same). */
const fileBase = s => String(s || 'vouchers').normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'vouchers'
/** A card not sold yet: inactive, or on a till's sale not paid yet. */
const NOT_SOLD = ['inactive', 'pending']
/** What each card is worth: the batch's value, what an item card buys, or set at the sale. */
export const valueWords = b => (b.kind === 'item' ? 'what it buys' : b.value_pence ? pounds(b.value_pence) + ' each' : 'value set at the sale')

export default function BatchesTab({ designs, canManage, isOwnerOrAdmin, batchId, onOpen, onBack, onOpenVoucher }) {
  if (batchId) {
    return <BatchDetail key={batchId} id={batchId} canManage={canManage} isOwnerOrAdmin={isOwnerOrAdmin} onBack={onBack} onOpenVoucher={onOpenVoucher} />
  }
  return <BatchList designs={designs} canManage={canManage} onOpen={onOpen} />
}

function BatchList({ designs, canManage, onOpen }) {
  const api = useApi()
  const [making, setMaking] = useState(false)
  const list = useQuery({ queryKey: ['vouchers', 'batches'], queryFn: () => api.get('/vouchers/batches') })
  const rows = list.data || []
  return (
    <div className="space-y-4" data-testid="vch-batches">
      <Card title="Printed cards" icon={Layers} testId="vch-batches-card"
        actions={canManage && (
          <button type="button" className={btn} onClick={() => setMaking(true)} data-testid="vch-batch-make-open">
            <Plus className="w-4 h-4" /> Make a batch
          </button>
        )}>
        <p className="text-sm text-muted-foreground">
          Gift cards to print, made in batches for a print shop or your own printer. Each card has its own code and number
          and is worth nothing until a till sells it. Printed cards are sold and spent at the till only.
        </p>
        <ErrorNote error={list.error} />
        {list.isLoading ? <Loader2 className="w-5 h-5 animate-spin text-muted-foreground mx-auto my-6" /> : !rows.length ? (
          <p className="text-sm text-muted-foreground py-6 text-center" data-testid="vch-batches-empty">
            No printed cards yet.{canManage ? ' Make a batch to print them.' : ''}
          </p>
        ) : (
          <div className="rounded-xl border divide-y overflow-hidden" data-testid="vch-batch-list">
            {rows.map(b => (
              <button key={b.id} type="button" onClick={() => onOpen(b.id)} data-testid={'vch-batch-row-' + b.id}
                className="w-full min-h-[56px] flex items-center gap-3 text-left px-3 py-2 hover:bg-muted/60 touch-manipulation">
                <span className="flex-1 min-w-0">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-sm font-medium">{b.name}</span>
                    {b.status === 'cancelled' && <StatusChip testId={'vch-batch-row-state-' + b.id}>Cancelled</StatusChip>}
                    <span className="text-sm tabular-nums" data-testid={'vch-batch-row-sold-' + b.id}>{b.cards.sold} of {plural(b.count, 'card', 'cards')} sold</span>
                  </span>
                  <span className="block text-xs text-muted-foreground mt-0.5 truncate">
                    {[b.design_name, valueWords(b), 'made ' + dayWords(b.made_at)].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
              </button>
            ))}
          </div>
        )}
      </Card>
      {making && <MakeBatchModal designs={designs || []} onClose={() => setMaking(false)} onMade={b => { setMaking(false); onOpen(b.id) }} />}
    </div>
  )
}

function MakeBatchModal({ designs, onClose, onMade }) {
  const api = useApi()
  const qc = useQueryClient()
  // Retired designs aren't offered; the others say what stops them (batchProblem()).
  const offered = useMemo(() => designs.filter(d => d.status !== 'retired'), [designs])
  const usable = offered.find(d => !batchProblem(d)) || offered[0] || null
  const [designId, setDesignId] = useState(usable?.id || '')
  const design = offered.find(d => d.id === designId) || null
  const [name, setName] = useState(usable?.name || '')
  const [named, setNamed] = useState(false)
  const [count, setCount] = useState(100)
  const [fixed, setFixed] = useState(false)
  const [value, setValue] = useState(usable?.product.amounts[0] ?? null)
  const isItem = design?.kind === 'item'
  const valuePence = !isItem && fixed ? value : null
  // Printed on the card needs a value picked: none would make cards whose
  // value is set at the sale, the other choice (the API reads null so).
  const why = !design ? 'Pick a design'
    : batchProblem(design) || (valuePence == null && fixed && !isItem ? 'Pick the value to print' : batchProblem(design, { value_pence: valuePence }))

  const pick = id => {
    const d = offered.find(x => x.id === id)
    setDesignId(id)
    setValue(d?.product.amounts[0] ?? null)
    if (d?.kind === 'item') setFixed(false)
    if (!named) setName(d?.name || '')
  }
  const make = useMutation({
    mutationFn: () => api.post('/vouchers/batches', { design_id: design.id, name: name.trim(), count, value_pence: valuePence }),
    onSuccess: b => {
      qc.invalidateQueries({ queryKey: ['vouchers', 'batches'] })
      qc.invalidateQueries({ queryKey: ['vouchers', 'list'] })
      qc.invalidateQueries({ queryKey: ['vouchers', 'designs'] })
      qc.setQueryData(['vouchers', 'batch', b.id], b)
      onMade(b)
    },
  })

  // Drawn into document.body, as the drawer and the Issue modal are: inside the
  // tab's space-y-4 column the fixed overlay took a 16 px margin-top, leaving the
  // page header undimmed and the shell's menu button tappable above it.
  return createPortal(
    <Modal title="Make a batch of printed cards" onClose={onClose} footer={(
      <>
        {make.error && <div className="w-full" data-testid="vch-batch-make-error"><ErrorNote error={make.error} /></div>}
        <button type="button" className={primaryBtn} onClick={() => make.mutate()} disabled={!!why || !name.trim() || make.isPending}
          data-testid="vch-batch-make-go">
          {make.isPending && <Loader2 className="w-4 h-4 animate-spin" />} Make {plural(count, 'card', 'cards')}
        </button>
      </>
    )}>
      {!offered.length ? (
        <Note testId="vch-batch-make-none">Make a design first, in Designs: printed cards are printed on its card.</Note>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Each card gets its own code and number. A card is worth nothing until a till sells it, so a batch can be made
            before the cards are printed or sent out.
          </p>
          <Field label="Design">
            <select value={designId} onChange={e => pick(e.target.value)} className="h-12 w-full rounded-lg border bg-background px-3 text-sm touch-manipulation" data-testid="vch-batch-design">
              {offered.map(d => <option key={d.id} value={d.id}>{d.name}{d.status === 'draft' ? ' (draft)' : ''}</option>)}
            </select>
          </Field>
          <Field label="Name" hint="For you and the print shop, for example Christmas cards 2026.">
            <input value={name} maxLength={80} onChange={e => { setName(e.target.value); setNamed(true) }} className={cn(inputCls, 'h-12')} data-testid="vch-batch-name" />
          </Field>
          <Field label={'How many cards (1 to ' + BATCH_MAX + ')'} hint={'The print files come in parts of ' + BATCH_PART + ' cards.'}>
            <IntInput value={count} min={1} max={BATCH_MAX} onChange={setCount} className="w-32" aria-label="How many cards" data-testid="vch-batch-count" />
          </Field>
          {isItem ? (
            <p className="text-sm" data-testid="vch-batch-item">
              Each card buys {design.product.item?.label || design.name} and sells for {pounds(design.product.amounts[0])}.
            </p>
          ) : design && (
            <Field label="Value" group>
              <div className="space-y-2">
                <Segmented value={fixed ? 'fixed' : 'sale'} onChange={v => setFixed(v === 'fixed')} testid="vch-batch-value-kind"
                  options={[{ value: 'sale', label: 'Set at the sale' }, { value: 'fixed', label: 'Printed on the card' }]} />
                {fixed ? (
                  <div className="flex flex-wrap gap-2">
                    {design.product.amounts.map(a => (
                      <button key={a} type="button" aria-pressed={value === a} onClick={() => setValue(a)} data-testid={'vch-batch-value-' + a}
                        className={cn('h-12 min-w-[64px] px-4 rounded-lg border text-sm font-medium touch-manipulation', value === a ? 'bg-primary text-primary-foreground' : 'bg-background hover:bg-muted')}>
                        {pounds(a)}
                      </button>
                    ))}
                    {design.product.open && (
                      <PriceInput pence={design.product.amounts.includes(value) ? null : value} onChange={setValue}
                        placeholder={'Other: ' + pounds(design.product.open.min) + ' to ' + pounds(design.product.open.max)}
                        className="h-12 w-48 touch-manipulation" aria-label="Other value" data-testid="vch-batch-value-other" />
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">The till picks the value when it sells a card, from the design&apos;s amounts. No value is printed.</p>
                )}
              </div>
            </Field>
          )}
          {why && <p className="text-xs text-amber-800" data-testid="vch-batch-problem">{why}</p>}
        </>
      )}
    </Modal>,
    document.body,
  )
}

function BatchDetail({ id, canManage, isOwnerOrAdmin, onBack, onOpenVoucher }) {
  const api = useApi()
  const qc = useQueryClient()
  const one = useQuery({ queryKey: ['vouchers', 'batch', id], queryFn: () => api.get('/vouchers/batches/' + id) })
  const [busy, setBusy] = useState(null)
  const [fileError, setFileError] = useState(null)
  const [cancelling, setCancelling] = useState(false)
  const [reason, setReason] = useState('')
  const [typed, setTyped] = useState('')
  const [show, setShow] = useState('all')
  const cancel = useMutation({
    mutationFn: () => api.post('/vouchers/batches/' + id + '/cancel', { reason, confirm: CANCEL_WORD }),
    onSuccess: b => {
      qc.setQueryData(['vouchers', 'batch', id], b)
      qc.invalidateQueries({ queryKey: ['vouchers', 'batches'] })
      qc.invalidateQueries({ queryKey: ['vouchers', 'list'] })
      setCancelling(false)
    },
  })

  const back = (
    <button type="button" onClick={onBack} className={btn} data-testid="vch-batch-back">
      <ChevronLeft className="w-4 h-4" /> Printed cards
    </button>
  )
  if (one.isLoading) return <div className="space-y-4">{back}<Loader2 className="w-5 h-5 animate-spin text-muted-foreground mx-auto my-10" /></div>
  if (one.error) return <div className="space-y-4">{back}<ErrorNote error={one.error} /></div>
  const b = one.data
  const made = b.status === 'made'
  const canFiles = canManage && isOwnerOrAdmin && made
  const base = fileBase(b.name)
  const fileName = (format, part) => base + (format === 'csv' ? '-codes.csv' : (format === 'sheet' ? '-sheets' : '-print-shop') + '-part-' + part + '-of-' + b.parts + '.pdf')

  // A file is fetched with the person's sign-in and saved; the API keeps the download on the batch.
  const download = async (format, part = null) => {
    const key = format + (part || '')
    setBusy(key)
    setFileError(null)
    try {
      await api.download('/vouchers/batches/' + id + '/print?format=' + format + (part ? '&part=' + part : ''), fileName(format, part))
    } catch (e) {
      setFileError(e)
    } finally {
      setBusy(null)
      qc.invalidateQueries({ queryKey: ['vouchers', 'batch', id] })
    }
  }
  // Sold: a till activated it (whatever has happened to it since); not sold: still inactive, or on a
  // till's sale not paid yet (pending), as the batch's counts (batchCounts()) and its cancel take them.
  const cards = b.vouchers.filter(v => (show === 'unsold' ? NOT_SOLD.includes(v.status) : show === 'sold' ? !!v.activated_at : true))
  const fileButton = (format, part, label, Icon, testId) => (
    <button key={format + part} type="button" className={btn} onClick={() => download(format, part)} disabled={!!busy} data-testid={testId}>
      {busy === format + (part || '') ? <Loader2 className="w-4 h-4 animate-spin" /> : <Icon className="w-4 h-4" />} {label}
    </button>
  )

  return (
    <div className="space-y-4" data-testid="vch-batch">
      <div className="flex flex-wrap items-center gap-2">
        {back}
        <h2 className="text-lg font-semibold flex-1 min-w-0 break-words" data-testid="vch-batch-name-title">{b.name}</h2>
        {b.status === 'cancelled' && <StatusChip testId="vch-batch-state">Cancelled</StatusChip>}
      </div>

      <Card title="This batch" icon={Layers} testId="vch-batch-summary">
        <div className="grid grid-cols-3 gap-3">
          {[['Sold', b.cards.sold, 'vch-batch-sold'], ['Not sold yet', b.cards.unsold, 'vch-batch-unsold'], ['Cancelled unsold', b.cards.cancelled, 'vch-batch-cancelled']].map(([label, n, t]) => (
            <div key={t} className="rounded-xl border p-3">
              <p className="text-xs text-muted-foreground">{label}</p>
              <p className="text-xl font-semibold tabular-nums" data-testid={t}>{n}</p>
            </div>
          ))}
        </div>
        <p className="text-sm" data-testid="vch-batch-facts">
          {plural(b.count, 'card', 'cards')} of {b.design_name || 'a design'}, {valueWords(b)}. Made {when(b.made_at)}{b.made_by ? ' by ' + b.made_by : ''}.
        </p>
        {b.status === 'cancelled' && (
          <p className="text-sm text-muted-foreground" data-testid="vch-batch-cancelled-words">
            Cancelled {when(b.cancelled_at)}{b.cancelled_by ? ' by ' + b.cancelled_by : ''}: {b.cancel_reason}. Its unsold cards no longer work; the sold ones still do.
          </p>
        )}
      </Card>

      {/* A cancelled batch keeps its record of downloads: who took which file is what a cancel for a leaked file needs. */}
      {(made || b.downloads.length > 0) && (
        <Card title="Print files" icon={Download} testId="vch-batch-files">
          {!made ? (
            <p className="text-sm text-muted-foreground" data-testid="vch-batch-files-cancelled">
              This batch was cancelled, so its files can&apos;t be downloaded again. The downloads made before are kept below.
            </p>
          ) : canFiles ? (
            <>
              <Note testId="vch-batch-files-warning">
                <span className="inline-flex items-start gap-2">
                  <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    These files hold every card&apos;s code, so they are as valuable as the cards themselves: whoever has a code can
                    spend the card once a till sells it. Send them only to a print shop you have a contract with, and delete them
                    once the cards are printed. Every download is kept below.
                  </span>
                </span>
              </Note>
              <div className="space-y-3">
                <div>
                  <p className="text-sm font-medium">For a print shop</p>
                  <p className="text-xs text-muted-foreground mb-2">
                    One side of a card a page, with 3 mm of bleed, {b.has_back ? 'the front then the back of each card' : 'the fronts only'}, after a first page of print notes.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {b.files.map(f => fileButton('pdf', f.part, b.files.length > 1 ? 'Part ' + f.part + ': ' + f.from_no + ' to ' + f.to_no : 'PDF, ' + plural(f.count, 'card', 'cards'), FileText, 'vch-batch-pdf-' + f.part))}
                    {fileButton('csv', null, 'CSV of the codes', Table2, 'vch-batch-csv')}
                  </div>
                </div>
                <div>
                  <p className="text-sm font-medium">For your own printer</p>
                  <p className="text-xs text-muted-foreground mb-2">
                    A4 sheets of cards with crop marks to cut along. Print at actual size{b.has_back ? ', on both sides, flipping on the side edge (long edge for upright sheets)' : ''}.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {b.files.map(f => fileButton('sheet', f.part, b.files.length > 1 ? 'Sheets, part ' + f.part : 'A4 sheets', Grid2x2, 'vch-batch-sheet-' + f.part))}
                  </div>
                </div>
                {b.panel_notes.length > 0 && (
                  <div className="text-sm" data-testid="vch-batch-panel-notes">
                    <p className="font-medium">The print shop is told where the scratch-off panels go:</p>
                    <ul className="list-disc pl-5">{b.panel_notes.map(n => <li key={n}>{n}</li>)}</ul>
                  </div>
                )}
              </div>
              <ErrorNote error={fileError} />
            </>
          ) : (
            <p className="text-sm text-muted-foreground" data-testid="vch-batch-files-owner">
              Owners and admins with Gift vouchers Manage can download this batch&apos;s print files: they hold every card&apos;s code.
            </p>
          )}
          {b.downloads.length > 0 && (
            <div className="space-y-1" data-testid="vch-batch-downloads">
              <p className="text-sm font-medium">Downloads</p>
              <ol className="text-sm space-y-1">
                {[...b.downloads].reverse().map((d, i) => (
                  <li key={i} className="flex flex-wrap gap-x-2 text-muted-foreground" data-testid="vch-batch-download">
                    <span className="text-foreground">{BATCH_FORMAT_WORDS[d.what] || 'A file'}{d.part ? ', part ' + d.part : ''}</span>
                    <span>{when(d.at)}</span>
                    {d.by && <span>by {d.by}</span>}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </Card>
      )}

      <Card title="Cards" icon={Layers} testId="vch-batch-cards"
        actions={(
          <Segmented value={show} onChange={setShow} testid="vch-batch-show"
            options={[{ value: 'all', label: 'All' }, { value: 'unsold', label: 'Not sold' }, { value: 'sold', label: 'Sold' }]} />
        )}>
        {!cards.length ? <p className="text-sm text-muted-foreground" data-testid="vch-batch-cards-empty">No cards here.</p> : (
          <div className="rounded-xl border divide-y overflow-hidden max-h-[28rem] overflow-y-auto" data-testid="vch-batch-card-list">
            {cards.map(v => (
              <button key={v.id} type="button" onClick={() => onOpenVoucher(v.id)} data-testid={'vch-batch-card-' + v.id}
                className="w-full min-h-[48px] flex items-center gap-3 text-left px-3 py-2 hover:bg-muted/60 touch-manipulation">
                <span className="font-mono text-sm font-medium">{v.voucher_no}</span>
                <span className="font-mono text-xs text-muted-foreground">...{v.code_hint}</span>
                <StatusChip tone={STATE_TONE[v.state]}>{STATUS_WORDS[v.state]}</StatusChip>
                <span className="text-sm tabular-nums ml-auto">{v.status === 'inactive' ? '' : valueLine(v)}</span>
                <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
              </button>
            ))}
          </div>
        )}
      </Card>

      {made && canManage && isOwnerOrAdmin && (
        <Card title="Cancel this batch" icon={Ban} testId="vch-batch-cancel-card">
          {!cancelling ? (
            <>
              <p className="text-sm">
                For cards lost, stolen or never to be used, or a print file that went where it shouldn&apos;t: the {plural(b.cards.unsold, 'card', 'cards')} not
                sold yet stop working for good, including any a till is selling now (not paid yet). Cards already sold stay as they are.
              </p>
              <button type="button" className={btn} onClick={() => { setCancelling(true); setReason(''); setTyped(''); cancel.reset() }} data-testid="vch-batch-cancel-open">
                <Ban className="w-4 h-4" /> Cancel the unsold cards
              </button>
            </>
          ) : (
            <div className="rounded-xl border border-red-200 p-3 space-y-3" data-testid="vch-batch-cancel-panel">
              <p className="text-sm">
                {plural(b.cards.unsold, 'unsold card stops', 'unsold cards stop')} working for good, and this batch&apos;s files can&apos;t be
                downloaded again. It can&apos;t be undone.
              </p>
              <Field label="Reason" hint="Kept on the batch and in each card's history.">
                <textarea value={reason} maxLength={REASON_MAX} rows={2} onChange={e => setReason(e.target.value)} className={textareaCls} data-testid="vch-batch-cancel-reason" />
              </Field>
              <Field label={'Type ' + CANCEL_WORD + ' to confirm'}>
                <input value={typed} onChange={e => setTyped(e.target.value)} autoComplete="off" className={cn(inputCls, 'h-12 font-mono')} data-testid="vch-batch-cancel-typed" />
              </Field>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={dangerBtn} disabled={cancel.isPending || !reason.trim() || typed !== CANCEL_WORD}
                  onClick={() => cancel.mutate()} data-testid="vch-batch-cancel-go">
                  {cancel.isPending && <Loader2 className="w-4 h-4 animate-spin" />} Cancel {plural(b.cards.unsold, 'card', 'cards')}
                </button>
                <button type="button" className={btn} onClick={() => setCancelling(false)} data-testid="vch-batch-cancel-back">Back</button>
              </div>
              <ErrorNote error={cancel.error} />
            </div>
          )}
        </Card>
      )}
    </div>
  )
}
