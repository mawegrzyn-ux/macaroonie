// Word, Excel and PowerPoint files in Pepper's chat (migration 456): what is
// read of each, what the model is given (the same words with every request,
// never the file), the file itself given back as it was, the files that
// can't be read and what the person is told, a file made to do harm, and the
// tools that take a file by its name.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as XLSX from 'xlsx'
import { startFakeClaude } from './support/fake-claude.mjs'
import { docxOf, pptxOf, para, zipOf, relsXml } from './support/office-files.mjs'

const claude = await startFakeClaude()
const { as, ok, sql, getApp, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')
const { readOffice, wordText, OfficeError, MAX_CHARS } = await import('../src/services/officeText.js')
const { readOfficeFile } = await import('../src/services/officeRead.js')
const { detectFile } = await import('../src/ai/attachments.js')

const text = s => [{ type: 'text', text: s }]
let ids, owner

const sheetFile = (sheets, type = 'xlsx') => {
  const wb = XLSX.utils.book_new()
  for (const [name, ws] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, Array.isArray(ws) ? XLSX.utils.aoa_to_sheet(ws) : ws, name)
  return XLSX.write(wb, { type: 'buffer', bookType: type })
}
async function upload(name, data, { sub = A.owner, tenant = ids.a } = {}) {
  const edge = 'edge' + Math.random().toString(36).slice(2)
  const payload = Buffer.concat([Buffer.from(`--${edge}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: application/octet-stream\r\n\r\n`), data, Buffer.from(`\r\n--${edge}--\r\n`)])
  const res = await (await getApp()).inject({ method: 'POST', url: '/api/ai/attachments', payload,
    headers: { authorization: 'Bearer test:' + sub, 'x-tenant-id': tenant, 'content-type': 'multipart/form-data; boundary=' + edge } })
  return { status: res.statusCode, json: res.json() }
}
const attach = async (name, data) => { const r = await upload(name, data); assert.equal(r.status, 201, JSON.stringify(r.json)); return r.json }
const reads = (data, name = '') => readOffice(data, name).text
const refused = (data, name, words) => assert.throws(() => readOffice(data, name), err => err instanceof OfficeError && words.test(err.message))

const MENU = docxOf(para('Summer menu', '<w:pStyle w:val="Heading1"/>') + para('Pad Thai &amp; prawns') + para('11.50'), {
  rels: [['rId1', 'styles', 'styles.xml']],
  parts: { 'styles.xml': '<w:styles xmlns:w="w"><w:style w:styleId="Heading1"><w:name w:val="heading 1"/></w:style></w:styles>' },
})
const DECK = pptxOf([{ title: 'Opening day', lines: ['Doors at 11', '  Staff at 9'], notes: 'Thank the builders' }, { title: 'Later', hidden: true }])

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  await ok(owner.patch('/api/ai/settings', { staff_enabled: true }))
})
test.after(async () => { await claude.close(); await closeApp() })

// ── What is read ─────────────────────────────────────────────

