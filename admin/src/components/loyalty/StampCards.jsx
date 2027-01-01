// Loyalty > Stamp cards: buy nine coffees, the tenth is free. The cards, and
// the window that makes or changes one.

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronRight, Plus, Stamp } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { Btn, Check, Chip, ConfirmDelete, EmptyPage, ErrorNote, Field, Modal, Note, Pick, Segmented, inputCls } from '@/components/kit'
import { PriceInput } from '@/components/menus/shared'
import { DishPicker } from '@/components/menus/DishPicker'
import { STAMP_PER, normaliseStampCard, stampCardProblems } from '@shared/loyalty.js'
import { stampCardLine } from '@shared/loyaltyWords.js'
import { WholeNumber } from './parts'

export function StampCardsTab({ data, catalog, canManage, editing, onEdit, onSettings }) {
  const api = useApi()
  const qc = useQueryClient()
  const refresh = () => qc.invalidateQueries({ queryKey: ['loyalty'] })
  const remove = useMutation({ mutationFn: id => api.delete('/loyalty/stamp-cards/' + id), onSuccess: refresh })
  const rewardName = id => data.rewards.find(r => r.id === id)?.name
  const cards = data.stamp_cards
  return (
    <div className="space-y-4">
      {!data.programme.settings.features.stamps && (
        <Note className="flex flex-wrap items-center gap-3">
          <span className="flex-1 min-w-[14rem]">Stamp cards are switched off, so guests don&apos;t collect stamps.</span>
          <Btn onClick={onSettings}>Open Settings</Btn>
        </Note>
      )}
      {!cards.length ? (
        <EmptyPage icon={Stamp} title="No stamp cards yet" text="Buy nine coffees, the tenth is free: a card fills, gives its reward and starts again.">
          {canManage && <Btn kind="main" onClick={() => onEdit('new')}><Plus className="w-4 h-4" /> Add a stamp card</Btn>}
        </EmptyPage>
      ) : (
        <>
          <ErrorNote error={remove.error} />
          <div className="rounded-xl border bg-background divide-y overflow-hidden">
            {cards.map(c => (
              <div key={c.id} className="flex items-center gap-2 px-2 py-1" data-testid={'loy-card-' + c.id}>
                {/* kit-ok: the whole row opens the card */}
                <button type="button" onClick={() => onEdit(c)} className="flex-1 min-w-0 flex items-center gap-3 px-2 py-2 min-h-[56px] text-left rounded-lg hover:bg-muted touch-manipulation">
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold">{c.name}</span>
                    <span className="block text-sm text-muted-foreground">{stampCardLine(c, rewardName(c.reward_id))}</span>
                    {c.problems.length > 0 && <span className="block text-sm text-amber-800">{c.problems.join('. ')}.</span>}
                  </span>
                  <Chip tone={c.is_active ? 'done' : 'plain'}>{c.is_active ? 'On' : 'Off'}</Chip>
                  <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                </button>
                {canManage && <ConfirmDelete label={'Delete ' + c.name} disabled={remove.isPending} message="The stamps guests have on it go too."  onConfirm={() => remove.mutate(c.id)} />}
              </div>
            ))}
          </div>
        </>
      )}
      {editing && (
        <StampCardWindow card={editing === 'new' ? null : editing} catalog={catalog} rewards={data.rewards} canManage={canManage}
          onClose={() => onEdit(null)} onSaved={() => { onEdit(null); refresh() }} />
      )}
    </div>
  )
}

function StampCardWindow({ card, catalog, rewards, canManage, onClose, onSaved }) {
  const api = useApi()
  const [c, setC] = useState(() => normaliseStampCard(card || { stamps_needed: 8 }))
  const [name, setName] = useState(card?.name || '')
  const [start] = useState(() => JSON.stringify([c, name]))
  const set = patch => setC(x => normaliseStampCard({ ...x, ...patch }))
  const setEarn = patch => set({ earn: { ...c.earn, ...patch } })
  const save = useMutation({
    mutationFn: () => {
      const body = { ...c, name: name.trim() || 'Stamp card' }
      return card ? api.put('/loyalty/stamp-cards/' + card.id, body) : api.post('/loyalty/stamp-cards', body)
    },
    onSuccess: onSaved,
  })
  const problems = stampCardProblems(c)
  return (
    <Modal title={card ? card.name : 'New stamp card'} onClose={onClose} dirty={canManage && JSON.stringify([c, name]) !== start} footer={canManage && (
      <>
        {/* A refusal shows by the button: the form can be scrolled away from it. */}
        {save.error && <div className="w-full"><ErrorNote error={save.error} /></div>}
        <Btn kind="main" busy={save.isPending} disabled={!name.trim()} onClick={() => save.mutate()} data-testid="loy-card-save">{card ? 'Save changes' : 'Add the stamp card'}</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>
    )}>
      <ReadOnlyFieldset disabled={!canManage} className="space-y-4">
        <Field label="Name"><input value={name} onChange={e => setName(e.target.value.slice(0, 80))} className={inputCls} placeholder="e.g. Coffee card" data-testid="loy-card-name" autoFocus /></Field>
        <Field label="Description (optional)"><input value={c.description} onChange={e => set({ description: e.target.value })} className={inputCls} placeholder="e.g. Buy 9 coffees, the 10th is on us" /></Field>
        <Field label="Stamps to fill it">
          <WholeNumber value={c.stamps_needed} min={2} max={50} onChange={v => set({ stamps_needed: v })} aria-label="Stamps to fill it" data-testid="loy-card-needed" />
        </Field>
        <Field label="A full card gives">
          <Pick label="A full card gives" value={c.reward_id || ''} onChange={v => set({ reward_id: v || null })} className="w-full" data-testid="loy-card-reward"
            options={[{ value: '', label: 'Pick a reward' }, ...rewards.map(r => ({ value: r.id, label: r.name + (r.is_active ? '' : ' (off)') }))]} />
        </Field>
        <Field label="Stamps come from" group>
          <Segmented value={c.earn.per} label="Stamps come from" options={STAMP_PER.map(p => ({ value: p.key, label: p.label }))} onChange={v => setEarn({ per: v })} />
        </Field>
        {c.earn.per === 'item' && (
          <Field label="Dishes that earn a stamp" group hint="One stamp for each one bought. Meal deals count their parts.">
            <DishPicker catalog={catalog} allowSections itemIds={c.earn.item_ids} sectionIds={c.earn.section_ids} title="Dishes that earn a stamp"
              onChange={v => setEarn(v)} />
          </Field>
        )}
        <Field label="Smallest spend that earns">
          <PriceInput pence={c.earn.min_spend_pence} onChange={v => setEarn({ min_spend_pence: v ?? 0 })} placeholder="0.00" className={cn(inputCls, 'w-32')} />
        </Field>
        <Field label="Most stamps from one order" hint="Empty: no limit.">
          <WholeNumber value={c.earn.max_per_sale} min={1} max={50} allowEmpty onChange={v => setEarn({ max_per_sale: v })} placeholder="No limit" aria-label="Most stamps from one order" />
        </Field>
        <Check checked={c.is_active} onChange={v => set({ is_active: v })} label="Guests collect stamps on it now" hint="If not, there are no new stamps. Stamps already collected are kept." />
        {problems.length > 0 && <Note>{problems.join('. ')}.</Note>}
      </ReadOnlyFieldset>
    </Modal>
  )
}
