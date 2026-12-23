// src/pages/Promotions.jsx
//
// Promotions for online ordering and the till (/promotions, module
// 'promotions', migration 131). The list order is priority (drag to reorder):
// the first promotion applies first, and an exclusive one is never combined
// with another. The discount rules are shared/promotions.js, the API
// routes/promotions.js; the ordering page and the server both apply them.
// What the page says about an offer is components/orders/promotionWords.js.

import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { BadgePercent, Plus, Loader2, Copy, ChevronRight } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { useNow } from '@/hooks/useNow'
import { inRole } from '@/components/InRole'
import { PriceInput } from '@/components/menus/shared'
import { ScheduleEditor } from '@/components/orders/ScheduleEditor'
import { howWords, promoStatus, promoWords, promosSentence, usesWords } from '@/components/orders/promotionWords'
import { promoSummary, promoTerms, venueNow } from '@shared/promotions.js'
import { DishPicker } from '@/components/menus/DishPicker'
import { ThemeColourPicker, resolveRole } from '@/components/website-builder/ThemeColourPicker'
import { ImageField } from '@/components/website-builder/pages/formParts'
import { isScheduled } from '@shared/menuSchedule.js'
import {
  Ask, Btn, Check, Chip, ConfirmDelete, Drawer, EmptyPage, ErrorNote, Field, IconBtn, NumberBox, PageHeader, Pick, Section,
  Segmented, SortableRows, Switch, ViewOnly, inputCls,
} from '@/components/kit'

const KINDS = [
  { key: 'basket', label: 'Order discount', hint: 'A % or an amount off the whole order' },
  { key: 'item', label: 'Dish discount', hint: 'A % or an amount off the dishes you pick' },
  { key: 'bogo', label: 'Buy X get Y', hint: 'Buy 1 get 1 free, 3 for 2' },
  { key: 'free_item', label: 'Free dish', hint: 'A dish free once they spend enough' },
  { key: 'bundle', label: 'Meal deal', hint: 'Starter, main and drink for £15' },
  { key: 'tiered', label: 'Spend more, save more', hint: '£20 gets 10%, £40 gets 15%' },
]
// Offer types that pick dishes with the dish picker (Every dish allowed).
const PICKS_DISHES = new Set(['item', 'bogo', 'free_item'])
const DEFAULT_TIERS = { percent: [{ min_pence: 2000, value: 10 }, { min_pence: 4000, value: 15 }], amount: [{ min_pence: 2000, value: 300 }, { min_pence: 4000, value: 800 }] }
const DEFAULT_BUNDLE = [
  { label: 'Starter', item_ids: [], section_ids: [], qty: 1 },
  { label: 'Main', item_ids: [], section_ids: [], qty: 1 },
  { label: 'Drink', item_ids: [], section_ids: [], qty: 1 },
]
const MODES = [
  { key: 'auto', label: 'Automatic', hint: 'Everyone: it comes off by itself' },
  { key: 'manual', label: 'Tap to apply', hint: 'Whoever taps Apply in the basket' },
  { key: 'code', label: 'Promo code', hint: 'Only with the code you give out' },
]
const NO_TIMES = { from: null, until: null, times: [] }

const EMPTY = {
  name: '', description: '', badge_text: '', is_active: true,
  kind: 'basket', discount_type: 'percent', discount_value: 10,
  item_ids: [], section_ids: [], buy_qty: 1, get_qty: 1, get_percent: 100,
  min_subtotal_pence: 0, required_item_ids: [], max_discount_pence: null,
  apply_mode: 'auto', code: '', max_uses: null,
  schedule: { from: null, until: null, times: [] }, venue_ids: [], exclusive: false, channels: ['online'],
  bundle: [], bundle_price_pence: null, tiers: [],
  show_in_box: false, box_bg: '', box_text: '', box_image_url: null,
}

// By this computer's clock: each venue's own clock decides when an order is placed.
const hereAt = ms => venueNow(undefined, new Date(ms))

// ── Small parts ─────────────────────────────────────────────

