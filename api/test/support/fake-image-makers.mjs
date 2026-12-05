// Stand-in image makers for the tests: OpenAI's and xAI's images API and
// Google's generateContent on one local server, in the shapes
// services/imageMakers.js reads. Start it before the app is imported: it
// sets AI_IMAGE_BASE_URL.
//
//   const makers = await startFakeImageMakers()
//   makers.requests       [{ method, path, auth, googKey, body }]
//                         a form (the edits endpoint) is read into body as
//                         { fields: { name: value }, files: [{ name, filename, type, bytes }] }
//   makers.script.push(req => ({ status, body }))   the next answer, instead of the usual one
//
// A key with "bad" in it is turned down; instructions with "forbidden" in
// them are refused as each maker refuses; a model called "nope" is unknown.
import http from 'node:http'

// A real 96 x 64 PNG (a dot on a plain ground): sharp reads its size and a browser draws it.
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAGAAAABACAMAAADS6oI8AAAAulBMVEXCQQzLXC3x07zSc0nz2MLGTRrERRHz2cTDRBHFSxnWflfckGzy1sDZiGLtyK/vzbbIUyHuybDKWyvy18LQbEHWf1bHUSDRbULvzrbot5vGTBrjp4fIUiHwz7fWgFjpt5zoup3XgVnpuZ3ckm7YiGHXgVrRcUbVfVTDRBDdkm/y18HipITSckfVflXFSxjZiWPipYXtx67Qb0LvzLXQbkLtx6/GThvPaj3IUyLy1r/ho4LRcUXKWirho4PzipaJAAAACXBIWXMAAAsTAAALEwEAmpwYAAABQ0lEQVR42u3XV27DMAwGYNpWbMkjieNm79Xs0b3vf62+dsQWIdJAC+g/AD/AlkQSgpIDFrCABSzACWTdaP9+XK+PjX00FuzAw6IFXzJIqqzA3UHCj8iwxgd8KLiQ3o4JiFeQk2bMAbhXkJu2SwfigvoATy9kYAWFCanAK2hypgGdig5QNRJwAG1GFKAq9YC8IQALQCQxB8QAA7QyY6ALqMyMgQgHzI2BaxzgGQMNHOAYAwoHVIwBiQP8vwuU/olK/8mlH1PkRdsYA2McMDF/7OqY+s/C/LlOMMCp5Ibjp5SWGeqBJaknD7VNv0dr+sFOB/Spg1ezuP6UPNllb0X177cMw287v/6tyzK+5x6l6TbgWUDOF8/SYz9gW6E6I//X/VoOWZfANPn2LtVPKfsaK2Zzz1FSKsfbTITd9C1gAQv8K+ATHKuREvqaNxcAAAAASUVORK5CYII=',
  'base64',
)

// A multipart form, read just enough to see its fields and the files in it.
function readForm(buf, contentType) {
  const boundary = /boundary=(?:"([^"]+)"|([^;]+))/.exec(contentType || '')
  const out = { fields: {}, files: [] }
  if (!boundary) return out
  const mark = Buffer.from('--' + (boundary[1] || boundary[2]))
  let at = buf.indexOf(mark)
  while (at !== -1) {
    const start = at + mark.length
    if (buf.slice(start, start + 2).toString() === '--') break
    const next = buf.indexOf(mark, start)
    if (next === -1) break
    const part = buf.slice(start + 2, next - 2)
    const split = part.indexOf('\r\n\r\n')
    const head = part.slice(0, split).toString('utf8')
    const body = part.slice(split + 4)
    const name = /name="([^"]*)"/.exec(head)?.[1]
    const filename = /filename="([^"]*)"/.exec(head)?.[1]
    if (filename !== undefined) {
      out.files.push({ name, filename, type: /content-type:\s*([^\r\n]+)/i.exec(head)?.[1] || '', bytes: body.length })
    } else if (name) out.fields[name] = body.toString('utf8')
    at = next
  }
  return out
}