test('a Word file: headings, numbers, tables, notes, comments and the page edges, without what was deleted', () => {
  const list = (id, t) => para(t, `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${id}"/></w:numPr>`)
  const cell = (inner, more = '') => `<w:tc>${more}${inner}</w:tc>`
  const file = docxOf(
    para('Cleaning', '<w:pStyle w:val="H2"/>') + list(1, 'Sweep') + list(1, 'Mop') + para('Every day') + list(2, 'Bleach') + list(1, 'Dry') +
    '<w:tbl><w:tr>' + cell(para('What')) + cell(para('When')) + '</w:tr><w:tr>' + cell(para('Fryer') + para('and oil')) + cell(para('')) + cell(para('Monday')) + '</w:tr><w:tr>' +
      cell(para('Both'), '<w:tcPr><w:gridSpan w:val="2"/></w:tcPr>') + cell(para('end')) + '</w:tr></w:tbl>' +
    '<w:p><w:r><w:t>Keep </w:t></w:r><w:del><w:r><w:delText>dry</w:delText></w:r></w:del><w:ins><w:r><w:t>cold</w:t></w:r></w:ins><w:r><w:footnoteReference w:id="2"/></w:r>' +
      '<w:r><w:instrText>PAGE</w:instrText></w:r><w:r><w:tab/><w:t>&#163;5 &lt;b&gt;</w:t></w:r></w:p>' +
    '<w:p><w:r><mc:AlternateContent><mc:Choice><w:txbxContent>' + para('In a box') + '</w:txbxContent></mc:Choice><mc:Fallback><w:txbxContent>' + para('In a box') + '</w:txbxContent></mc:Fallback></mc:AlternateContent></w:r></w:p>' +
    '<w:p><w:r><w:drawing><wp:docPr id="1" descr="The fryer"/><pic:pic/></w:drawing></w:r></w:p>', {
      rels: [['a', 'styles', 'styles.xml'], ['b', 'numbering', 'numbering.xml'], ['c', 'footnotes', 'footnotes.xml'], ['d', 'comments', 'comments.xml'], ['e', 'header', 'header1.xml'], ['f', 'footer', 'footer1.xml']],
      parts: {
        'styles.xml': '<w:styles><w:style w:styleId="Base"><w:name w:val="heading 2"/></w:style><w:style w:styleId="H2"><w:name w:val="Ours"/><w:basedOn w:val="Base"/></w:style></w:styles>',
        'numbering.xml': '<w:numbering><w:abstractNum w:abstractNumId="5"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="%1)"/></w:lvl></w:abstractNum>' +
          '<w:abstractNum w:abstractNumId="6"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="5"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="6"/></w:num></w:numbering>',
        'footnotes.xml': '<w:footnotes><w:footnote w:id="2">' + para('Below 5 degrees') + '</w:footnote></w:footnotes>',
        'comments.xml': '<w:comments><w:comment w:id="0" w:author="Ana">' + para('Ask Ben') + '</w:comment></w:comments>',
        'header1.xml': '<w:hdr>' + para('Kitchen book') + '</w:hdr>', 'footer1.xml': '<w:ftr>' + para('Version 3') + '</w:ftr>',
      },
    })
  const got = readOffice(file, 'x')
  assert.deepEqual([got.kind, got.pictures, got.cut], ['word', 1, false])
  const lines = got.text.split('\n')
  assert.match(lines.shift(), /^\[The app read this Word file for you: .* A picture in it isn't shown to you\.\]$/)
  assert.deepEqual(lines, [
    'Top of the page: Kitchen book', '## Cleaning', 'a) Sweep', 'b) Mop', 'Every day', '- Bleach', 'c) Dry',
    'What\tWhen', 'Fryer / and oil\t\tMonday', 'Both\t\tend', 'Keep cold[note 1]\t\u00a35 <b>', 'In a box', '[Picture: The fryer]',
    'Foot of the page: Version 3', '[note 1] Below 5 degrees', 'Comments in the margin:', '- Ana: Ask Ben'])
  // The recipe and spec sheet readers get the document's own words alone.
  assert.equal(wordText(file.toString('base64')).split('\n').at(-1), 'In a box')
  assert.equal(wordText(DECK), null)
})

test('an Excel file: every sheet, days and money as they are meant, formulas and notes, a hidden sheet said', () => {
  const ws = XLSX.utils.aoa_to_sheet([['Code', 'Price', 'From', 'Share'], ['0012', 1.5, 46389, 0.5], ['0013', 2, 46390.5, 1], [], ['Total', 3.5]])
  for (const at of ['B2', 'B3']) ws[at].z = '\u00a3#,##0.00'
  ws.C2.z = 'dd/mm/yy'; ws.C3.z = 'dd/mm/yy hh:mm'; ws.D2.z = '0%'
  ws.B5.f = 'SUM(B2:B3)'
  ws.A2.c = [{ a: 'Ana', t: 'Boxes of 12' }]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Prices')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Old']]), 'Last year')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([]), 'Nothing')
  wb.Workbook = { Sheets: [{}, { Hidden: 1 }, {}] }
  const got = readOffice(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }), 'p.xlsx')
  assert.equal(got.kind, 'excel')
  assert.equal(got.text.split('\n').slice(1).join('\n'), [
    '## Sheet "Prices"', '\tA\tB\tC\tD', '1\tCode\tPrice\tFrom\tShare', '2\t0012\t\u00a31.50\t2027-01-02\t50%', '3\t0013\t\u00a32.00\t2027-01-03 12:00\t1', '5\tTotal\t3.5',
    'Formulas (the cells above show what they came to):', 'B5: =SUM(B2:B3)', 'Notes on cells:', 'A2: Boxes of 12',
    '', '## Sheet "Last year" (hidden in the workbook)', '\tA', '1\tOld'].join('\n'))
  // A workbook that counts its days from 1904, as some from a Mac do.
  const mac = XLSX.utils.book_new()
  const days = XLSX.utils.aoa_to_sheet([[44927], [0.5]])
  days.A1.z = 'dd/mm/yy'; days.A2.z = 'hh:mm'
  XLSX.utils.book_append_sheet(mac, days, 'S')
  mac.Workbook = { WBProps: { date1904: true } }
  for (const bookType of ['xlsx', 'biff8']) assert.match(reads(XLSX.write(mac, { type: 'buffer', bookType }), 'm.xls'), /1\t2027-01-02\n2\t12:00$/)
  // The older .xls, and a web page or a list some tills save under an Excel name.
  assert.match(reads(sheetFile({ S: [['Egg', 2]] }, 'biff8'), 'a.xls'), /1\tEgg\t2/)
  assert.match(reads(Buffer.from('<table><tr><td>Egg</td><td>2</td></tr></table>'), 'till.xls'), /1\tEgg\t2/)
})

