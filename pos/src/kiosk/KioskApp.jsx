// The self-order kiosk (docs/POS.md section 10). A device paired as a kiosk
// opens this instead of the till; the design editor in Store tech opens it
// as a live preview. The design (shared/kiosk.js) sets every colour, font
// and corner through --k-* variables (kiosk.css).
//
//   start -> menu (+ item builder) -> basket -> name / table number ->
//   how to pay -> card reader -> sending -> order number -> start
// A guest who walks away is asked "Are you still there?", then the order is
// cleared. Five quick taps in the top-left corner of the start screen open a
// small staff panel.

import { useEffect, useMemo, useRef, useState } from 'react'
import { RefreshCw, Wifi, WifiOff, X, Accessibility } from 'lucide-react'
import { kioskFontsUrl, kioskFontStack, kioskTextVars, partColours } from '@shared/kiosk.js'
import { fontFaceCss } from '@shared/brandFonts.js'
import { useKiosk, bootKiosk, bootPreview, bootShare, bootReplay, bootDemo, textsFor, restart, checkForChanges, loadConfig, setReach, getState, disconnect, moveKiosk, waitingReason } from './store.js'
import { whenSafeToReload, idleFor } from '../lib/appUpdate.js'
import { belongsHere } from '../lib/appHost.js'
import { MoveNotice } from '../components/MoveNotice.jsx'
import Start, { Media } from './Start.jsx'
import Menu from './Menu.jsx'
import Builder from './Builder.jsx'
import Allergens from './Allergens.jsx'
import { Basket, Details, Pay, Card, Placing, Done, Failed } from './Checkout.jsx'
import { Voucher } from './Voucher.jsx'
import FlowPrompt from './FlowPrompt.jsx'
import { cx, Sheet } from './parts.jsx'
import { useKioskViewport, useKioskBox, kioskZoomNow, layoutWindow } from './viewport.js'
import { useKioskGuestDisplay } from './guestDisplay.js'
import { useJourneyState, startJourneys, listenForReplay, useReplayBox } from './journey.js'
import { pullTimes, pullText } from '@shared/pos/pullTimes.js'
import './kiosk.css'

const IDLE_FREE = new Set(['start', 'done', 'placing'])

/**
 * The group's own fonts the design names (brand fonts: config.fonts,
 * kioskSvc.js): their @font-face rules in one style element. The files come
 * from this kiosk's own address (/uploads), kept by its service worker.
 */
function useOwnFonts(fonts) {
  const css = useMemo(() => fontFaceCss(fonts || []), [fonts])
  useEffect(() => {
    let el = document.getElementById('k-own-fonts')
    if (!css) { el?.remove(); return }
    if (!el) {
      el = document.createElement('style')
      el.id = 'k-own-fonts'
      document.head.appendChild(el)
    }
    if (el.textContent !== css) el.textContent = css
  }, [css])
}

function useDesignStyle(design) {
  const style = useMemo(() => {
    if (!design) return {}
    const c = design.brand.colors
    // The bottom bars and the sections down the side: their own colours, or what they follow.
    const p = partColours(c)
    return {
      '--k-bg': c.background, '--k-surface': c.surface, '--k-text': c.text, '--k-muted': c.muted,
      '--k-primary': c.primary, '--k-primary-text': c.primary_text, '--k-accent': c.accent, '--k-accent-text': c.accent_text,
      '--k-bar': p.bar, '--k-bar-text': p.bar_text, '--k-rail': p.rail, '--k-rail-text': p.rail_text,
      // Pop-up sheets stay solid when the cards are See-through.
      '--k-sheet': c.surface === 'transparent' ? c.background : c.surface,
      '--k-radius': design.brand.radius + 'px',
      '--k-font-head': kioskFontStack(design.brand.font_heading), '--k-font-body': kioskFontStack(design.brand.font_body),
      // Text sizes: body, headings, buttons and prices (kiosk.css).
      ...kioskTextVars(design),
    }
  }, [design])
  // The design's fonts, once per change.
  const url = design ? kioskFontsUrl(design) : null
  useEffect(() => {
    if (!url) return
    let link = document.getElementById('k-fonts')
    if (!link) {
      link = document.createElement('link')
      link.id = 'k-fonts'
      link.rel = 'stylesheet'
      document.head.appendChild(link)
    }
    if (link.href !== url) link.href = url
  }, [url])
  return style
}

