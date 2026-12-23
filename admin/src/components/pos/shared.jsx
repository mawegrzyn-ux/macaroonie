// src/components/pos/shared.jsx
//
// What the Store tech pages and the till's designers share (docs/POS.md): the
// venue and its setup, a form over the server's copy with its Save, the
// window that adds or changes one thing on a list, several of a list picked
// with a tap, a fold, a colour. Everything plainer is the office kit's:
// import it from '@/components/kit'.

import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Check as Tick, ChevronDown, ChevronRight } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Ask, Btn as KitBtn, ErrorNote as KitError, Modal as KitModal, SaveRow } from '@/components/kit'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { usePageVenue } from '@/components/layout/venue'
import { useShellLeave } from '@/components/layout/leaveGuard'
import { carry } from './tillWords'

// PosSetup.jsx still takes these two from here, and the kiosk demo its button.
export { PageHeader, ErrorNote } from '@/components/kit'
const KIND = { primary: 'main', danger: 'danger' }
export const Btn = ({ variant, ...props }) => <KitBtn kind={KIND[variant] || 'plain'} {...props} />

export const money = p => (Number(p) < 0 ? '−' : '') + '£' + (Math.abs(Number(p) || 0) / 100).toFixed(2)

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

/** Everything the setup page shows for one venue (GET /pos/venues/:id/setup). */
export function usePosSetup(venueId) {
  const api = useApi()
  return useQuery({ queryKey: ['pos-setup', venueId], queryFn: () => api.get(`/pos/venues/${venueId}/setup`), enabled: !!venueId })
}

/**
 * A form over the server's copy (`saved`, the same object while nothing
 * changed): { form, set(patch), dirty, reset() }. What was typed stays when a
 * fresh copy arrives, after a save or because someone else changed something
 * (carry() in tillWords.js).
 */
export function useDraft(saved) {
  const [at, setAt] = useState({ base: saved, draft: saved })
  let now = at
  if (at.base !== saved) {
    now = { base: saved, draft: carry(at.base, at.draft, saved) }
    setAt(now)
  }
  return {
    form: now.draft,
    set: patch => setAt(s => ({ ...s, draft: { ...s.draft, ...(typeof patch === 'function' ? patch(s.draft) : patch) } })),
    dirty: JSON.stringify(now.draft) !== JSON.stringify(now.base),
    reset: () => setAt(s => ({ ...s, draft: s.base })),
  }
}

/**
 * The Save of a useDraft() form: SaveRow, with Discard changes beside it.
 * `save` is the mutation, whose onSuccess waits for the fresh copy; it is sent
 * the form. What was typed while it saved is Not saved yet, never Saved.
 * `quiet`: nothing is shown until there is something to save.
 */
export function DraftSave({ draft, save, label, refused, quiet = false, testid }) {
  const { dirty } = draft
  const { isSuccess, reset } = save
  useEffect(() => { if (isSuccess && dirty) reset() }, [isSuccess, dirty]) // eslint-disable-line react-hooks/exhaustive-deps
  if (quiet && !dirty && save.isIdle) return null
  return (
    <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate(draft.form)} label={label} disabled={!!refused} testid={testid}
      refused={refused && <span className="text-amber-800">{refused}</span>}>
      {dirty && !save.isPending && <KitBtn onClick={draft.reset}>Discard changes</KitBtn>}
    </SaveRow>
  )
}

/** A link in a page's words to another page. It asks first when something here isn't saved. */
export function GoTo({ to, children }) {
  const leave = useShellLeave()
  return <Link to={to} onClick={leave.link(to)} className="font-medium text-foreground underline">{children}</Link>
}

/**
 * The window that adds or changes one thing on a Store tech list. `problem`
 * is what stops the save, in words, beside the button; `isNew` can be saved
 * as it opens. `remove`: { label, title, text, yes, mutation }, a button at
 * the end that asks first. Why a save was refused goes once something is
 * changed: it was about what stood there then. Nothing can be typed while it saves, so nothing is
 * lost as it closes.
 */