/** A few choices, each with a line saying what it is. */
function Choice({ options, value, onChange, label }) {
  return (
    <div className="grid gap-2 sm:grid-cols-3" role="group" aria-label={label}>
      {options.map(o => (
        // kit-ok: a choice with a line under its name
        <button key={o.key} type="button" onClick={() => onChange(o.key)} aria-pressed={value === o.key}
          className={cn('text-left rounded-lg border-2 bg-background px-3 py-2.5 min-h-[64px] touch-manipulation',
            value === o.key ? 'border-foreground' : 'border-transparent hover:border-foreground/20')}>
          <span className="block text-sm font-semibold">{o.label}</span>
          <span className="block text-sm text-muted-foreground">{o.hint}</span>
        </button>
      ))}
    </div>
  )
}

/** A whole number in a sentence. Emptied, it is the least it can be. */
const Count = ({ value, onChange, min = 1, max = 20, label, className }) => (
  <NumberBox value={value} onChange={v => onChange(v ?? min)} min={min} max={max} ariaLabel={label} className={cn('w-20', className)} />
)

/** On or off, several at once: where it works, which venues. */
function Pills({ options, on, onToggle, label }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
      {options.map(([key, words]) => (
        <Btn key={key} aria-pressed={on(key)} onClick={() => onToggle(key)}
          className={cn('rounded-full', on(key) && 'bg-foreground text-background border-foreground hover:bg-foreground office:hover:bg-foreground')}>{words}</Btn>
      ))}
    </div>
  )
}

/** "free" or "% off", for the dishes that come cheaper. */
function FreeOrPercent({ value, onChange }) {
  return (
    <>
      <Pick label="Free or part of the price off" value={value === 100 ? '100' : 'pct'} onChange={v => onChange(v === '100' ? 100 : 50)}
        options={[{ value: '100', label: 'free' }, { value: 'pct', label: '% off' }]} />
      {value !== 100 && <><Count value={value} onChange={onChange} max={99} label="Percent off" /><span>% off</span></>}
    </>
  )
}

const PercentOrMoney = ({ value, onChange }) => (
  <Segmented label="A percentage or an amount" value={value} onChange={onChange} options={[{ value: 'percent', label: '%' }, { value: 'amount', label: '£' }]} />
)
const line = 'flex flex-wrap items-center gap-2 text-sm'

// ── Meal deal parts and spend levels ────────────────────────

/** The parts of a meal deal: a name, how many, and which dishes count. */
function BundleEditor({ parts, onChange, catalog }) {
  const setPart = (i, patch) => onChange(parts.map((c, j) => (j === i ? { ...c, ...patch } : c)))
  return (
    <div className="space-y-3">
      {parts.map((c, i) => (
        <div key={i} className="rounded-xl border bg-background p-3 space-y-3">
          <div className={line}>
            <Count value={c.qty} onChange={v => setPart(i, { qty: v })} max={10} label="How many" className="w-16" />
            <span>x</span>
            <input value={c.label} onChange={e => setPart(i, { label: e.target.value.slice(0, 40) })} placeholder="e.g. Starter"
              className={cn(inputCls, 'flex-1 min-w-[120px] w-auto')} aria-label="Part name" />
            <ConfirmDelete onConfirm={() => onChange(parts.filter((_, j) => j !== i))} label="Remove part" confirmLabel="Yes, remove" />
          </div>
          <DishPicker catalog={catalog} allowSections itemIds={c.item_ids || []} sectionIds={c.section_ids || []}
            title={'Dishes for ' + (String(c.label || '').trim() || 'this part')}
            onChange={v => setPart(i, v)} />
        </div>
      ))}
      <Btn onClick={() => onChange([...parts, { label: '', item_ids: [], section_ids: [], qty: 1 }])}><Plus className="w-4 h-4" /> Add a part</Btn>
    </div>
  )
}

