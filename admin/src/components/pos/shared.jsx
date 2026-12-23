// src/components/pos/shared.jsx
//
// Building blocks for the Till (POS) admin pages: Store tech, Floor plan,
// Till reports (docs/POS.md). The generic pieces (Modal, Field, sortable
// rows, delete confirm) come from the staff pages' shared file.

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn as KitBtn, Check, inputCls } from '@/components/kit'
import { agoText } from '@shared/techBoard.js'
import { useOfficeVenue, usePageVenue } from '@/components/layout/venue'

// The plain parts are the office kit's (components/kit): new code imports them from there.
export { PageHeader, Modal, Field, inputCls, ErrorNote, ConfirmDelete, SortableRows, Segmented, Section, PageLink, NumberBox } from '@/components/kit'
export const Toggle = Check

const KIND = { primary: 'main', danger: 'danger' }
export const Btn = ({ variant, ...props }) => <KitBtn kind={KIND[variant] || 'plain'} {...props} />

export const money = p => (Number(p) < 0 ? '−' : '') + '£' + (Math.abs(Number(p) || 0) / 100).toFixed(2)
export const pct = n => (Number(n) || 0).toLocaleString('en-GB', { maximumFractionDigits: 2 }) + '%'

/** The venue the till pages work on, remembered per browser. */
export function usePosVenues() {
  const api = useApi()
  const { data: venues = [], isLoading } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  return { venues, isLoading }
}

/** The venue the page works at (components/layout/venue.jsx, with its options). */
export function usePosVenue(opts) {
  const { venues, isLoading } = usePosVenues()
  const [venueId, setVenueId] = usePageVenue(venues, { ...opts, storageKey: 'maca_pos_venue' })
  return { venues, venueId, setVenueId, venue: venues.find(v => v.id === venueId), isLoading }
}

// Outside the office only: there the bar above the page has the venue (layout/WhereBar.jsx).
export function VenueSelect({ venues, venueId, onChange }) {
  if (useOfficeVenue() || venues.length < 2) return null
  return (
    <select value={venueId} onChange={e => onChange(e.target.value)} aria-label="Venue"
      className={cn(inputCls, 'w-auto')}>
      {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
    </select>
  )
}

/** Everything the setup page shows for one venue (GET /pos/venues/:id/setup). */
export function usePosSetup(venueId) {
  const api = useApi()
  return useQuery({ queryKey: ['pos-setup', venueId], queryFn: () => api.get(`/pos/venues/${venueId}/setup`), enabled: !!venueId })
}

/**
 * One setting in its own outlined block (Store tech's setup windows and
 * sections): the question big and bold, then the control, then the hint in
 * smaller muted words. Pass `group` when the block holds buttons (Segmented,
 * chips): a <label> forwards a tap on its words to the first button inside.
 */
export function Setting({ label, hint, children, group, testid, className }) {
  const Tag = group ? 'div' : 'label'
  return (
    <Tag className={cn('block rounded-xl border bg-background p-3 sm:p-4 space-y-2', className)} data-testid={testid} data-setting=""
      {...(group ? { role: 'group', 'aria-label': typeof label === 'string' ? label : undefined } : {})}>
      <span className="block text-base font-semibold leading-snug">{label}</span>
      {children}
      {hint && <span className="block text-sm text-muted-foreground">{hint}</span>}
    </Tag>
  )
}

/** A switch as its own outlined block (Setting's look), the whole block tappable. */
export function SettingToggle({ label, hint, checked, onChange, disabled, testid, className }) {
  return (
    <label className={cn('flex items-start gap-3 rounded-xl border bg-background p-3 sm:p-4 min-h-[48px] cursor-pointer touch-manipulation', disabled && 'opacity-50', className)} data-setting="">
      <input type="checkbox" checked={!!checked} disabled={disabled} onChange={e => onChange(e.target.checked)} className="w-6 h-6 mt-0.5 shrink-0" data-testid={testid} />
      <span className="min-w-0">
        <span className="block text-base font-semibold leading-snug">{label}</span>
        {hint && <span className="block text-sm text-muted-foreground mt-1">{hint}</span>}
      </span>
    </label>
  )
}

/** Colour swatches for till buttons (null = default). */
export const TILL_COLOURS = ['#2563eb', '#16a34a', '#d97706', '#dc2626', '#7c3aed', '#0891b2', '#db2777', '#4b5563']

/**
 * A colour from a few swatches (the till's colours unless `swatches` says
 * otherwise), or none. custom: also a colour of your own (the device's
 * colour picker), shown ringed when the colour in use isn't a swatch.
 */
export function ColourPick({ value, onChange, swatches = TILL_COLOURS, custom = false, noneLabel = 'None', testid }) {
  const own = !!value && !swatches.includes(value)
  return (
    <div className="flex flex-wrap gap-2" data-testid={testid} data-value={value || ''}>
      <button type="button" onClick={() => onChange(null)} aria-label="No colour" aria-pressed={!value} data-k="none"
        className={cn('w-12 h-12 rounded-lg border text-xs touch-manipulation', !value && 'ring-2 ring-primary')}>{noneLabel}</button>
      {swatches.map(c => (
        <button key={c} type="button" onClick={() => onChange(c)} aria-label={'Colour ' + c} aria-pressed={value === c} data-k={c}
          style={{ background: c }} className={cn('w-12 h-12 rounded-lg border touch-manipulation', value === c && 'ring-2 ring-offset-2 ring-primary')} />
      ))}
      {custom && (
        <label title="A colour of your own" data-testid={testid ? testid + '-own' : undefined}
          className={cn('relative w-12 h-12 rounded-lg border overflow-hidden cursor-pointer touch-manipulation', own && 'ring-2 ring-offset-2 ring-primary')}
          style={{ background: own ? value : 'conic-gradient(#ef4444, #f59e0b, #22c55e, #06b6d4, #3b82f6, #a855f7, #ef4444)' }}>
          <input type="color" value={value || '#000000'} onChange={e => onChange(e.target.value.toLowerCase())} aria-label="A colour of your own"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
        </label>
      )}
    </div>
  )
}

/** "3 min ago" style time (shared/techBoard.js agoText(), as the Tech board and menu screens say it). */
export function ago(iso) {
  return agoText(iso)
}
