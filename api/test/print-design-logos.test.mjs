// Logos and QR codes on receipt designs (29 Nov 2026): the API makes a logo's
// dots from a Media library picture when the design is saved (sized, capped,
// dithered; a bitmap sent in is never kept), refuses a picture that can't be
// read or isn't the company's, keeps the dots when the logo is unchanged, the
// designer's preview route, the website address a QR code's {site} takes, the
// test print (a print job; an impact printer's without pictures) and the
// printer's impact setting reaching the hub. A ticket kept in pos_print_jobs
// names its logo instead of carrying the dots, which the hub's and a till's
// collection put back (printed again later: the logo as the venue prints the
// design then, its alignment and shading with its dots, nothing once hidden
// there); the Printers list sends no ticket contents. A test print is refused
// for a printer nothing collects tickets for (one plugged into a kiosk, said
// by the design's kind, or a network printer at a venue with no hub).
// mediaBytes(), the Media library file reader the logos use, exported for the
// vouchers' print files (30 Nov 2026): local and S3 storage, and what it refuses.
// shared/pos/ticketGraphics.js has the rules' own tests.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import sharp from 'sharp'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { linkDevice } from './support/devices.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { env } from '../src/config/env.js'
import { mediaBytes } from '../src/services/printDesignSvc.js'
import { validBitmap, bitmapBytes, dotAt } from '../../shared/pos/ticketGraphics.js'
import { ulid } from '../../shared/pos/ids.js'
import { render } from '../../hub/src/escpos.js'

let ids, owner, viewer, other, V, hub, filled
const media = {}