export async function startFakeImageMakers({ port = 0 } = {}) {
  const requests = []
  const script = []
  const send = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(body))
  }
  const server = http.createServer((req, res) => {
    const chunks = []
    req.on('data', c => { chunks.push(c) })
    req.on('end', () => {
      const path = new URL(req.url, 'http://x').pathname
      const raw = Buffer.concat(chunks)
      const type = req.headers['content-type'] || ''
      let body = {}
      if (type.startsWith('multipart/form-data')) body = readForm(raw, type)
      else { try { body = JSON.parse(raw.toString('utf8') || '{}') } catch { body = {} } }
      const auth = req.headers.authorization || ''
      const googKey = req.headers['x-goog-api-key'] || ''
      const r = { method: req.method, path, auth, googKey, body }
      requests.push(r)
      const next = script.shift()
      if (next) {
        const out = next(r)
        return send(res, out.status || 200, out.body ?? {})
      }
      const key = path.startsWith('/v1beta/') ? googKey : auth.replace(/^Bearer /, '')
      const bad = !key || /bad/.test(key)

      // Google: models and generateContent.
      if (path.startsWith('/v1beta/models/')) {
        if (bad) return send(res, 400, { error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' } })
        const [model, verb] = decodeURIComponent(path.slice('/v1beta/models/'.length)).split(':')
        if (model === 'nope') return send(res, 404, { error: { code: 404, message: 'models/nope is not found', status: 'NOT_FOUND' } })
        if (req.method === 'GET') return send(res, 200, { name: 'models/' + model })
        if (verb !== 'generateContent') return send(res, 404, { error: { message: 'no such method' } })
        const text = (body.contents?.[0]?.parts || []).map(p => p?.text || '').join(' ')
        if (/forbidden/.test(text)) return send(res, 200, { promptFeedback: { blockReason: 'SAFETY' } })
        return send(res, 200, {
          candidates: [{ finishReason: 'STOP', content: { role: 'model', parts: [{ text: 'Here it is.' }, { inlineData: { mimeType: 'image/png', data: PNG.toString('base64') } }] } }],
        })
      }
      // OpenAI and xAI: models.
      if (req.method === 'GET' && path.startsWith('/v1/models')) {
        if (bad) return send(res, 401, { error: { message: 'Incorrect API key provided.', code: 'invalid_api_key' } })
        if (path === '/v1/models/nope') return send(res, 404, { error: { message: 'The model `nope` does not exist', code: 'model_not_found' } })
        return send(res, 200, path === '/v1/models' ? { data: [{ id: 'grok-2-image' }] } : { id: path.slice('/v1/models/'.length) })
      }
      // OpenAI and xAI: a picture.
      if (req.method === 'POST' && path === '/v1/images/generations') {
        if (bad) return send(res, 401, { error: { message: 'Incorrect API key provided.', code: 'invalid_api_key' } })
        if (body.model === 'nope') return send(res, 404, { error: { message: 'The model `nope` does not exist', code: 'model_not_found' } })
        if (/forbidden/.test(body.prompt || '')) {
          return send(res, 400, { error: { message: 'Your request was rejected by the safety system.', code: 'moderation_blocked', type: 'image_generation_user_error' } })
        }
        return send(res, 200, { created: 1, data: [{ b64_json: PNG.toString('base64'), ...(String(body.model).startsWith('grok') ? { revised_prompt: 'A picture.' } : {}) }] })
      }
      // OpenAI: a picture from pictures to work from (a form, each picture as image[]).
      if (req.method === 'POST' && path === '/v1/images/edits') {
        if (bad) return send(res, 401, { error: { message: 'Incorrect API key provided.', code: 'invalid_api_key' } })
        if (!body.files?.some(f => f.name === 'image[]')) return send(res, 400, { error: { message: 'image is required', code: 'missing_required_parameter' } })
        if (/forbidden/.test(body.fields?.prompt || '')) {
          return send(res, 400, { error: { message: 'Your request was rejected by the safety system.', code: 'moderation_blocked', type: 'image_generation_user_error' } })
        }
        return send(res, 200, { created: 1, data: [{ b64_json: PNG.toString('base64') }] })
      }
      send(res, 404, { error: { message: 'Not here: ' + req.method + ' ' + path } })
    })
  })
  await new Promise(r => server.listen(port, '127.0.0.1', r))
  process.env.AI_IMAGE_BASE_URL = 'http://127.0.0.1:' + server.address().port
  return { requests, script, close: () => new Promise(r => server.close(r)) }
}
