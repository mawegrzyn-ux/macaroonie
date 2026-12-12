// Guest emails drawn and compiled with the real MJML (the email designer's
// spec 3.1, 3.3 and 7.2): every built-in with its sample, and a design with
// every block type in every place it may sit, compile under strict
// validation, and the HTML keeps the email-safe rules MJML leaves to us.
// No database: compileEmail() and renderGuestEmail() read nothing.
import test from 'node:test'
import assert from 'node:assert/strict'

const { compileEmail, renderGuestEmail, CLIP_WARN_BYTES } = await import('../src/services/guestEmails.js')
const { buildMime } = await import('../src/services/emailSvc.js')
const { KIND_LIST, kindOf } = await import('../../shared/emails/index.js')
const { newBlock, richText, designProblems, lookProblems, hasErrors, BLOCK_TYPES, COLUMN_TYPES, LOOK_TYPES } = await import('../../shared/emailDesign.js')
const { designToMjml } = await import('../../shared/emailMjml.js')
const { typedLink } = await import('../../shared/links.js')
const { esc } = await import('../../shared/emailRichText.js')

const BRAND = {
  name: 'Thai & Co', legal_name: 'Thai Co Ltd', origin: 'https://thai.test', privacy_link: '/privacy', year: '2026',
  colours: { primary: '#7a1f3d', accent: '#f4a7b9', background: '#ffffff', surface: '#f4f4f5', text: '#1a1a1a', muted: '#666666', border: '#e5e7eb' },
  legal: ['Thai Co Ltd, registered in England 123'],
  logo_url: 'https://cdn.test/logo.png',
}

// ── A design with every block type in every place ───────────

const b = (type, data = {}) => newBlock(type, data)
const RICH = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'A heading two' }] },
    { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: 'A heading three' }] },
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Hello ' }, { type: 'field', attrs: { key: 'guest_name' } },
        { type: 'text', text: ', bold', marks: [{ type: 'bold' }] }, { type: 'hardBreak' },
        { type: 'text', text: 'italic', marks: [{ type: 'italic' }] }, { type: 'text', text: ' underlined', marks: [{ type: 'underline' }] },
        { type: 'text', text: ' our menu', marks: [{ type: 'link', attrs: { href: 'https://thai.test/menu' } }] },
        { type: 'text', text: ' manage', marks: [{ type: 'link', attrs: { href: '{manage_link}' } }] },
        { type: 'text', text: ' mail us', marks: [{ type: 'link', attrs: { href: 'mailto:hello@thai.test' } }] },
      ],
    },
    { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'One' }] }] }] },
    { type: 'orderedList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Two' }] }] }] },
    { type: 'paragraph' },
  ],
}
// The look's own: only the look's fields (the venue's and the brand's).
const RICH_LOOK = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: 'From ' }, { type: 'field', attrs: { key: 'venue_name' } }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Book again', marks: [{ type: 'link', attrs: { href: 'https://thai.test/book' } }] }] },
    { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'field', attrs: { key: 'venue_phone' } }] }] }] },
  ],
}
const one = (type, where, look = false) => {
  switch (type) {
    case 'heading': return b('heading', { text: 'Heading in ' + where + (look ? ' at {venue_name}' : ', {guest_name}') })
    case 'text': return b('text', { doc: look ? RICH_LOOK : RICH })
    case 'image': return b('image', { src: 'https://cdn.test/' + where + '.png', alt: 'A picture', width: 600, link: 'https://thai.test/menu' })
    case 'button': return b('button', { label: look ? 'Book' : 'Manage', link: look ? 'https://thai.test/book' : '{manage_link}' })
    case 'divider': return b('divider')
    case 'spacer': return b('spacer', { height: 24 })
    case 'details': return b('details', { heading: 'Your booking', options: { show_table: true, show_notes: true } })
    case 'logo': return b('logo', { size: 200 })
    case 'footer': return b('footer', { doc: richText('{venue_name}\n{venue_address}') })
    case 'columns': return b('columns', {
      background: '#fdf6e3',
      columns: [
        { id: undefined, blocks: COLUMN_TYPES.map(t => one(t, where + '-col2a')) },
        { id: undefined, blocks: COLUMN_TYPES.map(t => one(t, where + '-col2b')) },
      ],
    })
    default: throw new Error('no block ' + type)
  }
}
const ONE_COLUMN = b('columns', { background: 'none', columns: [{ blocks: COLUMN_TYPES.map(t => one(t, 'col1')) }] })
// Two designs keep each under the 40 blocks a design may have.
const EVERY = [
  { v: 1, blocks: [...BLOCK_TYPES.filter(t => t !== 'columns').map(t => one(t, 'top')), ONE_COLUMN] },
  { v: 1, blocks: [one('columns', 'top'), b('button', { label: 'Outline, full width', link: 'https://thai.test/book', style: 'outline', full_width: true })] },
]
const LOOK = {
  v: 1,
  header: LOOK_TYPES.filter(t => t !== 'columns').map(t => one(t, 'head', true)),
  footer: [b('footer', { doc: richText('{brand}') }), b('columns', { columns: [{ blocks: [one('text', 'foot', true), one('image', 'foot-col2a', true)] }, { blocks: [one('logo', 'foot', true)] }] })],
}

