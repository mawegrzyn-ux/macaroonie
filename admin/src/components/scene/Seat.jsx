// A till, kiosk or kitchen screen switched on in the picture (docs/RESTAURANT_SCENE.md
// 8), in a practice group: the device's own app in a frame, at its place, with
// a store of its own (pos/src/lib/seat.js). It starts as the device that stands
// there. At a place with none it shows a code, the code is typed in here, and
// from then on it sells and bumps as a real one.
// The frame stays in the page while the device is on, laid on its screen or
// brought to the front (Stage.jsx): moved or drawn again it would start afresh.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query'
import { Power } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Btn, ErrorNote, Field, inputCls } from '@/components/kit'

/** How wide each app's page is; as tall as its screen in the picture makes it. */
export const SEAT_WIDE = { terminal: 1180, kiosk: 1080, kds: 1280 }

const keyOf = venueId => 'maca_scene_on_' + venueId
function readOn(venueId) {
  try { const v = JSON.parse(localStorage.getItem(keyOf(venueId)) || '[]'); return Array.isArray(v) ? v.filter(p => typeof p === 'string') : [] } catch { return [] }
}

/** Someone else has the device: said by the API, or by the device's own app when they took it over. */
const isTaken = e => e?.status === 409 && e.body?.code === 'seat_taken'

/**
 * The places switched on in this browser: { urls: { place: address }, starting: [the
 * places asked for and not here yet], asks: { place: its device shows a code },
 * onCode: { place: tells it does }, error, turnOn(place, { take }), turnOff(place) }.
 * take: also when someone else has it. `can` false: none, and what was on waits.
 */
export function useSeats(venueId, places, can) {
  const api = useApi()
  const qc = useQueryClient()
  const [on, setOn] = useState(() => readOn(venueId))
  const [asks, setAsks] = useState({})   // the places whose device shows a code now
  useEffect(() => { try { localStorage.setItem(keyOf(venueId), JSON.stringify(on)) } catch { /* private mode: until the page closes */ } }, [venueId, on])
  const here = can ? on.filter(p => places.some(x => x.place === p && x.takes !== 'screen')) : []
  const key = place => ['scene-seat', venueId, place]
  const taking = useRef(new Set())       // the places to take from whoever has them
  const { urls, errors } = useQueries({
    queries: here.map(place => ({
      queryKey: key(place), queryFn: () => api.post(`/scene/venues/${venueId}/seat`, { place, take: taking.current.has(place) }),
      // Another address would start the device again: only when it is switched on.
      staleTime: Infinity, gcTime: 0, retry: (n, e) => n < 1 && !isTaken(e), refetchOnWindowFocus: false, refetchOnReconnect: false,
    })),
    combine: list => ({ urls: Object.fromEntries(list.flatMap((q, i) => (q.data ? [[here[i], q.data.url]] : []))), errors: Object.fromEntries(list.flatMap((q, i) => (q.error ? [[here[i], q.error]] : []))) }),
  })
  const text = JSON.stringify(urls)
  const now = () => qc.invalidateQueries({ queryKey: ['scene', venueId] })
  function drop(place) {
    taking.current.delete(place)
    setAsks(a => ({ ...a, [place]: false }))
    setOn(l => l.filter(p => p !== place))
    qc.removeQueries({ queryKey: key(place) })
  }
  // Someone else has it: it is off here, and the page says who.
  const theirs = here.filter(p => isTaken(errors[p])).join('|')
  useEffect(() => { if (theirs) { theirs.split('|').forEach(drop); now() } }, [theirs]) // eslint-disable-line react-hooks/exhaustive-deps
  return {
    urls: useMemo(() => JSON.parse(text), [text]), asks,
    starting: here.filter(p => !urls[p] && !errors[p]),
    error: Object.values(errors).find(e => !isTaken(e)) || null,
    onCode: useMemo(() => Object.fromEntries(Object.keys(JSON.parse(text)).map(p => [p, (shown, taken) => { // eslint-disable-line react-hooks/exhaustive-deps
      if (shown && taken) { drop(p); now() } else setAsks(a => ({ ...a, [p]: shown }))
    }])), [text]),
    turnOn(place, { take = false } = {}) {
      if (take) taking.current.add(place)
      // One that couldn't start is asked for again.
      if (errors[place]) qc.resetQueries({ queryKey: key(place) })
      setOn(l => (l.includes(place) ? l : [...l, place]))
    },
    turnOff(place) {
      drop(place)
      // Given back at once; if this fails it is within 5 minutes, when it hasn't been heard from.
      return api.post(`/scene/venues/${venueId}/seat/off`, { place }).then(now).catch(() => {})
    },
  }
}

