// src/components/pos/PromptLook.jsx
//
// An order flow prompt's look in the designer (ask.look, shared/pos/
// orderFlows.js): the Look step, which edits one channel at a time (the
// top, the background, the dishes, the colours), and the preview drawn
// in that channel's look, as staff or guests see it. Each channel the flow runs on has a look of its
// own: tills, kiosks and online ordering look different, so one prompt can
// be a band of the brand colour on the website and plain on the till.
//
// Colours are picked from the channel's theme: tills and online ordering
// take the brand's (Brand & theme; a location with its own Brand & theme
// uses its own), kiosks their kiosk design's. A theme colour is stored as
// its name, so it follows the theme; a colour of its own is stored as a
// code. The catalogue (GET /pos/order-flows/catalog) sends the themes:
// themes.brand and themes.kiosk (each design's colours, most used first).

import { useEffect, useState } from 'react'
import { Check, Copy, RotateCcw, MessageSquarePlus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Btn, Check as Tick, Field, Pick, Section, Segmented, inputCls } from '@/components/kit'
import { Fold, money } from '@/components/pos/shared'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { PicturePick } from '@/components/media/PicturePick'
import { CHECKER, inkOn } from '@/components/ColourPicker'
import {
  promptLook, hasOwnLook, promptStyle, promptBackground, promptColourText,
  PROMPT_ROLES, PROMPT_ROLE_NAMES, PROMPT_SHADE_MAX, APP_NAMES, FLOW_APPS,
} from '@shared/pos/orderFlows.js'

const HEX = /^#[0-9a-f]{6}$/i
const isHex = v => HEX.test(v || '')

const HEADERS = [
  { value: 'plain', label: 'Plain' },
  { value: 'band', label: 'Band of colour' },
  { value: 'picture', label: 'Picture' },
]
const ALIGNS = [
  { value: 'left', label: 'Left' },
  { value: 'center', label: 'Centred' },
]
const DISHES = [
  { value: 'cards', label: 'Cards' },
  { value: 'rows', label: 'Rows' },
]
const HEADER_WORDS = { plain: 'a plain top', band: 'a band of colour', picture: 'a picture on top' }
const lower = s => s.charAt(0).toLowerCase() + s.slice(1)
/** On which screens, in a sentence: "on tills", "on kiosks", "online". */
const onWords = app => ({ till: 'on tills', kiosk: 'on kiosks', online: 'online' })[app]

/** The channels whose look can be set: the ones the flow runs on (all three while none is picked). */
export const lookApps = f => (f?.apps?.length ? f.apps : FLOW_APPS)

/**
 * A channel's theme in the designer: { theme (the colours as codes),
 * standard (its prompt's own background), words (its standard text
 * colour), source (where the colours come from, in words) }.
 */
export function channelTheme(app, themes, kioskId = null) {
  if (app === 'kiosk') {
    const list = themes?.kiosk || []
    const d = list.find(x => x.id === kioskId) || list[0] || null
    const c = d?.colours || {}
    const sheet = c.surface === 'transparent' ? c.background : c.surface
    return {
      theme: c, standard: isHex(sheet) ? sheet : '#ffffff', words: isHex(c.text) ? c.text : '#1f2937',
      source: d ? 'the kiosk design ' + d.name : 'the kiosk design',
    }
  }
  const b = themes?.brand || {}
  return {
    theme: b,
    standard: app === 'online' && isHex(b.background) ? b.background : '#ffffff',
    words: app === 'online' && isHex(b.text) ? b.text : '#0f172a',
    source: 'the brand (Brand & theme)',
  }
}

/** The Look box's lines: each channel's look in words. */
export function lookLines(f) {
  return lookApps(f).map(app => {
    if (!hasOwnLook(f, app)) return APP_NAMES[app] + ': the standard look.'
    const l = promptLook(f, app)
    const bits = [HEADER_WORDS[l.header.style], (l.dishes === 'cards' ? 'dishes as cards' : 'dishes in rows') + (l.pictures ? ' with pictures' : ', no pictures')]
    if (l.background.image_url) bits.push('a picture behind')
    else if (l.colours.window) bits.push('its own background')
    return APP_NAMES[app] + ': ' + bits.join(', ') + '.'
  })
}