// ── The checks on compiled HTML ─────────────────────────────

const tags = (html, name) => html.match(new RegExp('<' + name + '\\b[^>]*>', 'gi')) || []
const attrOf = (tag, name) => {
  const m = new RegExp('\\s' + name + '="([^"]*)"', 'i').exec(tag)
  return m ? m[1] : null
}
const unesc = s => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, '\'').replace(/&lt;/g, '<').replace(/&gt;/g, '>')

function checkHtml(html, { subject, label }) {
  const at = what => label + ': ' + what
  assert.match(html, /^<!doctype html>/i, at('doctype'))
  assert.ok(html.includes('xmlns:v="urn:schemas-microsoft-com:vml"') && html.includes('xmlns:o="urn:schemas-microsoft-com:office:office"'), at('VML and Office namespaces'))
  assert.ok(html.includes('<o:PixelsPerInch>96</o:PixelsPerInch>'), at('the DPI block'))

  const tables = tags(html, 'table')
  assert.ok(tables.length > 0)
  for (const t of tables) assert.ok(/role="presentation"/.test(t), at('a table without role="presentation": ' + t))

  const opened = (html.match(/<!--\[if [^\]]+\]>/g) || []).length
  const closed = (html.match(/<!\[endif\]-->/g) || []).length
  assert.ok(opened > 0)
  assert.equal(opened, closed, at('MSO conditionals balanced'))

  for (const td of tags(html, 'td')) assert.ok(!/max-width/i.test(attrOf(td, 'style') || ''), at('max-width on a td: ' + td))

  for (const img of tags(html, 'img')) {
    const src = attrOf(img, 'src')
    assert.match(src || '', /^https:\/\/[^\s"]+$/, at('an image address: ' + img))
    assert.ok(attrOf(img, 'alt') !== null, at('an image without alt: ' + img))
    const width = Number(attrOf(img, 'width'))
    assert.ok(width > 0 && width <= 600, at('an image width: ' + img))
    if (/-col2[ab]\.png$/.test(src)) assert.ok(width <= 300, at('an image wider than its column: ' + img))
  }

  for (const a of html.match(/\shref="[^"]*"/g) || []) {
    const href = unesc(a.slice(7, -1))
    assert.ok(typedLink(href), at('a link typedLink() refuses: ' + href))
  }

  assert.ok(!/<script/i.test(html), at('a script'))
  assert.ok(!/<[^>]+\son[a-z]+\s*=/i.test(html), at('an on...= attribute'))
  assert.ok(!/javascript:/i.test(html), at('javascript:'))
  assert.match(html, /<meta name="color-scheme" content="light dark"/, at('the color-scheme meta'))
  assert.ok(html.includes('<title>' + esc(subject) + '</title>'), at('the title holds the subject'))

  for (const name of ['h2', 'h3', 'p', 'li']) {
    for (const t of tags(html, name)) {
      const style = attrOf(t, 'style') || ''
      // MJML's divider is a p with a border and no words.
      if (name === 'p' && /border-top:/.test(style)) continue
      assert.ok(/font-family:/.test(style), at('a ' + name + ' without an inline font: ' + t))
    }
  }

  // The dark rules' .e-body > div[role="article"]: the body carries e-body and
  // the article wrapper is its child (only the hidden inbox line before it).
  const body = /<body\b[^>]*>/.exec(html)
  assert.ok(/class="e-body"/.test(body[0]), at('the body is e-body'))
  const article = /<div\b[^>]*role="article"[^>]*>/.exec(html)
  assert.ok(article, at('the article wrapper'))
  const between = html.slice(body.index + body[0].length, article.index).replace(/<div style="display:none;[^"]*">[\s\S]*?<\/div>/, '')
  assert.equal(between.trim(), '', at('the article wrapper is the body\'s child'))
  assert.match(html, /\.e-body > div\[role="article"\]\{background:#111111/, at('the dark rule for the wrapper'))
}

const render = (email, opts = {}) => renderGuestEmail({ brand: BRAND, look: null, ...email }, { strict: true, ...opts })

// ── Tests ───────────────────────────────────────────────────

test('every built-in compiles strict with its sample and keeps the email-safe rules', async () => {
  assert.ok(KIND_LIST.length >= 4)
  for (const kind of KIND_LIST) {
    const { subject, preheader, design } = kind.builtIn
    assert.ok(!hasErrors(designProblems(design, kind, { subject, preheader, brand: BRAND })), kind.id + ' built-in has no errors')
    for (const scheme of ['auto', 'light', 'dark']) {
      const out = await render({ kind, design, subject, preheader, fields: kind.sample.fields, details: kind.sample.details }, { scheme })
      assert.deepEqual(out.errors, [], kind.id)
      if (scheme === 'auto') checkHtml(out.html, { subject: out.subject, label: kind.id })
      assert.ok(out.text.length > 0 && !/<[a-z]/i.test(out.text), kind.id + ' plain text')
    }
  }
})

test('every block type in every place it may sit compiles strict, in the design and in the look', async () => {
  const kind = kindOf('booking.confirmation')
  const details = [
    ...kind.sample.details,
    { type: 'lines', lines: [{ qty: 2, name: 'Pad thai', amount: '19.00', sub: ['No egg'] }], totals: [{ label: 'Total', amount: '19.00', kind: 'total' }] },
    { type: 'card', label: 'Balance', value: '20.00', caption: 'Gift card' },
  ]
  const lookErrors = lookProblems(LOOK, { brand: BRAND }).filter(p => p.level === 'error')
  assert.deepEqual(lookErrors, [], 'the look has no errors')
  assert.deepEqual([...new Set([...LOOK.header, ...LOOK.footer].map(x => x.type))].sort(), [...LOOK_TYPES].sort())
  for (const [i, design] of EVERY.entries()) {
    const problems = designProblems(design, kind, { subject: 'Hi {guest_name}', preheader: 'Fish & chips', brand: BRAND })
    assert.ok(!hasErrors(problems), 'design ' + i + ': ' + JSON.stringify(problems.filter(p => p.level === 'error')))
    const out = await render({ kind, design, subject: 'Hi {guest_name}', preheader: 'Fish & chips', look: LOOK, fields: kind.sample.fields, details })
    assert.deepEqual(out.errors, [])
    checkHtml(out.html, { subject: out.subject, label: 'design ' + i })
    // Each block made it in: the pictures of every place it may sit.
    for (const where of i === 0 ? ['top', 'col1', 'head'] : ['top-col2a', 'top-col2b', 'foot-col2a']) {
      assert.ok(out.html.includes('https://cdn.test/' + where + '.png'), 'design ' + i + ' has the picture in ' + where)
    }
  }
  // The block lists the design covers are the registry's.
  assert.deepEqual([...new Set(EVERY.flatMap(d => d.blocks.map(x => x.type)))].sort(), [...BLOCK_TYPES].sort())
})

test('a 60-line order stays under 90 KB, and each compile after MJML has loaded takes under 200 ms', async () => {
  const kind = kindOf('booking.confirmation')
  const lines = Array.from({ length: 60 }, (_, i) => ({ qty: 1 + (i % 3), name: 'Dish number ' + (i + 1) + ' with a longer name', amount: (9.5 + i).toFixed(2), sub: i % 2 ? ['No egg', 'Extra chilli'] : [] }))
  const details = [{ type: 'lines', lines, totals: [{ label: 'Subtotal', amount: '1000.00' }, { label: 'VAT', amount: '166.67' }, { label: 'Total', amount: '1000.00', kind: 'total' }] }]
  const out = await render({ kind, ...kind.builtIn, fields: kind.sample.fields, details })
  assert.ok(out.bytes < CLIP_WARN_BYTES, 'under 90 KB: ' + out.bytes)
  assert.ok(!out.problems.some(p => p.code === 'size'))

  const markups = [
    ...KIND_LIST.map(k => designToMjml({ kind: k, ...k.builtIn, brand: BRAND, fields: k.sample.fields, details: k.sample.details }).mjml),
    ...EVERY.map(d => designToMjml({ kind, design: d, subject: 'Hi', preheader: '', look: LOOK, brand: BRAND, fields: kind.sample.fields, details: kind.sample.details }).mjml),
    designToMjml({ kind, ...kind.builtIn, brand: BRAND, fields: kind.sample.fields, details }).mjml,
  ]
  await compileEmail(markups[0], { strict: true })
  for (const m of markups) {
    const t0 = performance.now()
    await compileEmail(m, { strict: true })
    const ms = performance.now() - t0
    assert.ok(ms < 200, 'a compile took ' + Math.round(ms) + ' ms')
  }
})

test('compileEmail: strict throws on markup MJML refuses, soft gives the HTML with the errors', async () => {
  const bad = '<mjml><mj-body><mj-section><mj-column><mj-text foo="bar">x</mj-text></mj-column></mj-section></mj-body></mjml>'
  await assert.rejects(compileEmail(bad, { strict: true }), err => err.statusCode === 500 && err.errors.length > 0 && /could not be drawn/.test(err.message))
  const soft = await compileEmail(bad, { strict: false })
  assert.ok(soft.html.includes('x'))
  assert.ok(soft.errors.length > 0 && soft.errors.every(e => typeof e === 'string'))
})

test('an email over 90 KB gets the size warning', async () => {
  const kind = kindOf('booking.confirmation')
  const long = 'Words '.repeat(300)
  const design = { v: 1, blocks: Array.from({ length: 38 }, () => b('text', { doc: richText(long) })) }
  const out = await render({ kind, design, subject: 'Long', preheader: '', fields: kind.sample.fields, details: [] })
  assert.ok(out.bytes > CLIP_WARN_BYTES)
  assert.ok(out.problems.some(p => p.level === 'warning' && p.code === 'size'))
})

test('buildMime with a plain-text part: multipart/alternative, text/plain first', () => {
  const mime = buildMime({ from: { name: 'Thai', email: 'a@thai.test' }, to: 'b@guest.test', subject: 'Hi', html: '<p>Hi</p>', text: 'Hi' })
  const plain = mime.indexOf('Content-Type: text/plain; charset=UTF-8')
  const html = mime.indexOf('Content-Type: text/html; charset=UTF-8')
  assert.ok(mime.includes('Content-Type: multipart/alternative;'))
  assert.ok(plain > 0 && html > plain)
  const without = buildMime({ from: { email: 'a@thai.test' }, to: 'b@guest.test', subject: 'Hi', html: '<p>Hi</p>' })
  assert.ok(!without.includes('multipart/alternative') && !without.includes('text/plain'))
})
