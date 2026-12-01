// Gift voucher print files and printed card batches (gift vouchers step V4,
// migration 328; docs/VOUCHERS.md 8, 10, 13 and 14). One voucher prints on
// A4 or A6 for Gift vouchers Manage: the print page always works, a PDF needs
// the server's browser (422 code no_pdf without one), and each print is kept
// in the voucher's history. A batch makes 1 to 1000 printed cards, each an
// inactive voucher with its own code and number and nothing on it; its list
// and detail never carry a code. Its files (the print shop's PDF in parts of
// 100 with the print notes, A4 sheets of 10 with crop marks, a CSV of the
// codes, every cell quoted and made safe for a spreadsheet) are for an owner
// or admin with Manage, and every download is kept on the batch. A picture
// goes into a PDF once, however many cards show it. Cancelling a batch
// cancels its unsold cards and leaves the sold ones. Another tenant's batch,
// design or voucher is refused. From step D2: a see-through picture (a PNG,
// palette PNG, WebP or GIF with an alpha channel) stays see-through in every
// print file: made the size it prints at as a PNG with its alpha channel,
// never a JPEG, read here pixel by pixel, and drawn at the transparency the
// card gives it.
//
// The browser is a stand-in named by PDF_BROWSER_PATH (as reports-pdf does):
// a script that writes "%PDF-1.4" and then the page it was given, so a test
// reads what the page said. Google Fonts is a stand-in too (globalThis.fetch).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { withTenant } from '../src/config/db.js'
import { forgetPdfBrowser } from '../src/services/pdfBrowser.js'
import { unseal } from '../src/services/vault.js'
import { addHistory } from '../src/services/voucherSvc.js'
import * as voucherPrint from '../src/services/voucherPrint.js'
import { formatCode, qrText, normaliseCode, validVoucherNo, voucherNo } from '../../shared/vouchers.js'

const { fontsAsData, forgetFonts, fontCacheDir, pictureTargets, PRINT_PIXELS } = voucherPrint
const MANAGER = 'a-print-manager'
const hadPath = process.env.PDF_BROWSER_PATH
const realFetch = globalThis.fetch
const FONT_BYTES = Buffer.from('wOF2 stand-in font')
let ids, filled, owner, admin, operator, viewer, manager, bOwner
let money, item, bDesign, bBatch, bVoucher, dir, standIn, fontCalls = 0

