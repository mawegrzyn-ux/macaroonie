// src/components/venueSetup/steps.jsx
//
// The New venue page's steps (pages/NewLocation.jsx). Each step edits part of
// the opening's plan (routes/storeOpenings.js, shared/storeOpening.js) and
// saves it with Save and continue (PATCH: overrides for the venue's details
// and each area's way, settings for an area's whole settings). A step tells
// the page whether it holds changes not saved (useGuard), so moving to
// another step can offer to save them first and leaving the page asks.
//
//   VenueStep    name, address, opening date; behind one button what has a
//                good default (web address, time zone, currency, the venue it
//                starts from). Pepper can fill the steps in from a description
//   BrandStep    the group's brand (Brand & theme's own sections) and, for a
//                later venue, its web page's own look (a theme kit)
//   MenuStep     a menu read from photos or a PDF, or the group's menus
//   HoursStep    opening days and their booking times
//   TablesStep   rooms and tables, booking rules
//   RestStep     every other area: copy, set up or later; devices
//   CheckStep    what creating it will do, then Create
//
// What a step holds is useStepDraft(): the opening's fresh copy (a colleague,
// Pepper, another part's save) comes in under what was typed, never over it.
// What the page says is setupWords.js.

import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import {
  Plus, Copy, Check as Tick, X, Lock, Search, Sparkles, AlertTriangle, ChevronRight,
} from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { useLeaveQuestion, useUnsavedWork } from '@/components/layout/leaveGuard'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { BrandIdentitySection, BrandThemeSection } from '@/components/website/brand'
import { ThemeMakerButton, KitPreview, KitSwatches, useBrandKit } from '@/components/themes/ThemeMaker'
import { useWebsiteNames } from '@/components/website-builder/siteNames'
import { MenuImport } from '@/components/menus/MenuImport'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { AREA_BY_KEY, DAY_NAMES } from '@shared/storeOpening.js'
import {
  Ask, Btn, Check, Chip, ConfirmDelete, DateButton, ErrorNote, Field, IconBtn, Note, NumberBox, Pick, Section, Segmented, Switch,
  btnCls, inputCls,
} from '@/components/kit'
import { ModePick, MODE_WORDS, Spinner, TIMEZONES, CURRENCIES, currencyWords } from './ui'
import {
  OWN_STEP, addressFrom, dayWords, defaultsLine, hoursProblem, isEmail, isNamed, plural, rulesProblem, setupName, tablesProblem, typedAddress,
} from './setupWords'

const WEEK = [1, 2, 3, 4, 5, 6, 0]
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const areaOf = (o, key) => o.areas.find(a => a.key === key)

/** Tells the page about this step's unsaved changes and how to save them. `apart`: a part that saves by itself holds something typed, which `save` doesn't cover. */
function useGuard(guard, dirty, save, apart = false) {
  useUnsavedWork(dirty)
  useEffect(() => {
    if (guard) guard.current = { dirty, save, apart }
  })
  useEffect(() => () => { if (guard) guard.current = null }, [guard])
}

/**
 * What a step holds, field by field. read(o) gives the kept copy; when the
 * opening changes under the step, a field the person hasn't touched takes the
 * new value and one they have keeps theirs.
 */
function useStepDraft(o, read) {
  const [held, setHeld] = useState(() => { const base = read(o); return { stamp: o.updated_at, base, f: base } })
  let now = held
  if (held.stamp !== o.updated_at) {
    const base = read(o)
    now = { stamp: o.updated_at, base, f: Object.fromEntries(Object.keys(base).map(k => [k, same(held.f[k], held.base[k]) ? base[k] : held.f[k]])) }
    setHeld(now)
  }
  const set = patch => setHeld(h => ({ ...h, f: { ...h.f, ...(typeof patch === 'function' ? patch(h.f) : patch) } }))
  return { f: now.f, base: now.base, set, dirty: !same(now.f, now.base) }
}

/**
 * Saves a step. `problem` (a sentence) is what would be lost or refused: Save
 * says it beside the button and sends nothing.
 */
function useStepSave(patch, onNext, problem = null) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [tried, setTried] = useState(false)
  const run = async (body, next = true) => {
    setTried(true)
    if (problem) return false
    setSaving(true)
    setError(null)
    try {
      if (body) await patch(body)
      if (next) onNext?.()
      return true
    } catch (e) {
      setError(e)
      return false
    } finally {
      setSaving(false)
    }
  }
  return { saving, error: tried && problem ? { message: problem } : error, run }
}

/** A step's frame: its tile, and Save and continue with Back, always in sight with why a save was refused. */
function StepFrame({ title, intro, children, dirty, saving, error, onSave, onNext, onBack, readOnly, locked = readOnly || saving, testid }) {
  return (
    <div data-testid={testid}>
      <Section title={title} hint={intro}>
        <ReadOnlyFieldset disabled={locked}>{children}</ReadOnlyFieldset>
      </Section>
      {/* As far below the edge as the page is padded, so nothing shows under it. */}
      <div className="sticky -bottom-10 z-10 bg-page pt-3 pb-3 space-y-2">
        <ErrorNote error={error} />
        <div className="flex flex-wrap items-center gap-2">
          {readOnly
            ? <Btn onClick={onNext} data-testid="wz-next">Next</Btn>
            : <Btn kind="main" busy={saving} onClick={onSave} data-testid="wz-next">{dirty ? 'Save and continue' : 'Continue'}</Btn>}
          {onBack && <Btn onClick={onBack} disabled={saving} data-testid="wz-back">Back</Btn>}
          {dirty && !readOnly && !saving && <span className="text-sm text-amber-800" role="status">Not saved yet</span>}
        </div>
      </div>
    </div>
  )
}

const Locked = ({ children }) => <p className="text-sm text-muted-foreground flex gap-2"><Lock className="w-4 h-4 mt-0.5 shrink-0" /><span>{children}</span></p>
const Sub = ({ children }) => <h3 className="text-base font-extrabold">{children}</h3>
/** A rule as a sentence with its boxes among the words. */
const Says = ({ children }) => <div className="flex flex-wrap items-center gap-x-2 gap-y-2 text-base">{children}</div>

// ── 1. The venue ────────────────────────────────────────────────

const LOCATION_KEYS = ['address_line1', 'address_line2', 'city', 'postcode', 'country', 'phone', 'email']

