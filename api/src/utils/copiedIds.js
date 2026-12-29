// The ids of rows copied into a practice group or a practice copy
// (services/practiceCopy.js): worked out from the real row's, so copying again
// finds the same rows and nobody keeps a list of what became what.

import crypto from 'node:crypto'

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi

/** The id a row of the real group has in `to` (a practice group or a practice location). Version 5, which nothing else here makes. */
export function copiedId(to, id) {
  const h = crypto.createHash('sha256').update(to + ' ' + String(id).toLowerCase()).digest('hex')
  return [h.slice(0, 8), h.slice(8, 12), '5' + h.slice(13, 16), '8' + h.slice(17, 20), h.slice(20, 32)].join('-')
}

/** Every id anywhere in a value through `idOf`, keys too. */
export function withIds(v, idOf) {
  if (typeof v === 'string') return v.includes('/') ? v : v.replace(UUID, idOf)
  if (Array.isArray(v)) return v.map(x => withIds(x, idOf))
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [withIds(k, idOf), withIds(x, idOf)]))
  return v
}
