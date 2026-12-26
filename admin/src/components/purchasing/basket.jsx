// src/components/purchasing/basket.jsx
//
// Bringing a supplier's basket into an order (1 Nov 2026): what someone put
// in the supplier's own website basket, or the supplier's quick order,
// pasted (CODE:QTY, one a line, or the basket's rows with their headings)
// or as a CSV / Excel file, or the order's email or page saved as a file (26 Dec
// 2026: basketFile.js on the server). It is matched to the supplier's prices here by
// product code, and a line without one by its product's exact name (marked By name);
// a line that may mean several, or has a slip in its code, is asked about, and what the
// person says goes back as `picks` (POST /purchasing/orders/:id/reconcile): first what would
// change, then Apply. Quantities go up to a price's minimum and steps, as
// placing does. Codes not found here can be added from the window by people
// with Supplier orders setup, Manage (meta.can_setup): an existing price of the supplier
// gets the code, or a new price for an inventory item; then it checks again.
//
//   BasketModal   the window, opened from the order form's More: Bring in a supplier's basket.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, AlertTriangle, Plus, ArrowRight, Upload } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Chip, ErrorNote, Field, Modal, Note, Pick, btnCls, inputCls } from '@/components/kit'
import { NumInput, Toggle, CodeTag, fileToBase64 } from '@/components/purchasing/shared'
import { ItemPickModal, PackFields } from '@/components/purchasing/invoice'
import { packWords } from './deliveryWords'
import { count } from './orderWords'
import { answersNow } from '@/components/kit/rules'
import { fmtNum, packBaseQty } from '@shared/procurement.js'

const MAX_FILE = 2_900_000   // the route takes up to 4 MB of base64

/** The supplier with the most lines on the order (the likely basket), when it is the only one. */
function likelySupplier(order, suppliers) {
  const ids = new Set(order.items.filter(i => i.qty > 0 && i.quote).map(i => i.quote.supplier_id))
  if (ids.size === 1) {
    const [only] = ids
    if (suppliers.some(s => s.id === only)) return only
  }
  return suppliers.length === 1 ? suppliers[0].id : ''
}

