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
// words sends words for a tablet's on-screen keyboard. Only watch sends nothing.

import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Loader2, ScreenShare, Unplug, Maximize2, Minimize2, Keyboard, ChevronLeft, Circle, Square, Bell, KeyRound } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { inRole } from '@/components/InRole'
import { Btn, Check, ErrorNote, IconBtn, Note, PageHeader, Pick, WorkBar, btnCls, inputCls } from '@/components/kit'
import { PlatformIcon, StatePill, deviceLine } from '@/pages/RemoteAccess'
import { QUALITIES, endReasonText, PLATFORM_NAMES } from '@shared/remote.js'

const MOVE_EVERY_MS = 33

function RemoteViewer() {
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

  if (loadError && !agent) {
    return (
      <div className="h-full flex flex-col overflow-hidden">
        <PageHeader title="Remote access" />
        <div className="px-4 sm:px-6 pt-1 max-w-4xl space-y-4">
          <ErrorNote error={loadError} />
          <Link to="/pos/remote" className={btnCls()}><ArrowLeft className="w-4 h-4" /> Back to Remote access</Link>
        </div>
      </div>
    )
  }
  if (!agent) return <div className="px-6 py-6"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" /></div>

  const live = phase === 'connected'
  const left = ask ? Math.max(0, Math.ceil(ask.seconds - (now - ask.started) / 1000)) : 0
  const controlOff = android && (control === false || (control == null && agent.info?.control === false))
  const screens = screen?.screens || []
  const steer = live && !viewOnlyRef.current
  const press = action => () => input({ kind: 'nav', action })

  return (
    // kit-ok: full screen, the bar and the picture fill it where the browser has no full screen of its own
    <div ref={stageRef} className={cn('flex flex-col h-full overflow-hidden bg-background', full && 'fixed inset-0 z-50')} data-testid="remote-viewer">
      <WorkBar className="flex-wrap" title={(
        <span className="inline-flex items-center gap-2 max-w-[60vw]">
          <Link to="/pos/remote" className={btnCls('quiet', 'w-12 px-0 -ml-3')} aria-label="Back to Remote access" title="Back to Remote access" data-testid="remote-back"><ArrowLeft className="w-5 h-5" /></Link>
          <span className="truncate">{agent.name}</span>
        </span>
      )}>
        <p className="text-sm text-muted-foreground flex-1 min-w-[10rem]" data-testid="remote-phase">
          {live ? (viewOnlyRef.current ? 'You are watching. Nothing you do here reaches it.' : 'You are connected.')
            : phase === 'asking' ? (ask?.ask ? `Waiting for someone there to allow it, ${left} seconds left.` : 'Connecting…')
              : phase === 'starting' ? 'Starting…'
                : phase === 'ended' ? endReasonText(reason) + '.'
                  : (agent.venue_name ? agent.venue_name + ', ' : '') + PLATFORM_NAMES[agent.platform] + '.'}
        </p>
        {steer && android && (
          <div className="flex items-center" role="group" aria-label="The tablet's buttons">
            <IconBtn icon={ChevronLeft} label="Back, on the tablet" data-testid="remote-nav-back" onClick={press('back')} />
            <IconBtn icon={Circle} label="Home, on the tablet" data-testid="remote-nav-home" onClick={press('home')} />
            <IconBtn icon={Square} label="Recent apps, on the tablet" data-testid="remote-nav-recents" onClick={press('recents')} />
            <IconBtn icon={Bell} label="Notifications, on the tablet" onClick={press('notifications')} />
          </div>
        )}
        {steer && !android && <Btn data-testid="remote-sas" onClick={() => input({ kind: 'sas' })}><KeyRound className="w-4 h-4" /> Ctrl+Alt+Del</Btn>}
        {steer && <Btn aria-pressed={typing} aria-expanded={typing} data-testid="remote-type" onClick={() => setTyping(t => !t)} className={cn(typing && 'bg-foreground text-background hover:bg-foreground office:hover:bg-foreground')}><Keyboard className="w-4 h-4" /> Type words</Btn>}
        {live && screens.length > 1 && (
          <Pick value={screen.index} onChange={v => input({ kind: 'screen', index: Number(v) })} label="Which screen" data-testid="remote-screen"
            options={screens.map((s, i) => ({ value: i, label: 'Screen ' + (i + 1) + (s.primary ? ', the main one' : '') }))} />
        )}
        {live && (
          <Pick value={quality} onChange={v => { setQuality(v); send({ type: 'quality', value: v }) }} label="Picture" data-testid="remote-quality"
            options={Object.entries(QUALITIES).map(([value, q]) => ({ value, label: 'Picture: ' + q.label.toLowerCase() }))} />
        )}
        {live && <Btn onClick={toggleFull} data-testid="remote-full">{full ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />} {full ? 'Leave full screen' : 'Full screen'}</Btn>}
        {(phase === 'asking' || live) && <Btn kind="danger" onClick={disconnect} data-testid="remote-disconnect"><Unplug className="w-4 h-4" /> Disconnect</Btn>}
      </WorkBar>

      {steer && typing && (
        <form className="flex flex-wrap gap-2 px-4 sm:px-6 pb-2" onSubmit={e => { e.preventDefault(); sendText() }}>
          <input value={text} onChange={e => setText(e.target.value)} maxLength={500} autoFocus placeholder={`Words to type on ${agent.name}`} aria-label={`Words to type on ${agent.name}`}
            data-testid="remote-text" className={cn(inputCls, 'flex-1 w-auto min-w-[12rem]')} />
          <Btn type="submit" disabled={!text} data-testid="remote-text-send">Type it there</Btn>
          {android && <Btn onClick={() => input({ kind: 'key', action: 'down', key: 'Enter', code: 'Enter' })}>Enter</Btn>}
          {android && <Btn onClick={() => input({ kind: 'key', action: 'down', key: 'Backspace', code: 'Backspace' })}>Delete</Btn>}
        </form>
      )}

      {steer && controlOff && (
        <div className="px-4 sm:px-6 pb-2"><Note testid="remote-control-off">You can see this tablet and not control it: control isn't switched on in its accessibility settings. On the tablet, Remote support in the Macaroonie app takes you there.</Note></div>
      )}

      <div ref={boxRef} className={cn('flex-1 min-h-0 relative flex items-center justify-center overflow-hidden p-2', live ? 'bg-neutral-900' : 'bg-ground')}>
        <canvas ref={canvasRef} tabIndex={0} data-testid="remote-canvas" aria-label={agent.name + '\'s screen'}
          className={cn('bg-black outline-none touch-none select-none', !live && 'hidden', viewOnlyRef.current ? 'cursor-default' : 'cursor-crosshair')}
          style={frameSize ? { width: frameSize.w * fit, height: frameSize.h * fit } : undefined}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}
          onContextMenu={e => e.preventDefault()} onKeyDown={e => key(e, 'down')} onKeyUp={e => key(e, 'up')} />
        {live && !frameSize && <Loader2 className="absolute w-6 h-6 animate-spin text-white/60" aria-label="Loading" />}

        {!live && (
          <div className="max-w-md w-full max-h-full overflow-y-auto rounded-2xl bg-background p-6 space-y-4 shadow-xl" data-testid="remote-panel">
            <div className="flex items-start gap-3">
              <PlatformIcon platform={agent.platform} className="w-8 h-8 text-muted-foreground shrink-0" />
              <div className="min-w-0 space-y-1">
                <p className="flex flex-wrap items-center gap-2"><span className="text-lg font-extrabold break-words min-w-0">{agent.name}</span> <StatePill agent={agent} /></p>
                {deviceLine(agent) && <p className="text-sm text-muted-foreground break-words">{deviceLine(agent)}</p>}
              </div>
            </div>
            {phase === 'ended' && <Note tone={reason === 'viewer' ? 'info' : 'due'} testid="remote-ended">{endReasonText(reason)}.</Note>}
            {phase === 'asking' && (
              <p className="text-sm flex items-center gap-2" role="status">
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                {ask?.ask ? `Asking the person at ${agent.name} to allow it. ${left} seconds left.` : 'Connecting…'}
              </p>
            )}
            {error && <div data-testid="remote-error"><ErrorNote error={error} /></div>}
            {agent.session && phase === 'idle' && <Note>{agent.session.started_by_name || 'Someone'} is connected to it now. You can connect when they are done.</Note>}
            {!agent.can_use && <p className="text-sm text-muted-foreground">Your role can see this device and not connect to it. Ask an owner or admin if you need to.</p>}
            {agent.can_use && (phase === 'idle' || phase === 'ended') && (
              <>
                <Check checked={viewOnly} onChange={setViewOnly} label="Only watch" hint="You see its screen, and nothing you do here reaches it." testid="remote-view-only" />
                <Btn kind="main" className="w-full" busy={false} disabled={!agent.online || !!agent.session} onClick={connect} data-testid="remote-start">
                  <ScreenShare className="w-4 h-4" /> {phase === 'ended' ? 'Connect again' : 'Connect'}
                </Btn>
                {!agent.online && <p className="text-sm">{agent.linked ? 'It isn\'t online. Check it is switched on and on the internet.' : 'It isn\'t linked. Link it again on Remote access.'}</p>}
                <p className="text-sm text-muted-foreground">{agent.consent === 'ask'
                  ? 'The person at it is asked to allow this first.'
                  : 'Nobody is asked: you see its screen at once. It shows there who is connected.'}</p>
              </>
            )}
            {phase === 'starting' && <p className="text-sm flex items-center gap-2" role="status"><Loader2 className="w-4 h-4 animate-spin" /> Starting…</p>}
          </div>
        )}
      </div>
    </div>
  )
}

export default inRole('remote_access', 'Remote access', RemoteViewer)