/** One file as multipart/form-data into a tenant's Media library. */
async function upload(sub, tenantId, { name, type, data }) {
  const boundary = '----logo' + Math.random().toString(16).slice(2)
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n`),
    data, Buffer.from(`\r\n--${boundary}--\r\n`),
  ])
  const app = await getApp()
  const res = await app.inject({
    method: 'POST', url: '/api/media/items/upload', payload,
    headers: { authorization: 'Bearer test:' + sub, 'x-tenant-id': tenantId, 'content-type': `multipart/form-data; boundary=${boundary}`, [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET },
  })
  assert.equal(res.statusCode, 201, res.body)
  return res.json()
}

async function device(d, method, url, body) {
  const app = await getApp()
  const res = await app.inject({
    method, url, payload: body ? JSON.stringify(body) : undefined,
    headers: { authorization: `Device ${d.device_id}.${d.secret}`, [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, ...(body ? { 'content-type': 'application/json' } : {}) },
  })
  return { status: res.statusCode, json: res.json() }
}

// A wide logo: a black bar on the left half, a grey half on the right, see-through round it.
const wideLogo = () => sharp({ create: { width: 300, height: 100, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([
    { input: { create: { width: 150, height: 80, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 1 } } }, left: 0, top: 10 },
    { input: { create: { width: 150, height: 80, channels: 4, background: { r: 128, g: 128, b: 128, alpha: 1 } } }, left: 150, top: 10 },
  ]).png().toBuffer()

const logoBlock = (url, opts = {}) => ({ id: 'logo', type: 'logo', opts: { media_url: url, width_mm: 40, align: 'center', dither: true, ...opts } })
const receiptLayout = (...blocks) => ({ blocks: [...blocks, { id: 'i', type: 'items', opts: {} }, { id: 't', type: 'totals', opts: {} }] })
const darkShare = (bm, x0, x1) => {
  const b = bitmapBytes(bm)
  let dark = 0, all = 0
  for (let y = Math.floor(bm.h * 0.3); y < Math.floor(bm.h * 0.7); y++) for (let x = x0; x < x1; x++) { all++; if (dotAt(b, bm.w, x, y)) dark++ }
  return dark / all
}

before(async () => {
  ids = await resetAndSeed()
  filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  viewer = as(A.viewer, ids.a)
  other = as(B.owner, ids.b)
  V = filled.ids.venue
  hub = await linkDevice(owner, V, { kind: 'hub', name: 'Logo hub' })
  media.wide = await upload(A.owner, ids.a, { name: 'logo.png', type: 'image/png', data: await wideLogo() })
  media.huge = await upload(A.owner, ids.a, { name: 'huge.png', type: 'image/png', data: await sharp({ create: { width: 2000, height: 2000, channels: 3, background: '#000' } }).png().toBuffer() })
  media.svg = await upload(A.owner, ids.a, { name: 'mark.svg', type: 'image/svg+xml', data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="20" height="20" fill="#000"/></svg>') })
  // A file that says it is a PNG and isn't one (the Media library takes it).
  media.broken = await upload(A.owner, ids.a, { name: 'broken.png', type: 'image/png', data: Buffer.from('this is not a picture at all, only words in a file') })
  media.other = await upload(B.owner, ids.b, { name: 'theirs.png', type: 'image/png', data: await wideLogo() })
})
after(closeApp)

test('a saved logo is made into dots: its width at 8 dots a mm, its shape, shading as dots; a bitmap sent in is not kept', async () => {
  const fake = { w: 8, h: 1, data: '/w==' }
  const d = await ok(owner.post('/api/pos/print-designs', { kind: 'receipt', name: 'With logo', layout: receiptLayout(logoBlock(media.wide.url, { bitmap: fake })) }))
  const bm = d.layout.blocks[0].opts.bitmap
  assert.ok(validBitmap(bm), 'a whole bitmap')
  assert.equal(bm.w, 320, '40 mm')
  assert.equal(bm.h, 107, 'the picture\'s shape (300 x 100)')
  assert.notDeepEqual(bm, fake)
  // The black bar is black, the grey half about half dots, the see-through edge white.
  assert.ok(darkShare(bm, 10, 150) > 0.97)
  const grey = darkShare(bm, 170, 310)
  assert.ok(grey > 0.3 && grey < 0.7, 'grey dithered: ' + grey)
  assert.equal(dotAt(bitmapBytes(bm), bm.w, 5, 1), false)
  // Saved as made: the design reads back the same.
  assert.deepEqual((await ok(owner.get('/api/pos/print-designs/' + d.id))).layout.blocks[0].opts.bitmap, bm)
  // Without shading as dots, grey is cut at half: all one or the other.
  const sharpLook = await ok(owner.put('/api/pos/print-designs/' + d.id, { name: 'With logo', layout: receiptLayout(logoBlock(media.wide.url, { dither: false })) }))
  const cut = darkShare(sharpLook.layout.blocks[0].opts.bitmap, 170, 310)
  assert.ok(cut === 0 || cut === 1, 'no dots in the grey: ' + cut)
  // The preview route makes the very same dots.
  const preview = await ok(owner.post('/api/pos/print-designs/logo', { media_url: media.wide.url, width_mm: 40, dither: false }))
  assert.deepEqual(preview.bitmap, sharpLook.layout.blocks[0].opts.bitmap)
})

test('a big picture is made smaller: at most 72 mm wide and 400 dots tall, so the bytes stay small', async () => {
  const d = await ok(owner.post('/api/pos/print-designs', { kind: 'receipt', name: 'Huge', layout: receiptLayout(logoBlock(media.huge.url, { width_mm: 72 })) }))
  const bm = d.layout.blocks[0].opts.bitmap
  assert.equal(bm.h, 400)
  assert.equal(bm.w, 400, 'a square stays square inside 576 x 400')
  assert.ok(bitmapBytes(bm).length <= 72 * 400)
  assert.ok(darkShare(bm, 0, 400) > 0.99)
  // An SVG is drawn (it has no pixels of its own) at the width asked.
  const s = await ok(owner.post('/api/pos/print-designs', { kind: 'receipt', name: 'Svg', layout: receiptLayout(logoBlock(media.svg.url, { width_mm: 20 })) }))
  assert.equal(s.layout.blocks[0].opts.bitmap.w, 160)
  assert.equal(s.layout.blocks[0].opts.bitmap.h, 80)
  // The preview takes only the widths offered; a saved design tidies any other to 40 mm.
  assert.equal((await owner.post('/api/pos/print-designs/logo', { media_url: media.wide.url, width_mm: 33 })).status, 400)
  const odd = await ok(owner.post('/api/pos/print-designs', { kind: 'receipt', name: 'Odd width', layout: receiptLayout(logoBlock(media.wide.url, { width_mm: 33 })) }))
  assert.equal(odd.layout.blocks[0].opts.bitmap.w, 320)
})

test('a picture that can\'t be read, isn\'t a picture or isn\'t the company\'s is refused with a 400 saying why', async () => {
  const broken = await owner.post('/api/pos/print-designs', { kind: 'receipt', name: 'Broken', layout: receiptLayout(logoBlock(media.broken.url)) })
  assert.equal(broken.status, 400)
  assert.match(broken.json.error, /couldn't be read/)
  const theirs = await owner.post('/api/pos/print-designs', { kind: 'receipt', name: 'Theirs', layout: receiptLayout(logoBlock(media.other.url)) })
  assert.equal(theirs.status, 400)
  assert.match(theirs.json.error, /Media library/)
  assert.equal((await owner.post('/api/pos/print-designs/logo', { media_url: media.other.url, width_mm: 40 })).status, 400, 'nor in the preview')
  assert.equal((await owner.post('/api/pos/print-designs/logo', { media_url: '/uploads/nowhere/media/x.png', width_mm: 40 })).status, 400)
  // B can't make a logo of A's picture either.
  assert.equal((await other.post('/api/pos/print-designs/logo', { media_url: media.wide.url, width_mm: 40 })).status, 400)
  // A design that failed was not saved.
  const names = (await ok(owner.get('/api/pos/print-designs'))).designs.map(x => x.name)
  assert.ok(!names.includes('Broken') && !names.includes('Theirs'))
  // A viewer can't make logos.
  assert.equal((await viewer.post('/api/pos/print-designs/logo', { media_url: media.wide.url, width_mm: 40 })).status, 403)
  // A logo with no picture prints nothing and needs no file.
  const empty = await ok(owner.post('/api/pos/print-designs', { kind: 'receipt', name: 'No picture yet', layout: receiptLayout(logoBlock(null)) }))
  assert.equal(empty.layout.blocks[0].opts.bitmap, null)
})

test('an unchanged logo keeps its dots (its file can even be gone); a new width makes new ones', async () => {
  const pic = await upload(A.owner, ids.a, { name: 'keep.png', type: 'image/png', data: await wideLogo() })
  const d = await ok(owner.post('/api/pos/print-designs', { kind: 'receipt', name: 'Keep', layout: receiptLayout(logoBlock(pic.url)) }))
  const first = d.layout.blocks[0].opts.bitmap
  await fs.rm(path.join(env.UPLOAD_DIR, pic.url.slice('/uploads/'.length)))
  const again = await ok(owner.put('/api/pos/print-designs/' + d.id, { name: 'Keep 2', layout: { blocks: [{ id: 'x', type: 'text', opts: { text: 'Hi' } }, ...d.layout.blocks] } }))
  assert.deepEqual(again.layout.blocks[1].opts.bitmap, first)
  const wider = await owner.put('/api/pos/print-designs/' + d.id, { name: 'Keep 3', layout: receiptLayout(logoBlock(pic.url, { width_mm: 60 })) })
  assert.equal(wider.status, 400, 'a new width needs the picture, which is gone')
  assert.match(wider.json.error, /couldn't be read/)
})

test('mediaBytes() gives a Media library picture\'s file as stored (from the uploads folder or the S3 address), and nothing for a file gone, too big, outside the uploads folder or on no storage of ours', async () => {
  // The vouchers' print files put pictures in as data through this export (docs/VOUCHERS.md section 8).
  const data = await wideLogo()
  const pic = await upload(A.owner, ids.a, { name: 'voucher-art.png', type: 'image/png', data })
  const [item] = await sql`SELECT url, mimetype FROM media_items WHERE tenant_id = ${ids.a} AND url = ${pic.url}`
  assert.ok((await mediaBytes(item)).equals(data), 'the bytes uploaded')
  const base = path.resolve(env.UPLOAD_DIR)
  const own = '/uploads/' + ids.a + '/media/'
  assert.equal(await mediaBytes({ url: own + 'gone.png' }), null, 'a file that is gone')
  assert.equal(await mediaBytes({ url: '/uploads/' + ids.a + '/media' }), null, 'a folder')
  const big = path.join(base, ids.a, 'media', 'too-big.png')
  await fs.writeFile(big, Buffer.alloc(12 * 1024 * 1024 + 1))
  try {
    assert.equal(await mediaBytes({ url: own + 'too-big.png' }), null, 'over the Media library\'s 12 MB')
  } finally { await fs.rm(big, { force: true }) }
  // A file outside the uploads folder, even one beside it whose folder's name starts the same, typed plainly or as %2e.
  const beside = base + '-beside'
  await fs.mkdir(beside, { recursive: true })
  await fs.writeFile(path.join(beside, 'secret.png'), data)
  try {
    assert.equal(await mediaBytes({ url: '/uploads/../' + path.basename(beside) + '/secret.png' }), null)
    assert.equal(await mediaBytes({ url: '/uploads/%2e%2e/' + path.basename(beside) + '/secret.png' }), null)
  } finally { await fs.rm(beside, { recursive: true, force: true }) }
  // A badly encoded address throws, which callers catch (logoBitmap() makes it a 400).
  await assert.rejects(mediaBytes({ url: '/uploads/%E0%A4%A' }), URIError)
  // An address on no storage of ours is never fetched.
  for (const url of ['https://example.com/voucher.png', 'data:image/png;base64,AAAA', '', undefined]) {
    assert.equal(await mediaBytes({ url }), null, String(url))
  }
  // With S3 storage: the file at the bucket's public address (set with or without its last slash).
  const server = http.createServer((req, res) => {
    if (req.url === '/' + ids.a + '/media/card.png') { res.writeHead(200, { 'content-type': 'image/png' }); return res.end(data) }
    if (req.url === '/huge.png') { res.writeHead(200, { 'content-type': 'image/png' }); return res.end(Buffer.alloc(12 * 1024 * 1024 + 1)) }
    res.writeHead(404); res.end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const bucket = `http://127.0.0.1:${server.address().port}`
  const was = env.S3_PUBLIC_URL_BASE
  try {
    for (const setting of [bucket, bucket + '/']) {
      env.S3_PUBLIC_URL_BASE = setting
      assert.ok((await mediaBytes({ url: bucket + '/' + ids.a + '/media/card.png' })).equals(data), setting)
      assert.equal(await mediaBytes({ url: bucket + '/missing.png' }), null, 'not found')
      assert.equal(await mediaBytes({ url: bucket + '/huge.png' }), null, 'over 12 MB')
      // The same server named another way isn't the bucket's address.
      assert.equal(await mediaBytes({ url: bucket.replace('127.0.0.1', 'localhost') + '/' + ids.a + '/media/card.png' }), null)
    }
  } finally {
    env.S3_PUBLIC_URL_BASE = was
    await new Promise(resolve => server.close(resolve))
  }
})

