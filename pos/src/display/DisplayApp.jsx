// The customer display (docs/CUSTOMER_DISPLAY.md): a screen that faces the guest. A
// device linked as one opens this instead of the till. Its design (made in Store tech,
// Customer display designer) is drawn at its own size and scaled to fit the screen
// whole; each zone by shared/customerDisplayHtml.js, as the designer draws it, but
// for the two a guest touches (the email box and a question), which are live here.
// Five quick taps in the top-left corner open a small panel for staff.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { X, RefreshCw } from 'lucide-react'
import { emailTitle, fitDisplay, normaliseDisplay, pageOf, signatureTitle } from '@shared/customerDisplay.js'
import { displayFonts, zoneHtml, zoneStyle, stageStyle, DISPLAY_CSS } from '@shared/customerDisplayHtml.js'
import { screenFontsUrl } from '@shared/screenLayout.js'
import { useDisplay, bootDisplay, sendEntry, disconnect, moveDisplay } from './store.js'
import { EmailSheet, SignatureSheet, QuestionSheet } from './Sheets.jsx'
import { useOwnFonts } from '../lib/ownFonts.js'
import { whenSafeToReload, idleFor } from '../lib/appUpdate.js'
import { belongsHere } from '../lib/appHost.js'
import { IN_APP, tellApp } from '../lib/nativeApp.js'
import { MoveNotice } from '../components/MoveNotice.jsx'
import { useNow, useScreen, useWakeLock } from './hooks.js'
import './display.css'

/** A zone nobody touches: its HTML, kept scrolled to the newest dish. */
function Drawn({ zone, ctx }) {
  const ref = useRef(null)
  const html = zoneHtml(zone, ctx)
  useLayoutEffect(() => {
    const el = ref.current?.querySelector('[data-scroll="end"]')
    if (el) el.scrollTop = el.scrollHeight
  }, [html])
  return <div ref={ref} style={{ width: '100%', height: '100%' }} dangerouslySetInnerHTML={{ __html: html }} />
}

/** Which of a zone's pictures is on: they take turns by the clock. */
const turnOf = (zone, now) => (zone.type === 'pictures' && zone.pictures.length > 1 ? Math.floor(now / 1000 / zone.secs) : 0)

function EmailZone({ zone, done, onOpen }) {
  return (
    <div className="cd-in">
      <div className="cd-form">
        <div className="cd-ask">{emailTitle(zone)}</div>
        {done ? <div className="cd-said" data-testid="cd-email-done">{zone.for === 'receipt' ? 'Your receipt is on its way.' : 'Thank you. You are on the list.'}</div> : (
          <>
            <button type="button" className="cd-field" onClick={onOpen} data-testid="cd-email-open">name@example.com</button>
            <div className="cd-buttons"><button type="button" className="cd-button cd-main" onClick={onOpen}>{zone.for === 'receipt' ? 'Email my receipt' : 'Sign up'}</button></div>
          </>
        )}
      </div>
    </div>
  )
}

function QuestionZone({ question, base, done, onDone }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  if (!question) return null
  const say = async answer => {
    setBusy(true)
    const r = await sendEntry({ ...base, kind: 'answer', question_id: question.id, answer })
    setBusy(false)
    if (r.ok) onDone()
    else setError(r.error)
  }
  return (
    <div className="cd-in"><div className="cd-form">
      <div className="cd-ask">{question.text}</div>
      {done ? <div className="cd-said">Thank you</div> : (
        <div className="cd-buttons">{question.answers.map(a => <button key={a} type="button" className="cd-button" disabled={busy} onClick={() => say(a)}>{a}</button>)}</div>
      )}
      {error && !done && <div className="cd-wrong" role="alert">{error}</div>}
    </div></div>
  )
}