/** Spend levels for a tiered offer: spend at least X, get Y off. */
function TierEditor({ tiers, type, onChange }) {
  const setTier = (i, patch) => onChange(tiers.map((t, j) => (j === i ? { ...t, ...patch } : t)))
  return (
    <div className="space-y-2">
      {tiers.map((t, i) => (
        <div key={i} className={line}>
          <span>Spend</span>
          <PriceInput pence={t.min_pence} onChange={v => setTier(i, { min_pence: v || 0 })} className="w-28" aria-label="Spend at least" />
          <span>get</span>
          {type === 'percent'
            ? <><Count value={t.value} onChange={v => setTier(i, { value: v })} max={100} label="Percent off" /><span>% off</span></>
            : <><PriceInput pence={t.value} onChange={v => setTier(i, { value: v || 0 })} className="w-28" aria-label="Amount off" /><span>off</span></>}
          {tiers.length > 1 && <ConfirmDelete onConfirm={() => onChange(tiers.filter((_, j) => j !== i))} label="Remove level" confirmLabel="Yes, remove" />}
        </div>
      ))}
      <Btn onClick={() => { const last = tiers[tiers.length - 1]; onChange([...tiers, { min_pence: (last?.min_pence || 0) + 2000, value: last?.value || (type === 'percent' ? 10 : 300) }]) }}>
        <Plus className="w-4 h-4" /> Add a level
      </Btn>
      <p className="text-sm text-muted-foreground">The highest level the order reaches is taken off the whole order. Guests see how much more to spend for the next one.</p>
    </div>
  )
}

// ── Promo box look (migration 134) ──────────────────────────
//
// Mirrors promoCardHtml() in api/src/views/site/shared/ordering.eta:
// background colour (theme role) or image with a shade, text colour,
// eyebrow = dish label or "Offer", name, description or summary, terms.

const LIGHT_ROLES = new Set(['background', 'surface', 'border'])
// Same rule as isLight() on the ordering page: dark text on a light colour.
function isLightHex(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex || '')
  if (!m) return false
  const n = parseInt(m[1], 16)
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map(c => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4) })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45
}

function PromoBoxFields({ d, set }) {
  const api = useApi()
  const { data: site } = useQuery({ queryKey: ['tenant-site'], queryFn: () => api.get('/website/tenant-site'), staleTime: 60_000, retry: false })
  const theme = site?.theme || {}
  const bg = resolveRole(d.box_bg || 'primary', theme) || '#630812'
  const fg = d.box_text ? resolveRole(d.box_text, theme) : (!d.box_image_url && (LIGHT_ROLES.has(d.box_bg) || isLightHex(bg)) ? resolveRole('text', theme) : '#fff')
  const style = { backgroundColor: bg, color: fg }
  if (d.box_image_url) {
    style.backgroundImage = `linear-gradient(180deg, rgba(0,0,0,.25), rgba(0,0,0,.65)), url("${d.box_image_url}")`
    style.backgroundSize = 'cover'
    style.backgroundPosition = 'center'
  }
  const text = d.description?.trim() || promoSummary(d)
  const terms = promoTerms(d)
  return (
    <div className="space-y-4">
      <Field group label="Background colour" hint="Used behind the picture too, while it loads.">
        <ThemeColourPicker value={d.box_bg || ''} onChange={v => set({ box_bg: v })} noneLabel="Main colour" />
      </Field>
      <Field group label="Background picture (optional)" hint="Covers the card, with a dark shade so the words stay readable.">
        <ImageField url={d.box_image_url} onChange={url => set({ box_image_url: url || null })} scope="promotions" />
      </Field>
      <Field group label="Text colour" hint="Automatic: white, or your text colour on a light background.">
        <ThemeColourPicker value={d.box_text || ''} onChange={v => set({ box_text: v })} noneLabel="Automatic" />
      </Field>
      <Field group label="How it looks">
        <div className="rounded-2xl p-5 min-h-[150px] flex flex-col gap-1.5 max-w-sm shadow-sm" style={style}>
          <div className="text-xs font-bold tracking-[0.14em] uppercase opacity-85">{d.badge_text?.trim() || 'Offer'}</div>
          <div className="text-xl font-bold leading-tight">{d.name?.trim() || 'Promotion name'}</div>
          {text && <div className="text-sm opacity-90">{text}</div>}
          {terms && <div className="text-xs opacity-80">{terms}</div>}
          <div className="mt-auto pt-2">
            <span className="inline-flex items-center min-h-[40px] px-4 rounded-full text-sm font-bold"
              style={{ background: fg, color: d.box_image_url ? '#111' : bg }}>
              {d.apply_mode === 'manual' ? 'Apply offer' : 'Taken off automatically'}
            </span>
          </div>
        </div>
      </Field>
    </div>
  )
}

