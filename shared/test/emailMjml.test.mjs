// A guest email's markup (shared/emailMjml.js; the email designer's spec 3.1,
// 3.3, 3.5, 3.6 and 7.1). No MJML here: designToMjml() only writes the markup,
// the compile is the API's.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { designToMjml, cleanValue, plainLine, DARK } from '../emailMjml.js'
import { kindFields, newBlock, richText } from '../emailDesign.js'

const KIND = {
  id: 'test.kind',
  venue: true,
  fields: kindFields([
    { key: 'guest_name', label: 'Guest name', type: 'text', example: 'Bob', group: 'Guest' },
    { key: 'manage_link', label: 'Manage link', type: 'link', example: 'https://x.test/m', group: 'Booking' },
    { key: 'allergy_note', label: 'Allergies', type: 'multiline', example: 'Nuts', group: 'Booking', maybe_empty: true },
  ]),
  detail_options: [{ key: 'show_notes', label: 'Notes', default: false }],
  details: 'optional',
}
const BRAND = {
  name: 'Thai & Co', legal_name: 'Thai Co Ltd', origin: 'https://thai.test', privacy_link: '/privacy', year: 2026,
  colours: { primary: '#7a1f3d', accent: '#f4a7b9', background: '#ffffff', surface: '#f4f4f5', text: '#1a1a1a', muted: '#666666', border: '#e5e7eb' },
  legal: ['Thai Co Ltd, registered in England 123'],
  logo_url: 'https://cdn.test/logo.png',
}
const HOSTILE = '<script>alert("x")</script> \'q\' [x](y) {manage_link} <mj-include path="/etc/passwd" /> <mj-raw>r</mj-raw>'
const b = (type, data = {}) => newBlock(type, data)

const DESIGN = {
  v: 1,
  blocks: [
    b('heading', { text: 'Thanks, {guest_name}' }),
    b('text', { doc: richText('Hello {guest_name}.\n\nAllergies: {allergy_note}') }),
    b('button', { label: 'Manage booking', link: '{manage_link}' }),
    b('button', { label: 'Our menu', link: '/menu', style: 'outline' }),
    b('divider'),
    b('details', { heading: 'Your booking', options: {} }),
    b('columns', { background: '#fdf6e3', columns: [{ id: 'c1', blocks: [b('text', { doc: richText('On cream') })] }, { id: 'c2', blocks: [b('heading', { text: 'Cream heading', colour: 'primary' })] }] }),
    b('columns', { background: 'none', columns: [{ id: 'c3', blocks: [b('text', { doc: richText('Plain section'), colour: 'muted' })] }] }),
  ],
}
const DETAILS = [
  { type: 'rows', rows: [{ label: 'Guests', value: '2' }, { label: 'Notes', value: 'Window', option: 'show_notes' }, { label: 'Empty', value: '' }] },
  { type: 'lines', lines: [{ qty: 1, name: 'Pad thai', amount: '9.50', sub: ['No egg'] }], totals: [{ label: 'Total', amount: '9.50', kind: 'total' }] },
  { type: 'card', label: 'Balance', value: '20.00', caption: 'Gift card' },
]
const FIELDS = { guest_name: HOSTILE, manage_link: 'https://thai.test/m/abc?x=1&y=2', allergy_note: '', venue_name: 'Soho', venue_address: '1 Road', venue_phone: '', venue_email: '' }
const draw = (over = {}) => designToMjml({ kind: KIND, design: DESIGN, subject: 'Hi {guest_name}', preheader: '', brand: BRAND, fields: FIELDS, details: DETAILS, ...over })

const styleOf = mjml => /<mj-style>([\s\S]*?)<\/mj-style>/.exec(mjml)[1]
const tags = (mjml, name) => mjml.match(new RegExp('<' + name + '\\b[^>]*>', 'g')) || []

test('values are printed as typed: escaped in the markup, never filled again or read as markup (E1, E2)', () => {
  const { mjml, text } = draw()
  assert.ok(!mjml.includes('<script'))
  assert.ok(mjml.includes('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &#39;q&#39; [x](y) {manage_link}'))
  assert.ok(!/<mj-include/i.test(mjml), 'no mj-include')
  assert.ok(mjml.includes('&lt;mj-include path=&quot;/etc/passwd&quot; /&gt;'))
  assert.ok(text.includes('Thanks, ' + HOSTILE), 'the plain text holds the value as typed')
  assert.ok(text.includes('Hello ' + HOSTILE + '.'))
  assert.ok(!text.includes('&lt;'))
  assert.ok(mjml.includes('href="https://thai.test/m/abc?x=1&amp;y=2"'), 'a link value escaped once')
  assert.ok(text.includes('Manage booking: https://thai.test/m/abc?x=1&y=2'))
  assert.ok(text.includes('Our menu: https://thai.test/menu'), 'a site path made absolute')
})

