// src/components/purchasing/catalogue.jsx
//
// Tidying the catalogue on Items and prices (1 Nov 2026), each behind its More:
//   - CatalogueCheckModal: GET /inventory/check (one supplier code on two
//     products, two items with one name, items nobody sells, prices
//     without a product code), each item opening its panel;
//   - SwitchItemsModal: several items switched off or on at once
//     (POST /inventory/items/bulk, a dry run first naming items on open
//     orders and codes another item already uses);
//   - PriceUpdateModal: one supplier's prices from a file or pasted lines,
//     matched by their product code (POST /inventory/price-update, a dry run
//     first, then Update), with their prices now as a CSV to edit.

import { useEffect, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ChevronRight, Download } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Chip, ErrorNote, Field, Modal, Note, Pick, inputCls } from '@/components/kit'
import { answersNow } from '@/components/kit/rules'
import { money, fileToBase64, CodeTag } from '@/components/purchasing/shared'
import { FilePick, Spinner } from '@/components/purchasing/items/parts'
import { count as plural, names } from '@/components/purchasing/itemWords'
import { MERGE_NEEDS, MergeWindow, useCanMerge } from '@/components/purchasing/items/MergeWindow'

/** An item named in a list, opening it. */
function ItemButton({ id, children, onOpen }) {
  return (
    // kit-ok: a whole row that opens an item
    <button type="button" onClick={() => onOpen(id)}
      className="w-full text-left px-4 py-2 min-h-[48px] flex items-center gap-3 hover:bg-muted touch-manipulation">
      {children}
      <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
    </button>
  )
}

function CheckSection({ title, hint, count, testid, children }) {
  return (
    <section className="rounded-xl border overflow-hidden" data-testid={testid}>
      <div className="px-4 py-3 flex items-center gap-3 bg-muted">
        <h3 className="text-sm font-semibold flex-1">{title}</h3>
        <Chip tone={count ? 'due' : 'done'}>{count || 'None'}</Chip>
      </div>
      {count > 0 && <p className="px-4 pt-3 pb-1 text-sm text-muted-foreground">{hint}</p>}
      {count > 0 && <div className="divide-y">{children}</div>}
    </section>
  )
}

/**
 * What to put right in the catalogue. onOpenItem(id) opens an item (the
 * window closes first).
 */
