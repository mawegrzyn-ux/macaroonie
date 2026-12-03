// src/services/printDesignSvc.js
//
// Print designs (migration 190; shared/pos/ticketLayout.js): which design a
// location prints its kitchen tickets, till receipts and kiosk receipts in,
// with that location's words and hidden blocks applied. tillConfig(),
// kioskConfig() and the sequencer's printConfig() carry the result so tills,
// kiosks and the venue hub draw tickets with shared/pos/tickets.js.
// designLayouts() is the one place a design's layout is loaded by id with a
// location's changes: printLayouts() and the kitchen printer boxes' own
// designs (kds_stations settings.design_id, loadKitchenConfig() in
// kitchenSvc.js, 28 Nov 2026) both go through it.
//
// Logos and QR codes (29 Nov 2026): logoBitmap() makes a logo block's dots
// from a Media library picture with sharp (resized to its width at 8 dots a
// mm, greyscale on white, then shared/pos/ticketGraphics.js ditherGrey()),
// and withLogos() does it for a layout being saved, keeping the dots a block
// already had when its picture, width and shading are unchanged (a bitmap a
// browser sends is never kept). designLayouts() adds the company's website
// address (site_url) to a layout with a QR code, for its {site}, and its own
// id (design_id) to one with a logo: a ticket kept in pos_print_jobs names
// the logo instead of carrying its dots, and jobsWithLogos() puts them back
// when a hub or device collects it.

import fs from 'node:fs/promises'
import path from 'node:path'
import { env } from '../config/env.js'
import { httpError } from '../middleware/error.js'
import { normaliseLayout, normaliseVariation, applyVariation, USE_KEYS } from '../../../shared/pos/ticketLayout.js'
import { ditherGrey, validBitmap, mmDots, MAX_DOTS, LOGO_MAX_HIGH, logoDesigns, fillLogos } from '../../../shared/pos/ticketGraphics.js'
import { tenantSite } from './loyaltySvc.js'

// sharp is loaded when a logo is made: a native module that may be missing on
// a small container (routes/media.js does the same).
let sharpLib = null
async function loadSharp() {
  if (sharpLib !== null) return sharpLib
  try {
    const mod = await import('sharp')
    sharpLib = mod.default || mod
  } catch {
    sharpLib = false
  }
  return sharpLib
}

// Pictures a logo can be made from (the Media library's picture types).
export const LOGO_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml'])
const MAX_SOURCE_BYTES = 12 * 1024 * 1024     // the Media library's own limit
const MAX_SOURCE_PIXELS = 40_000_000

/**
 * The file behind a Media library item, as a Buffer: from the uploads folder
 * (local storage), or fetched from its address on S3 (15 s at most). null
 * for a file that is gone, over the Media library's 12 MB, outside the
 * uploads folder or not on our storage. A badly encoded address (%E0%A4%A)
 * or a read that fails part way throws: callers catch it (logoBitmap() does). Exported (30 Nov 2026) for the
 * vouchers' print files, which put pictures in as data (docs/VOUCHERS.md
 * section 8). It reads whatever `item.url` names: pass a media_items row
 * found with the tenant's id, never an address a browser sent.
 */
export async function mediaBytes(item) {
  const url = String(item.url || '')
  if (url.startsWith('/uploads/')) {
    const base = path.resolve(env.UPLOAD_DIR)
    const abs = path.resolve(base, decodeURIComponent(url.slice('/uploads/'.length)))
    if (!abs.startsWith(base + path.sep)) return null
    const stat = await fs.stat(abs).catch(() => null)
    if (!stat?.isFile() || stat.size > MAX_SOURCE_BYTES) return null
    return fs.readFile(abs)
  }
  const s3 = (env.S3_PUBLIC_URL_BASE || '').replace(/\/$/, '')
  if (s3 && url.startsWith(s3 + '/')) {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) }).catch(() => null)
    if (!res?.ok) return null
    const buf = Buffer.from(await res.arrayBuffer())
    return buf.length > MAX_SOURCE_BYTES ? null : buf
  }
  return null
}