/** Pick which channel's look to edit or preview (outside any read-only fieldset: viewers can look at each). */
export function ChannelSwitch({ f, app, setApp, testid = 'look-app' }) {
  const apps = lookApps(f)
  if (apps.length < 2) return null
  return <Segmented value={app} onChange={setApp} label="Where it shows" testid={testid} options={apps.map(a => ({ value: a, label: APP_NAMES[a] }))} />
}

/** Which kiosk design's colours the swatches and the preview show (several designs). */
export function KioskDesignPick({ themes, kioskId, setKioskId }) {
  const list = themes?.kiosk || []
  if (list.length < 2) return null
  const value = list.some(d => d.id === kioskId) ? kioskId : list[0].id
  return (
    <Field label="Shown in the kiosk design" hint="Each kiosk takes the theme's colours from its own design.">
      <Pick className="w-full" value={value || ''} onChange={v => setKioskId(v || null)} data-testid="look-kiosk-design">
        {list.map(d => (
          <option key={d.id || 'standard'} value={d.id || ''}>
            {d.name}{d.used_by ? ' (' + d.used_by + ' kiosk' + (d.used_by === 1 ? '' : 's') + ')' : ''}
          </option>
        ))}
      </Pick>
    </Field>
  )
}

/** One colour of the look: Standard, a theme colour (follows the theme) or a code of its own. */
function LookColour({ label, value, onChange, theme, standardLabel = 'Standard', testid }) {
  const custom = isHex(value) ? value.toLowerCase() : null
  const [text, setText] = useState(custom || '')
  useEffect(() => { setText(custom || '') }, [custom])
  return (
    <div role="group" aria-label={label} data-testid={testid}>
      <p className="text-sm font-medium mb-1">
        {label}: <span className="font-normal text-muted-foreground" data-testid={testid + '-value'}>{value == null ? standardLabel : promptColourText(value)}</span>
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        <Btn aria-pressed={value == null} onClick={() => onChange(null)} data-testid={testid + '-standard'}
          className={cn(value == null && 'bg-foreground text-background border-foreground hover:bg-foreground office:hover:bg-foreground')}>{standardLabel}</Btn>
        {PROMPT_ROLES.map(r => {
          const hex = isHex(theme?.[r]) ? theme[r].toLowerCase() : null
          const on = value === r
          return (
            // kit-ok: a colour is its own button
            <button key={r} type="button" aria-pressed={on} onClick={() => onChange(r)} data-testid={testid + '-' + r}
              aria-label={PROMPT_ROLE_NAMES[r]} title={PROMPT_ROLE_NAMES[r] + (hex ? ' (' + hex + ')' : ' (see-through)')}
              className={cn('relative w-12 h-12 rounded-lg border touch-manipulation flex items-center justify-center shrink-0',
                on ? 'ring-2 ring-foreground ring-offset-2' : 'hover:ring-1 hover:ring-foreground/40')}
              style={{ background: hex || CHECKER }}>
              {on && <Check className="w-4 h-4" style={{ color: hex ? inkOn(hex) : '#000000' }} />}
            </button>
          )
        })}
        <span className={cn('relative shrink-0 rounded-lg', custom && 'ring-2 ring-foreground ring-offset-2')}>
          <input type="color" value={custom || '#000000'} onChange={e => onChange(e.target.value.toLowerCase())}
            aria-label={label + ': a colour of its own'} title="A colour of its own" data-testid={testid + '-custom'}
            className="block w-12 h-12 rounded-lg border bg-background p-1 cursor-pointer touch-manipulation" />
        </span>
        <input value={text} maxLength={7} spellCheck={false} placeholder="#rrggbb" aria-label={label + ' code'} data-testid={testid + '-code'}
          onChange={e => { const t = e.target.value.trim(); setText(t); if (isHex(t)) onChange(t.toLowerCase()) }}
          className={cn(inputCls, 'w-28 px-2 font-mono')} />
      </div>
    </div>
  )
}

