// A venue's practice copy, in a window from its row on the Venues page
// (docs/PRACTICE_LOCATION.md): made by an owner or admin, opened, brought up to
// date, taken away, or straight into its live restaurant. What it is and the PIN are shown to everyone who has the venue.

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { GraduationCap, RefreshCw, Store, Trash2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePracticePlace } from '@/components/layout/venue'
import { Ask, Btn, ErrorNote, Modal, Note } from '@/components/kit'
import { usePermission } from '@/hooks/usePermission'

const many = (n, one, more = one + 's') => (n === 1 ? '1 ' + one : n + ' ' + more)
const day = at => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

function useMay() {
  const api = useApi()
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 120_000 })
  return (!!me?.is_platform_admin || ['owner', 'admin'].includes(me?.role)) && !me?.venues_limited
}

/** The Practice button of a venue's row, none where there is no copy and the person can't make one; and once there is a copy, Live practice. */
export function PracticeButton({ venue, tenantId }) {
  const place = usePracticePlace()
  const may = useMay()
  const scene = usePermission('pos_setup')   // the Live restaurant page's
  const [open, setOpen] = useState(false)
  const copy = place.practices.find(p => p.copied_from === venue.id || p.id === venue.id)
  if (!place.ready || (!copy && !may)) return null
  const live = copy && scene.canView ? () => place.go(copy.id, tenantId, '/live-restaurant') : null
  return (
    <>
      <Btn onClick={() => setOpen(true)} data-testid="venue-practice"><GraduationCap className="w-4 h-4" /> Practice</Btn>
      {live && <Btn onClick={live} aria-label={'Live practice: open the live restaurant of the practice copy of ' + (copy.copied ?? venue.name)} data-testid="venue-practice-live"><Store className="w-4 h-4" /> Live practice</Btn>}
      {open && <PracticeWindow place={place} mine={copy} may={may} onLive={live} venueId={copy?.copied_from ?? venue.id} name={copy?.copied ?? venue.name} tenantId={tenantId} onClose={() => setOpen(false)} />}
    </>
  )
}

function PracticeWindow({ place, mine, may, onLive, venueId, name, tenantId, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const [asking, setAsking] = useState(null)
  const fresh = () => { setAsking(null); return qc.invalidateQueries({ queryKey: ['practice-location'] }) }
  const copy = useMutation({ mutationFn: () => api.post('/practice-location', { copy: venueId }), onSuccess: fresh, onError: () => setAsking(null) })
  const remove = useMutation({
    mutationFn: () => api.delete('/practice-location/' + mine.id),
    onSuccess: () => { copy.reset(); if (place.here) place.go(venueId, tenantId); else fresh() },
    onError: () => setAsking(null),
  })
  const done = copy.data
  return (
    <Modal title={'Practise at ' + name} onClose={onClose} testid="practice-window">
      <p className="text-sm">
        {mine
          ? 'This is a copy of ' + name + (mine.copied_at ? ', brought up to date on ' + day(mine.copied_at) : '') + '.'
          : 'Make a copy of ' + name + ' to train staff and try things out in, with its tills, kiosks, kitchen, signage screens, tables, floor plan and staff. ' + name + ' itself isn\'t changed.'}
        {' '}Nothing sold or counted there is in your real figures, and no email, print or real card payment leaves it.
      </p>
      <Note>It uses your real menus. A price or a dish you change there changes at every venue.</Note>
      <ErrorNote error={copy.error || remove.error} />
      {done && (
        <Note tone="done" testid="practice-done">
          {done.made ? 'Made' : 'Brought up to date'}: {[done.devices && many(done.devices, 'device'), done.screens && many(done.screens, 'signage screen'), done.tables && many(done.tables, 'table'), done.staff && many(done.staff, 'person', 'people')].filter(Boolean).join(', ') || 'its settings'}{done.plan ? ' and its floor plan.' : '. ' + name + ' has no floor plan saved, so it starts with a ready made one.'}
        </Note>
      )}
      {mine && place.pin && (
        <p className="text-sm" data-testid="practice-pin">Till PIN: <strong className="text-lg tabular-nums">{place.pin}</strong>. It works at every practice copy. Staff can use their own PIN too.</p>
      )}
      {mine && !place.pin && <Note>Bring it up to date to get the practice PIN and your staff.</Note>}
      {asking === 'copy' && <Ask danger={false} title={'Bring it up to date with ' + name + '?'} text={'Its tills, kitchen, signage screens, tables, staff and floor plan are put back to what ' + name + ' has now. What was sold there stays.'} yes="Yes, bring it up to date"
        busy={copy.isPending} onYes={() => copy.mutate()} onNo={() => setAsking(null)} testid="practice-ask-copy" />}
      {asking === 'remove' && <Ask title="Remove this practice copy?" text={'Everything sold, booked and counted there goes with it, and its devices stop working. ' + name + ' stays as it is.'} yes="Yes, remove it"
        busy={remove.isPending} onYes={() => remove.mutate()} onNo={() => setAsking(null)} testid="practice-ask-remove" />}
      <div className="flex flex-wrap gap-3">
        {!mine && <Btn kind="main" busy={copy.isPending} onClick={() => copy.mutate()} data-testid="practice-make">Make a practice copy</Btn>}
        {mine && !place.here && <Btn kind="main" onClick={() => place.go(mine.id, tenantId)} data-testid="practice-go">Go to it</Btn>}
        {mine && place.here && <Btn kind="main" onClick={() => place.go(venueId, tenantId)} data-testid="practice-back">Back to {name}</Btn>}
        {onLive && <Btn onClick={onLive} data-testid="practice-live"><Store className="w-4 h-4" /> Open its live restaurant</Btn>}
        {mine && may && !asking && <>
          <Btn busy={copy.isPending} onClick={() => { copy.reset(); setAsking('copy') }} data-testid="practice-update"><RefreshCw className="w-4 h-4" /> Bring it up to date</Btn>
          <Btn onClick={() => { copy.reset(); setAsking('remove') }} data-testid="practice-remove"><Trash2 className="w-4 h-4" /> Remove it</Btn>
        </>}
      </div>
    </Modal>
  )
}