/**
 * A logo block's dots from the tenant's Media library picture `media_url`:
 * width_mm wide (8 dots a mm, at most 72 mm), at most LOGO_MAX_HIGH dots
 * tall (a tall picture is made smaller to fit), see-through parts white,
 * black and white by dithering (or a plain cut with dither false).
 * -> { w, h, data }. Throws a 400 for a picture that isn't the tenant's or
 * can't be read, which the designer shows.
 */
export async function logoBitmap(tx, tenantId, { media_url: url, width_mm: widthMm, dither = true }) {
  const [item] = typeof url === 'string' && url
    ? await tx`SELECT id, url, mimetype FROM media_items WHERE tenant_id = ${tenantId} AND url = ${url} LIMIT 1`
    : []
  if (!item) throw httpError(400, 'Pick the logo from your Media library: that picture isn\'t in it')
  if (!LOGO_TYPES.has(item.mimetype)) throw httpError(400, 'That file can\'t be printed as a logo: use a PNG, JPG, WebP, GIF or SVG picture')
  const sharp = await loadSharp()
  if (!sharp) throw httpError(503, 'Logos can\'t be made on this server just now (the picture tools are missing)')
  const bytes = await mediaBytes(item).catch(() => null)
  if (!bytes) throw httpError(400, 'The logo\'s picture couldn\'t be read: pick it again from the Media library')
  const want = Math.max(8, Math.min(MAX_DOTS, mmDots(widthMm)))
  let out
  try {
    // An SVG is drawn big enough before it is made smaller (it has no pixels of its own).
    const opts = { limitInputPixels: MAX_SOURCE_PIXELS, ...(item.mimetype === 'image/svg+xml' ? { density: 300 } : {}) }
    out = await sharp(bytes, opts)
      .flatten({ background: '#ffffff' })
      .resize({ width: want, height: LOGO_MAX_HIGH, fit: 'inside' })
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true })
  } catch {
    throw httpError(400, 'That picture couldn\'t be read: the file may be damaged, or too big (over 40 million pixels). Try another one')
  }
  const { width, height, channels } = out.info
  const grey = channels === 1 ? out.data : Uint8Array.from({ length: width * height }, (_, i) => out.data[i * channels])
  const bitmap = ditherGrey(grey, width, height, { dither: dither !== false })
  if (!validBitmap(bitmap)) throw httpError(400, 'That picture couldn\'t be made into a logo')
  return bitmap
}

const logoKey = o => JSON.stringify([o?.media_url || null, o?.width_mm || null, o?.dither !== false])

/**
 * A layout (tidied: normaliseLayout()) as it is saved: each logo block's dots
 * made from its picture (logoBitmap()), or kept from `before` (the design as
 * stored) when a logo there has the same picture, width and shading. A logo
 * with no picture has no dots.
 */
export async function withLogos(tx, tenantId, layout, before = null) {
  if (!(layout.blocks || []).some(b => b.type === 'logo')) return layout
  const kept = new Map((before?.blocks || []).filter(b => b.type === 'logo' && validBitmap(b.opts?.bitmap)).map(b => [logoKey(b.opts), b.opts.bitmap]))
  const blocks = []
  for (const b of layout.blocks) {
    if (b.type !== 'logo') { blocks.push(b); continue }
    const o = b.opts || {}
    if (!o.media_url) { blocks.push({ ...b, opts: { ...o, bitmap: null } }); continue }
    let bitmap = kept.get(logoKey(o))
    if (!bitmap) {
      bitmap = await logoBitmap(tx, tenantId, o)
      kept.set(logoKey(o), bitmap)
    }
    blocks.push({ ...b, opts: { ...o, bitmap } })
  }
  return { ...layout, blocks }
}

export function designView(row) {
  return {
    id: row.id, kind: row.kind, name: row.name,
    layout: normaliseLayout(row.kind, row.layout),
    created_at: row.created_at, created_by: row.created_by ?? null,
    updated_at: row.updated_at, updated_by: row.updated_by ?? null,
  }
}

/** Design ids per use: { company: { use: id }, venues: { venueId: { use: id } } }. */
export async function loadUses(tx, tenantId, venueId = null) {
  const rows = venueId
    ? await tx`SELECT venue_id, use, design_id FROM print_design_uses WHERE tenant_id = ${tenantId} AND (venue_id IS NULL OR venue_id = ${venueId})`
    : await tx`SELECT venue_id, use, design_id FROM print_design_uses WHERE tenant_id = ${tenantId}`
  const out = { company: {}, venues: {} }
  for (const r of rows) {
    if (!r.venue_id) out.company[r.use] = r.design_id
    else (out.venues[r.venue_id] ||= {})[r.use] = r.design_id
  }
  return out
}

