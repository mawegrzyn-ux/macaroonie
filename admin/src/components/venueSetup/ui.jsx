// src/components/venueSetup/ui.jsx
//
// Small parts the venue setup (pages/NewLocation.jsx and
// components/venueSetup/steps.jsx) shares: Pepper at work, how an area is set
// up, the time zones and currencies offered. Everything else is the kit's.

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { Segmented } from '@/components/kit'

export const TIMEZONES = [
  'Europe/London', 'Europe/Dublin', 'Europe/Warsaw', 'Europe/Paris', 'Europe/Berlin', 'Europe/Madrid', 'Europe/Rome',
  'Europe/Amsterdam', 'Europe/Stockholm', 'America/New_York', 'America/Chicago', 'America/Los_Angeles',
  'Asia/Dubai', 'Asia/Singapore', 'Australia/Sydney',
]

// The ones shared/storeOpening.js takes: any other is made GBP without a word, so they are picked, not typed.
export const CURRENCIES = ['GBP', 'EUR', 'USD', 'PLN', 'AED', 'SGD', 'AUD', 'CHF', 'SEK', 'NOK', 'DKK', 'CZK', 'HUF', 'RON', 'SAR',
  'QAR', 'KWD', 'BHD', 'OMR', 'INR', 'CAD', 'NZD', 'ZAR', 'TRY', 'EGP']
export function currencyWords(code) {
  try { return new Intl.DisplayNames('en-GB', { type: 'currency' }).of(code) + ' (' + code + ')' } catch { return code }
}

export const Spinner = () => <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />

const WORKING = ['Reading your venues', 'Working out what to copy', 'Checking what each part needs', 'Thinking about what to ask', 'Writing it up']

/** Pepper at work: a step takes up to a minute. */
export function Working({ what }) {
  const [i, setI] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setI(n => Math.min(n + 1, WORKING.length - 1)), 5000)
    return () => clearInterval(t)
  }, [])
  return (
    <div className="rounded-xl bg-muted p-5 flex items-center gap-4" role="status" aria-live="polite" data-testid="nl-working">
      <Loader2 className="w-6 h-6 animate-spin shrink-0" />
      <div className="min-w-0">
        <p className="font-semibold">{what || ASSISTANT_NAME + ' is working on it'}</p>
        <p className="text-sm text-muted-foreground">{WORKING[i]}. It can take up to a minute.</p>
      </div>
    </div>
  )
}

/** The ways an area can be set up, as choices. `from`: the venue it is copied from. */
export const MODE_WORDS = { copy: 'Copy', new: 'Set up', skip: 'Later' }

export function ModePick({ area, template, value, onChange, disabled }) {
  if (!area) return null
  return (
    <div>
      <Segmented label={area.label + ': how to set it up'} testid={'mode-' + area.key} value={value} onChange={onChange}
        disabled={disabled || !area.can_set_up}
        options={area.modes.filter(m => m !== 'copy' || template).map(m => ({ value: m, label: m === 'copy' ? 'Copy from ' + template.name : m === 'new' ? 'Set up here' : MODE_WORDS.skip }))} />
      {!area.can_set_up && <p className="text-sm text-muted-foreground mt-1">Your role can&apos;t set this up: it goes on the list for someone who can.</p>}
    </div>
  )
}
