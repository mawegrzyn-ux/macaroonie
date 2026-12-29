// A stand-in for Meta's WhatsApp Cloud API (services/whatsappApi.js). Start it
// before the app is imported: it sets WHATSAPP_API_URL.
//   fake.sent          messages sent [{ number, to, body, buttons, raw }]
//   fake.typing        ids marked read with the typing sign
//   fake.fail.push(f)  the next send answers { status, body } instead
//   text(), press()    a webhook's payload, as Meta sends it
//   sign(raw, secret)  its X-Hub-Signature-256
import http from 'node:http'
import { createHmac } from 'node:crypto'

export const sign = (raw, secret) => 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex')

let n = 0
const nextId = () => 'wamid.test.' + (++n)
const envelope = (number, value) => ({ object: 'whatsapp_business_account', entry: [{ id: 'waba', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: number }, ...value } }] }] })
export function message(number, from, fields, { id = nextId(), at = Date.now(), name = 'Sam Guest', userId = null } = {}) {
  return envelope(number, {
    contacts: [{ profile: { name }, ...(from ? { wa_id: from } : {}), ...(userId ? { user_id: userId } : {}) }],
    messages: [{ id, timestamp: String(Math.floor(at / 1000)), ...(from ? { from } : {}), ...(userId ? { from_user_id: userId } : {}), ...fields }],
  })
}
export const text = (number, from, body, opts) => message(number, from, { type: 'text', text: { body } }, opts)
export const press = (number, from, id, title, opts) => message(number, from, { type: 'interactive', interactive: { type: 'button_reply', button_reply: { id, title } } }, opts)
export const report = (number, id, status) => envelope(number, { statuses: [{ id, status, timestamp: '1' }] })

export async function startFakeWhatsApp() {
  const fake = { sent: [], typing: [], fail: [], keys: [] }
  const server = http.createServer((req, res) => {
    let raw = ''
    req.on('data', c => { raw += c })
    req.on('end', () => {
      const answer = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
      fake.keys.push(req.headers.authorization)
      const number = req.url.split('?')[0].split('/').filter(Boolean)[0]
      if (req.method === 'GET') {
        if (req.headers.authorization !== 'Bearer good-access-key') return answer(401, { error: { code: 190, message: 'Invalid OAuth access token' } })
        return answer(200, { display_phone_number: '+44 1234 567890', verified_name: 'Test Cafe', quality_rating: 'GREEN' })
      }
      const b = JSON.parse(raw || '{}')
      if (b.status === 'read') { fake.typing.push(b.message_id); return answer(200, { success: true }) }
      const f = fake.fail.shift()
      if (f) return answer(f.status, f.body ?? { error: { message: 'refused' } })
      const id = nextId()
      fake.sent.push({ id, number, to: b.to ?? b.recipient, body: b.text?.body ?? b.interactive?.body?.text, buttons: b.interactive?.action?.buttons?.map(x => x.reply) ?? null, raw: b })
      answer(200, { messages: [{ id }] })
    })
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  process.env.WHATSAPP_API_URL = 'http://127.0.0.1:' + server.address().port
  return Object.assign(fake, { close: () => new Promise(r => server.close(r)) })
}