/** Keep the screen on while the kiosk is open (where the browser allows it; not the editor's preview). */
function useWakeLock(off) {
  useEffect(() => {
    if (off) return
    let lock = null
    const take = async () => { try { lock = await navigator.wakeLock?.request('screen') } catch { /* not allowed */ } }
    take()
    const onVis = () => { if (!document.hidden) take() }
    document.addEventListener('visibilitychange', onVis)
    return () => { document.removeEventListener('visibilitychange', onVis); try { lock?.release() } catch { /* gone */ } }
  }, [off])
}

function Idle({ s, texts }) {
  const last = useRef(Date.now())
  const warning = useRef(false)
  // The countdown is part of the guest's visit (journey.js): a replay shows it.
  const [left, setLeft] = useJourneyState('idle', null)
  const d = s.config.design.behaviour
  useEffect(() => {
    // Any touch counts, except while the warning is up: then only its own
    // button (or the background) answers it, on click, so the tap can't land
    // on the menu underneath.
    const touch = () => { if (!warning.current) last.current = Date.now() }
    window.addEventListener('pointerdown', touch, true)
    window.addEventListener('keydown', touch, true)
    return () => { window.removeEventListener('pointerdown', touch, true); window.removeEventListener('keydown', touch, true) }
  }, [])
  useEffect(() => {
    const id = setInterval(() => {
      const st = getState()
      if (IDLE_FREE.has(st.screen) || st.preview || st.card_waiting) { last.current = Date.now(); warning.current = false; setLeft(null); return }
      const idle = (Date.now() - last.current) / 1000
      if (idle < d.idle_secs) return
      const n = Math.ceil(d.idle_secs + d.warn_secs - idle)
      if (n <= 0) { last.current = Date.now(); warning.current = false; setLeft(null); restart('timeout'); return }
      warning.current = true
      setLeft(n)
    }, 500)
    return () => clearInterval(id)
  }, [d.idle_secs, d.warn_secs])
  const here = () => { last.current = Date.now(); warning.current = false; setLeft(null) }
  if (left == null || IDLE_FREE.has(s.screen)) return null
  return (
    <Sheet onClose={here}>
      <div className="flex flex-col items-center gap-[var(--k-pad)] text-center" data-testid="k-idle">
        <div className="k-head text-[2.2em]">{texts.ui('still_there')}</div>
        <div className="text-[1.2em]">{texts.ui('still_there_body', { n: left })}</div>
        <button className="k-btn k-btn-primary k-btn-big" onClick={here} data-testid="k-idle-here">{texts.ui('im_here')}</button>
      </div>
    </Sheet>
  )
}

// The menu's pictures kept on the device for when the internet is down (photos.js).
function photosText(p) {
  if (!p) return 'Checking…'
  if (!p.total) return 'None in the menu'
  if (p.saved == null) return 'Not kept on this screen (no offline storage)'
  if (p.busy) return 'Saving: ' + p.saved + ' of ' + p.total
  return p.saved === p.total ? 'All ' + p.total + ' saved' : p.saved + ' of ' + p.total + ' saved (' + leftText(p) + ')'
}

// Why the rest isn't on the device: no room for a video, kept in cloud
// storage that doesn't let the kiosk save it (its CORS setting), or simply
// not downloaded yet.
function leftText(p) {
  const rest = p.total - p.saved - (p.elsewhere || 0) - (p.big || 0)
  return [
    p.big ? p.big + ' too big to keep here' : null,
    p.elsewhere ? p.elsewhere + ' in cloud storage the kiosk can\'t save from yet' : null,
    rest > 0 ? (p.big || p.elsewhere ? rest + ' more' : 'the rest') + ' when the connection allows' : null,
  ].filter(Boolean).join(', ')
}

// The design's videos kept on the device (photos.js saveVideos()).
function videosText(v) {
  if (!v) return 'Checking…'
  if (!v.total) return 'None in the design'
  if (v.saved == null) return 'Not kept on this screen (no offline storage)'
  if (v.busy) return 'Saving: ' + v.saved + ' of ' + v.total
  return v.saved === v.total ? 'All ' + v.total + ' saved' : v.saved + ' of ' + v.total + ' saved (' + leftText(v) + ')'
}