export function CatalogueCheckModal({ canEdit, onOpenItem, onClose }) {
  const api = useApi()
  const [merging, setMerging] = useState(null)
  const [merged, setMerged] = useState(null)
  const canMerge = useCanMerge(canEdit)
  // Always what the catalogue holds now: a check from a minute ago, before
  // a code was fixed, would send someone to fix it again.
  const { data, isLoading, error } = useQuery({
    queryKey: ['inv-check'], queryFn: () => api.get('/inventory/check'), staleTime: 0, gcTime: 0,
  })
  const { data: items = [] } = useQuery({ queryKey: ['inv-items'], queryFn: () => api.get('/inventory/items'), enabled: !!canEdit })
  const itemById = new Map(items.map(i => [i.id, i]))
  const open = id => { onClose(); onOpenItem(id) }
  // The first made is the one kept to start with; the window turns them round.
  if (merging) return <MergeWindow item={{ id: merging[0].item_id, ...itemById.get(merging[0].item_id) }} withId={merging[1].item_id} onClose={() => setMerging(null)} onMerged={(id, said) => { setMerging(null); setMerged({ id, said }) }} />
  const clean = data && !data.duplicate_codes.length && !data.duplicate_names.length && !data.no_price.length
  return (
    <Modal title="Check for mistakes" onClose={onClose} dirty={false} footer={<Btn onClick={onClose}>Done</Btn>}>
      <ErrorNote error={error} />
      {merged && (
        <Note tone="done" className="flex flex-wrap items-center gap-3" testid="merge-done">
          <span className="flex-1 min-w-[14rem]">{merged.said}</span>
          <Btn className="text-foreground" onClick={() => open(merged.id)}>Open it</Btn>
        </Note>
      )}
      {isLoading && <Spinner />}
      {data && (
        <>
          {clean && (
            <Note tone="done" testid="check-clean">Nothing to put right: no code is on two products, no two items have one name, and every item has a price.</Note>
          )}
          <CheckSection title="One code on two products" count={data.duplicate_codes.length} testid="check-codes"
            hint="A supplier's code names one product, so an order by code can't tell these apart. Change one of the codes, or switch off the price that is wrong.">
            {data.duplicate_codes.map(g => (
              <div key={g.supplier_id + g.code} className="py-1" data-testid="check-code-group">
                <p className="px-4 pt-2 text-sm font-semibold">{g.supplier_name} <CodeTag code={g.code} className="ml-1" /></p>
                {g.quotes.map(q => (
                  <ItemButton key={q.quote_id} id={q.item_id} onOpen={open}>
                    <span className="text-sm flex-1 min-w-0">{q.item_name}</span>
                    <span className="text-[13px] text-muted-foreground shrink-0">{q.pack_label.replace(' · ', ', ')}</span>
                  </ItemButton>
                ))}
              </div>
            ))}
          </CheckSection>
          <CheckSection title="Two items with one name" count={data.duplicate_names.length} testid="check-names"
            hint={"Staff can't tell them apart on an order. If they are the same thing, make them one. If not, rename one." + (canEdit && !canMerge ? ' ' + MERGE_NEEDS : '')}>
            {data.duplicate_names.map(g => (
              <div key={g.name} className="py-1" data-testid="check-name-group">
                {g.items.map(i => (
                  <ItemButton key={i.item_id} id={i.item_id} onOpen={open}>
                    <span className="text-sm flex-1 min-w-0">{i.name}</span>
                    <span className="text-[13px] text-muted-foreground shrink-0">
                      {[i.category_name, plural(i.prices, 'price')].filter(Boolean).join(', ')}
                    </span>
                  </ItemButton>
                ))}
                {canMerge && <div className="px-4 pb-2 pt-1"><Btn onClick={() => setMerging(g.items)} data-testid="check-merge">Make them one</Btn></div>}
              </div>
            ))}
          </CheckSection>
          <CheckSection title="Items nobody sells" count={data.no_price.length} testid="check-no-price"
            hint="No price from a supplier that is switched on, so they can't be ordered. Add a supplier price, or switch them off.">
            {data.no_price.map(i => (
              <ItemButton key={i.item_id} id={i.item_id} onOpen={open}>
                <span className="text-sm flex-1 min-w-0">{i.name}</span>
                {i.category_name && <span className="text-[13px] text-muted-foreground shrink-0">{i.category_name}</span>}
              </ItemButton>
            ))}
          </CheckSection>
          <CheckSection title="Prices without a product code" count={data.no_code.reduce((n, s) => n + s.count, 0)} testid="check-no-code"
            hint="Fine to leave. They can't be found by the supplier's code, and an order by code lists them to add by hand.">
            {data.no_code.map(s => (
              <div key={s.supplier_id} className="px-4 py-2 text-sm">
                <p className="font-semibold">{s.supplier_name}: {s.count}</p>
                <p className="text-[13px] text-muted-foreground">{s.items.join(', ')}{s.count > s.items.length ? ` and ${s.count - s.items.length} more` : ''}</p>
              </div>
            ))}
          </CheckSection>
        </>
      )}
    </Modal>
  )
}

/**
 * Switch several items off or on. The dry run says what will change, which
 * items are on open orders (their lines then ask to be taken off) and
 * which codes another item already uses (switching on is then refused).
 * named: the chosen items' names, some of which a search may have hidden.
 */