// ── Editor ──────────────────────────────────────────────────

function toDraft(p) {
  if (!p) return { ...EMPTY, schedule: { ...EMPTY.schedule } }
  const d = { ...EMPTY }
  for (const k of Object.keys(EMPTY)) if (p[k] !== undefined && p[k] !== null) d[k] = p[k]
  d.max_discount_pence = p.max_discount_pence ?? null
  d.max_uses = p.max_uses ?? null
  d.code = p.code || ''
  d.description = p.description || ''
  d.badge_text = p.badge_text || ''
  d.schedule = { from: null, until: null, times: [], ...(p.schedule || {}) }
  d.bundle = Array.isArray(p.bundle) ? p.bundle : []
  d.bundle_price_pence = p.bundle_price_pence ?? null
  d.tiers = Array.isArray(p.tiers) ? p.tiers : []
  return d
}

function randomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  return Array.from({ length: 8 }, () => chars[Math.floor(Math.random() * chars.length)]).join('')
}

/** What stops a save, in words, or null. */
function problemOf(d, everyDish) {
  if (!d.name.trim()) return 'Give the promotion a name.'
  if (d.apply_mode === 'code' && d.code.trim().length < 3) return 'Type a code of at least 3 letters or numbers.'
  if ((d.kind === 'basket' || d.kind === 'item') && !d.discount_value) return 'Say how much it takes off.'
  if (PICKS_DISHES.has(d.kind) && !d.item_ids.length && !d.section_ids.length && !everyDish) return 'Choose the dishes it covers, or tick Every dish.'
  if (d.kind === 'bundle') {
    if (!d.bundle.length) return 'Add the parts of the meal deal.'
    if (d.bundle.some(c => !String(c.label || '').trim())) return 'Give each part of the meal deal a name.'
    if (d.bundle.some(c => !c.item_ids?.length && !c.section_ids?.length)) return 'Choose the dishes for each part of the meal deal.'
    if (d.bundle_price_pence == null) return 'Type the price of the meal deal.'
  }
  if (d.kind === 'tiered' && !d.tiers.length) return 'Add at least one spend level.'
  if (!d.channels.length) return 'Choose online ordering, the till or both.'
  return null
}