// When the menu, prices and sold out were last asked for (lib/livePull.js).
const clock = t => (t ? new Date(t).toLocaleTimeString('en-GB') : 'not yet')
const checkedText = c => 'Prices and sold out ' + clock(c?.live) + ', whole menu ' + clock(c?.content)
// How often this kiosk asks (Store tech, Device updates).
const pullLine = pull => {
  const t = pullTimes(pull)
  return (t.live ? 'Prices every ' + pullText(t.live) : 'Prices only when told') + ', menu every ' + pullText(t.content)
}

// The screen as the browser reports it, against the design's (viewport.js):
// the zoom it gets and whether bars keep the design's shape.
function screenText(screen, box) {
  const k = kioskZoomNow().zoom
  const size = Math.round(window.screen?.width || 0) + ' x ' + Math.round(window.screen?.height || 0)
  const parts = [size + ', designed for ' + screen.short + ' x ' + screen.long]
  if (k !== 1) parts.push('shown at ' + Math.round(k * 100) + '% to match the design\'s size')
  if (box.bars) parts.push('bars ' + (box.w < layoutWindow().w ? 'at the sides' : 'above and below') + ' keep the design\'s shape')
  return parts.join('; ')
}

function StaffPanel({ s, box, onClose }) {
  const c = s.config
  return (
    <Sheet onClose={onClose}>
      <div className="flex flex-col gap-[.8em]" data-testid="k-staff">
        <div className="flex items-center gap-2">
          <div className="k-head text-[1.4em] flex-1">{s.device?.name} ({s.device?.short_code})</div>
          <button className="k-btn k-btn-icon k-btn-ghost" onClick={onClose} aria-label="Close"><X /></button>
        </div>
        <div className="grid grid-cols-[auto_1fr] gap-x-[1em] gap-y-[.3em] text-[.9em]">
          <span className="k-muted">Venue</span><span>{c?.venue?.name}</span>
          <span className="k-muted">Revenue stream</span><span>{c?.stream?.name || 'None'}</span>
          <span className="k-muted">Design</span><span>{c?.design?.name}</span>
          <span className="k-muted">Card machine</span>
          <span data-testid="k-staff-card">{c?.card_machine
            ? c.card_machine.name + ' (' + c.card_machine.provider_label + (c.card_machine.test ? ', test: no money is taken' : '') + ')'
            : 'None: guests pay at the counter'}</span>
          <span className="k-muted">Screen</span><span data-testid="k-staff-screen">{screenText(c.design.screen, box)}</span>
          <span className="k-muted">Connection</span>
          <span className="flex items-center gap-1" data-testid="k-staff-link">
            {s.link === 'down' ? <><WifiOff size={16} /> Offline: ordering paused, trying every few seconds</>
              : s.link === 'checking' ? <><Wifi size={16} /> Checking the connection…</>
                : <><Wifi size={16} /> {s.hub === true ? 'Online, orders go to the venue hub' : 'Online'}</>}
          </span>
          <span className="k-muted">Pictures on this kiosk</span><span data-testid="k-staff-photos">{photosText(s.photos)}</span>
          <span className="k-muted">Videos on this kiosk</span><span data-testid="k-staff-videos">{videosText(s.videos)}</span>
          <span className="k-muted">Last checked</span><span data-testid="k-staff-checked">{checkedText(s.checked)}</span>
          <span className="k-muted">Checks for changes</span><span data-testid="k-staff-pull">{pullLine(c?.pull)}</span>
          <span className="k-muted">Orders waiting to send</span><span data-testid="k-staff-waiting">{s.outbox.length}{waitingReason(s.outbox) ? ' (' + waitingReason(s.outbox) + ')' : ''}</span>
          <span className="k-muted">Menu version</span><span>{c?.version}</span>
        </div>
        <div className="flex gap-2 flex-wrap">
          <button className="k-btn" onClick={() => checkForChanges()} data-testid="k-staff-check"><RefreshCw /> Check for menu changes</button>
          <button className="k-btn" onClick={() => location.reload()}><RefreshCw /> Reload</button>
        </div>
        {!belongsHere(s.device?.kind || 'kiosk') && <MoveNotice kind="kiosk" onMove={moveKiosk} className="rounded-lg" />}
        <DisconnectBox waiting={s.outbox.length} />
      </div>
    </Sheet>
  )
}

