// src/components/vouchers/DesignsTab.jsx
//
// The Gift vouchers page's Designs tab (gift vouchers step V1): what the
// group sells, in the order buyers see them (drag, PUT
// /api/vouchers/designs/order), each with its kind, status, what it sells
// for and what stops it going on sale. New money or item voucher makes a
// draft and opens it (components/vouchers/DesignEditor.jsx).

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Ticket, Gift, ChevronRight, Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { SortableRows, ErrorNote } from '@/components/staff/shared'
import { DESIGN_STATUS_WORDS, KIND_WORDS } from '@shared/vouchers.js'
import { Card, StatusChip, btn, pounds } from './parts'

const STATUS_TONE = { draft: 'muted', on_sale: 'green', retired: 'amber' }

/** What a design sells for, in a line: "£25, £50 or £10 to £200", "Afternoon tea for two, £45". */
export function priceLine(d) {
  const p = d.product
  if (d.kind === 'item') {
    const what = p.item?.label || 'Item voucher'
    return p.amounts.length ? what + ', ' + pounds(p.amounts[0]) : what
  }
  const parts = []
  if (p.amounts.length) parts.push(p.amounts.map(pounds).join(', '))
  if (p.open) parts.push(pounds(p.open.min) + ' to ' + pounds(p.open.max))
  return parts.length ? parts.join(' or ') : 'No amounts yet'
}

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

  return (
    <Card title="Designs" icon={Ticket} testId="vch-designs"
      actions={canManage && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn} onClick={() => make.mutate('money')} disabled={make.isPending} data-testid="vch-new-money">
            {make.isPending && make.variables === 'money' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />} New money voucher
          </button>
          <button type="button" className={btn} onClick={() => make.mutate('item')} disabled={make.isPending} data-testid="vch-new-item">
            {make.isPending && make.variables === 'item' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Gift className="w-4 h-4" />} New item voucher
          </button>
        </div>
      )}>
      <p className="text-sm text-muted-foreground">
        A design is what you sell: a <strong>money</strong> voucher (a value, spent over several visits) or an{' '}
        <strong>item</strong> voucher (a set dish or experience, used once).
        {canManage ? ' Drag them into the order buyers see them in.' : ''}
      </p>
      <ErrorNote error={make.error || reorder.error} />
      {!designs.length ? (
        <p className="text-sm text-muted-foreground py-6 text-center" data-testid="vch-designs-empty">No designs yet.</p>
      ) : (
        <SortableRows items={designs} locked={!canManage} onReorder={ids => reorder.mutate(ids)} renderItem={d => (
          <button type="button" onClick={() => onOpen(d.id)} data-testid={'vch-design-' + d.id}
            className="w-full min-h-[56px] flex items-center gap-3 text-left rounded-lg px-2 py-2 hover:bg-muted/60 touch-manipulation">
            <span className="flex-1 min-w-0">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-sm truncate max-w-full">{d.name}</span>
                <StatusChip tone="blue">{KIND_WORDS[d.kind]}</StatusChip>
                <StatusChip tone={STATUS_TONE[d.status]} testId={'vch-design-status-' + d.id}>{DESIGN_STATUS_WORDS[d.status]}</StatusChip>
                {d.vouchers > 0 && <StatusChip>{d.vouchers + (d.vouchers === 1 ? ' voucher' : ' vouchers')}</StatusChip>}
              </span>
              <span className="block text-xs text-muted-foreground mt-0.5 truncate">{priceLine(d)}</span>
              {d.status === 'draft' && d.problems.length > 0 && (
                <span className="block text-xs text-amber-800 mt-0.5">Not ready to sell: {d.problems[0]}{d.problems.length > 1 ? ' (and ' + (d.problems.length - 1) + ' more)' : ''}</span>
              )}
            </span>
            <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
          </button>
        )} />
      )}
    </Card>
  )
}
