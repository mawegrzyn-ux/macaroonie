// src/components/SharedDevice.jsx
//
// Shared devices in the admin (Pepper-first step 6a, migration 280;
// lib/sharedDevice.js holds the state, the API is the judge):
//
//   SharedDeviceLayer     mounted by AppShell and MobileShell: asks "Who is
//                         this?" (a name, then a PIN on a pad) when a change
//                         comes back asking, shows who is switched in with a
//                         one-tap Lock (the office's floating pill; the phone
//                         passes pill={false} and shows them in its menu,
//                         components/mobile/MobileMenu.jsx), locks after
//                         IDLE_MS without a tap, and checks the device is
//                         still shared. Whenever the person changes (a
//                         switch, Lock, the idle lock, the server ending
//                         it), every query is read again as whoever is on
//                         the device now (29 Nov 2026).
//   useSharedLock()       Lock for a menu: the person off this device now.
//   askWhoNow()           opens "Who is this?" (switch person) from a menu.
//   SharedDeviceSettings  Settings and the phone's This device page: mark this
//                         device shared for a venue (Settings Manage), stop
//                         it, and the group's other shared devices.
//   OfficePinSettings     the person's own office PIN (never on a shared device).

import { useEffect, useState } from 'react'
import { useAuth0 } from '@auth0/auth0-react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Lock, UserRound, X, Delete, Loader2, Tablet } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { inOfficeApp } from '@/lib/officeApp'
import { pushAddress, offAtSignOut } from '@/lib/push'
import { useOfficeVenue } from '@/components/layout/venue'
import { Ask, Btn, ErrorNote, Field, Note, Pick, Section, inputCls } from '@/components/kit'
import {
  useSharedDevice, setWhoHandler, setServerCalls, startPerson, endPerson, personToken, touched,
  keepDevice, forgetDevice, askWho,
} from '@/lib/sharedDevice'

// A keyboard for the PIN only where there is no touch screen (a desk computer).
const IS_TOUCH = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0
const errText = e => e?.body?.error || e?.message || 'Something went wrong'
const btn = 'inline-flex items-center justify-center gap-2 min-h-[48px] px-4 rounded-lg border text-sm font-medium touch-manipulation hover:bg-muted disabled:opacity-50'

// ── The layer: Who is this?, the person's pill, Lock ─────────────

/**
 * Lock: the person switched in is off this device now (the server is told).
 * SharedDeviceLayer then reads every query again as the account.
 */
export function useSharedLock() {
  const api = useApi()
  return async function lock() {
    const token = personToken()
    endPerson()
    if (token) await api.post('/shared-devices/lock', {}).catch(() => {})
  }
}

/** "Who is this?" from a menu (switch person): closing it does nothing. */
export function askWhoNow() {
  askWho('person_needed').catch(() => {})
}

