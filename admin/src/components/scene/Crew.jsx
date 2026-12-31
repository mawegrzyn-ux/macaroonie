// Staff and customers that run by themselves in a practice group
// (docs/RESTAURANT_SCENE.md 7, step 4): started, stopped and how busy it is.
// While they run, this page asks the server for their next step every few
// seconds; with the page closed they stand still (services/practiceCrew.js).

import { useEffect } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Play, Square } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Btn, Chip, ErrorNote, Note, Section, Segmented } from '@/components/kit'
import { usePracticePlace } from '@/components/layout/venue'

const BEAT_MS = 3000
const PACES = [{ value: 'quiet', label: 'Quiet' }, { value: 'steady', label: 'Steady' }, { value: 'busy', label: 'Busy' }]
const EVERY = { quiet: 'About a customer a minute.', steady: 'A customer about every 25 seconds.', busy: 'A customer about every 10 seconds.' }
const WHY = {
  no_devices: 'There is no till or kiosk here, so nobody can order. Add one in Store tech first.',
  no_staff: 'Nobody here can use the till. Add someone in Store tech, Staff and PINs.',
  no_kitchen: 'There are no kitchen stations here, so nothing is cooked and no guests are seen. Add them in Store tech, Kitchen screens.',
}
// In a venue's practice view: set up at the venue, then brought over.
const AT_LIVE = {
  no_devices: at => `There is no till or kiosk here, so nobody can order. Add one at ${at} in Store tech, then tap Update practice at the top.`,
  no_staff: at => `Nobody here can use the till. Add someone at ${at} in Store tech, Staff and PINs, then tap Update practice at the top.`,
  no_kitchen: at => `There are no kitchen stations here, so nothing is cooked and no guests are seen. Add them at ${at} in Store tech, Kitchen screens, then tap Update practice at the top.`,
}
const listed = names => (names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) : names[0])

export function Crew({ venueId, crew, can, onStart }) {
  const api = useApi()
  const qc = useQueryClient()
  const { here, live } = usePracticePlace()
  const set = useMutation({
    mutationFn: next => api.put(`/scene/venues/${venueId}/crew`, { running: crew.running, pace: crew.pace, ...next }),
    onSuccess: (now, asked) => {
      qc.setQueryData(['scene', venueId], old => (old ? { ...old, crew: now } : old))
      if (asked.running) onStart()
    },
  })
  const { mutate: beat, error } = useMutation({ mutationFn: () => api.post(`/scene/venues/${venueId}/crew/beat`, {}) })
  const runs = can && crew.running
  useEffect(() => {
    if (!runs) return undefined
    const t = setInterval(() => { if (!document.hidden) beat() }, BEAT_MS)
    return () => clearInterval(t)
  }, [runs, beat])
  const alone = [...crew.tills, ...crew.kiosks, ...crew.stations]
  return (
    <Section title="Staff and customers" hint="Customers come in, order and pay. Staff take orders and cook. They run by themselves while this page is open." testid="scene-crew">
      <div className="space-y-3">
        {can && (
          <div className="flex flex-wrap items-center gap-3">
            <Btn kind={crew.running ? undefined : 'main'} busy={set.isPending} disabled={!crew.running && (crew.why === 'no_devices' || crew.why === 'no_staff')} onClick={() => set.mutate({ running: !crew.running })} data-testid="crew-switch">
              {crew.running ? <><Square className="w-4 h-4" /> Stop them</> : <><Play className="w-4 h-4" /> Start them</>}
            </Btn>
            <Segmented label="How busy" value={crew.pace} onChange={pace => set.mutate({ pace })} options={PACES} testid="crew-pace" />
            {crew.running && <Chip tone="done">Running</Chip>}
          </div>
        )}
        {!can && <p className="text-sm">{crew.running ? 'They are running.' : 'They are stopped.'}</p>}
        {crew.why && <Note tone="info">{here && live ? AT_LIVE[crew.why](live.name) : WHY[crew.why]}</Note>}
        <p className="text-sm text-muted-foreground">
          {EVERY[crew.pace]} {alone.length > 0 && <>By themselves: {listed(alone)}. </>}
          {crew.yours.length > 0 ? <>People are at: {listed(crew.yours)}. Customers come to those tills too: open yours to see what they want.</> : 'Switch a device on to take its place.'}
        </p>
        <ErrorNote error={set.error || (runs ? error : null)} />
      </div>
    </Section>
  )
}
