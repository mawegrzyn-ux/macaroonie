// src/components/purchasing/items/MergeWindow.jsx
//
// Two items that are the same thing made one (POST /inventory/items/:id/merge):
// pick the other one, see all it does, then say yes twice (it can't be undone).
// What it does is the server's own dry run, never worked out here; what stands in
// the way is said instead of the button. The words are mergeSays() (itemWords.js).

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeftRight } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { Ask, Btn, ErrorNote, Modal, Note } from '@/components/kit'
import { ItemFinder } from '@/components/stock/shared'
import { Spinner } from '@/components/purchasing/items/parts'
import { itemMarks, itemSubtitle, mergeSays, nameApart } from '@/components/purchasing/itemWords'

/** Whether they may make two items one: it changes recipes, so Recipes at Manage too, unless the group has Recipes switched off (canChangeRecipes() in routes/inventory.js). */
export function useCanMerge(canEdit) {
  const api = useApi()
  const recipes = usePermission('recipes')
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 60_000 })
  return !!canEdit && !!me && (recipes.canManage || !(me.enabled_modules ?? ['recipes']).includes('recipes'))
}

/** Said in place of the button to someone who can change items but not recipes. */
export const MERGE_NEEDS = 'Making two items one changes the recipes that use them, so it needs Recipes at Manage too. Ask an owner or admin.'

/** item: the one the window was opened on; withId: the other one, when it is known already. onMerged(id, said): the item that was kept, and the words that say it worked. */
export function MergeWindow({ item, withId = null, onMerged, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: all = [] } = useQuery({ queryKey: ['inv-items'], queryFn: () => api.get('/inventory/items') })
  const [otherId, setOtherId] = useState(withId)
  const [turned, setTurned] = useState(false)
  const [asking, setAsking] = useState(false)
  const other = all.find(i => i.id === otherId) || null
  const [keep, from] = turned ? [other, item] : [item, other]
  const look = useQuery({
    queryKey: ['inv-merge', keep?.id, from?.id], enabled: !!(keep && from), staleTime: 0, gcTime: 0, refetchOnWindowFocus: false,
    queryFn: () => api.post(`/inventory/items/${keep.id}/merge`, { from_item_id: from.id, dry_run: true }),
  })
  const plan = look.data
  const run = useMutation({
    mutationFn: v => api.post(`/inventory/items/${v.keep}/merge`, { from_item_id: v.from, stamp: v.stamp }),
    onSuccess: () => { for (const k of ['inv-items', 'inv-item', 'inv-check', 'quote-history', 'order-lists', 'order-list']) qc.invalidateQueries({ queryKey: [k] }) },
    // Something moved since it was looked at: show what it would do now.
    onError: () => { setAsking(false); look.refetch() },
  })
  const pick = id => { setOtherId(id); setTurned(false); setAsking(false); run.reset() }
  const says = plan && !plan.problems.length ? mergeSays(plan) : null
  return (
    <Modal title="Make two items one" onClose={onClose} dirty={false} saving={run.isPending} testid="merge-window"
      footer={(
        <>
          {says && !asking && <Btn kind="main" onClick={() => setAsking(true)} disabled={look.isFetching} data-testid="merge-go">Make them one</Btn>}
          <Btn onClick={onClose}>{says ? 'Cancel' : 'Close'}</Btn>
        </>
      )}>
      {!other ? (
        <>
          <p className="text-sm">Which item is the same thing as <strong>{item.name}</strong>?</p>
          <ItemFinder items={all.filter(i => i.id !== item.id && !i.merged_into)} idOf={i => i.id} onPick={i => pick(i.id)} placeholder="Find the other item" scan={false}
            match={(i, s) => i.name.toLowerCase().includes(s.trim().toLowerCase()) || (i.code || '').toLowerCase() === s.trim().toLowerCase()}
            more={itemSubtitle} testid="merge-find" pickTestid="merge-pick" />
        </>
      ) : (
        <>
          <div className="rounded-xl border divide-y" data-testid="merge-pair">
            {[['Keep', keep], ['Goes into it', from]].map(([label, i]) => (
              <div key={label} className="px-4 py-3">
                <p className="text-[13px] text-muted-foreground">{label}</p>
                <p className="text-base font-semibold">{i.name}</p>
                <p className="text-[13px] text-muted-foreground">{itemSubtitle(i)}</p>
                <p className="text-[13px]" data-testid="merge-marks">{itemMarks(i)}</p>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Btn onClick={() => { setTurned(t => !t); setAsking(false); run.reset() }} disabled={run.isPending} data-testid="merge-turn"><ArrowLeftRight className="w-4 h-4" />Keep the other one</Btn>
            {!withId && <Btn kind="quiet" onClick={() => pick(null)} disabled={run.isPending}>Pick another item</Btn>}
          </div>
          {(look.isLoading || (look.isFetching && !plan)) && <Spinner />}
          <ErrorNote error={look.error} />
          {plan?.problems.length > 0 && (
            <Note tone="late" testid="merge-problems">
              <p className="font-semibold">They can&apos;t be made one yet.</p>
              <ul className="mt-1 list-disc pl-5 space-y-1">{plan.problems.map(p => <li key={p}>{p}</li>)}</ul>
            </Note>
          )}
          {says && (
            <>
              <section data-testid="merge-moves">
                <h3 className="text-base font-bold">What {plan.keep.name} gets</h3>
                <ul className="mt-1 list-disc pl-5 space-y-1 text-sm">{says.gets.map(t => <li key={t}>{t}</li>)}</ul>
              </section>
              {says.look.length > 0 && (
                <Note testid="merge-look">
                  <p className="font-semibold">Look at these first</p>
                  <ul className="mt-1 list-disc pl-5 space-y-1">{says.look.map(t => <li key={t}>{t}</li>)}</ul>
                </Note>
              )}
              {says.stock.length > 0 && (
                <section data-testid="merge-stock">
                  <h3 className="text-base font-bold">In stock</h3>
                  <ul className="mt-1 space-y-1 text-sm">{says.stock.map(t => <li key={t}>{t}</li>)}</ul>
                </section>
              )}
              <p className="text-sm text-muted-foreground">{says.stays}</p>
              {asking && (
                <Ask testid="merge-ask" title={`Make ${nameApart(from, keep)} part of ${nameApart(keep, from)}?`} text="This can't be undone."
                  yes="Yes, make them one" no="Not yet" busy={run.isPending} onNo={() => setAsking(false)}
                  onYes={() => run.mutate({ keep: plan.keep.id, from: plan.from.id, stamp: plan.stamp }, { onSuccess: r => onMerged(r.keep.id, `${r.from.name} is now part of ${r.keep.name}.`) })} />
              )}
            </>
          )}
          <ErrorNote error={run.error} />
        </>
      )}
    </Modal>
  )
}
