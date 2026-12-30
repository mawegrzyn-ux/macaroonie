// src/components/themes/ThemeMaker.jsx
//
// The theme maker: themes made from a picture (a logo, a photo of the
// restaurant or the food, a mood board) and a few words, for the website's
// Brand & theme, kiosk designs, signage screen boards and printed menu designs.
//
//   <ThemeMakerButton target="website" current={theme} onApply={kit => ...} />
//
// The picture is read here: shrunk on a canvas, its main colours measured
// (extractPalette() in shared/themeKit.js), which gives three themes at once
// without any AI (kitsFromPalette()). With Pepper on, the picture, the
// measured colours and the words go to POST /api/ai/themes for themes made
// to suit. Every theme previews on any of the four places; Use this hands the
// kit to the designer (onApply), which fills its form for the person to save.
// The window's top is what a theme is made from, the themes are under it.
// Themes used are kept on this device (maca_theme_kits) to use elsewhere.

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { Image as ImageIcon, Loader2, Sparkles, Upload, Wand2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, EmptyPage, ErrorNote, Field, Modal, Segmented, inputCls } from '@/components/kit'
import { FileDropArea } from '@/components/FileDropArea'
import { MediaLibraryModal } from '@/components/media/MediaLibrary'
import { useAiStatus } from '@/components/ai/ChatView'
import { useWebsiteNames } from '@/components/website-builder/siteNames'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import {
  extractPalette, kitsFromPalette, normaliseKit, kitFontsUrl, kitFromCurrent, kitFromBrand,
  websiteThemeFromKit, kioskBrandFromKit, boardFromKit, printFromKit, PRINT_PAPER,
} from '@shared/themeKit.js'

const MAX_SIDE = 1024
const RECENT_KEY = 'maca_theme_kits'
const RECENT_MAX = 8

export const TARGET_NAMES = { website: 'Website', kiosk: 'Kiosk', board: 'Signage screen', print: 'Printed menu' }

const EXAMPLES = [
  'Warm and family-run',
  'Bold street food',
  'Calm and elegant',
  'Bright and fresh',
  'Dark and moody',
  'Make it warmer',
]

const stack = name => "'" + name + "', system-ui, sans-serif"

/** A Google Fonts stylesheet in the page while mounted. */
export function useFontLink(url) {
  useEffect(() => {
    if (!url) return undefined
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = url
    document.head.appendChild(link)
    return () => link.remove()
  }, [url])
}

/** The group's brand (Brand & theme) as a kit, or null while loading / when it has no colours yet. */
export function useBrandKit() {
  const api = useApi()
  const { data: site } = useQuery({ queryKey: ['tenant-site'], queryFn: () => api.get('/website/tenant-site'), staleTime: 60_000 })
  return useMemo(() => (site && site.theme?.colors ? kitFromBrand(site) : null), [site])
}

// ── Reading a picture ───────────────────────────────────────────

/** A picture file as { preview, data, media_type, palette }: at most 1024 px, JPEG. */
async function readPicture(blob) {
  if (!/^image\//.test(blob?.type || '')) throw new Error('That isn\'t a picture: use a JPEG, PNG, WebP, GIF or SVG.')
  const url = URL.createObjectURL(blob)
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image()
      i.onload = () => resolve(i)
      i.onerror = () => reject(new Error('That picture couldn\'t be read. Try another one.'))
      i.src = url
    })
    const w0 = img.naturalWidth || img.width || MAX_SIDE
    const h0 = img.naturalHeight || img.height || MAX_SIDE
    const scale = Math.min(1, MAX_SIDE / Math.max(w0, h0))
    const w = Math.max(1, Math.round(w0 * scale))
    const h = Math.max(1, Math.round(h0 * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(img, 0, 0, w, h)
    // Measured before the white backing, so a logo's see-through background doesn't count.
    const palette = extractPalette(ctx.getImageData(0, 0, w, h).data, { count: 8 })
    ctx.globalCompositeOperation = 'destination-over'
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)
    const preview = canvas.toDataURL('image/jpeg', 0.85)
    return { preview, data: preview.slice(preview.indexOf(',') + 1), media_type: 'image/jpeg', palette }
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function readPictureUrl(url) {
  let res
  try { res = await fetch(url) } catch { res = null }
  if (!res?.ok) throw new Error('That picture couldn\'t be opened here. Save it to the computer and upload it.')
  return readPicture(await res.blob())
}

// ── Themes used before (this device) ────────────────────────────

const kitKey = k => JSON.stringify([k.colors, k.fonts, k.shape, k.heading_case])

function loadRecent() {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]')
    return Array.isArray(list) ? list.slice(0, RECENT_MAX).map(k => normaliseKit(k, { source: 'recent' })) : []
  } catch { return [] }
}