export default function DisplayApp({ device }) {
  const s = useDisplay()
  useEffect(() => { bootDisplay(device) }, [device])
  useWakeLock()
  const design = useMemo(() => (s.config?.design ? normaliseDisplay(s.config.design) : null), [s.config])
  if (!design) return <div className="cd-wait">{s.ready ? 'Can\'t reach Macaroonie. Check the Wi-Fi: this opens by itself.' : ''}</div>
  return <Stage s={s} design={design} />
}

function Stage({ s, design }) {
  useOwnFonts(s.config.fonts)
  const { width, height } = useScreen()
  const now = useNow(1000)
  const { view, ask } = s.now
  const venue = s.config.venue
  const checkId = view.check_id || null

  // The Thank you page has its seconds; a guest typing on it keeps it.
  const [over, setOver] = useState(null)       // the order whose Thank you is over
  const [sheet, setSheet] = useState(null)     // what the guest opened: { key, purpose, zone }
  const [done, setDone] = useState({})         // what this order's guest has done: { [zone id]: true }
  const [staff, setStaff] = useState(false)
  const thanks = view.stage === 'thanks'
  const page = thanks && over === checkId ? 'welcome' : pageOf(view)
  // Nobody's words meet the next guest: another order, or another page's worth of one, starts clean.
  const guest = page === 'welcome' ? 'welcome' : String(checkId)
  useEffect(() => { setSheet(null); setDone({}) }, [guest])
  // What staff asked for stays up while the guest is told it went: the till's question
  // is over the moment it is answered, before the answer to this screen is back.
  const [asked, setAsked] = useState(null)
  const sending = useRef(false)
  useEffect(() => {
    if (ask) { sending.current = false; setAsked({ ...ask, guest: String(checkId) }) } else if (!sending.current) setAsked(null)
  }, [ask?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const doing = asked && asked.guest === String(checkId) ? asked : null

  useEffect(() => { if (!thanks) setOver(null) }, [thanks])
  useEffect(() => {
    if (!thanks || sheet || doing || over === checkId) return undefined
    const t = setTimeout(() => setOver(checkId), design.thanks_secs * 1000)
    return () => clearTimeout(t)
  }, [thanks, sheet, doing, over, checkId, design.thanks_secs])
  // Signed up on the Welcome page: the next guest gets the box again.
  useEffect(() => {
    if (page !== 'welcome' || !Object.keys(done).length) return undefined
    const t = setTimeout(() => setDone({}), 10_000)
    return () => clearTimeout(t)
  }, [page, done])

  const calm = useRef(false)
  calm.current = page === 'welcome' && !sheet && !doing
  useEffect(() => whenSafeToReload(() => calm.current && idleFor(10_000)), [])

  const fontUrl = screenFontsUrl(displayFonts(design))
  const { scale, left, top } = fitDisplay(design, width, height)
  const taps = useRef([])
  const corner = () => {
    const t = Date.now()
    taps.current = [...taps.current.filter(x => t - x < 2500), t]
    if (taps.current.length >= 5) { taps.current = []; setStaff(true) }
  }
  const ctx = { design, view, page, venue, now }
  const base = { check_id: checkId }
  const markDone = id => setDone(d => ({ ...d, [id]: true }))
  const newsText = s.config.newsletter_text
  let overlay = null
  if (doing) {
    const props = {
      base: { ...base, ask_id: doing.id }, asked: true, onSending: () => { sending.current = true },
      onFailed: () => { sending.current = false }, onClose: () => { sending.current = false; setAsked(null) },
    }
    overlay = doing.kind === 'signature' ? <SignatureSheet key={doing.id} {...props} title={signatureTitle(design)} />
      : doing.kind === 'question' ? <QuestionSheet key={doing.id} {...props} question={doing.question} answers={doing.answers || []} />
        : <EmailSheet key={doing.id} {...props} purpose="receipt" title="Your receipt by email" news newsText={newsText} />
  } else if (sheet && sheet.guest === guest) {
    overlay = <EmailSheet key={sheet.guest + sheet.zone.id} purpose={sheet.zone.for} title={emailTitle(sheet.zone)} news={sheet.zone.news} newsText={newsText}
      base={sheet.zone.for === 'receipt' ? base : {}} onSent={() => markDone(sheet.zone.id)} onClose={() => setSheet(null)} />
  }
  return (
    <div className="cd-screen" style={{ background: design.background }} data-testid="customer-display" data-page={page} data-online={s.online ? '1' : '0'}>
      <style>{DISPLAY_CSS}</style>
      {fontUrl && <link rel="stylesheet" href={fontUrl} />}
      {!belongsHere('display') && <MoveNotice kind="display" onMove={moveDisplay} className="relative z-20" />}
      <div className="cd" style={{ ...stageStyle(design), left, top, transform: `scale(${scale})` }}>
        {design.pages[page].zones.map(z => (
          <div key={page + z.id} className="cd-zone" style={zoneStyle(z, design)} data-type={z.type} data-testid="cd-zone">
            {z.type === 'email' ? <EmailZone zone={z} done={done[z.id]} onOpen={() => setSheet({ guest, zone: z })} />
              : z.type === 'question' ? <QuestionZone key={guest} question={design.questions.find(q => q.id === z.question_id)} base={base} done={done[z.id]} onDone={() => markDone(z.id)} />
                : <Drawn zone={z} ctx={{ ...ctx, turn: turnOf(z, now) }} />}
          </div>
        ))}
        {overlay && <div className="cd-over" style={{ background: design.background, fontSize: Math.max(12, Math.min(design.width / 34, design.height / 23)) + 'px' }}>{overlay}</div>}
      </div>
      <button type="button" className="cd-corner" onClick={corner} aria-label="For staff: tap five times" data-testid="cd-corner" />
      {staff && <StaffPanel s={s} design={design} onClose={() => setStaff(false)} />}
    </div>
  )
}

function StaffPanel({ s, design, onClose }) {
  const [sure, setSure] = useState(false)
  useEffect(() => { const t = setTimeout(onClose, 60_000); return () => clearTimeout(t) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const rows = [
    ['Venue', s.config.venue?.name], ['Shows the order of', s.config.source?.name || 'Nothing: it is on its own'],
    ['Design', design.width + ' x ' + design.height], ['This screen', Math.round(window.innerWidth * (window.devicePixelRatio || 1)) + ' x ' + Math.round(window.innerHeight * (window.devicePixelRatio || 1))],
    ['Connection', s.online ? 'Online' : 'Offline: trying every few seconds'],
  ]
  return (
    <div className="fixed inset-0 z-30 bg-black/50 flex items-center justify-center p-4" data-testid="cd-staff">
      <div className="card p-5 w-full max-w-lg max-h-[92vh] overflow-y-auto space-y-4">
        <div className="flex items-center gap-2"><div className="text-lg font-bold flex-1">{s.config.device?.name} ({s.config.device?.short_code})</div>
          <button className="btn btn-ghost w-12 px-0" onClick={onClose} aria-label="Close"><X /></button></div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[15px]">{rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="font-semibold">{v}</dd></div>)}</dl>
        <div className="flex flex-wrap gap-2">
          <button className="btn" onClick={() => location.reload()}><RefreshCw size={18} /> Reload</button>
          {IN_APP && <button className="btn" onClick={() => tellApp({ type: 'macaroonie:choose-app' })}>Change device type</button>}
          {!sure ? <button className="btn text-bad" onClick={() => setSure(true)} data-testid="cd-disconnect">Disconnect this display</button>
            : <><span className="basis-full text-sm">It forgets its venue and shows a code to link it again. Disconnect it?</span>
              <button className="btn btn-bad" onClick={disconnect}>Yes, disconnect</button><button className="btn" onClick={() => setSure(false)}>No, keep it</button></>}
        </div>
      </div>
    </div>
  )
}