export function BasketModal({ order, meta, onClose, onApplied }) {
  const api = useApi()
  const { data: suppliers, isLoading, error: suppliersError } = useQuery({
    queryKey: ['basket-suppliers', order.venue_id],
    queryFn: () => api.get(`/purchasing/venues/${order.venue_id}/suppliers`),
  })
  const [supplierId, setSupplierId] = useState(null)
  const [file, setFile] = useState(null)
  const [text, setText] = useState('')
  const [removeMissing, setRemoveMissing] = useState(true)
  const [preview, setPreview] = useState(null)
  const [done, setDone] = useState(null)
  const [fileErr, setFileErr] = useState(null)
  const [adding, setAdding] = useState(null)
  const [picks, setPicks] = useState({})       // an asked-about line's key -> the price it is
  const [finding, setFinding] = useState(null)
  const [addErr, setAddErr] = useState(null)   // why a code couldn't be put on a price
  const list = suppliers || []
  const chosen = supplierId ?? (suppliers ? likelySupplier(order, list) : '')
  const supplier = list.find(s => s.id === chosen)
  const reset = () => { setPreview(null); setDone(null); setPicks({}) }

  const body = async said => ({
    supplier_id: chosen, remove_missing: removeMissing, picks: Object.entries(said).map(([key, quote_id]) => ({ key, quote_id })),
    ...(file ? { file: await fileToBase64(file) } : { text }),
  })
  const run = useMutation({
    // said: the picks to look with. Making the changes sends what was shown (its stamp).
    mutationFn: async ({ dry, said = picks }) => api.post(`/purchasing/orders/${order.id}/reconcile`,
      { ...(await body(said)), dry_run: dry, ...(dry ? {} : { stamp: preview?.stamp }) }),
    onSuccess: (r, { dry }) => {
      if (dry) { seenAt.current = Date.now(); setPreview(r); return }
      setDone(r)
      onApplied(r.order)
    },
    // Not what was shown any more: look again before anything can be made.
    onError: (e, { dry }) => { if (!dry && (e?.body?.code || e?.code) === 'changed_meanwhile') setPreview(null) },
  })
  // One of a line's likely prices, or none again: looked at once more with it.
  const pick = (key, quoteId) => {
    const said = { ...picks }
    if (quoteId) said[key] = quoteId; else delete said[key]
    setPicks(said); run.mutate({ dry: true, said })
  }
  const pickFile = f => {
    setFileErr(null); reset()
    if (f && f.size > MAX_FILE) { setFile(null); setFileErr(new Error('That file is too big: up to 2.9 MB. Save just the basket as a CSV.')); return }
    setFile(f || null)
  }
  const result = done || preview
  const changes = result ? result.added.length + result.changed.length + result.removed.length : 0
  const ready = !!chosen && (file || text.trim())
  // Making the changes stands where seeing them stood: the second tap of a double tap doesn't.
  const seenAt = useRef(0)
  const applyNow = () => { if (answersNow(seenAt.current, Date.now())) run.mutate({ dry: false }) }

  // Bring the outcome into view in the window's own scroll area.
  const resultRef = useRef(null)
  useEffect(() => {
    const el = resultRef.current
    const box = el?.closest('.overflow-y-auto')
    if (!el || !box) return
    box.scrollTo({ top: box.scrollTop + el.getBoundingClientRect().top - box.getBoundingClientRect().top - 8, behavior: 'smooth' })
  }, [!!preview, !!done]) // eslint-disable-line react-hooks/exhaustive-deps -- not again for each line somebody says

  if (adding) {
    return <AddCodeModal order={order} supplier={supplier} entry={adding} onClose={() => setAdding(null)}
      onAdded={() => { setAdding(null); run.mutate({ dry: true }) }} onRefused={e => { setAdding(null); setAddErr(e) }} />
  }

  if (finding) {
    return (
      <ItemPickModal po={{ venue_id: order.venue_id, supplier_id: supplier.id }} initialName={finding.name || finding.code} only
        title={`Which one is ${finding.name || finding.code}?`} onPick={(_, q) => { setFinding(null); pick(finding.key, q.id) }} onClose={() => setFinding(null)} />
    )
  }

  return (
    <Modal title="Bring in a supplier's basket" onClose={onClose} wide dirty={!done && !!(file || text.trim())} testid="basket"
      footer={done ? <Btn kind="main" onClick={onClose} data-testid="basket-done">Done</Btn> : <>
        {(run.error || fileErr || addErr) && <div className="w-full"><ErrorNote error={run.error || fileErr || addErr} /></div>}
        {!preview ? (
          <Btn kind="main" busy={run.isPending} disabled={!ready} onClick={() => run.mutate({ dry: true })} data-testid="basket-check">See what would change</Btn>
        ) : (
          <Btn kind="main" busy={run.isPending} disabled={!changes || run.isPending} onClick={applyNow} data-testid="basket-apply">{changes ? `Make ${count(changes, 'change')}` : 'Nothing to change'}</Btn>
        )}
        {preview && <Btn onClick={reset} data-testid="basket-edit">Change the basket</Btn>}
        <Btn kind={preview ? 'quiet' : 'plain'} onClick={onClose}>Cancel</Btn>
      </>}>
      {!done && (
        <>
          <p className="text-sm text-muted-foreground">
            Picked it on a supplier&apos;s own website? Bring their basket in and this order is set to match it, by their
            product codes, or by the exact name where there is no code. You see what would change first. Nothing goes to the supplier.
          </p>
          <ErrorNote error={suppliersError} />
          <Field label="Supplier">
            <Pick value={chosen} disabled={isLoading || run.isPending || !!preview} data-testid="basket-supplier" label="Supplier" className="w-full"
              onChange={v => { setSupplierId(v); reset() }}>
              <option value="">{isLoading ? 'Loading' : 'Choose a supplier'}</option>
              {list.map(s => (
                <option key={s.id} value={s.id}>{s.name}{s.codes ? '' : ' (no product codes here yet)'}</option>
              ))}
            </Pick>
          </Field>
          {!preview && (
            <>
              <Field label="A file of the basket" group hint="A CSV, Excel or text file from their website, or their order email or page saved as a file (.eml or .html).">
                <div className="flex flex-wrap items-center gap-3">
                  <label className={btnCls('plain', 'cursor-pointer')}>
                    <Upload className="w-4 h-4" />{file ? 'Choose another file' : 'Choose a file'}
                    <input type="file" accept=".csv,.tsv,.txt,.xlsx,.xls,.eml,.html,.htm,text/csv,text/plain,text/html,message/rfc822" className="sr-only" disabled={run.isPending} data-testid="basket-file"
                      onChange={e => { pickFile(e.target.files?.[0]); e.target.value = '' }} />
                  </label>
                  {file && <><span className="text-sm font-medium break-all">{file.name}</span><Btn kind="quiet" onClick={() => pickFile(null)}>Take it out</Btn></>}
                </div>
              </Field>
              {!file && (
                <Field label="Or paste it: code and quantity"
                  hint="MEA161:20, POR106:7 on one line or one a line (MEA161 20, MEA161 x 20 and 20 x MEA161 work too), or the basket's rows with their headings: Code or Product, and Qty.">
                  <textarea className={cn(inputCls, 'h-auto py-2 font-mono')} rows={6} value={text} disabled={run.isPending} data-testid="basket-text"
                    placeholder={'MEA161:20\nPOR106:7'} onChange={e => { setText(e.target.value); reset() }} />
                </Field>
              )}
              <div>
                <Toggle checked={removeMissing} disabled={run.isPending} onChange={v => { setRemoveMissing(v); reset() }}
                  label={`Take off ${supplier?.name || 'their'} items that aren't in the basket`} />
                <p className="text-[13px] text-muted-foreground">Off: only what is in the basket changes, and their other items stay.</p>
              </div>
            </>
          )}
        </>
      )}
      {result && (
        <div ref={resultRef}>
          <BasketResult result={result} done={!!done} canAdd={!!meta?.can_setup && !done} onAdd={u => { setAddErr(null); setAdding(u) }}
            busy={run.isPending} onPick={done ? null : pick} onFind={setFinding} />
        </div>
      )}
    </Modal>
  )
}