const readVenue = o => ({
  name: isNamed(o) ? o.plan.venue.name : '', slug: o.plan.venue.slug === 'new-location' ? '' : o.plan.venue.slug,
  timezone: o.plan.venue.timezone, currency: o.plan.venue.currency,
  opening_date: o.plan.opening_date || '', template_venue_id: o.plan.template_venue_id || '',
  ...Object.fromEntries(LOCATION_KEYS.map(k => [k, o.plan.location[k] || ''])),
})

export function VenueStep({ o, venues, readOnly, patch, guard, onNext, ai, onDescribe, describing, told, setTold }) {
  const { f, base, set, dirty } = useStepDraft(o, readVenue)
  const [slugTouched, setSlugTouched] = useState(false)
  const [dated, setDated] = useState(false)          // On a date was picked, with no date yet
  const [more, setMore] = useState(false)
  const onDate = dated || !!f.opening_date
  const problem = !f.name.trim() ? 'Give the venue a name.'
    : onDate && !f.opening_date ? 'Pick the opening date, or choose It is open now.'
    : f.email.trim() && !isEmail(f.email) ? 'That email address isn\'t complete. Put it right, or leave it blank for now.' : null
  const { saving, error, run } = useStepSave(patch, onNext, problem)
  const put = k => e => set({ [k]: e.target.value })
  // The web address follows the name until it is typed itself.
  const setName = e => {
    const name = e.target.value
    set(x => ({ name, ...(!slugTouched && (!x.slug || x.slug === addressFrom(x.name)) ? { slug: addressFrom(name) } : {}) }))
  }
  const body = () => {
    const venue = {}, location = {}, overrides = {}
    if (f.name.trim() !== base.name) venue.name = f.name.trim()
    if (f.slug !== base.slug && f.slug) venue.slug = f.slug
    for (const k of ['timezone', 'currency']) if (f[k] !== base[k]) venue[k] = f[k]
    for (const k of LOCATION_KEYS) if (f[k] !== base[k]) location[k] = f[k]
    if (Object.keys(venue).length) overrides.venue = venue
    if (Object.keys(location).length) overrides.location = location
    if (f.opening_date !== base.opening_date) overrides.opening_date = f.opening_date || null
    if (f.template_venue_id !== base.template_venue_id) {
      overrides.template_venue_id = f.template_venue_id || null
      // Starting like another venue copies what it can; from scratch sets up new.
      overrides.modes = Object.fromEntries(['booking_rules', 'website', 'ordering', 'till', 'cash'].map(k => [k, f.template_venue_id ? null : 'new']))
    }
    return Object.keys(overrides).length ? { overrides } : null
  }
  useGuard(guard, dirty, () => run(body(), false))

  const box = (k, label, props = {}) => (
    <Field label={label}><input value={f[k]} onChange={put(k)} className={inputCls} data-testid={'wz-' + k} maxLength={120} {...props} /></Field>
  )
  const zones = TIMEZONES.includes(f.timezone) ? TIMEZONES : [f.timezone, ...TIMEZONES]
  const money = CURRENCIES.includes(f.currency) ? CURRENCIES : [f.currency, ...CURRENCIES]
  const taken = o.plan.venue.slug_final && o.plan.venue.slug_final !== o.plan.venue.slug && f.slug === o.plan.venue.slug ? o.plan.venue.slug_final : null
  const template = venues.find(v => v.id === f.template_venue_id)
  return (
    <div className="space-y-4">
      {ai?.can_chat && <DescribeCard o={o} told={told} setTold={setTold} readOnly={readOnly} onDescribe={onDescribe} busy={describing} />}
      <StepFrame title="The venue" testid="wz-step-venue" readOnly={readOnly} onNext={onNext}
        intro="Only the name is needed now. Leave blank what you don't know yet."
        dirty={dirty} saving={saving} error={error} onSave={() => run(body())}>
        <div className="space-y-6">
          <Field label="Name" hint="What staff and guests call it.">
            <input value={f.name} onChange={setName} placeholder="e.g. Wingvibes Leeds" autoFocus={!f.name} maxLength={120} className={inputCls} data-testid="wz-name" />
          </Field>

          <div className="space-y-3">
            <Sub>When it opens</Sub>
            <div className="flex flex-wrap items-center gap-3">
              <Segmented label="When it opens" value={onDate ? 'date' : 'now'}
                options={[{ value: 'now', label: 'It is open now' }, { value: 'date', label: 'On a date' }]}
                onChange={v => { setDated(v === 'date'); if (v === 'now') set({ opening_date: '' }) }} />
              {onDate && <DateButton label="Opening date" value={f.opening_date} min={format(new Date(), 'yyyy-MM-dd')} onChange={v => set({ opening_date: v })} />}
            </div>
            <p className="text-sm text-muted-foreground">
              {onDate ? 'Guests can\'t book a table before that day. Not sure of it yet? Pick your best guess: you can move it later in Booking hours.'
                : 'Guests can book a table as soon as you create it.'}
            </p>
          </div>

          <div className="space-y-3">
            <Sub>Where it is</Sub>
            <p className="text-sm text-muted-foreground">For its receipts and its page on your website. You can add it later: in Website, pick the venue, then Find us.</p>
            <div className="grid sm:grid-cols-2 gap-4">
              {box('address_line1', 'Address')}
              {box('address_line2', 'Address, second line')}
              {box('city', 'Town or city')}
              {box('postcode', 'Postcode', { maxLength: 20 })}
              {box('country', 'Country', { maxLength: 60 })}
              {box('phone', 'Phone', { type: 'tel', inputMode: 'tel', maxLength: 40 })}
              <div className="sm:col-span-2">{box('email', 'Email', { type: 'email' })}</div>
            </div>
          </div>

          <div className="space-y-3">
            <Sub>Already filled in</Sub>
            <p className="text-sm">
              {template ? 'It starts as a copy of ' + template.name + '. ' : ''}{defaultsLine({ ...f, slug: taken || f.slug })}
            </p>
            {!more ? <Btn onClick={() => setMore(true)} aria-expanded={false} data-testid="wz-more">Change these</Btn> : (
              <div className="grid sm:grid-cols-2 gap-4">
                <Field label="End of its web address" hint="Small letters, numbers and hyphens."
                  error={taken ? 'Another venue has this one, so it will be ' + taken + '.' : null}>
                  <input value={f.slug} onChange={e => { setSlugTouched(true); set({ slug: typedAddress(e.target.value) }) }} className={inputCls} data-testid="wz-slug" placeholder="leeds" />
                </Field>
                {venues.length > 0 && (
                  <Field label="Start from" hint="Another choice here changes what every step starts with.">
                    <Pick label="Start from" value={f.template_venue_id} onChange={v => set({ template_venue_id: v })} className="w-full" data-testid="wz-template"
                      options={[{ value: '', label: 'Scratch' }, ...venues.map(v => ({ value: v.id, label: 'A copy of ' + v.name }))]} />
                  </Field>
                )}
                <Field label="Time zone">
                  <Pick label="Time zone" value={f.timezone} onChange={v => set({ timezone: v })} className="w-full" options={zones.map(z => ({ value: z, label: z.replace(/_/g, ' ') }))} />
                </Field>
                <Field label="Currency">
                  <Pick label="Currency" value={f.currency} onChange={v => set({ currency: v })} className="w-full" data-testid="wz-currency" options={money.map(c => ({ value: c, label: currencyWords(c) }))} />
                </Field>
              </div>
            )}
          </div>
        </div>
      </StepFrame>
    </div>
  )
}