test('mj-raw holds only our metas', () => {
  const { mjml } = draw()
  const raws = mjml.match(/<mj-raw>[\s\S]*?<\/mj-raw>/g)
  assert.deepEqual(raws, ['<mj-raw><meta name="x-apple-disable-message-reformatting" /><meta name="color-scheme" content="light dark" /><meta name="supported-color-schemes" content="light dark" /></mj-raw>'])
  assert.ok(draw({ scheme: 'light' }).mjml.includes('<meta name="color-scheme" content="light" />'))
})

test('the subject and inbox line: plain text out, escaped where MJML prints them as they are (E4)', () => {
  const evil = '</div><b>x</b>'
  const r = draw({ subject: 'Fish & chips\nfor {guest_name}', preheader: 'See you {guest_name}', fields: { ...FIELDS, guest_name: evil } })
  assert.equal(r.subject, 'Fish & chips for ' + evil)
  assert.equal(r.preheader, 'See you ' + evil)
  assert.ok(r.mjml.includes('<mj-title>Fish &amp; chips for &lt;/div&gt;&lt;b&gt;x&lt;/b&gt;</mj-title>'))
  assert.ok(r.mjml.includes('<mj-preview>See you &lt;/div&gt;&lt;b&gt;x&lt;/b&gt;&#847;'))
  assert.ok(!r.mjml.includes('<b>x</b>'))
  assert.ok(!draw().mjml.includes('<mj-preview>'), 'no inbox line, no mj-preview')
  assert.equal(plainLine('a\tb\r\n{guest_name}', { guest_name: 'x'.repeat(300) }, { guest_name: { type: 'text' } }), ('a b ' + 'x'.repeat(300)).slice(0, 200))
})

test('a field the kind does not have prints nothing, even one every object inherits', () => {
  const field = key => ({ type: 'field', attrs: { key } })
  const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello ' }, field('constructor'), field('__proto__'), { type: 'text', text: 'end', marks: [{ type: 'link', attrs: { href: '{constructor}' } }] }] }] }
  const out = draw({ subject: 'Hi {constructor}', preheader: '{__proto__}', design: { v: 1, blocks: [b('heading', { text: 'Hello {constructor} and {__proto__}' }), b('text', { doc })] } })
  assert.equal(out.subject, 'Hi')
  assert.equal(out.preheader, '')
  for (const s of [out.mjml, out.text]) {
    assert.ok(!/function|native code|\[object Object\]/.test(s), s.slice(0, 200))
  }
  assert.match(out.text, /^Hello +and\n\nHello end/, out.text)
  assert.ok(out.problems.filter(p => p.code === 'field').length >= 3)
})

test('values: control characters out, line breaks only in a multiline field (E3)', () => {
  assert.equal(cleanValue('a\u0000b\u0007c\r\nd\te'), 'abc d e')
  assert.equal(cleanValue('a\r\nb', { type: 'multiline' }), 'a\nb')
  assert.equal(cleanValue(null), '')
  const r = draw({ fields: { ...FIELDS, allergy_note: 'Nuts\nand <shellfish>' } })
  assert.ok(r.mjml.includes('Allergies: Nuts<br>and &lt;shellfish&gt;'))
  assert.ok(r.text.includes('Allergies: Nuts\nand <shellfish>'))
})

test('an empty maybe_empty field leaves no trace (H13)', () => {
  const { mjml, text } = draw()
  assert.ok(!mjml.includes('Allergies'))
  assert.ok(!text.includes('Allergies'))
  const only = { v: 1, blocks: [b('heading', { text: 'Allergies: {allergy_note}' }), b('columns', { columns: [{ id: 'c', blocks: [b('button', { label: 'Note {allergy_note}', link: '/x' })] }] })] }
  const r = designToMjml({ kind: KIND, design: only, subject: 'S', brand: BRAND, fields: FIELDS })
  assert.ok(!r.mjml.includes('Allergies') && !r.mjml.includes('Note'))
  assert.ok(!r.mjml.includes('<mj-wrapper'), 'a body with nothing drawn has no card')
})