function PromoEditor({ promo, copyOf, catalog, onClose, onSaved }) {
  const api = useApi()
  const [d, setD] = useState(() => {
    const base = toDraft(promo || copyOf)
    if (copyOf) { base.name = `${base.name} (copy)`; base.code = ''; base.is_active = false }
    return base
  })
  const [error, setError] = useState(null)
  const [confirmAll, setConfirmAll] = useState(() => !!(promo || copyOf) && PICKS_DISHES.has((promo || copyOf).kind) && !(promo || copyOf).item_ids?.length && !(promo || copyOf).section_ids?.length)
  const [first] = useState(() => JSON.stringify([d, confirmAll]))
  const [timed, setTimed] = useState(() => isScheduled(d.schedule))
  const [rules, setRules] = useState(() => !!d.max_discount_pence || d.required_item_ids.length > 0)
  const set = patch => { setError(null); setD(x => ({ ...x, ...patch })) }
  const venues = catalog.data?.venues || []

  const save = useMutation({
    mutationFn: body => (promo ? api.put(`/promotions/${promo.id}`, body) : api.post('/promotions', body)),
    onSuccess: () => { onSaved(); onClose() },
    onError: e => setError(e),
  })

  function submit() {
    const problem = problemOf(d, confirmAll)
    setError(problem)
    if (problem) return
    save.mutate({
      ...d,
      name: d.name.trim(),
      description: d.description.trim() || null,
      badge_text: d.badge_text.trim() || null,
      code: d.apply_mode === 'code' ? d.code.trim() : null,
      schedule: isScheduled(d.schedule) ? d.schedule : { times: [] },
      bundle: d.kind === 'bundle' ? d.bundle.map(c => ({ ...c, label: String(c.label).trim() })) : [],
      tiers: d.kind === 'tiered' ? d.tiers : [],
    })
  }

  const covers = PICKS_DISHES.has(d.kind)
  // Starting values when an operator switches to a type that needs them.
  function setKind(kind) {
    const patch = { kind }
    if (kind === 'bundle' && !d.bundle.length) Object.assign(patch, { bundle: DEFAULT_BUNDLE, bundle_price_pence: d.bundle_price_pence ?? 1500 })
    if (kind === 'tiered' && !d.tiers.length) patch.tiers = DEFAULT_TIERS[d.discount_type] || DEFAULT_TIERS.percent
    set(patch)
  }
  const toggle = (key, id) => set({ [key]: d[key].includes(id) ? d[key].filter(x => x !== id) : [...d[key], id] })
  // The dishes' names come with the menus: until they do, a chosen dish has none to show.
  const dishes = picker => (catalog.data ? picker : catalog.error ? <ErrorNote error={catalog.error} /> : <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading the menus" />)

  return (
    <Drawer wide title={promo ? 'Change this promotion' : copyOf ? 'Copy of a promotion' : 'New promotion'} onClose={onClose} dirty={JSON.stringify([d, confirmAll]) !== first}
      footer={<>
        <div className="basis-full space-y-2">
          <p className="text-sm font-semibold" data-testid="promo-words">{promoWords(d, hereAt(Date.now()).date)}{!d.is_active && ' Switched off for now.'}</p>
          <ErrorNote error={error} />
        </div>
        <Btn kind="main" busy={save.isPending} onClick={submit}>{promo ? 'Save changes' : 'Add promotion'}</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>}>
      <Section title="What the guest gets">
        <Field label="Name" hint="Guests see this in the basket and on their receipt.">
          <input value={d.name} onChange={e => set({ name: e.target.value })} maxLength={120} placeholder="e.g. 10% off lunch" className={inputCls} />
        </Field>
        <Choice label="Kind of promotion" options={KINDS} value={d.kind} onChange={setKind} />
        {(d.kind === 'basket' || d.kind === 'item') && (
          <div className={line}>
            <PercentOrMoney value={d.discount_type} onChange={k => set({ discount_type: k, discount_value: k === 'percent' ? 10 : 200 })} />
            {d.discount_type === 'percent'
              ? <><Count value={d.discount_value} onChange={v => set({ discount_value: v })} max={100} label="Percent off" /><span>% off {d.kind === 'item' ? 'each dish' : 'the order'}</span></>
              : <><PriceInput pence={d.discount_value} onChange={v => set({ discount_value: v || 0 })} className="w-28" aria-label="Amount off" /><span>off {d.kind === 'item' ? 'each dish' : 'the order'}</span></>}
          </div>
        )}
        {d.kind === 'tiered' && (
          <>
            <PercentOrMoney value={d.discount_type} onChange={k => set({ discount_type: k, tiers: DEFAULT_TIERS[k] })} />
            <TierEditor tiers={d.tiers} type={d.discount_type} onChange={tiers => set({ tiers })} />
          </>
        )}
        {d.kind === 'bundle' && (
          <>
            {dishes(<BundleEditor parts={d.bundle} catalog={catalog.data} onChange={bundle => set({ bundle })} />)}
            <Field label="Meal deal price" hint="Each complete deal in the basket costs this. The dearest dishes that fit are used, so guests save the most. Anything extra is at full price.">
              <PriceInput pence={d.bundle_price_pence} onChange={v => set({ bundle_price_pence: v })} className="w-32" aria-label="Meal deal price" />
            </Field>
          </>
        )}
        {d.kind === 'free_item' && (
          <>
            <div className={line}>
              <Count value={d.get_qty} onChange={v => set({ get_qty: v })} label="How many" />
              <span>{d.get_qty === 1 ? 'dish' : 'dishes'}</span>
              <FreeOrPercent value={d.get_percent} onChange={v => set({ get_percent: v })} />
            </div>
            <p className="text-sm text-muted-foreground">Once the order qualifies, the guest adds one of the dishes below and the cheapest is free. The basket reminds them to add it. The free dish doesn&apos;t count towards the minimum spend.</p>
          </>
        )}
        {d.kind === 'bogo' && (
          <>
            <div className={line}>
              <span>Buy</span>
              <Count value={d.buy_qty} onChange={v => set({ buy_qty: v })} label="Buy" />
              <span>get</span>
              <Count value={d.get_qty} onChange={v => set({ get_qty: v })} label="Get" />
              <FreeOrPercent value={d.get_percent} onChange={v => set({ get_percent: v })} />
            </div>
            <p className="text-sm text-muted-foreground">The cheapest dishes in each group are the ones that are free (or reduced).</p>
          </>
        )}
        {covers && (
          <Field group label={d.kind === 'bogo' ? 'Dishes that count' : d.kind === 'free_item' ? 'Dishes that can be the free one' : 'Dishes it covers'}>
            <Check checked={confirmAll} onChange={v => { setConfirmAll(v); set(v ? { item_ids: [], section_ids: [] } : {}) }} label="Every dish" />
            {!confirmAll && dishes(
              <DishPicker catalog={catalog.data} allowSections itemIds={d.item_ids} sectionIds={d.section_ids}
                title={d.kind === 'free_item' ? 'Dishes that can be the free one' : 'Dishes it covers'}
                onChange={v => set(v)} />
            )}
          </Field>
        )}
        {d.kind !== 'tiered' && (
          <Field label="Minimum spend" hint={'Dishes in the basket, before any discount. 0 for no minimum.' + (d.kind === 'free_item' ? " The free dish itself doesn't count." : '')}>
            <PriceInput pence={d.min_subtotal_pence} onChange={v => set({ min_subtotal_pence: v || 0 })} className="w-32" />
          </Field>
        )}
        {rules ? (
          <>
            <Field label="Most it can take off (optional)" hint="Leave empty for no limit.">
              <PriceInput pence={d.max_discount_pence} onChange={v => set({ max_discount_pence: v || null })} className="w-32" placeholder="No limit" />
            </Field>
            <Field group label="Needs one of these dishes in the basket (optional)">
              {dishes(<DishPicker catalog={catalog.data} itemIds={d.required_item_ids} title="Dishes the basket needs" emptyLabel="Add dishes"
                onChange={v => set({ required_item_ids: v.item_ids })} />)}
            </Field>
          </>
        ) : <Btn kind="quiet" className="-ml-3" onClick={() => setRules(true)}>Set a limit, or a dish they must buy</Btn>}
      </Section>

      <Section title="When it runs">
        <Check checked={d.is_active} onChange={is_active => set({ is_active })} label="Switched on" hint="While it is off nobody gets it, whatever the times say." />
        <Segmented label="When it runs" value={timed} onChange={v => { setTimed(v); if (!v) set({ schedule: NO_TIMES }) }}
          options={[{ value: false, label: 'Any time' }, { value: true, label: 'On days or dates I pick' }]} />
        {timed && (
          <ScheduleEditor alwaysOpen value={d.schedule} onChange={sc => set({ schedule: sc || NO_TIMES })} resetLabel={null} />
        )}
        <p className="text-sm text-muted-foreground">Times are checked when the guest places the order, on the venue&apos;s clock.</p>
      </Section>

      <Section title="Who can use it">
        <Choice label="How guests get it" options={MODES} value={d.apply_mode} onChange={apply_mode => set({ apply_mode, code: apply_mode === 'code' && !d.code ? randomCode() : d.code })} />
        {d.apply_mode === 'code' && (
          <Field group label="Promo code" hint="Letters, numbers, - and _. Guests can type it in any case.">
            <div className="flex flex-wrap gap-2">
              <input value={d.code} onChange={e => set({ code: e.target.value.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) })} aria-label="Code"
                className={cn(inputCls, 'font-mono uppercase w-56')} />
              <Btn onClick={() => set({ code: randomCode() })}>Make one up</Btn>
            </div>
          </Field>
        )}
        <Field group label="Where it works" hint="On the till, staff use tapped and code offers from the check's Offers button. The rest come off by themselves.">
          <Pills label="Where it works" options={[['online', 'Online ordering'], ['pos', 'Till']]} on={k => d.channels.includes(k)} onToggle={k => toggle('channels', k)} />
        </Field>
        {venues.length > 1 && (
          <Field group label="Venues">
            <Pills label="Venues" options={[['', 'Every venue'], ...venues.map(v => [v.id, v.name])]} on={id => (id ? d.venue_ids.includes(id) : !d.venue_ids.length)}
              onToggle={id => (id ? toggle('venue_ids', id) : set({ venue_ids: [] }))} />
          </Field>
        )}
        <Field label="Number of uses (optional)" hint="Across all guests. Cancelled and rejected orders give their use back. Empty for no limit.">
          <NumberBox value={d.max_uses} onChange={v => set({ max_uses: v })} min={1} placeholder="No limit" className="w-32" />
        </Field>
        <Check checked={d.exclusive} onChange={exclusive => set({ exclusive })} label="Can't be combined with other promotions"
          hint="It counts only when no promotion higher in the list has already taken something off, and then no other one does." />
      </Section>

      <Section title="What guests see" hint="All of this is optional.">
        <Field label="Description" hint="A line of detail, for example its terms.">
          <input value={d.description} onChange={e => set({ description: e.target.value })} maxLength={500} className={inputCls} />
        </Field>
        {(covers || d.kind === 'bundle') && (
          <Field label="Dish label" hint="A small badge on the dishes it covers, for example 2 FOR 1.">
            <input value={d.badge_text} onChange={e => set({ badge_text: e.target.value })} maxLength={30} className={inputCls} />
          </Field>
        )}
        {d.apply_mode === 'code' ? (
          <p className="text-sm text-muted-foreground">An offer with a code isn&apos;t shown in the promo box on the ordering page, so the code stays private. Use a Promotion block on your website to advertise one.</p>
        ) : (
          <>
            <Check checked={d.show_in_box} onChange={show_in_box => set({ show_in_box })} label="Show in the promo box on the ordering page"
              hint="A card above the basket on a computer and under the title on phones, while the promotion is on. The Online ordering block can switch the box off." />
            {d.show_in_box && <PromoBoxFields d={d} set={set} />}
          </>
        )}
      </Section>
    </Drawer>
  )
}