/** Disconnect this kiosk: asked twice, never with paid orders still waiting. */
function DisconnectBox({ waiting }) {
  const [step, setStep] = useState(0)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  const go = async () => {
    setBusy(true)
    setMsg(null)
    const r = await disconnect()
    if (!r.ok) { setMsg(r.error); setBusy(false); setStep(0); return }
    if (!r.told) setMsg('Disconnected here. Macaroonie couldn\'t be told (offline): take the kiosk off in Store tech, or link the code it shows next.')
  }
  return (
    <div className="flex flex-col gap-[.5em] pt-[.6em] border-t border-black/10" data-testid="k-disconnect">
      <div className="k-muted text-[.8em]">Disconnect: this screen stops being a kiosk and shows a code. Link that code in Store tech &gt; Kiosks (Link a device) or with the installer app to set it up again (it keeps its name and settings).</div>
      {step === 0
        ? <button className="k-btn self-start" onClick={() => setStep(1)}>Disconnect this kiosk</button>
        : (
          <div className="flex gap-2 flex-wrap items-center">
            <span className="font-semibold">Disconnect this kiosk?{waiting ? ` ${waiting} paid ${waiting === 1 ? 'order is' : 'orders are'} sent first.` : ''}</span>
            <button className="k-btn k-btn-primary" disabled={busy} onClick={go} data-testid="k-disconnect-yes">{busy ? 'Disconnecting…' : 'Yes, disconnect'}</button>
            <button className="k-btn" onClick={() => setStep(0)}>Cancel</button>
          </div>
        )}
      {msg && <div className="text-[.9em] font-semibold" data-testid="k-disconnect-msg">{msg}</div>}
    </div>
  )
}

