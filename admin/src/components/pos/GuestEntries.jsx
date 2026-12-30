// What a guest entered for a check on a customer display (docs/CUSTOMER_DISPLAY.md 5):
// their signature, their answers, and that they asked for the receipt by email. Shown
// with the check in Till reports; whoever manages those can delete a signature sooner
// than its 90 days.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { SIGNATURE, signaturePath } from '@shared/customerDisplay.js'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { ConfirmDelete, ErrorNote, Section } from '@/components/kit'

const at = t => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const WHAT = { signature: 'Signature', receipt: 'Asked for the receipt by email', answer: 'Answer', newsletter: 'Joined the newsletter' }

export function GuestEntries({ checkId }) {
  const api = useApi()
  const qc = useQueryClient()
  const { canManage } = usePermission('pos_reports')
  const key = ['display-entries', checkId]
  const { data, error } = useQuery({ queryKey: key, queryFn: () => api.get(`/customer-displays/checks/${checkId}/entries`) })
  const remove = useMutation({ mutationFn: id => api.delete('/customer-displays/entries/' + id), onSettled: () => qc.invalidateQueries({ queryKey: key }) })
  const entries = data?.entries || []
  if (!entries.length && !error) return null
  return (
    <Section title="From the customer display" testid="guest-entries">
      <ErrorNote error={error || remove.error} />
      <ul className="divide-y">
        {entries.map(e => (
          <li key={e.id} className="py-3 flex flex-wrap items-center gap-3" data-testid="guest-entry" data-kind={e.kind}>
            <div className="flex-1 min-w-[14rem]">
              <p className="text-sm font-medium">{e.kind === 'answer' ? e.value.question + ' ' + e.value.answer : WHAT[e.kind]}</p>
              <p className="text-sm text-muted-foreground">{at(e.created_at)}{e.display_name ? ', on ' + e.display_name : ''}</p>
              {e.kind === 'signature' && (
                <svg viewBox={`0 0 ${SIGNATURE.w} ${SIGNATURE.h}`} role="img" aria-label="The signature" className="own-look mt-2 w-full max-w-md rounded-lg border bg-white">
                  <path d={signaturePath(e.value)} fill="none" stroke="#111827" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </div>
            {canManage && <ConfirmDelete label={'Delete: ' + WHAT[e.kind]} confirmLabel="Yes, delete" message="It can't be brought back." onConfirm={() => remove.mutate(e.id)} disabled={remove.isPending} />}
          </li>
        ))}
      </ul>
      {entries.some(e => e.kind === 'signature') && <p className="text-sm text-muted-foreground">Signatures are deleted by themselves after 90 days. This isn&apos;t a signature for a card payment.</p>}
    </Section>
  )
}