function rememberKit(kit) {
  try {
    const k = normaliseKit(kit, { source: 'recent' })
    const list = [k, ...loadRecent().filter(r => kitKey(r) !== kitKey(k))].slice(0, RECENT_MAX)
    localStorage.setItem(RECENT_KEY, JSON.stringify(list))
  } catch { /* storage full or blocked: nothing to remember */ }
}

// ── Previews: what the kit becomes in each place ────────────────

function WebsitePreview({ kit, name }) {
  const t = websiteThemeFromKit(kit, {})
  const c = t.colors
  return (
    <div className="h-full p-3 flex flex-col gap-2" style={{ background: c.background, color: c.text, fontFamily: stack(t.typography.body_font) }}>
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-bold truncate" style={{ color: c.primary, fontFamily: stack(t.typography.heading_font) }}>{name}</span>
        <span style={{ color: c.muted }}>Menu · Book · Find us</span>
      </div>
      <div className="text-lg leading-tight font-bold" style={{ fontFamily: stack(t.typography.heading_font), color: c.primary }}>Seasonal food, all day</div>
      <div className="text-[11px]" style={{ color: c.muted }}>Fresh dishes in the heart of the neighbourhood.</div>
      <div className="mt-auto flex items-end gap-2">
        <div className="flex-1 p-2 text-[11px] min-w-0" style={{ background: c.surface, border: '1px solid ' + c.border, borderRadius: t.radii.md_px }}>
          <span className="block font-semibold truncate" style={{ fontFamily: stack(t.typography.heading_font) }}>Today&apos;s special</span>
          <span className="block truncate" style={{ color: c.muted }}>Ask the team</span>
        </div>
        <span className="px-3 py-2 text-[11px] font-semibold shrink-0" style={{ background: c.primary, color: '#ffffff', borderRadius: t.buttons.radius_px }}>Book a table</span>
      </div>
    </div>
  )
}

function KioskPreview({ kit }) {
  const b = kioskBrandFromKit(kit, {})
  const c = b.colors
  const caps = b.heading_case === 'upper' ? 'uppercase' : 'none'
  const r = Math.round(b.radius / 2)
  return (
    <div className="h-full p-2.5 flex flex-col gap-2" style={{ background: c.background, color: c.text, fontFamily: stack(b.font_body) }}>
      <div className="text-base font-bold leading-none" style={{ fontFamily: stack(b.font_heading), textTransform: caps }}>Burgers</div>
      <div className="grid grid-cols-2 gap-2 flex-1 min-h-0">
        {['Classic', 'Spicy'].map((d, i) => (
          <div key={d} className="p-1.5 flex flex-col text-[11px] min-w-0" style={{ background: c.surface, borderRadius: r }}>
            <div className="flex-1 min-h-[22px] relative" style={{ background: c.accent, opacity: 0.35, borderRadius: Math.max(2, r - 4) }} />
            <span className="font-semibold mt-1 truncate" style={{ fontFamily: stack(b.font_heading), textTransform: caps }}>{d}</span>
            <span className="flex items-center justify-between gap-1">
              <span style={{ color: c.muted }}>£{i ? '9.50' : '8.50'}</span>
              {i === 1 && <span className="px-1 rounded text-[9px] font-bold" style={{ background: c.accent, color: c.accent_text }}>NEW</span>}
            </span>
          </div>
        ))}
      </div>
      <div className="py-2 text-center text-xs font-bold" style={{ background: c.primary, color: c.primary_text, borderRadius: r, fontFamily: stack(b.font_heading), textTransform: caps }}>Add to order</div>
    </div>
  )
}

