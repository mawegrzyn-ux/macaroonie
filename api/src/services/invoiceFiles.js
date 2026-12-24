// src/services/invoiceFiles.js
//
// The photos and PDFs of suppliers' invoices and credit notes
// (inventory.invoice-files, migration 411). They carry a supplier's prices, so
// they are private: kept in services/privateStore.js (area 'invoices'), with no
// address of their own, and handed out only by GET /purchasing/invoices/:id/files/:n
// to people who see purchasing prices. A purchase_invoices row's files hold
// { name, key, media_type, bytes }; the key never leaves the API.
//
//   keepInvoiceFiles(files)          stores what was read -> the row's files
//   dropInvoiceFiles(files)          and takes them away again
//   sweepInvoiceFiles(log, { now, tenantId })   the daily tidy-up (jobs/invoice-files.js): readings nobody
//       used in KEEP_DAYS go with their files, files no row points at go, and files from
//       before migration 411, which had a public address, are moved in here

import { env } from '../config/env.js'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { withSystem } from '../config/db.js'
import { getStorage } from './storageSvc.js'
import { keysOf, newKey, putBuffer, remove } from './privateStore.js'

const AREA = 'invoices'
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'application/pdf': 'pdf' }
// Longer than a delivery without an order can be booked in late (31 days), so nothing still wanted goes.
export const KEEP_DAYS = 45
const ORPHAN_HOURS = 24

export async function keepInvoiceFiles(files) {
  const kept = []
  try {
    for (const f of files) {
      const key = newKey(AREA, EXT[f.media_type] || 'pdf')
      await putBuffer(key, f.buffer)
      kept.push({ name: f.name, key, media_type: f.media_type, bytes: f.buffer.length })
    }
  } catch (err) {
    await dropInvoiceFiles(kept)
    throw err
  }
  return kept
}

export async function dropInvoiceFiles(files) {
  for (const f of files || []) if (f?.key) await remove(f.key).catch(() => {})
}

/** A file kept at a public address (before migration 411): its bytes, or null when it can't be had. */
async function publicBytes(url) {
  if (String(url).startsWith('/uploads/')) {
    const base = path.resolve(env.UPLOAD_DIR)
    const full = path.resolve(base, String(url).slice('/uploads/'.length))
    return full.startsWith(base + path.sep) ? fsp.readFile(full).catch(() => null) : null
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) }).catch(() => null)
  return res?.ok ? Buffer.from(await res.arrayBuffer()) : null
}

export async function sweepInvoiceFiles(log = null, { now = new Date(), tenantId = null } = {}) {
  const out = { removed: 0, moved: 0, orphans: 0 }
  // Every group's, on purpose: a platform job.
  const old = await withSystem(tx => tx`
    DELETE FROM purchase_invoices
     WHERE applied_at IS NULL AND read_at < ${new Date(now.getTime() - KEEP_DAYS * 86400000)} AND (${tenantId}::uuid IS NULL OR tenant_id = ${tenantId}::uuid)
    RETURNING files`)
  for (const r of old) {
    await dropInvoiceFiles(r.files)
    for (const f of r.files || []) if (f?.url) await getStorage().delete(f.url).catch(() => {})
  }
  out.removed = old.length

  const open = await withSystem(tx => tx`
    SELECT id, files FROM purchase_invoices
     WHERE files @> '[{}]'::jsonb AND EXISTS (SELECT 1 FROM jsonb_array_elements(files) f WHERE f ? 'url') AND (${tenantId}::uuid IS NULL OR tenant_id = ${tenantId}::uuid)
     ORDER BY read_at LIMIT 200`)
  for (const r of open) {
    const next = []
    for (const f of r.files) {
      const buffer = f.url ? await publicBytes(f.url) : null
      next.push(buffer ? (await keepInvoiceFiles([{ name: f.name, media_type: f.media_type, buffer }]))[0] : f)
    }
    if (!next.some((f, i) => f !== r.files[i])) continue
    const [mine] = await withSystem(tx => tx`UPDATE purchase_invoices SET files = ${tx.json(next)} WHERE id = ${r.id} AND files = ${tx.json(r.files)} RETURNING id`)
    // Another process moved it meanwhile: its copies stand.
    if (!mine) { await dropInvoiceFiles(next.filter((f, i) => f !== r.files[i])); continue }
    for (const [i, f] of r.files.entries()) if (f.url && next[i] !== f) { await getStorage().delete(f.url).catch(() => {}); out.moved++ }
  }

  // Files whose row is gone (a reading that failed to save, a group deleted).
  const loose = (await keysOf(AREA)).filter(k => now - k.modified > ORPHAN_HOURS * 3600000)
  if (loose.length) {
    const used = new Set((await withSystem(tx => tx`SELECT f->>'key' AS key FROM purchase_invoices, jsonb_array_elements(files) f WHERE f ? 'key'`)).map(r => r.key))
    for (const k of loose) if (!used.has(k.key)) { await remove(k.key).catch(() => {}); out.orphans++ }
  }
  if (out.removed || out.moved || out.orphans) log?.info?.(out, 'Supplier invoice files tidied')
  return out
}
