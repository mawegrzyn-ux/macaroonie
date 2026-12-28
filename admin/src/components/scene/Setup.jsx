// Setting up the live restaurant (docs/RESTAURANT_SCENE.md), for Store tech at
// Manage: the venue's floor plan, opened from a file, looked at and then saved
// for everyone, and which device stands at each place on it.

import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { FileUp, PencilRuler } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { format } from 'date-fns'
import { useApi } from '@/lib/api'
import { Btn, ConfirmDelete, ErrorNote, Field, Note, Pick, SaveRow, Section } from '@/components/kit'
import { checkPlan } from '@shared/scene/plan.js'
import { READY_PLANS } from '@shared/scene/plans/index.js'
import { lostPlaces, placeDevices, placesOf } from '@shared/scene/places.js'

const MAX_FILE = 900_000 // the API takes 1 MB
const unlinks = n => (n === 1 ? '1 device loses its place: the new plan has no such place for it.' : `${n} devices lose their places: the new plan has no such places for them.`)

/** An opened plan, not saved yet: on this page only, until Save. */
export function DraftPlan({ venueId, venue, draft, live, onDone }) {
  const api = useApi()
  const qc = useQueryClient()
  const save = useMutation({
    mutationFn: () => api.put(`/scene/venues/${venueId}/plan`, { plan: draft }),
    onSuccess: async row => {
      // The page has this plan already: it isn't fetched, and the old one never comes back in between.
      qc.setQueryData(['scene-plan', venueId, row.version], { plan: draft, ...row })
      await qc.invalidateQueries({ queryKey: ['scene', venueId] })
      onDone()
    },
  })
  const kinds = new Map(live?.devices.map(d => [d.id, d.kind]))
  const lost = lostPlaces(draft, (live?.links || []).map(l => ({ place: l.place, takes: l.screen_id ? 'screen' : kinds.get(l.device_id) }))).length
  return (
    <Note tone="info" testid="scene-draft" className="space-y-3">
      <p>This is <strong>{draft.name || 'the plan you opened'}</strong>. Only you see it, until you save it for {venue?.name || 'this venue'}.{live?.plan_version ? ' It takes the place of the plan saved now.' : ''}</p>
      {lost > 0 && <p>{unlinks(lost)}</p>}
      <SaveRow dirty mutation={save} onSave={() => save.mutate()} label="Save this floor plan">
        <Btn onClick={onDone} disabled={save.isPending}>Don&apos;t use it</Btn>
      </SaveRow>
    </Note>
  )
}

/** The plan saved for the venue: what it is, another in its place, or none. */
export function FloorPlan({ venueId, venue, live, saved, onOpen }) {
  const api = useApi()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const file = useRef(null)
  const [error, setError] = useState(null)
  const remove = useMutation({
    mutationFn: () => api.delete(`/scene/venues/${venueId}/plan`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['scene', venueId] }),
  })
  async function open(e) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    remove.reset()
    if (f.size > MAX_FILE) return setError(new Error('This file is too big for a floor plan.'))
    let plan
    try { plan = JSON.parse(await f.text()) } catch { return setError(new Error('This file can\'t be read as a floor plan.')) }
    const wrong = checkPlan(plan)
    if (wrong) return setError(new Error(wrong))
    setError(null)
    onOpen(plan)
  }
  const has = !!live.plan_version
  const hint = !has ? `The picture is a made-up restaurant. Draw ${venue?.name || 'this venue'}'s own floor, open it from a file, or use a ready made one.`
    : saved ? `${saved.plan.name || 'The floor plan'}, saved ${format(new Date(saved.updated_at), 'd MMM yyyy')}${saved.updated_by ? ' by ' + saved.updated_by : ''}. Everyone who can open this page sees it.` : ''
  return (
    <Section title="Floor plan" hint={hint} testid="scene-plan"
      actions={<>
        <input ref={file} type="file" accept="application/json,.json" className="hidden" onChange={open} data-testid="scene-plan-file" />
        <Btn onClick={() => navigate('/live-restaurant/designer')}><PencilRuler className="w-4 h-4" /> {has ? 'Change the floor plan' : 'Draw a floor plan'}</Btn>
        <Btn onClick={() => file.current?.click()}><FileUp className="w-4 h-4" /> {has ? 'Open another from a file' : 'Open one from a file'}</Btn>
        {READY_PLANS.map(p => <Btn key={p.name} onClick={() => { remove.reset(); setError(null); onOpen(p) }}>Use the {p.name} plan</Btn>)}
        {has && <ConfirmDelete text="Remove" label="Remove the floor plan" confirmLabel="Yes, remove it" disabled={remove.isPending}
          message="The plan and the devices' places on it go, for everyone." onConfirm={() => { setError(null); remove.mutate() }} />}
      </>}
      bodyClass={error || remove.error ? undefined : 'p-0 pb-2'}>
      <ErrorNote error={error || remove.error} />
    </Section>
  )
}