// ── Page ────────────────────────────────────────────────────

/** One promotion in the list: the offer in words, whether it is on now, and what it has given. */
function PromoRow({ p, at, venueNames, canManage, onOpen, onCopy, onToggle, onRemove, busy, error }) {
  const [asking, setAsking] = useState(false)
  const st = promoStatus(p, at)
  const text = (
    <span className="block min-w-0 flex-1">
      <span className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">{p.name}</span>
        <Chip tone={st.tone}>{st.label}</Chip>
      </span>
      <span className="block text-sm mt-0.5">{promoWords(p, at.date)}</span>
      <span className="block text-sm text-muted-foreground">{howWords(p, venueNames)} {usesWords(p)}</span>
    </span>
  )
  return (
    <div className="py-1" data-testid="promo-row" data-state={st.key}>
      <div className="flex flex-wrap items-center gap-1">
        {canManage ? (
          // kit-ok: a whole row that opens a promotion
          <button type="button" onClick={onOpen} className="flex-1 min-w-[16rem] flex items-center gap-2 text-left min-h-[56px] rounded-lg px-2 py-1 hover:bg-muted touch-manipulation">
            {text}<ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
          </button>
        ) : <div className="flex-1 px-2 py-2">{text}</div>}
        {canManage && (
          <span className="inline-flex items-center shrink-0">
            <Switch checked={p.is_active} disabled={busy} label={`Switch ${p.name} ${p.is_active ? 'off' : 'on'}`} onChange={() => setAsking(true)} />
            <IconBtn icon={Copy} label={`Copy ${p.name}`} onClick={onCopy} />
            <ConfirmDelete onConfirm={onRemove} label={`Delete ${p.name}`} disabled={busy} />
          </span>
        )}
      </div>
      {asking && (
        <Ask className="my-2" title={(p.is_active ? 'Switch off ' : 'Switch on ') + p.name + '?'} danger={p.is_active} busy={busy}
          text={p.is_active ? 'Guests stop getting it straight away. You can switch it on again.' : 'Guests get it on its days and times from now on.'}
          yes={p.is_active ? 'Yes, switch it off' : 'Yes, switch it on'} onNo={() => setAsking(false)}
          onYes={() => { setAsking(false); onToggle(!p.is_active) }} />
      )}
      <ErrorNote error={error} />
    </div>
  )
}

