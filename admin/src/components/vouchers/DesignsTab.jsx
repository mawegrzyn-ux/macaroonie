// src/components/vouchers/DesignsTab.jsx
//
// The Gift vouchers page's Designs tab (gift vouchers step V1): what the
// group sells, in the order buyers see them (drag, PUT
// /api/vouchers/designs/order), each with its kind, status, what it sells
// for and what stops it going on sale. New money or item voucher makes a
// draft and opens it (components/vouchers/DesignEditor.jsx).

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Gift, Ticket } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Btn, Chip, EmptyPage, ErrorNote, SortableRows } from '@/components/kit'
import { DESIGN_STATUS_WORDS, KIND_WORDS } from '@shared/vouchers.js'
import { RowArrow } from './parts'
import { plural, priceLine } from './voucherWords'

const STATUS_TONE = { draft: 'plain', on_sale: 'done', retired: 'due' }

export default function DesignsTab({ designs, canManage, onOpen }) {
  const api = useApi()
  const qc = useQueryClient()
  const make = useMutation({
    mutationFn: kind => api.post('/vouchers/designs', kind === 'item'
      ? { name: 'Item voucher', kind: 'item' }
      : { name: 'Gift voucher', kind: 'money' }),
    onSuccess: row => {
      qc.invalidateQueries({ queryKey: ['vouchers', 'designs'] })
      onOpen(row.id)
    },
  })
  const reorder = useMutation({
    mutationFn: ids => api.put('/vouchers/designs/order', { ids }),
    onSuccess: rows => qc.setQueryData(['vouchers', 'designs'], rows),
    onError: () => qc.invalidateQueries({ queryKey: ['vouchers', 'designs'] }),
  })
  const makers = canManage && (
    <>
      <Btn kind="main" busy={make.isPending && make.variables === 'money'} onClick={() => make.mutate('money')} disabled={make.isPending} data-testid="vch-new-money"><Plus className="w-4 h-4" /> New money voucher</Btn>
      <Btn busy={make.isPending && make.variables === 'item'} onClick={() => make.mutate('item')} disabled={make.isPending} data-testid="vch-new-item"><Gift className="w-4 h-4" /> New item voucher</Btn>
    </>
  )

  return (
    <div className="space-y-4" data-testid="vch-designs">
      {!designs.length ? (
        <EmptyPage icon={Ticket} title="Nothing to sell yet" testid="vch-designs-empty"
          text="A design is a voucher you sell. A money voucher has a value, spent over several visits. An item voucher is for a set dish or experience, used once.">
          {makers}
        </EmptyPage>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-muted-foreground flex-1 min-w-[18rem]">
              What you sell: a <strong>money</strong> voucher has a value, spent over several visits. An <strong>item</strong> voucher is for
              a set dish or experience, used once.{canManage ? ' Drag them into the order buyers see.' : ''}
            </p>
            {makers}
          </div>
          <ErrorNote error={reorder.error} />
          <SortableRows items={designs} locked={!canManage} onReorder={ids => reorder.mutate(ids)} renderItem={d => (
            // kit-ok: the whole row opens the design
            <button type="button" onClick={() => onOpen(d.id)} data-testid={'vch-design-' + d.id}
              className="w-full min-h-[64px] flex items-center gap-3 text-left rounded-lg px-2 py-2 hover:bg-muted touch-manipulation">
              <span className="flex-1 min-w-0">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-sm break-words">{d.name}</span>
                  <Chip tone={STATUS_TONE[d.status]} testid={'vch-design-status-' + d.id}>{DESIGN_STATUS_WORDS[d.status]}</Chip>
                </span>
                <span className="block text-sm text-muted-foreground">{KIND_WORDS[d.kind]} voucher, {priceLine(d)}</span>
                {d.status === 'draft' && d.problems.length > 0 && (
                  <span className="block text-sm text-amber-800">Not ready to sell: {d.problems[0]}{d.problems.length > 1 ? ' (and ' + (d.problems.length - 1) + ' more)' : ''}</span>
                )}
              </span>
              {d.vouchers > 0 && <span className="text-sm text-muted-foreground shrink-0">{plural(d.vouchers, 'voucher')} made</span>}
              <RowArrow />
            </button>
          )} />
        </>
      )}
      <ErrorNote error={make.error} />
    </div>
  )
}
