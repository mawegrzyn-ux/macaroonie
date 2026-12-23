// src/components/pos/KitchenDesigns.jsx
//
// Store tech > Kitchen screens > Designs (migration 355, KDS designer K2):
// how tickets look on the kitchen screens. Designs belong to the whole group
// (GET /api/pos/kds-designs, routes/kitchenDesigns.js); one is the default,
// and a screen may pick another in its own settings (ScreenModal in
// KitchenSection.jsx, K3). Each design opens in the designer
// (pages/KitchenDesigner.jsx, /pos/kitchen-designs/:id).
//
// useScreenDesigns() is the screen designs' query (['kds-designs']); the
// printed kitchen ticket designs are useKitchenDesigns() in KitchenFlow.jsx,
// a different thing.

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Copy, Loader2, Palette, Plus, Star } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Ask, Btn, Chip, ConfirmDelete, EmptyPage, ErrorNote, Field, IconBtn, Modal, btnCls, inputCls } from '@/components/kit'
import { usedOnWords } from './kitchenWords'

const NAME_MAX = 60

/** The group's kitchen screen designs: { designs, section_names, max }. */
export function useScreenDesigns() {
  const api = useApi()
  return useQuery({ queryKey: ['kds-designs'], queryFn: () => api.get('/pos/kds-designs') })
}

export { usedOnWords }

/** The window that names a new design, or a copy of `from`. */
function NameWindow({ from, onClose, onMade }) {
  const api = useApi()
  const first = from ? ('Copy of ' + from.name).slice(0, NAME_MAX) : ''
  const [name, setName] = useState(first)
  const make = useMutation({
    mutationFn: () => api.post('/pos/kds-designs', from ? { name: name.trim(), copy_from: from.id } : { name: name.trim() }),
    onSuccess: () => { onMade(); onClose() },
  })
  const ok = name.trim().length > 0
  const id = from ? 'kds-design-copy-form' : 'kds-design-new-form'
  return (
    <Modal title={from ? 'Copy ' + from.name : 'New design'} onClose={onClose} dirty={name !== first} testid={id}
      footer={<>
        <Btn kind="main" busy={make.isPending} disabled={!ok} onClick={() => make.mutate()} data-testid={id + '-make'}>{from ? 'Make the copy' : 'Make the design'}</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>}>
      <Field label="Name" hint={from ? 'It starts with the same colours and switches. No screen shows it until you pick it.' : 'It starts as the standard look. No screen shows it until you pick it or make it the default.'}>
        <input className={inputCls} value={name} maxLength={NAME_MAX} autoFocus onChange={e => setName(e.target.value)} placeholder="e.g. Grill look" aria-label="Design name" data-testid={id + '-name'}
          onKeyDown={e => { if (e.key === 'Enter' && ok && !make.isPending) make.mutate() }} />
      </Field>
      <ErrorNote error={make.error} />
    </Modal>
  )
}

function DesignRow({ design, canManage, full, onChanged, onCopy }) {
  const api = useApi()
  const [asking, setAsking] = useState(false)
  const makeDefault = useMutation({ mutationFn: () => api.put(`/pos/kds-designs/${design.id}/default`, {}), onSuccess: () => { setAsking(false); onChanged() } })
  const remove = useMutation({ mutationFn: () => api.delete(`/pos/kds-designs/${design.id}`), onSuccess: onChanged })
  return (
    <div className="px-4 py-3 space-y-2" data-testid="kds-design-row">
      <div className="flex flex-wrap items-center gap-3">
        <span className="w-12 h-12 rounded-lg bg-muted flex items-center justify-center shrink-0"><Palette className="w-5 h-5 text-muted-foreground" /></span>
        <div className="flex-1 min-w-[180px]">
          <p className="flex flex-wrap items-center gap-2">
            <span className="text-base font-semibold break-words" data-testid="kds-design-name">{design.name}</span>
            {design.is_default && <Chip tone="info" testid="kds-design-default">The default</Chip>}
          </p>
          <p className="text-sm text-muted-foreground" data-testid="kds-design-used">{usedOnWords(design.used_on)}</p>
        </div>
        <Link to={`/pos/kitchen-designs/${design.id}`} className={btnCls('plain')} data-testid="kds-design-open">{canManage ? 'Change it' : 'Look at it'} <ArrowRight className="w-4 h-4" /></Link>
        {canManage && !design.is_default && (
          <Btn aria-expanded={asking} onClick={() => { makeDefault.reset(); setAsking(true) }} data-testid="kds-design-make-default"><Star className="w-4 h-4" /> Make it the default</Btn>
        )}
        {canManage && (
          <span className="inline-flex items-center">
            <IconBtn icon={Copy} label={'Copy ' + design.name} disabled={full} onClick={onCopy} data-testid="kds-design-copy" />
            {!design.is_default && (
              <span data-testid="kds-design-delete">
                <ConfirmDelete label={'Delete ' + design.name} onConfirm={() => remove.mutate()} disabled={remove.isPending} />
              </span>
            )}
          </span>
        )}
      </div>
      {asking && (
        <Ask title={'Make ' + design.name + ' the default?'} danger={false} testid="kds-design-default-ask"
          text="Every kitchen screen that hasn't picked a design of its own changes to it at once, at every venue."
          yes="Yes, make it the default" busy={makeDefault.isPending} error={makeDefault.error} onYes={() => makeDefault.mutate()} onNo={() => setAsking(false)} />
      )}
      <ErrorNote error={remove.error} />
    </div>
  )
}

/** The Designs tab. adding / setAdding: the window that names a new one, opened from the page's header. */
export default function ScreenDesignsCard({ canManage, adding, setAdding }) {
  const qc = useQueryClient()
  const { data, isLoading, error } = useScreenDesigns()
  const [copying, setCopying] = useState(null)
  // A design change can change what every venue's screens draw.
  const changed = () => {
    qc.invalidateQueries({ queryKey: ['kds-designs'] })
    qc.invalidateQueries({ queryKey: ['pos-setup'] })
  }
  const designs = data?.designs || []
  const max = data?.max || 20
  const full = designs.length >= max
  return (
    <>
      {isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
      <ErrorNote error={error} />
      {data && !designs.length && (
        <EmptyPage icon={Palette} title="Every screen has the standard look" testid="kds-design-none"
          text="Make a design to change the colours of the tickets, what each one shows and what stands out.">
          {canManage && <Btn kind="main" onClick={() => setAdding(true)} data-testid="kds-design-new"><Plus className="w-4 h-4" /> Make a design</Btn>}
        </EmptyPage>
      )}
      {designs.length > 0 && (
        <>
          <p className="text-sm text-muted-foreground">How tickets look on the kitchen screens. Designs are shared by every venue. A screen shows the default unless its own settings pick another.</p>
          <div className="rounded-xl border divide-y">
            {designs.map(d => <DesignRow key={d.id} design={d} canManage={canManage} full={full} onChanged={changed} onCopy={() => setCopying(d)} />)}
          </div>
        </>
      )}
      {canManage && full && <p className="text-sm text-muted-foreground" data-testid="kds-design-full">That is {max} designs, the most a group can have. Delete one to make another.</p>}
      {adding && <NameWindow onClose={() => setAdding(false)} onMade={changed} />}
      {copying && <NameWindow from={copying} onClose={() => setCopying(null)} onMade={changed} />}
    </>
  )
}