export function SharedDeviceLayer({ pill = true }) {
  const api = useApi()
  const qc = useQueryClient()
  const { device, person } = useSharedDevice()
  const [asking, setAsking] = useState(null)   // { code, resolve, reject }

  // How lib/sharedDevice.js reaches the server and the PIN pad.
  useEffect(() => {
    setServerCalls({
      // Idle: the person is already gone here; with no person token the server ends whoever is on this device.
      lock: () => api.post('/shared-devices/lock', {}).catch(() => {}),
      stillHere: () => api.post('/shared-devices/still-here', {}).then(r => { if (!r?.person) endPerson() }).catch(() => {}),
      // Whoever is on the device changed: someone switched in, Lock, the device locked itself
      // when idle, the server ended the switch (still here) or the device stopped being shared.
      // Everything on screen is read again as whoever is on it now, so no button stays from
      // the person before (an order's Place order or Send for approval, Take it back). It runs
      // as the person changes, so on a switch these reads go before the change that asked.
      onPersonChange: () => qc.invalidateQueries(),
    })
    setWhoHandler(code => new Promise((resolve, reject) => setAsking({ code, resolve, reject })))
    return () => setWhoHandler(null)
  }, [api, qc])

  // Still shared? (Stopped from another device: forget it here.)
  useEffect(() => {
    if (!device) return
    api.get('/shared-devices/this').catch(e => { if (e?.status === 404) forgetDevice() })
  }, [api, device?.token])   // eslint-disable-line react-hooks/exhaustive-deps

  // Every tap or key keeps the person switched in.
  useEffect(() => {
    if (!person) return
    const on = () => touched()
    window.addEventListener('pointerdown', on, true)
    window.addEventListener('keydown', on, true)
    return () => { window.removeEventListener('pointerdown', on, true); window.removeEventListener('keydown', on, true) }
  }, [person])

  const lock = useSharedLock()

  if (!device) return null
  return (
    <>
      {/* Above a page's own bottom bar (data-bottom-bar: the order form's Review & place), never over its button. */}
      {pill && <div className="fixed z-[60] right-3 bottom-3 touch:max-[700px]:bottom-[4.5rem] [body:has([data-bottom-bar])_&]:bottom-20 flex items-center gap-1 rounded-full border bg-background shadow-lg pl-3 pr-1 py-1"
        data-testid="shared-pill">
        <Tablet className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden />
        {person ? (
          <>
            <span className="text-sm font-medium max-w-[10rem] truncate" data-testid="shared-person">{person.name}</span>
            <span className="text-[11px] text-muted-foreground">{person.kind === 'till' ? 'till PIN' : 'office PIN'}</span>
            <button type="button" onClick={lock} data-testid="shared-lock"
              className="ml-1 inline-flex items-center gap-1.5 min-h-[48px] px-4 rounded-full bg-primary text-primary-foreground text-sm font-semibold touch-manipulation">
              <Lock className="w-4 h-4" /> Lock
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setAsking({ code: 'person_needed', resolve: () => {}, reject: () => {} })}
            data-testid="shared-who"
            className="inline-flex items-center gap-1.5 min-h-[48px] px-3 rounded-full text-sm font-medium touch-manipulation hover:bg-muted">
            <UserRound className="w-4 h-4" /> {device.name}: who is this?
          </button>
        )}
      </div>}
      {/* Once someone switches in, everything on screen is read again as them (onPersonChange
          above: an order's Send for approval instead of the account's Place order). */}
      {asking && (
        <WhoIsThis code={asking.code}
          onDone={() => { const a = asking; setAsking(null); a.resolve() }}
          onClose={() => {
            const a = asking
            setAsking(null)
            const err = new Error('Nobody said who they are, so nothing was saved.')
            err.body = { error: err.message, code: 'person_cancelled' }
            a.reject(err)
          }} />
      )}
    </>
  )
}

