// src/components/stock/CountReview.jsx
//
// A count that was sent in, approved or cancelled (inventory phase 4a): what
// differs from what was expected first, the biggest first (reviewParts() in
// stockWords.js), each with expected (what the ledger said was there at the
// count's moment), counted, the difference and, with Costing view, its value
// and the totals (countReview() in shared/stock.js, worked out by the API);
// then what had no figure before; what matches is behind a tap. A count that
// was sent in is approved here (Stock manage; with the group's second person
// setting, by someone who neither counted nor sent it in), put back to
// counting, or cancelled. An approved count is what stock on hand reads; it is
// replaced by counting again, never edited; its approval can be undone.
//
//   CountReview({ count, onClose, onChanged, phone, back })

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Undo2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Ask, Btn, ErrorNote, Field, Modal, Note, Section, inputCls } from '@/components/kit'
import { CountStatus, HowItWorks, LaterCountNote, StockHead, pounds, qty, signedBase, when } from '@/components/stock/shared'
import { count, countName, reviewParts, reviewSays } from '@/components/stock/stockWords'

function Row({ r, values }) {
  return (
    <div data-testid="stock-review-row" data-item={r.name} className="flex items-center gap-3 px-4 py-2.5 min-h-[56px] text-sm">
      <span className="flex-1 min-w-0">
        <span className="block font-semibold">{r.name}</span>
        <span className="block text-[13px] text-muted-foreground tabular-nums">{r.expected == null ? 'Counted ' : 'Expected ' + qty(r.expected, r.base_unit) + ', counted '}{qty(r.counted, r.base_unit)}</span>
      </span>
      {r.diff != null && (
        <span className={cn('text-right tabular-nums font-semibold', r.diff < 0 ? 'text-red-700' : r.diff > 0 ? 'text-emerald-700' : 'text-muted-foreground font-normal')}>
          {r.diff ? signedBase(r.diff, r.base_unit) : 'As expected'}
          {values && r.diff !== 0 && <span className="block text-[13px] font-normal text-foreground">{r.value == null ? 'no price yet' : pounds(r.value)}</span>}
        </span>
      )}
    </div>
  )
}

function Total({ label, value, tone }) {
  return (
    <div className="rounded-xl border bg-background px-4 py-3 flex-1 min-w-[6.5rem]">
      <p className="text-[13px] text-muted-foreground">{label}</p>
      <p className={cn('text-xl font-extrabold tabular-nums', tone)}>{value}</p>
    </div>
  )
}

