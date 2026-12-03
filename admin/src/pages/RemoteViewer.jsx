// src/pages/RemoteViewer.jsx
//
// Store tech > Remote access > a device (/pos/remote/:id): see and control
// its screen (migration 239; the messages in shared/remote.js). Connect
// starts a session (POST /pos/remote/agents/:id/sessions) and opens its
// WebSocket (/ws?remote_view=<token>); the device asks the person at it
// first unless set not to. Pictures come as JPEGs, one at a time: each is
// drawn, then acknowledged ({ type: 'ack' }), and the device sends the next.
// Mouse, touch, wheel and keys on the picture go to the device as positions
// 0..1 of its screen. Android tablets get their Back / Home / Recent apps /
// Notifications buttons, Windows PCs Ctrl+Alt+Del and a screen picker; Type
// text sends words for a tablet's on-screen keyboard. View only sends nothing.

import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowLeft, Loader2, ScreenShare, Unplug, Maximize2, Minimize2, Keyboard, ChevronLeft, Circle, Square, Bell, KeyRound, Eye,
} from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { PlatformIcon, StatePill, deviceLine } from '@/pages/RemoteAccess'
import { QUALITIES, endReasonText, PLATFORM_NAMES } from '@shared/remote.js'

const BTN = 'inline-flex items-center justify-center gap-2 h-12 px-4 rounded-lg text-sm font-medium touch-manipulation disabled:opacity-50 shrink-0'
const DARK_BTN = cn(BTN, 'bg-white/10 text-white hover:bg-white/20')
const MOVE_EVERY_MS = 33