/** Pepper's optional help: a description fills in the steps. `told`: what is typed and not sent, which the page holds, so another step doesn't drop it. */
function DescribeCard({ o, told, setTold, readOnly, onDescribe, busy }) {
  const [open, setOpen] = useState(told !== null)
  const text = told ?? o.input ?? ''
  return (
    <div className="rounded-xl border px-4 py-3 space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm flex-1 min-w-[14rem]">
          {o.input ? ASSISTANT_NAME + ' filled in the steps from what you told it. What you set yourself stays as you set it.'
            : 'If you like, describe the venue to ' + ASSISTANT_NAME + ' and it fills in the steps for you to check.'}
        </p>
        <Btn onClick={() => setOpen(v => !v)} aria-expanded={open} data-testid="wz-describe-open">
          <Sparkles className="w-4 h-4" /> {open ? 'Hide' : o.input ? 'See or change it' : 'Describe it to ' + ASSISTANT_NAME}
        </Btn>
      </div>
      {open && (
        <div className="space-y-3">
          <Field label="In a few sentences: where it is, how big, what it is like">
            <textarea value={text} onChange={e => setTold(e.target.value)} rows={4} maxLength={6000} disabled={readOnly || busy} data-testid="wz-describe"
              placeholder="For example: a new store in Leeds city centre like our busiest one, about 80 seats, two tills and two kiosks, opening 1 December."
              className={cn(inputCls, 'h-auto py-2 resize-y')} />
          </Field>
          <Btn kind="next" busy={busy} disabled={readOnly || text.trim().length < 10} onClick={() => onDescribe(text.trim())} data-testid="wz-describe-send">Fill in the steps</Btn>
        </div>
      )}
    </div>
  )
}

// ── 2. Brand & theme ────────────────────────────────────────────

export function BrandStep({ o, venues, readOnly, patch, guard, onNext, onBack }) {
  const website = usePermission('website')
  const brandKit = useBrandKit()
  const api = useApi()
  const { data: site } = useQuery({ queryKey: ['tenant-site'], queryFn: () => api.get('/website/tenant-site'), staleTime: 60_000 })
  // The Brand name, or the account name, read live by the names rule.
  const { data: names } = useWebsiteNames()
  const first = venues.length === 0
  const [editing, setEditing] = useState(first)
  // The brand's own two parts save by themselves: Continue and Hide ask while one holds something typed.
  const leave = useLeaveQuestion()
  const [open, setOpen] = useState({})
  const typed = editing && website.canManage && (open.identity || open.theme)
  useUnsavedWork(!!typed)
  const { f, set, dirty } = useStepDraft(o, x => ({ own: !!x.plan.brand?.kit, kit: x.plan.brand?.kit || null }))
  const { own, kit } = f
  const { saving, error, run } = useStepSave(patch, onNext, own && !kit ? 'Make its look first, or choose The same as your other venues.' : null)
  const body = () => (dirty ? { settings: { brand: own && kit ? { kit } : null } } : null)
  useGuard(guard, dirty, () => run(body(), false), !!typed)
  return (
    <StepFrame title="Brand & theme" testid="wz-step-brand" readOnly={readOnly} locked={saving} onNext={onNext}
      intro={first
        ? 'Your name, logo, colours and fonts. Set them once: every venue, screen and menu uses them.'
        : 'This venue uses the brand you have. Most people just continue.'}
      dirty={dirty} saving={saving} error={error} onSave={() => (typed ? leave(() => run(body())) : run(body()))} onBack={onBack}>
      <div className="space-y-6">
        <div className="space-y-3">
          <Sub>Your brand</Sub>
          <div className="rounded-lg bg-background p-4 flex flex-wrap items-center gap-3" data-testid="wz-brand-summary">
            {brandKit && <KitSwatches kit={brandKit} />}
            <div className="flex-1 min-w-[12rem]">
              <p className="text-sm font-semibold">{names?.brand?.name || 'Your brand'}</p>
              <p className="text-sm text-muted-foreground">{brandKit ? site?.tagline || 'Every venue shares it.' : 'No colours chosen yet.'}</p>
            </div>
            {website.canManage && (
              <Btn onClick={() => (typed ? leave(() => { setOpen({}); setEditing(false) }) : setEditing(v => !v))} aria-expanded={editing} data-testid="wz-brand-edit">
                {editing ? 'Hide the brand' : first ? 'Set up the brand' : 'Change it for every venue'}
              </Btn>
            )}
          </div>
          {editing && website.canManage && (
            <div className="space-y-4" data-testid="wz-brand-editor">
              <p className="text-sm text-muted-foreground">Each part here has its own Save, and changes every venue.</p>
              <BrandIdentitySection part="brand" onDirty={v => setOpen(o => ({ ...o, identity: v }))} />
              <BrandThemeSection onDirty={v => setOpen(o => ({ ...o, theme: v }))} />
            </div>
          )}
          {website.loaded && !website.canManage && <Locked>Your role can&apos;t change the brand. Ask an owner or admin if it needs changing.</Locked>}
        </div>
        {!first && (
          <div className="space-y-3">
            <Sub>This venue&apos;s web page</Sub>
            <Segmented label="This venue's web page" value={own ? 'own' : 'brand'} disabled={readOnly} onChange={v => set({ own: v === 'own' })}
              options={[{ value: 'brand', label: 'The same as your other venues', testid: 'wz-own-no' }, { value: 'own', label: 'A look of its own', testid: 'wz-own-yes' }]} />
            {own && (
              <div className="space-y-3">
                {!readOnly && <ThemeMakerButton target="website" current={site?.theme} onApply={k => set({ kit: k })} label={kit ? 'Make another look' : 'Make its look'} />}
                {kit ? (
                  <div className="max-w-sm space-y-1">
                    <p className="text-sm text-muted-foreground">{kit.name}</p>
                    <KitPreview kit={kit} target="website" name={setupName(o)} />
                  </div>
                ) : <p className="text-sm text-muted-foreground">Make it from a picture or a few words.</p>}
                {areaOf(o, 'website')?.mode === 'skip' && <Note>Its page on your website is left for later (under Everything else), so this look waits until the page is set up.</Note>}
              </div>
            )}
          </div>
        )}
      </div>
    </StepFrame>
  )
}