test('tills, kiosks and the hub get the logo\'s dots and the website address; the test print queues a job, without pictures on an impact printer', async () => {
  await sql`UPDATE tenant_site SET subdomain_slug = 'logoqr-a', custom_domain = NULL WHERE tenant_id = ${ids.a}`
  const d = await ok(owner.post('/api/pos/print-designs', { kind: 'receipt', name: 'Logo and QR', layout: receiptLayout(
    logoBlock(media.wide.url, { width_mm: 30 }),
    { id: 'q', type: 'qr', opts: { text: '{site}/visit?loc={venue_name}&r={check_no}', width_mm: 30, ecc: 'M' } },
  ) }))
  const view = await ok(owner.get('/api/pos/print-designs/' + d.id))
  assert.match(view.site_url || '', /^https?:\/\/logoqr-a\./)
  await ok(owner.put('/api/pos/print-design-uses', { venue_id: V, use: 'receipt', design_id: d.id }))
  const till = await linkDevice(owner, V, { kind: 'terminal', name: 'Logo till' })
  const cfg = (await device(till, 'GET', '/pos-api/config')).json
  const layout = cfg.print_layouts.receipt
  assert.equal(layout.blocks[0].opts.bitmap.w, 240)
  assert.equal(layout.site_url, view.site_url)

  // A thermal printer and an impact one at the venue.
  const thermal = await ok(owner.post(`/api/pos/venues/${V}/printers`, { name: 'Front receipts', kind: 'receipt', host: '192.168.1.80' }))
  const impact = await ok(owner.post(`/api/pos/venues/${V}/printers`, { name: 'Bar dot matrix', kind: 'receipt', host: '192.168.1.81', impact: true }))
  assert.equal(impact.impact, true)
  assert.equal(thermal.impact, false)
  const job = await ok(owner.post(`/api/pos/print-designs/${d.id}/test-print`, { printer_id: thermal.id }))
  assert.equal(job.status, 'queued')
  const [row] = await sql`SELECT kind, title, ops, printer_id FROM pos_print_jobs WHERE id = ${job.id}`
  assert.equal(row.kind, 'test')
  assert.equal(row.title, 'Test print: Logo and QR')
  assert.equal(row.ops[0].text, '** TEST PRINT **')
  // Kept naming its logo, not its dots (they are put back when it is collected).
  assert.deepEqual(row.ops.find(o => o.t === 'image').logo, { design: d.id, block: 'logo' })
  assert.equal(row.ops.find(o => o.t === 'image').bitmap, null)
  const qr = row.ops.find(o => o.t === 'qr')
  assert.match(qr.text, /^https?:\/\/logoqr-a\.[^/]+\/visit\?loc=[^&]+&r=23$/)
  const plain = await ok(owner.post(`/api/pos/print-designs/${d.id}/test-print`, { printer_id: impact.id, sample: 'kiosk' }))
  const [impactRow] = await sql`SELECT ops FROM pos_print_jobs WHERE id = ${plain.id}`
  assert.ok(!impactRow.ops.some(o => o.t === 'image' || o.t === 'qr'))
  assert.ok(impactRow.ops.some(o => o.t === 'pair' && o.left === 'TOTAL'))
  // The hub collects them, and knows which printer is impact.
  const hubCfg = (await device(hub, 'GET', '/pos-api/config')).json
  assert.equal(hubCfg.printers.find(p => p.id === impact.id).impact, true)
  assert.equal(hubCfg.printers.find(p => p.id === thermal.id).impact, false)
  const claimed = (await device(hub, 'POST', '/pos-api/print-jobs/claim', { limit: 50 })).json
  assert.ok(claimed.some(j => j.id === job.id && j.kind === 'test'))
  assert.equal(claimed.find(j => j.id === job.id).ops.find(o => o.t === 'image').bitmap.w, 240, 'the dots put back')
  // Another company's printer, or design, is not found.
  const theirVenue = (await sql`SELECT id FROM venues WHERE tenant_id = ${ids.b} LIMIT 1`)[0]
  if (theirVenue) {
    const theirs = await ok(other.post(`/api/pos/venues/${theirVenue.id}/printers`, { name: 'Theirs', host: '10.0.0.9' }))
    assert.equal((await owner.post(`/api/pos/print-designs/${d.id}/test-print`, { printer_id: theirs.id })).status, 404)
  }
  assert.equal((await other.post(`/api/pos/print-designs/${d.id}/test-print`, { printer_id: thermal.id })).status, 404)
  assert.equal((await viewer.post(`/api/pos/print-designs/${d.id}/test-print`, { printer_id: thermal.id })).status, 403)
  // A printer switched off can't take a test print.
  await ok(owner.patch(`/api/pos/printers/${thermal.id}`, { name: 'Front receipts', kind: 'receipt', host: '192.168.1.80', is_active: false }))
  const off = await owner.post(`/api/pos/print-designs/${d.id}/test-print`, { printer_id: thermal.id })
  assert.equal(off.status, 422)
  await ok(owner.put('/api/pos/print-design-uses', { venue_id: V, use: 'receipt', design_id: null }))
})