export function SwitchItemsModal({ ids, named = [], on, onClose, onDone }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: preview, isLoading, error } = useQuery({
    queryKey: ['inv-bulk-preview', on, ids],
    queryFn: () => api.post('/inventory/items/bulk', { ids, is_active: on, dry_run: true }),
    // Worked out again each time the window opens (a code fixed meanwhile).
    staleTime: 0, gcTime: 0,
  })
  const run = useMutation({
    mutationFn: () => api.post('/inventory/items/bulk', { ids, is_active: on }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inv-items'] })
      qc.invalidateQueries({ queryKey: ['inv-item'] })
      qc.invalidateQueries({ queryKey: ['inv-check'] })
    },
  })
  const n = preview?.updated ?? 0
  const blocked = on && preview?.code_conflicts?.length > 0
  return (
    <Modal title={on ? 'Switch items on' : 'Switch items off'} onClose={onClose} dirty={false}
      footer={<>
        <Btn kind={on ? 'main' : 'danger'} data-testid="switch-items-go" disabled={!preview || !n || blocked} busy={run.isPending} onClick={() => run.mutate(undefined, { onSuccess: onDone })}>
          {`Switch ${plural(n, 'item')} ${on ? 'on' : 'off'}`}
        </Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>}>
      <ErrorNote error={error || run.error} />
      {isLoading && <Spinner />}
      {preview && (
        <div className="space-y-3 text-sm" data-testid="switch-items-preview">
          <p>
            {n ? `${plural(n, 'item')} will be switched ${on ? 'on' : 'off'}.` : `Nothing to change: ${ids.length === 1 ? 'it is' : 'they are all'} ${on ? 'on' : 'off'} already.`}
            {preview.unchanged > 0 && n > 0 && ` ${plural(preview.unchanged, 'item is', 'items are')} ${on ? 'on' : 'off'} already.`}
          </p>
          {named.length > 0 && <p className="font-medium">{names(named, 8)}</p>}
          {!on && n > 0 && (
            <p className="text-muted-foreground">
              They aren&apos;t offered on orders or lists any more. They keep their prices and history: switch them on again any time.
            </p>
          )}
          {preview.on_open_orders?.length > 0 && (
            <Note testid="switch-items-open">
              <p className="font-semibold">On open orders</p>
              <ul className="mt-1 space-y-0.5">
                {preview.on_open_orders.map(o => <li key={o.item_id}>{o.item_name}: {o.venues.join(', ')}</li>)}
              </ul>
              <p className="mt-1">Those orders will say so, and the item has to come off before one can be sent.</p>
            </Note>
          )}
          {preview.code_conflicts?.length > 0 && (
            <Note tone="late" testid="switch-items-conflicts">
              <p className="font-semibold">Another item already uses their code</p>
              <ul className="mt-1 space-y-0.5">
                {preview.code_conflicts.map((c, i) => (
                  <li key={i}>{c.item_name}: {c.supplier_name}'s <CodeTag code={c.code} /> is {c.other_item_name}'s</li>
                ))}
              </ul>
              <p className="mt-1">Change one of the codes first, or switch the other price off.</p>
            </Note>
          )}
        </div>
      )}
    </Modal>
  )
}

const pct = v => `${v > 0 ? '+' : ''}${Math.round(v)}%`

/**
 * Update one supplier's prices by their product code: a CSV or Excel file
 * (code and price columns; their prices now come as one to edit) or lines
 * pasted in (code, price). Check shows what would change; Update applies it.
 */