function Part({ title, of, tone = 'plain', testid, children }) {
  if (!of) return null
  return (
    <section className="rounded-xl border overflow-hidden" data-testid={testid}>
      <h3 className={cn('px-3 py-2 text-sm font-semibold',
        tone === 'warn' ? 'bg-amber-50 text-amber-900' : tone === 'off' ? 'bg-red-50 text-red-900' : 'bg-muted')}>
        {title}, {of}
      </h3>
      <div className="divide-y">{children}</div>
    </section>
  )
}

const rowsText = rows => (rows?.length ? (rows.length === 1 ? `line ${rows[0]}` : `lines ${rows.join(', ')}`) : '')

function BasketResult({ result: r, done, canAdd, onAdd, busy, onPick, onFind }) {
  const lineCls = 'px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm'
  const qtyNote = x => x.qty_problem && (
    <span className="basis-full text-[13px] text-amber-800" data-testid="basket-qty-note">
      {fmtNum(x.basket_qty)} in the basket: {x.qty_problem.toLowerCase()} here, so {fmtNum(x.qty)} will be ordered
    </span>
  )
  // How a line without one of their codes was found, and the way back from a pick.
  const byNote = x => x.by && (
    <span className="basis-full flex flex-wrap items-center gap-2 text-[13px]" data-testid="basket-by" data-by={x.by}>
      <Chip>{x.by === 'name' ? 'By name' : 'You said'}</Chip>
      <span className="text-muted-foreground">{x.said} in the basket, {rowsText(x.rows)}</span>
      {x.by === 'pick' && onPick && <Btn kind="quiet" disabled={busy} onClick={() => onPick(x.key, null)}>Not this one</Btn>}
    </span>
  )
  const asked = r.unknown.filter(u => u.near?.length)
  const unknown = r.unknown.filter(u => !u.near?.length)
  const changes = r.added.length + r.changed.length + r.removed.length
  return (
    <div className="space-y-3" data-testid="basket-result">
      {r.tables > 1 && !done && <Note testid="basket-tables">The file has {r.tables} lists of products, and all of them were read, with the amounts of a product in more than one added up. Check the amounts, and that nothing below is only offered or out of stock.</Note>}
      {done ? (
        <Note tone="done" className="flex items-start gap-2" testid="basket-done-note">
          <Check className="w-4 h-4 shrink-0 mt-0.5" /><span>The order now matches {r.supplier.name}'s basket: {[
            r.added.length && `${r.added.length} added`, r.changed.length && `${r.changed.length} changed`,
            r.removed.length && `${r.removed.length} taken off`,
          ].filter(Boolean).join(', ')}. Nothing has gone to {r.supplier.name}.</span>
        </Note>
      ) : (
        <p className="text-sm font-medium" data-testid="basket-summary">
          {changes ? `${count(changes, 'change')} to the order` : 'Nothing on the order would change'}{r.unchanged ? `. ${count(r.unchanged, 'item is', 'items are')} already as in the basket.` : '.'}
        </p>
      )}
      <Part title={done ? 'Left out, not clear which' : 'Not clear which one'} of={asked.length} tone="warn" testid="basket-asked">
        {asked.map(u => (
          <div key={u.key} className={lineCls} data-testid="basket-asked-line">
            <span className="basis-full"><CodeTag code={u.code} className="mr-1.5" />{[u.name, u.pack].filter(Boolean).join(', ')}
              <span className="block text-[13px] text-muted-foreground">{fmtNum(u.qty)} in the basket, {rowsText(u.rows)}. {u.code ? 'No product of theirs here has this code.' : 'No code, and the name fits more than one or not exactly.'}</span></span>
            {onPick && u.near.map(n => (
              <Btn key={n.quote_id} disabled={busy} onClick={() => onPick(u.key, n.quote_id)} data-testid="basket-pick" className="!h-auto min-h-[48px] !shrink py-2 text-left justify-start">
                <span><CodeTag code={n.code} className="mr-1.5" />{n.item_name}<span className="block text-[13px] font-normal text-muted-foreground">{packWords(n.pack)}</span></span>
              </Btn>
            ))}
            {onPick && <Btn kind="quiet" disabled={busy} onClick={() => onFind(u)}>Another one</Btn>}
            {canAdd && u.code && <Btn kind="quiet" disabled={busy} onClick={() => onAdd(u)}><Plus className="w-4 h-4" />A new code</Btn>}
          </div>
        ))}
        {!done && <p className="px-3 py-2 text-[13px] text-muted-foreground">Left out until you say. Check the pack too.</p>}
      </Part>
      <Part title="As you said, and on the order already" of={r.picked?.length} testid="basket-picked">
        {(r.picked || []).map(x => (
          <div key={x.item_id} className={lineCls}>
            <span className="flex-1 min-w-[160px]"><CodeTag code={x.code} className="mr-1.5" />{x.item_name}</span>
            <span className="tabular-nums">{fmtNum(x.qty)}</span>
            {byNote(x)}
          </div>
        ))}
      </Part>
      <Part title="Stays as it is on the order" of={r.kept?.length} testid="basket-kept">
        {(r.kept || []).map(x => (
          <div key={x.item_id} className={lineCls}>
            <span className="flex-1 min-w-[160px]"><CodeTag code={x.code} className="mr-1.5" />{x.item_name}
              <span className="block text-[13px] text-muted-foreground">Not taken off: one of the lines above may be it.</span></span>
            <span className="tabular-nums">{fmtNum(x.qty)}</span>
          </div>
        ))}
      </Part>
      <Part title="Add" of={r.added.length} testid="basket-added">
        {r.added.map(a => (
          <div key={a.item_id} className={lineCls} data-testid="basket-line">
            <span className="flex-1 min-w-[160px]"><CodeTag code={a.code} className="mr-1.5" />{a.item_name}
              <span className="block text-[13px] text-muted-foreground">{packWords(a.pack)}</span></span>
            <strong className="tabular-nums">{fmtNum(a.qty)}</strong>
            {byNote(a)}
            {qtyNote(a)}
          </div>
        ))}
      </Part>
      <Part title="Change" of={r.changed.length} testid="basket-changed">
        {r.changed.map(c => (
          <div key={c.item_id} className={lineCls} data-testid="basket-line">
            <span className="flex-1 min-w-[160px]"><CodeTag code={c.code} className="mr-1.5" />{c.item_name}
              <span className="block text-[13px] text-muted-foreground">
                {packWords(c.pack)}{c.from ? `, was ${c.from.supplier_name}${c.from.code ? ` ${c.from.code}` : ''}, ${packWords(c.from.pack)}` : ''}
              </span></span>
            <span className="tabular-nums inline-flex items-center gap-1.5">{fmtNum(c.from_qty)}<ArrowRight className="w-3.5 h-3.5" /><strong>{fmtNum(c.qty)}</strong></span>
            {byNote(c)}
            {qtyNote(c)}
          </div>
        ))}
      </Part>
      <Part title="Take off" of={r.removed.length} testid="basket-removed">
        {r.removed.map(x => (
          <div key={x.item_id} className={lineCls} data-testid="basket-line">
            <span className="flex-1 min-w-[160px]"><CodeTag code={x.code} className="mr-1.5" />{x.item_name}
              <span className="block text-[13px] text-muted-foreground">{packWords(x.pack)}</span></span>
            <span className="tabular-nums text-muted-foreground line-through">{fmtNum(x.qty)}</span>
          </div>
        ))}
      </Part>
      <Part title={`Not found at ${r.supplier.name}`} of={unknown.length} tone="warn" testid="basket-unknown">
        {unknown.map(u => (
          <div key={u.key} className={lineCls} data-testid="basket-unknown-line">
            <span className="flex-1 min-w-[160px]"><CodeTag code={u.code} className="mr-1.5" />{u.name || 'Not on Items and prices'}
              <span className="block text-[13px] text-muted-foreground">{fmtNum(u.qty)} in the basket, {rowsText(u.rows)}</span></span>
            {onPick && <Btn disabled={busy} onClick={() => onFind(u)} data-testid="basket-find">Find it</Btn>}
            {canAdd && u.code && (
              <Btn onClick={() => onAdd(u)} data-testid="basket-add-code"><Plus className="w-4 h-4" />Add it</Btn>
            )}
          </div>
        ))}
        {!canAdd && !done && (
          <p className="px-3 py-2 text-[13px] text-muted-foreground">Left out. Somebody with Manage on Supplier orders setup can add them to {r.supplier.name}&apos;s prices.</p>
        )}
      </Part>
      <Part title="Switched off here, left out" of={r.switched_off.length} tone="off" testid="basket-switched-off">
        {r.switched_off.map(u => (
          <div key={u.code || u.name} className={lineCls}><span><CodeTag code={u.code} className="mr-1.5" />{u.item_name}</span></div>
        ))}
      </Part>
      <Part title="On two products here, left out" of={r.ambiguous.length} tone="off" testid="basket-ambiguous">
        {r.ambiguous.map(u => (
          <div key={u.code || u.name} className={lineCls}><span><CodeTag code={u.code} className="mr-1.5" />{u.items.join(', ')}</span></div>
        ))}
      </Part>
      <Part title="Couldn't be read, left out" of={r.errors.length} tone="off" testid="basket-errors">
        {r.errors.map((e, i) => (
          <div key={i} className={lineCls}>
            <span className="flex-1 min-w-[160px]">
              <span className="text-[13px] text-muted-foreground mr-1.5">{e.row ? `Line ${e.row}` : rowsText(e.rows)}</span>
              {e.text ? <code className="text-[13px]">{e.text}</code> : e.code ? <CodeTag code={e.code} /> : e.name || null}
              <span className="block text-[13px] text-red-800">{e.error}</span>
            </span>
            {e.by === 'pick' && onPick && <Btn kind="quiet" disabled={busy} onClick={() => onPick(e.key, null)}>Not this one</Btn>}
          </div>
        ))}
      </Part>
      {!done && r.added.concat(r.changed).some(x => x.qty_problem) && (
        <p className="text-[13px] text-amber-800 flex items-center gap-1.5">
          <AlertTriangle className="w-4 h-4 shrink-0" />Amounts below a minimum, or not in its steps, go up to what can be ordered.
        </p>
      )}
    </div>
  )
}

