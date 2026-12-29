// A stand-in for postcodes.io (services/postcodeCheck.js). Start it before the
// app is imported: it sets POSTCODES_API_URL.
//   fake.asked         the postcodes asked about, and `extra`: anything sent beside one
//   fake.states[pc]    'retired' | 'unknown' | 'moved' (another 404) | 'broken' | 'slow'; found by default
import http from 'node:http'

export async function startFakePostcodes(port = 0) {
  const fake = { asked: [], extra: [], states: {} }
  const server = http.createServer((req, res) => {
    const [path, query] = req.url.split('?')
    const postcode = decodeURIComponent(path.replace('/postcodes/', ''))
    fake.asked.push(postcode)
    if (query || req.method !== 'GET' || req.headers['x-forwarded-for'] || req.headers.referer) fake.extra.push(req.url)
    const answer = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(typeof body === 'string' ? body : JSON.stringify({ status, ...body })) }
    const state = fake.states[postcode]
    if (state === 'slow') return void setTimeout(() => answer(200, { result: { postcode } }), 4000)
    if (state === 'broken') return answer(503, '<html>')
    if (state === 'moved') return answer(404, { error: 'Resource not found' })
    if (state === 'unknown') return answer(404, { error: 'Postcode not found' })
    if (state === 'retired') return answer(404, { error: 'Postcode not found', terminated: { postcode, year_terminated: 2015, month_terminated: 2 } })
    answer(200, { result: { postcode, country: 'England' } })
  })
  await new Promise(r => server.listen(port, '127.0.0.1', r))
  process.env.POSTCODES_API_URL = 'http://127.0.0.1:' + server.address().port
  return Object.assign(fake, { close: () => new Promise(r => { server.closeAllConnections(); server.close(r) }) })
}
