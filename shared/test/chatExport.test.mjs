// A Pepper chat as a Markdown file (shared/chatExport.js).
import test from 'node:test'
import assert from 'node:assert/strict'
import { chatMarkdown, chatExportName, cleanTitle, chatSearchWords, SEARCH_WORDS_MAX, TITLE_MAX } from '../chatExport.js'

const AT = new Date('2026-12-05T16:10:00Z')
const ORIGIN = 'https://thai-house.macaroonie.com'

test('a chat\'s name: one line, at most 80 characters; the file is named after it and the day', () => {
  assert.equal(cleanTitle('  Sales\n last   week '), 'Sales last week')
  assert.equal(cleanTitle('x'.repeat(200)).length, TITLE_MAX)
  assert.equal(cleanTitle('   '), '')
  assert.equal(cleanTitle(null), '')
  assert.equal(chatExportName('Sales: last week!', AT), 'pepper-sales-last-week-2026-12-05.md')
  assert.equal(chatExportName(null, AT), 'pepper-chat-2026-12-05.md')
  assert.equal(chatExportName('Crème brûlée', AT), 'pepper-creme-brulee-2026-12-05.md')
})

test('the words: who said what, the files, lookups, notes and web sources', () => {
  const md = chatMarkdown({
    title: 'Closing up', exportedAt: AT, origin: ORIGIN,
    items: [
      { type: 'user', text: 'How did Soho do?', attachments: [{ id: 'a', name: 'till.png', kind: 'image', bytes: 10 }] },
      { type: 'step', text: 'Looked at sales' },
      { type: 'assistant', text: 'Soho took **£12,840**.\n\nUp 4.7%.', sources: [{ url: 'https://example.com/a', title: 'A [page]' }] },
      { type: 'note', text: 'You confirmed: Close the till' },
    ],
  })
  assert.match(md, /^# Closing up\n\n_Exported from Pepper on 5 Dec 2026, 16:10 UTC\._\n/)
  assert.match(md, /\*\*You:\*\* How did Soho do\?\n\n_Attached: till\.png_/)
  assert.match(md, /_Looked at sales_/)
  assert.match(md, /\*\*Pepper:\*\*\n\nSoho took \*\*£12,840\*\*\.\n\nUp 4\.7%\./)
  assert.match(md, /Sources: \[A page\]\(https:\/\/example\.com\/a\)/)
  assert.match(md, /> You confirmed: Close the till/)
  assert.ok(md.endsWith('\n') && !/\n{3,}/.test(md))
  assert.match(chatMarkdown({ title: '', items: [], exportedAt: AT }), /^# Chat with Pepper\n/)
})

test('cards: a table, a chart\'s figures, a diagram\'s arrows, a page link and a form', () => {
  const md = chatMarkdown({
    title: 'Cards', exportedAt: AT, origin: ORIGIN + '/',
    items: [
      { type: 'table', table: { title: 'Sales by venue', currency: 'GBP', note: 'Before tips.',
        columns: [{ label: 'Venue', format: 'text' }, { label: 'Net sales', format: 'money' }, { label: 'Change', format: 'percent' }],
        rows: [['Soho | West', 12840.5, 4.7], ['Leeds\nNorth', 9310, -2.1]] } },
      { type: 'chart', chart: { kind: 'bar', title: 'Covers', label: 'Day', currency: 'GBP', labels: ['2026-11-30', '2026-12-01'],
        series: [{ label: 'Covers', values: [120, 98], format: 'number' }] } },
      { type: 'diagram', diagram: { title: 'Closing up', nodes: [{ id: 'a', label: 'Cash up' }, { id: 'b', label: 'Lock up' }, { id: 'c', label: 'Alarm' }],
        edges: [{ from: 'a', to: 'b', label: 'then' }] } },
      { type: 'nav', pages: [{ page: 'Timeline', link: '/timeline?date=2026-12-05' }, { page: 'Elsewhere', link: 'javascript:alert(1)' }] },
      { type: 'form', form: { title: 'Fridge temperatures', venue: 'Soho', date: '2026-12-05' }, saved: { summary: '3 fridges logged' } },
    ],
  })
  assert.match(md, /\*\*Table: Sales by venue\*\*\n\n\| Venue \| Net sales \| Change \|\n\| --- \| --- \| --- \|\n\| Soho \\\| West \| £12,840\.50 \| 4\.7% \|\n\| Leeds North \| £9,310\.00 \| -2\.1% \|\n\n_Before tips\._/)
  assert.match(md, /\*\*Chart: Covers\*\* \(bar, its figures\)\n\n\| Day \| Covers \|/)
  assert.match(md, /\| 120 \|/)
  assert.match(md, /\*\*Diagram: Closing up\*\*\n\n- Cash up -> Lock up \(then\)\n- Alarm/)
  assert.match(md, /- \[Timeline\]\(https:\/\/thai-house\.macaroonie\.com\/timeline\?date=2026-12-05\)/)
  assert.match(md, /\n- Elsewhere\n/, 'a link that isn\'t the app\'s is words only')
  assert.ok(!md.includes('javascript:'))
  assert.match(md, /\*\*Form: Fridge temperatures\*\* \(Soho, 2026-12-05\)\nSaved: 3 fridges logged/)
})

test('a card that asked first: its lines, what became of it, and a picture it made', () => {
  const picture = { url: '/uploads/t/pad-thai.png', filename: 'pad-thai.png', alt_text: 'A bowl of [pad] Thai', maker: 'Gemini (Google)', category: 'Pepper pictures' }
  const md = chatMarkdown({
    title: 'Pictures', exportedAt: AT, origin: ORIGIN,
    items: [
      { type: 'action', title: 'Make this picture?', status: 'done', lines: ['To draw: A bowl of pad Thai', 'Shape: Square'],
        result: 'Made with Gemini (Google): pad-thai.png.', shown: { type: 'picture', picture } },
      { type: 'action', title: 'Close Soho early?', status: 'expired', lines: ['Closes at 21:00'] },
      { type: 'action', title: 'Move the booking?', status: 'failed', lines: [], error: 'The table is taken.' },
      { type: 'picture', picture: { ...picture, url: 'https://cdn.example.com/p.png' } },
    ],
  })
  assert.match(md, /\*\*Make this picture\?\*\* \(Done\)\n\n- To draw: A bowl of pad Thai\n- Shape: Square\n\nMade with Gemini \(Google\): pad-thai\.png\.\n\n!\[A bowl of pad Thai\]\(https:\/\/thai-house\.macaroonie\.com\/uploads\/t\/pad-thai\.png\)\n_pad-thai\.png, in the Media library \(Pepper pictures\), made with Gemini \(Google\)_/)
  assert.match(md, /\*\*Close Soho early\?\*\* \(Expired \(not confirmed in time\)\)/)
  assert.match(md, /\*\*Move the booking\?\*\* \(Failed\)\n\nFailed: The table is taken\./)
  assert.match(md, /!\[A bowl of pad Thai\]\(https:\/\/cdn\.example\.com\/p\.png\)/)
})

test('a slide deck or handout: its name and version; the deck itself stays in the chat', () => {
  const md = chatMarkdown({
    title: 'Decks', exportedAt: AT, origin: ORIGIN,
    items: [
      { type: 'deck', deck: { id: '7f0c1f7e-6a43-4c3c-9a43-2f1f1f1f1f1f', version: 2, title: 'Week 50: sales', kind: 'slides', count: 5 } },
      { type: 'deck', deck: { id: '7f0c1f7e-6a43-4c3c-9a43-2f1f1f1f1f20', version: 1, title: 'Closing\nchecklist', kind: 'handout', count: 3 } },
      { type: 'deck', deck: { id: '7f0c1f7e-6a43-4c3c-9a43-2f1f1f1f1f21', version: 1, title: 'One', kind: 'slides', count: 1 } },
    ],
  })
  assert.match(md, /\*\*Slide deck: Week 50: sales\*\* \(version 2, 5 slides; open the chat to view or download it\)/)
  assert.match(md, /\*\*Handout: Closing checklist\*\* \(version 1; open the chat to view or download it\)/)
  assert.match(md, /\*\*Slide deck: One\*\* \(version 1, 1 slide;/)
  assert.ok(!md.includes('7f0c1f7e'), 'no deck id in the file')
})

test('a search of Earlier chats: the words of one line, lower case, each once, six at most', () => {
  assert.deepEqual(chatSearchWords('  Soho\n  COVERS soho '), ['soho', 'covers'])
  assert.deepEqual(chatSearchWords(''), [])
  assert.deepEqual(chatSearchWords('   '), [])
  assert.deepEqual(chatSearchWords(undefined), [])
  assert.deepEqual(chatSearchWords(['soho']), [], 'only a string is read (?q=a&q=b)')
  assert.equal(chatSearchWords('a b c d e f g h').length, SEARCH_WORDS_MAX)
  assert.ok(chatSearchWords('x'.repeat(300)).every(w => w.length <= TITLE_MAX))
  assert.deepEqual(chatSearchWords('50% off_'), ['50%', 'off_'], 'kept as typed: the route makes them literal')
})