/**
 * Which device stands at each place on the saved plan. Only the places changed
 * here are sent, so two people at it, or one who can't see the menu screens,
 * never undo what they didn't touch. onMove(places): before it is saved, as what is
 * switched on at one of them here is another device from then on.
 */
export function PlaceLinks({ venueId, plan, live, devices, links, at, linked, onMove }) {
  const api = useApi()
  const qc = useQueryClient()
  const [changes, setChanges] = useState({})   // { place: device id, or '' for none }
  const places = placesOf(plan).filter(p => p.takes !== 'screen' || live.can_screens)
  const given = place => (linked.has(place) ? links[place] : '')
  const now = place => changes[place] ?? given(place)
  const changed = places.filter(p => now(p.place) !== given(p.place))
  const save = useMutation({
    mutationFn: async sent => { await onMove(sent.map(l => l.place)); return api.put(`/scene/venues/${venueId}/links`, { links: sent }) },
    onSuccess: async (_, sent) => {
      await qc.invalidateQueries({ queryKey: ['scene', venueId] })
      // What was picked while it was saving stays.
      setChanges(c => Object.fromEntries(Object.entries(c).filter(([place, id]) => !sent.some(l => l.place === place && (l.device_id || l.screen_id || '') === id))))
    },
  })
  function pick(place, id) {
    // A device is at one place: picked here, it leaves where it was.
    const was = id && places.find(p => p.place !== place && now(p.place) === id)
    setChanges(c => ({ ...c, [place]: id, ...(was ? { [was.place]: '' } : {}) }))
  }
  const send = () => save.mutate(changed.map(p => ({ place: p.place, [p.takes === 'screen' ? 'screen_id' : 'device_id']: now(p.place) || null })))
  // Who would stand at each place with what is picked here.
  const next = changed.length ? placeDevices(plan, devices, Object.fromEntries(places.map(p => [p.place, now(p.place)]))).at : at
  return (
    <Section title="Where each device is" testid="scene-links"
      hint={'Pick the device at each place on the plan. A place with none picked shows the next one of its kind. This only says where it stands: ' + (live.practice ? 'tap it above, or in the picture, to use it.' : 'it shows On when the device itself is running.')}>
      {!live.can_screens && <Note tone="info">You need Menu screens access to place the menu screens.</Note>}
      {!places.length && <p className="text-sm text-muted-foreground">This plan has no place for a till, a kiosk or a screen.</p>}
      {places.length > 0 && <>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {places.map(p => {
            const shownNow = !now(p.place) && next[p.place]
            return (
              <Field key={p.place} label={p.name}>
                <Pick className="w-full" value={now(p.place)} onChange={id => pick(p.place, id)} data-testid={'place-' + p.place}
                  options={[{ value: '', label: shownNow ? `Not picked (shows ${shownNow.name})` : 'Not picked' },
                    ...devices.filter(d => d.takes === p.takes).map(d => ({ value: d.id, label: d.short_code ? `${d.name} (${d.short_code})` : d.name }))]} />
              </Field>
            )
          })}
        </div>
        <SaveRow dirty={changed.length > 0} mutation={save} onSave={send} label="Save the places" />
      </>}
    </Section>
  )
}