function BoardPreview({ kit }) {
  const l = boardFromKit(kit, {})
  const rows = [['Classic burger', '£8.50'], ['Chicken wings', '£6.95'], ['Loaded fries', '£4.50']]
  return (
    <div className="h-full p-3 flex flex-col gap-1.5" style={{ background: l.background, color: l.text_color, fontFamily: stack(l.font_body) }}>
      <div className="text-lg font-bold uppercase leading-none" style={{ color: l.accent_color, fontFamily: stack(l.font_heading) }}>Burgers</div>
      {rows.map(([n, p]) => (
        <div key={n} className="flex items-baseline justify-between gap-2 text-xs">
          <span className="truncate font-semibold" style={{ fontFamily: stack(l.font_heading) }}>{n}</span>
          <span className="font-bold shrink-0" style={{ color: l.accent_color }}>{p}</span>
        </div>
      ))}
      <div className="text-[11px]" style={{ color: l.muted_color }}>All served with salad</div>
      <div className="mt-auto text-base" style={{ color: l.accent_color, fontFamily: stack(l.font_script) }}>Made fresh every day</div>
    </div>
  )
}

function DisplayPreview({ kit }) {
  const k = normaliseKit(kit, { source: kit?.source })
  const c = k.colors
  const heading = stack(k.fonts.display || k.fonts.heading)
  return (
    <div className="h-full flex" style={{ background: c.background, color: c.text, fontFamily: stack(k.fonts.body) }}>
      <div className="flex-1 min-w-0 p-3 space-y-1.5 text-xs">
        {[['Green curry', '£11.50'], ['Lemonade', '£3.50']].map(([n, p]) => <div key={n} className="flex justify-between gap-2"><span className="truncate">{n}</span><span>{p}</span></div>)}
      </div>
      <div className="w-24 h-16 shrink-0 flex flex-col items-center justify-center" style={{ background: c.primary, color: c.primary_text, fontFamily: heading }}>
        <span className="text-[11px]">Total</span><span className="text-lg font-bold leading-none">£15.00</span>
      </div>
    </div>
  )
}

function PrintPreview({ kit }) {
  const p = printFromKit(kit, {})
  return (
    <div className="h-full p-3 flex flex-col gap-1" style={{ background: PRINT_PAPER, color: p.ink_color, fontFamily: stack(p.font_body) }}>
      <div className="text-center text-lg font-semibold leading-none" style={{ fontFamily: stack(p.font_heading) }}>Dinner</div>
      <div className="text-center text-sm leading-none" style={{ color: p.accent_color, fontFamily: stack(p.font_script) }}>from the kitchen</div>
      {[['Pan-fried sea bass', '18'], ['Wild mushroom risotto', '15']].map(([n, pr]) => (
        <div key={n} className="mt-1">
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <span className="font-semibold truncate" style={{ fontFamily: stack(p.font_heading) }}>{n}</span>
            <span className="font-semibold shrink-0" style={{ color: p.accent_color }}>{pr}</span>
          </div>
          <div className="text-[10px] truncate" style={{ color: p.muted_color }}>Seasonal greens, lemon butter</div>
        </div>
      ))}
    </div>
  )
}

export function KitPreview({ kit, target, name = 'Your restaurant', className }) {
  return (
    <div className={cn('h-40 overflow-hidden rounded-md border', className)} data-preview={target}>
      {target === 'kiosk' ? <KioskPreview kit={kit} />
        : target === 'display' ? <DisplayPreview kit={kit} />
        : target === 'board' ? <BoardPreview kit={kit} />
        : target === 'print' ? <PrintPreview kit={kit} />
        : <WebsitePreview kit={kit} name={name} />}
    </div>
  )
}

export function KitSwatches({ kit, className }) {
  const c = kit.colors
  return (
    <span className={cn('inline-flex rounded overflow-hidden border', className)} aria-hidden="true">
      {[c.background, c.surface, c.text, c.primary, c.accent].map((x, i) => (
        <span key={i} className="w-4 h-4" style={{ background: x }} />
      ))}
    </span>
  )
}

