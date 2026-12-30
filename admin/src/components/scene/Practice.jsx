// The practice restaurant of the venue on the Live restaurant page
// (docs/PRACTICE_LOCATION.md, docs/RESTAURANT_SCENE.md 29): what it is, how
// its layout differs from the live one, that layout used at the live venue
// when someone says so, and taking the practice restaurant away. Bringing it up
// to date is in the bar (components/layout/PracticeSwitch.jsx).

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Ask, Btn, ErrorNote, Note, Section } from '@/components/kit'
import { useMayPractise, usePracticeLayout } from '@/components/layout/PracticeSwitch'
import { usePracticePlace } from '@/components/layout/venue'

const day = at => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
const list = names => (names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names.at(-1))

/** `version`: the plan the page shows, so what differs is asked again when it is saved. */
export function Practice({ version, canManage }) {
  const { mine, live, here } = usePracticePlace()
  const may = useMayPractise()
  if (!mine || !live) return null
  return (
    <Section title={'Practice for ' + live.name} testid="scene-practice"
      hint="A copy to train staff and try layouts in. Nothing sold or counted there is in your real figures, and no email, print or real card payment leaves it.">
      {mine.copied_at && <p className="text-sm">{here ? 'You are looking at practice. ' : ''}It was last brought up to date from {live.name} on {day(mine.copied_at)}.</p>}
      <Layout key={mine.id} copy={mine} live={live} here={here} version={version} canManage={canManage} />
      {may && <Remove copy={mine} live={live} here={here} />}
    </Section>
  )
}

function Layout({ copy, live, here, version, canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const [asking, setAsking] = useState(false)
  const layout = usePracticeLayout(copy.id, version)
  const d = layout.data
  const fresh = () => { setAsking(false); return Promise.all([['practice-layout'], ['scene'], ['scene-plan'], ['scene-plan-versions']].map(queryKey => qc.invalidateQueries({ queryKey }))) }
  const use = useMutation({ mutationFn: () => api.post(`/practice-location/${copy.id}/layout`, { live_version: d.live_version, practice_version: d.practice_version }), onSuccess: fresh, onError: fresh })
  const undo = useMutation({
    mutationFn: () => api.post(`/practice-location/${copy.id}/layout/undo`, { version: use.data.version, kept: use.data.kept, links: use.data.before }),
    onSuccess: () => { use.reset(); return fresh() },
  })
  if (!d) return <ErrorNote error={layout.error} />
  return (
    <div className="space-y-3" data-testid="practice-layout">
      {use.data && (
        <Note tone="done" testid="practice-used">
          <p>{live.name} has the practice layout now.{use.data.kept ? ' The one before it is in the store designer under Saved before.' : ''}</p>
          <div className="pt-2"><Btn className="text-foreground" busy={undo.isPending} onClick={() => undo.mutate()} data-testid="practice-use-undo">Undo</Btn></div>
        </Note>
      )}
      {undo.isSuccess && !use.data && <Note tone="done" testid="practice-undone">{live.name} has the layout it had before.</Note>}
      {!d.live_version ? <p className="text-sm">{live.name} has no layout saved.</p> : d.same ? !use.data && <p className="text-sm">Its layout is the same as {live.name}&apos;s.</p> : (
        <div className="space-y-2">
          <p className="text-sm font-semibold">{here ? `What is different here from ${live.name}` : 'What is different in practice'}</p>
          <ul className="text-sm space-y-1 list-disc list-inside">{d.lines.map(l => <li key={l}>{l}</li>)}</ul>
        </div>
      )}
      {!d.same && canManage && !asking && <Btn onClick={() => { use.reset(); undo.reset(); setAsking(true) }} data-testid="practice-use">Use this layout at {live.name}</Btn>}
      {asking && !d.same && (
        <Ask danger={false} title={`Use the practice layout at ${live.name}?`} yes="Yes, use it" busy={use.isPending} onYes={() => use.mutate()} onNo={() => setAsking(false)} testid="practice-use-ask"
          text={[
            d.live_version ? `${live.name}'s own layout is replaced for everyone, and kept in the store designer under Saved before.` : `${live.name} has this layout from then on, for everyone.`,
            'Its tills, kiosks and screens stay linked and working.',
            d.unlinked ? `${d.unlinked === 1 ? '1 device loses' : d.unlinked + ' devices lose'} the place in the picture, because this layout has none for it.` : '',
            d.places.length ? `It has ${d.places.length > 4 ? d.places.length + ' new places for a device' : 'a new place for ' + list(d.places)}. Link ${live.name}'s own devices to ${d.places.length === 1 ? 'it' : 'them'} afterwards.` : '',
          ].filter(Boolean).join(' ')} />
      )}
      <ErrorNote error={use.error || undo.error} />
    </div>
  )
}

function Remove({ copy, live, here }) {
  const api = useApi()
  const qc = useQueryClient()
  const place = usePracticePlace()
  const [asking, setAsking] = useState(false)
  const remove = useMutation({
    mutationFn: () => api.delete('/practice-location/' + copy.id),
    onSuccess: () => (here ? place.go(live.id) : qc.invalidateQueries({ queryKey: ['practice-location'] })),
  })
  return (
    <div className="space-y-2">
      {asking
        ? <Ask title={`Remove the practice restaurant for ${live.name}?`} text={`Everything sold, booked and counted in practice goes with it, and its devices stop working. ${live.name} stays as it is.`}
            yes="Yes, remove it" busy={remove.isPending} error={remove.error} onYes={() => remove.mutate()} onNo={() => { setAsking(false); remove.reset() }} testid="practice-ask-remove" />
        : <Btn onClick={() => setAsking(true)} data-testid="practice-remove"><Trash2 className="w-4 h-4" /> Remove practice</Btn>}
    </div>
  )
}
