// Saving a file from the pages (a chat export, a card's CSV, PNG or SVG, a
// slide deck's .html, any download of the phone pages): the rules, kept apart
// from App.js (no React Native here) so the tests can run them in Node.
//
// A web view can't save a download made in the page (a blob: address): the
// page hands the file to the app instead (MacaroonieOffice.files.save(),
// bridge.js; admin/src/lib/officeApp.jsx saveFile()), and the app writes it
// to its own cache folder and opens the phone's share sheet, where the person
// saves it to their files or Drive, or sends it on (App.js: expo-file-system,
// expo-sharing). Only what passes cleanSave() is written.

import { base64Bytes } from './shareCore.js'

/** The most a saved file may be: a long chat export or a big chart's PNG fits; a whole video doesn't. */
export const SAVE_MAX_BYTES = 20 * 1024 * 1024
/** A file name's most characters, its extension included. */
export const SAVE_NAME_MAX = 120
/** The kinds of file the pages make, and the one used for anything else. */
export const SAVE_TYPES = [
  'text/markdown', 'text/csv', 'text/plain', 'text/html', 'application/json',
  'image/png', 'image/jpeg', 'image/svg+xml', 'image/webp', 'image/gif',
  'application/pdf', 'application/zip',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]
export const OTHER_TYPE = 'application/octet-stream'

export const NOTHING_TO_SAVE = 'There was nothing to save.'
export const TOO_BIG_TO_SAVE = 'That file is too big to save in the app. Open Macaroonie in your browser to download it.'

/** A file name that can't leave the app's folder: no folders, no hidden name, at most SAVE_NAME_MAX. */
export function saveName(name) {
  let n = typeof name === 'string' ? name : ''
  n = n.replace(/[\u0000-\u001f\u007f]/g, '').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim()
  n = n.replace(/^[.\s-]+/, '')
  if (n.length > SAVE_NAME_MAX) {
    const dot = n.lastIndexOf('.')
    const ext = dot > 0 && n.length - dot <= 10 ? n.slice(dot) : ''
    n = n.slice(0, SAVE_NAME_MAX - ext.length).trim() + ext
  }
  return n || 'download'
}

/** The type the share sheet is told: one of SAVE_TYPES without its parameters, else OTHER_TYPE. */
export function saveType(type) {
  const t = typeof type === 'string' ? type.split(';')[0].trim().toLowerCase() : ''
  return SAVE_TYPES.includes(t) ? t : OTHER_TYPE
}

/**
 * What the page sent, checked: { name, type, dataBase64 } -> { name, type, data }.
 * Throws an Error whose message the page shows when there is nothing to save
 * or it is too big.
 */
export function cleanSave(args) {
  const data = typeof args?.dataBase64 === 'string' ? args.dataBase64.replace(/\s+/g, '') : ''
  if (!data) throw new Error(NOTHING_TO_SAVE)
  if (base64Bytes(data) > SAVE_MAX_BYTES) throw new Error(TOO_BIG_TO_SAVE)
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new Error(NOTHING_TO_SAVE)
  return { name: saveName(args.name), type: saveType(args.type), data }
}
