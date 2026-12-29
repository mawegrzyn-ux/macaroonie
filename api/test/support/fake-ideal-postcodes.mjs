// A stand-in for Ideal Postcodes (services/addressLookup.js). Start it before the
// app is imported: it sets IDEAL_POSTCODES_API_URL. The answers' shapes are those
// of its published API description (@ideal-postcodes/openapi 5.5.0).
//   fake.asked      postcodes looked up; fake.charged how many cost a credit
//   fake.refuse     { status, code } for every lookup, while set
//   fake.slow       lookups wait this many ms, while set
//   fake.available  what /keys says of a known key (GOOD_KEY, or the fixtures' own, ending 0000)
import http from 'node:http'

export const GOOD_KEY = 'ak_good4321'
const row = (line_1, line_2 = '', line_3 = '', thoroughfare = 'High Street') => ({ line_1, line_2, line_3, thoroughfare, dependant_thoroughfare: '', post_town: 'Ware' })
export const ADDRESSES = {
  'SG12 9DP': [row('12 High Street'), row('Flat 10', '2 High Street'), row('Flat 2', '2 High Street'), row('Zqd Books Ltd', '1 High Street'), row('Rose Cottage', '', '', '')],
}

export async function startFakeIdealPostcodes(port = 0) {
  const fake = { asked: [], charged: 0, headers: [], refuse: null, slow: 0, available: true }
  const server = http.createServer(async (req, res) => {
    const answer = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
    const [, kind, raw] = req.url.split('?')[0].split('/')
    const what = decodeURIComponent(raw || '')
    if (kind === 'keys') {
      return what === GOOD_KEY || what.endsWith('0000') ? answer(200, { code: 2000, message: 'Success', result: { available: fake.available, context: '', contexts: [] } }) : answer(404, { code: 4042, message: 'Key not found' })
    }
    fake.asked.push(what)
    fake.headers.push(req.headers)
    if (fake.slow) await new Promise(r => setTimeout(r, fake.slow))
    if (fake.refuse) return answer(fake.refuse.status, { code: fake.refuse.code, message: 'refused' })
    if (req.headers.authorization !== 'Bearer ' + GOOD_KEY) return answer(401, { code: 4010, message: 'Invalid Key' })
    const result = ADDRESSES[what]
    if (!result) return answer(404, { code: 4040, message: 'Postcode not found', suggestions: [] })
    fake.charged++
    answer(200, { code: 2000, message: 'Success', result, limit: 100, page: 0, total: result.length })
  })
  await new Promise(r => server.listen(port, '127.0.0.1', r))
  process.env.IDEAL_POSTCODES_API_URL = 'http://127.0.0.1:' + server.address().port
  return Object.assign(fake, { close: () => new Promise(r => { server.closeAllConnections(); server.close(r) }) })
}
