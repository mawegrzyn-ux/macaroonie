// The group's practice location on the Venues page (docs/PRACTICE_LOCATION.md):
// made by an owner or admin as a copy of a real one, brought up to date, taken away.

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw, Trash2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePracticePlace } from '@/components/layout/venue'
import { Ask, Btn, Chip, ErrorNote, Field, Note, Pick } from '@/components/kit'

const many = (n, one) => (n === 1 ? '1 ' + one : n + ' ' + one + 's')

export function PracticePlace({ tenantId }) {
  const api = useApi()
  const qc = useQueryClient()
  const place = usePracticePlace()
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 120_000 })
  const [from, setFrom] = useState('')
  const [asking, setAsking] = useState(null)
  const fresh = () => { qc.invalidateQueries({ queryKey: ['practice-location'] }); setAsking(null) }
  const copy = useMutation({ mutationFn: () => api.post('/practice-location', place.practice ? {} : { copy: from || place.venues[0]?.id }), onSuccess: fresh, onError: () => setAsking(null) })
  const remove = useMutation({
    mutationFn: () => api.delete('/practice-location'),
    onSuccess: () => { copy.reset(); if (place.here) place.go(place.venues[0]?.id, tenantId); else fresh() },
    onError: () => setAsking(null),
  })
  const mine = place.practice
  const may = (!!me?.is_platform_admin || ['owner', 'admin'].includes(me?.role)) && !me?.venues_limited
  if (!place.ready || (!mine && (!may || !place.venues.length))) return null
  const done = copy.data
  return (
    <section className="rounded-xl border bg-background px-4 py-4 space-y-4" data-testid="practice-place">
      <div>
        <h2 className="text-lg font-extrabold flex flex-wrap items-center gap-2">{mine ? mine.name : 'Practice location'}{mine && <Chip tone="info">Practice</Chip>}</h2>
        <p className="text-sm text-muted-foreground">
          {mine
            ? 'A copy of ' + (mine.copied || 'a location that has gone') + (mine.copied_at ? ', brought up to date on ' + new Date(mine.copied_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '') + '. Nothing sold or counted there is in your real figures, and no email, print or real card payment leaves it.'
            : 'A copy of one of your venues to train staff and try things out in, with its tills, kiosks, kitchen and floor plan. Nothing sold there is in your real figures, and your real venue isn\'t changed.'}
        </p>
      </div>
      <Note>It uses your real menus. A price or a dish you change there changes at every venue.</Note>
      <ErrorNote error={copy.error || remove.error} />
      {done && (
        <Note tone="done" testid="practice-done">
          <p className="font-semibold">{done.made ? 'Made' : 'Brought up to date'} from {done.copied}: {[done.devices && many(done.devices, 'device'), done.tables && many(done.tables, 'table'), done.plan && 'its floor plan'].filter(Boolean).join(', ') || 'its settings'}.</p>
          {!done.plan && <p className="mt-1">{done.copied} has no floor plan saved. Open Live restaurant at the practice location to make one.</p>}
          {done.staff && <p className="mt-1">Sign in to its tills as <strong>{done.staff.name}</strong> with PIN <strong className="tabular-nums">{done.staff.pin}</strong>. Note it now: it isn&apos;t shown again.</p>}
        </Note>
      )}
      {asking === 'copy' && <Ask danger={false} title={'Bring ' + mine?.name + ' up to date?'} text={'Its tills, kitchen, tables and floor plan are put back to what ' + (mine?.copied || 'the real one') + ' has now. What was sold there stays.'} yes="Yes, bring it up to date"
        busy={copy.isPending} onYes={() => copy.mutate()} onNo={() => setAsking(null)} testid="practice-ask-copy" />}
      {asking === 'remove' && <Ask title={'Remove ' + mine?.name + '?'} text="Everything sold, booked and counted there goes with it, and its devices stop working. Your real venues stay as they are." yes="Yes, remove it"
        busy={remove.isPending} onYes={() => remove.mutate()} onNo={() => setAsking(null)} testid="practice-ask-remove" />}
      <div className="flex flex-wrap items-end gap-3">
        {!mine && place.venues.length > 1 && (
          <Field label="Copy which venue"><Pick value={from || place.venues[0].id} onChange={setFrom} data-testid="practice-from" options={place.venues.map(v => ({ value: v.id, label: v.name }))} /></Field>
        )}
        {!mine && <Btn busy={copy.isPending} onClick={() => copy.mutate()} data-testid="practice-make">Make a practice location</Btn>}
        {mine && !place.here && <Btn onClick={() => place.go(mine.id, tenantId)} data-testid="practice-go">Go to it</Btn>}
        {mine && may && !asking && <>
          {mine.copied_from && <Btn busy={copy.isPending} onClick={() => { copy.reset(); setAsking('copy') }} data-testid="practice-update"><RefreshCw className="w-4 h-4" /> Bring it up to date</Btn>}
          <Btn onClick={() => { copy.reset(); setAsking('remove') }} data-testid="practice-remove"><Trash2 className="w-4 h-4" /> Remove it</Btn>
        </>}
      </div>
    </section>
  )
}