export default function CountReview({ count: c, onClose, onChanged, phone = false, back = null }) {
  const api = useApi()
  const qc = useQueryClient()
  const [asking, setAsking] = useState(null)
  const [all, setAll] = useState(false)
  const act = useMutation({
    mutationFn: what => api.post(`/stock/counts/${c.id}/${what}`, {}),
    onSuccess: (out, what) => {
      setAsking(null)
      if (what === 'cancel') { onChanged?.(); onClose?.(); return }
      qc.setQueryData(['stock', 'count', c.id], out)
      onChanged?.()
    },
  })
  const { off, fresh, same } = reviewParts(c.review?.rows || [])
  const t = c.review?.totals
  const values = !!c.sees_values
  const waiting = c.status === 'submitted'
  const facts = countName(c) + ' as at ' + when(c.counted_at) + (c.submitted_by ? ', sent in by ' + c.submitted_by : '')
    + (c.approved_by ? ', approved by ' + c.approved_by + ' ' + when(c.approved_at) : '') + '.'
  const ask = what => { act.reset(); setAsking(what) }
  const failed = what => (act.variables === what ? act.error : null)
  return (
    <div className="space-y-4" data-testid="stock-count-review" data-count={c.id}>
      <StockHead says={facts}>{back}</StockHead>
      {phone && <p className="text-sm text-muted-foreground">{facts}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-lg font-extrabold flex-1 min-w-[14rem]" data-testid="stock-review-says">{reviewSays(c)}</p>
        <CountStatus status={c.status} />
      </div>
      <LaterCountNote later={c.later_count} />
      {act.data?.period_note && act.variables === 'approve' && <Note tone="info" testid="stock-count-period-note">{act.data.period_note}</Note>}
      {values && t && off.length > 0 && (
        <div className="flex flex-wrap gap-2" data-testid="stock-review-totals">
          <Total label="Missing" value={pounds(Math.abs(t.loss))} tone={t.loss < 0 && 'text-red-700'} />
          <Total label="Found" value={pounds(t.gain)} tone={t.gain > 0 && 'text-emerald-700'} />
          <Total label="All together" value={pounds(t.net)} tone={t.net < 0 && 'text-red-700'} />
          {t.unvalued > 0 && <p className="basis-full text-[13px] text-muted-foreground">{count(t.unvalued, 'item')} that {t.unvalued === 1 ? 'differs has' : 'differ have'} no price yet, so {t.unvalued === 1 ? 'it isn\'t' : 'they aren\'t'} in these.</p>}
        </div>
      )}

      {waiting && (
        <div className="space-y-3">
          {c.approve_problem && <Note testid="stock-approve-problem">{c.approve_problem}</Note>}
          {asking === 'approve' ? (
            <Ask testid="stock-count-approve" danger={false} title="Approve this count?" text="On hand becomes what was counted, from the moment of the count." yes="Yes, approve it" no="Not yet"
              busy={act.isPending} error={failed('approve')} onYes={() => act.mutate('approve')} onNo={() => setAsking(null)} />
          ) : asking === 'cancel' ? (
            <Ask testid="stock-count-cancel" title="Cancel this count?" text="Everything counted in it is dropped. On hand stays as it is." yes="Yes, cancel it" no="Keep it"
              busy={act.isPending} error={failed('cancel')} onYes={() => act.mutate('cancel')} onNo={() => setAsking(null)} />
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {c.can_approve && <Btn kind="main" onClick={() => ask('approve')} data-testid="stock-count-approve"><CheckCircle2 className="w-4 h-4" />Approve the count</Btn>}
              {/* Putting it back and cancelling a count that was sent in are Stock manage: the API refuses otherwise. */}
              {c.can_manage && <Btn busy={act.isPending} onClick={() => act.mutate('reopen')} data-testid="stock-count-reopen"><Undo2 className="w-4 h-4" />Back to counting</Btn>}
              {c.can_manage && <Btn kind="quiet" onClick={() => ask('cancel')} data-testid="stock-count-cancel">Cancel this count</Btn>}
            </div>
          )}
          <ErrorNote error={failed('reopen')} />
        </div>
      )}

      {c.status !== 'cancelled' && (
        <div className="space-y-4" data-testid="stock-review-rows">
          {off.length > 0 && <Section title="What differs" bodyClass="p-0"><div className="divide-y">{off.map(r => <Row key={r.item_id} r={r} values={values} />)}</div></Section>}
          {fresh.length > 0 && <Section title="Counted for the first time" bodyClass="p-0"><div className="divide-y">{fresh.map(r => <Row key={r.item_id} r={r} values={values} />)}</div></Section>}
          {same.length > 0 && (all
            ? <Section title="As expected" bodyClass="p-0"><div className="divide-y">{same.map(r => <Row key={r.item_id} r={r} values={values} />)}</div></Section>
            : <Btn onClick={() => setAll(true)} data-testid="stock-review-same">Show the {count(same.length, 'item')} that {same.length === 1 ? 'matches' : 'match'}</Btn>)}
        </div>
      )}
      {c.status !== 'cancelled' && (
        <HowItWorks label="Why a count differs">
          <p>Expected is what was there at the last count, with everything that came in and went out since. It takes off what sales used by their recipes: each day&apos;s sales at its last sale, as far as usage from sales has worked them out.</p>
          <p>A shortage is most often waste nobody logged, a recipe that uses more than it says, a dish sold with no recipe, or a delivery booked in wrong.</p>
        </HowItWorks>
      )}
      {c.status === 'approved' && <UndoApproval c={c} onDone={() => onChanged?.()} />}
    </div>
  )
}

/**
 * Undo an approved count's approval (wave 6, inventory.count-undo): Stock manage, with why. The count
 * waits for approval again and on hand goes back to what it was without it.
 */
function UndoApproval({ c, onDone }) {
  const api = useApi()
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const undo = useMutation({
    mutationFn: () => api.post(`/stock/counts/${c.id}/undo-approval`, { note: note.trim() }),
    onSuccess: () => { setOpen(false); setNote(''); qc.invalidateQueries({ queryKey: ['stock'] }); onDone?.() },
  })
  if (!c.approval_undos?.length && !c.can_undo_approval) return null
  return (
    <div className="space-y-2" data-testid="stock-count-undo">
      {(c.approval_undos || []).map((u, n) => (
        <p key={n} className="text-sm text-muted-foreground">Approval undone {when(u.at)}{u.by ? ' by ' + u.by : ''}: {u.note}</p>
      ))}
      {c.can_undo_approval && <Btn kind="quiet" className="-ml-3" onClick={() => { undo.reset(); setOpen(true) }} data-testid="stock-count-undo-open"><Undo2 className="w-4 h-4" />Undo the approval</Btn>}
      {open && (
        <Modal title="Undo the approval?" onClose={() => setOpen(false)} dirty={!!note.trim()}
          footer={<>
            <Btn kind="danger" busy={undo.isPending} disabled={!note.trim()} onClick={() => undo.mutate()} data-testid="stock-count-undo-yes">Yes, undo the approval</Btn>
            <Btn onClick={() => setOpen(false)}>Keep it approved</Btn>
          </>}>
          <p className="text-sm">The count goes back to waiting for approval, and on hand goes back to what it was without it.</p>
          <Field label="Why">
            <input value={note} onChange={e => setNote(e.target.value)} maxLength={500} placeholder="e.g. The walk-in wasn't counted" className={inputCls} data-testid="stock-count-undo-note" />
          </Field>
          <ErrorNote error={undo.error} />
        </Modal>
      )}
    </div>
  )
}