test('a file with no list of what is where is read by the usual name of its main part', () => {
  const word = zipOf({ 'word/document.xml': '<w:document><w:body>' + para('20 g garlic') + '</w:body></w:document>' })
  assert.equal(readOffice(word, 'x').kind, 'word')
  assert.match(reads(word), /20 g garlic/)
  assert.match(wordText(word), /20 g garlic/)
  assert.equal(readOffice(zipOf({ 'notes/readme.txt': 'hello' }), 'x.zip'), null, 'another zip is still none of the three')
})

test('a long workbook: what is left out is said, and a short sheet is never the one that is cut', () => {
  const rows = Array.from({ length: 9000 }, (_, i) => ['Row ' + i, 'Something to order from the supplier', i])
  const got = readOffice(sheetFile({ Long: rows, Short: [['The last word']] }), 'l.xlsx')
  assert.equal(got.cut, true)
  assert.ok(got.text.length < MAX_CHARS + 1000, String(got.text.length))
  assert.match(got.text, /It is too long to give you whole/)
  const [, here, left] = /\(Only its first (\d+) rows with something in them are here, (\d+) more were left out\.\)/.exec(got.text)
  assert.equal(Number(here) + Number(left), 9000)
  assert.match(got.text, /## Sheet "Short"\n\tA\n1\tThe last word$/)
  const words = readOffice(docxOf(para('Some words to read').repeat(20000)), 'l.docx')
  assert.ok(words.cut && words.text.length < MAX_CHARS + 1000 && words.text.endsWith('Some words to read\n'))
})

test('a PowerPoint file: slides in the order they are shown, tables, chart figures and speaker notes', () => {
  const chart = '<c:chartSpace><c:title><c:tx><a:t>Covers</a:t></c:tx></c:title><c:plotArea>' + ['Lunch', 'Dinner'].map((n, s) => `<c:ser><c:tx><c:strRef><c:strCache><c:pt idx="0"><c:v>${n}</c:v></c:pt></c:strCache></c:strRef></c:tx>` +
    `<c:cat><c:strRef><c:strCache>${['Mon', 'Tue'].map((d, i) => `<c:pt idx="${i}"><c:v>${d}</c:v></c:pt>`).join('')}</c:strCache></c:strRef></c:cat>` +
    `<c:val><c:numRef><c:numCache><c:formatCode>General</c:formatCode><c:pt idx="0"><c:v>${10 + s}</c:v></c:pt>${s ? '' : '<c:pt idx="1"><c:v>30</c:v></c:pt>'}</c:numCache></c:numRef></c:val></c:ser>`).join('') + '</c:plotArea></c:chartSpace>'
  const row = cells => '<a:tr>' + cells.map(t => `<a:tc><a:txBody><a:p><a:r><a:t>${t}</a:t></a:r></a:p></a:txBody></a:tc>`).join('') + '</a:tr>'
  const got = readOffice(pptxOf([
    { title: 'Opening day', lines: ['Doors at 11', '  Staff at 9'], notes: 'Thank the builders' },
    { title: 'Figures', rels: [['rId3', 'chart', '../charts/chart1.xml']],
      xml: '<p:graphicFrame><a:graphic><c:chart r:id="rId3"/></a:graphic></p:graphicFrame><p:graphicFrame><a:tbl>' + row(['Dish', 'Sold']) + row(['Pad Thai', '120']) + '</a:tbl></p:graphicFrame><p:pic><p:nvPicPr><p:cNvPr id="3" name="x" descr="The room"/></p:nvPicPr></p:pic>' },
    { title: 'Later', hidden: true },
  ], { 'ppt/charts/chart1.xml': chart }), 'x.pptx')
  assert.deepEqual([got.kind, got.pictures], ['powerpoint', 1])
  assert.equal(got.text.split('\n').slice(1).join('\n'), [
    '## Slide 1: Opening day', 'Doors at 11', '  Staff at 9', 'Speaker notes: Thank the builders', '',
    '## Slide 2: Figures', '[Chart: Covers]', '\tLunch\tDinner', 'Mon\t10\t11', 'Tue\t30', 'Dish\tSold', 'Pad Thai\t120', '[Picture: The room]', '',
    '## Slide 3: Later (hidden slide)'].join('\n'))
})

test('what can\'t be read says what to do about it', () => {
  // The older kind of file, by the names of its parts.
  const older = part => Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(504), Buffer.from(part, 'utf16le'), Buffer.alloc(200)])
  refused(older('EncryptedPackage'), 'a.docx', /has a password/)
  refused(older('WordDocument'), 'a.doc', /old Word file.*\.docx/)
  refused(older('PowerPoint Document'), 'a.ppt', /old PowerPoint file.*\.pptx/)
  refused(MENU.subarray(0, MENU.length - 300), 'a.docx', /may be damaged/)
  refused(Buffer.from('hello'), 'a.docx', /may be damaged/)
  refused(docxOf(''), 'a.docx', /is empty/)
  refused(sheetFile({ One: [] }), 'a.xlsx', /is empty/)
  refused(pptxOf([{ xml: '<p:pic><p:nvPicPr><p:cNvPr id="3" name="x"/></p:nvPicPr></p:pic>' }]), 'a.pptx', /only pictures. Save it as a PDF/)
  refused(zipOf({ mimetype: 'application/vnd.oasis.opendocument.text' }), 'a.odt', /OpenDocument/)
  assert.equal(readOffice(zipOf({ 'a.txt': 'hi' }), 'a.zip'), null)
})

