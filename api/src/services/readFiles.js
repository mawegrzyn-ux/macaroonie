// src/services/readFiles.js
//
// The files a Pepper reader is sent (receipts, card statements, invoices):
// photos and PDFs as base64 in the request's body, checked by their first
// bytes and their size before anything is asked.
//
//   FileIn            the zod shape of one: { name?, data }
//   checkFiles(list)  -> [{ name, media_type, data, buffer }], or a 422 / 413
//   b64(n)            how long n bytes are as base64, for a route's bodyLimit
//   MAX_IMAGE, MAX_PDF, MAX_TOTAL   in bytes

import { z } from 'zod'
import { httpError } from '../middleware/error.js'
import { detectFile } from '../ai/attachments.js'

export const MAX_IMAGE = 5 * 1024 * 1024
export const MAX_PDF = 10 * 1024 * 1024
export const MAX_TOTAL = 20 * 1024 * 1024
export const b64 = n => Math.ceil(n / 3) * 4 + 4

export const FileIn = z.object({
  name: z.string().max(200).optional(),
  data: z.string().min(8).max(b64(MAX_PDF)).regex(/^[A-Za-z0-9+/]+={0,2}$/, 'A file didn\'t arrive whole'),
})

/** Checked files: [{ name, media_type, data, buffer }] (photos and PDFs only). */
export function checkFiles(list) {
  let total = 0
  const out = list.map((f, i) => {
    const buffer = Buffer.from(f.data, 'base64')
    const label = f.name || 'File ' + (i + 1)
    let kind = null
    try { kind = detectFile(buffer, f.name || '') } catch { kind = null }
    if (!kind || (kind.kind !== 'image' && kind.kind !== 'pdf')) throw httpError(422, label + ' isn\'t a photo or a PDF: use JPEG, PNG, WebP, GIF or PDF.')
    if (buffer.length > (kind.kind === 'pdf' ? MAX_PDF : MAX_IMAGE)) {
      throw httpError(413, label + ' is too big: photos up to 5 MB, PDFs up to 10 MB.')
    }
    total += buffer.length
    return { name: String(f.name || '').slice(0, 200) || null, media_type: kind.media_type, data: f.data, buffer }
  })
  if (total > MAX_TOTAL) throw httpError(413, 'Those files are too big together: up to 20 MB at a time.')
  return out
}
