// Loyalty > Rewards: what guests can have, in the order they see it (drag),
// and the window that makes or changes one.

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronRight, Gift, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { Btn, Check, Chip, ConfirmDelete, EmptyPage, ErrorNote, Field, Modal, Note, Segmented, SortableRows, inputCls } from '@/components/kit'
import { PriceInput } from '@/components/menus/shared'
import { DishPicker } from '@/components/menus/DishPicker'
import { ImageField } from '@/components/website-builder/pages/formParts'
import { LOYALTY_CHANNELS, CHANNEL_LABELS, REWARD_KINDS, normaliseReward, rewardProblems } from '@shared/loyalty.js'
import { rewardLine } from '@shared/loyaltyWords.js'
import { WholeNumber } from './parts'

export function RewardsTab({ data, catalog, canManage, editing, onEdit }) {
  const api = useApi()
  const qc = useQueryClient()
  const label = data.programme.settings.points.label
  const refresh = () => qc.invalidateQueries({ queryKey: ['loyalty'] })
  const reorder = useMutation({ mutationFn: ids => api.patch('/loyalty/rewards/reorder', { ids }), onSettled: refresh })
  const remove = useMutation({ mutationFn: id => api.delete('/loyalty/rewards/' + id), onSuccess: refresh })
  const rewards = data.rewards
  return (
    <div className="space-y-4">
      {!rewards.length ? (
        <EmptyPage icon={Gift} title="No rewards yet" text="Give guests something to collect for: a free coffee, £5 off, 10% off.">
          {canManage && <Btn kind="main" onClick={() => onEdit('new')}><Plus className="w-4 h-4" /> Add a reward</Btn>}
        </EmptyPage>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">Guests see them in this order.{canManage ? ' Tap one to change it, drag to move it.' : ''}</p>
          <ErrorNote error={remove.error || reorder.error} />
          <SortableRows items={rewards} locked={!canManage} onReorder={ids => reorder.mutate(ids)} renderItem={r => (
            <div className="flex items-center gap-2" data-testid={'loy-reward-' + r.id}>
              {/* kit-ok: the whole row opens the reward */}
              <button type="button" onClick={() => onEdit(r)} className="flex-1 min-w-0 flex items-center gap-3 px-2 py-2 min-h-[56px] text-left rounded-lg hover:bg-muted touch-manipulation">
                {r.image_url ? <img src={r.image_url} alt="" className="w-12 h-12 rounded-lg object-cover shrink-0" /> : <span className="w-12 h-12 rounded-lg bg-muted flex items-center justify-center shrink-0"><Gift className="w-5 h-5 text-muted-foreground" /></span>}
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold">{r.name}</span>
                  <span className="block text-sm text-muted-foreground">{rewardLine(r, label)}</span>
                  {r.problems.length > 0 && <span className="block text-sm text-amber-800">{r.problems.join('. ')}.</span>}
                </span>
                <Chip tone={r.is_active ? 'done' : 'plain'}>{r.is_active ? 'On' : 'Off'}</Chip>
                <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
              </button>
              {canManage && <ConfirmDelete label={'Delete ' + r.name} disabled={remove.isPending} onConfirm={() => remove.mutate(r.id)} />}
            </div>
          )} />
        </>
      )}
      {editing && (
        <RewardWindow reward={editing === 'new' ? null : editing} catalog={catalog} label={label} canManage={canManage}
          onClose={() => onEdit(null)} onSaved={() => { onEdit(null); refresh() }} />
      )}
    </div>
  )
}

