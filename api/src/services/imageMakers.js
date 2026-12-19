// src/services/imageMakers.js
//
// Asks an image maker for a picture (migration 336, shared/imageMakers.js):
// ChatGPT (OpenAI's images API), Gemini (Google's generateContent with an
// image answer) and Grok (xAI's images API). Each group uses its own key,
// added by a platform admin; routes/aiImages.js unseals it and calls here.
//
//   makePicture({ provider, apiKey, model, prompt, shape, references })
//     -> { buffer, mimetype, model, revised_prompt }
//     references: [{ buffer, mimetype, name }] pictures to work from
//     (referencePicture()): ChatGPT's edits endpoint, Gemini's parts; Grok
//     takes none (shared/imageMakers.js takesReferences()).
//     throws MakerError: status 422 when the maker refused the instructions,
//     401 for a key it turned down, 504 when it took too long, else 502.
//   checkMakerKey({ provider, apiKey, model }) -> { ok, message?, warning? }
//   referencePicture(bytes, { side }) -> { buffer, mimetype } | null: a picture to work
//     from as the makers take it (at most `side`, REFERENCE_SIDE unless given, on its long side).
//
// AI_IMAGE_BASE_URL (env.js) sends every maker's calls to one address
// instead: the tests' stand-in maker, or a proxy.

import { env } from '../config/env.js'
import { IMAGE_MAKERS, isImageMaker, takesReferences } from '../../../shared/imageMakers.js'

const BASES = {
  openai: 'https://api.openai.com',
  gemini: 'https://generativelanguage.googleapis.com',
  grok:   'https://api.x.ai',
}
const MAKE_TIMEOUT_MS  = 150_000
const CHECK_TIMEOUT_MS = 15_000
export const MAX_PICTURE_BYTES = 20 * 1024 * 1024
// A picture to work from: made smaller to this on its long side (the makers
// draw at about 1024 to 1536), and its file at most this big as sent.
export const REFERENCE_SIDE = 1536
export const MAX_REFERENCE_BYTES = 8 * 1024 * 1024

// Grok draws in its own shape: the shape asked for goes into the words.
const SHAPE_WORDS = {
  square:    'Make it a square picture.',
  landscape: 'Make it a wide, landscape picture.',
  portrait:  'Make it a tall, portrait picture.',
}

export class MakerError extends Error {
  constructor(message, { status = 502, refused = false } = {}) {
    super(message)
    this.status = status
    this.refused = refused
  }
}

const base = provider => (env.AI_IMAGE_BASE_URL || BASES[provider]).replace(/\/+$/, '')

// form: a multipart body (fetch sets its own content-type with the boundary).
function headersFor(provider, apiKey, { form = false } = {}) {
  const type = form ? {} : { 'content-type': 'application/json' }
  return provider === 'gemini'
    ? { 'x-goog-api-key': apiKey, ...type }
    : { authorization: 'Bearer ' + apiKey, ...type }
}

// sharp is loaded lazily, as in routes/media.js.
let _sharp = null
async function loadSharp() {
  if (_sharp !== null) return _sharp
  try { const mod = await import('sharp'); _sharp = mod.default || mod } catch { _sharp = false }
  return _sharp
}

/**
 * A picture to work from, as the makers take it: turned upright, at most
 * `side` (REFERENCE_SIDE unless given: a slide deck's logo asks for 480) on
 * its long side, a PNG when it has see-through parts (a logo), else a JPEG.
 * Without sharp a PNG, JPEG or WebP goes as it is, up to
 * MAX_REFERENCE_BYTES. null when it can't be read or is too big.
 */
export async function referencePicture(bytes, { side = REFERENCE_SIDE } = {}) {
  if (!Buffer.isBuffer(bytes) || !bytes.length) return null
  const sharp = await loadSharp()
  if (sharp) {
    try {
      const img = sharp(bytes, { limitInputPixels: 40_000_000 }).rotate()
        .resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true })
      const { hasAlpha } = await sharp(bytes, { limitInputPixels: 40_000_000 }).metadata()
      const buffer = hasAlpha ? await img.png().toBuffer() : await img.jpeg({ quality: 90 }).toBuffer()
      return buffer.length > MAX_REFERENCE_BYTES ? null : { buffer, mimetype: hasAlpha ? 'image/png' : 'image/jpeg' }
    } catch {
      return null
    }
  }
  const mimetype = pictureType(bytes)
  if (!mimetype || bytes.length > MAX_REFERENCE_BYTES) return null
  return { buffer: bytes, mimetype }
}

