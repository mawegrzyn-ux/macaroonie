// src/components/pos/KitchenDesigns.jsx
//
// Store tech > Kitchen screens > Screen designs (migration 355, KDS designer
// K2): how tickets look on the kitchen screens. Designs belong to the whole
// group (GET /api/pos/kds-designs, routes/kitchenDesigns.js); one is the
// default, and a screen may pick another in its own settings (ScreenModal in
// KitchenSection.jsx, K3). Each design opens in the designer
// (pages/KitchenDesigner.jsx, /pos/kitchen-designs/:id).
//
// useScreenDesigns() is the screen designs' query (['kds-designs']); the
// printed kitchen ticket designs are useKitchenDesigns() in KitchenFlow.jsx,
// a different thing.
//
// Inside Store tech a View user's page is a disabled fieldset: Open is a
// link, so it still works; the buttons that change designs are Manage's only.

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Loader2, Star, Copy, Trash2, ArrowRight, Palette } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Section, ErrorNote, inputCls } from './shared'

const NAME_MAX = 60

/** The group's kitchen screen designs: { designs, section_names, max }. */
export function useScreenDesigns() {
  const api = useApi()
  return useQuery({ queryKey: ['kds-designs'], queryFn: () => api.get('/pos/kds-designs') })
}

const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many)

/** "Used on 3 screens at 2 venues" (used_on of a design), or that none uses it. */
export function usedOnWords(used) {
  const n = used?.screens?.length || 0
  if (!n) return 'Not on any kitchen screen yet'
  return 'Used on ' + plural(n, 'screen', 'screens') + ' at ' + plural(used.venues || 1, 'venue', 'venues')
}

const btn = 'inline-flex items-center justify-center gap-2 min-h-[48px] px-4 rounded-lg text-sm font-medium touch-manipulation shrink-0 disabled:opacity-50'
const plain = btn + ' border bg-background hover:bg-muted'
const primary = btn + ' bg-primary text-primary-foreground hover:bg-primary/90'

/** A name typed inline, with its own Make button (a new design, or a copy). */
function NameForm({ start = '', label, busy, onMake, onCancel, testId }) {
  const [name, setName] = useState(start)
  const ok = name.trim().length > 0
  return (
    <form className="flex flex-wrap items-center gap-2" data-testid={testId}
      onSubmit={e => { e.preventDefault(); if (ok && !busy) onMake(name.trim()) }}>
      <input className={cn(inputCls, 'flex-1 min-w-[200px] h-12')} value={name} maxLength={NAME_MAX} autoFocus
        onChange={e => setName(e.target.value)} placeholder="e.g. Grill look" aria-label="Design name" data-testid={testId + '-name'} />
      <button type="submit" className={primary} disabled={!ok || busy} data-testid={testId + '-make'}>
        {busy && <Loader2 className="w-4 h-4 animate-spin" />} {label}
      </button>
      <button type="button" className={plain} onClick={onCancel}>Cancel</button>
    </form>
  )
}