test('a receipt the sequencer prints for an impact printer has no logo or QR code', async () => {
  const d = await ok(owner.post('/api/pos/print-designs', { kind: 'receipt', name: 'Seq', layout: receiptLayout(
    logoBlock(media.wide.url, { width_mm: 20 }),
    { id: 'q', type: 'qr', opts: { text: 'https://a.example/r/{check_no}' } },
  ) }))
  await ok(owner.put('/api/pos/print-design-uses', { venue_id: V, use: 'receipt', design_id: d.id }))
  const dot = await ok(owner.post(`/api/pos/venues/${V}/printers`, { name: 'Seq impact', kind: 'receipt', host: '192.168.1.82', impact: true }))
  const thermal = await ok(owner.post(`/api/pos/venues/${V}/printers`, { name: 'Seq thermal', kind: 'receipt', host: '192.168.1.83' }))
  const { printConfig } = await import('../src/services/posSvc.js')
  const { jobsForEvent } = await import('../../shared/pos/printing.js')
  const { withTenant } = await import('../src/config/db.js')
  const cfg = await withTenant(ids.a, tx => printConfig(tx, ids.a, V))
  assert.equal(cfg.printers[dot.id].impact, true)
  const check = { id: 'chk1', status: 'open', number: 9, lines: [{ id: 'l1', name: 'Tea', qty: 1, unit_price: 250 }], payments: [] }
  const make = printer => jobsForEvent({ type: 'bill.printed', check_id: 'chk1', payload: { printer_id: printer }, device_id: null }, { chk1: check }, { chk1: check }, cfg)[0]
  assert.deepEqual(make(thermal.id).ops.filter(o => o.t === 'image' || o.t === 'qr').map(o => o.t), ['image', 'qr'])
  assert.ok(!make(dot.id).ops.some(o => o.t === 'image' || o.t === 'qr'))
  await ok(owner.put('/api/pos/print-design-uses', { venue_id: V, use: 'receipt', design_id: null }))
})