/**
 * A basket code not found here: pick the inventory item it is, then give one
 * of the supplier's prices for it the code, or make a new price with it.
 */
function AddCodeModal({ order, supplier, entry, onClose, onAdded, onRefused }) {
  const api = useApi()
  const qc = useQueryClient()
  const [item, setItem] = useState(null)
  const [f, setF] = useState({ product_name: entry.name || '', pack: null, price: null })
  const setCode = useMutation({
    mutationFn: q => api.patch(`/inventory/quotes/${q.id}`, { supplier_code: entry.code }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['inv-items'] }); onAdded() },
    // The picker it is chosen in has no place for it: the basket's window says why.
    onError: onRefused,
  })
  const pbq = useMemo(() => (item && f.pack ? packBaseQty({ pack_count: f.pack.count || 1, pack_qty: f.pack.qty, pack_unit: f.pack.unit }, item.base_unit) : null), [item, f.pack])
  const add = useMutation({
    mutationFn: () => api.post(`/inventory/items/${item.id}/quotes`, {
      supplier_id: supplier.id, supplier_code: entry.code, product_name: f.product_name.trim() || null,
      pack_name: f.pack.name || 'pack', pack_count: f.pack.count || 1, pack_qty: f.pack.qty, pack_unit: f.pack.unit, price: f.price,
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['inv-items'] }); onAdded() },
  })
  if (!item) {
    return (
      <ItemPickModal po={{ venue_id: order.venue_id, supplier_id: supplier.id }} canSetup prices initialName={entry.name || entry.code}
        title={`Which item is ${entry.code}?`} newLabel="A new price"
        onPick={(it, q) => { if (q) setCode.mutate(q); else setItem(it) }} onClose={onClose} />
    )
  }
  const ready = pbq && f.price != null && f.price >= 0
  return (
    <Modal title={`${entry.code}: a new ${supplier.name} price`} onClose={onClose}
      footer={<>
        {add.error && <div className="w-full"><ErrorNote error={add.error} /></div>}
        <Btn kind="main" busy={add.isPending} disabled={!ready} onClick={() => add.mutate()} data-testid="basket-new-price-save">Add the price</Btn>
        <Btn onClick={() => setItem(null)}>Go back</Btn>
      </>}>
      <p className="text-sm">
        For <strong>{item.name}</strong>, with their code <CodeTag code={entry.code} />.
      </p>
      <Field label="Their name for it" hint="Optional. Printed with the code on orders.">
        <input className={inputCls} value={f.product_name} onChange={e => setF(x => ({ ...x, product_name: e.target.value }))} />
      </Field>
      <Field label="Their pack" group>
        <PackFields value={f.pack} baseUnit={item.base_unit} onChange={pack => setF(x => ({ ...x, pack }))} />
      </Field>
      <Field label="Price per pack, before VAT">
        <NumInput value={f.price} onChange={v => setF(x => ({ ...x, price: v }))} data-testid="basket-new-price" />
      </Field>
    </Modal>
  )
}