/** A reply with its bytes, as someone. */
async function raw(sub, tenantId, url) {
  const app = await getApp()
  const res = await app.inject({
    method: 'GET', url,
    headers: { authorization: 'Bearer test:' + sub, 'x-tenant-id': tenantId, [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET },
  })
  let json = null
  try { json = res.json() } catch { json = null }
  return { status: res.statusCode, headers: res.headers, bytes: res.rawPayload, text: res.body, json }
}
function useBrowser(file) {
  process.env.PDF_BROWSER_PATH = file
  forgetPdfBrowser()
}
/** A stand-in PDF: checked to be one, then the page the browser was given. */
function pageOf(bytes) {
  const text = Buffer.from(bytes).toString('utf8')
  assert.ok(text.startsWith('%PDF-1.4\n'), 'a PDF: ' + text.slice(0, 80))
  return text.slice('%PDF-1.4\n'.length)
}
const count = (text, piece) => text.split(piece).length - 1
/** A page that fetches nothing: no outside address to load, no script. */
function fetchesNothing(html) {
  assert.ok(html.includes('<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; font-src data:">'))
  for (const bad of ['<script', '<link', 'src="http', 'src="/', 'url(http', 'url(/', '@import']) assert.ok(!html.includes(bad), 'nothing fetched: ' + bad)
}

/** One picture into a tenant's Media library (a small PNG unless `data` is given). */
async function upload(sub, tenantId, name, colour = '#a03050', { data = null, type = 'image/png' } = {}) {
  data = data || await sharp({ create: { width: 60, height: 40, channels: 3, background: colour } }).png().toBuffer()
  const boundary = '----print' + Math.random().toString(16).slice(2)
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
  return { row: res.json(), data }
}

const issue = async (extra = {}) => (await ok(owner.post('/api/vouchers/issue', {
  design_id: money.id, amount_pence: 5000, count: 1, paid_by: 'bank_transfer', reference: 'PRINT-1', ...extra,
}), 'issue')).vouchers[0]
const makeBatch = (who, body) => who.post('/api/vouchers/batches', { design_id: money.id, name: 'Shop run', count: 5, ...body })
const cardsOf = batchId => sql`
  SELECT id, voucher_no, status, form, kind, face_value_pence, balance_pence, uses_left, code_hash, code_hint, code_secret, activated_at
    FROM vouchers WHERE tenant_id = ${ids.a} AND batch_id = ${batchId} ORDER BY voucher_no`
const batchOf = id => sql`SELECT * FROM voucher_batches WHERE id = ${id}`.then(r => r[0])

before(async () => {
  ids = await resetAndSeed()
  filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  admin = as(A.admin, ids.a)
  operator = as(A.operator, ids.a)
  viewer = as(A.viewer, ids.a)
  bOwner = as(B.owner, ids.b)
  // Gift vouchers Manage, not an owner or admin.
  const role = await ok(owner.post('/api/access/roles', { key: 'vprint', label: 'Voucher printer', permissions: { vouchers: 'manage' } }), 'role')
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id)
            VALUES (${ids.a}, ${MANAGER + '@test.local'}, 'operator', ${MANAGER}, ${role.id})`
  manager = as(MANAGER, ids.a)
  const designs = await ok(owner.get('/api/vouchers/designs'))
  money = designs.find(d => d.kind === 'money' && d.status === 'on_sale')
  item = designs.find(d => d.kind === 'item' && d.status === 'on_sale')
  assert.ok(money && item, 'the fixtures\' designs')

  // Tenant B: a venue, a site address, vouchers on, a design, a voucher and a batch of its own.
  await ok(bOwner.post('/api/venues', { name: 'Their place', slug: 'their-place-v4', timezone: 'Europe/London', currency: 'GBP' }))
  await ok(bOwner.patch('/api/website/tenant-site', { subdomain_slug: 'bqx-print' }))
  const bs = await ok(bOwner.get('/api/vouchers/settings'))
  await ok(bOwner.put('/api/vouchers/settings', { enabled: true, settings: { ...bs.settings, accounts: false } }))
  bDesign = await ok(bOwner.post('/api/vouchers/designs', { name: 'Theirs', kind: 'money', status: 'on_sale', product: { amounts: [1000] }, layout: {} }))
  bVoucher = (await ok(bOwner.post('/api/vouchers/issue', { design_id: bDesign.id, amount_pence: 1000, count: 1, paid_by: 'cash' }))).vouchers[0]
  bBatch = await ok(bOwner.post('/api/vouchers/batches', { design_id: bDesign.id, name: 'Their run', count: 2 }))

  // The stand-in browser, and Google Fonts answering from here.
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'macaroonie-voucher-pdf-'))
  standIn = path.join(dir, 'prints')
  fs.writeFileSync(standIn, '#!/bin/sh\nout=""; page=""\nfor a in "$@"; do\n  case "$a" in\n    --print-to-pdf=*) out="${a#--print-to-pdf=}" ;;\n    file://*) page="${a#file://}" ;;\n  esac\ndone\n[ -n "$out" ] || exit 2\n{ printf \'%%PDF-1.4\\n\'; cat "$page"; } > "$out"\n', { mode: 0o755 })
  useBrowser(standIn)
  fs.rmSync(fontCacheDir(), { recursive: true, force: true })
  forgetFonts()
  globalThis.fetch = async (url, opts) => {
    const u = String(url)
    if (u.startsWith('https://fonts.googleapis.com/')) {
      fontCalls++
      const css = ['latin-ext', 'latin', 'cyrillic'].map((subset, i) => `/* ${subset} */\n@font-face {\n  font-family: 'Inter';\n  font-style: normal;\n  font-weight: 400;\n  font-display: swap;\n  src: url(https://fonts.gstatic.com/s/inter/v20/f${i}.woff2) format('woff2');\n  unicode-range: U+0000-00FF;\n}\n`).join('')
      return new Response(css, { status: 200, headers: { 'content-type': 'text/css' } })
    }
    if (u.startsWith('https://fonts.gstatic.com/')) return new Response(FONT_BYTES, { status: 200 })
    return realFetch(url, opts)
  }
})
after(async () => {
  globalThis.fetch = realFetch
  if (hadPath === undefined) delete process.env.PDF_BROWSER_PATH
  else process.env.PDF_BROWSER_PATH = hadPath
  forgetPdfBrowser()
  if (dir) fs.rmSync(dir, { recursive: true, force: true })
  // The stand-in's fonts were kept on disk: a later run must fetch real ones.
  fs.rmSync(fontCacheDir(), { recursive: true, force: true })
  forgetFonts()
  await closeApp()
})

