// Devices as real ones are paired and talk (docs/SIMULATOR.md D3, D13): a
// pairing code, linked from the office, polled until paired, then calls with
// Authorization: Device <id>.<secret>, and the venue socket for pos.seq.

import { setTimeout as sleep } from 'node:timers/promises'

export async function pairDevice({ http, office, venueId, app, name, settings, who }) {
  const { data: p } = await http.call(who, 'POST', '/pos-api/pairings', { body: { app } })
  await office.call('POST', `/api/pos/venues/${venueId}/link`, { code: p.code, name, settings })
  let deviceId = null
  for (let i = 0; i < 40 && !deviceId; i++) {
    const { data } = await http.call(who, 'GET', `/pos-api/pairings/${p.id}`, { auth: 'Pairing ' + p.secret })
    if (data?.status === 'paired' && data.device_id) deviceId = data.device_id
    else await sleep(250)
  }
  if (!deviceId) throw new Error(name + ' was never paired')
  return makeDevice({ http, who, id: deviceId, secret: p.secret, name, app })
}

export function makeDevice({ http, who, id, secret, name, app }) {
  const auth = `Device ${id}.${secret}`
  const socket = { open: false, highest: 0, messages: 0, ws: null, timer: null, onSeq: null }
  const d = {
    id, name, app, who, auth, socket, config: null, numbers: null,
    get: (path, opts = {}) => http.call(who, 'GET', path, { auth, ...opts }),
    post: (path, body, opts = {}) => http.call(who, 'POST', path, { auth, body, ...opts }),
    async loadConfig() {
      d.config = (await d.get('/pos-api/config')).data
      d.numbers = d.config?.numbers || null
      return d.config
    },
    /** Opens /ws?pos_device=&secret= and keeps the highest pos.seq heard. */
    openSocket(base) {
      return new Promise(resolve => {
        const url = base.replace(/^http/, 'ws') + `/ws?pos_device=${encodeURIComponent(id)}&secret=${encodeURIComponent(secret)}`
        let done = false
        const finish = v => { if (!done) { done = true; resolve(v) } }
        const ws = new WebSocket(url)
        socket.ws = ws
        ws.addEventListener('message', ev => {
          let m
          try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data)) } catch { return }
          if (m.type === 'connected') { socket.open = true; finish(true) }
          if (m.type === 'pos.seq') {
            socket.messages++
            socket.highest = Math.max(socket.highest, Number(m.seq) || 0)
            // The kitchen screen pulls when it hears one, as the app does (9.3, the run).
            if (socket.onSeq) socket.onSeq(m)
          }
        })
        ws.addEventListener('close', () => { socket.open = false; finish(false) })
        ws.addEventListener('error', () => finish(false))
        // The device's heartbeat: a ping the server answers with a pong.
        socket.timer = setInterval(() => { if (ws.readyState === 1) ws.send('{"type":"ping"}') }, 20000)
        setTimeout(() => finish(socket.open), 5000)
      })
    },
    closeSocket() {
      clearInterval(socket.timer)
      try { socket.ws?.close() } catch { /* already closed */ }
    },
  }
  return d
}
