// shared/remote.js
//
// Remote access (migration 239): the rules the API, the admin's viewer and
// the Android app's agent share. A device (an Android tablet running the
// Macaroonie app, a Windows PC running Macaroonie Remote) keeps a live link
// to the API; someone in Store tech > Remote access starts a session, the
// device (or the person at it) allows it, then the device sends pictures of
// its screen (JPEG, one at a time: the next after the viewer has drawn the
// last) and the viewer sends input, relayed by the API.
//
// Viewer -> API:   { type: 'input', e }  { type: 'ack' }  { type: 'quality', value }
//                  { type: 'end' }  { type: 'ping' }
// API -> device:   { type: 'session.request', session_id, by, group, view_only, ask }
//                  { type: 'input', session_id, e }  { type: 'ack', session_id }
//                  { type: 'quality', session_id, value }  { type: 'session.end', session_id, reason }
//                  { type: 'removed' }  { type: 'pong' }  { type: 'connected', ... }
// Device -> API:   { type: 'hello', info }  { type: 'screen', w, h, screens, index }
//                  { type: 'session.accept' | 'session.decline', session_id }
//                  { type: 'session.end', session_id }  { type: 'status', control }
//                  { type: 'ping' }  and binary messages: a JPEG of the screen
// API -> viewer:   { type: 'state', state: 'asking' | 'connected' | 'ended', reason?, ... }
//                  { type: 'screen', ... }  { type: 'status', control }  binary: the JPEG

export const REMOTE_PLATFORMS = ['android', 'windows']
export const PLATFORM_NAMES = { android: 'Android tablet', windows: 'Windows PC' }
export const CONSENTS = ['ask', 'unattended']
export const CONSENT_NAMES = {
  ask: 'Ask the person at the device each time',
  unattended: 'Connect without asking',
}

// Why a session ended (remote_sessions.end_reason).
export const END_REASONS = {
  viewer: 'Disconnected from here',
  device: 'Stopped at the device',
  declined: 'Not allowed at the device',
  no_answer: 'Nobody answered at the device',
  offline: 'The device didn\'t answer',
  lost: 'The connection was lost',
  removed: 'The device was removed',
}
export const endReasonText = r => END_REASONS[r] || 'Ended'

// A device counts as online while its link is open and it was heard from in
// this many seconds (it pings every 25 s; the API writes at most once a minute).
export const ONLINE_SECS = 90
// How long the person at the device has to allow a session, and how long a
// device set to connect without asking has to answer.
export const ASK_SECS = 45
export const ANSWER_SECS = 15
// The viewer's API process writes seen_at this often; the minute sweep
// closes sessions not seen for STALE_SECS (their process stopped).
export const SEEN_EVERY_SECS = 30
export const STALE_SECS = 120
// The largest picture of a screen the API passes on, and the largest text message.
export const FRAME_MAX_BYTES = 3 * 1024 * 1024
export const TEXT_MAX_BYTES = 16 * 1024

// Picture sizes and JPEG quality the viewer can pick.
export const QUALITIES = {
  low: { width: 960, jpeg: 45, label: 'Faster' },
  normal: { width: 1280, jpeg: 60, label: 'Normal' },
  high: { width: 1920, jpeg: 75, label: 'Sharper' },
}

// Android's buttons (accessibility global actions).
export const NAV_ACTIONS = ['back', 'home', 'recents', 'notifications']

export function isOnline(agent, now = Date.now()) {
  if (!agent || !agent.connected || !agent.last_seen_at) return false
  return now - new Date(agent.last_seen_at).getTime() <= ONLINE_SECS * 1000
}

const unit = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1
const str = (v, max) => (typeof v === 'string' && v.length >= 1 && v.length <= max ? v : null)

/**
 * A viewer's input event, checked and tidied, or null. Positions are 0..1 of
 * the screen shown (left, top), so the viewer never needs the device's size.
 *
 *   { kind: 'pointer', action: 'down' | 'move' | 'up' | 'cancel', x, y, button: 0 | 1 | 2 }
 *   { kind: 'wheel', x, y, dy, dx }               steps, -10..10 (dy > 0 = scroll down)
 *   { kind: 'key', action: 'down' | 'up', key, code, ctrl, alt, shift, meta }
 *   { kind: 'text', text }                        up to 500 characters
 *   { kind: 'nav', action }                       Android's back / home / recents / notifications
 *   { kind: 'screen', index }                     which of a PC's screens to show
 *   { kind: 'sas' }                               Ctrl+Alt+Del on a PC
 */