/**
 * The Look step: one channel's look at a time (app). set: the designer's
 * patch setter; the draft is normalised on every change, so a look put back
 * to the channel's standard one stops being stored by itself.
 */
export function LookPanel({ f, set, app, setApp, themes, kioskId, setKioskId, readOnly }) {
  const apps = lookApps(f)
  const own = hasOwnLook(f, app)
  const l = promptLook(f, app)
  const { theme, source } = channelTheme(app, themes, kioskId)
  const put = (a, part) => set({ ask: { ...f.ask, look: { ...(f.ask.look || {}), [a]: part } } })
  const change = patch => put(app, { ...l, ...patch })
  const header = patch => change({ header: { ...l.header, ...patch } })
  const background = patch => change({ background: { ...l.background, ...patch } })
  const colour = k => v => change({ colours: { ...l.colours, [k]: v } })
  const others = apps.filter(a => a !== app)
  const on = onWords(app)
  const picked = list => list.filter(([, v]) => v != null).length
  const words = [['The question', l.colours.title], ['Words', l.colours.text], ['Dishes', l.colours.cards], ['No thanks', l.colours.button]]
  return (
    <div className="space-y-4">
      <ChannelSwitch f={f} app={app} setApp={setApp} testid="look-panel-app" />
      {app === 'kiosk' && <KioskDesignPick themes={themes} kioskId={kioskId} setKioskId={setKioskId} />}
      <p className="text-sm text-muted-foreground" data-testid="look-state" data-own={own ? '1' : '0'}>
        {own ? 'It has a look of its own ' + on + '.' : 'It has the standard look ' + on + '. Change anything below to give it one of its own.'}
      </p>
      <ReadOnlyFieldset disabled={readOnly}>
        <div className="space-y-4">
          <Field group label="At the top">
            <Segmented value={l.header.style} options={HEADERS} onChange={v => header({ style: v })} label="At the top" />
          </Field>
          {l.header.style === 'picture' && (
            <div className="flex items-center gap-3" data-testid="look-header-picture">
              <PicturePick url={l.header.image_url} onChange={v => header({ image_url: v || null })} scope="order-flows" size="wide" label="header picture" />
              <span className="text-sm text-muted-foreground">
                {l.header.image_url ? 'Three times as wide as it is tall.' : 'Pick a picture. Until then the top is plain.'}
              </span>
            </div>
          )}
          {l.header.style === 'band' && (
            <LookColour label="The band" value={l.colours.header} onChange={colour('header')} theme={theme} standardLabel="Main colour" testid="look-colour-header" />
          )}
          <Field group label="The question sits">
            <Segmented value={l.header.align} options={ALIGNS} onChange={v => header({ align: v })} label="The question sits" />
          </Field>
          <Field group label="The dishes are">
            <Segmented value={l.dishes} options={DISHES} onChange={v => change({ dishes: v })} label="The dishes are" />
          </Field>
          <Tick label="Show the dishes' pictures" checked={l.pictures} onChange={v => change({ pictures: v })}
            hint={l.dishes === 'cards' ? 'Big, on top of each card.' : 'Small, beside each name.'} />

          <Fold id="look-background" title="Background" says={l.background.image_url ? 'A picture behind it.' : l.colours.window ? promptColourText(l.colours.window) : 'Standard.'}>
            <LookColour label="Colour" value={l.colours.window} onChange={colour('window')} theme={theme} testid="look-colour-window" />
            <div className="flex items-center gap-3" data-testid="look-background-picture">
              <PicturePick url={l.background.image_url} onChange={v => background({ image_url: v || null })} scope="order-flows" size="wide" label="background picture" />
              <span className="text-sm text-muted-foreground">
                {l.background.image_url ? 'Behind the question, with its background colour laid over it.' : 'A picture behind the question, if you like.'}
              </span>
            </div>
            {l.background.image_url && (
              <label className="block" data-testid="look-shade">
                <span className="block text-sm font-medium mb-1">
                  The colour over the picture: <span className="font-normal text-muted-foreground tabular-nums">{l.background.shade}%</span>
                </span>
                <input type="range" min={0} max={PROMPT_SHADE_MAX} step={5} value={l.background.shade}
                  onChange={e => background({ shade: Number(e.target.value) })} aria-label="The background colour over the picture"
                  className="w-full h-12 touch-manipulation accent-[hsl(var(--primary-ink,var(--primary)))]" />
                <span className="block text-sm text-muted-foreground">More keeps the words easy to read. At 0 the picture shows as it is.</span>
              </label>
            )}
          </Fold>

          <Fold id="look-colours" title="Colours of the words, dishes and button" says={picked(words) ? words.filter(([, v]) => v != null).map(([k, v]) => k + ' ' + lower(promptColourText(v))).join(', ') + '.' : 'All standard.'}>
            <LookColour label="The question" value={l.colours.title} onChange={colour('title')} theme={theme} testid="look-colour-title" />
            <LookColour label="Words" value={l.colours.text} onChange={colour('text')} theme={theme} testid="look-colour-text" />
            <LookColour label="Dishes" value={l.colours.cards} onChange={colour('cards')} theme={theme} testid="look-colour-cards" />
            <LookColour label="No thanks" value={l.colours.button} onChange={colour('button')} theme={theme} testid="look-colour-button" />
          </Fold>
          <p className="text-sm text-muted-foreground">
            The swatches come from {source}, and follow it when it changes. Words on a colour turn dark or light to stay easy to read.
          </p>

          {!readOnly && own && (
            <div className="flex flex-wrap gap-2">
              <Btn onClick={() => put(app, null)} data-testid="look-standard"><RotateCcw className="w-4 h-4" /> Back to the standard look</Btn>
              {others.map(a => (
                <Btn key={a} onClick={() => put(a, l)} data-testid={'look-copy-' + a}><Copy className="w-4 h-4" /> Same look {onWords(a)}</Btn>
              ))}
            </div>
          )}
        </div>
      </ReadOnlyFieldset>
    </div>
  )
}

