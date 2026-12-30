// The menu screen at a place in the picture (docs/RESTAURANT_SCENE.md 8): one
// of those the venue has on Menu screens, a whole wall of them, or a new one,
// with no TV and no code. A new one is one of the venue's from then on, and
// waits for a TV on Menu screens. What one with a TV, or in a wall, shows is
// changed there, never here.

import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useApi } from '@/lib/api'
import { Btn, Check, ConfirmDelete, ErrorNote, Field, Note, Pick, inputCls } from '@/components/kit'
import { usePracticePlace } from '@/components/layout/venue'
import { hang, placesOf, wallAt } from '@shared/scene/places.js'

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

/** The venue's menu screens as Menu screens lists them, and its walls that have screens: { screens, walls }. */
function useOwnScreens(venueId, enabled) {
  const api = useApi()
  const { data, error } = useQuery({ queryKey: ['screens'], queryFn: () => api.get('/screens/screens'), enabled })
  return useMemo(() => {
    const screens = data?.screens.filter(s => s.venue_id === venueId)
    const walls = new Map()
    for (const { id, wall } of screens || []) if (wall) walls.set(wall.id, { ...wall, screens: [...(walls.get(wall.id)?.screens || []), { id, col: wall.col }] })
    return { screens, walls: [...walls.values()], error }
  }, [data, error, venueId])
}

const showsNow = s => (s.wall ? `Part of the wall ${s.wall.name}.` : s.shows?.name ? `Shows the ${s.shows.kind} ${s.shows.name}.` : 'Shows nothing yet: pick a board or a playlist for it on Menu screens.')

/** One of the venue's own menu screens, or a wall of them, picked for the place. */
function Another({ venueId, plan, place, at, screen, own, canSet, onDone, children }) {
  const api = useApi()
  const qc = useQueryClient()
  const [picked, setPicked] = useState('')
  const [away, setAway] = useState(false)
  const walls = own.walls.map(w => ({ ...w, put: wallAt(plan, place.place, w) })).filter(w => w.put)
  const wall = walls.find(w => 'wall:' + w.id === picked)
  const one = own.screens.find(s => s.id === picked)
  const put = wall ? wall.put : one ? { [place.place]: one.id } : null
  const names = useMemo(() => new Map(placesOf(plan).map(p => [p.place, p.name])), [plan])
  const was = one && Object.keys(at).find(p => at[p].id === one.id)
  // The one it takes the place of, when it would hang nowhere and has no TV: often one made to try this out.
  const old = own.screens.find(s => s.id === screen?.id)
  const spare = canSet && put && old && !old.paired && !old.wall && !was && !Object.values(put).includes(old.id) ? old : null
  const save = useMutation({
    mutationFn: async () => {
      await api.put(`/scene/venues/${venueId}/links`, { links: hang(plan, at, put) })
      if (spare && away) await api.delete('/screens/screens/' + spare.id)
    },
    // Hung and then not deleted: it hangs all the same.
    onSettled: () => Promise.all([['scene', venueId], ['screens']].map(queryKey => qc.invalidateQueries({ queryKey }))),
    onSuccess: onDone,
  })
  const pick = v => { setPicked(v); setAway(false); save.reset() }
  return (
    <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (put && !save.isPending) save.mutate() }} data-testid="scene-screen-pick">
      <Field label="Which of your menu screens hangs here">
        <Pick className="w-full" value={picked} onChange={pick} data-testid="scene-screen-which" options={[
          { value: '', label: 'Pick one' },
          ...walls.map(w => ({ value: 'wall:' + w.id, label: `Wall: ${w.name} (${w.screens.length === 1 ? '1 screen' : w.screens.length + ' screens'})` })),
          ...own.screens.filter(s => s.id !== screen?.id).map(s => ({ value: s.id, label: `${s.name} (${s.short_code})${s.wall ? ', wall ' + s.wall.name : ''}${s.paired ? '' : ', no TV yet'}` })),
        ]} />
      </Field>
      {one && <p className="text-sm">{showsNow(one)}{was && was !== place.place && ` It hangs at ${names.get(was)} now${screen ? ': the two change places' : ''}.`}</p>}
      {wall && <p className="text-sm">Its screens hang side by side, as they do on the wall.</p>}
      {spare && <Check checked={away} onChange={setAway} testid="scene-screen-away" label={'Delete ' + spare.name + ' too'} hint={'It hangs here now and has no TV. It goes from Menu screens as well. Its board stays.'} />}
      <div className="flex flex-wrap gap-2">
        <Btn kind="main" type="submit" busy={save.isPending} disabled={!put}>{spare && away ? 'Hang it here and delete ' + spare.name : 'Hang it here'}</Btn>
        {children}
      </div>
      <ErrorNote error={save.error} />
    </form>
  )
}