export function PriceUpdateModal({ suppliers, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const active = suppliers.filter(s => s.is_active)
  const [supplierId, setSupplierId] = useState(active.length === 1 ? active[0].id : '')
  const [file, setFile] = useState(null)
  const [text, setText] = useState('')
  const [preview, setPreview] = useState(null)
  const [done, setDone] = useState(null)
  const [fileErr, setFileErr] = useState(null)
  const supplier = suppliers.find(s => s.id === supplierId)
  const readAt = useRef(0)
  const reset = () => { setPreview(null); setDone(null); run.reset() }
  const body = async () => ({ supplier_id: supplierId, ...(file ? { file: await fileToBase64(file) } : { text }) })
  const run = useMutation({
    mutationFn: async dry => api.post('/inventory/price-update', { ...(await body()), dry_run: dry }),
    onSuccess: (r, dry) => {
      if (dry) { readAt.current = Date.now(); setPreview(r); return }
      setDone(r)
      for (const k of ['inv-items', 'inv-item', 'quote-history']) qc.invalidateQueries({ queryKey: [k] })
    },
  })
  const download = async () => {
    setFileErr(null)
    try {
      await api.download(`/inventory/price-update/template?supplier_id=${supplierId}`, `${(supplier?.name || 'supplier').replace(/[^\w-]+/g, '-')}-prices.csv`)
    } catch (e) { setFileErr(e) }
  }
  const result = done || preview
  const ready = supplierId && (file || text.trim())
  // Bring the outcome into view in the window's own scroll area (never the page's).
  const resultRef = useRef(null)
  useEffect(() => {
    const el = resultRef.current
    const box = el?.closest('.overflow-y-auto')
    if (!el || !box) return
    box.scrollTo({ top: box.scrollTop + el.getBoundingClientRect().top - box.getBoundingClientRect().top - 8, behavior: 'smooth' })
  }, [result])
  return (
    <Modal title="Update a supplier's prices" onClose={onClose} dirty={!done && !!(file || text.trim())} testid="price-update-window"
      footer={done ? <Btn kind="main" onClick={onClose}>Done</Btn> : <>
        {!preview
          ? <Btn key="check" kind="main" disabled={!ready} busy={run.isPending} onClick={() => run.mutate(true)} data-testid="price-update-check">See what changes</Btn>
          : (
            <Btn key="apply" kind="main" disabled={!preview.changes.length && !preview.barcodes?.length} busy={run.isPending} data-testid="price-update-apply"
              // It takes the place of See what changes: the second tap of a double tap there updates nothing.
              onClick={() => { if (answersNow(readAt.current, Date.now())) run.mutate(false) }}>
              {'Update ' + plural(preview.changes.length, 'price') + (preview.barcodes?.length ? ' and ' + plural(preview.barcodes.length, 'barcode') : '')}
            </Btn>
          )}
        <Btn onClick={onClose}>Cancel</Btn>
        {run.error && <div className="basis-full"><ErrorNote error={run.error} /></div>}
      </>}>
      {!done && (
        <>
          <p className="text-sm">
            New prices are matched to the ones here by the supplier&apos;s product codes, or by the product&apos;s whole name where there is no code. You see every change before anything is saved.
          </p>
          <Field label="Supplier">
            <Pick className="w-full" value={supplierId} disabled={run.isPending} onChange={v => { setSupplierId(v); reset() }} data-testid="price-update-supplier"
              options={[{ value: '', label: 'Pick one' }, ...active.map(s => ({ value: s.id, label: s.name }))]} />
          </Field>
          {!file && (
            <Field label="Type or paste a code, or a product's name, and a price on each line">
              <textarea className={cn(inputCls, 'h-auto py-2 font-mono')} rows={4} value={text} disabled={run.isPending} data-testid="price-update-text"
                placeholder={'MEA161, 31.50\nVine tomatoes, 12.00'} onChange={e => { setText(e.target.value); reset() }} />
            </Field>
          )}
          <Field label={file ? 'The file' : 'Or a CSV or Excel file with a price column, and a code or a product name'} group>
            <span className="flex flex-wrap items-center gap-2">
              <FilePick file={file} onPick={f => { setFile(f); reset() }} accept=".csv,.xlsx,.xls,.txt,text/csv" disabled={run.isPending} testid="price-update-file" />
              {file && <Btn kind="quiet" disabled={run.isPending} onClick={() => { setFile(null); reset() }}>Use typed lines instead</Btn>}
            </span>
          </Field>
          {supplierId && (
            <div className="space-y-1">
              <Btn onClick={download} data-testid="price-update-template" className="max-w-full"><Download className="w-4 h-4 shrink-0" /><span className="truncate">{supplier?.name}&apos;s prices now, to change</span></Btn>
              <p className="text-[13px] text-muted-foreground">A CSV file. Change the prices in it, then choose it here.</p>
            </div>
          )}
          <p className="text-[13px] text-muted-foreground">
            A price is for one pack, before VAT. A venue&apos;s own price stays as it is.
          </p>
        </>
      )}
      <ErrorNote error={fileErr} />
      {result && <div ref={resultRef}><PriceUpdateResult result={result} done={!!done} /></div>}
    </Modal>
  )
}

function PriceUpdateResult({ result, done }) {
  const r = result
  return (
    <div className="space-y-3 text-sm" data-testid="price-update-result">
      {done ? (
        <Note tone="done" testid="price-update-done">Updated {plural(r.changes.length, 'price')} from {r.supplier.name}.</Note>
      ) : (
        <p className="font-semibold">{r.changes.length ? plural(r.changes.length, 'price') + ' would change.' : 'No price would change.'}{r.unchanged > 0 && ' ' + plural(r.unchanged, 'price is', 'prices are') + ' the same as now.'}</p>
      )}
      {r.changes.length > 0 && (
        <div className="rounded-xl border divide-y" data-testid="price-update-changes">
          {r.changes.map(c => (
            <div key={c.quote_id} className={cn('px-4 py-2 flex flex-wrap items-center gap-x-3 gap-y-1', c.big && 'bg-amber-50')} data-testid="price-update-change">
              <span className="flex-1 min-w-[160px]">
                {c.code && <CodeTag code={c.code} className="mr-1.5" />}{c.item_name}
                <span className="block text-[13px] text-muted-foreground">{[c.product_name, c.pack_label?.replace(' · ', ', ')].filter(Boolean).join(', ')}</span>
              </span>
              <span className="tabular-nums">{money(c.old_price)} to <strong>{money(c.new_price)}</strong></span>
              <span className={cn('text-[13px] tabular-nums w-14 text-right', c.big ? 'text-amber-800 font-semibold' : 'text-muted-foreground')}>
                {c.pct == null ? 'was £0' : pct(c.pct)}
              </span>
            </div>
          ))}
        </div>
      )}
      {r.changes.some(c => c.big) && !done && (
        <p className="text-sm text-amber-800 flex items-center gap-2"><AlertTriangle className="w-4 h-4 shrink-0" />A change of 20% or more is marked. Check it before you update.</p>
      )}
      {r.barcodes?.length > 0 && (
        <div className="rounded-xl border px-4 py-3" data-testid="price-update-barcodes">
          <p className="font-semibold">{done ? 'Barcodes set' : 'Barcodes that would be set'}</p>
          <ul className="mt-1 space-y-0.5">
            {r.barcodes.map(b => <li key={b.row}><CodeTag code={b.code} className="mr-1.5" />{b.item_name}: {b.old || 'none'} to <strong>{b.new}</strong></li>)}
          </ul>
        </div>
      )}
      {r.notes?.length > 0 && (
        <Problems title="Barcodes left out. The price still goes in" testid="price-update-notes">
          {r.notes.map(u => <li key={u.row}>Row {u.row}{u.code ? <> (<CodeTag code={u.code} />)</> : ''}: {u.note}</li>)}
        </Problems>
      )}
      {r.unknown.length > 0 && (
        <Problems title={`Not found at ${r.supplier.name}`} testid="price-update-unknown"
          note="No price here has this code or exactly this name. Add the code to the item's price, or type the name as it is here.">
          {r.unknown.map(u => <li key={u.row}>Row {u.row}: {u.by_name ? u.code : <CodeTag code={u.code} />}</li>)}
        </Problems>
      )}
      {r.switched_off.length > 0 && (
        <Problems title="Switched off, left as they are" testid="price-update-off">
          {r.switched_off.map(u => <li key={u.row}>Row {u.row}: <CodeTag code={u.code} /> {u.item_name}</li>)}
        </Problems>
      )}
      {r.ambiguous.length > 0 && (
        <Problems title="On more than one product" testid="price-update-ambiguous"
          note="Two with one code: change one of the codes first (Check for mistakes lists them). Two with one name: use the file of their prices now, which tells them apart by the pack.">
          {r.ambiguous.map(u => <li key={u.row}>Row {u.row}: {u.by_name ? u.code + ' is' : <CodeTag code={u.code} />} {u.items.join(', ')}</li>)}
        </Problems>
      )}
      {r.errors.length > 0 && (
        <Problems title="Rows left out" testid="price-update-errors">
          {r.errors.map(u => <li key={u.row}>Row {u.row}{u.code ? <> (<CodeTag code={u.code} />)</> : ''}: {u.error}</li>)}
        </Problems>
      )}
      {r.collection_ignored && (
        <p className="text-[13px] text-muted-foreground">The collection prices in the file were left out: a price here is for a pack delivered.</p>
      )}
    </div>
  )
}

function Problems({ title, note, testid, children }) {
  return (
    <Note testid={testid}>
      <p className="font-semibold">{title}</p>
      <ul className="mt-1 space-y-0.5">{children}</ul>
      {note && <p className="mt-1">{note}</p>}
    </Note>
  )
}