function KitCard({ kit, view, name, onUse, onMore, canMore, busy }) {
  return (
    <div className="border rounded-xl p-3 flex flex-col gap-3 bg-background" data-testid="tm-kit" data-kit-name={kit.name}>
      <KitPreview kit={kit} target={view} name={name} />
      <div className="min-w-0">
        <div className="flex items-start gap-2">
          <p className="text-sm font-semibold flex-1 min-w-0 break-words">{kit.name}</p>
          <KitSwatches kit={kit} className="shrink-0" />
        </div>
        {kit.about && <p className="text-xs text-muted-foreground mt-0.5">{kit.about}</p>}
        <p className="text-xs text-muted-foreground mt-0.5">
          Fonts: {[...new Set([kit.fonts.display, kit.fonts.heading, kit.fonts.body].filter(Boolean))].join(', ')}
        </p>
      </div>
      <div className="flex flex-wrap gap-2 mt-auto">
        <Btn className="flex-1" onClick={() => onUse(kit)} data-testid="tm-use">Use this</Btn>
        {canMore && <Btn kind="quiet" onClick={() => onMore(kit)} disabled={busy} data-testid="tm-more">More like this</Btn>}
      </div>
    </div>
  )
}

function KitGroup({ title, note, children, testId }) {
  return (
    <section className="space-y-2" data-testid={testId}>
      <div>
        <h3 className="text-base font-extrabold">{title}</h3>
        {note && <p className="text-sm text-muted-foreground">{note}</p>}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{children}</div>
    </section>
  )
}

// ── The window ──────────────────────────────────────────────────