test('every mj-table is role="presentation"; no background-color="none"', () => {
  const { mjml } = draw({ design: { ...DESIGN, blocks: DESIGN.blocks.map(x => (x.type === 'details' ? { ...x, data: { ...x.data, options: { show_notes: true } } } : x)) } })
  const tables = tags(mjml, 'mj-table')
  assert.equal(tables.length, 3)
  for (const t of tables) assert.match(t, /role="presentation"/)
  assert.ok(!mjml.includes('background-color="none"'))
  assert.ok(mjml.includes('Window'), 'a row shown by its option')
  assert.ok(!draw().mjml.includes('Window'), 'a row hidden by its option default')
  assert.ok(!draw().mjml.includes('>Empty<'), 'an empty row left out')
})

test('a line or a total with an option shows only while the block has it on, as a row does', () => {
  const details = [{
    type: 'lines',
    lines: [{ qty: 1, name: 'Pad thai', amount: '9.50' }, { qty: 1, name: 'Staff meal', amount: '0.00', option: 'show_notes' }],
    totals: [{ label: 'Total', amount: '9.50', kind: 'total' }, { label: 'Includes VAT at 20%', amount: '1.58', kind: 'small', option: 'show_notes' }],
  }]
  const withOption = on => DESIGN.blocks.map(x => (x.type === 'details' ? { ...x, data: { ...x.data, options: { show_notes: on } } } : x))
  const off = draw({ details })
  for (const out of [off.mjml, off.text]) {
    assert.ok(out.includes('Pad thai') && out.includes('Total'), 'lines and totals without an option always show')
    assert.ok(!out.includes('Staff meal') && !out.includes('Includes VAT'), 'hidden by the option default')
  }
  const on = draw({ details, design: { ...DESIGN, blocks: withOption(true) } })
  for (const out of [on.mjml, on.text]) assert.ok(out.includes('Staff meal') && out.includes('Includes VAT at 20%'), 'shown with the option on')
  const offAgain = draw({ details, design: { ...DESIGN, blocks: withOption(false) } })
  assert.ok(!offAgain.text.includes('Includes VAT'), 'hidden with the option off')
})

test('a code part: its label above the code, the QR picture, the caption under it; escaped; no label, the code alone', () => {
  const part = { type: 'code', label: 'Your <b>code</b>', code: 'ABCD-EFGH', qr_url: 'https://thai.test/qr/x.png', caption: 'Keep it safe & sound' }
  const { mjml, text } = draw({ details: [part] })
  const at = s => mjml.indexOf(s)
  assert.ok(at('Your &lt;b&gt;code&lt;/b&gt;') > 0 && !mjml.includes('<b>code'), 'the label escaped')
  assert.ok(at('Your &lt;b&gt;code&lt;/b&gt;') < at('>ABCD-EFGH</p>') && at('>ABCD-EFGH</p>') < at('src="https://thai.test/qr/x.png"')
    && at('src="https://thai.test/qr/x.png"') < at('Keep it safe &amp; sound'), 'label, code, QR, caption in that order')
  assert.ok(text.includes('Your <b>code</b>: ABCD-EFGH\nKeep it safe & sound'), 'the plain text: the label before the code, the caption under it')
  const bare = draw({ details: [{ type: 'code', code: 'ABCD-EFGH' }] })
  assert.match(bare.text, /^ABCD-EFGH$/m, 'no label: the code on its own line')
  assert.ok(!bare.mjml.includes('Keep it safe'))
  assert.ok(!draw({ details: [{ ...part, code: ' ' }] }).mjml.includes('Your &lt;b&gt;code'), 'no code: the label goes with it')
})

test('a pre part: its lines as typed, spaces kept, escaped; a caption under it in the HTML and the plain text', () => {
  const out = draw({ details: [{ type: 'pre', text: 'A  <b>1</b>\nTOTAL  £2', caption: 'We don\'t keep it & that\'s <i>that</i>' }] })
  assert.ok(out.mjml.includes('A&nbsp;&nbsp;&lt;b&gt;1&lt;/b&gt;<br>TOTAL&nbsp;&nbsp;£2'))
  assert.ok(!out.mjml.includes('<i>that'), 'the caption escaped')
  assert.ok(out.mjml.indexOf('TOTAL') < out.mjml.indexOf('&amp; that'), 'the caption under the lines')
  assert.ok(out.text.includes('A  <b>1</b>\nTOTAL  £2\n\nWe don\'t keep it & that\'s <i>that</i>'))
  const blank = draw({ details: [{ type: 'pre', text: 'A', caption: '  ' }] }), none = draw({ details: [{ type: 'pre', text: 'A' }] })
  assert.equal(blank.text, none.text, 'a blank caption is no caption')
  assert.equal(blank.mjml, none.mjml)
})

