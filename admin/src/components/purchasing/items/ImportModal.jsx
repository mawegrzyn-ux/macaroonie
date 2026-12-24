// src/components/purchasing/items/ImportModal.jsx
//
// Items and prices from a spreadsheet, one row per supplier price (POST
// /inventory/import): the file is read and what it would do is shown first
// (dry_run), then the same file is brought in.

import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Btn, ErrorNote, Field, Modal, Note } from '@/components/kit'
import { answersNow } from '@/components/kit/rules'
import { fileToBase64 } from '@/components/purchasing/shared'
import { FilePick } from '@/components/purchasing/items/parts'
import { count, importLines } from '@/components/purchasing/itemWords'

export function ImportModal({ onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState(null)
  const [done, setDone] = useState(null)
  const readAt = useRef(0)
  const run = useMutation({
    mutationFn: async dry => api.post('/inventory/import', { file: await fileToBase64(file), dry_run: dry }),
    onSuccess: (r, dry) => {
      if (dry) { readAt.current = Date.now(); setPreview(r); return }
      setDone(r)
      for (const k of ['inv-items', 'inv-item', 'inv-categories', 'suppliers', 'quote-history']) qc.invalidateQueries({ queryKey: [k] })
    },
  })
  const template = useMutation({ mutationFn: () => api.download('/inventory/import-template', 'inventory-import.csv') })
  const result = done || preview
  const lines = result ? importLines(result) : []
  const rows = preview ? preview.rows - preview.errors.length : 0
  // Read the file turns into Import under the finger: the second tap of a double tap imports nothing.
  const bringIn = () => { if (answersNow(readAt.current, Date.now())) run.mutate(false) }
  return (
    <Modal title="Import items and prices" onClose={onClose} dirty={!!file && !done} testid="inv-import-window"
      footer={done ? <Btn kind="main" onClick={onClose}>Done</Btn> : <>
        {!preview
          ? <Btn key="read" kind="main" disabled={!file} busy={run.isPending} onClick={() => run.mutate(true)}>Read the file</Btn>
          : <Btn key="import" kind="main" disabled={!rows} busy={run.isPending} onClick={bringIn}>{'Import ' + count(rows, 'row')}</Btn>}
        <Btn onClick={onClose}>Cancel</Btn>
        {run.error && <div className="basis-full"><ErrorNote error={run.error} /></div>}
      </>}>
      {!done && (
        <>
          <p className="text-sm">A CSV or Excel file with a row for each supplier&apos;s price. You see what it would do before anything is saved.</p>
          <Field label="The file" group>
            <FilePick file={file} onPick={f => { setFile(f); setPreview(null); run.reset() }} accept=".csv,.xlsx,.xls,text/csv" disabled={run.isPending} testid="inv-import-file" />
          </Field>
          <Btn onClick={() => template.mutate()} busy={template.isPending}><Download className="w-4 h-4" />A file to fill in</Btn>
          <ErrorNote error={template.error} />
          {!result && (
            <ul className="text-sm text-muted-foreground list-disc pl-5 space-y-1">
              <li>An item is found by your own code, else by its name. A supplier is found by name, and a new one is added.</li>
              <li>A price you have already is updated, and the old one stays in its history.</li>
              <li>Minimum order and Order in steps of are in packs. Left empty, they stay as they are.</li>
            </ul>
          )}
        </>
      )}
      {result && (
        <div className="rounded-xl border p-4 space-y-1 text-sm" role="status">
          <p className="font-semibold">{!lines.length ? 'Nothing in this file can come in.' : done ? 'Imported' : 'What would come in'}</p>
          {lines.map(l => <p key={l}>{l}</p>)}
          {result.barcodes_set > 0 && <p data-testid="import-barcodes">{count(result.barcodes_set, 'barcode')}</p>}
          {result.sizes_set > 0 && <p data-testid="import-sizes">The yield or energy of {count(result.sizes_set, 'item')}</p>}
          {result.custom_set > 0 && <p data-testid="import-own-fields">Your own fields ({result.own_fields.join(', ')}) on {count(result.custom_set, 'row')}</p>}
          {result.required_missing?.map(m => (
            <p key={m.label} className="text-amber-800" data-testid="import-required-missing">
              {count(m.rows, 'new item')} without {m.label}. A file can leave it out, but the item asks for it when it is next saved.
            </p>
          ))}
        </div>
      )}
      {result?.notes?.length > 0 && (
        <Note testid="import-notes" className="space-y-1">
          <p className="font-semibold">{done ? 'Imported' : 'Would come in'} with a part left out</p>
          {result.notes.slice(0, 50).map((n, i) => <p key={i}>Row {n.row} ({n.item}): {n.note}</p>)}
        </Note>
      )}
      {result?.errors?.length > 0 && (
        <Note className="space-y-1" testid="import-errors">
          <p className="font-semibold">{count(result.errors.length, 'row')} left out</p>
          {result.errors.slice(0, 50).map((e, i) => <p key={i}>Row {e.row} ({e.item}): {e.error}</p>)}
          {result.errors.length > 50 && <p>And {result.errors.length - 50} more.</p>}
        </Note>
      )}
    </Modal>
  )
}
