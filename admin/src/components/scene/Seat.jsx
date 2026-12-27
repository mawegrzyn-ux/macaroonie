// A till, kiosk or kitchen screen switched on in the picture (docs/RESTAURANT_SCENE.md
// 8), in a practice group: the device's own app in a frame, at its place, with
// a store of its own (pos/src/lib/seat.js). It is a real device: it shows a
// code, the code is typed in here, and from then on it sells and bumps as one.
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

/**
 * The places switched on in this browser: { urls: { place: address }, asks: { place: its
 * device shows a code }, onCode: { place: tells it does }, error,
 * turnOn(place), turnOff(place) }. `can` false: none, and what was on waits.
 */
export function useSeats(venueId, places, can) {
  const api = useApi()
  const qc = useQueryClient()
  const [on, setOn] = useState(() => readOn(venueId))
  const [asks, setAsks] = useState({})   // the places whose device shows a code now
  useEffect(() => { try { localStorage.setItem(keyOf(venueId), JSON.stringify(on)) } catch { /* private mode: until the page closes */ } }, [venueId, on])
  const here = can ? on.filter(p => places.some(x => x.place === p && x.takes !== 'screen')) : []
  const key = place => ['scene-seat', venueId, place]
  const { urls, error } = useQueries({
    queries: here.map(place => ({
      queryKey: key(place), queryFn: () => api.post(`/scene/venues/${venueId}/seat`, { place }),
      // Another address would start the device again: only when it is switched on.
      staleTime: Infinity, gcTime: 0, retry: 1, refetchOnWindowFocus: false, refetchOnReconnect: false,
    })),
    combine: list => ({ urls: Object.fromEntries(list.flatMap((q, i) => (q.data ? [[here[i], q.data.url]] : []))), error: list.find(q => q.error)?.error || null }),
  })
  const text = JSON.stringify(urls)
  return {
    urls: useMemo(() => JSON.parse(text), [text]), error, asks,
    onCode: useMemo(() => Object.fromEntries(Object.keys(JSON.parse(text)).map(p => [p, shown => setAsks(a => ({ ...a, [p]: shown }))])), [text]),
    turnOn: place => setOn(l => (l.includes(place) ? l : [...l, place])),
    turnOff: place => { setAsks(a => ({ ...a, [place]: false })); setOn(l => l.filter(p => p !== place)); qc.removeQueries({ queryKey: key(place) })
      // Given back at once; if this fails it is within 5 minutes, when it hasn't been heard from.
      api.post(`/scene/venues/${venueId}/seat/off`, { place }).then(() => qc.invalidateQueries({ queryKey: ['scene', venueId] })).catch(() => {}) },
  }
}

/** onCode(true or false): its device is showing a code, or is linked now (tellCode(), pos/src/lib/seat.js). */
export function SeatFrame({ url, name, w, h, front, onCode }) {
  const frame = useRef(null)
  useEffect(() => {
    const heard = e => { if (e.source === frame.current?.contentWindow && e.data?.type === 'seat.code') onCode(e.data.shown === true) }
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
/** takenBy: who has it on now, on another computer. */
export const SwitchOn = ({ onClick, takenBy }) => (
  <div className="px-4 pb-4 space-y-2">
    {takenBy && <p className="text-sm">{takenBy} has this one. Take it over and it stops for them.</p>}
    <Btn kind={takenBy ? undefined : 'main'} onClick={onClick}><Power className="w-4 h-4" /> {takenBy ? 'Take it over' : 'Switch it on here'}</Btn>
  </div>
)
