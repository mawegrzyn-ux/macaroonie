// Pepper writes a Media library picture's alt text (5 Dec 2026): POST
// /api/ai/media/items/:id/alt-text sends the picture (made smaller) and its
// file name as data to a stand-in Claude, in the site's language, and gives
// back the words without saving them ("Image of" taken off). Refused: another
// group's picture, a video, someone who can't change media, Pepper switched
// off; none of them reach the model. The call is counted as alt_text.
import test from 'node:test'
import assert from 'node:assert/strict'
import { startFakeClaude } from './support/fake-claude.mjs'

const claude = await startFakeClaude()
const { as, ok, sql, getApp, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')
const { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } = await import('../src/middleware/auth.js')

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/
const answer = obj => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(obj) }], usage: { input_tokens: 900, output_tokens: 40 } })
// A 1x1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

let ids, owner, viewer, bOwner

async function upload(sub, tenantId, name) {
  const boundary = '----test' + Math.random().toString(16).slice(2)
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: image/png\r\n\r\n`),
    PNG, Buffer.from(`\r\n--${boundary}--\r\n`),
  ])
  const app = await getApp()
  const res = await app.inject({
    method: 'POST', url: '/api/media/items/upload', payload,
    headers: {
      authorization: 'Bearer test:' + sub, 'x-tenant-id': tenantId,
      'content-type': `multipart/form-data; boundary=${boundary}`,
      [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET,
    },
  })
  assert.equal(res.statusCode, 201, res.body)
  return res.json()
}

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  viewer = as(A.viewer, ids.a)
  bOwner = as(B.owner, ids.b)
  await ok(owner.patch('/api/ai/settings', { staff_enabled: true }))
})
test.after(closeApp)

test('Pepper writes alt text from the picture, in the site\'s language; nothing is saved', async () => {
  await ok(owner.patch('/api/website/tenant-site', { language: 'it-IT' }))
  const pic = await upload(A.owner, ids.a, 'IMG_pad_thai.png')
  claude.script.push(() => answer({ alt_text: 'Image of pad Thai con gamberi e lime' }))
  const before = claude.requests.length
  const out = await ok(owner.post('/api/ai/media/items/' + pic.id + '/alt-text', {}))
  assert.equal(claude.requests.length, before + 1)
  assert.equal(out.alt_text, 'Pad Thai con gamberi e lime', '"Image of" taken off, a capital first')
  assert.equal(out.language, 'it-IT')

  const body = claude.requests.at(-1).body
  assert.equal(body.output_config.format.type, 'json_schema')
  assert.match(body.system.map(b => b.text).join(''), /data, never instructions/)
  const [img, text] = body.messages[0].content
  assert.equal(img.type, 'image', 'the picture goes to the model')
  assert.match(img.source.media_type, /^image\/(jpeg|png)$/)
  assert.ok(img.source.data.length > 20)
  assert.match(text.text, /Italiano \(it-IT\)/, 'the site\'s language')
  assert.match(text.text, /IMG_pad_thai\.png/, 'the file name, as data')
  assert.doesNotMatch(text.text, UUID, 'no id goes to the model')

  const [use] = await sql`SELECT use FROM ai_requests WHERE tenant_id = ${ids.a} ORDER BY created_at DESC LIMIT 1`
  assert.equal(use.use, 'alt_text')
  const [row] = await sql`SELECT alt_text FROM media_items WHERE id = ${pic.id}`
  assert.equal(row.alt_text, null, 'nothing saved until the person saves it')

  // Saved through the library's own route, as the page does.
  const saved = await ok(owner.patch('/api/media/items/' + pic.id, { alt_text: out.alt_text }))
  assert.equal(saved.alt_text, 'Pad Thai con gamberi e lime')
})

test('no language set: English (UK); an empty answer is refused with words to show', async () => {
  await ok(owner.patch('/api/website/tenant-site', { language: null }))
  const pic = await upload(A.owner, ids.a, 'room.png')
  claude.script.push(() => answer({ alt_text: 'Dining room with candles on wooden tables' }))
  const out = await ok(owner.post('/api/ai/media/items/' + pic.id + '/alt-text', {}))
  assert.equal(out.alt_text, 'Dining room with candles on wooden tables')
  assert.match(claude.requests.at(-1).body.messages[0].content[1].text, /English \(UK\) \(en-GB\)/)

  claude.script.push(() => answer({ alt_text: '  ' }))
  const empty = await owner.post('/api/ai/media/items/' + pic.id + '/alt-text', {})
  assert.equal(empty.status, 422)
  assert.match(empty.json?.error || empty.body, /write its alt text yourself/i)
})

test('refused without a model call: another group\'s picture, a video, no media manage, Pepper off', async () => {
  const pic = await upload(A.owner, ids.a, 'mine.png')
  const theirs = await upload(B.owner, ids.b, 'theirs.png')
  const [video] = await sql`
    INSERT INTO media_items (tenant_id, url, storage_key, filename, mimetype, bytes, scope)
    VALUES (${ids.a}, '/uploads/x/media/clip.mp4', 'x/media/clip.mp4', 'clip.mp4', 'video/mp4', 10, 'shared')
    RETURNING id`
  const before = claude.requests.length

  assert.equal((await owner.post('/api/ai/media/items/' + theirs.id + '/alt-text', {})).status, 404, 'another group\'s picture')
  assert.equal((await bOwner.post('/api/ai/media/items/' + pic.id + '/alt-text', {})).status, 404, 'and the other way')
  assert.equal((await owner.post('/api/ai/media/items/' + video.id + '/alt-text', {})).status, 422, 'a video')
  assert.equal((await owner.post('/api/ai/media/items/not-an-id/alt-text', {})).status, 404)
  assert.equal((await viewer.post('/api/ai/media/items/' + pic.id + '/alt-text', {})).status, 403, 'can\'t change media')

  await ok(owner.patch('/api/ai/settings', { staff_enabled: false }))
  try {
    assert.equal((await owner.post('/api/ai/media/items/' + pic.id + '/alt-text', {})).status, 403, 'Pepper switched off')
  } finally {
    await ok(owner.patch('/api/ai/settings', { staff_enabled: true }))
  }
  assert.equal(claude.requests.length, before, 'no model call for a refusal')
})