/** The prompt drawn in a channel's look (approximately: each channel has its own fonts and spacing). */
export function PromptPreview({ f, names, app, setApp, themes, kioskId, setKioskId }) {
  const { theme, standard, words, source } = channelTheme(app, themes, kioskId)
  const st = promptStyle(f, app, theme)
  const bg = promptBackground(st, standard) || standard
  const band = st.header.style === 'band'
  const picture = st.header.style === 'picture' && st.header.picture
  const rows = st.dishes === 'rows'
  const centre = st.header.align === 'center'
  const ink = st.text || words
  const muted = isHex(theme.muted) && !st.window ? theme.muted : null
  const dishes = f.ask.item_ids
  const standardCard = app === 'till' ? '#ffffff' : app === 'kiosk' ? (isHex(theme.surface) ? theme.surface : theme.background) : null
  const cardStyle = st.cards
    ? { background: st.cards, color: st.cards_ink }
    : { background: standardCard || 'transparent', color: ink }
  const cardEdge = app === 'kiosk' ? 'shadow-md border-transparent' : 'border-slate-200'
  const head = (
    <div className={cn(centre && 'text-center')}>
      <p className="text-lg font-semibold leading-tight" style={{ color: st.title || undefined }} data-testid="preview-title">{f.ask.title || 'Your question'}</p>
      {f.ask.message && (
        <p className="text-sm mt-0.5" style={{ color: st.message || muted || undefined, opacity: st.message || muted ? undefined : 0.7 }} data-testid="preview-message">{f.ask.message}</p>
      )}
    </div>
  )
  return (
    <Section title={app === 'till' ? 'What staff see' : 'What guests see'} hint={'Near enough: letters and sizes differ a little ' + onWords(app) + '.'}>
      {/* In the body, not the header's actions: on a phone the header would squeeze the title into a sliver. */}
      <ChannelSwitch f={f} app={app} setApp={setApp} testid="preview-app" />
      {app === 'kiosk' && <KioskDesignPick themes={themes} kioskId={kioskId} setKioskId={setKioskId} />}
      <div className="rounded-2xl bg-slate-900 p-4">
        <div className="own-look rounded-2xl overflow-hidden shadow-xl" style={{ background: bg, color: ink }} data-testid="preview-prompt"
          data-app={app} data-look={st.own ? 'own' : 'standard'} data-header={st.header.style} data-dishes={st.dishes} data-pictures={st.pictures ? '1' : '0'}>
          {band && <div className="px-4 py-3" style={{ background: st.band }} data-testid="preview-band">{head}</div>}
          {picture && <img src={picture} alt="" className="block w-full aspect-[3/1] object-cover" data-testid="preview-picture" />}
          <div className="p-4 space-y-3">
            {!band && (
              <div className="flex items-start gap-3">
                {app === 'till' && !picture && !centre && (
                  <span className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0"><MessageSquarePlus className="w-5 h-5" /></span>
                )}
                <div className="flex-1 min-w-0">{head}</div>
              </div>
            )}
            <div className={cn('grid gap-2', rows ? 'grid-cols-1' : 'grid-cols-2')}>
              {dishes.map(id => {
                const pic = st.pictures ? names.images?.[id] || null : null
                const letter = (names.items[id] || '?').trim().charAt(0).toUpperCase()
                return (
                  <div key={id} className={cn('rounded-xl border-2 overflow-hidden', cardEdge, rows ? 'flex items-center gap-2 p-2 min-h-[56px]' : 'flex flex-col min-h-[64px]')}
                    style={cardStyle} data-testid="preview-dish">
                    {st.pictures && rows && pic && <img src={pic} alt="" className="w-11 h-11 rounded-lg object-cover shrink-0" data-testid="preview-dish-picture" />}
                    {st.pictures && !rows && (pic
                      ? <img src={pic} alt="" className="block w-full aspect-[4/3] object-cover" data-testid="preview-dish-picture" />
                      : app !== 'till' && <span className="w-full aspect-[4/3] bg-black/5 flex items-center justify-center text-2xl font-bold opacity-50">{letter}</span>)}
                    <span className={cn('flex flex-col justify-between min-w-0', rows ? 'flex-1' : 'p-2 flex-1')}>
                      <span className="text-sm font-medium leading-tight">{names.items[id] || 'A dish no longer on the menu'}</span>
                      {names.prices[id] != null && <span className="text-xs tabular-nums opacity-75">{money(names.prices[id])}</span>}
                    </span>
                  </div>
                )
              })}
              {!dishes.length && <p className="col-span-2 text-sm opacity-70">The dishes it offers show here.</p>}
            </div>
            <div className="flex justify-center">
              <span className="flex-1 h-12 rounded-xl border flex items-center justify-center text-sm font-medium" data-testid="preview-done"
                style={st.button ? { background: st.button, color: st.button_ink, borderColor: st.button } : { borderColor: 'currentColor', opacity: 0.85 }}>
                No thanks
              </span>
            </div>
          </div>
        </div>
      </div>
      <p className="text-sm text-muted-foreground" data-testid="preview-hint">
        {f.ask.pick === 'several' && dishes.length > 1
          ? 'Each tap adds one of that dish. No thanks turns into Done once one is added.'
          : 'A tap on a dish adds it and closes the question.'}
      </p>
      <p className="text-sm text-muted-foreground" data-testid="preview-theme">
        The colours come from {source}{app !== 'kiosk' ? '. A venue with a Brand & theme of its own uses that' : ''}.
      </p>
    </Section>
  )
}