/** The design id each use prints in at a location (venue, else company; kiosk receipts fall back to receipts). */
export function resolveUses(uses, venueId) {
  const own = uses.venues?.[venueId] || {}
  const pick = use => own[use] || uses.company?.[use] || null
  const ids = Object.fromEntries(USE_KEYS.map(u => [u, pick(u)]))
  ids.kiosk_receipt ||= ids.receipt
  return ids
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Designs by id as location `venueId` prints them: { [id]: layout }, each
 * tidied (normaliseLayout()) with the location's words and hidden blocks
 * applied. Only the tenant's designs, of `kind` when given: an id that isn't
 * one (another company's, a receipt design asked for as kitchen, deleted) is
 * left out, so the caller falls back.
 */
export async function designLayouts(tx, tenantId, venueId, ids, { kind = null } = {}) {
  const want = [...new Set((ids || []).filter(id => typeof id === 'string' && UUID_RE.test(id)))]
  if (!want.length) return {}
  const [designs, variations] = await Promise.all([
    kind
      ? tx`SELECT id, kind, layout FROM print_designs WHERE tenant_id = ${tenantId} AND id = ANY(${want}) AND kind = ${kind}`
      : tx`SELECT id, kind, layout FROM print_designs WHERE tenant_id = ${tenantId} AND id = ANY(${want})`,
    tx`SELECT design_id, texts, hidden FROM print_design_variations WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND design_id = ANY(${want})`,
  ])
  const out = {}
  for (const d of designs) {
    const layout = normaliseLayout(d.kind, d.layout)
    const v = variations.find(x => x.design_id === d.id)
    out[d.id] = applyVariation(layout, v ? normaliseVariation(layout, v) : null)
  }
  // A QR code's {site}: the company's website, where tills, kiosks and the hub print.
  const withQr = Object.keys(out).filter(id => out[id].blocks.some(b => b.type === 'qr'))
  if (withQr.length) {
    const site = await siteUrl(tx, tenantId)
    for (const id of withQr) out[id] = { ...out[id], site_url: site }
  }
  // A logo names its design on the ticket (receipt()), so a kept ticket needs no dots (jobsWithLogos()).
  for (const id of Object.keys(out)) if (out[id].blocks.some(b => b.type === 'logo')) out[id] = { ...out[id], design_id: id }
  return out
}

/**
 * Print jobs of venue `venueId` as a hub or device there collects them: each
 * kept logo put back from its design (pos_print_jobs keeps only which design
 * and block, shared/pos/ticketGraphics.js storedOps()), the design as the
 * venue prints it now (designLayouts(): its own hidden blocks left out), with
 * the logo's dots, alignment and shading together (fillLogos()). Only the
 * tenant's own receipt designs are read.
 */
export async function jobsWithLogos(tx, tenantId, venueId, jobs) {
  const want = [...new Set(jobs.flatMap(j => logoDesigns(j.ops)))]
  if (!want.length) return jobs
  const layouts = await designLayouts(tx, tenantId, venueId, want, { kind: 'receipt' })
  return jobs.map(j => ({ ...j, ops: fillLogos(j.ops, layouts) }))
}

/** The company's website address (its own domain once checked, else its macaroonie address), or null. */
export async function siteUrl(tx, tenantId) {
  return (await tenantSite(tx, tenantId))?.origin || null
}

/**
 * The layouts a location prints: { kitchen, receipt, kiosk_receipt }, each a
 * layout with the location's words and hidden blocks applied, or null for
 * the built-in one.
 */
export async function printLayouts(tx, tenantId, venueId) {
  const ids = resolveUses(await loadUses(tx, tenantId, venueId), venueId)
  const layouts = await designLayouts(tx, tenantId, venueId, Object.values(ids))
  return Object.fromEntries(USE_KEYS.map(u => [u, (ids[u] && layouts[ids[u]]) || null]))
}