test('dark rules: inside prefers-color-scheme for auto, unconditional for dark, none for light; each !important', () => {
  const auto = styleOf(draw().mjml)
  assert.match(auto, /@media \(prefers-color-scheme: dark\) \{\n\.e-body, \.e-body > div\[role="article"\]\{background:#111111 !important;background-color:#111111 !important;\}/)
  assert.ok(auto.includes('[data-ogsc] .e-text p'), 'Outlook.com rules')
  const dark = styleOf(draw({ scheme: 'dark' }).mjml)
  assert.ok(!dark.includes('@media'))
  assert.ok(dark.includes('.e-card, .e-card > table{background:' + DARK.card + ' !important'))
  const light = styleOf(draw({ scheme: 'light' }).mjml)
  assert.ok(!light.includes('.e-'), 'no dark rules in light')
  for (const css of [auto, dark, light]) {
    const decls = css.replace(/@media[^{]*\{/g, '').match(/\{[^{}]*\}/g).flatMap(x => x.slice(1, -1).split(';').filter(Boolean))
    for (const d of decls) assert.match(d, /!important$/, d)
  }
})

test('a class on every swapped element; .e-text h2, h3, p, li and a covered', () => {
  const { mjml } = draw()
  const css = styleOf(mjml)
  assert.match(mjml, /<mj-body[^>]*css-class="e-body"/)
  assert.match(mjml, /<mj-wrapper[^>]*css-class="e-card"/)
  for (const sel of ['.e-text h2', '.e-text h3', '.e-text p', '.e-text li', '.e-text a', '.e-rule p', '.e-table td', '.e-table .e-s', '.e-body > div[role="article"]']) assert.ok(css.includes(sel), sel)
  assert.ok(css.includes('[data-ogsc] .e-table .e-s{color:' + DARK.muted + ' !important;}'), 'an order line\'s sub-lines, Outlook.com too')
  // Every element in a details table that carries a colour of its own has a class the dark rules reach.
  for (const t of mjml.match(/<mj-table[\s\S]*?<\/mj-table>/g).filter(x => x.includes('e-table'))) {
    for (const el of t.match(/<(td|span)\b[^>]*style="[^"]*color:[^>]*>/g) || []) {
      if (/^<span/.test(el)) assert.match(el, /class="e-s"/, el)
    }
  }
  assert.match(mjml, /<span class="e-s" style="font-size:13px;color:#666666">No egg<\/span>/)
  const keep = mjml.slice(mjml.indexOf('css-class="e-keep"'), mjml.indexOf('</mj-section>', mjml.indexOf('css-class="e-keep"')))
  const outside = mjml.replace(keep, '')
  for (const t of tags(outside, 'mj-text')) assert.match(t, /css-class="e-text/, t)
  for (const t of tags(outside, 'mj-divider')) assert.match(t, /css-class="e-rule/, t)
  for (const t of tags(outside, 'mj-table')) assert.match(t, /css-class="e-(table|panel)"/, t)
  const outline = tags(mjml, 'mj-button').find(t => t.includes('background-color="transparent"'))
  assert.match(outline, /css-class="e-btn e-d\d+"/)
  const muted = tags(mjml, 'mj-text').find(t => t.includes('color="#666666"') && !t.includes('font-size="12px"'))
  const cls = /css-class="e-text (e-d\d+)"/.exec(muted)[1]
  assert.ok(css.includes('.e-text.' + cls + ' li{color:' + DARK.muted + ' !important;}'), 'muted text has its own dark colour')
})

test('a cream section keeps its own colours and dark text', () => {
  const { mjml } = draw({ scheme: 'dark' })
  const start = mjml.indexOf('<mj-section background-color="#fdf6e3" css-class="e-keep"')
  assert.ok(start > 0)
  const keep = mjml.slice(start, mjml.indexOf('</mj-section>', start))
  assert.ok(keep.includes('On cream') && keep.includes('Cream heading'))
  assert.ok(!keep.slice(keep.indexOf('>') + 1).includes('css-class'), 'nothing in it is swapped')
  assert.ok(keep.includes('color:#1a1a1a'), 'dark text on cream')
  assert.ok(!styleOf(mjml).includes('e-keep'))
})

test('an SVG logo is drawn as the brand name', () => {
  const look = { v: 1, header: [b('logo')], footer: [b('footer', { doc: richText('{brand}'), legal: true, privacy_link: true })] }
  const r = draw({ look, brand: { ...BRAND, logo_url: '/uploads/11111111-1111-1111-1111-111111111111/media/logo.svg' } })
  assert.ok(!r.mjml.includes('logo.svg'))
  assert.ok(r.mjml.includes('>Thai &amp; Co</a></p>'))
  assert.ok(r.text.startsWith('Thai & Co'))
  assert.deepEqual(r.problems.map(p => p.code), ['logo_svg'])
  const png = draw({ look })
  assert.match(png.mjml, /<mj-image src="https:\/\/cdn\.test\/logo\.png" alt="Thai &amp; Co"/)
  assert.ok(png.text.endsWith('Thai Co Ltd, registered in England 123\nPrivacy policy: https://thai.test/privacy'))
})

test('the built-in look: the location line, the legal lines and the privacy link', () => {
  const { mjml, text } = draw()
  assert.ok(text.endsWith('Soho - 1 Road\nThai Co Ltd, registered in England 123\nPrivacy policy: https://thai.test/privacy'))
  assert.ok(mjml.includes('href="https://thai.test/privacy"'))
  const noVenue = draw({ fields: { ...FIELDS, venue_address: '' } })
  assert.ok(!noVenue.text.includes('Soho'), 'a footer paragraph with an empty field is left out')
})

test('pure and synchronous, no MJML imported', () => {
  const r = draw()
  assert.equal(typeof r.mjml, 'string')
  assert.ok(r.mjml.startsWith('<mjml lang="en"><mj-head><mj-title>'))
  const src = readFileSync(new URL('../emailMjml.js', import.meta.url), 'utf8')
  assert.ok(!/from ['"]mjml/.test(src) && !/import\(/.test(src))
})

// Brand fonts (22 Dec 2026): the look's fonts, standard (Arial) unless it asks for the brand's.
import { emailFonts } from '../emailMjml.js'
import { normaliseLook, defaultLook } from '../emailDesign.js'

test('fonts: Arial unless the look asks for the brand\'s; a Google one linked, the group\'s own by @font-face, Arial behind both', () => {
  const brand = {
    name: 'Zq Kitchen',
    fonts: {
      heading: 'Lora', body: 'Acme Sans',
      faces: [{ family: 'Acme Sans', weight: 400, style: 'normal', format: 'woff2', url: 'https://zq.macaroonie.com/uploads/t/fonts/a.woff2' }],
    },
  }
  assert.equal(normaliseLook(defaultLook()).fonts, 'standard')
  assert.equal(normaliseLook({ ...defaultLook(), fonts: 'brand' }).fonts, 'brand')
  assert.equal(normaliseLook({ ...defaultLook(), fonts: 'comic' }).fonts, 'standard')
  assert.deepEqual(emailFonts({ fonts: 'standard' }, brand), { body: 'Arial, Helvetica, sans-serif', heading: 'Arial, Helvetica, sans-serif', head: '' })
  const f = emailFonts({ fonts: 'brand' }, brand)
  assert.equal(f.body, "'Acme Sans', Arial, Helvetica, sans-serif")
  assert.equal(f.heading, "'Lora', Arial, Helvetica, sans-serif")
  assert.match(f.head, /<mj-font name="Lora" href="https:\/\/fonts\.googleapis\.com\/css2\?family=Lora[^"]*" \/>/)
  assert.match(f.head, /<mj-style>@font-face\{font-family:"Acme Sans";src:url\("https:\/\/zq\.macaroonie\.com\/uploads\/t\/fonts\/a\.woff2"\) format\("woff2"\)/)
  assert.ok(!/Acme/.test(f.head.split('<mj-style>')[0]), 'the group\'s own font is never asked of Google')
  // The whole email: the brand's fonts in its head and its text, the standard look untouched.
  const look = { ...defaultLook(), fonts: 'brand' }
  const out = designToMjml({ design: { v: 1, blocks: [] }, subject: 'Hi', look, brand })
  assert.ok(out.mjml.includes('<mj-font name="Lora"') && out.mjml.includes('@font-face{font-family:"Acme Sans"'))
  assert.ok(out.mjml.includes('font-family="&#39;Acme Sans&#39;, Arial, Helvetica, sans-serif"') || out.mjml.includes("font-family=\"'Acme Sans', Arial"))
  const plain = designToMjml({ design: { v: 1, blocks: [] }, subject: 'Hi', look: defaultLook(), brand })
  assert.ok(!plain.mjml.includes('Acme') && !plain.mjml.includes('mj-font'))
})