/** onCode(shown, taken): its device is showing a code, or is linked now; taken: someone else has that device since (tellCode(), pos/src/lib/seat.js). */
export function SeatFrame({ url, name, w, h, front, onCode }) {
  const frame = useRef(null)
  useEffect(() => {
    const heard = e => { if (e.source === frame.current?.contentWindow && e.data?.type === 'seat.code') onCode(e.data.shown === true, e.data.taken === true) }
    window.addEventListener('message', heard)
    return () => window.removeEventListener('message', heard)
  }, [onCode])
  return <iframe ref={frame} title={name} src={url} tabIndex={front ? 0 : -1} allow="autoplay" data-testid="scene-seat"
    style={{ width: w, height: h, border: 0, display: 'block', background: '#000', pointerEvents: front ? 'auto' : 'none' }} />
}

const WORD = { terminal: 'till', kiosk: 'kiosk', kds: 'kitchen screen' }

/** Links the code the device shows: a new device, or the one that stood here before. */
export function LinkCode({ venueId, place, device }) {
  const api = useApi()
  const qc = useQueryClient()
  const [code, setCode] = useState('')
  const [name, setName] = useState(place.name)
  const link = useMutation({
    mutationFn: () => api.post(`/pos/venues/${venueId}/link`, { code: code.trim(), ...(device ? { device_id: device.id } : { name: name.trim() }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['scene', venueId] }),
  })
  const ready = code.trim().length >= 4 && (device || name.trim())
  return (
    <form className="px-4 pb-4 space-y-3" onSubmit={e => { e.preventDefault(); if (ready && !link.isPending) link.mutate() }} data-testid="scene-link">
      <p className="text-sm">{device ? `Type the code it shows to link it as ${device.name}.` : `Type the code this ${WORD[place.takes]} shows to link it.`}</p>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Code"><input value={code} onChange={e => setCode(e.target.value.toUpperCase())} maxLength={20} autoComplete="off" autoCapitalize="characters" spellCheck={false} className={inputCls + ' w-32 font-mono'} /></Field>
        {!device && <Field label="Name"><input value={name} onChange={e => setName(e.target.value)} maxLength={60} className={inputCls + ' w-44'} /></Field>}
        <Btn kind="main" type="submit" busy={link.isPending} disabled={!ready}>Link it</Btn>
      </div>
      <ErrorNote error={link.error} />
    </form>
  )
}

export const SwitchOff = ({ onClick }) => <Btn onClick={onClick}><Power className="w-4 h-4" /> Switch it off</Btn>
/**
 * What a place that is off here offers. Tapped, a device that is free starts by
 * itself, so this is for the rest: one someone else has (`device.online`), a
 * place with no device, and one that didn't start.
 */
export function SwitchOn({ device, starting, onStart }) {
  if (starting) return <p className="px-4 pb-4 text-sm" role="status">Starting…</p>
  const theirs = device?.online && !device.yours
  return (
    <div className="px-4 pb-4 space-y-2">
      {theirs && <p className="text-sm">{device.taken_by || 'Another tablet or computer'} has this one. Take it over and it stops there.</p>}
      <Btn kind={theirs ? undefined : 'main'} onClick={() => onStart({ take: !!theirs })}><Power className="w-4 h-4" /> {theirs ? 'Take it over' : device ? 'Use it here' : 'Set one up here'}</Btn>
    </div>
  )
}