test('a kept receipt ticket names its logo, not its dots: small in the table, the dots put back when the hub or a till collects it; the Printers list sends no ticket contents', async () => {
  const d = await ok(owner.post('/api/pos/print-designs', { kind: 'receipt', name: 'Big logo', layout: receiptLayout(logoBlock(media.wide.url, { width_mm: 72 })) }))
  const bm = d.layout.blocks[0].opts.bitmap
  assert.equal(bm.w, 576, 'a 72 mm logo')
  await ok(owner.put('/api/pos/print-design-uses', { venue_id: V, use: 'receipt', design_id: d.id }))
  const printer = await ok(owner.post(`/api/pos/venues/${V}/printers`, { name: 'Logo receipts', kind: 'receipt', host: '192.168.1.84' }))
  // A bill printed on it from a till, through the sequencer.
  const till = await linkDevice(owner, V, { kind: 'terminal', name: 'Logo bill till' })
  const role = await ok(owner.post('/api/pos/roles', { name: 'Logo server', permissions: {} }))
  await ok(owner.put(`/api/pos/venues/${V}/staff/${filled.ids.staff}/pos`, { pos_role_id: role.id, pin: '3719' }))
  const menu = await ok(owner.get('/api/menus/' + filled.ids.menu))
  const dish = { ...menu.sections[0].items[0], section_id: menu.sections[0].id }
  const checkId = ulid()
  const ev = (type, payload) => ({ id: ulid(), type, payload, check_id: checkId, staff_id: filled.ids.staff, client_at: new Date().toISOString() })
  const sent = await device(till, 'POST', '/pos-api/events', { events: [
    ev('check.opened', { mode: 'tab', tab_name: 'Logo', number: 4321 }),
    ev('line.added', { line: { id: ulid(), item_id: dish.id, section_id: dish.section_id, name: dish.name, qty: 1, unit_price: 1000, modifiers: [], vat_rate: 20 } }),
    ev('bill.printed', { printer_id: printer.id }),
  ] })
  assert.equal(sent.status, 200, JSON.stringify(sent.json))
  assert.ok(sent.json.results.every(x => x.ok), JSON.stringify(sent.json.results))
  const [row] = await sql`
    SELECT id, ops, octet_length(ops::text) AS bytes FROM pos_print_jobs
     WHERE tenant_id = ${ids.a} AND check_id = ${checkId} AND kind = 'bill'`
  assert.ok(row, 'the bill\'s job')
  const kept = row.ops.find(o => o.t === 'image')
  assert.deepEqual(kept.logo, { design: d.id, block: 'logo' })
  assert.equal(kept.bitmap, null, 'no dots in the table')
  assert.ok(row.bytes < 4000, 'a ticket\'s size, not a logo\'s: ' + row.bytes + ' bytes')
  // The Printers tab's list (polled every 5 s) has no ticket contents at all.
  const list = await ok(owner.get(`/api/pos/venues/${V}/print-jobs`))
  assert.ok(list.some(j => j.id === row.id))
  assert.ok(list.every(j => !('ops' in j)), 'no ops in the list')
  // A till's waiting tickets (Print here) and the hub's collection have the dots.
  const waiting = (await device(till, 'GET', '/pos-api/print-jobs')).json.find(j => j.id === row.id)
  assert.deepEqual(waiting.ops.find(o => o.t === 'image').bitmap, bm)
  const got = (await device(hub, 'POST', '/pos-api/print-jobs/claim', { limit: 50 })).json.find(j => j.id === row.id)
  assert.deepEqual(got.ops.find(o => o.t === 'image').bitmap, bm)
  // So the hub prints it: a GS v 0 picture 72 bytes (576 dots) a row on a 48-character printer.
  assert.ok(render(got.ops, { cols: 48 }).includes(Buffer.from([0x1d, 0x76, 0x30, 0x00, 72, 0])), 'the logo as raster')
  assert.equal((await device(hub, 'POST', `/pos-api/print-jobs/${row.id}/status`, { status: 'failed', error: 'Paper out' })).status, 200)
  // The logo taken out of the design since: printed again, the ticket goes without it.
  await ok(owner.put('/api/pos/print-designs/' + d.id, { name: 'Big logo', layout: receiptLayout() }))
  await ok(owner.post(`/api/pos/print-jobs/${row.id}/again`, {}))
  const again = (await device(hub, 'POST', '/pos-api/print-jobs/claim', { limit: 50 })).json.find(j => j.id === row.id)
  assert.ok(!validBitmap(again.ops.find(o => o.t === 'image').bitmap), 'no dots to put back')
  assert.ok(!render(again.ops, { cols: 48 }).includes(Buffer.from([0x1d, 0x76, 0x30, 0x00])), 'no picture')
  await device(hub, 'POST', `/pos-api/print-jobs/${row.id}/status`, { status: 'printed' })
  await ok(owner.put('/api/pos/print-design-uses', { venue_id: V, use: 'receipt', design_id: null }))
})

