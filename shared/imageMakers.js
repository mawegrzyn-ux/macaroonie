// shared/imageMakers.js
//
// The image makers Pepper can ask for a picture (migration 336), one list
// for the API (services/imageMakers.js, routes/aiImages.js, the make_picture
// tool) and the admin (the Platform page's keys, the chat's picture card).
// A platform admin adds a group's own key for each maker it may use; the
// group pays the maker for its pictures.
//
//   IMAGE_MAKERS     { key: { label, short, defaultModel, models, shapes } }
//   IMAGE_MAKER_KEYS the keys, in the order Pepper tries them
//   IMAGE_SHAPES     square | landscape | portrait, with their words
//   imageMakerLabel(key), cleanModel(model), pickMaker(keys, asked),
//   pictureFileName(name, prompt, mimetype), keyHint(key)
//   PICTURES_CATEGORY  the Media library category pictures go in
//   PICTURE_MODULES    Manage on one of these lets someone add a picture

import { ASSISTANT_NAME } from './assistant.js'

export const PICTURES_CATEGORY = ASSISTANT_NAME + ' pictures'
// As the Media library's own routes (api/src/routes/media.js, website area):
// the modules that build with Media pictures.
export const PICTURE_MODULES = ['website', 'menus', 'screens', 'pos_setup', 'vouchers']

export const IMAGE_MAKERS = {
  openai: {
    keyFrom: 'An API key from platform.openai.com (not a ChatGPT sign-in). Its organisation must be verified for gpt-image-1.',
    label: 'ChatGPT (OpenAI)',
    short: 'ChatGPT',
    defaultModel: 'gpt-image-1',
    models: ['gpt-image-1', 'gpt-image-1-mini'],
    // Its sizes for each shape.
    sizes: { square: '1024x1024', landscape: '1536x1024', portrait: '1024x1536' },
  },
  gemini: {
    keyFrom: 'An API key from Google AI Studio (aistudio.google.com), on a project with billing on.',
    label: 'Gemini (Google)',
    short: 'Gemini',
    defaultModel: 'gemini-2.5-flash-image',
    models: ['gemini-2.5-flash-image'],
    ratios: { square: '1:1', landscape: '3:2', portrait: '2:3' },
  },
  grok: {
    keyFrom: 'An API key from the xAI console (console.x.ai).',
    label: 'Grok (xAI)',
    short: 'Grok',
    defaultModel: 'grok-2-image',
    models: ['grok-2-image'],
    // Grok draws every picture in its own shape: a shape asked for goes into the words.
    ownShape: true,
  },
}

export const IMAGE_MAKER_KEYS = Object.keys(IMAGE_MAKERS)

export const IMAGE_SHAPES = {
  square:    'Square',
  landscape: 'Landscape (wide)',
  portrait:  'Portrait (tall)',
}

export const PROMPT_MIN = 10
export const PROMPT_MAX = 2000   // what a card field can hold (routes/ai.js confirm values)
export const MODEL_MAX = 80

export const isImageMaker = key => typeof key === 'string' && Object.hasOwn(IMAGE_MAKERS, key)
export const imageMakerLabel = key => (isImageMaker(key) ? IMAGE_MAKERS[key].label : 'An image maker')

/** A model name as typed on the Platform page: letters, digits, dots, dashes, colons and slashes; else empty. */
export function cleanModel(model) {
  const m = String(model ?? '').trim()
  return m && m.length <= MODEL_MAX && /^[A-Za-z0-9._:/-]+$/.test(m) ? m : ''
}

/**
 * Which maker to use from the keys a group has switched on (`keys`: [{
 * provider, is_default }]): the one asked for when the group has it, else
 * its default, else the first in IMAGE_MAKER_KEYS' order. null when it has
 * none, or none of the one asked for (`{ missing: asked }`).
 */
export function pickMaker(keys, asked = null) {
  const on = (Array.isArray(keys) ? keys : []).filter(k => isImageMaker(k?.provider))
  if (!on.length) return null
  if (asked) {
    const hit = on.find(k => k.provider === asked)
    return hit ? hit.provider : { missing: asked }
  }
  const def = on.find(k => k.is_default)
  if (def) return def.provider
  return IMAGE_MAKER_KEYS.find(p => on.some(k => k.provider === p)) || null
}

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }

/**
 * A made picture's file name in the Media library: the name asked for, else
 * the first words of the instructions, in small letters joined by dashes,
 * with the picture's own extension ("red-velvet-macarons-on-a-plate.png").
 */
export function pictureFileName(name, prompt, mimetype) {
  const words = s => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean)
  let parts = words(name)
  if (!parts.length) {
    // The instructions' first words, up to about 40 characters.
    const all = words(prompt)
    parts = []
    for (const w of all) {
      if (parts.length && (parts.join('-') + '-' + w).length > 40) break
      parts.push(w)
    }
  }
  let stem = parts.join('-').slice(0, 60).replace(/-+$/, '')
  if (!stem) stem = 'picture'
  return stem + '.' + (EXT[mimetype] || 'png')
}

/** The last four characters of a key, shown on the Platform page instead of the key. */
export const keyHint = key => String(key ?? '').trim().slice(-4)