test('a file made to do harm is stopped, and the API goes on meanwhile', async () => {
  const whole = body => zipOf({ '_rels/.rels': relsXml([['rId1', 'officeDocument', 'word/document.xml']]), 'word/document.xml': body })
  await assert.rejects(readOfficeFile(whole(Buffer.alloc(90 * 1024 * 1024, 'a')), 'a.docx'), /too big to read once it is opened/)
  const slow = docxOf(para('word').repeat(400000))
  let ticks = 0
  const clock = setInterval(() => { ticks += 1 }, 5)
  await assert.rejects(readOfficeFile(slow, 'a.docx', { ms: 250 }), /too big to read/)
  clearInterval(clock)
  assert.ok(ticks > 10, 'the process was free: ' + ticks)
  assert.equal((await readOfficeFile(MENU, 'menu.docx')).kind, 'word', 'and the next one is read')
})

// ── In the chat ──────────────────────────────────────────────

test('the model is given the words of each file, the same with every request, and the person gets the file back', async () => {
  const prices = sheetFile({ Prices: [['Item', 'Price'], ['Egg', 2]] })
  const files = [await attach('Summer menu.docx', MENU), await attach('prices.xlsx', prices), await attach('opening.pptx', DECK)]
  assert.deepEqual(files.map(f => f.kind), ['word', 'excel', 'powerpoint'])
  assert.equal(files[1].bytes, prices.length)
  claude.script.push(() => ({ stop_reason: 'end_turn', content: text('Pad Thai is 11.50.') }), () => ({ stop_reason: 'end_turn', content: text('At 11.') }))
  const r = await ok(owner.post('/api/ai/chat', { message: 'What do these say?', attachments: files.map(f => f.id) }))
  const sent = () => claude.requests.at(-1).body.messages[0].content.filter(b => b.type === 'document')
  const first = sent()
  assert.deepEqual(first.map(b => [b.title, b.source.type, b.source.media_type]), [['Summer menu.docx', 'text', 'text/plain'], ['prices.xlsx', 'text', 'text/plain'], ['opening.pptx', 'text', 'text/plain']])
  assert.match(first[0].source.data, /^\[The app read this Word file for you.*\]\n# Summer menu\nPad Thai & prawns\n11\.50$/)
  assert.match(first[1].source.data, /2\tEgg\t2/)
  assert.match(first[2].source.data, /## Slide 1: Opening day\nDoors at 11\n {2}Staff at 9\nSpeaker notes: Thank the builders/)
  assert.ok(first.every(b => !('_attachment' in b)))
  // The stored message points at the files; their words aren't in it.
  const [row] = await sql`SELECT content::text AS c FROM ai_messages WHERE conversation_id = ${r.conversation_id} ORDER BY seq LIMIT 1`
  assert.ok(row.c.includes(files[0].id) && !row.c.includes('prawns'))
  const shown = (await ok(owner.get('/api/ai/conversations/' + r.conversation_id))).items.find(i => i.type === 'user')
  assert.deepEqual(shown.attachments.map(a => [a.name, a.kind]), [['Summer menu.docx', 'word'], ['prices.xlsx', 'excel'], ['opening.pptx', 'powerpoint']])

  await ok(owner.post('/api/ai/chat', { conversation_id: r.conversation_id, message: 'When do doors open?' }))
  assert.deepEqual(sent().map(b => b.source.data), first.map(b => b.source.data), 'the same words again')

  const back = await (await getApp()).inject({ url: '/api/ai/attachments/' + files[0].id, headers: { authorization: 'Bearer test:' + A.owner, 'x-tenant-id': ids.a } })
  assert.deepEqual([back.statusCode, back.headers['content-disposition'], back.headers['content-type']],
    [200, 'attachment; filename="Summer menu.docx"', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
  assert.ok(back.rawPayload.equals(MENU))
  assert.equal((await as(B.owner, ids.b).get('/api/ai/attachments/' + files[0].id)).status, 404)
})

test('a file that can\'t be read isn\'t kept, and a name that lies changes nothing', async () => {
  const count = async () => (await sql`SELECT count(*)::int AS n FROM ai_attachments WHERE tenant_id = ${ids.a}`)[0].n
  const before = await count()
  for (const [name, data, words] of [['a.docx', Buffer.from('hello'), /may be damaged/], ['a.zip', zipOf({ 'a.txt': 'hi' }), /Attach a photo or screenshot .* a Word, Excel or PowerPoint file/], ['a.exe', Buffer.from('MZ'), /Attach a photo/]]) {
    const r = await upload(name, data)
    assert.equal(r.status, 422, name)
    assert.match(r.json.error || r.json.message, words)
  }
  assert.equal(await count(), before)
  assert.equal((await attach('notes.xlsx', MENU)).kind, 'word', 'what it is, not what it is called')
})

test('the pages that read only photos and PDFs go on turning Office files away', () => {
  for (const f of [MENU, DECK, sheetFile({ S: [['Egg']] })]) assert.deepEqual(detectFile(f, 'menu.docx'), { kind: 'office', media_type: null })
})

// ── The tools that take a file by its name ───────────────────

async function call(tool, input, attachments, readers = []) {
  claude.script.push(
    () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'toolu_o' + Math.random().toString(36).slice(2, 10), name: tool, input }] }),
    ...readers, () => ({ stop_reason: 'end_turn', content: text('Done.') }))
  const r = await ok(owner.post('/api/ai/chat', { message: 'go', attachments }))
  const sent = claude.requests.at(-1).body.messages.flatMap(m => (Array.isArray(m.content) ? m.content : [])).filter(b => b.type === 'tool_result').at(-1)
  return { card: r.items.find(i => i.type === 'action' && i.status === 'pending'), said: sent?.content?.[0]?.text ?? '' }
}