// ── 3. Menu ─────────────────────────────────────────────────────

export function MenuStep({ o, venues, readOnly, patch, guard, onNext, onBack }) {
  const api = useApi()
  const qc = useQueryClient()
  const menusPerm = usePermission('menus')
  const { data: menus = [], isLoading, error: loadError } = useQuery({ queryKey: ['menus'], queryFn: () => api.get('/menus') })
  const { f, base, set } = useStepDraft(o, x => ({ ids: x.plan.menus?.ids || [], made: x.plan.menus?.made || [], onlyHere: !!x.plan.menus?.only_here }))
  const [importing, setImporting] = useState(false)
  const out = v => ({ ids: v.ids, made: v.made, only_here: v.onlyHere && v.made.length > 0 })
  const dirty = !same(out(f), out(base))
  const { saving, error, run } = useStepSave(patch, onNext)
  const ordering = areaOf(o, 'ordering')
  const body = () => {
    if (!dirty) return null
    const send = { settings: { menus: out(f) } }
    // Menus picked for online ordering: set it up unless the person chose otherwise.
    if (f.ids.length && ordering && !ordering.chosen && ordering.mode === 'skip') send.overrides = { modes: { ordering: o.plan.template_venue_id ? 'copy' : 'new' } }
    return send
  }
  useGuard(guard, dirty, () => run(body(), false))
  const usable = menus.filter(m => !m.venue_id)
  return (
    <StepFrame title="Menu" testid="wz-step-menu" readOnly={readOnly} onNext={onNext}
      intro="Tick a menu you already have, or make one from photos or a PDF. No menu yet? Continue, and do it later on Menus."
      dirty={dirty} saving={saving} error={error} onSave={() => run(body())} onBack={onBack}>
      <div className="space-y-6">
        <div className="space-y-2">
          <Sub>Menus guests order from online here</Sub>
          {ordering?.mode === 'copy' && o.template && <p className="text-sm">The menus {o.template.name} has online are copied. Tick any others to add them.</p>}
          <p className="text-sm text-muted-foreground">The till and kiosks show every menu guests can see, unless you change that later in Store tech.</p>
          {isLoading ? <Spinner /> : loadError ? <ErrorNote error={loadError} /> : usable.length === 0 ? <p className="text-sm">You have no menus yet.</p> : (
            <div className="rounded-lg bg-background divide-y" data-testid="wz-menus">
              {usable.map(m => (
                <div key={m.id} className="flex items-center gap-3 px-4">
                  <Check className="flex-1 min-w-0" label={m.name} checked={f.ids.includes(m.id)}
                    onChange={on => set(x => ({ ids: on ? [...x.ids, m.id] : x.ids.filter(id => id !== m.id) }))} />
                  {f.made.includes(m.id) && <Chip tone="done">Made here</Chip>}
                  {!m.is_published && <Chip>Hidden from guests</Chip>}
                </div>
              ))}
            </div>
          )}
          {f.made.length > 0 && venues.length > 0 && (
            <Check checked={f.onlyHere} onChange={on => set({ onlyHere: on })} testid="wz-only-here"
              label={'Keep the menus made here for ' + setupName(o) + ' only'} hint="Off: your other venues can use them too." />
          )}
        </div>
        {menusPerm.canManage && !readOnly ? (
          importing ? (
            <div className="rounded-lg bg-background p-4 space-y-3">
              <MenuImport venues={[]} hideVenue onCancel={() => setImporting(false)}
                onCreated={r => {
                  set(x => ({ ids: [...new Set([...x.ids, r.menu_id])], made: [...new Set([...x.made, r.menu_id])] }))
                  qc.invalidateQueries({ queryKey: ['menus'] })
                }} />
              <Btn onClick={() => setImporting(false)} data-testid="wz-import-close">Close the reader</Btn>
            </div>
          ) : (
            <Btn onClick={() => setImporting(true)} data-testid="wz-import"><Sparkles className="w-4 h-4" /> Read a menu from photos or a PDF</Btn>
          )
        ) : menusPerm.loaded && !menusPerm.canManage && <Locked>Your role can&apos;t make menus, but you can tick one here.</Locked>}
      </div>
    </StepFrame>
  )
}

// ── 4. Opening hours ────────────────────────────────────────────

// No limit on guests, as on Booking hours: the tables are the limit until someone sets one.
const newSitting = () => ({ name: '', opens_at: '12:00', closes_at: '22:00', max_covers: null })

function fullWeek(hours) {
  const by = new Map((hours?.days || []).map(d => [d.day, d]))
  return {
    slot_interval_mins: hours?.slot_interval_mins || 15,
    days: WEEK.map(day => by.get(day) || { day, open: false, sittings: [] }),
  }
}