test('a kept ticket printed again takes the logo as the venue prints the design now: moved and without shading, or hidden at that venue', async () => {
  const d = await ok(owner.post('/api/pos/print-designs', { kind: 'receipt', name: 'Moving logo', layout: receiptLayout(logoBlock(media.wide.url, { width_mm: 30 })) }))
  const printer = await ok(owner.post(`/api/pos/venues/${V}/printers`, { name: 'Moving logo receipts', kind: 'receipt', host: '192.168.1.86' }))
  const job = await ok(owner.post(`/api/pos/print-designs/${d.id}/test-print`, { printer_id: printer.id }))
  const collect = async () => (await device(hub, 'POST', '/pos-api/print-jobs/claim', { limit: 50 })).json.find(j => j.id === job.id).ops.find(o => o.t === 'image')
  const failAndAgain = async () => {
    assert.equal((await device(hub, 'POST', `/pos-api/print-jobs/${job.id}/status`, { status: 'failed', error: 'Paper out' })).status, 200)
    await ok(owner.post(`/api/pos/print-jobs/${job.id}/again`, {}))
  }
  const first = await collect()
  assert.equal(first.align, 'center')
  assert.equal(first.dither, true)
  assert.equal(first.bitmap.w, 240)
  await failAndAgain()
  // Since: the logo goes to the left and Shading as dots off (its dots made again).
  const edited = await ok(owner.put('/api/pos/print-designs/' + d.id, { name: 'Moving logo', layout: receiptLayout(logoBlock(media.wide.url, { width_mm: 30, align: 'left', dither: false })) }))
  const newDots = edited.layout.blocks[0].opts.bitmap
  assert.notDeepEqual(newDots, first.bitmap, 'new dots')
  const moved = await collect()
  assert.deepEqual(moved.bitmap, newDots)
  assert.equal(moved.align, 'left', 'printed where the design has it now')
  assert.equal(moved.dither, false)
  // So the hub prints it at the left edge: the picture's first row starts with its own dots, no white ones in front.
  const bytes = render([moved], { cols: 48 })
  const at = bytes.indexOf(Buffer.from([0x1d, 0x76, 0x30, 0x00]))
  assert.ok(at >= 0, 'the logo as raster')
  assert.equal(bytes[at + 4], 30, 'a row as wide as the 240-dot logo, nothing added in front')
  await failAndAgain()
  // The venue's own version of the design hides the logo: printed again there, the ticket goes without it.
  await ok(owner.put(`/api/pos/print-designs/${d.id}/variations/${V}`, { texts: {}, hidden: ['logo'] }))
  const hidden = await collect()
  assert.ok(!validBitmap(hidden.bitmap), 'nothing to put back at that venue')
  assert.equal((await device(hub, 'POST', `/pos-api/print-jobs/${job.id}/status`, { status: 'printed' })).status, 200)
  await ok(owner.put(`/api/pos/print-designs/${d.id}/variations/${V}`, { texts: {}, hidden: [] }))
})