test('a price list in Excel goes straight into the import; one in Word is read as rows', async () => {
  const list = sheetFile({ Prices: [['Item', 'Category', 'Base unit', 'Supplier', 'Pack', 'Pack count', 'Pack size', 'Pack unit', 'Price'], ['Rice noodles', 'Dry', 'g', 'Fresh Co', 'Box', 1, 5, 'kg', 12.5]] })
  const { card } = await call('import_price_list', { attached_file: 'fresh.xlsx' }, [(await attach('fresh.xlsx', list)).id])
  assert.ok(card, 'a card')
  assert.ok(card.lines.some(l => /From fresh\.xlsx: 1 row/.test(l)), card.lines.join('\n'))
  await ok(owner.post(`/api/ai/actions/${card.id}/confirm`, {}))
  assert.equal((await sql`SELECT 1 FROM inv_items WHERE tenant_id = ${ids.a} AND name = 'Rice noodles'`).length, 1)
  const word = await call('import_price_list', { attached_file: 'fresh.docx' }, [(await attach('fresh.docx', MENU)).id])
  assert.equal(word.card, undefined)
  assert.match(word.said, /fresh\.docx is a Word file, which can't be imported as it is\. Read the products from it and pass them as rows/)
})

test('recipes are read from Word, Excel and PowerPoint files', async () => {
  let got
  const reader = body => { got = body.messages[0].content.map(b => b.text || '').join('\n'); return { stop_reason: 'end_turn', content: text(JSON.stringify({ recipes: [{ name: 'Green curry', kind: 'dish', category: '', code: '', portions: '1', yield_qty: '', yield_unit: '', loss_pct: '', method: '', notes: '', lines: [{ words: 'rice', ref: '', what: 'rice', code: '', qty: '100', unit: 'g', note: '' }] }], notes: '' })) } }
  const files = [
    await attach('curry.docx', docxOf(para('Green curry: 100 g rice'))),
    await attach('curry.xlsx', sheetFile({ One: [['Laksa', '90 g noodles']], Two: [['Satay', '4 sticks']] })),
    await attach('curry.pptx', pptxOf([{ title: 'Tom yum', lines: ['3 prawns'] }])),
  ]
  const { card } = await call('read_recipes', { from_chat: true }, files.map(f => f.id), [reader])
  assert.ok(card, 'a card')
  for (const words of ['Green curry: 100 g rice', 'Laksa\t90 g noodles', 'Satay\t4 sticks', '## Slide 1: Tom yum\n3 prawns']) assert.ok(got.includes(words), words)
})