function HoursEditor({ value, onChange }) {
  const [copying, setCopying] = useState(null)       // the day being copied over others that have times
  const setDay = (day, patch) => onChange({ ...value, days: value.days.map(d => (d.day === day ? { ...d, ...patch } : d)) })
  const setSitting = (day, i, patch) => setDay(day, { sittings: value.days.find(d => d.day === day).sittings.map((s, j) => (j === i ? { ...s, ...patch } : s)) })
  const copyToAll = day => {
    const from = value.days.find(d => d.day === day)
    onChange({ ...value, days: value.days.map(d => ({ ...d, open: from.open, sittings: from.sittings.map(s => ({ ...s })) })) })
    setCopying(null)
  }
  // Only a day with other times of its own has something to lose.
  const loses = day => { const from = value.days.find(d => d.day === day); return value.days.some(d => d.day !== day && d.open && !same(d.sittings, from.sittings)) }
  const none = !value.days.some(d => d.open)
  return (
    <div className="space-y-3" data-testid="wz-hours">
      {none && (
        <Btn onClick={() => onChange({ ...value, days: value.days.map(d => ({ ...d, open: true, sittings: d.sittings.length ? d.sittings : [newSitting()] })) })} data-testid="wz-open-all">
          <Plus className="w-4 h-4" /> Open every day, 12:00 to 22:00
        </Btn>
      )}
      {value.days.map(d => (
        <div key={d.day} className="rounded-lg bg-background px-4 py-2 space-y-3" data-testid="wz-day" data-day={d.day}>
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold text-sm w-24">{DAY_NAMES[d.day]}</span>
            <Switch checked={d.open} label={'Open on ' + DAY_NAMES[d.day]} testid="wz-day-open"
              onChange={on => setDay(d.day, on ? { open: true, sittings: d.sittings.length ? d.sittings : [newSitting()] } : { open: false })} />
            <span className="text-sm text-muted-foreground flex-1">{d.open ? 'Open' : 'Closed'}</span>
            {d.open && copying !== d.day && (
              <Btn kind="quiet" onClick={() => (loses(d.day) ? setCopying(d.day) : copyToAll(d.day))} data-testid="wz-day-copy"><Copy className="w-4 h-4" /> Same every day</Btn>
            )}
          </div>
          {copying === d.day && (
            <Ask title={'Use ' + DAY_NAMES[d.day] + '\'s times every day?'} text="The times you set on the other days are replaced." yes="Yes, every day" danger={false}
              onYes={() => copyToAll(d.day)} onNo={() => setCopying(null)} />
          )}
          {d.open && (
            <div className="space-y-3 pb-2">
              {d.sittings.map((s, i) => (
                <div key={i} className="flex flex-wrap items-end gap-3">
                  <Field label="First booking" className="w-32">
                    <input type="time" step="900" value={s.opens_at} onChange={e => setSitting(d.day, i, { opens_at: e.target.value })} className={inputCls} />
                  </Field>
                  <Field label="Last booking" className="w-32">
                    <input type="time" step="900" value={s.closes_at} onChange={e => setSitting(d.day, i, { closes_at: e.target.value })} className={inputCls} />
                  </Field>
                  <Field label="Guests at each time" className="w-40">
                    <NumberBox value={s.max_covers} max={2000} onChange={v => setSitting(d.day, i, { max_covers: v || null })} ariaLabel="Guests at each time" placeholder="No limit" className="w-full" />
                  </Field>
                  <Field label="Name, if you use one" className="flex-1 min-w-[9rem]">
                    <input value={s.name || ''} onChange={e => setSitting(d.day, i, { name: e.target.value })} maxLength={60} placeholder={i ? 'Dinner' : 'Lunch'} className={inputCls} />
                  </Field>
                  {d.sittings.length > 1 && <IconBtn icon={X} label={'Remove ' + (s.name || 'these times') + ' on ' + DAY_NAMES[d.day]} onClick={() => setDay(d.day, { sittings: d.sittings.filter((_, j) => j !== i) })} />}
                </div>
              ))}
              {d.sittings.length < 6 && (
                <Btn kind="quiet" onClick={() => setDay(d.day, { sittings: [...d.sittings, { ...newSitting(), opens_at: '17:00' }] })}><Plus className="w-4 h-4" /> Add more times</Btn>
              )}
            </div>
          )}
        </div>
      ))}
      <Says>
        A booking can start every
        <Pick label="Minutes between booking times" value={value.slot_interval_mins} onChange={v => onChange({ ...value, slot_interval_mins: Number(v) })}
          options={[15, 30, 60].map(n => ({ value: n, label: n + ' minutes' }))} />
      </Says>
    </div>
  )
}

export function HoursStep({ o, readOnly, patch, guard, onNext, onBack }) {
  const area = areaOf(o, 'hours')
  const template = o.template
  // Nobody has said yet: the step opens on Set up here, which is not a change until something is.
  const { f, base, set, dirty: touched } = useStepDraft(o, x => {
    const a = areaOf(x, 'hours')
    return { mode: a?.mode === 'skip' && !a?.chosen && !x.template ? 'new' : a?.mode || 'new', hours: fullWeek(x.plan.hours) }
  })
  const { mode, hours } = f
  const dirty = touched && (mode !== base.mode || mode === 'new')
  const { saving, error, run } = useStepSave(patch, onNext, mode === 'new' ? hoursProblem(hours) : null)
  const body = () => (dirty ? { overrides: { modes: { hours: mode } }, ...(mode === 'new' ? { settings: { hours } } : {}) } : null)
  useGuard(guard, dirty, () => run(body(), false))
  return (
    <StepFrame title="Opening hours" testid="wz-step-hours" readOnly={readOnly} onNext={onNext}
      intro="The days it opens and when guests can book a table. The rota and the health and safety checks follow the open days."
      dirty={dirty} saving={saving} error={error} onSave={() => run(body())} onBack={onBack}>
      <div className="space-y-4">
        <ModePick area={area} template={template} value={mode} onChange={v => set({ mode: v })} />
        {mode === 'new' && <HoursEditor value={hours} onChange={v => set({ hours: v })} />}
        {mode === 'copy' && <p className="text-sm">It opens as {template?.name} does, with any closed days and special hours still to come.</p>}
        {mode === 'skip' && <p className="text-sm">Set them later in Booking hours. Until then nobody can book.</p>}
      </div>
    </StepFrame>
  )
}

// ── 5. Tables and booking rules ─────────────────────────────────

