// src/services/receiptPictures.js
//
// A small picture of each petty cash receipt, for lists: a phone's photo is 2
// to 5 MB, so a page of forty of them would be over 100 MB. The whole file
// stays as it was sent (receipt_url); the viewer shows that one.
//
//   receiptPicture(tenantId, buffer, mimetype)  -> its address, '' when there
//       is none to make (a PDF, a file that can't be read), null when it
//       couldn't be kept now: the job tries again. Made as a receipt
//       is attached (routes/cashRecon.js)
//   sweepReceiptPictures(log, { most })  makes the ones still missing
//       (receipts from before migration 426): jobs/receipt-pictures.js
//   receiptForModel(url)  the stored receipt as Pepper reads it:
//       { media_type, data }, or null when it can't be had

import { withSystem } from '../config/db.js'
import { getStorage } from './storageSvc.js'
import { mediaBytes } from './printDesignSvc.js'
import { MAX_PDF } from './readFiles.js'

// sharp is loaded lazily, as in routes/media.js.
let _sharp = null
async function loadSharp() {
  if (_sharp !== null) return _sharp
  try { const mod = await import('sharp'); _sharp = mod.default || mod } catch { _sharp = false }
  return _sharp
}

const WIDE = 360   // pixels: a thumbnail at up to three to a point
const TALL = 480   // of a long till receipt, the top: the shop's name is there
const READ_SIDE = 2400
const PIXELS = 60_000_000

const isPdf = (buffer, mimetype = '') => /pdf/i.test(mimetype) || buffer.subarray(0, 5).toString('latin1') === '%PDF-'

export async function receiptPicture(tenantId, buffer, mimetype) {
  if (isPdf(buffer, mimetype)) return ''
  const sharp = await loadSharp()
  if (!sharp) return null
  let out
  try {
    const { data, info } = await sharp(buffer, { limitInputPixels: PIXELS }).rotate()
      .resize({ width: WIDE, withoutEnlargement: true }).toBuffer({ resolveWithObject: true })
    out = await sharp(data).extract({ left: 0, top: 0, width: info.width, height: Math.min(info.height, TALL) }).webp({ quality: 72 }).toBuffer()
  } catch {
    return ''
  }
  return getStorage().put(tenantId, 'receipts', 'webp', 'image/webp', out).then(f => f.url, () => null)
}

export async function sweepReceiptPictures(log = null, { most = 200 } = {}) {
  const out = { made: 0, none: 0, later: 0 }
  // Every group's, on purpose: a platform job.
  const rows = await withSystem(tx => tx`
    SELECT tenant_id, receipt_url FROM cash_expenses
     WHERE receipt_url IS NOT NULL AND receipt_small_url IS NULL
     GROUP BY tenant_id, receipt_url
     ORDER BY random() LIMIT ${most}`) // in any order, so ones that keep failing never hold up the rest
  for (const r of rows) {
    const buffer = await mediaBytes({ url: r.receipt_url }).catch(() => null)
    // Gone, or too big to read: none to make. Storage that doesn't answer: another time.
    const small = buffer ? await receiptPicture(r.tenant_id, buffer) : (await getStorage().exists(r.receipt_url)) === null ? null : ''
    if (small === null) { out.later++; continue }
    const had = await withSystem(tx => tx`
      UPDATE cash_expenses SET receipt_small_url = ${small}
       WHERE tenant_id = ${r.tenant_id} AND receipt_url = ${r.receipt_url} AND receipt_small_url IS NULL
      RETURNING id`)
    // The receipt was taken off meanwhile: nothing shows this picture.
    if (!had.length && small) await getStorage().delete(small).catch(() => null)
    out[small ? 'made' : 'none']++
  }
  if (rows.length) log?.info?.(out, 'Small pictures of receipts made')
  return out
}

export async function receiptForModel(url) {
  const buffer = await mediaBytes({ url }).catch(() => null)
  if (!buffer?.length) return null
  if (isPdf(buffer)) return buffer.length > MAX_PDF ? null : { media_type: 'application/pdf', data: buffer.toString('base64') }
  const sharp = await loadSharp()
  if (!sharp) return null
  try {
    const out = await sharp(buffer, { limitInputPixels: PIXELS }).rotate()
      .resize({ width: READ_SIDE, height: READ_SIDE, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' }).jpeg({ quality: 85 }).toBuffer()
    return { media_type: 'image/jpeg', data: out.toString('base64') }
  } catch {
    return null
  }
}