test('one voucher prints for Gift vouchers Manage: the print page works without a PDF browser, the PDF says so (422); each print kept in its history', async () => {
  const v = await issue()
  const url = (q = '') => '/api/vouchers/' + v.id + '/print' + q
  for (const sub of [A.operator, A.viewer]) assert.equal((await raw(sub, ids.a, url())).status, 403, sub + ' can\'t print')

  useBrowser(path.join(dir, 'no-such-browser'))
  const none = await raw(MANAGER, ids.a, url('?format=pdf'))
  assert.equal(none.status, 422, none.text)
  assert.equal(none.json.code, 'no_pdf')
  assert.match(none.json.error, /^This server can't make PDFs yet: use Print/)
  const page = await raw(MANAGER, ids.a, url('?paper=a4'))
  assert.equal(page.status, 200, page.text)
  assert.match(page.headers['content-type'], /^text\/html/)
  assert.equal(page.headers['cache-control'], 'no-store, private')
  assert.match(page.headers['content-security-policy'], /default-src 'none'/)
  fetchesNothing(page.text)
  assert.ok(page.text.includes(v.code), 'the code on the voucher')
  assert.equal(count(page.text, 'class="vp-page'), 2, 'the front and the back')
  assert.ok(page.text.includes('@page{size:297mm 210mm;margin:0}'), 'A4 on its side for a card on its side')
  assert.ok(page.text.includes('width:100vw'), 'a browser\'s print: page boxes of the printable area')
  assert.ok(page.text.includes('<line '), 'crop marks round the card')
  assert.ok(page.text.includes('£50'), 'its value')

  useBrowser(standIn)
  const pdf = await raw(MANAGER, ids.a, url('?paper=a6&format=pdf'))
  assert.equal(pdf.status, 200, pdf.text)
  assert.equal(pdf.headers['content-type'], 'application/pdf')
  assert.equal(pdf.headers['content-disposition'], 'attachment; filename="gift-voucher-' + v.voucher_no + '.pdf"')
  const html = pageOf(pdf.bytes)
  fetchesNothing(html)
  assert.ok(html.includes(v.code))
  assert.ok(html.includes('@page{size:148mm 105mm;margin:0}'), 'A6')
  assert.ok(!html.includes('100vw'), 'a server PDF has its pages at their size')
  // The card's font, put in as data from Google Fonts' answer (latin and latin-ext only).
  assert.ok(html.includes('font-family:\'Inter\''), 'the font face')
  assert.ok(html.includes('src:url(data:font/woff2;base64,' + FONT_BYTES.toString('base64') + ')'))
  assert.ok(!html.includes('fonts.gstatic.com'), 'the font\'s address never goes in the page')

  const hist = await ok(owner.get('/api/vouchers/' + v.id + '/history'))
  assert.deepEqual(hist.filter(h => h.kind === 'printed').map(h => [h.note, h.created_by]),
    [['A4, print page', MANAGER + '@test.local'], ['A6, PDF', MANAGER + '@test.local']], 'the two prints; the refused PDF isn\'t one')
  // The office never sees the code anywhere else.
  assert.ok(!JSON.stringify(hist).includes(v.code))
  assert.ok(!JSON.stringify(await ok(owner.get('/api/vouchers/' + v.id))).includes(v.code))
})

test('a voucher that isn\'t sold, or was cancelled, isn\'t printed; a card not sold yet is its batch\'s to print', async () => {
  const v = await issue()
  await ok(admin.post('/api/vouchers/' + v.id + '/cancel', { reason: 'Mistake', confirm: 'CANCEL' }))
  const cancelled = await raw(A.owner, ids.a, '/api/vouchers/' + v.id + '/print')
  assert.equal(cancelled.status, 409)
  assert.equal(cancelled.json.error, 'This voucher was cancelled')
  const [card] = await cardsOf(filled.ids.voucherBatch)
  const unsold = await raw(A.owner, ids.a, '/api/vouchers/' + card.id + '/print')
  assert.equal(unsold.status, 409)
  assert.equal(unsold.json.error, 'This card hasn\'t been sold yet: its batch\'s print files print it')
})

let made
test('a batch makes printed cards for Gift vouchers Manage: inactive, a code and a number each, nothing on them; no code in the list or the detail', async () => {
  assert.equal((await makeBatch(viewer)).status, 403)
  assert.equal((await makeBatch(operator)).status, 403)
  assert.equal((await makeBatch(manager, { count: 0 })).status, 400)
  assert.equal((await makeBatch(manager, { count: 1001 })).status, 400)
  const wrongValue = await makeBatch(manager, { value_pence: 999 })
  assert.equal(wrongValue.status, 422, wrongValue.body)
  assert.equal(wrongValue.json.code, 'value_pence')
  assert.match(wrongValue.json.error, /^Pick £25, £50/)
  const itemValue = await makeBatch(manager, { design_id: item.id, value_pence: 2500 })
  assert.equal(itemValue.status, 422)
  assert.equal(itemValue.json.error, 'An item voucher\'s cards show what they buy: they have no value of their own')
  const before = await ok(owner.get('/api/vouchers/summary'))

  made = await ok(makeBatch(manager, { count: 120 }), 'batch')
  assert.equal(made.count, 120)
  assert.equal(made.value_pence, null)
  assert.equal(made.status, 'made')
  assert.equal(made.made_by, MANAGER + '@test.local')
  assert.deepEqual(made.cards, { unsold: 120, sold: 0, cancelled: 0 })
  assert.equal(made.parts, 2)
  assert.deepEqual(made.files.map(f => [f.part, f.count]), [[1, 100], [2, 20]])
  assert.equal(made.vouchers.length, 120)
  assert.ok(made.has_back)
  const rows = await cardsOf(made.id)
  assert.equal(rows.length, 120)
  const codes = new Set()
  rows.forEach((r, i) => {
    assert.deepEqual([r.status, r.form, r.kind, r.face_value_pence, r.balance_pence, r.uses_left, r.activated_at], ['inactive', 'card', 'money', 0, 0, null, null])
    assert.ok(r.code_secret.startsWith('v1:'), 'the code sealed')
    const code = unseal(r.code_secret)
    assert.ok(normaliseCode(code), 'a real code')
    assert.equal(r.code_hint, code.slice(-4))
    codes.add(code)
    assert.ok(validVoucherNo(r.voucher_no))
    if (i) assert.equal(Number(r.voucher_no.slice(1, 8)), Number(rows[i - 1].voucher_no.slice(1, 8)) + 1, 'numbers run on')
  })
  assert.equal(codes.size, 120)
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM voucher_history WHERE voucher_id = ANY(${rows.map(r => r.id)}::uuid[])`
  assert.equal(n, 0, 'nothing on them yet')
  // Inactive cards owe nothing.
  const after = await ok(owner.get('/api/vouchers/summary'))
  assert.deepEqual(after.outstanding, before.outstanding)
  // The Vouchers list leaves cards not sold yet to Printed cards, unless searched for or asked for.
  assert.ok(!(await ok(owner.get('/api/vouchers?limit=200'))).rows.some(r => r.status === 'inactive'))
  assert.ok((await ok(owner.get('/api/vouchers?status=inactive&limit=200'))).rows.some(r => r.id === rows[0].id))
  assert.deepEqual((await ok(owner.get('/api/vouchers?q=' + rows[0].voucher_no))).rows.map(r => r.id), [rows[0].id])

  // The list and the detail: the last 4, never a code, its hash or its sealed copy.
  const list = await raw(A.operator, ids.a, '/api/vouchers/batches')
  const detail = await raw(A.operator, ids.a, '/api/vouchers/batches/' + made.id)
  assert.equal(list.status, 200)
  assert.equal(detail.status, 200)
  assert.ok(list.json.some(b => b.id === made.id))
  assert.ok(!list.json.some(b => b.id === bBatch.id), 'never another tenant\'s')
  for (const body of [list.text, detail.text]) {
    for (const code of codes) {
      assert.ok(!body.includes(code) && !body.includes(formatCode(code)), 'no code')
    }
    for (const r of rows) assert.ok(!body.includes(r.code_hash) && !body.includes(r.code_secret))
  }
  assert.equal(detail.json.vouchers[0].code_hint, rows[0].code_hint)
  // A card is a voucher with its batch.
  const one = await ok(owner.get('/api/vouchers/' + rows[0].id))
  assert.deepEqual([one.form, one.status, one.batch], ['card', 'inactive', { id: made.id, name: 'Shop run', status: 'made' }])
})

test('batch files are for an owner or admin: the CSV of number, code, QR text and value, every cell quoted and safe for a spreadsheet; every download kept', async () => {
  const fixed = await ok(makeBatch(owner, { name: 'Twenty fives', count: 3, value_pence: 2500 }))
  const url = (q = '') => '/api/vouchers/batches/' + fixed.id + '/print' + q
  for (const sub of [MANAGER, A.operator, A.viewer]) {
    assert.equal((await raw(sub, ids.a, url('?format=csv'))).status, 403, sub + ' can\'t download the codes')
  }
  const csv = await raw(A.admin, ids.a, url('?format=csv'))
  assert.equal(csv.status, 200, csv.text)
  assert.equal(csv.headers['content-type'], 'text/csv; charset=utf-8')
  assert.equal(csv.headers['content-disposition'], 'attachment; filename="Twenty-fives-codes.csv"')
  assert.equal(csv.headers['cache-control'], 'no-store, private')
  assert.ok(csv.text.startsWith('\ufeff'), 'a byte order mark, so a spreadsheet reads the pound sign')
  const lines = csv.text.slice(1).trim().split('\r\n')
  assert.equal(lines[0], '"Number","Code","QR text","Value"')
  const rows = await cardsOf(fixed.id)
  assert.deepEqual(lines.slice(1), rows.map(r => {
    const code = unseal(r.code_secret)
    return ['"' + r.voucher_no + '"', '"' + formatCode(code) + '"', '"' + qrText(code) + '"', '"£25"'].join(',')
  }))
  // What an item card buys, made safe when it starts like a formula.
  const tea = await ok(owner.put('/api/vouchers/designs/' + item.id, {
    name: item.name, kind: item.kind, status: item.status, layout: item.layout,
    product: { ...item.product, item: { ...item.product.item, label: '=HYPERLINK("http://x.test","Tea")' } },
  }), 'item label')
  const teaBatch = await ok(makeBatch(owner, { design_id: tea.id, name: 'Teas', count: 1 }))
  const teaCsv = await raw(A.owner, ids.a, '/api/vouchers/batches/' + teaBatch.id + '/print?format=csv')
  assert.equal(teaCsv.status, 200)
  assert.ok(teaCsv.text.trim().endsWith(',"\'=HYPERLINK(""http://x.test"",""Tea"")"'), teaCsv.text)

  // A PDF without the server's browser: refused, and not kept as a download.
  useBrowser(path.join(dir, 'no-such-browser'))
  const none = await raw(A.owner, ids.a, url('?format=pdf'))
  assert.equal(none.status, 422)
  assert.equal(none.json.code, 'no_pdf')
  assert.match(none.json.error, /download the CSV/)
  useBrowser(standIn)
  assert.equal((await raw(A.owner, ids.a, url('?format=pdf&part=2'))).status, 422, 'a part it hasn\'t got')
  const pdf = await raw(A.owner, ids.a, url('?format=pdf'))
  assert.equal(pdf.status, 200, pdf.text)
  assert.equal(pdf.headers['content-disposition'], 'attachment; filename="Twenty-fives-print-shop-part-1-of-1.pdf"')
  const shop = pageOf(pdf.bytes)
  fetchesNothing(shop)
  // The print notes first, then one face a page at trim plus 3 mm bleed: front, back, card by card.
  assert.equal(count(shop, 'class="vp-page'), 1 + 3 * 2)
  assert.ok(shop.includes('Print notes: not a card. The cards start on page 2.'))
  assert.ok(shop.includes('@page{size:91.6mm 60mm;margin:0}@page vpnotes{size:210mm 297mm;margin:0}'))
  assert.ok(shop.includes(rows[0].voucher_no + ' to ' + rows[2].voucher_no))
  assert.ok(shop.includes('The card has no scratch-off panel.'))
  for (const r of rows) assert.ok(shop.includes(formatCode(unseal(r.code_secret))), 'every card\'s own code')
  assert.equal(count(shop, '£25'), 3, 'the batch\'s value on each front')
  const sheet = await raw(A.admin, ids.a, url('?format=sheet'))
  assert.equal(sheet.status, 200)
  const sheets = pageOf(sheet.bytes)
  assert.equal(count(sheets, 'class="vp-page'), 2, 'one sheet of fronts and its backs')
  assert.ok(sheets.includes('@page{size:210mm 297mm;margin:0}'), 'upright A4')
  assert.equal(count(sheets, '<line '), 18, 'crop marks in line with every cut, on the fronts only')
  assert.ok(sheets.includes('Twenty fives, part 1 of 1 · sheet 1 of 1 · fronts'))

  const b = await batchOf(fixed.id)
  assert.deepEqual(b.downloads.map(d => [d.what, d.part, d.by]), [
    ['csv', null, A.admin + '@test.local'], ['pdf', 1, A.owner + '@test.local'], ['sheet', 1, A.admin + '@test.local'],
  ])
  assert.ok(b.downloads.every(d => !Number.isNaN(Date.parse(d.at))))
  const seen = await ok(operator.get('/api/vouchers/batches/' + fixed.id))
  assert.equal(seen.downloads.length, 3, 'the record shows on the batch')
})

test('a picture goes into a PDF once, however many cards show it, and only from the tenant\'s own library', async () => {
  const pic = await upload(A.owner, ids.a, 'background.png')
  const layout = { ...money.layout, front: { ...money.layout.front, background: { color: '#ffffff', picture: { media_id: pic.row.id, url: pic.row.url }, fit: 'cover' } } }
  const design = await ok(owner.post('/api/vouchers/designs', { name: 'Photo card', kind: 'money', status: 'on_sale', product: { amounts: [3000] }, layout }), 'photo design')
  const batch = await ok(makeBatch(owner, { design_id: design.id, name: 'Photos', count: 4, value_pence: 3000 }))
  const shop = pageOf((await raw(A.owner, ids.a, '/api/vouchers/batches/' + batch.id + '/print?format=pdf')).bytes)
  const data = pic.data.toString('base64')
  assert.equal(count(shop, data), 1, 'the picture\'s data once')
  assert.ok(shop.includes('img[data-vp="0"]{content:url("data:image/png;base64,' + data + '")}'))
  assert.equal(count(shop, ' data-vp="0"'), 4, 'drawn on each front')
  // One voucher printed from a browser draws it from its data as it is.
  const v = (await ok(owner.post('/api/vouchers/issue', { design_id: design.id, amount_pence: 3000, count: 1, paid_by: 'cash' }))).vouchers[0]
  const page = await raw(A.owner, ids.a, '/api/vouchers/' + v.id + '/print')
  assert.equal(count(page.text, 'src="data:image/png;base64,' + data + '"'), 1)
})

/** The pictures a print page holds, decoded: [{ format, width, height, orientation, bytes }]. */
async function picturesIn(html) {
  const out = []
  for (const [, b64] of html.matchAll(/data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=]+)/g)) {
    const bytes = Buffer.from(b64, 'base64')
    const m = await sharp(bytes).metadata()
    out.push({ format: m.format, width: m.width, height: m.height, orientation: m.orientation, bytes: bytes.length })
  }
  return out
}

test('a picture goes in at the size it prints at: a phone photo is made smaller and turned upright, and one over 7 MB still prints', async () => {
  // A phone photo: 4032 x 3024 taken on its side (EXIF orientation 6), over
  // 7 MB (the Media library takes 12 MB). In full on every card, 100 cards
  // took a real browser past pdfBrowser's 30 seconds.
  const photo = await sharp({ create: { width: 4032, height: 3024, channels: 3, background: '#808080', noise: { type: 'gaussian', mean: 128, sigma: 40 } } })
    .jpeg({ quality: 90 }).withMetadata({ orientation: 6 }).toBuffer()
  assert.ok(photo.length > 7 * 1024 * 1024, 'over 7 MB: ' + photo.length)
  const pic = await upload(A.owner, ids.a, 'phone.jpg', null, { data: photo, type: 'image/jpeg' })
  const layout = { ...money.layout, front: { ...money.layout.front, background: { color: '#ffffff', picture: { media_id: pic.row.id, url: pic.row.url }, fit: 'cover' } } }
  const design = await ok(owner.post('/api/vouchers/designs', { name: 'Phone photo', kind: 'money', status: 'on_sale', product: { amounts: [3000] }, layout }), 'phone design')

  // One voucher's print page: printed, not refused for the photo's size.
  const v = (await ok(owner.post('/api/vouchers/issue', { design_id: design.id, amount_pence: 3000, count: 1, paid_by: 'cash' }))).vouchers[0]
  const page = await raw(A.owner, ids.a, '/api/vouchers/' + v.id + '/print')
  assert.equal(page.status, 200, page.text)
  // The card with its 3 mm of bleed is 91.6 mm across: 1082 px at 300 dpi.
  // The photo covers it, upright (portrait, as the phone held it), its turn
  // made in the pixels so nothing reads the tag again.
  const [one, ...more] = await picturesIn(page.text)
  assert.equal(more.length, 0, 'one picture')
  assert.deepEqual([one.format, one.width, one.height], ['jpeg', 1082, 1443])
  assert.ok(!one.orientation || one.orientation === 1, 'no turn left to make: ' + one.orientation)
  assert.ok(one.bytes < photo.length / 5, 'smaller: ' + one.bytes)

  // A batch's print-shop PDF and sheets: the same picture, once each.
  const batch = await ok(makeBatch(owner, { design_id: design.id, name: 'Phones', count: 3, value_pence: 3000 }))
  for (const format of ['pdf', 'sheet']) {
    const res = await raw(A.owner, ids.a, '/api/vouchers/batches/' + batch.id + '/print?format=' + format)
    assert.equal(res.status, 200, res.text)
    const html = pageOf(res.bytes)
    const pics = await picturesIn(html)
    assert.deepEqual(pics.map(p => [p.format, p.width, p.height]), [['jpeg', 1082, 1443]], format)
    assert.equal(count(html, ' data-vp="0"'), 3, format + ': drawn on each front')
  }
})

/** An RGBA picture w x h: see-through round a red disc with a soft edge, as raw pixels for sharp. */
function clearDisc(w, h) {
  const raw = Buffer.alloc(w * h * 4)
  const r = Math.min(w, h) * 0.3
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = Math.hypot(x - w / 2, y - h / 2)
      const i = (y * w + x) * 4
      raw[i] = 200; raw[i + 1] = 20; raw[i + 2] = 40
      raw[i + 3] = d < r ? 255 : d < r * 1.1 ? Math.round(255 * (r * 1.1 - d) / (r * 0.1)) : 0
    }
  }
  return raw
}

/** A data URI's picture, read pixel by pixel: its format, size, channels, and the RGBA of a corner and of the middle. */
async function pixelsOf(b64) {
  const bytes = Buffer.from(b64, 'base64')
  const m = await sharp(bytes).metadata()
  const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const at = (x, y) => [...data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4)]
  return { format: m.format, width: m.width, height: m.height, hasAlpha: m.hasAlpha, corner: at(2, 2), middle: at(info.width >> 1, info.height >> 1) }
}

test('a see-through picture stays see-through in every print file: made smaller with its alpha channel, never a JPEG, and drawn at its transparency (D2)', async () => {
  const W = 3000, H = 2000
  const base = () => sharp(clearDisc(W, H), { raw: { width: W, height: H, channels: 4 } })
  const files = [
    ['clear.png', 'image/png', await base().png().toBuffer()],
    ['palette.png', 'image/png', await base().png({ palette: true }).toBuffer()],
    ['clear.webp', 'image/webp', await base().webp({ quality: 90 }).toBuffer()],
    ['clear.gif', 'image/gif', await base().gif().toBuffer()],
  ]
  for (const [name, type, data] of files) {
    const up = await upload(A.owner, ids.a, name, null, { data, type })
    const picture = { media_id: up.row.id, url: up.row.url }
    // The picture fills the green card faded 30%, and sits in an image block at 60% transparency.
    const layout = {
      ...money.layout,
      front: {
        ...money.layout.front,
        background: { color: '#14532d', picture, fit: 'cover', opacity: 70 },
        blocks: [...money.layout.front.blocks, { id: 'pic', type: 'image', x: 8, y: 14, w: 4, h: 9, opts: { picture, fit: 'contain', opacity: 40 } }],
      },
    }
    const design = await ok(owner.post('/api/vouchers/designs', { name: 'See-through ' + name, kind: 'money', status: 'on_sale', product: { amounts: [3000] }, layout }), name)
    assert.equal(design.layout.front.background.opacity, 70, name + ': saved')
    const v = (await ok(owner.post('/api/vouchers/issue', { design_id: design.id, amount_pence: 3000, count: 1, paid_by: 'cash' }))).vouchers[0]
    const batch = await ok(makeBatch(owner, { design_id: design.id, name: 'Clear ' + name, count: 2, value_pence: 3000 }))
    const files = [
      ['print page', (await raw(A.owner, ids.a, '/api/vouchers/' + v.id + '/print')).text],
      ['voucher PDF', pageOf((await raw(A.owner, ids.a, '/api/vouchers/' + v.id + '/print?paper=a6&format=pdf')).bytes)],
      ['print shop PDF', pageOf((await raw(A.owner, ids.a, '/api/vouchers/batches/' + batch.id + '/print?format=pdf')).bytes)],
      ['A4 sheets', pageOf((await raw(A.owner, ids.a, '/api/vouchers/batches/' + batch.id + '/print?format=sheet')).bytes)],
    ]
    for (const [what, html] of files) {
      const where = name + ', ' + what
      // Every picture in the file but a PDF's see-through dot (each place it draws one names it; the picture is in the CSS once).
      const pics = [...html.matchAll(/data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)/g)].filter(m => m[2].length > 200)
      assert.equal(pics.length, what === 'print page' ? 2 : 1, where + ': the picture in the file (once a PDF)')
      for (const [, kind, b64] of pics) {
        assert.equal(kind, 'png', where + ': a PNG, which keeps the see-through parts, never a JPEG')
        const px = await pixelsOf(b64)
        assert.equal(px.format, 'png', where)
        assert.ok(px.width < W && px.width >= 1000, where + ': made the size it prints at: ' + px.width)
        assert.ok(px.hasAlpha, where + ': with its alpha channel')
        assert.equal(px.corner[3], 0, where + ': the see-through corner stays see-through: ' + px.corner)
        // Solid red (a lossy WebP's colour is a step or two off).
        assert.ok(px.middle[3] === 255 && [200, 20, 40].every((c, i) => Math.abs(px.middle[i] - c) <= 3), where + ': the disc stays solid: ' + px.middle)
      }
      // Drawn at the card's transparency, over the card's colour.
      assert.match(html, /class="vl-bg"[^>]*opacity:0\.7/, where + ': the background at 70%')
      assert.match(html, /class="vl-img"[^>]*opacity:0\.4/, where + ': the picture block at 40%')
      assert.match(html, /background-color:#14532d/, where)
    }
  }
})

test('the size each picture is made: 300 dpi of where it is drawn, all smaller together when a file would draw too much', () => {
  // The standard card's front background with a print shop's bleed: 91.6 x 60 mm.
  const card = [{ url: '/uploads/a.jpg', w_mm: 91.6, h_mm: 60, draws: 1 }]
  assert.deepEqual(pictureTargets(card, 1), { '/uploads/a.jpg': { width: 1082, height: 709 } })
  // 100 cards of it stay at 300 dpi (about 77 million pixels drawn).
  assert.deepEqual(pictureTargets(card, 100), { '/uploads/a.jpg': { width: 1082, height: 709 } })
  // Drawn front and back, or a bigger card: a part of 100 would draw more
  // than PRINT_PIXELS, so every picture is made smaller by the same step.
  const twice = pictureTargets([{ ...card[0], draws: 2 }], 100)['/uploads/a.jpg']
  assert.ok(twice.width < 1082 && twice.width > 800, JSON.stringify(twice))
  const a4 = [{ url: '/uploads/b.jpg', w_mm: 216, h_mm: 303, draws: 1 }, { url: '/uploads/logo.png', w_mm: 40, h_mm: 20, draws: 2 }]
  const big = pictureTargets(a4, 100)
  const drawn = (big['/uploads/b.jpg'].width * big['/uploads/b.jpg'].height + 2 * big['/uploads/logo.png'].width * big['/uploads/logo.png'].height) * 100
  assert.ok(drawn <= PRINT_PIXELS * 1.01, 'inside the budget: ' + drawn)
  // One voucher of the same A4 card prints at 300 dpi.
  assert.deepEqual(pictureTargets(a4, 1)['/uploads/b.jpg'], { width: 2552, height: 3579 })
})

test('cancelling a batch: owner or admin, typed CANCEL; its unsold cards are cancelled for good, the sold ones stay', async () => {
  const run = await ok(makeBatch(owner, { name: 'To cancel', count: 3, value_pence: 5000 }))
  const [sold, ...unsold] = await cardsOf(run.id)
  // The till's sale (V6) as it will be: the card activated with its value.
  await sql`UPDATE vouchers SET activated_at = now(), expires_at = now() + interval '1 year', sold_channel = 'till' WHERE id = ${sold.id}`
  await withTenant(ids.a, tx => addHistory(tx, { id: sold.id, tenant_id: ids.a }, {
    kind: 'issue', amount_pence: 5000, source_kind: 'check', source_id: 'print-test-check', channel: 'till', status: 'active',
  }))
  const url = '/api/vouchers/batches/' + run.id + '/cancel'
  assert.equal((await manager.post(url, { reason: 'Lost in the post', confirm: 'CANCEL' })).status, 403, 'Manage alone can\'t')
  assert.equal((await admin.post(url, { reason: 'Lost in the post' })).status, 400, 'the typed word')
  assert.equal((await admin.post(url, { reason: 'Lost in the post', confirm: 'cancel' })).status, 400)
  const done = await ok(admin.post(url, { reason: 'Lost in the post', confirm: 'CANCEL' }))
  assert.equal(done.status, 'cancelled')
  assert.equal(done.cancelled_cards, 2)
  assert.equal(done.cancel_reason, 'Lost in the post')
  assert.deepEqual(done.cards, { unsold: 0, sold: 1, cancelled: 2 })
  const after = await cardsOf(run.id)
  assert.deepEqual(after.map(c => [c.status, c.balance_pence]), [['active', 5000], ['cancelled', 0], ['cancelled', 0]])
  for (const c of unsold) {
    const h = await ok(owner.get('/api/vouchers/' + c.id + '/history'))
    assert.deepEqual(h.map(r => [r.kind, r.amount_pence, r.source_kind]), [['cancel', 0, 'batch']])
    assert.equal(h[0].note, 'Batch To cancel cancelled: Lost in the post')
  }
  assert.equal((await admin.post(url, { reason: 'Again', confirm: 'CANCEL' })).status, 409, 'once')
  // The Vouchers list shows the sold card, not those cancelled before a sale (unless asked for).
  const listed = (await ok(owner.get('/api/vouchers?limit=200'))).rows.map(r => r.id)
  assert.ok(listed.includes(sold.id))
  assert.ok(!unsold.some(c => listed.includes(c.id)))
  // Asked for, as never sold (web merge fixes: Cancelled lists vouchers that were sold, the sold card here).
  const neverList = (await ok(owner.get('/api/vouchers?status=never_sold&limit=200'))).rows.map(r => r.id)
  assert.ok(unsold.every(c => neverList.includes(c.id)))
  const cancelledList = (await ok(owner.get('/api/vouchers?status=cancelled&limit=200'))).rows.map(r => r.id)
  assert.ok(!unsold.some(c => cancelledList.includes(c.id)))
  const files = await raw(A.owner, ids.a, '/api/vouchers/batches/' + run.id + '/print?format=csv')
  assert.equal(files.status, 409, 'a cancelled batch\'s files can\'t be downloaded')
})

test('a sold card given a new code is left out of its batch\'s files: the print shop never gets the new code', async () => {
  const run = await ok(makeBatch(owner, { name: 'New codes', count: 3, value_pence: 2500 }))
  const [sold, ...rest] = await cardsOf(run.id)
  // Sold at a till (V6 as it will be), then its code was lost or seen: a new one.
  await sql`UPDATE vouchers SET activated_at = now(), expires_at = now() + interval '1 year', sold_channel = 'till' WHERE id = ${sold.id}`
  await withTenant(ids.a, tx => addHistory(tx, { id: sold.id, tenant_id: ids.a }, {
    kind: 'issue', amount_pence: 2500, source_kind: 'check', source_id: 'print-test-reissue', channel: 'till', status: 'active',
  }))
  const re = await ok(owner.post('/api/vouchers/' + sold.id + '/reissue'), 'reissue')
  const fresh = normaliseCode(re.code)
  assert.ok(fresh && fresh !== normaliseCode(unseal(sold.code_secret)), 'a new code')
  const shows = (text, code) => text.includes(code) || text.includes(formatCode(code)) || text.includes(qrText(code))

  const csv = await raw(A.owner, ids.a, '/api/vouchers/batches/' + run.id + '/print?format=csv')
  assert.equal(csv.status, 200, csv.text)
  assert.ok(!shows(csv.text, fresh), 'the new code isn\'t in the CSV')
  assert.ok(!csv.text.includes(sold.voucher_no), 'nor the card')
  assert.deepEqual(csv.text.slice(1).trim().split('\r\n').slice(1).map(l => l.split(',')[0]), rest.map(r => '"' + r.voucher_no + '"'), 'the other cards as they were made')
  for (const r of rest) assert.ok(shows(csv.text, unseal(r.code_secret)))

  const shop = pageOf((await raw(A.owner, ids.a, '/api/vouchers/batches/' + run.id + '/print?format=pdf')).bytes)
  assert.ok(!shows(shop, fresh), 'the new code isn\'t in the print shop\'s PDF')
  assert.equal(count(shop, 'class="vp-page'), 1 + 2 * 2, 'the notes, then the two other cards')
  assert.ok(shop.includes('Left out: ' + sold.voucher_no + ', given a new code after it was sold. Its printed card no longer works: don&#39;t print it again.'), 'the notes say why')
  const sheets = pageOf((await raw(A.owner, ids.a, '/api/vouchers/batches/' + run.id + '/print?format=sheet')).bytes)
  assert.ok(!shows(sheets, fresh), 'nor in the sheets')
  for (const r of rest) assert.ok(shows(sheets, unseal(r.code_secret)))
})

test('another tenant\'s batch, design or voucher is refused', async () => {
  const a = filled.ids.voucherBatch
  const before = await batchOf(a)
  for (const u of ['/api/vouchers/batches/' + a, '/api/vouchers/batches/' + a + '/print?format=csv', '/api/vouchers/' + filled.ids.voucher + '/print']) {
    assert.equal((await raw(B.owner, ids.b, u)).status, 404, u)
  }
  assert.equal((await bOwner.post('/api/vouchers/batches/' + a + '/cancel', { reason: 'x', confirm: 'CANCEL' })).status, 404)
  assert.equal((await bOwner.post('/api/vouchers/batches', { design_id: money.id, name: 'Theirs on ours', count: 1 })).status, 404, 'another tenant\'s design')
  const after = await batchOf(a)
  assert.deepEqual([after.status, after.downloads], [before.status, before.downloads], 'nothing changed or recorded')
  // B's own still work for B.
  assert.equal((await raw(B.owner, ids.b, '/api/vouchers/batches/' + bBatch.id + '/print?format=csv')).status, 200)
  assert.equal((await raw(B.owner, ids.b, '/api/vouchers/' + bVoucher.id + '/print')).status, 200)
  assert.equal((await raw(A.owner, ids.a, '/api/vouchers/batches/' + bBatch.id)).status, 404)
})

test('the fonts: fetched once and kept on disk; when Google Fonts can\'t be reached the card prints in the system\'s fonts', async () => {
  const keep = fs.mkdtempSync(path.join(os.tmpdir(), 'macaroonie-voucher-fonts-'))
  try {
    forgetFonts()
    let calls = 0
    const fetchFn = async (url) => {
      calls++
      if (String(url).startsWith('https://fonts.googleapis.com/')) {
        return new Response("/* latin */\n@font-face {\n  font-family: 'Fraunces';\n  font-style: normal;\n  font-weight: 700;\n  src: url(https://fonts.gstatic.com/s/fraunces/x.woff2) format('woff2');\n  unicode-range: U+0000-00FF, U+0131;\n}\n/* latin */\n@font-face {\n  font-family: 'Fraunces';\n  font-style: normal;\n  font-weight: 300;\n  src: url(https://fonts.gstatic.com/s/fraunces/x.woff2) format('woff2');\n  unicode-range: U+0000-00FF, U+0131;\n}\n/* vietnamese */\n@font-face {\n  font-family: 'Fraunces';\n  src: url(https://fonts.gstatic.com/s/fraunces/v.woff2) format('woff2');\n}\n", { status: 200 })
      }
      return new Response(FONT_BYTES, { status: 200 })
    }
    const css = await fontsAsData(['Fraunces', 'constructor'], { fetch: fetchFn, dir: keep })
    assert.equal(css, '@font-face{font-family:\'Fraunces\';font-style:normal;font-weight:300 700;font-display:block;src:url(data:font/woff2;base64,'
      + FONT_BYTES.toString('base64') + ') format(\'woff2\');unicode-range:U+0000-00FF, U+0131;}')
    assert.equal(calls, 2, 'the stylesheet and the one latin file, its two weights one rule')
    assert.equal(fs.readdirSync(keep).length, 1, 'kept on disk')
    forgetFonts()
    assert.equal(await fontsAsData(['Fraunces'], { fetch: () => { throw new Error('not again') }, dir: keep }), css, 'read back from disk')
    forgetFonts()
    assert.equal(await fontsAsData(['Lora'], { fetch: async () => new Response('', { status: 500 }), dir: keep }), '', 'system fonts')
    assert.equal(await fontsAsData([], { dir: keep }), '')
  } finally {
    fs.rmSync(keep, { recursive: true, force: true })
    forgetFonts()
  }
  assert.ok(fontCalls >= 1, 'the API fetched the card\'s fonts through the stand-in')
  assert.equal(voucherNo(1).length, 9)
})