function Promotions() {
  const api = useApi()
  const qc = useQueryClient()
  const perm = usePermission('promotions')
  const canManage = perm.canManage
  const [editing, setEditing] = useState(null)   // null | { promo?, copyOf? }
  const list = useQuery({ queryKey: ['promotions'], queryFn: () => api.get('/promotions') })
  const catalog = useQuery({ queryKey: ['promotions-catalog'], queryFn: () => api.get('/promotions/catalog'), enabled: !!editing })
  const { data: venues = [] } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const refresh = () => qc.invalidateQueries({ queryKey: ['promotions'] })

  const reorder = useMutation({ mutationFn: ids => api.patch('/promotions/reorder', { ids }), onSettled: refresh })
  const toggle = useMutation({ mutationFn: ({ id, is_active }) => api.patch(`/promotions/${id}/active`, { is_active }), onSettled: refresh })
  const remove = useMutation({ mutationFn: id => api.delete(`/promotions/${id}`), onSettled: refresh })

  const promos = list.data || []
  const at = hereAt(useNow())
  const venueNames = Object.fromEntries(venues.map(v => [v.id, v.name]))
  const row = p => (
    <PromoRow p={p} at={at} venueNames={venueNames} canManage={canManage}
      onOpen={() => setEditing({ promo: p })} onCopy={() => setEditing({ copyOf: p })}
      onToggle={is_active => toggle.mutate({ id: p.id, is_active })} onRemove={() => remove.mutate(p.id)}
      busy={(toggle.isPending && toggle.variables.id === p.id) || (remove.isPending && remove.variables === p.id)}
      error={(toggle.variables?.id === p.id && toggle.error) || (remove.variables === p.id && remove.error) || null} />
  )

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Promotions" says={list.data ? promosSentence(promos, at) : ' '}>
        <ViewOnly perm={perm} />
        {canManage && promos.length > 0 && <Btn kind="main" onClick={() => setEditing({})}><Plus className="w-4 h-4" /> New promotion</Btn>}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-4xl space-y-4">
          {list.isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
          <ErrorNote error={list.error} />
          {list.data && !promos.length && (
            <EmptyPage icon={BadgePercent} title="No promotions yet" text="10% off lunch, a free drink over £30, two for one on Tuesdays: set one up and it comes off by itself.">
              {canManage && <Btn kind="main" onClick={() => setEditing({})}><Plus className="w-4 h-4" /> Make a promotion</Btn>}
            </EmptyPage>
          )}
          {promos.length > 0 && (
            <>
              <SortableRows items={promos} locked={!canManage} onReorder={ids => reorder.mutate(ids)} renderItem={row} />
              <ErrorNote error={reorder.error} />
              <p className="text-sm text-muted-foreground">
                The one at the top comes off first, and each one after it takes its discount off what is left.{canManage && ' Drag to change the order.'} To advertise a promotion on your website, add a Promotion block.
              </p>
            </>
          )}
        </div>
      </div>

      {editing && (
        <PromoEditor promo={editing.promo} copyOf={editing.copyOf} catalog={catalog}
          onClose={() => setEditing(null)} onSaved={refresh} />
      )}
    </div>
  )
}

export default inRole('promotions', 'Promotions', Promotions)