function DesignRow({ design, canManage, onChanged }) {
  const api = useApi()
  const [asking, setAsking] = useState(null) // 'copy' | 'delete'
  const makeDefault = useMutation({ mutationFn: () => api.put(`/pos/kds-designs/${design.id}/default`, {}), onSuccess: onChanged })
  const copy = useMutation({
    mutationFn: name => api.post('/pos/kds-designs', { name, copy_from: design.id }),
    onSuccess: () => { setAsking(null); onChanged() },
  })
  const remove = useMutation({ mutationFn: () => api.delete(`/pos/kds-designs/${design.id}`), onSuccess: onChanged })
  const error = makeDefault.error || copy.error || remove.error
  return (
    <div className="px-3 py-3 space-y-2" data-testid="kds-design-row">
      <div className="flex flex-wrap items-center gap-3">
        <span className="w-12 h-12 rounded-lg bg-muted flex items-center justify-center shrink-0"><Palette className="w-5 h-5 text-muted-foreground" /></span>
        <div className="flex-1 min-w-[180px]">
          <p className="text-sm font-semibold flex flex-wrap items-center gap-2">
            <span data-testid="kds-design-name">{design.name}</span>
            {design.is_default && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary" data-testid="kds-design-default">
                <Star className="w-3 h-3" /> Default
              </span>
            )}
          </p>
          <p className="text-xs text-muted-foreground" data-testid="kds-design-used">{usedOnWords(design.used_on)}</p>
        </div>
        <Link to={`/pos/kitchen-designs/${design.id}`} className={plain} data-testid="kds-design-open">
          Open <ArrowRight className="w-4 h-4" />
        </Link>
        {canManage && !design.is_default && (
          <button type="button" className={plain} disabled={makeDefault.isPending} onClick={() => makeDefault.mutate()} data-testid="kds-design-make-default">
            {makeDefault.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Star className="w-4 h-4" />} Make default
          </button>
        )}
        {canManage && (
          <button type="button" className={plain} onClick={() => setAsking(asking === 'copy' ? null : 'copy')} data-testid="kds-design-copy">
            <Copy className="w-4 h-4" /> Copy
          </button>
        )}
        {canManage && !design.is_default && (
          <button type="button" className={plain} onClick={() => { remove.reset(); setAsking(asking === 'delete' ? null : 'delete') }} data-testid="kds-design-delete">
            <Trash2 className="w-4 h-4" /> Delete
          </button>
        )}
      </div>
      {asking === 'copy' && (
        <NameForm start={('Copy of ' + design.name).slice(0, NAME_MAX)} label="Make the copy" busy={copy.isPending}
          onMake={name => copy.mutate(name)} onCancel={() => { copy.reset(); setAsking(null) }} testId="kds-design-copy-form" />
      )}
      {asking === 'delete' && (
        <div className="flex flex-wrap items-center gap-2" data-testid="kds-design-delete-confirm">
          <span className="text-sm font-medium">Delete {design.name}? Are you sure?</span>
          <button type="button" className={btn + ' bg-destructive text-destructive-foreground'} disabled={remove.isPending}
            onClick={() => remove.mutate()} data-testid="kds-design-delete-yes">
            {remove.isPending && <Loader2 className="w-4 h-4 animate-spin" />} Yes, delete
          </button>
          <button type="button" className={plain} onClick={() => { remove.reset(); setAsking(null) }}>No</button>
        </div>
      )}
      <ErrorNote error={error} />
    </div>
  )
}

export default function ScreenDesignsCard({ canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data, isLoading, error } = useScreenDesigns()
  const [adding, setAdding] = useState(false)
  // A design change can change what every venue's screens draw.
  const changed = () => {
    qc.invalidateQueries({ queryKey: ['kds-designs'] })
    qc.invalidateQueries({ queryKey: ['pos-setup'] })
  }
  const make = useMutation({
    mutationFn: name => api.post('/pos/kds-designs', { name }),
    onSuccess: () => { setAdding(false); changed() },
  })
  const designs = data?.designs || []
  const max = data?.max || 20
  const full = designs.length >= max
  return (
    <Section title="Screen designs"
      hint="How tickets look on kitchen screens. Designs belong to the whole group. A screen shows the default unless its own settings pick another."
      actions={canManage && !adding ? (
        <button type="button" className={primary} disabled={full || isLoading} onClick={() => { make.reset(); setAdding(true) }} data-testid="kds-design-new">
          <Plus className="w-4 h-4" /> New design
        </button>
      ) : null}>
      {canManage && full && <p className="text-xs text-muted-foreground" data-testid="kds-design-full">{max} designs, the most a group can have.</p>}
      {adding && (
        <>
          <NameForm label="Make" busy={make.isPending} onMake={name => make.mutate(name)} onCancel={() => { make.reset(); setAdding(false) }} testId="kds-design-new-form" />
          <ErrorNote error={make.error} />
        </>
      )}
      {isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />}
      <ErrorNote error={error} />
      {!isLoading && !designs.length && (
        <p className="text-sm text-muted-foreground" data-testid="kds-design-none">
          No designs yet: every kitchen screen shows the standard look.{canManage ? ' Make one to change the colours, what each ticket shows and what stands out.' : ''}
        </p>
      )}
      {designs.length > 0 && (
        <div className="rounded-xl border divide-y">
          {designs.map(d => <DesignRow key={d.id} design={d} canManage={canManage} onChanged={changed} />)}
        </div>
      )}
    </Section>
  )
}
