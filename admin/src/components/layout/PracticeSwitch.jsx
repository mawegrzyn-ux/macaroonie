// The live restaurant's practice view (docs/PRACTICE_LOCATION.md), in the bar
// beside the venue: Live or Practice, bringing the practice restaurant up to
// date from the live one, and the PIN its tills take. The copy of a venue is
// seen this way only: no list of venues has it. A venue without one offers to
// make it, to an owner or admin.

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Btn, ErrorNote, Modal, Note, Segmented } from '@/components/kit'
import { useLeaveQuestion } from './leaveGuard'
import { usePracticePlace } from './venue'

const many = (n, one, more = one + 's') => (n === 1 ? '1 ' + one : n + ' ' + more)

/** Whether the person may make, update or remove a practice restaurant. */
export function useMayPractise() {
  const api = useApi()
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 120_000 })
  return (!!me?.is_platform_admin || ['owner', 'admin'].includes(me?.role)) && !me?.venues_limited
}

/** What is different between a venue's two layouts ({ same, lines... }, GET /practice-location/:id/layout), asked again when a plan is saved. */
export function usePracticeLayout(copyId, version = null) {
  const api = useApi()
  return useQuery({ queryKey: ['practice-layout', copyId, version], queryFn: () => api.get(`/practice-location/${copyId}/layout`), enabled: !!copyId, staleTime: 0, placeholderData: before => before })
}

export function PracticeSwitch() {
  const place = usePracticePlace()
  const may = useMayPractise()
  const leave = useLeaveQuestion()
  const [open, setOpen] = useState(false)
  const { here, mine, live, pin } = place
  // A training venue is where to practise already.
  if (!place.ready || !live || live.is_training || (!mine && !may)) return null
  const see = view => {
    if ((view === 'practice') === here) return
    if (view === 'live') leave(() => place.go(live.id))
    else if (mine) leave(() => place.toPractice(mine.id))
    else setOpen(true)
  }
  return (
    <>
      <Segmented className="shrink-0 office:bg-background shadow-[0_0_0_1px_hsl(212_12%_80%)]" label={'Which restaurant to see at ' + live.name} value={here ? 'practice' : 'live'} onChange={see} testid="practice-view"
        options={[{ value: 'live', label: 'Live' }, { value: 'practice', label: 'Practice' }]} />
      {mine && may && <Btn className="shrink-0" onClick={() => leave(() => setOpen(true))} data-testid="practice-update"><RefreshCw className="w-4 h-4 hidden xl:block" /> Update practice</Btn>}
      {here && pin && (
        <span className="h-10 px-3 shrink-0 rounded-full bg-amber-100 text-amber-900 text-sm font-bold flex items-center gap-1.5" data-testid="practice-pin"
          title="Signs in to the tills in the practice restaurant. Staff can use their own PIN there too.">
          Till PIN <span className="tabular-nums">{pin}</span>
        </span>
      )}
      {open && <Copying place={place} onClose={() => setOpen(false)} />}
    </>
  )
}

/** Makes the practice restaurant, or brings it up to date: asked first, then what was copied. */
function Copying({ place, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const { mine, live, here } = place
  const [had] = useState(!!mine)
  const layout = usePracticeLayout(had ? mine?.id : null)
  const copy = useMutation({
    mutationFn: () => api.post('/practice-location', { copy: live.id }),
    onSuccess: () => qc.invalidateQueries(),
  })
  const done = copy.data
  const name = live.name
  if (done) {
    const what = [done.devices && many(done.devices, 'device'), done.screens && many(done.screens, 'signage screen'), done.tables && many(done.tables, 'table'), done.staff && many(done.staff, 'person', 'people')].filter(Boolean).join(', ')
    return (
      <Modal title={done.made ? 'The practice restaurant is ready' : 'Practice is up to date'} onClose={onClose} testid="practice-window"
        footer={here ? <Btn kind="main" onClick={onClose}>Done</Btn> : <Btn kind="main" onClick={() => place.toPractice(done.id)} data-testid="practice-go">Open practice</Btn>}>
        <Note tone="done" testid="practice-done">Copied from {name}: {what || 'its settings'}{done.plan ? ' and its floor plan.' : `. ${name} has no floor plan saved, so practice starts with a ready made one.`}</Note>
      </Modal>
    )
  }
  return (
    <Modal title={had ? `Update practice from ${name}?` : `Make a practice restaurant for ${name}?`} onClose={onClose} saving={copy.isPending} testid="practice-window"
      footer={<><Btn kind="main" busy={copy.isPending} onClick={() => copy.mutate()} data-testid="practice-copy">{had ? 'Yes, update practice' : 'Make it'}</Btn><Btn disabled={copy.isPending} onClick={onClose}>Cancel</Btn></>}>
      {had
        ? <p className="text-sm">Its tills, kitchen, signage screens, tables, staff and layout become what {name} has now. What was sold in practice stays. {name} itself isn&apos;t changed.</p>
        : <p className="text-sm">It is a copy of {name} to train staff and try layouts in, with its tills, kiosks, kitchen, signage screens, tables, layout and staff. {name} itself isn&apos;t changed. Nothing sold there is in your real figures, and no email, print or real card payment leaves it.</p>}
      {had && layout.data && !layout.data.same && (
        <Note testid="practice-loses">
          <p>Practice has a layout of its own now, and it is replaced. It is kept in the store designer under Saved before. To use it at {name}, do that first, further down this page.</p>
        </Note>
      )}
      <Note tone="info">It uses your real menus. A price or a dish you change there changes at every venue.</Note>
      <ErrorNote error={copy.error} />
    </Modal>
  )
}