/** "Who is this?": a name, then a PIN on a pad. code office_pin_needed lists office PINs only. */
function WhoIsThis({ code, onDone, onClose }) {
  const api = useApi()
  const officeOnly = code === 'office_pin_needed'
  const { data, isLoading, error } = useQuery({ queryKey: ['shared-people'], queryFn: () => api.get('/shared-devices/people'), staleTime: 30_000 })
  const [who, setWho] = useState(null)
  const [pin, setPin] = useState('')
  const [message, setMessage] = useState(null)
  const [busy, setBusy] = useState(false)
  const people = (data?.people || []).filter(p => !officeOnly || p.pin === 'office')

  async function go(value = pin) {
    if (!who || value.length < 4 || busy) return
    setBusy(true)
    setMessage(null)
    try {
      const r = await api.post('/shared-devices/act', { person: who.key, pin: value })
      startPerson(r.token, r.person)
      onDone()
    } catch (e) {
      setPin('')
      setMessage(errText(e) + (e?.body?.tries_left ? ' ' + e.body.tries_left + (e.body.tries_left === 1 ? ' try' : ' tries') + ' left.' : ''))
    } finally {
      setBusy(false)
    }
  }
  const press = d => { if (pin.length < 6) setPin(pin + d) }

  return (
    <div className="fixed inset-0 z-[70] bg-black/40 flex items-end sm:items-center justify-center p-3" data-testid="who-modal">
      <div className="w-full max-w-md bg-background rounded-2xl shadow-xl max-h-[85vh] overflow-y-auto">
        <div className="section-head px-4 py-3 flex items-center gap-2">
          <h2 className="text-base font-semibold flex-1">{who ? 'PIN for ' + who.name : 'Who is this?'}</h2>
          <button type="button" onClick={onClose} aria-label="Close" data-testid="who-close"
            className="w-12 h-12 -mr-2 flex items-center justify-center rounded-lg touch-manipulation hover:bg-muted">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-4 space-y-3">
          <p className="text-sm text-muted-foreground">
            {officeOnly
              ? 'A till PIN is enough for logging checks only. For this change, pick yourself and type your office PIN.'
              : 'This is a shared device. Pick your name and type your PIN before making a change. A till PIN logs checks; anything else needs your office PIN.'}
          </p>
          {!who && (
            isLoading ? <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Loading names</p>
              : error ? <p className="text-sm text-destructive">{errText(error)}</p>
              : people.length === 0 ? (
                <p className="text-sm" data-testid="who-nobody">
                  {officeOnly ? 'Nobody has set an office PIN yet. Each person sets their own in Settings on their own phone or computer.'
                    : 'Nobody here has a till PIN or an office PIN yet.'}
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {people.map(p => (
                    <button key={p.key} type="button" onClick={() => { setWho(p); setPin(''); setMessage(null) }}
                      data-testid="who-person" data-pin={p.pin}
                      className="min-h-[56px] px-3 rounded-xl border text-left touch-manipulation hover:bg-muted">
                      <span className="block text-sm font-medium truncate">{p.name}</span>
                      <span className="block text-[11px] text-muted-foreground">{p.pin === 'till' ? 'Till PIN' : 'Office PIN'}</span>
                    </button>
                  ))}
                </div>
              )
          )}
          {who && (
            <div className="space-y-3">
              <div className="flex justify-center gap-2" aria-label={pin.length + ' digits typed'} data-testid="who-dots">
                {[0, 1, 2, 3, 4, 5].map(i => (
                  <span key={i} className={cn('w-3.5 h-3.5 rounded-full border-2', i < pin.length ? 'bg-primary border-primary' : 'border-muted-foreground/40')} />
                ))}
              </div>
              {/* Typed from a keyboard too (a desk computer). */}
              {!IS_TOUCH && (
                <input type="password" inputMode="numeric" autoComplete="off" value={pin} autoFocus
                  onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  onKeyDown={e => { if (e.key === 'Enter') go() }}
                  aria-label="PIN" data-testid="who-pin"
                  className="sr-only" />
              )}
              {message && <p className="text-sm text-destructive text-center" data-testid="who-error">{message}</p>}
              <div className="grid grid-cols-3 gap-2">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(d => (
                  <button key={d} type="button" onClick={() => press(d)} data-testid={'who-key-' + d}
                    className="h-14 rounded-xl border text-xl font-semibold touch-manipulation hover:bg-muted">{d}</button>
                ))}
                <button type="button" onClick={() => setPin(pin.slice(0, -1))} aria-label="Delete a digit"
                  className="h-14 rounded-xl border flex items-center justify-center touch-manipulation hover:bg-muted"><Delete className="w-5 h-5" /></button>
                <button type="button" onClick={() => press('0')} data-testid="who-key-0"
                  className="h-14 rounded-xl border text-xl font-semibold touch-manipulation hover:bg-muted">0</button>
                <button type="button" onClick={() => go()} disabled={pin.length < 4 || busy} data-testid="who-ok"
                  className="h-14 rounded-xl bg-primary text-primary-foreground font-semibold touch-manipulation disabled:opacity-50 flex items-center justify-center">
                  {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : 'OK'}
                </button>
              </div>
              <button type="button" onClick={() => { setWho(null); setPin(''); setMessage(null) }} className={cn(btn, 'w-full')}>
                Not {who.name}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Settings: this device, and the group's shared devices ────────

export function SharedDeviceSettings() {
  const api = useApi()
  const qc = useQueryClient()
  const { device } = useSharedDevice()
  const { canView, canManage } = usePermission('settings')
  const { data: venues = [] } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const { data: devices = [] } = useQuery({ queryKey: ['shared-devices'], queryFn: () => api.get('/shared-devices'), enabled: canView })
  // This device as the server sees it: can_stop is Settings Manage or having shared it.
  const { data: here } = useQuery({ queryKey: ['shared-device-this', device?.id], queryFn: () => api.get('/shared-devices/this'), enabled: !!device })
  const [picked, setVenueId] = useState('')
  // It starts on the venue being worked at (the bar's), else the first one open to guests.
  const office = useOfficeVenue()
  const venueId = picked || office?.venueId || (venues.find(v => v.is_active) ?? venues[0])?.id || ''
  const [name, setName] = useState('')
  const [message, setMessage] = useState(null)   // what was just done
  const [asking, setAsking] = useState(null)     // the shared device being stopped

  const mark = useMutation({
    mutationFn: async () => api.post('/shared-devices', { venue_id: venueId, name: name.trim(), kind: inOfficeApp() ? 'office_app' : 'browser', push_address: await pushAddress().catch(() => null) }),
    onSuccess: r => { keepDevice(r.device, r.token); setName(''); setMessage('This device is now shared for ' + r.device.venue_name + '.'); qc.invalidateQueries({ queryKey: ['shared-devices'] }) },
    onMutate: () => setMessage(null),
  })
  const { logout, user } = useAuth0()
  const stop = useMutation({
    mutationFn: id => api.delete('/shared-devices/' + id),
    onMutate: () => setMessage(null),
    onSuccess: (r, id) => {
      setAsking(null)
      if (device?.id === id) { endPerson(); forgetDevice() }
      // Stopped here with nobody's PIN: sign out, so getting back in needs the
      // account's own sign-in (the Office app's logout is its auth.signOut).
      if (r?.sign_out) {
        setMessage('Stopped. Signing out.')
        try { localStorage.removeItem('maca_auth0_org_hint') } catch { /* ignore */ }
        offAtSignOut(api, user?.sub).finally(() => logout({ logoutParams: { returnTo: window.location.origin } }))
        return
      }
      setMessage('Stopped sharing it.')
      qc.invalidateQueries({ queryKey: ['shared-devices'] })
    },
  })

  return (
    <>
      <Section title="The device you are using" testid="shared-settings">
        {device ? (
          <>
            <p className="text-sm" data-testid="shared-this">
              Shared for <strong>{device.venue_name}</strong> as <strong>{device.name}</strong>. People say who they are with their PIN before
              any change on it, and Lock is always one tap.
            </p>
            {(canManage || here?.can_stop) && (asking === device.id
              ? <Ask title={'Stop sharing ' + device.name + '?'} text="People here won't be asked who they are any more. You may be signed out." yes="Yes, stop sharing"
                  busy={stop.isPending} error={stop.error} onYes={() => stop.mutate(device.id)} onNo={() => setAsking(null)} testid="shared-stop-ask" />
              : <Btn onClick={() => { stop.reset(); setAsking(device.id) }} data-testid="shared-stop">Stop sharing this device</Btn>)}
          </>
        ) : canManage ? (
          <>
            <p className="text-sm text-muted-foreground">
              For a tablet in the kitchen or a phone at the pass. Each change on it is made as the person who typed their PIN, not as you.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Venue"><Pick value={venueId} onChange={setVenueId} options={venues.map(v => ({ value: v.id, label: v.name }))} data-testid="shared-venue" /></Field>
              <Field label="A name for it">
                <input className={inputCls} value={name} maxLength={60} onChange={e => setName(e.target.value)} placeholder="Kitchen tablet" data-testid="shared-name" />
              </Field>
            </div>
            <ErrorNote error={mark.error} />
            <Btn kind="main" disabled={!venueId || !name.trim()} busy={mark.isPending} onClick={() => mark.mutate()} data-testid="shared-mark">
              <Tablet className="w-4 h-4" /> Share this device
            </Btn>
          </>
        ) : <p className="text-sm">This device isn&apos;t shared. Someone who can change Settings can share it.</p>}
        {message && <Note tone="done" testid="shared-message">{message}</Note>}
      </Section>

      {canView && devices.length > 0 && (
        <Section title="Every shared device" bodyClass="p-0">
          <ul className="divide-y bg-background">
            {devices.map(d => (
              <li key={d.id} className="px-4 py-2 space-y-2" data-testid="shared-device-row">
                <div className="flex items-center gap-3 min-h-[48px]">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold break-words">{d.name}{device?.id === d.id ? ', this device' : ''}</p>
                    <p className="text-sm text-muted-foreground break-words">{d.venue_name}{d.person_name ? '. ' + d.person_name + ' is on it' : ''}</p>
                  </div>
                  {(canManage || d.can_stop) && device?.id !== d.id && asking !== d.id && (
                    <Btn onClick={() => { stop.reset(); setAsking(d.id) }} data-testid="shared-device-stop">Stop sharing</Btn>
                  )}
                </div>
                {asking === d.id && device?.id !== d.id && (
                  <Ask title={'Stop sharing ' + d.name + '?'} text="People there won't be asked who they are any more." yes="Yes, stop sharing"
                    busy={stop.isPending} error={stop.error} onYes={() => stop.mutate(d.id)} onNo={() => setAsking(null)} testid="shared-device-stop-ask" />
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  )
}

export function OfficePinSettings() {
  const api = useApi()
  const qc = useQueryClient()
  const { device } = useSharedDevice()
  const { data } = useQuery({ queryKey: ['office-pin'], queryFn: () => api.get('/shared-devices/my-pin'), enabled: !device })
  const [pin, setPin] = useState('')
  const [again, setAgain] = useState('')
  const [message, setMessage] = useState(null)
  const [asking, setAsking] = useState(false)
  const save = useMutation({
    mutationFn: () => api.put('/shared-devices/my-pin', { pin }),
    onMutate: () => setMessage(null),
    onSuccess: () => { setPin(''); setAgain(''); setMessage('Your office PIN is saved.'); qc.invalidateQueries({ queryKey: ['office-pin'] }) },
  })
  const remove = useMutation({
    mutationFn: () => api.delete('/shared-devices/my-pin'),
    onMutate: () => setMessage(null),
    onSuccess: () => { setAsking(false); setMessage('Your office PIN is removed.'); qc.invalidateQueries({ queryKey: ['office-pin'] }) },
  })
  const field = cn(inputCls, 'text-lg tracking-widest')
  const digits = set => e => set(e.target.value.replace(/\D/g, '').slice(0, 6))
  const ok = /^\d{4,6}$/.test(pin) && pin === again
  const differ = pin.length >= 4 && again.length >= pin.length && pin !== again

  return (
    <Section title="Your office PIN" hint="4 to 6 digits. On a shared device you say who you are with it before a change, and it lets you do what your own login may do, never more. A till PIN is enough for logging checks." testid="office-pin">
      {device ? (
        <p className="text-sm">Set your own PIN on your own phone or computer, not on a shared device.</p>
      ) : (
        <>
          <p className="text-sm font-medium" data-testid="office-pin-state">{data?.set ? 'You have an office PIN.' : 'You have no office PIN yet.'}</p>
          <div className="grid grid-cols-2 gap-4">
            <Field label={data?.set ? 'A new PIN' : 'PIN'}>
              <input type="password" inputMode="numeric" autoComplete="new-password" value={pin} data-testid="office-pin-input" onChange={digits(setPin)} className={field} />
            </Field>
            <Field label="The same again" error={differ ? 'The two PINs differ.' : null}>
              <input type="password" inputMode="numeric" autoComplete="new-password" value={again} data-testid="office-pin-again" onChange={digits(setAgain)} className={field} />
            </Field>
          </div>
          <ErrorNote error={save.error} />
          {asking
            ? <Ask title="Remove your office PIN?" text="On a shared device you could then only log checks, with your till PIN." yes="Yes, remove it" busy={remove.isPending} error={remove.error}
                onYes={() => remove.mutate()} onNo={() => setAsking(false)} testid="office-pin-remove-ask" />
            : (
              <div className="flex flex-wrap gap-2">
                <Btn kind="main" disabled={!ok} busy={save.isPending} onClick={() => save.mutate()} data-testid="office-pin-save">Save the PIN</Btn>
                {data?.set && <Btn onClick={() => { remove.reset(); setAsking(true) }} data-testid="office-pin-remove">Remove my PIN</Btn>}
              </div>
            )}
        </>
      )}
      {message && <Note tone="done" testid="office-pin-message">{message}</Note>}
    </Section>
  )
}
