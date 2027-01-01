// A stand-in for Twilio (services/textProviders/twilio.js). Start it before the
// app is imported: it sets TWILIO_API_URL.
//   fake.sent       what was taken: { To, From, Body, StatusCallback, sid }
//   fake.answer     { status, code } for every text, while set; 'hang' drops the line
//   fake.account    what the account says of itself
//   sign(url, body) the signature Twilio puts on a report
import http from 'node:http'
import { createHmac } from 'node:crypto'

export const SID = 'AC' + '0123456789abcdef'.repeat(2)
export const TOKEN = 'fedcba9876543210'.repeat(2)
export const sign = (url, body, token = TOKEN) => createHmac('sha1', token).update(url + Object.keys(body).sort().map(k => k + body[k]).join('')).digest('base64')

export async function startFakeTwilio(port = 0) {
  const fake = { sent: [], asked: 0, answer: null, account: { status: 'active', type: 'Full' } }
  const server = http.createServer(async (req, res) => {
    let raw = ''
    for await (const c of req) raw += c
    const say = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
    if (req.headers.authorization !== 'Basic ' + Buffer.from(SID + ':' + TOKEN).toString('base64')) return say(401, { code: 20003, message: 'Authenticate' })
    if (req.method === 'GET') return say(200, { sid: SID, ...fake.account })
    fake.asked++
    if (fake.answer === 'hang') return req.socket.destroy()
    if (fake.answer) return say(fake.answer.status, { code: fake.answer.code, message: 'refused' })
    const m = { ...Object.fromEntries(new URLSearchParams(raw)), sid: 'SM' + String(fake.sent.length + 1).padStart(32, '0') }
    fake.sent.push(m)
    say(201, { sid: m.sid, status: 'queued' })
  })
  await new Promise(r => server.listen(port, '127.0.0.1', r))
  process.env.TWILIO_API_URL = 'http://127.0.0.1:' + server.address().port
  return Object.assign(fake, { close: () => new Promise(r => { server.closeAllConnections(); server.close(r) }) })
}
