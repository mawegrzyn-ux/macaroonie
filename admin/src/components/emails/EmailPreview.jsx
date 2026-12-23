// components/emails/EmailPreview.jsx (emails)
//
// The guest email designer's preview (the email designer's spec 4.5): the
// draft posted to POST /api/email-templates/preview 500 ms after the last
// change, compiled on the server by the code that sends every email (MJML,
// services/guestEmails.js), with the kind's sample fields and the real
// brand. One request at a time: an answer that a newer draft has overtaken
// is dropped, and the newest draft goes when the one in flight returns
// (useApi() has no abort signal). While the draft has errors nothing is
// sent: the last good preview stays, with the problems above it.
//
// The HTML is shown in an <iframe srcDoc sandbox> that runs no scripts
// (allow-same-origin only, to measure its height; links can't open from it).
// Choices: Computer (600 px) or Phone (375 px), Dark (the dark rules always
// on, as Apple Mail draws them; else the preview is light, also on a device
// in dark mode, never 'auto') and Words only (the email's text part). The
// inbox line shows the subject, the preheader and the size against Gmail's
// 102 KB clip. At a narrow width the frame is scaled to fit.

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Loader2, Monitor, Smartphone } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Check, ErrorNote, Note, Segmented } from '@/components/kit'
import { Problems } from './FieldPicker'

const WIDTHS = { desktop: 600, phone: 375 }
const WAIT_MS = 500

// Links in the preview try to open a new window, which the sandbox refuses:
// the preview never navigates away.
function framed(html) {
  return String(html || '').replace(/<head([^>]*)>/i, '<head$1><base target="_blank">')
}

/**
 * @param body     the draft: { venue_id, kind, subject, preheader, design, look }
 * @param blocked  the draft has errors: keep the last good preview
 * @param problems the draft's problems (shown while blocked)
 * @param about    a line above it, when what is shown needs saying
 */
export function EmailPreview({ body, blocked, problems, about = null }) {
  const api = useApi()
  const [device, setDevice] = useState('desktop')
  const [dark, setDark] = useState(false)
  const [plain, setPlain] = useState(false)
  const [result, setResult] = useState(null)
  const [refused, setRefused] = useState(null)   // the server's 422 problems
  const [failed, setFailed] = useState(null)
  const [busy, setBusy] = useState(false)

  const flight = useRef({ on: false, next: null, alive: true })
  useEffect(() => {
    flight.current.alive = true
    return () => { flight.current.alive = false }
  }, [])

  const key = JSON.stringify({ ...body, scheme: dark ? 'dark' : 'light' })

  // One request at a time; the newest draft waits for the one in flight.
  const send = useRef(null)
  send.current = async (k) => {
    const f = flight.current
    if (f.on) { f.next = k; return }
    f.on = true
    setBusy(true)
    let out = null, err = null
    try { out = await api.post('/email-templates/preview', JSON.parse(k)) } catch (e) { err = e }
    f.on = false
    if (!f.alive) return
    if (f.next) {
      const next = f.next
      f.next = null
      send.current(next)
      return
    }
    setBusy(false)
    if (out) { setResult(out); setRefused(null); setFailed(null) }
    else if (err?.status === 422 && Array.isArray(err.body?.problems)) setRefused(err.body.problems)
    else setFailed(err?.body?.error || err?.message || 'The email could not be drawn. Change something to try again.')
  }

  useEffect(() => {
    if (blocked || !body?.kind) return undefined
    const t = setTimeout(() => send.current(key), WAIT_MS)
    return () => clearTimeout(t)
  }, [key, blocked, body?.kind])

  const shown = blocked ? problems : refused
  const kb = result ? Math.max(1, Math.round(result.bytes / 1024)) : null
  // What only the drawn email can tell (over 90 KB: Gmail cuts it short).
  const drawn = (result?.problems || []).filter(p => p.code === 'size')

  return (
    <div className="space-y-3 max-w-[640px] mx-auto" data-testid="email-preview">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
        <Segmented value={device} onChange={setDevice} testid="email-preview-device" label="Shown on"
          options={[{ value: 'desktop', label: 'Computer', icon: Monitor }, { value: 'phone', label: 'Phone', icon: Smartphone }]} />
        <Check label="Dark" checked={dark} onChange={setDark} testid="email-preview-dark" />
        <Check label="Words only" checked={plain} onChange={setPlain} testid="email-preview-plain" />
        {busy && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Drawing it again" />}
      </div>
      {about && <p className="text-sm text-muted-foreground">{about}</p>}

      {result && (
        <div className="rounded-xl bg-background px-4 py-3" data-testid="email-inbox-line">
          <p className="text-base font-semibold truncate">{result.subject || 'No subject'}</p>
          <p className="text-sm text-muted-foreground truncate">{result.preheader || 'No inbox line'}</p>
          {drawn.length > 0 && <Problems list={drawn} className="mt-1" />}
        </div>
      )}

      {shown?.length > 0 && (
        <Note tone="late">
          <p className="font-semibold">{result ? 'This is the email before the last change. To see it as it is now, put this right:' : 'To see the email, put this right:'}</p>
          <Problems list={shown.filter(p => p.level === 'error')} />
        </Note>
      )}
      {failed && <ErrorNote error={failed} />}

      {dark && <p className="text-sm text-muted-foreground">As Apple Mail shows it on a phone set to dark. Gmail and Outlook may darken it their own way.</p>}

      {!result && !shown?.length && !failed && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground py-8"><Loader2 className="w-5 h-5 animate-spin" />Drawing the email...</p>
      )}

      {result && (plain
        ? <pre data-testid="email-plain-text"
            className="whitespace-pre-wrap break-words text-sm font-mono bg-background rounded-xl p-4">{result.text}</pre>
        : <Frame html={result.html} width={WIDTHS[device]} dark={dark} />)}
      {result && <p className="text-xs text-muted-foreground" data-testid="email-size">{kb} KB. Gmail cuts an email short at 102 KB.</p>}
    </div>
  )
}

// The email at its width, scaled down to fit the space it has; its height
// read from the document once it has loaded (and again as pictures come in),
// and again at a new width (Desktop or Phone: the same document reflows).
// The body's own height is read, not the document's, which never shrinks
// below the frame.
function Frame({ html, width, dark }) {
  const box = useRef(null)
  const frame = useRef(null)
  const [room, setRoom] = useState(width)
  const [height, setHeight] = useState(600)

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return undefined
    const measure = () => setRoom(el.clientWidth || width)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [width])

  const timers = useRef([])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  function measure() {
    const read = () => {
      const body = frame.current?.contentDocument?.body
      const h = body ? Math.max(body.scrollHeight, body.offsetHeight) : 0
      if (h) setHeight(h)
    }
    read()
    timers.current.forEach(clearTimeout)
    timers.current = [250, 1000, 2500].map(ms => setTimeout(read, ms))
  }
  useEffect(() => { measure() }, [width]) // eslint-disable-line react-hooks/exhaustive-deps

  const scale = Math.min(1, room / width)
  return (
    <div ref={box} className="w-full">
      <div className={cn('rounded-md border overflow-hidden mx-auto', dark ? 'bg-neutral-900' : 'bg-white')}
        style={{ width: width * scale, height: height * scale }}>
        <iframe ref={frame} title="Email preview" sandbox="allow-same-origin" srcDoc={framed(html)} onLoad={measure}
          data-testid="email-preview-frame"
          style={{ width, height, border: 0, transform: 'scale(' + scale + ')', transformOrigin: '0 0', colorScheme: dark ? 'dark' : 'light', display: 'block' }} />
      </div>
    </div>
  )
}
