// src/components/stock/LabelWindow.jsx
//
// Printing a guest's food label (inventory.labels), a window over the Stock
// page's Prep tab: a dish on a live menu, what went into it, when it was made and
// its use-by (sooner than the recipe says, never later), then the label as it
// will print. With anything missing it doesn't print: each thing missing is said
// with where to put it right. The words are shared/foodLabels.js's. A label for
// the kitchen, a batch's too, is Ready.jsx's.
//
//   LabelWindow({ venueId, onClose })
//   API GET /api/stock/venues/:id/labels/pickers, POST .../labels/preview | .../labels/print

import { useMemo, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Printer } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, ErrorNote, Field, Modal, Note, NumberBox, Pick, inputCls, pickedCls } from '@/components/kit'
import { ItemFinder, Spinner } from '@/components/stock/shared'
import { count } from '@/components/stock/stockWords'
import { previewHtml, PREVIEW_CSS } from '@shared/pos/ticketHtml.js'

const byName = (x, q) => x.name.toLowerCase().includes(q.trim().toLowerCase())
const moment = t => (t ? new Date(t).toISOString() : undefined)

export default function LabelWindow({ venueId, onClose }) {
  const api = useApi()
  const { data: p, error, isLoading } = useQuery({ queryKey: ['stock', venueId, 'label-pickers'], queryFn: () => api.get(`/stock/venues/${venueId}/labels/pickers`), staleTime: 60_000 })
  const [id, setId] = useState('')
  const [options, setOptions] = useState([])
  const [way, setWay] = useState('')
  const [made, setMade] = useState('')
  const [useBy, setUseBy] = useState('')
  const [printerId, setPrinterId] = useState('')
  const [copies, setCopies] = useState(1)
  const list = p?.dishes || []
  const picked = list.find(x => x.id === id) || null
  const printers = p?.printers || []
  const printer = printers.find(x => x.id === printerId) || printers.find(x => !x.problem) || printers[0] || null
  const body = picked ? {
    dish_id: picked.id, ...(options.length ? { options: options.map(o => ({ option_id: o })) } : {}), ...(way ? { way } : {}),
    ...(made ? { made_at: moment(made) } : {}), ...(useBy ? { use_by: moment(useBy) } : {}),
  } : null
  const preview = useQuery({
    queryKey: ['stock', venueId, 'label-preview', body], queryFn: () => api.post(`/stock/venues/${venueId}/labels/preview`, body), enabled: !!body, retry: false,
  })
  const label = preview.data?.label
  const print = useMutation({ mutationFn: () => api.post(`/stock/venues/${venueId}/labels/print`, { ...body, printer_id: printer.id, copies }) })
  const change = fn => v => { print.reset(); fn(v) }
  const html = useMemo(() => (preview.data?.ops ? previewHtml(preview.data.ops, printer?.columns || 42) : null), [preview.data, printer?.columns])
  const ready = !!label?.can_print && !preview.isFetching && !!printer && !printer.problem && p?.can_print
  return (
    <Modal title={picked ? 'Label for ' + picked.name : 'Label a dish for a guest'} onClose={onClose} wide testid="label-window"
      footer={(
        <>
          <Btn kind="main" disabled={!ready} busy={print.isPending} onClick={() => print.mutate()} data-testid="label-print"><Printer className="w-4 h-4" />Print {copies > 1 ? count(copies, 'label') : 'it'}</Btn>
          <Btn onClick={onClose}>Close</Btn>
          {print.error && <div className="basis-full"><ErrorNote error={print.error} /></div>}
          {print.data && <p className="basis-full text-sm text-emerald-700" role="status" data-testid="label-sent">Sent to {print.data.printer.name}: {count(print.data.copies, 'label')}. Check the first one before you stick it on.</p>}
        </>
      )}>
      <ErrorNote error={error} />
      {isLoading ? <Spinner /> : p && !picked ? (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">For food packed before anyone orders it: ingredients, allergens in bold and a use-by. It prints only when all of it is known.</p>
          <Field label="Which dish?" group>
            <ItemFinder items={list} idOf={x => x.id} match={byName} scan={false} placeholder="Name" more={d => [d.menu, d.section].filter(Boolean).join(', ')}
              onPick={x => { setId(x.id); setOptions([]); setWay('') }} testid="label-search" pickTestid="label-pick" />
          </Field>
          {!list.length && <p className="text-sm">No dish is on a live menu here yet.</p>}
        </div>
      ) : picked && (
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-4">
            <Btn kind="quiet" className="-ml-3" onClick={() => setId('')}>Pick something else</Btn>
            {picked.ways?.length > 0 && (
              <Field label="How these are sold">
                <Pick value={way} onChange={change(setWay)} label="How these are sold" className="w-full" data-testid="label-way" options={[{ value: '', label: 'Pick one' }, ...picked.ways.map(w => ({ value: w.key, label: w.label }))]} />
              </Field>
            )}
            {(picked.choices || []).map(c => (
              <Field key={c.key} label={c.name + (c.min > 0 ? '' : ' (if any)')} group>
                <div className="flex flex-wrap gap-2">
                  {c.options.map(o => {
                    const on = options.includes(o.id)
                    // A choice of one swaps; one of several adds.
                    const rest = c.max === 1 ? options.filter(x => !c.options.some(y => y.id === x)) : options.filter(x => x !== o.id)
                    return <Btn key={o.id} aria-pressed={on} className={cn(on && pickedCls)} onClick={() => { print.reset(); setOptions(on ? options.filter(x => x !== o.id) : [...rest, o.id]) }} data-testid="label-option">{o.label}</Btn>
                  })}
                </div>
              </Field>
            ))}
            <Field label="Made" hint="Empty means now.">
              <input type="datetime-local" value={made} onChange={e => change(setMade)(e.target.value)} className={inputCls} data-testid="label-made" />
            </Field>
            <Field label="Use by (optional)" hint="Its recipe says how long it keeps. You can make it sooner, never later.">
              <input type="datetime-local" value={useBy} onChange={e => change(setUseBy)(e.target.value)} className={inputCls} data-testid="label-use-by" />
            </Field>
            {printers.length > 0 ? (
              <div className="flex flex-wrap gap-3">
                <Field label="Printer" className="flex-1 min-w-[10rem]">
                  <Pick value={printer?.id || ''} onChange={change(setPrinterId)} label="Printer" className="w-full" options={printers.map(x => ({ value: x.id, label: x.name }))} data-testid="label-printer" />
                </Field>
                <Field label="How many"><NumberBox value={copies} min={1} max={p.copies_max} onChange={v => change(setCopies)(v || 1)} ariaLabel="How many labels" /></Field>
              </div>
            ) : <Note testid="label-no-printer">No printer is set up at this venue. Add one in Store tech, Printers.</Note>}
            {printer?.problem && <Note>{printer.problem}.</Note>}
            {!p.can_print && <p className="text-sm text-muted-foreground">{p.venue_problem || 'Printing needs Use on Stock.'}</p>}
          </div>
          <div className="space-y-3 min-w-0">
            <ErrorNote error={preview.error} />
            {preview.isLoading && <Spinner />}
            {label?.missing.length > 0 && (
              <Note tone="late" testid="label-missing" className="space-y-2">
                <p className="font-semibold">It doesn&apos;t print yet</p>
                <ul className="space-y-2">
                  {label.missing.map(m => <li key={m.text}>{m.text}.{m.fix && <span className="block text-[13px]">{m.fix}</span>}</li>)}
                </ul>
              </Note>
            )}
            {html && (
              <>
                <style>{PREVIEW_CSS}</style>
                <div className="own-look rounded-xl border bg-white overflow-x-auto" data-testid="label-preview"><div className="tk w-max" dangerouslySetInnerHTML={{ __html: html }} /></div>
              </>
            )}
            {label?.can_print && (
              <p className="text-[13px] text-muted-foreground">It is made from what your recipes, supplier products and live menu say. Check it against what went in, and check what the law asks of a label where you trade: Macaroonie hasn&apos;t.</p>
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}
