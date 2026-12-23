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
// The API's gates are the real check.

import { useMemo, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, FileText, Grid2x2, Layers, Plus, Table2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Chip, EmptyPage, ErrorNote, Field, Modal, Note, Pick, Section, Segmented, inputCls } from '@/components/kit'
import { batchProblem, BATCH_MAX, BATCH_PART, BATCH_FORMAT_WORDS, CANCEL_WORD, REASON_MAX, dayWords } from '@shared/vouchers.js'
import { AmountPick, IntInput, RowArrow, Spinner, StateChip, listCls, rowCls } from './parts'
import { cardValueWords, plural, pounds, valueLine, when } from './voucherWords'

/** A file's name as the API names it (routes/vouchers.js sends the same). */
const fileBase = s => String(s || 'vouchers').normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'vouchers'
/** A card not sold yet: inactive, or on a till's sale not paid yet. */
const NOT_SOLD = ['inactive', 'pending']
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
  const make = canManage && <Btn kind="main" onClick={() => setMaking(true)} data-testid="vch-batch-make-open"><Plus className="w-4 h-4" /> Make a batch</Btn>
  return (
    <div className="space-y-4" data-testid="vch-batches">
      <ErrorNote error={list.error} />
      {list.isLoading ? <Spinner /> : !list.data ? null : !rows.length ? (
        <EmptyPage icon={Layers} title="No printed cards yet" testid="vch-batches-empty"
          text="Gift cards to print, made in batches for a print shop or your own printer. A card is worth nothing until a till sells it, and is sold and spent at the till only.">
          {make}
        </EmptyPage>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-muted-foreground flex-1 min-w-[18rem]">
              A card is worth nothing until a till sells it, and is sold and spent at the till only.
            </p>
            {make}
          </div>
          <div className={listCls} data-testid="vch-batch-list">
            {rows.map(b => (
              // kit-ok: the whole row opens the batch
              <button key={b.id} type="button" onClick={() => onOpen(b.id)} data-testid={'vch-batch-row-' + b.id} className={rowCls}>
                <span className="flex-1 min-w-0">
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="text-base font-semibold break-words">{b.name}</span>
                    {b.status === 'cancelled' && <Chip testid={'vch-batch-row-state-' + b.id}>Cancelled</Chip>}
                  </span>
                  <span className="block text-sm text-muted-foreground">{[b.design_name, cardValueWords(b), 'made ' + dayWords(b.made_at)].filter(Boolean).join(', ')}</span>
                </span>
                <span className="shrink-0 text-sm font-medium tabular-nums" data-testid={'vch-batch-row-sold-' + b.id}>{b.cards.sold} of {plural(b.count, 'card')} sold</span>
                <RowArrow />
              </button>
            ))}
          </div>
        </>
      )}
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

  return (
    <Modal title="Make a batch of printed cards" onClose={onClose} dirty={named || count !== 100 || fixed || designId !== (usable?.id || '')} footer={(
      <>
        {make.error && <div className="w-full" data-testid="vch-batch-make-error"><ErrorNote error={make.error} /></div>}
        <Btn kind="main" busy={make.isPending} onClick={() => make.mutate()} disabled={!!why || !name.trim()} data-testid="vch-batch-make-go">Make {plural(count, 'card')}</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>
    )}>
      {!offered.length ? (
        <Note testid="vch-batch-make-none">Make a design first, in Designs: printed cards are printed on its card.</Note>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Each card gets its own code and number. A card is worth nothing until a till sells it, so a batch can be made
            before the cards are printed or sent out.
          </p>
          <Field label="Design">
            <Pick label="Design" value={designId} onChange={pick} className="w-full" data-testid="vch-batch-design" options={offered.map(d => ({ value: d.id, label: d.name + (d.status === 'draft' ? ' (draft)' : '') }))} />
          </Field>
          <Field label="Name" hint="For you and the print shop, for example Christmas cards 2026.">
            <input value={name} maxLength={80} onChange={e => { setName(e.target.value); setNamed(true) }} className={inputCls} data-testid="vch-batch-name" />
          </Field>
          <Field label="How many cards" hint={'From 1 to ' + BATCH_MAX.toLocaleString('en-GB') + '. The print files come in parts of ' + BATCH_PART + ' cards.'}>
            <IntInput value={count} min={1} max={BATCH_MAX} onChange={setCount} aria-label="How many cards" data-testid="vch-batch-count" />
          </Field>
          {isItem ? (
            <p className="text-sm" data-testid="vch-batch-item">
              Each card buys {design.product.item?.label || design.name} and sells for {pounds(design.product.amounts[0])}.
            </p>
          ) : design && (
            <Field label="Value" group hint={fixed ? undefined : 'The till picks the value when it sells a card, from the design\'s amounts. No value is printed.'}>
              <div className="space-y-3">
                <Segmented value={fixed ? 'fixed' : 'sale'} onChange={v => setFixed(v === 'fixed')} testid="vch-batch-value-kind" label="Value"
                  options={[{ value: 'sale', label: 'Set at the sale' }, { value: 'fixed', label: 'Printed on the card' }]} />
                {fixed && <AmountPick product={design.product} value={value} onChange={setValue} testid="vch-batch-value-" otherTestid="vch-batch-value-other" otherLabel="Other value" />}
              </div>
            </Field>
          )}
          {why && <p className="text-sm text-amber-800" data-testid="vch-batch-problem">{why}</p>}
        </>
      )}
    </Modal>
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

  const back = <Btn onClick={onBack} data-testid="vch-batch-back"><ArrowLeft className="w-4 h-4" /> All printed cards</Btn>
  if (one.isLoading) return <div className="space-y-4">{back}<Spinner /></div>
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
  const fileButton = (format, part, label, Icon, testId) => {
    const mine = busy === format + (part || '')
    return <Btn key={format + part} busy={mine} onClick={() => download(format, part)} disabled={!!busy} data-testid={testId}>{!mine && <Icon className="w-4 h-4" />} {label}</Btn>
  }
  const shut = () => { setCancelling(false); setReason(''); setTyped('') }

  return (
    <div className="space-y-4" data-testid="vch-batch">
      <div className="flex flex-wrap items-center gap-3">
        {back}
        <h2 className="text-lg font-extrabold flex-1 min-w-0 break-words" data-testid="vch-batch-name-title">{b.name}</h2>
        {b.status === 'cancelled' && <Chip testid="vch-batch-state">Cancelled</Chip>}
      </div>

      <div className="space-y-3" data-testid="vch-batch-summary">
        <div className="grid grid-cols-3 gap-3">
          {[['sold', b.cards.sold, 'vch-batch-sold'], ['not sold yet', b.cards.unsold, 'vch-batch-unsold'], ['cancelled before a sale', b.cards.cancelled, 'vch-batch-cancelled']].map(([label, n, t]) => (
            <div key={t} className="rounded-xl bg-muted p-4">
              <p className="text-xl font-extrabold tabular-nums leading-tight" data-testid={t}>{n}</p>
              <p className="text-sm text-muted-foreground mt-1">{label}</p>
            </div>
          ))}
        </div>
        <p className="text-sm" data-testid="vch-batch-facts">
          {plural(b.count, 'card')} of {b.design_name || 'a design'}, {cardValueWords(b)}. Made {when(b.made_at)}{b.made_by ? ' by ' + b.made_by : ''}.
        </p>
        {b.status === 'cancelled' && (
          <Note tone="info" testid="vch-batch-cancelled-words">
            Cancelled {when(b.cancelled_at)}{b.cancelled_by ? ' by ' + b.cancelled_by : ''}: {b.cancel_reason}. Its unsold cards no longer work; the sold ones still do.
          </Note>
        )}
      </div>

      {/* A cancelled batch keeps its record of downloads: who took which file is what a cancel for a leaked file needs. */}
      {(made || b.downloads.length > 0) && (
        <Section title="Print files" testid="vch-batch-files">
          {!made ? (
            <p className="text-sm text-muted-foreground" data-testid="vch-batch-files-cancelled">
              This batch was cancelled, so its files can&apos;t be downloaded again. The downloads made before are kept below.
            </p>
          ) : canFiles ? (
            <>
              <Note testid="vch-batch-files-warning">
                These files hold every card&apos;s code, so they are as valuable as the cards themselves: whoever has a code can
                spend the card once a till sells it. Send them only to a print shop you have a contract with, and delete them
                once the cards are printed. Every download is kept below.
              </Note>
              <div>
                <h3 className="text-sm font-semibold">For a print shop</h3>
                <p className="text-sm text-muted-foreground mb-2">
                  One side of a card a page, with 3 mm of bleed, {b.has_back ? 'the front then the back of each card' : 'the fronts only'}, after a first page of print notes.
                </p>
                <div className="flex flex-wrap gap-2">
                  {b.files.map(f => fileButton('pdf', f.part, b.files.length > 1 ? 'Part ' + f.part + ': ' + f.from_no + ' to ' + f.to_no : 'PDF, ' + plural(f.count, 'card'), FileText, 'vch-batch-pdf-' + f.part))}
                  {fileButton('csv', null, 'The codes as a spreadsheet', Table2, 'vch-batch-csv')}
                </div>
              </div>
              <div>
                <h3 className="text-sm font-semibold">For your own printer</h3>
                <p className="text-sm text-muted-foreground mb-2">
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
              <ErrorNote error={fileError} />
            </>
          ) : (
            <p className="text-sm text-muted-foreground" data-testid="vch-batch-files-owner">
              Owners and admins who manage gift vouchers can download this batch&apos;s print files: they hold every card&apos;s code.
            </p>
          )}
          {b.downloads.length > 0 && (
            <div data-testid="vch-batch-downloads">
              <h3 className="text-sm font-semibold mb-1">Downloads</h3>
              <ol className="text-sm space-y-1">
                {[...b.downloads].reverse().map((d, i) => (
                  <li key={i} data-testid="vch-batch-download">
                    {BATCH_FORMAT_WORDS[d.what] || 'A file'}{d.part ? ', part ' + d.part : ''}<span className="text-muted-foreground">, {when(d.at)}{d.by ? ' by ' + d.by : ''}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </Section>
      )}

      <div className="space-y-3" data-testid="vch-batch-cards">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-lg font-extrabold flex-1">The cards</h2>
          <Segmented value={show} onChange={setShow} testid="vch-batch-show" label="Which cards"
            options={[{ value: 'all', label: 'All' }, { value: 'unsold', label: 'Not sold' }, { value: 'sold', label: 'Sold' }]} />
        </div>
        {!cards.length ? <p className="text-sm text-muted-foreground" data-testid="vch-batch-cards-empty">No cards here.</p> : (
          <div className={listCls + ' max-h-[28rem] overflow-y-auto'} data-testid="vch-batch-card-list">
            {cards.map(v => (
              // kit-ok: the whole row opens the card
              <button key={v.id} type="button" onClick={() => onOpenVoucher(v.id)} data-testid={'vch-batch-card-' + v.id} className={rowCls}>
                <span className="flex-1 min-w-0 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-sm font-semibold tabular-nums">{v.voucher_no}, ends {v.code_hint}</span>
                  <StateChip v={v} />
                </span>
                <span className="shrink-0 text-sm tabular-nums">{v.status === 'inactive' ? '' : valueLine(v)}</span>
                <RowArrow />
              </button>
            ))}
          </div>
        )}
      </div>

      {made && canManage && isOwnerOrAdmin && (
        <Section title="Cancel this batch" testid="vch-batch-cancel-card">
          <p className="text-sm">
            For cards lost, stolen or never to be used, or a print file that went where it shouldn&apos;t: the {plural(b.cards.unsold, 'card')} not
            sold yet {b.cards.unsold === 1 ? 'stops' : 'stop'} working for good, including any a till is selling now (not paid yet). Cards already sold stay as they are.
          </p>
          {!cancelling ? (
            <Btn onClick={() => { cancel.reset(); setCancelling(true) }} data-testid="vch-batch-cancel-open">Cancel the unsold cards</Btn>
          ) : (
            <Modal title={'Cancel ' + plural(b.cards.unsold, 'unsold card') + '?'} onClose={shut} dirty={!!(reason.trim() || typed)} testid="vch-batch-cancel-panel" footer={(
              <>
                <Btn kind="danger" busy={cancel.isPending} disabled={!reason.trim() || typed !== CANCEL_WORD}
                  onClick={() => cancel.mutate()} data-testid="vch-batch-cancel-go">Cancel {plural(b.cards.unsold, 'card')}</Btn>
                <Btn onClick={shut} data-testid="vch-batch-cancel-back">Keep them</Btn>
              </>
            )}>
              <p className="text-sm">
                {b.cards.unsold === 1 ? 'It stops' : 'They stop'} working for good, and this batch&apos;s files can&apos;t be
                downloaded again. It can&apos;t be undone.
              </p>
              <Field label="Reason" hint="Kept on the batch and in each card's history.">
                <textarea value={reason} maxLength={REASON_MAX} rows={2} onChange={e => setReason(e.target.value)} className={cn(inputCls, 'h-auto py-2')} data-testid="vch-batch-cancel-reason" />
              </Field>
              <Field label={'Type ' + CANCEL_WORD + ' to confirm'}>
                <input value={typed} onChange={e => setTyped(e.target.value)} autoComplete="off" className={inputCls} data-testid="vch-batch-cancel-typed" />
              </Field>
              <ErrorNote error={cancel.error} />
            </Modal>
          )}
        </Section>
      )}
    </div>
  )
}