function TablesEditor({ value, onChange }) {
  const [count, setCount] = useState(6)
  const [seats, setSeats] = useState(4)
  const sections = value.sections.length ? value.sections : [{ name: 'Main room', tables: [] }]
  const setSection = (i, patch) => onChange({ sections: sections.map((s, j) => (j === i ? { ...s, ...patch } : s)) })
  const setTable = (i, k, patch) => setSection(i, { tables: sections[i].tables.map((t, j) => (j === k ? { ...t, ...patch } : t)) })
  const labels = new Set(sections.flatMap(s => s.tables.map(t => t.label.toLowerCase())))
  const nextLabel = () => { let n = 1; while (labels.has(String(n)) || labels.has('t' + n)) n++; return String(n) }
  const addMany = i => {
    const add = []
    for (let k = 0; k < count; k++) {
      const label = nextLabel()
      labels.add(label)
      add.push({ label, min_covers: 1, max_covers: seats })
    }
    setSection(i, { tables: [...sections[i].tables, ...add] })
  }
  const total = sections.flatMap(s => s.tables)
  return (
    <div className="space-y-3" data-testid="wz-tables">
      {total.length > 0 && <p className="text-sm">{plural(total.length, 'table')}, {plural(total.reduce((n, t) => n + (t.max_covers || 0), 0), 'seat')}.</p>}
      {sections.map((s, i) => (
        <div key={i} className="rounded-lg bg-background p-4 space-y-3" data-testid="wz-room">
          <div className="flex items-end gap-2">
            <Field label="Room" className="flex-1 max-w-xs">
              <input value={s.name} onChange={e => setSection(i, { name: e.target.value })} maxLength={60} className={inputCls} />
            </Field>
            {sections.length > 1 && (
              <ConfirmDelete label={'Remove ' + (s.name || 'this room')} confirmLabel="Yes, remove it" message={s.tables.length ? 'Its ' + plural(s.tables.length, 'table') + ' go too.' : null}
                onConfirm={() => onChange({ sections: sections.filter((_, j) => j !== i) })} />
            )}
          </div>
          {s.tables.length > 0 && (
            <div className="grid sm:grid-cols-2 gap-2">
              {s.tables.map((t, k) => (
                <div key={k} className="flex items-center gap-2 rounded-lg bg-muted pl-3 pr-1 py-1 text-sm" data-testid="wz-table">
                  Table
                  <input value={t.label} onChange={e => setTable(i, k, { label: e.target.value.slice(0, 20) })} aria-label="Table name" className={cn(inputCls, 'flex-1 min-w-[4rem] px-2')} />
                  <NumberBox value={t.max_covers || null} max={40} onChange={v => setTable(i, k, { max_covers: v || 0 })} ariaLabel={'Seats at table ' + t.label} className="w-14 px-2 text-center" />
                  seats
                  <IconBtn icon={X} label={'Remove table ' + t.label} onClick={() => setSection(i, { tables: s.tables.filter((_, j) => j !== k) })} />
                </div>
              ))}
            </div>
          )}
          <Says>
            Add
            <NumberBox value={count} max={60} onChange={setCount} ariaLabel="How many tables" className="w-16 text-center" />
            tables of
            <NumberBox value={seats} max={40} onChange={setSeats} ariaLabel="Seats each" className="w-16 text-center" />
            seats
            <Btn onClick={() => addMany(i)} disabled={!count || !seats} data-testid="wz-add-tables"><Plus className="w-4 h-4" /> Add them</Btn>
          </Says>
        </div>
      ))}
      {sections.length < 12 && (
        <Btn kind="quiet" onClick={() => onChange({ sections: [...sections, { name: 'Room ' + (sections.length + 1), tables: [] }] })}><Plus className="w-4 h-4" /> Add another room</Btn>
      )}
    </div>
  )
}

/** The same sentences as the Booking rules page. */
function RulesEditor({ rules, set }) {
  const box = (k, min, max, ariaLabel) => <NumberBox value={rules[k]} min={min} max={max} onChange={v => set({ [k]: v })} ariaLabel={ariaLabel} className="w-20 text-center" />
  return (
    <div className="space-y-3" data-testid="wz-rules">
      <Says>Each booking lasts {box('slot_duration_mins', 15, 480, 'Minutes each booking lasts')} minutes.</Says>
      <Says>Guests can book online for {box('min_covers', 1, 50, 'Smallest party')} to {box('max_covers', 1, 200, 'Biggest party')} people.</Says>
      <Says>They can book up to {box('book_until_days', 1, 730, 'Days ahead guests can book')} days ahead.</Says>
      <Says>Online booking closes {box('cutoff_before_mins', 0, 2880, 'Minutes before the time that online booking closes')} minutes before.</Says>
    </div>
  )
}

const usedTables = tables => ({ sections: (tables.sections || []).filter(s => s.tables.length) })

export function TablesStep({ o, readOnly, patch, guard, onNext, onBack }) {
  const tablesArea = areaOf(o, 'tables')
  const rulesArea = areaOf(o, 'booking_rules')
  const template = o.template
  const { f, base, set } = useStepDraft(o, x => {
    const t = areaOf(x, 'tables')
    return {
      tables: x.plan.tables, rules: x.plan.booking_rules,
      tMode: t?.mode === 'skip' && !t?.chosen && !x.template ? 'new' : t?.mode || 'new', rMode: areaOf(x, 'booking_rules')?.mode || 'new',
    }
  })
  const { tables, rules, tMode, rMode } = f
  const tablesOut = usedTables(tables)
  const dirty = tMode !== base.tMode || rMode !== base.rMode
    || (tMode === 'new' && !same(tablesOut, usedTables(base.tables))) || (rMode === 'new' && !same(rules, base.rules))
  const problem = (tMode === 'new' ? tablesProblem(tablesOut) : null) || (rMode === 'new' ? rulesProblem(rules) : null)
  const { saving, error, run } = useStepSave(patch, onNext, problem)
  const body = () => (dirty ? {
    overrides: { modes: { tables: tMode, booking_rules: rMode } },
    settings: { ...(tMode === 'new' ? { tables: tablesOut } : {}), ...(rMode === 'new' ? { booking_rules: rules } : {}) },
  } : null)
  useGuard(guard, dirty, () => run(body(), false))
  return (
    <StepFrame title="Tables and bookings" testid="wz-step-tables" readOnly={readOnly} onNext={onNext}
      intro="The tables guests are booked on, and how booking works. Counter service only? Choose Later for the tables."
      dirty={dirty} saving={saving} error={error} onSave={() => run(body())} onBack={onBack}>
      <div className="space-y-6">
        <div className="space-y-3">
          <Sub>Tables</Sub>
          <ModePick area={tablesArea} template={template} value={tMode} onChange={v => set({ tMode: v })} />
          {tMode === 'new' && <TablesEditor value={tables} onChange={v => set({ tables: v })} />}
          {tMode === 'copy' && <p className="text-sm">{template?.name}&apos;s rooms, tables and the tables that join are copied.</p>}
          {tMode === 'skip' && <p className="text-sm">Add them later in Tables. Until then nobody can book.</p>}
        </div>
        <div className="space-y-3">
          <Sub>Booking rules</Sub>
          <ModePick area={rulesArea} template={template} value={rMode} onChange={v => set({ rMode: v })} />
          {rMode === 'new' && <RulesEditor rules={rules} set={p => set(x => ({ rules: { ...x.rules, ...p } }))} />}
          {rMode === 'copy' && <p className="text-sm">{template?.name}&apos;s booking rules and deposits are copied.</p>}
          {rMode === 'skip' && <p className="text-sm">Set them later in Booking rules.</p>}
        </div>
      </div>
    </StepFrame>
  )
}

