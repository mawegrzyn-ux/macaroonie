// src/components/foodSafety/parts.jsx
//
// What the food safety panels are drawn with: a box for a temperature, the
// keypad it opens on a touch screen, and how a reading stands under it.

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, Check, Delete, Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { Btn, Modal, inputCls } from '@/components/kit'
import { boxValue } from './safetyWords'

// Food safety logs = View: readings are shown, nothing can be logged or
// changed (the API refuses it too). Use logs and corrects readings, deliveries
// and corrective actions; deleting a cooking reading and the setup (H&S
// settings) need Manage.
export function useFoodSafetyReadOnly() {
  return !usePermission('food_safety').canUse
}

/** The venue's time zone: a day and an hour here are the venue's, not the device's. */
export function useVenueZone(venueId) {
  const api = useApi()
  const { data = [] } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  return data.find(v => v.id === venueId)?.timezone
}

export const Spinner = () => <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-6" aria-label="Loading" />

// Some touch devices never bring up their own keyboard for a number box
// (seen on a Linux/Chrome tablet; the bookings covers stepper has the same
// answer): a touch screen gets this keypad instead.
const IS_TOUCH = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '±', '0', '.']

/** A keypad for a temperature: one decimal point, and ± for below zero.
 *  The first key takes the place of the number it opened with. */
export function TempKeypadModal({ label, initialValue, onConfirm, onClose }) {
  const [draft, setDraft] = useState(() => boxValue(initialValue))
  const [fresh, setFresh] = useState(true)
  function press(key) {
    const was = fresh ? '' : draft
    setFresh(false)
    if (key === '±') setDraft(was.startsWith('-') ? was.slice(1) : '-' + was)
    else if (key === '.') setDraft(was.includes('.') ? was : was === '' || was === '-' ? was + '0.' : was + '.')
    else if (was.length < 6) setDraft(was === '0' ? key : was === '-0' ? '-' + key : was + key)
  }
  const n = parseFloat(draft)
  const empty = Number.isNaN(n)
  return (
    <Modal title={label} onClose={onClose} dirty={false} testid="temp-keypad"
      footer={<>
        {/* The figure it opened with is only where the box stood: nobody has read it off a thermometer yet. */}
        <Btn kind="main" className="h-14 text-base flex-1" disabled={fresh} onClick={() => onConfirm(empty ? null : n)} data-testid="temp-keypad-ok">{fresh ? 'Type the temperature' : empty ? 'Leave it empty' : 'Use ' + n + '°C'}</Btn>
        <Btn className="h-14" onClick={onClose}>Cancel</Btn>
      </>}>
      <div className="max-w-xs mx-auto space-y-3">
        <p className={cn('text-center text-3xl font-bold tabular-nums min-h-[3.5rem] flex items-center justify-center rounded-xl bg-muted', fresh && 'text-muted-foreground')}>
          {draft === '' ? '' : draft + '°C'}
        </p>
        <div className="grid grid-cols-3 gap-2">
          {KEYS.map(k => (
            <Btn key={k} className="h-14 text-xl tabular-nums" aria-label={k === '±' ? 'Below zero' : k === '.' ? 'Point' : k} onClick={() => press(k)}>{k}</Btn>
          ))}
          <Btn className="h-14 col-span-3" onClick={() => { setFresh(false); setDraft(d => d.slice(0, -1)) }}>
            <Delete className="w-5 h-5" /> Take off the last number
          </Btn>
        </div>
      </div>
    </Modal>
  )
}

// How a reading's box looks: dashed and quiet until it is logged, solid after.
const LOOKS = {
  none: 'border-dashed border-muted-foreground/60 bg-muted/60 text-muted-foreground font-normal',
  saving: 'text-muted-foreground font-semibold',
  kept: 'font-semibold',
  logged: 'border-emerald-600 bg-emerald-50 font-bold',
  out: 'border-red-500 bg-red-50 text-red-700 font-bold',
  fixed: 'border-amber-500 bg-amber-50 text-amber-800 font-bold',
  failed: 'border-red-500 bg-background text-red-700 font-semibold',
}
const WORDS = { logged: 'text-emerald-700', out: 'text-red-700', failed: 'text-red-700', fixed: 'text-amber-800' }

/** The word under a reading, with its sign: Not logged, Logged, Out of range. */
export function StateWord({ state, children }) {
  const Icon = { logged: Check, fixed: Check, out: AlertTriangle, failed: AlertTriangle }[state.key]
  return (
    <span className={cn('inline-flex items-center gap-1 text-[13px] font-medium', WORDS[state.key] || 'text-muted-foreground')} data-state={state.key} role="status">
      {Icon && <Icon className="w-3.5 h-3.5 shrink-0" />}{children ?? state.word}
    </span>
  )
}

/** A reading nobody here may change: the same look, with no box to type in. */
export function ReadingShown({ state, value }) {
  return (
    <span className={cn('inline-flex items-center justify-center h-12 w-20 rounded-lg border text-sm tabular-nums', LOOKS[state.key])}>
      {state.key === 'none' ? 'None' : value + '°'}
    </span>
  )
}

/**
 * A box for a temperature. Typed on a keyboard it gives onType() for each
 * change, onBlur() on leaving and onEnter() for Enter (it leaves the box when
 * there is none); on a touch screen a tap opens the keypad, and its answer
 * comes through onSet(). The wheel leaves the box: it scrolls the page, and
 * would otherwise turn the temperature of the box last tapped.
 */
export function TempBox({ value, state, onType, onBlur, onEnter, onSet, label, className, testid, disabled }) {
  const [open, setOpen] = useState(false)
  const look = state ? LOOKS[state.key] : ''
  if (IS_TOUCH) {
    return (
      <>
        <Btn onClick={() => setOpen(true)} disabled={disabled} data-testid={testid} aria-label={label + ': ' + (value === '' ? 'empty' : value + '°C')}
          className={cn('px-1 h-12 tabular-nums text-base', look, className)}>
          {value === '' ? 'Enter' : value + '°'}
        </Btn>
        {open && <TempKeypadModal label={label} initialValue={value} onClose={() => setOpen(false)}
          onConfirm={n => { onSet(n == null ? '' : String(n)); setOpen(false) }} />}
      </>
    )
  }
  return (
    <input type="number" step="0.1" inputMode="decimal" value={value} aria-label={label + ' in °C'} data-testid={testid} disabled={disabled}
      onChange={e => onType(e.target.value)} onBlur={onBlur}
      onWheel={e => e.currentTarget.blur()}
      onKeyDown={e => { if (e.key === 'Enter' && (onEnter || onBlur)) { e.preventDefault(); if (onEnter) onEnter(); else e.currentTarget.blur() } }}
      className={cn(inputCls, 'px-1 h-12 text-center tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none', look, className)} />
  )
}
