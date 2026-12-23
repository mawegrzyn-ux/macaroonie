// Website > Allergens: what a venue's Allergens block shows, a PDF or a table
// of dishes typed here. Both are kept, whichever one guests see. A menu's own
// allergens (Menus) show with the menu.

import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { FileText, Pencil, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { FileUpload } from '@/components/website-builder/pages/formParts'
import { Btn, Check, ConfirmDelete, ErrorNote, Field, IconBtn, Modal, Section, Segmented, btnCls, inputCls } from '@/components/kit'
import { Loading, NONE, OnOff, OnPages, SavePart, usePart } from './parts'
import { TABLE_ALLERGENS, containsWords } from './partsWords'

const KINDS = [{ value: 'document', label: 'A PDF' }, { value: 'structured', label: 'A list of dishes' }]
const NEW_DISH = { dish: '', allergens: [], notes: '' }

function DishWindow({ row, onDone, onClose }) {
  const [d, setD] = useState(row || NEW_DISH)
  const others = (d.allergens || []).filter(a => !TABLE_ALLERGENS.includes(a))   // kept as they are
  const pick = (a, on) => setD(x => ({ ...x, allergens: [...TABLE_ALLERGENS.filter(t => (t === a ? on : (x.allergens || []).includes(t))), ...others] }))
  return (
    <Modal title={row ? 'Change ' + row.dish : 'Add a dish'} onClose={onClose} dirty={JSON.stringify(d) !== JSON.stringify(row || NEW_DISH)} testid="allergen-dish"
      footer={<>
        <Btn kind="main" disabled={!d.dish.trim()} onClick={() => onDone({ ...d, dish: d.dish.trim() })}>{row ? 'Done' : 'Add the dish'}</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>}>
      <Field label="Dish"><input value={d.dish} onChange={e => setD({ ...d, dish: e.target.value })} placeholder="Pad Thai" className={inputCls} /></Field>
      <Field group label="It contains">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4">
          {TABLE_ALLERGENS.map(a => (
            <Check key={a} label={a[0].toUpperCase() + a.slice(1)} checked={(d.allergens || []).includes(a)} onChange={on => pick(a, on)} />
          ))}
        </div>
        {others.length > 0 && <p className="text-sm text-muted-foreground mt-1">Also shown: {others.join(', ')}.</p>}
      </Field>
      <Field label="A note for guests" hint="Leave it empty for none."><input value={d.notes || ''} onChange={e => setD({ ...d, notes: e.target.value })} placeholder="Can be made without egg" className={inputCls} /></Field>
    </Modal>
  )
}

export function AllergensSection({ config }) {
  const api = useApi()
  const qc = useQueryClient()
  const { canManage } = usePermission('website')
  const venueId = config.venue_id
  const { data = NONE, isLoading, error } = useQuery({
    queryKey: ['website-allergens', venueId],
    queryFn: () => api.get('/website/allergens?venue_id=' + venueId),
    enabled: !!venueId,
  })
  const saved = useMemo(() => ({
    show: config.show_allergens !== false,
    info_type: data.info_type || 'document',
    document_url: data.document_url || null,
    structured_data: Array.isArray(data.structured_data) ? data.structured_data : [],
  }), [config, data])
  const part = usePart({
    id: venueId,
    saved,
    send: async ({ show, ...info }, venue_id) => {
      await api.post('/website/allergens?venue_id=' + venue_id, info)
      return api.patch('/website/config', { venue_id, show_allergens: show })
    },
    done: (cfg, id) => {
      qc.setQueryData(['website-config', id], cfg)
      qc.invalidateQueries({ queryKey: ['website-allergens', id] })
    },
  })
  const { value: v, set } = part
  const [open, setOpen] = useState(null)   // a dish's place in the list, or 'new'
  if (isLoading) return <Loading />
  if (error) return <ErrorNote error={error} />
  const dishes = v.structured_data
  return (
    <div className="space-y-4">
      <Section title="Allergens" hint="For a page of allergen information of its own. A menu made on the Menus page already shows each dish's allergens.">
        <OnOff title="Guests can see it" checked={v.show} onChange={show => set({ show })}
          hint={v.show ? 'Wherever a page has the Allergens block.' : 'The Allergens block shows nothing.'} />
        <p className="text-sm text-muted-foreground">Guests see this switch change once you publish. The PDF and the list below show as soon as you save.</p>
        <Field group label="It is">
          <Segmented value={v.info_type} options={KINDS} onChange={info_type => set({ info_type })} label="A PDF or a list" />
        </Field>
        {v.info_type === 'document' && (v.document_url ? (
          <div className="rounded-xl bg-background flex flex-wrap items-center gap-3 px-4 py-2 min-h-[64px]">
            <FileText className="w-5 h-5 text-muted-foreground shrink-0" />
            <p className="flex-1 basis-40 text-sm font-semibold">Your allergen PDF</p>
            <a href={v.document_url} target="_blank" rel="noopener noreferrer" className={btnCls('quiet')}>Open the PDF</a>
            {canManage && <Btn kind="quiet" onClick={() => set({ document_url: null })}>Take it off</Btn>}
          </div>
        ) : canManage ? (
          <div className="flex flex-wrap items-center gap-3">
            <FileUpload kind="docs" accept="application/pdf" label="Choose the PDF" onUploaded={r => set({ document_url: r.url })} />
            <p className="text-sm text-muted-foreground">Up to 25 MB.</p>
          </div>
        ) : <p className="text-sm text-muted-foreground">No PDF yet.</p>)}
        {v.info_type === 'structured' && (
          <>
            {dishes.length > 0 && (
              <div className="rounded-xl bg-background divide-y" data-testid="allergen-dishes">
                {dishes.map((row, i) => (
                  <div key={i + row.dish} className="flex items-center gap-3 px-4 py-2 min-h-[64px]">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold break-words">{row.dish}</p>
                      <p className="text-sm text-muted-foreground break-words">{containsWords(row)}{row.notes ? '. ' + row.notes : ''}</p>
                    </div>
                    {canManage && <IconBtn icon={Pencil} label={'Change ' + row.dish} onClick={() => setOpen(i)} />}
                    {canManage && <ConfirmDelete label={'Remove ' + row.dish} confirmLabel="Yes, remove it" onConfirm={() => set(x => ({ structured_data: x.structured_data.filter((_, j) => j !== i) }))} />}
                  </div>
                ))}
              </div>
            )}
            {!dishes.length && <p className="text-sm text-muted-foreground">No dishes yet.</p>}
            {canManage && <Btn onClick={() => setOpen('new')}><Plus className="w-4 h-4" /> Add a dish</Btn>}
          </>
        )}
      </Section>
      <OnPages>To show it, add the Allergens block to a page.</OnPages>
      <SavePart part={part} />
      {open !== null && (
        <DishWindow row={open === 'new' ? null : dishes[open]} onClose={() => setOpen(null)}
          onDone={row => {
            set(x => ({ structured_data: open === 'new' ? [...x.structured_data, row] : x.structured_data.map((r, j) => (j === open ? row : r)) }))
            setOpen(null)
          }} />
      )}
    </div>
  )
}