// ── 6. Everything else ──────────────────────────────────────────

const RESULT = { done: { label: 'Set up', tone: 'done' }, skipped: { label: 'For later', tone: 'plain' }, no_access: { label: 'For someone else', tone: 'due' } }

/** One area with a real choice: what it will do in words, and its choices. */
function AreaRow({ area, template, onMode, onDeepDive, disabled }) {
  const ways = area.modes.filter(m => m !== 'copy' || template)
  return (
    <li className="px-4 py-3 space-y-1" data-testid="nl-area" data-area={area.key} data-mode={area.mode}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex-1 min-w-[15rem]">
          <p className="text-sm font-semibold flex flex-wrap items-center gap-2">{area.label}{area.deep_dive && <Chip tone="due">Worth a closer look</Chip>}</p>
          <p className="text-sm text-muted-foreground">{area.mode === 'skip' ? AREA_BY_KEY[area.key]?.about : area.preview}</p>
        </div>
        {area.can_set_up && (
          <Segmented label={area.label + ': how to set it up'} value={area.mode} disabled={disabled} onChange={m => m !== area.mode && onMode(area.key, m)}
            options={ways.map(m => ({ value: m, label: MODE_WORDS[m], testid: 'nl-mode', disabled: m === 'new' && !!area.new_needs }))} />
        )}
      </div>
      {!area.can_set_up && <Locked>Your role can&apos;t set this up: it goes on the list for someone who can.</Locked>}
      {area.can_set_up && !disabled && area.new_needs && <p className="text-sm text-muted-foreground" data-testid="nl-new-needs">To set it up now: {area.new_needs}</p>}
      {area.note && <p className="text-sm flex gap-2"><Sparkles className="w-4 h-4 shrink-0 mt-0.5" />{area.note}</p>}
      {onDeepDive && !disabled && area.can_set_up && area.mode !== 'skip' && (
        <Btn kind="quiet" className="-ml-3" onClick={() => onDeepDive(area.key)} data-testid="nl-deep-dive"><Search className="w-4 h-4" /> Ask {ASSISTANT_NAME} about this</Btn>
      )}
    </li>
  )
}

/** What creating it did, area by area. */
export function CreatedAreas({ areas }) {
  return (
    <Section title="What was set up" bodyClass="p-0">
      <ul className="divide-y" data-testid="nl-areas">
        {areas.map(a => {
          const r = a.result, words = RESULT[r?.status] || RESULT.skipped
          return (
            <li key={a.key} className="px-4 py-3 flex flex-wrap items-start gap-x-4 gap-y-1" data-testid="nl-area" data-area={a.key} data-mode={a.mode}>
              <div className="flex-1 min-w-[15rem]">
                <p className="text-sm font-semibold">{a.label}</p>
                {r?.lines?.length > 0 && <p className="text-sm text-muted-foreground">{r.lines.join('. ')}.</p>}
              </div>
              <Chip tone={words.tone}>{words.label}</Chip>
            </li>
          )
        })}
      </ul>
    </Section>
  )
}

// [key, label, the most the server takes]
const DEVICE_FIELDS = [['tills', 'Tills', 30], ['kitchen_screens', 'Kitchen screens', 30], ['kiosks', 'Kiosks', 30], ['menu_screens', 'Signage screens', 40]]

export function RestStep({ o, readOnly, patch, guard, onNext, onBack, onDeepDive }) {
  const { f, base, set, dirty: touched } = useStepDraft(o, x => ({ devices: x.plan.devices, orderingOn: !!x.plan.ordering.enabled }))
  const { devices, orderingOn } = f
  const [busy, setBusy] = useState(false)
  const [modeError, setModeError] = useState(null)
  const devicesArea = areaOf(o, 'devices')
  const ordering = areaOf(o, 'ordering')
  // The counts show unless the devices are copied: setting them is how Set up is picked.
  const devicesNew = !!devicesArea && devicesArea.mode !== 'copy'
  const counted = devicesNew && !same(devices, base.devices)
  const dirty = touched && (counted || orderingOn !== base.orderingOn)
  const { saving, error, run } = useStepSave(patch, onNext)
  const body = () => {
    if (!dirty) return null
    const out = { settings: { ordering: { enabled: orderingOn } } }
    if (counted) {
      out.settings.devices = devices
      out.overrides = { modes: { devices: Object.values(devices).some(n => n > 0) ? 'new' : 'skip' } }
    }
    return out
  }
  useGuard(guard, dirty, () => run(body(), false))
  const setMode = async (key, mode) => {
    setBusy(true)
    setModeError(null)
    try { await patch({ overrides: { modes: { [key]: mode } } }) } catch (e) { setModeError(e) } finally { setBusy(false) }
  }
  const rest = o.areas.filter(a => !OWN_STEP.has(a.key))
  // From scratch some areas can only wait: they are named, not asked about.
  const waits = a => a.can_set_up && a.modes.filter(m => m !== 'copy' || o.template).length < 2
  const asked = rest.filter(a => !waits(a)), waiting = rest.filter(waits)
  return (
    <StepFrame title="Everything else" testid="wz-step-rest" readOnly={readOnly} locked={readOnly || saving || busy} onNext={onNext}
      intro={o.template
        ? 'All of it is copied from ' + o.template.name + ' for you. Change only what should be different.'
        : 'All of it is filled in for you with the usual settings. Change only what you want to.'}
      dirty={dirty} saving={saving} error={error || modeError} onSave={() => run(body())} onBack={onBack}>
      <div className="space-y-6">
        {devicesNew && (
          <div className="space-y-3" data-testid="wz-devices">
            <Sub>Devices to get ready</Sub>
            <p className="text-sm text-muted-foreground">Not sure how many? Leave them at 0 and add them later in Store tech. On the day, each one shows a code and someone links it.</p>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {DEVICE_FIELDS.map(([k, label, most]) => (
                <Field key={k} label={label}>
                  <span data-testid={'wz-dev-' + k}><NumberBox value={devices[k] ?? 0} max={most} onChange={v => set(x => ({ devices: { ...x.devices, [k]: v ?? 0 } }))} ariaLabel={label} className="w-full" /></span>
                </Field>
              ))}
            </div>
          </div>
        )}
        <div className="space-y-3" data-testid="nl-areas">
          <Sub>What to set up now</Sub>
          <ul className="rounded-lg bg-background divide-y">
            {asked.map(a => (
              <AreaRow key={a.key} area={a} template={o.template} onMode={setMode} disabled={readOnly || busy}
                onDeepDive={['questions', 'ready'].includes(o.status) ? onDeepDive : null} />
            ))}
          </ul>
          {waiting.length > 0 && (
            <p className="text-sm text-muted-foreground">
              For later, each on its own page:{' '}
              {waiting.map((a, i) => <span key={a.key} data-testid="nl-area" data-area={a.key} data-mode={a.mode}>{i ? ', ' : ''}{a.label}</span>)}.
            </p>
          )}
        </div>
        {ordering && ordering.mode !== 'skip' && (
          <Check checked={orderingOn} disabled={readOnly || !!o.plan.opening_date} onChange={on => set({ orderingOn: on })} testid="wz-ordering-on"
            label="Take online orders straight away" hint={o.plan.opening_date ? 'It stays off until the opening day.' : 'Off: switch it on in Online ordering setup when you are ready.'} />
        )}
      </div>
    </StepFrame>
  )
}