export function ThemeMaker({ target, current, onApply, onClose }) {
  const api = useApi()
  const { data: ai } = useAiStatus()
  const canAi = !!ai?.can_chat
  // The group's look (its colours and logo) from tenant_site; the brand name
  // the samples show, read live by the names rule.
  const { data: site } = useQuery({ queryKey: ['tenant-site'], queryFn: () => api.get('/website/tenant-site'), staleTime: 60_000 })
  const { data: names } = useWebsiteNames()
  const brandName = names?.brand?.name || 'Your restaurant'

  const [picture, setPicture] = useState(null)       // { preview, data, media_type, palette }
  const [reading, setReading] = useState(false)
  const [prompt, setPrompt] = useState('')
  const [view, setView] = useState(target)
  const [aiKits, setAiKits] = useState([])
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [mediaOpen, setMediaOpen] = useState(false)
  const [recent] = useState(loadRecent)
  const fileRef = useRef(null)
  const resultsRef = useRef(null)
  const asked = useRef(0)
  const reads = useRef(0)   // the picture asked for last: one that arrives late doesn't take its place

  const pictureKits = useMemo(() => kitsFromPalette(picture?.palette || []), [picture])
  const brandKit = useMemo(() => (target !== 'website' && site?.theme?.colors ? kitFromBrand(site) : null), [target, site])
  const fontsUrl = useMemo(() => kitFontsUrl([...aiKits, ...pictureKits, ...recent, ...(brandKit ? [brandKit] : [])]), [aiKits, pictureKits, recent, brandKit])
  useFontLink(fontsUrl)

  async function takePicture(load) {
    const n = ++reads.current
    setReading(true)
    setError(null)
    try {
      const got = await load()
      if (n === reads.current) setPicture(got)
    } catch (e) {
      if (n === reads.current) setError(e.message || 'That picture couldn\'t be read.')
    } finally {
      if (n === reads.current) setReading(false)
    }
  }

  async function make({ like = null } = {}) {
    if (!canAi) return
    if (!picture && !prompt.trim() && !like) { setError('Add a picture or say what look you want.'); return }
    const n = ++asked.current
    setBusy(true)
    setError(null)
    try {
      const res = await api.post('/ai/themes', {
        target,
        prompt: prompt.trim(),
        // A variation needs the theme it starts from, not the picture again.
        image: picture && !like ? { media_type: picture.media_type, data: picture.data } : null,
        palette: (picture?.palette || []).map(p => ({ hex: p.hex, share: p.share })),
        current: current ? kitFromCurrent(target, current) : null,
        like,
        count: 3,
      })
      if (n !== asked.current) return
      setAiKits((res?.kits || []).map(k => normaliseKit(k, { source: 'ai' })))
      setNotes(res?.notes || '')
      // The themes are under the form.
      requestAnimationFrame(() => resultsRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
    } catch (e) {
      if (n === asked.current) setError(e?.body?.error || e.message || 'Themes couldn\'t be made. Try again.')
    } finally {
      if (n === asked.current) setBusy(false)
    }
  }

  function use(kit) {
    rememberKit(kit)
    onApply(normaliseKit(kit, { source: kit.source }))
    onClose()
  }

  const canMake = canAi && (!!picture || !!prompt.trim())
  const card = k => ({ kit: k, view, name: brandName, onUse: use, canMore: canAi, busy, onMore: kit => make({ like: kit }) })
  const nothing = !busy && !brandKit && !aiKits.length && !pictureKits.length && !recent.length

  return (
    <>
      <Modal title={'Make a look for the ' + TARGET_NAMES[target].toLowerCase()} onClose={onClose} wide testid="theme-maker"
        dirty={busy || !!picture || !!prompt.trim() || aiKits.length > 0}>
        <div className="grid sm:grid-cols-2 gap-x-6 gap-y-3 items-center">
          <FileDropArea onFiles={files => takePicture(() => readPicture(files[0]))} onRefused={setError} disabled={reading || busy}>
            <div className="rounded-xl border border-dashed p-3">
              {picture ? (
                <div className="space-y-2">
                  <img src={picture.preview} alt="Your picture" draggable={false} className="w-full h-36 object-contain rounded-lg bg-muted" />
                  <div data-testid="tm-palette">
                    <p className="text-xs text-muted-foreground mb-1">Its main colours</p>
                    <div className="flex h-8 rounded-lg overflow-hidden border">
                      {picture.palette.map(p => (
                        <span key={p.hex} title={p.hex} data-hex={p.hex} style={{ background: p.hex, flexGrow: Math.max(p.share, 0.04) }} />
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="h-36 flex flex-col items-center justify-center text-center text-sm text-muted-foreground gap-1">
                  {reading ? <Loader2 className="w-6 h-6 animate-spin" /> : <ImageIcon className="w-6 h-6" />}
                  <span>{reading ? 'Reading the picture' : 'Drop a picture here'}</span>
                </div>
              )}
            </div>
          </FileDropArea>
          <div className="space-y-3 min-w-0">
            <div>
              <h3 className="text-base font-extrabold">Start from a picture</h3>
              <p className="text-sm text-muted-foreground">Your logo, the restaurant, the food, or anything with the look you want.</p>
            </div>
            <input ref={fileRef} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden="true" data-testid="tm-file"
              onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) takePicture(() => readPicture(f)) }} />
            <div className="flex flex-wrap gap-2">
              {site?.logo_url && (
                <Btn onClick={() => takePicture(() => readPictureUrl(site.logo_url))} disabled={reading} data-testid="tm-logo">Use our logo</Btn>
              )}
              <Btn onClick={() => fileRef.current?.click()} disabled={reading}><Upload className="w-4 h-4" /> Upload a picture</Btn>
              <Btn onClick={() => setMediaOpen(true)} disabled={reading} data-testid="tm-media">Choose one of yours</Btn>
              {picture && <Btn kind="quiet" onClick={() => { reads.current++; setReading(false); setPicture(null); setError(null) }}>Take off</Btn>}
            </div>
            {!canAi && (
              <p className="text-xs text-muted-foreground" data-testid="tm-no-ai">
                The looks come from the picture&apos;s own colours. {ASSISTANT_NAME} can also make them from your words, but
                isn&apos;t {ai && ai.configured !== false && !ai.enabled ? 'switched on for your group' : 'available here'}.
              </p>
            )}
          </div>
        </div>
        {canAi && (
          <div className="space-y-3">
            <Field label={'Or say the look you want, and ' + ASSISTANT_NAME + ' makes it'} hint="In your own words. You can do both.">
              <textarea value={prompt} onChange={e => setPrompt(e.target.value.slice(0, 1000))} rows={2} data-testid="tm-prompt"
                placeholder="e.g. Relaxed Italian, terracotta and olive, handwritten touches" className={cn(inputCls, 'h-auto py-2')} />
            </Field>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Some looks to start from">
              {EXAMPLES.map(x => (
                <Btn key={x} className="px-3" onClick={() => setPrompt(p => (p.trim() ? p.trim() + ', ' : '') + x.toLowerCase())}>{x}</Btn>
              ))}
            </div>
            <Btn kind="main" busy={busy} disabled={!canMake} onClick={() => make()} data-testid="tm-make">
              {!busy && <Sparkles className="w-4 h-4" />}
              {busy ? ASSISTANT_NAME + ' is making them' : aiKits.length ? 'Make 3 new ones' : 'Make 3 looks'}
            </Btn>
          </div>
        )}
        {error && <div data-testid="tm-error"><ErrorNote error={error} /></div>}

        <div className="space-y-5 pt-1" ref={resultsRef}>
          {nothing ? (
            <EmptyPage icon={Wand2} title="The looks show here"
              text={canAi ? 'Add a picture and some show at once, or say what you want and press Make 3 looks.' : 'Add a picture and three show at once.'} />
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-medium">See them on</span>
              <Segmented label="See them on" value={view} onChange={setView}
                options={Object.entries(TARGET_NAMES).map(([value, label]) => ({ value, label, testid: 'tm-view-' + value }))} />
            </div>
          )}

          {(busy || aiKits.length > 0) && (
            <KitGroup title={'From ' + ASSISTANT_NAME} note={notes} testId="tm-ai-kits">
              {busy
                ? [0, 1, 2].map(i => <div key={i} className="h-64 rounded-xl border bg-muted animate-pulse" />)
                : aiKits.map((k, i) => <KitCard key={'ai' + i} {...card(k)} />)}
            </KitGroup>
          )}
          {pictureKits.length > 0 && (
            <KitGroup title="From your picture" note="Made from the colours measured in it." testId="tm-picture-kits">
              {pictureKits.map((k, i) => <KitCard key={'p' + i} {...card(k)} />)}
            </KitGroup>
          )}
          {brandKit && (
            <KitGroup title="Your brand" note="The colours and fonts on Brand & theme." testId="tm-brand-kit">
              <KitCard {...card(brandKit)} />
            </KitGroup>
          )}
          {recent.length > 0 && (
            <KitGroup title="Looks you used before" note="On this device, so one look can go on the website, kiosks, screens and print." testId="tm-recent-kits">
              {recent.map((k, i) => <KitCard key={'r' + i} {...card(k)} />)}
            </KitGroup>
          )}
        </div>
      </Modal>
      {mediaOpen && (
        <MediaLibraryModal open mode="picker" kind="image" onClose={() => setMediaOpen(false)}
          onPick={url => { setMediaOpen(false); takePicture(() => readPictureUrl(url)) }} />
      )}
    </>
  )
}

/**
 * The button a designer shows (people who can change the design only). After
 * a look is used it says so until the next one, as the form still needs Save;
 * a form that knows says with `filled` whether it still holds something not
 * saved.
 */
export function ThemeMakerButton({ target, current, onApply, className, label = 'Make a look', filled = true }) {
  const [open, setOpen] = useState(false)
  const [used, setUsed] = useState(null)
  useEffect(() => { if (!filled) setUsed(null) }, [filled])
  // Designers other than the website's can take the brand in one tap.
  const brandKit = useBrandKit()
  const brand = target !== 'website' ? brandKit : null
  return (
    <>
      <span className={cn('inline-flex flex-wrap items-center gap-2', className)}>
        <Btn onClick={() => setOpen(true)} data-testid="theme-maker-open"><Wand2 className="w-4 h-4" /> {label}</Btn>
        {brand && (
          <Btn onClick={() => { setUsed(brand.name); onApply(brand) }} data-testid="theme-use-brand" title="The colours and fonts on Brand & theme" aria-label="Use the brand">
            <KitSwatches kit={brand} className="shrink-0" /> Use the brand
          </Btn>
        )}
        {used && filled && (
          <span className="text-sm text-muted-foreground" role="status" data-testid="theme-maker-used">
            Filled in from &ldquo;{used}&rdquo;. Check it, then save.
          </span>
        )}
      </span>
      {/* In <body>: designers sit in fieldsets and scrolled panels. */}
      {open && createPortal(
        <div onClick={e => e.stopPropagation()}>
          <ThemeMaker target={target} current={current} onClose={() => setOpen(false)}
            onApply={kit => { setUsed(kit.name); onApply(kit) }} />
        </div>,
        document.body,
      )}
    </>
  )
}