/** The picture's type from its first bytes: PNG, JPEG or WebP; else null. */
export function pictureType(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png'
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg'
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  return null
}

// The maker's own words for an error, cut short: shown to the person who
// asked, so they can change the instructions.
function makerWords(body) {
  const e = body?.error
  const text = typeof e === 'string' ? e : (e?.message || body?.message || '')
  return String(text || '').replace(/\s+/g, ' ').trim().slice(0, 300)
}

async function post(provider, path, apiKey, body) {
  const label = IMAGE_MAKERS[provider].short
  const form = body instanceof FormData
  let res
  try {
    res = await fetch(base(provider) + path, {
      method: 'POST', headers: headersFor(provider, apiKey, { form }), body: form ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(MAKE_TIMEOUT_MS),
    })
  } catch (err) {
    if (err?.name === 'TimeoutError') throw new MakerError(label + ' took too long to draw the picture. Try again, or with simpler instructions.', { status: 504 })
    throw new MakerError('Couldn\'t reach ' + label + '. Try again in a moment.', { status: 502 })
  }
  let json = null
  try { json = await res.json() } catch { json = null }
  if (res.ok) return json || {}
  const words = makerWords(json)
  const code = String(json?.error?.code || json?.error?.status || '')
  // The key itself turned down: a 401, or a 400 or 403 whose words say so
  // (Google answers a bad key with 400 API_KEY_INVALID, xAI with a plain
  // string). Any other 403 is the account (OpenAI's "organization must be
  // verified" for gpt-image-1, a key without the image models): its words go
  // through, since the key check still passes for it.
  const keyWords = /api.?key (not valid|is invalid)|invalid.{0,20}api.?key|incorrect api.?key|API_KEY_INVALID/i
  if (res.status === 401 || /API_KEY_INVALID/.test(code) || ((res.status === 400 || res.status === 403) && keyWords.test(words))) {
    throw new MakerError(label + ' turned down this group\'s key: it may have been deleted or replaced. Ask Macaroonie support to check it.', { status: 401 })
  }
  if (res.status === 403) {
    throw new MakerError(label + ' won\'t make pictures for this group\'s account' + (words ? ': ' + words : '.') + ' Ask Macaroonie support to check the account.', { status: 502 })
  }
  if (res.status === 429) {
    throw new MakerError(label + ' says this group has asked for too many pictures for now, or its account has run out of credit. Try again in a few minutes; if it keeps happening, ask Macaroonie support to check the account.', { status: 429 })
  }
  if (res.status === 400 && /moderation|safety|content.?policy|blocked|not allowed|violat/i.test(code + ' ' + words)) {
    throw new MakerError(label + ' wouldn\'t draw that' + (words ? ': ' + words : '.'), { status: 422, refused: true })
  }
  if (res.status === 404) throw new MakerError(label + ' doesn\'t know the model this group uses. Ask Macaroonie support to change it.', { status: 502 })
  throw new MakerError(label + ' answered with an error (' + res.status + ')' + (words ? ': ' + words : '.'), { status: 502 })
}

function fromBase64(provider, b64) {
  const label = IMAGE_MAKERS[provider].short
  if (typeof b64 !== 'string' || !b64) throw new MakerError(label + ' sent no picture back.', { status: 502 })
  if (b64.length > MAX_PICTURE_BYTES * 1.4) throw new MakerError(label + ' sent back a picture that is too big to keep.', { status: 502 })
  const buffer = Buffer.from(b64, 'base64')
  const mimetype = pictureType(buffer)
  if (!mimetype) throw new MakerError(label + ' sent back something that isn\'t a picture.', { status: 502 })
  return { buffer, mimetype }
}

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }

/** Asks the maker for one picture, from words and any pictures to work from. */
export async function makePicture({ provider, apiKey, model, prompt, shape = 'square', references = [] }) {
  if (!isImageMaker(provider)) throw new MakerError('That isn\'t an image maker Pepper knows.', { status: 422 })
  const maker = IMAGE_MAKERS[provider]
  const use = model || maker.defaultModel
  const refs = Array.isArray(references) ? references : []
  if (refs.length && !takesReferences(provider)) {
    throw new MakerError(maker.short + ' draws from words only, so it can\'t work from a picture.', { status: 422 })
  }
  if (provider === 'openai') {
    // With pictures to work from: the edits endpoint, a form with each picture as image[].
    if (refs.length) {
      const form = new FormData()
      form.append('model', use)
      form.append('prompt', prompt)
      form.append('n', '1')
      form.append('size', maker.sizes[shape] || maker.sizes.square)
      refs.forEach((r, i) => form.append('image[]', new Blob([r.buffer], { type: r.mimetype }), 'reference-' + (i + 1) + '.' + (EXT[r.mimetype] || 'png')))
      const out = await post(provider, '/v1/images/edits', apiKey, form)
      const d = out?.data?.[0] || {}
      return { ...fromBase64(provider, d.b64_json), model: use, revised_prompt: d.revised_prompt || null }
    }
    const out = await post(provider, '/v1/images/generations', apiKey, {
      model: use, prompt, n: 1, size: maker.sizes[shape] || maker.sizes.square,
    })
    const d = out?.data?.[0] || {}
    return { ...fromBase64(provider, d.b64_json), model: use, revised_prompt: d.revised_prompt || null }
  }
  if (provider === 'grok') {
    const out = await post(provider, '/v1/images/generations', apiKey, {
      model: use, prompt: prompt + '\n\n' + (SHAPE_WORDS[shape] || SHAPE_WORDS.square), n: 1, response_format: 'b64_json',
    })
    const d = out?.data?.[0] || {}
    return { ...fromBase64(provider, d.b64_json), model: use, revised_prompt: d.revised_prompt || null }
  }
  // Gemini: the picture comes back as a part of the answer.
  // The pictures to work from go first, then the words.
  const parts = [
    ...refs.map(r => ({ inlineData: { mimeType: r.mimetype, data: r.buffer.toString('base64') } })),
    { text: prompt },
  ]
  const out = await post(provider, '/v1beta/models/' + encodeURIComponent(use) + ':generateContent', apiKey, {
    contents: [{ role: 'user', parts }],
    generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: maker.ratios[shape] || maker.ratios.square } },
  })
  const blocked = out?.promptFeedback?.blockReason
  if (blocked) throw new MakerError('Gemini wouldn\'t draw that (' + String(blocked).toLowerCase().replace(/_/g, ' ') + ').', { status: 422, refused: true })
  const cand = out?.candidates?.[0]
  const part = (cand?.content?.parts || []).find(p => p?.inlineData?.data || p?.inline_data?.data)
  if (!part) {
    const reason = String(cand?.finishReason || '')
    const said = (cand?.content?.parts || []).map(p => p?.text).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().slice(0, 300)
    if (/SAFETY|PROHIBITED|BLOCKLIST|IMAGE_SAFETY|RECITATION/.test(reason)) {
      throw new MakerError('Gemini wouldn\'t draw that' + (said ? ': ' + said : '.'), { status: 422, refused: true })
    }
    throw new MakerError('Gemini sent no picture back' + (said ? ': ' + said : '.'), { status: 502 })
  }
  const data = part.inlineData || part.inline_data
  return { ...fromBase64(provider, data.data), model: use, revised_prompt: null }
}

/** Checks a key with the maker before it is saved: it lists the maker's models. */
export async function checkMakerKey({ provider, apiKey, model }) {
  if (!isImageMaker(provider)) return { ok: false, message: 'That isn\'t an image maker Pepper knows.' }
  const label = IMAGE_MAKERS[provider].short
  const use = model || IMAGE_MAKERS[provider].defaultModel
  const path = provider === 'gemini' ? '/v1beta/models/' + encodeURIComponent(use)
    : provider === 'openai' ? '/v1/models/' + encodeURIComponent(use)
    : '/v1/models'
  let res
  try {
    res = await fetch(base(provider) + path, { headers: headersFor(provider, apiKey), signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) })
  } catch {
    return { ok: false, message: 'Couldn\'t reach ' + label + ' to check the key. Try again in a moment.' }
  }
  if (res.ok) return { ok: true }
  let json = null
  try { json = await res.json() } catch { json = null }
  const words = makerWords(json)
  if (res.status === 401 || res.status === 403 || (res.status === 400 && /api key/i.test(words))) {
    return { ok: false, message: label + ' rejected this key. Check you copied all of it, and that it hasn\'t been deleted.' }
  }
  if (res.status === 404) {
    return { ok: true, warning: 'The key works, but ' + label + ' doesn\'t know the model ' + use + '. Pick another model for this group.' }
  }
  return { ok: false, message: label + ' answered with an error (' + res.status + ') while checking the key. Try again in a moment.' }
}