export function cleanInput(e) {
  if (!e || typeof e !== 'object') return null
  switch (e.kind) {
    case 'pointer': {
      if (!['down', 'move', 'up', 'cancel'].includes(e.action) || !unit(e.x) || !unit(e.y)) return null
      const button = [0, 1, 2].includes(e.button) ? e.button : 0
      return { kind: 'pointer', action: e.action, x: e.x, y: e.y, button }
    }
    case 'wheel': {
      if (!unit(e.x) || !unit(e.y)) return null
      const step = v => (Number.isInteger(v) ? Math.max(-10, Math.min(10, v)) : 0)
      const dy = step(e.dy), dx = step(e.dx)
      if (!dy && !dx) return null
      return { kind: 'wheel', x: e.x, y: e.y, dy, dx }
    }
    case 'key': {
      if (!['down', 'up'].includes(e.action)) return null
      const key = str(e.key, 24), code = str(e.code, 24)
      if (!key && !code) return null
      return { kind: 'key', action: e.action, key: key || '', code: code || '',
        ctrl: !!e.ctrl, alt: !!e.alt, shift: !!e.shift, meta: !!e.meta }
    }
    case 'text': {
      const text = str(e.text, 500)
      return text ? { kind: 'text', text } : null
    }
    case 'nav':
      return NAV_ACTIONS.includes(e.action) ? { kind: 'nav', action: e.action } : null
    case 'screen':
      return Number.isInteger(e.index) && e.index >= 0 && e.index < 16 ? { kind: 'screen', index: e.index } : null
    case 'sas':
      return { kind: 'sas' }
    default:
      return null
  }
}

/** What a device says about itself, kept short (remote_agents.info). */
export function cleanInfo(info) {
  const out = {}
  if (!info || typeof info !== 'object') return out
  for (const k of ['os', 'model', 'hostname', 'version', 'app_version', 'user']) {
    if (typeof info[k] === 'string' && info[k].trim()) out[k] = info[k].trim().slice(0, 80)
  }
  if (typeof info.control === 'boolean') out.control = info.control
  if (typeof info.sharing === 'boolean') out.sharing = info.sharing
  if (Array.isArray(info.screens)) {
    out.screens = info.screens.slice(0, 8).map(s => ({
      w: Math.max(0, Math.min(20000, Math.round(Number(s?.w) || 0))),
      h: Math.max(0, Math.min(20000, Math.round(Number(s?.h) || 0))),
      primary: !!s?.primary,
    }))
  }
  return out
}

// ── Touches to gestures (the Android agent) ─────────────────────
// Android's accessibility service plays whole gestures, so the agent
// collects a pointer's down, moves and up and plays them on the up: a tap,
// a long press, or a swipe along the path.
export const TAP_SLOP = 0.015      // moved less than this (of the screen) = not a swipe
export const LONG_PRESS_MS = 450
const MAX_POINTS = 40

export function createGestureRecorder({ now = () => Date.now() } = {}) {
  let stroke = null
  const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
  return {
    /** Feed a cleaned input event; returns a gesture to play, or null. */
    push(e) {
      if (!e) return null
      if (e.kind === 'wheel') {
        stroke = null
        // A notch scrolls about a quarter of the screen: the finger moves the
        // other way to the page.
        const x = e.x, y = e.y
        const ty = Math.max(0.02, Math.min(0.98, y - e.dy * 0.25))
        const tx = Math.max(0.02, Math.min(0.98, x - e.dx * 0.25))
        return { type: 'swipe', points: [{ x, y }, { x: tx, y: ty }], duration: 250 }
      }
      if (e.kind !== 'pointer') return null
      const t = now()
      if (e.action === 'down') {
        stroke = { start: t, points: [{ x: e.x, y: e.y, t }], moved: 0 }
        return null
      }
      if (!stroke) return null
      if (e.action === 'cancel') { stroke = null; return null }
      const last = stroke.points[stroke.points.length - 1]
      const p = { x: e.x, y: e.y, t }
      if (far(p, last) > 0.002 || e.action === 'up') {
        stroke.points.push(p)
        stroke.moved = Math.max(stroke.moved, far(p, stroke.points[0]))
        if (stroke.points.length > 400) stroke.points.splice(1, 1)
      }
      if (e.action !== 'up') return null
      const s = stroke
      stroke = null
      const duration = Math.max(1, t - s.start)
      const first = s.points[0]
      if (s.moved < TAP_SLOP) {
        return duration < LONG_PRESS_MS
          ? { type: 'tap', x: first.x, y: first.y }
          : { type: 'press', x: first.x, y: first.y, duration: Math.min(duration, 3000) }
      }
      // Keep at most MAX_POINTS, evenly spaced, with the first and last.
      let pts = s.points
      if (pts.length > MAX_POINTS) {
        const step = (pts.length - 1) / (MAX_POINTS - 1)
        pts = Array.from({ length: MAX_POINTS }, (_, i) => pts[Math.round(i * step)])
      }
      return { type: 'swipe', points: pts.map(q => ({ x: q.x, y: q.y })), duration: Math.max(60, Math.min(duration, 5000)) }
    },
    reset() { stroke = null },
  }
}

/** Where a session is: asking (not allowed yet), connected, or ended. */
export function sessionState(s) {
  if (!s) return 'ended'
  if (s.ended_at) return 'ended'
  return s.accepted_at ? 'connected' : 'asking'
}