export default function KioskApp({ device = null, previewToken = null, shareToken = null, replay = false, demo = false }) {
  const preview = !!(previewToken || shareToken || demo)
  useEffect(() => {
    if (demo) bootDemo()
    else if (previewToken && replay) bootReplay(previewToken)
    else if (previewToken) bootPreview(previewToken)
    else if (shareToken) bootShare(shareToken)
    else bootKiosk(device)
  }, [device, previewToken, shareToken, replay, demo])
  // A paired kiosk records each guest's visit; a replay plays one back (journey.js).
  useEffect(() => (preview ? undefined : startJourneys()), [preview])
  useEffect(() => (replay ? listenForReplay() : undefined), [replay])
  useWakeLock(preview)
  // A new copy of the app (lib/appUpdate.js) goes in on the start screen,
  // with nothing in the basket and nobody touching it.
  useEffect(() => {
    if (preview) return undefined
    return whenSafeToReload(() => {
      const k = getState()
      return k.screen === 'start' && !k.basket.length && !k.builder && idleFor(10000)
    })
  }, [preview])
  const s = useKiosk()
  useKioskGuestDisplay(s)
  const texts = textsFor(s)
  const design = s.config?.design
  const style = useDesignStyle(design)
  useOwnFonts(s.config?.fonts)
  // A screen of another size shows the kiosk zoomed to the design's; one of
  // another shape shows it at the design's shape with bars (viewport.js).
  useKioskViewport(design?.screen)
  const replayBox = useReplayBox()
  const box = useKioskBox(design?.screen, s.replay ? replayBox : null)
  // A preview says orders aren't sent. In the designer's frame or a shared
  // page's the page around it says so; opened in its own tab (Full screen),
  // a band along the top says it, in its own room so it never covers the
  // top bar's price or language button.
  const previewBand = !!s.preview && window.parent === window
  const [staff, setStaff] = useState(false)
  const taps = useRef([])
  const corner = () => {
    const now = Date.now()
    taps.current = [...taps.current.filter(t => now - t < 3000), now]
    if (taps.current.length >= 5) { taps.current = []; setStaff(true) }
  }
  useEffect(() => { document.documentElement.lang = texts.lang }, [texts.lang])

  if (s.phase === 'loading') return <div className="fixed inset-0 bg-black" />
  if (!s.config) {
    return (
      <div className="fixed inset-0 flex items-center justify-center p-6 bg-[#111] text-white text-center">
        <div className="space-y-3">
          <WifiOff className="mx-auto" size={44} />
          <div className="text-xl font-bold">{s.preview ? s.error || 'The preview couldn\'t load' : 'This kiosk needs to download its menu once. Check the Wi-Fi.'}</div>
          {!s.preview && <button className="btn btn-primary" onClick={() => loadConfig()}><RefreshCw size={18} /> Try again</button>}
        </div>
      </div>
    )
  }
  const screen = {
    start: Start, menu: Menu, basket: Basket, details: Details, pay: Pay, card: Card, voucher: Voucher, placing: Placing, done: Done, failed: Failed, allergens: Allergens,
  }[s.screen] || Start
  const Screen = screen
  // Dishes' picture style on the root; choices' (.k-opts-<style>) on each set
  // of choices, since an option group can have its own (groupLook()).
  return (
    <>
    {box.bars && <div className="k-bars" style={{ background: design.screen.bars === 'page' ? design.brand.colors.background : '#000' }} data-testid="k-bars" aria-hidden="true" />}
    <div className={cx('k-root', design.brand.heading_case === 'upper' && 'k-upper', s.reach && 'k-reach', 'k-tiles-' + design.layout.tiles, design.layout.icon_buttons && 'k-icons', previewBand && 'k-has-preview-band')}
      style={{ ...style, left: box.x, top: box.y, width: box.w, height: box.h, '--k-unit': Math.min(box.w, box.h) / 100 + 'px' }} data-boxed={box.bars ? '1' : '0'} data-testid="kiosk" data-screen={s.screen} data-tiles={design.layout.tiles} data-option-tiles={design.layout.option_tiles}
      data-option-pictures={design.layout.option_pictures ? '1' : '0'} data-option-align={design.layout.option_align}
      data-hero={design.layout.hero} data-hero-backdrop={design.layout.hero_backdrop ? '1' : '0'} data-combo-build={design.layout.combo_build ? '1' : '0'}
      data-fly-to-order={design.layout.fly_to_order ? '1' : '0'}
      data-enter={design.options.entrance}>
      {s.reach && (
        <div className={cx('k-reach-band', design.behaviour.reach_media.length > 0 && 'k-reach-media')} data-testid="k-reach-band">
          {/* The design's pictures or videos fill the space above; the way back stays on top of them. */}
          {design.behaviour.reach_media.length > 0
            ? <Media media={design.behaviour.reach_media} secs={design.start.media_secs} />
            : <Accessibility size={48} />}
          <button className="k-btn k-btn-big relative" onClick={() => setReach(false)} data-testid="k-reach-back">{texts.ui('reach_back')}</button>
        </div>
      )}
      <div className="k-frame">
        <div className="relative flex-1 min-h-0">
          <Screen />
          {s.builder && s.screen !== 'start' && <Builder />}
        </div>
      </div>
      {s.screen === 'start' && <button aria-hidden="true" tabIndex={-1} className="absolute left-0 top-0 w-[70px] h-[70px] opacity-0 z-[70]" onClick={corner} data-testid="k-corner" />}
      {/* Paired on the till's address before kiosks had their own (lib/appHost.js). */}
      {s.screen === 'start' && !s.preview && s.device && !belongsHere(s.device.kind || 'kiosk') && (
        <div className="absolute inset-x-0 top-0 z-[65]"><MoveNotice kind="kiosk" onMove={moveKiosk} className="pl-[80px]" /></div>
      )}
      {previewBand && <div className="k-preview-band" data-testid="k-preview-band">{texts.ui('preview')}</div>}
      {/* An order flow's prompt (FlowPrompt.jsx): over the menu, a dish's page or the order. */}
      {s.prompt && s.screen !== 'start' && <FlowPrompt />}
      {s.toast && <div key={s.toast.id} className="k-toast" data-testid="k-toast">{s.toast.text}</div>}
      <Idle s={s} texts={texts} />
      {staff && <StaffPanel s={s} box={box} onClose={() => setStaff(false)} />}
      {/* A replay is watched, not used: touches never reach the kiosk under it. */}
      {s.replay && <div className="absolute inset-0 z-[300]" data-testid="k-replay-cover" />}
    </div>
    </>
  )
}