function RewardWindow({ reward, catalog, label, canManage, onClose, onSaved }) {
  const api = useApi()
  const [r, setR] = useState(() => normaliseReward(reward || { name: '', kind: 'amount_off', value: 500 }))
  const set = patch => setR(x => normaliseReward({ ...x, ...patch, name: patch.name ?? x.name }))
  const [name, setName] = useState(reward?.name || '')
  const [start] = useState(() => JSON.stringify([r, name]))
  const save = useMutation({
    mutationFn: () => {
      const body = { ...r, name: name.trim() || 'Reward' }
      return reward ? api.put('/loyalty/rewards/' + reward.id, body) : api.post('/loyalty/rewards', body)
    },
    onSuccess: onSaved,
  })
  const problems = rewardProblems(r)
  return (
    <Modal title={reward ? reward.name : 'New reward'} onClose={onClose} dirty={canManage && JSON.stringify([r, name]) !== start} footer={canManage && (
      <>
        {/* A refusal shows by the button: the form can be scrolled away from it. */}
        {save.error && <div className="w-full"><ErrorNote error={save.error} /></div>}
        <Btn kind="main" busy={save.isPending} disabled={!name.trim()} onClick={() => save.mutate()} data-testid="loy-reward-save">{reward ? 'Save changes' : 'Add the reward'}</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>
    )}>
      <ReadOnlyFieldset disabled={!canManage} className="space-y-4">
        <Field label="Name">
          <input value={name} onChange={e => setName(e.target.value.slice(0, 80))} className={inputCls} placeholder="e.g. Free coffee" data-testid="loy-reward-name" autoFocus />
        </Field>
        <Field label="What it gives" group>
          <Segmented value={r.kind} label="What it gives" options={REWARD_KINDS.map(k => ({ value: k.key, label: k.label }))} onChange={v => set({ kind: v, value: null })} />
        </Field>
        {r.kind === 'amount_off' && (
          <Field label="Money off" hint="Off the whole order, never below £0.">
            <PriceInput pence={r.value} onChange={v => set({ value: v })} className={cn(inputCls, 'w-32')} data-testid="loy-reward-amount" />
          </Field>
        )}
        {r.kind === 'percent_off' && (
          <Field label="Percent off" group>
            <div className="flex items-center gap-2"><WholeNumber value={r.value} min={1} max={100} onChange={v => set({ value: v })} aria-label="Percent off" data-testid="loy-reward-percent" /><span className="text-sm">%</span></div>
          </Field>
        )}
        {r.kind === 'free_item' && (
          <>
            <Field label="Which dishes can be free" group hint="The guest gets one of these free. A whole section covers dishes added to it later.">
              <DishPicker catalog={catalog} allowSections itemIds={r.item_ids} sectionIds={r.section_ids} title="Dishes that can be free"
                onChange={v => set(v)} />
            </Field>
            <Field label="Takes off at most (optional)" hint="Empty: the dish's own price.">
              <PriceInput pence={r.value} onChange={v => set({ value: v })} placeholder="The dish's price" className={cn(inputCls, 'w-48')} />
            </Field>
          </>
        )}
        <Check checked={r.points_cost != null} onChange={on => set({ points_cost: on ? 100 : null })} testid="loy-reward-for-points"
          label={'Guests can buy it with ' + label} hint="If not, only a full stamp card or staff can give it." />
        {r.points_cost != null && (
          <Field label={'How many ' + label + ' it costs'} group>
            <div className="flex items-center gap-2"><WholeNumber value={r.points_cost} min={1} max={10000000} onChange={v => set({ points_cost: v })} aria-label="Points price" data-testid="loy-reward-cost" /><span className="text-sm">{label}</span></div>
          </Field>
        )}
        <Field label="Where it can be used" group>
          <div className="flex flex-wrap gap-x-6">
            {LOYALTY_CHANNELS.map(c => (
              <Check key={c} checked={r.channels.includes(c)} testid={'loy-reward-ch-' + c} label={CHANNEL_LABELS[c]}
                onChange={on => set({ channels: on ? [...r.channels, c] : r.channels.filter(x => x !== c) })} />
            ))}
          </div>
        </Field>
        <Field label="Smallest order it can go on">
          <PriceInput pence={r.min_spend_pence} onChange={v => set({ min_spend_pence: v ?? 0 })} placeholder="0.00" className={cn(inputCls, 'w-32')} />
        </Field>
        <Field label="Once they have it, it lasts" group hint="Empty: until it is used.">
          <div className="flex items-center gap-2"><WholeNumber value={r.valid_days} min={1} max={3650} allowEmpty onChange={v => set({ valid_days: v })} placeholder="Always" aria-label="Days" /><span className="text-sm">days</span></div>
        </Field>
        <Field label="Description (optional)">
          <textarea value={r.description} rows={2} onChange={e => set({ description: e.target.value })} className={cn(inputCls, 'h-auto py-2')} />
        </Field>
        <Field label="Picture (optional)" group>
          <ImageField url={r.image_url} onChange={url => set({ image_url: url || null })} scope="loyalty" />
        </Field>
        <Check checked={r.is_active} onChange={v => set({ is_active: v })} label="Guests can have it now" hint="If not, it is hidden from guests, and members who hold it can't use it." />
        {problems.length > 0 && <Note>{problems.join('. ')}.</Note>}
      </ReadOnlyFieldset>
    </Modal>
  )
}