export default function RemoteViewer() {
  const { id } = useParams()
  const api = useApi()
  const [phase, setPhase] = useState('idle')        // idle | starting | asking | connected | ended
  const [ask, setAsk] = useState(null)              // { ask, seconds, started }
  const [reason, setReason] = useState(null)
  const [error, setError] = useState(null)
  const [viewOnly, setViewOnly] = useState(false)
  const [quality, setQuality] = useState('normal')
  const [screen, setScreen] = useState(null)        // { w, h, screens, index }
  const [control, setControl] = useState(null)
  const [frameSize, setFrameSize] = useState(null)
  const [fit, setFit] = useState(1)
  const [full, setFull] = useState(false)
  const [typing, setTyping] = useState(false)
  const [text, setText] = useState('')
  const [now, setNow] = useState(Date.now())

  const { data: agent, error: loadError, refetch } = useQuery({
    queryKey: ['remote-agent', id],
    queryFn: () => api.get(`/pos/remote/agents/${id}`),
    refetchInterval: phase === 'connected' || phase === 'asking' ? false : 10_000,
  })

  const wsRef = useRef(null)
  const canvasRef = useRef(null)
  const boxRef = useRef(null)
  const stageRef = useRef(null)
  const drawing = useRef(false)
  const sizeRef = useRef(null)
  const down = useRef(false)
  const lastMove = useRef(0)
  const pinger = useRef(null)
  const viewOnlyRef = useRef(false)

  const send = useCallback(m => {
    const ws = wsRef.current
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m))
  }, [])
  const input = useCallback(e => { if (!viewOnlyRef.current) send({ type: 'input', e }) }, [send])

  // ---- the session ----------------------------------------------------

  async function connect() {
    setError(null)
    setReason(null)
    setFrameSize(null)
    sizeRef.current = null
    setScreen(null)
    setPhase('starting')
    viewOnlyRef.current = viewOnly
    let start
    try {
      start = await api.post(`/pos/remote/agents/${id}/sessions`, { view_only: viewOnly })
    } catch (e) {
      setError(e)
      setPhase('idle')
      refetch()
      return
    }
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws'
    const ws = new WebSocket(`${proto}://${window.location.host}/ws?remote_view=${encodeURIComponent(start.token)}`)
    ws.binaryType = 'arraybuffer'
    wsRef.current = ws
    // An earlier session's socket can still be closing: only this one counts.
    ws.onmessage = ev => {
      if (wsRef.current !== ws) return
      if (typeof ev.data !== 'string') return drawFrame(ev.data)
      let m
      try { m = JSON.parse(ev.data) } catch { return }
      if (m.type === 'state') {
        if (m.state === 'asking') { setAsk({ ask: m.ask, seconds: m.seconds, started: Date.now() }); setPhase('asking') }
        if (m.state === 'connected') { setPhase('connected'); setTimeout(() => canvasRef.current?.focus(), 50) }
        if (m.state === 'ended') { setReason(m.reason); setPhase('ended') }
      } else if (m.type === 'screen') {
        setScreen(m)
      } else if (m.type === 'status') {
        setControl(m.control)
      }
    }
    ws.onclose = () => {
      if (wsRef.current !== ws) return
      clearInterval(pinger.current)
      wsRef.current = null
      setPhase('ended')
      setReason(r => r || 'lost')
      refetch()
    }
    clearInterval(pinger.current)
    pinger.current = setInterval(() => send({ type: 'ping' }), 25_000)
  }

  function disconnect() {
    // Close this session's socket, never one a quick Connect again opened.
    const ws = wsRef.current
    send({ type: 'end' })
    setTimeout(() => ws?.close(), 300)
  }

  // Leaving the page ends the session.
  useEffect(() => () => {
    clearInterval(pinger.current)
    const ws = wsRef.current
    if (ws) {
      try { if (ws.readyState === WebSocket.OPEN) ws.send('{"type":"end"}') } catch { /* closing */ }
      ws.close()
    }
  }, [])

  // The ask countdown.
  useEffect(() => {
    if (phase !== 'asking') return
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [phase])

  // ---- pictures ---------------------------------------------------------

  async function drawFrame(buf) {
    if (drawing.current) return
    drawing.current = true
    try {
      const bmp = await createImageBitmap(new Blob([buf], { type: 'image/jpeg' }))
      const c = canvasRef.current
      if (c) {
        // The size of this session's pictures, not the canvas's: a session
        // started again gets pictures of the same size and must still fit them.
        const was = sizeRef.current
        if (!was || was.w !== bmp.width || was.h !== bmp.height) {
          c.width = bmp.width
          c.height = bmp.height
          sizeRef.current = { w: bmp.width, h: bmp.height }
          setFrameSize(sizeRef.current)
        }
        c.getContext('2d').drawImage(bmp, 0, 0)
      }
      bmp.close?.()
    } catch { /* a picture that doesn't decode: wait for the next */ }
    drawing.current = false
    send({ type: 'ack' })
  }

  // The picture as big as fits, keeping its shape.
  useEffect(() => {
    const box = boxRef.current
    if (!box || !frameSize) return
    const measure = () => {
      const r = box.getBoundingClientRect()
      setFit(Math.max(0.05, Math.min(r.width / frameSize.w, r.height / frameSize.h)))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(box)
    return () => ro.disconnect()
  }, [frameSize, full, typing])

  // ---- input ------------------------------------------------------------

  const at = e => {
    const r = canvasRef.current.getBoundingClientRect()
    const clamp = v => Math.max(0, Math.min(1, v))
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) }
  }
  const android = agent?.platform === 'android'

  function onPointerDown(e) {
    if (phase !== 'connected') return
    canvasRef.current.focus()
    if (viewOnlyRef.current) return
    e.preventDefault()
    canvasRef.current.setPointerCapture?.(e.pointerId)
    down.current = true
    input({ kind: 'pointer', action: 'down', ...at(e), button: e.pointerType === 'mouse' ? e.button : 0 })
  }
  function onPointerMove(e) {
    if (phase !== 'connected' || viewOnlyRef.current) return
    // A tablet only needs moves while a finger is down; a PC follows the mouse.
    if (android && !down.current) return
    const t = performance.now()
    if (t - lastMove.current < MOVE_EVERY_MS) return
    lastMove.current = t
    input({ kind: 'pointer', action: 'move', ...at(e), button: 0 })
  }
  function onPointerUp(e) {
    if (!down.current) return
    down.current = false
    input({ kind: 'pointer', action: 'up', ...at(e), button: e.pointerType === 'mouse' ? e.button : 0 })
  }
  function onPointerCancel(e) {
    if (!down.current) return
    down.current = false
    input({ kind: 'pointer', action: 'cancel', ...at(e), button: 0 })
  }

  // The wheel needs a listener that can stop the page scrolling.
  useEffect(() => {
    const c = canvasRef.current
    if (!c) return
    let acc = 0
    const onWheel = e => {
      if (phase !== 'connected') return
      e.preventDefault()
      if (viewOnlyRef.current) return
      acc += e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY
      const steps = Math.trunc(acc / 100)
      if (!steps) return
      acc -= steps * 100
      input({ kind: 'wheel', ...at(e), dy: Math.max(-10, Math.min(10, steps)), dx: 0 })
    }
    c.addEventListener('wheel', onWheel, { passive: false })
    return () => c.removeEventListener('wheel', onWheel)
  }, [phase, input])

  function key(e, action) {
    if (phase !== 'connected' || viewOnlyRef.current) return
    e.preventDefault()
    input({ kind: 'key', action, key: e.key, code: e.code, ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey })
  }

  function sendText() {
    if (!text) return
    input({ kind: 'text', text: text.slice(0, 500) })
    setText('')
  }

  // ---- full screen ------------------------------------------------------

  async function toggleFull() {
    const el = stageRef.current
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement
    if (fsEl) { (document.exitFullscreen || document.webkitExitFullscreen)?.call(document); return }
    if (full) { setFull(false); return }
    const req = el.requestFullscreen || el.webkitRequestFullscreen
    try { if (req) { await req.call(el); return } } catch { /* fall back */ }
    setFull(true)
  }
  useEffect(() => {
    const on = () => setFull(!!(document.fullscreenElement || document.webkitFullscreenElement))
    document.addEventListener('fullscreenchange', on)
    document.addEventListener('webkitfullscreenchange', on)
    return () => { document.removeEventListener('fullscreenchange', on); document.removeEventListener('webkitfullscreenchange', on) }
  }, [])

  // ---- what shows -----------------------------------------------------

  if (loadError) {
    return (
      <div className="p-6 space-y-3">
        <p className="text-sm text-red-700">{loadError.message}</p>
        <Link to="/pos/remote" className="underline text-sm">Back to Remote access</Link>
      </div>
    )
  }
  if (!agent) return <div className="flex justify-center py-16"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>

  const live = phase === 'connected'
  const left = ask ? Math.max(0, Math.ceil(ask.seconds - (now - ask.started) / 1000)) : 0
  const controlOff = android && (control === false || (control == null && agent.info?.control === false))
  const screens = screen?.screens || []

  return (
    <div ref={stageRef} className={cn('flex flex-col h-full overflow-hidden bg-neutral-900 text-white', full && 'fixed inset-0 z-50')} data-testid="remote-viewer">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 max-lg:notouch:pl-14 bg-neutral-950 border-b border-white/10 min-h-[64px]">
        <Link to="/pos/remote" className={cn(DARK_BTN, 'w-12 px-0')} aria-label="Back to Remote access" title="Back to Remote access" data-testid="remote-back">
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <PlatformIcon platform={agent.platform} className="w-5 h-5 text-white/70 shrink-0" />
        <div className="min-w-[8rem] flex-1">
          <p className="text-sm font-semibold truncate">{agent.name}</p>
          <p className="text-xs text-white/60 truncate" data-testid="remote-phase">
            {phase === 'connected' ? (viewOnlyRef.current ? 'Connected, view only' : 'Connected')
              : phase === 'asking' ? (ask?.ask ? `Waiting for someone at ${agent.name} to allow it (${left} s)` : 'Connecting…')
                : phase === 'starting' ? 'Starting…'
                  : phase === 'ended' ? 'Ended: ' + endReasonText(reason)
                    : (agent.venue_name ? agent.venue_name + ' · ' : '') + PLATFORM_NAMES[agent.platform]}
          </p>
        </div>
        {live && !viewOnlyRef.current && android && (
          <div className="flex items-center gap-1" role="group" aria-label="The tablet's buttons">
            <button type="button" className={cn(DARK_BTN, 'w-12 px-0')} title="Back" aria-label="Back" data-testid="remote-nav-back" onClick={() => input({ kind: 'nav', action: 'back' })}><ChevronLeft className="w-5 h-5" /></button>
            <button type="button" className={cn(DARK_BTN, 'w-12 px-0')} title="Home" aria-label="Home" data-testid="remote-nav-home" onClick={() => input({ kind: 'nav', action: 'home' })}><Circle className="w-4 h-4" /></button>
            <button type="button" className={cn(DARK_BTN, 'w-12 px-0')} title="Recent apps" aria-label="Recent apps" data-testid="remote-nav-recents" onClick={() => input({ kind: 'nav', action: 'recents' })}><Square className="w-4 h-4" /></button>
            <button type="button" className={cn(DARK_BTN, 'w-12 px-0')} title="Notifications" aria-label="Notifications" onClick={() => input({ kind: 'nav', action: 'notifications' })}><Bell className="w-4 h-4" /></button>
          </div>
        )}
        {live && !viewOnlyRef.current && !android && (
          <button type="button" className={DARK_BTN} data-testid="remote-sas" onClick={() => input({ kind: 'sas' })} title="Ctrl+Alt+Del">
            <KeyRound className="w-4 h-4" /> Ctrl+Alt+Del
          </button>
        )}
        {live && !viewOnlyRef.current && (
          <button type="button" className={cn(DARK_BTN, typing && 'bg-white/25')} aria-pressed={typing} data-testid="remote-type" onClick={() => setTyping(t => !t)}>
            <Keyboard className="w-4 h-4" /> Type text
          </button>
        )}
        {live && screens.length > 1 && (
          <select value={screen.index} onChange={e => input({ kind: 'screen', index: Number(e.target.value) })} aria-label="Screen" data-testid="remote-screen"
            className="h-12 rounded-lg bg-white/10 text-white text-sm px-3 touch-manipulation">
            {screens.map((s, i) => <option key={i} value={i} className="text-black">Screen {i + 1}{s.primary ? ' (main)' : ''} · {s.w} x {s.h}</option>)}
          </select>
        )}
        {live && (
          <select value={quality} onChange={e => { setQuality(e.target.value); send({ type: 'quality', value: e.target.value }) }} aria-label="Picture" data-testid="remote-quality"
            className="h-12 rounded-lg bg-white/10 text-white text-sm px-3 touch-manipulation">
            {Object.entries(QUALITIES).map(([k, q]) => <option key={k} value={k} className="text-black">{q.label}</option>)}
          </select>
        )}
        <button type="button" className={cn(DARK_BTN, 'w-12 px-0')} onClick={toggleFull} aria-label={full ? 'Leave full screen' : 'Full screen'} title={full ? 'Leave full screen' : 'Full screen'} data-testid="remote-full">
          {full ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
        </button>
        {(phase === 'asking' || live) && (
          <button type="button" className={cn(BTN, 'bg-red-600 text-white hover:bg-red-700')} onClick={disconnect} data-testid="remote-disconnect">
            <Unplug className="w-4 h-4" /> Disconnect
          </button>
        )}
      </div>

      {live && typing && !viewOnlyRef.current && (
        <form className="flex flex-wrap gap-2 px-3 py-2 bg-neutral-950 border-b border-white/10" onSubmit={e => { e.preventDefault(); sendText() }}>
          <input value={text} onChange={e => setText(e.target.value)} maxLength={500} autoFocus placeholder={`Words to type on ${agent.name}`}
            data-testid="remote-text" className="flex-1 min-w-[12rem] h-12 rounded-lg bg-white text-black px-3 text-sm" />
          <button type="submit" className={cn(BTN, 'bg-white text-black')} disabled={!text} data-testid="remote-text-send">Send</button>
          {android && <button type="button" className={DARK_BTN} onClick={() => input({ kind: 'key', action: 'down', key: 'Enter', code: 'Enter' })}>Enter</button>}
          {android && <button type="button" className={DARK_BTN} onClick={() => input({ kind: 'key', action: 'down', key: 'Backspace', code: 'Backspace' })}>Delete</button>}
        </form>
      )}

      {live && controlOff && !viewOnlyRef.current && (
        <p data-testid="remote-control-off" className="px-4 py-2 text-sm bg-amber-500 text-black">
          You can see this tablet but not control it: control isn't switched on in its accessibility settings (Remote support in the Macaroonie app takes you there).
        </p>
      )}

      <div ref={boxRef} className="flex-1 min-h-0 relative flex items-center justify-center overflow-hidden p-2">
        <canvas ref={canvasRef} tabIndex={0} data-testid="remote-canvas" aria-label={agent.name + '\'s screen'}
          className={cn('bg-black outline-none touch-none select-none', !live && 'hidden', viewOnlyRef.current ? 'cursor-default' : 'cursor-crosshair')}
          style={frameSize ? { width: frameSize.w * fit, height: frameSize.h * fit } : undefined}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}
          onContextMenu={e => e.preventDefault()} onKeyDown={e => key(e, 'down')} onKeyUp={e => key(e, 'up')} />
        {live && !frameSize && <Loader2 className="absolute w-6 h-6 animate-spin text-white/60" />}

        {!live && (
          <div className="max-w-md w-full rounded-2xl bg-white text-black p-6 space-y-4 shadow-xl" data-testid="remote-panel">
            <div className="flex items-center gap-3">
              <PlatformIcon platform={agent.platform} className="w-8 h-8 text-muted-foreground" />
              <div className="min-w-0">
                <p className="font-semibold truncate">{agent.name}</p>
                <div className="flex items-center gap-2"><StatePill agent={agent} /></div>
              </div>
            </div>
            {deviceLine(agent) && <p className="text-xs text-muted-foreground">{deviceLine(agent)}</p>}
            {phase === 'ended' && <p className="text-sm" data-testid="remote-ended">{endReasonText(reason)}.</p>}
            {phase === 'asking' && (
              <p className="text-sm flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                {ask?.ask ? `Asking the person at ${agent.name} to allow it. ${left} s left.` : 'Connecting…'}
              </p>
            )}
            {error && <p className="text-sm text-red-700" data-testid="remote-error">{error.message}</p>}
            {agent.session && phase === 'idle' && (
              <p className="text-sm text-amber-800">{agent.session.started_by_name || 'Someone'} is connected to it now.</p>
            )}
            {!agent.can_use && <p className="text-sm text-muted-foreground">Your role can see this device but not connect to it.</p>}
            {agent.can_use && (phase === 'idle' || phase === 'ended') && (
              <>
                <label className="flex items-center gap-3 min-h-[48px] cursor-pointer touch-manipulation">
                  <input type="checkbox" checked={viewOnly} onChange={e => setViewOnly(e.target.checked)} className="w-5 h-5" data-testid="remote-view-only" />
                  <span className="text-sm"><Eye className="inline w-4 h-4 mr-1" />View only: see the screen, send nothing</span>
                </label>
                <button type="button" className={cn(BTN, 'w-full bg-primary text-primary-foreground')} disabled={!agent.online || !!agent.session}
                  onClick={connect} data-testid="remote-start">
                  <ScreenShare className="w-4 h-4" /> {phase === 'ended' ? 'Connect again' : 'Connect'}
                </button>
                {!agent.online && <p className="text-xs text-muted-foreground">It isn't online: check it is on and connected to the internet.</p>}
                {agent.consent === 'ask'
                  ? <p className="text-xs text-muted-foreground">It asks the person at it to allow the session.</p>
                  : <p className="text-xs text-muted-foreground">It doesn't ask: the session starts at once, and it shows who is connected.</p>}
              </>
            )}
            {phase === 'starting' && <p className="text-sm flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Starting…</p>}
          </div>
        )}
      </div>
    </div>
  )
}
