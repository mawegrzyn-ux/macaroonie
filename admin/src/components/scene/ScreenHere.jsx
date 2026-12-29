// A menu screen set up from the picture (docs/RESTAURANT_SCENE.md 8): pick what
// it shows and it hangs at its place, with no TV and no code. It is one of the
// venue's menu screens from then on, and waits for a TV on Menu screens. What
// one with a TV shows is changed there, never here.

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useApi } from '@/lib/api'
import { Btn, ConfirmDelete, ErrorNote, Field, Note, Pick, inputCls } from '@/components/kit'

const ORDERS = 'orders'
const showOf = (what, part) => {
  const [kind, id] = what.split(':')
  return kind === 'menu' ? { menu_id: id, section_id: part || null } : kind === 'board' ? { design_id: id } : kind === 'playlist' ? { playlist_id: id } : { orders: true }
}

/** What it shows, and its name when it is new. */
function Form({ venueId, place, screen, placed, onDone, onCancel }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data, error } = useQuery({ queryKey: ['scene-screen-choices', venueId], queryFn: () => api.get(`/scene/venues/${venueId}/screen-choices`) })
  const [name, setName] = useState((place?.name || 'Menu screen').replace(/, (\d+) of \d+ from the left$/, ' $1').slice(0, 80))
  const [picked, setPicked] = useState(null)
  const [part, setPart] = useState('')
  const options = data ? [
    ...data.menus.map(m => ({ value: 'menu:' + m.id, label: 'Menu: ' + m.name })),
    { value: ORDERS, label: 'Order numbers' },
    ...data.boards.map(b => ({ value: 'board:' + b.id, label: 'Board: ' + b.name })),
    ...data.playlists.map(p => ({ value: 'playlist:' + p.id, label: 'Playlist: ' + p.name })),
  ] : []
  const what = picked ?? (place?.kind === 'statusScreen' ? ORDERS : options[0]?.value || ORDERS)
  const parts = data?.menus.find(m => 'menu:' + m.id === what)?.parts || []
  const save = useMutation({
    mutationFn: () => (screen
      ? api.put(`/scene/venues/${venueId}/screens/${screen.id}`, { show: showOf(what, part) })
      : api.post(`/scene/venues/${venueId}/screens`, { name: name.trim(), show: showOf(what, part), place: placed ? place.place : null })),
    onSuccess: async made => {
      await Promise.all([['scene', venueId], ['scene-board', venueId, made.id], ['scene-screen-choices', venueId], ['screens'], ['screen-designs']].map(queryKey => qc.invalidateQueries({ queryKey })))
      onDone(made)
    },
  })
  if (!data) return error ? <ErrorNote error={error} /> : <p className="text-sm" role="status">Looking for your menus...</p>
  const ready = screen || name.trim()
  return (
    <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (ready && !save.isPending) save.mutate() }} data-testid="scene-screen-form">
      {!screen && <Field label="Name"><input value={name} onChange={e => setName(e.target.value)} maxLength={80} className={inputCls} /></Field>}
      <Field label="What it shows"><Pick className="w-full" value={what} onChange={v => { setPicked(v); setPart('') }} options={options} data-testid="scene-screen-what" /></Field>
      {parts.length > 1 && <Field label="Which part of the menu"><Pick className="w-full" value={part} onChange={setPart} data-testid="scene-screen-part" options={[{ value: '', label: 'The whole menu' }, ...parts.map(p => ({ value: p.id, label: p.title }))]} /></Field>}
      {!data.menus.length && <p className="text-sm text-muted-foreground">Publish a menu for this venue and you can pick it here too.</p>}
      <div className="flex flex-wrap gap-2">
        <Btn kind="main" type="submit" busy={save.isPending} disabled={!ready}>{screen ? 'Show this' : 'Set it up'}</Btn>
        {onCancel && <Btn onClick={onCancel} disabled={save.isPending}>Cancel</Btn>}
      </div>
      <ErrorNote error={save.error} />
    </form>
  )
}

/**
 * Under a menu screen's place in the picture: sets one up where there is none
 * (`screen` null), or changes or takes away one that has no TV yet. `placed`:
 * the plan is saved, so it can stand at this place.
 */
export function ScreenHere({ venueId, place, screen, placed, onGone }) {
  const api = useApi()
  const qc = useQueryClient()
  const [changing, setChanging] = useState(false)
  const [left, setLeft] = useState([])
  const remove = useMutation({
    mutationFn: () => api.delete('/screens/screens/' + screen.id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['scene', venueId] }); qc.invalidateQueries({ queryKey: ['screens'] }); onGone() },
  })
  const done = made => { setLeft(made.left_out); setChanging(false) }
  return (
    <div className="px-4 pb-4 space-y-3" data-testid="scene-screen-here">
      {!screen && <>
        <p className="text-sm">Put a menu screen here. You don&apos;t need a TV for it: you can link one later.</p>
        {!placed && <p className="text-sm text-muted-foreground">There is no saved floor plan yet, so it hangs at the first free place.</p>}
        <Form venueId={venueId} place={place} placed={placed} onDone={done} />
      </>}
      {screen && <>
        {left.length > 0 && <Note tone="due">Not everything fits on one screen: {left.join(', ')}. Pick one part of the menu here, and put the rest on another screen.</Note>}
        {changing ? <Form venueId={venueId} place={place} screen={screen} onDone={done} onCancel={() => setChanging(false)} /> : <>
          <p className="text-sm">It has no TV yet. To show this on a real one, link it on <Link to="/screens" className="underline">Menu screens</Link>.</p>
          <div className="flex flex-wrap gap-2">
            <Btn onClick={() => setChanging(true)}>Change what it shows</Btn>
            <ConfirmDelete text="Take it away" label={'Take ' + screen.name + ' away'} confirmLabel="Yes, take it away" disabled={remove.isPending}
              message="This menu screen goes, here and on Menu screens. Its board stays." onConfirm={() => remove.mutate()} />
          </div>
          <ErrorNote error={remove.error} />
        </>}
      </>}
    </div>
  )
}