// ── 7. Check and create ─────────────────────────────────────────

export function CheckStep({ o, readOnly, onBack, onCreate, creating, error, onGo }) {
  const [confirm, setConfirm] = useState(false)
  const b = o.brief
  const named = isNamed(o)
  const setUp = o.areas.filter(a => a.mode !== 'skip' && a.can_set_up)
  const later = o.areas.filter(a => a.mode === 'skip')
  const others = o.areas.filter(a => a.mode !== 'skip' && !a.can_set_up)
  const problems = [...(named ? [] : ['The venue needs a name.']), ...(o.problems || [])]
  const address = [o.plan.location.address_line1, o.plan.location.city, o.plan.location.postcode].filter(Boolean).join(', ')
  return (
    <div className="space-y-4" data-testid="wz-step-check">
      {problems.length > 0 && (
        <Note testid="wz-problems">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-[14rem] space-y-1">{problems.map((p, i) => <p key={i} className="flex gap-2"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />{p}</p>)}</div>
            <Btn className="text-foreground" onClick={() => onGo('venue')}>Go to The venue</Btn>
          </div>
        </Note>
      )}
      <Section title={'What creating ' + (named ? o.plan.venue.name : 'it') + ' does'}
        hint={(address || 'No address yet') + '. ' + (o.plan.opening_date ? 'Opens on ' + dayWords(o.plan.opening_date) + '.' : 'Open now.') + (o.template ? ' Like ' + o.template.name + '.' : '')}>
        {b?.summary && <p className="text-sm flex gap-2"><Sparkles className="w-4 h-4 shrink-0 mt-0.5" />{b.summary}</p>}
        <ul className="rounded-lg bg-background divide-y" data-testid="wz-check-list">
          {setUp.map(a => (
            <li key={a.key} className="px-4 py-3 text-sm flex gap-3">
              <Tick className="w-5 h-5 shrink-0 text-emerald-700" aria-hidden="true" />
              <span><span className="font-semibold">{a.label}.</span> {a.preview}</span>
            </li>
          ))}
        </ul>
        {later.length > 0 && <p className="text-sm text-muted-foreground">Left for later: {later.map(a => a.label).join(', ')}.</p>}
        {others.length > 0 && <Locked>Your role can&apos;t set up {others.map(a => a.label).join(', ')}: they go on the list for someone who can.</Locked>}
      </Section>
      {confirm ? (
        <div data-testid="nl-create-confirm">
          <Ask testid="nl-create" danger={false} busy={creating} error={error} title={'Create ' + o.plan.venue.name + '?'}
            text={'It is made now, with ' + plural(setUp.length, 'part') + ' set up.' + (o.plan.opening_date ? ' Guests can\'t book before ' + dayWords(o.plan.opening_date) + '.' : ' Guests can book it straight away if it has hours and tables.')}
            yes="Yes, create it" no="Not yet" onYes={onCreate} onNo={() => setConfirm(false)} />
        </div>
      ) : (
        <div className="space-y-2">
          <ErrorNote error={error} />
          <div className="flex flex-wrap items-center gap-2">
            {!readOnly && <Btn kind="main" disabled={!o.can.create || !named || creating} onClick={() => setConfirm(true)} data-testid="nl-create">Create {named ? o.plan.venue.name : 'the venue'}</Btn>}
            {onBack && <Btn onClick={onBack} disabled={creating}>Back</Btn>}
          </div>
        </div>
      )}
    </div>
  )
}

/** Once it is made: the things only people can do, to tick off. */
export function CreatedCard({ opening, onTick, busyKey, error, readOnly }) {
  const list = opening.followups
  return (
    <Section title="Still to do" hint={'Tick each one off as it is done. ' + setupName(opening) + ' can be chosen as a venue everywhere now.'}
      actions={<Link to="/venues" className={btnCls('plain')}>See it in Venues</Link>} bodyClass="p-0">
      <ul className="divide-y" data-testid="nl-followups">
        {list.map(f => (
          <li key={f.key} className="flex flex-wrap items-center gap-3 px-4 py-1" data-testid="nl-followup" data-done={f.done ? '1' : '0'}>
            <Check className="flex-1 min-w-[15rem]" checked={!!f.done} disabled={readOnly || busyKey === f.key} onChange={on => onTick(f.key, on)}
              label={<span className={cn('font-normal', f.done && 'text-muted-foreground')}>{f.text}</span>} />
            {f.link && <Link to={f.link} className={btnCls('quiet')}>Open <ChevronRight className="w-4 h-4" /></Link>}
          </li>
        ))}
        {!list.length && <li className="px-4 py-3 text-sm text-muted-foreground">Nothing is left to do.</li>}
      </ul>
      {error && <div className="px-4 pb-4"><ErrorNote error={error} /></div>}
    </Section>
  )
}