export function EditWindow({ title, isNew, dirty, problem, save, onSave, saveLabel, remove, onClose, wide, testid, saveTestid, children }) {
  const [asking, setAsking] = useState(false)
  const busy = save.isPending || !!remove?.mutation.isPending
  return (
    <KitModal title={title} onClose={onClose} dirty={dirty} wide={wide} testid={testid}
      footer={<>
        {save.error && !problem && <div className="basis-full"><KitError error={save.error} /></div>}
        <KitBtn kind="main" busy={save.isPending} disabled={!!problem || busy || (!isNew && !dirty)} onClick={onSave} data-testid={saveTestid}>{saveLabel || (isNew ? 'Add' : 'Save changes')}</KitBtn>
        <KitBtn onClick={onClose}>Cancel</KitBtn>
        {problem && (dirty || !isNew) && <span className="basis-40 flex-1 self-center text-sm text-amber-800" role="status" data-testid="window-problem">{problem}</span>}
      </>}>
      <div onChange={() => { if (save.isError) save.reset() }}><ReadOnlyFieldset disabled={busy} className="space-y-5">{children}</ReadOnlyFieldset></div>
      {remove && (asking
        ? <Ask title={remove.title} text={remove.text} yes={remove.yes} busy={remove.mutation.isPending} error={remove.mutation.error}
            onYes={() => remove.mutation.mutate()} onNo={() => { remove.mutation.reset(); setAsking(false) }} testid="window-remove" />
        : <KitBtn onClick={() => setAsking(true)} disabled={busy} className="text-red-700">{remove.label}</KitBtn>)}
    </KitModal>
  )
}

/** Several of a list, each on or off with a tap: options [{ value, label, hint }]. The ones on are ink, as every choice in the office. */
export function Picks({ options, value, onToggle, label, disabled, testid }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
      {options.map(({ value: v, label: words, hint, data }) => {
        const on = value.includes(v)
        return (
          <KitBtn key={v} aria-pressed={on} disabled={disabled} onClick={() => onToggle(v)} data-testid={testid} {...data}
            className={cn('max-w-full h-auto min-h-[48px] py-1.5 text-left', on && 'bg-foreground text-background border-foreground hover:bg-foreground office:hover:bg-foreground')}>
            {on && <Tick className="w-4 h-4 shrink-0" />}<span className="min-w-0 break-words">{words}{hint && <span className={cn('font-normal', on ? 'opacity-90' : 'text-muted-foreground')}> {hint}</span>}</span>
          </KitBtn>
        )
      })}
    </div>
  )
}

const opened = new Set()
/**
 * Settings rarely needed: their name and what they are set to, folded until
 * tapped. What was opened stays open on the next one, for as long as the page
 * is. Not a <button>: people with View open it inside a disabled fieldset.
 */
export function Fold({ id, title, says, children, testid }) {
  const [open, setOpen] = useState(() => opened.has(id))
  const toggle = () => { if (open) opened.delete(id); else opened.add(id); setOpen(!open) }
  return (
    <section className="rounded-xl border bg-background" data-testid={testid}>
      <div role="button" tabIndex={0} aria-expanded={open} onClick={toggle}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle() } }}
        className="flex items-center gap-2 px-3 py-2 min-h-[52px] cursor-pointer select-none touch-manipulation rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-extrabold">{title}</span>
          {says && !open && <span className="block text-sm text-muted-foreground break-words">{says}</span>}
        </span>
        {open ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" /> : <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />}
      </div>
      {open && <div className="px-3 pb-3 space-y-4">{children}</div>}
    </section>
  )
}

/** Colour swatches for till buttons (null = default). */
const TILL_COLOURS = ['#2563eb', '#16a34a', '#d97706', '#dc2626', '#7c3aed', '#0891b2', '#db2777', '#4b5563']

/**
 * A colour from a few swatches (the till's colours unless `swatches` says
 * otherwise), or none. custom: also a colour of your own (the device's
 * colour picker), shown ringed when the colour in use isn't a swatch.
 */
export function ColourPick({ value, onChange, swatches = TILL_COLOURS, custom = false, noneLabel = 'None', testid }) {
  const own = !!value && !swatches.includes(value)
  const ring = on => on && 'ring-2 ring-offset-2 ring-foreground'
  return (
    <div className="flex flex-wrap gap-2.5" data-testid={testid} data-value={value || ''}>
      <KitBtn onClick={() => onChange(null)} aria-label="No colour" aria-pressed={!value} data-k="none" className={cn('min-w-[48px] px-2', ring(!value))}>{noneLabel}</KitBtn>
      {swatches.map(c => (
        // kit-ok: a colour is its own button
        <button key={c} type="button" onClick={() => onChange(c)} aria-label={'Colour ' + c} aria-pressed={value === c} data-k={c}
          style={{ background: c }} className={cn('w-12 h-12 rounded-lg border touch-manipulation disabled:opacity-50', ring(value === c))} />
      ))}
      {custom && (
        <label title="A colour of your own" data-testid={testid ? testid + '-own' : undefined}
          className={cn('relative w-12 h-12 rounded-lg border overflow-hidden cursor-pointer touch-manipulation', ring(own))}
          style={{ background: own ? value : 'conic-gradient(#ef4444, #f59e0b, #22c55e, #06b6d4, #3b82f6, #a855f7, #ef4444)' }}>
          <input type="color" value={value || '#000000'} onChange={e => onChange(e.target.value.toLowerCase())} aria-label="A colour of your own"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
        </label>
      )}
    </div>
  )
}