/**
 * Under a menu screen's place in the picture: which of the venue's own hangs
 * there (`canHang`: Store tech at Manage), a new one where there is none, and
 * changing or taking away one that has no TV yet (`canSet`: Menu screens at
 * Manage). `screen` null: nothing hangs there. `place` missing: a screen the
 * plan has no place for. `placed`: the plan is saved.
 */
export function ScreenHere({ venueId, plan, place, at, screen, placed, canSet, canHang, onGone }) {
  const api = useApi()
  const qc = useQueryClient()
  const [doing, setDoing] = useState(null)   // 'pick' | 'new' | 'change'
  const [left, setLeft] = useState([])
  // Menu screens is the live venue's: from the practice view a change there comes over with Update practice.
  const { here, live } = usePracticePlace()
  const own = useOwnScreens(venueId, canHang)
  const others = own.screens?.filter(s => s.id !== screen?.id).length || 0
  const remove = useMutation({
    mutationFn: () => api.delete('/screens/screens/' + screen.id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['scene', venueId] }); qc.invalidateQueries({ queryKey: ['screens'] }); onGone() },
  })
  const done = made => { setLeft(made?.left_out || []); setDoing(null) }
  const bare = !!screen && !screen.paired
  const wall = own.screens?.find(s => s.id === screen?.id)?.wall || screen?.board?.config?.wall
  const now = doing || (screen ? null : canHang && others ? 'pick' : canSet ? 'new' : null)
  const back = () => setDoing(null)
  return (
    <div className="px-4 pb-4 space-y-3" data-testid="scene-screen-here">
      <ErrorNote error={own.error} />
      {left.length > 0 && <Note tone="due">Not everything fits on one screen: {left.join(', ')}. Pick one part of the menu here, and put the rest on another screen.</Note>}
      {canHang && !own.screens && !own.error ? <p className="text-sm" role="status">Looking for your menu screens...</p>
        : now === 'pick' ? (
          <Another venueId={venueId} plan={plan} place={place} at={at} screen={screen} own={own} canSet={canSet} onDone={() => done()}>
            {screen ? <Btn onClick={back}>Cancel</Btn> : canSet && <Btn onClick={() => setDoing('new')}>Set up a new one</Btn>}
          </Another>
        ) : now === 'new' ? <>
          <p className="text-sm">Set up a new menu screen here. You don&apos;t need a TV for it: you can link one later.</p>
          {!placed && <p className="text-sm text-muted-foreground">There is no saved floor plan yet, so it hangs at the first free place.</p>}
          <Form venueId={venueId} place={place} placed={placed} onDone={done} onCancel={canHang && others ? back : null} />
        </> : now === 'change' ? <Form venueId={venueId} place={place} screen={screen} onDone={done} onCancel={back} />
          : here && live && (wall || !screen) ? <p className="text-sm">{wall ? `It shows its part of the wall ${wall.name}. Change` : 'No menu screen hangs here. Add'} it at {live.name} on <Link to="/screens" className="underline">Menu screens</Link>, then tap Update practice here.</p>
          : !screen ? <p className="text-sm">No menu screen hangs here. Add one on <Link to="/screens" className="underline">Menu screens</Link> first.</p> : <>
            {!place && <p className="text-sm">It has no place in the picture. Tap the place where it hangs, then pick it there.</p>}
            {wall ? <p className="text-sm">It shows its part of the wall {wall.name}. Change what the wall shows on <Link to="/screens/walls" className="underline">Menu screens, Walls</Link>.</p>
              : here ? <p className="text-sm">It is a practice screen, so it has no TV.</p>
              : bare ? <p className="text-sm">It has no TV yet. To show this on a real one, link it on <Link to="/screens" className="underline">Menu screens</Link>.</p>
                : <p className="text-sm">Change what it shows on <Link to="/screens" className="underline">Menu screens</Link>.</p>}
            <div className="flex flex-wrap gap-2">
              {place && canHang && others > 0 && <Btn onClick={() => setDoing('pick')} data-testid="scene-screen-another">Hang another one here</Btn>}
              {canSet && bare && !wall && <Btn onClick={() => setDoing('change')}>Change what it shows</Btn>}
              {canSet && bare && <ConfirmDelete text="Take it away" label={'Take ' + screen.name + ' away'} confirmLabel="Yes, take it away" disabled={remove.isPending}
                message="This menu screen goes, here and on Menu screens. Its board stays." onConfirm={() => remove.mutate()} />}
            </div>
            <ErrorNote error={remove.error} />
          </>}
    </div>
  )
}