test('a test print is refused, saying why, for a printer nothing collects tickets for: one plugged into a kiosk, or a network printer with no venue hub', async () => {
  const d = await ok(owner.post('/api/pos/print-designs', { kind: 'receipt', name: 'Kiosk receipt test', layout: receiptLayout(
    { id: 'q', type: 'qr', opts: { text: '{receipt_link}', width_mm: 30, ecc: 'M' } },
  ) }))
  const kiosk = await linkDevice(owner, V, { kind: 'kiosk', name: 'Test print kiosk' })
  const onKiosk = await ok(owner.post(`/api/pos/venues/${V}/printers`, { name: 'Kiosk slip printer', kind: 'receipt', connection: 'device', device_id: kiosk.id }))
  const count = async () => (await sql`SELECT count(*)::int AS n FROM pos_print_jobs WHERE tenant_id = ${ids.a}`)[0].n
  const before = await count()
  const refused = await owner.post(`/api/pos/print-designs/${d.id}/test-print`, { printer_id: onKiosk.id, sample: 'kiosk' })
  assert.equal(refused.status, 422)
  assert.match(refused.json.error, /Kiosk slip printer is plugged into a kiosk/)
  assert.match(refused.json.error, /kiosk receipts/, 'a receipt design is seen there by using it for kiosk receipts')
  // A kitchen design never prints there: no order to place.
  const kitchen = await ok(owner.post('/api/pos/print-designs', { kind: 'kitchen', name: 'Kiosk kitchen test' }))
  const kitchenRefused = await owner.post(`/api/pos/print-designs/${kitchen.id}/test-print`, { printer_id: onKiosk.id })
  assert.equal(kitchenRefused.status, 422)
  assert.match(kitchenRefused.json.error, /^Kiosk slip printer is plugged into a kiosk.*never prints/)
  assert.doesNotMatch(kitchenRefused.json.error, /order/)
  // The kiosk itself can't collect tickets (why nothing would print it).
  assert.equal((await device(kiosk, 'POST', '/pos-api/print-jobs/claim', {})).status, 403)
  // A venue with no hub: its network printer's tickets wait for no one.
  const venue = await ok(owner.post('/api/venues', { name: 'No hub venue', slug: 'no-hub-logo', timezone: 'Europe/London' }))
  const lonely = await ok(owner.post(`/api/pos/venues/${venue.id}/printers`, { name: 'Lonely receipts', kind: 'receipt', host: '192.168.1.90' }))
  const noHub = await owner.post(`/api/pos/print-designs/${d.id}/test-print`, { printer_id: lonely.id })
  assert.equal(noHub.status, 422)
  assert.match(noHub.json.error, /venue hub/)
  assert.equal(await count(), before, 'nothing queued')
  // A printer plugged into a till is printed by that till.
  const till = await linkDevice(owner, V, { kind: 'terminal', name: 'Test print till' })
  const onTill = await ok(owner.post(`/api/pos/venues/${V}/printers`, { name: 'Till slip printer', kind: 'receipt', connection: 'device', device_id: till.id }))
  const fine = await ok(owner.post(`/api/pos/print-designs/${d.id}/test-print`, { printer_id: onTill.id }))
  assert.equal(fine.status, 'queued')
  assert.equal(await count(), before + 1)
  assert.deepEqual((await device(till, 'POST', '/pos-api/print-jobs/claim', {})).json.map(j => j.id), [fine.id])
  await device(till, 'POST', `/pos-api/print-jobs/${fine.id}/status`, { status: 'printed' })
})
