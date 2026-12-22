import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  normaliseDesign, schemeColours, blockStyle, blockBaseCss, backgroundCss, backgroundImageUrl, blockClass,
  designContrast, onColour, whiteWords, withPicture, siteColours, MOBILE_MAX,
} from '../blockStyle.js'
import { contrast } from '../themeKit.js'

const THEME = siteColours({ theme: { colors: { primary: '#630812', accent: '#f4a7b9', background: '#ffffff', text: '#1a1a1a' } } })

test('the design keeps known keys within limits; nothing set is an empty design', () => {
  assert.deepEqual(normaliseDesign(null), {})
  assert.deepEqual(normaliseDesign({ scheme: 'toString', bg: { type: 'constructor' }, extra: 1 }), {})
  assert.deepEqual(normaliseDesign({ scheme: 'dark' }), { scheme: 'dark' })
  assert.deepEqual(normaliseDesign({ bg: { type: 'colour', colour: 'surface' } }).bg, { type: 'colour', colour: 'surface' })
  assert.deepEqual(normaliseDesign({ bg: { type: 'colour', colour: '#ABC' } }).bg, { type: 'colour', colour: '#aabbcc' })
  assert.equal(normaliseDesign({ bg: { type: 'colour', colour: 'red; x' } }).bg, undefined)
  assert.deepEqual(normaliseDesign({ bg: { type: 'gradient', angle: 7 } }).bg,
    { type: 'gradient', from: 'primary', to: 'accent', angle: 135 })
  const img = normaliseDesign({ bg: { type: 'image', image_url: '/uploads/a.jpg', focal: [1.4, -2], overlay: { colour: 'text', opacity: 3 } } }).bg
  assert.deepEqual(img, { type: 'image', image_url: '/uploads/a.jpg', focal: [1, 0], overlay: { colour: 'text', opacity: 0.9 } })
  assert.equal(normaliseDesign({ bg: { type: 'image', image_url: null } }).bg, undefined, 'a picture not picked yet draws nothing')
  assert.equal(normaliseDesign({ bg: { type: 'image', image_url: '/uploads/a.jpg', overlay: { opacity: 0 } } }).bg.overlay, undefined)
  assert.deepEqual(normaliseDesign({ space: { top: 3, bottom: '9', mobile: { top: 0, bottom: null } } }).space,
    { top: 3, mobile: { top: 0 } })
  assert.equal(normaliseDesign({ space: { top: 2.5 } }).space, undefined)
  assert.deepEqual(normaliseDesign({ visibility: { devices: ['mobile', 'tv'] } }).visibility, { devices: ['mobile'] })
  assert.equal(normaliseDesign({ visibility: { devices: [] } }).visibility, undefined, 'shown on no device is shown on both')
  assert.equal(normaliseDesign({ visibility: { devices: ['desktop', 'mobile'] } }).visibility, undefined)
})

test('a background picture is a site path or a web address that cannot end the CSS url()', () => {
  assert.equal(backgroundImageUrl('/uploads/t/a.jpg'), '/uploads/t/a.jpg')
  assert.equal(backgroundImageUrl('https://cdn.example.com/a.jpg?w=2'), 'https://cdn.example.com/a.jpg?w=2')
  assert.equal(backgroundImageUrl('example.com/a.jpg'), 'https://example.com/a.jpg')
  for (const bad of ['javascript:alert(1)', '/a.jpg") ; x', '//evil.com/a.jpg', 'data:image/png;base64,x', '/a\\b.jpg', '/a<b>.jpg']) {
    assert.equal(backgroundImageUrl(bad), null, bad)
  }
  assert.equal(backgroundImageUrl('https://x.com/photo_(1).jpg'), 'https://x.com/photo_%281%29.jpg', 'brackets as their codes')
  assert.equal(backgroundImageUrl("/a'.jpg"), '/a%27.jpg')
  assert.equal(backgroundCss({ type: 'image', image_url: '/u/a.jpg', focal: [0.25, 0.8] }), 'url("/u/a.jpg") 25% 80% / cover no-repeat')
  assert.equal(backgroundCss({ type: 'image', image_url: '/u/a.jpg', focal: [0.5, 0.5], overlay: { colour: '#000000', opacity: 0.4 } }),
    'linear-gradient(rgba(0, 0, 0, 0.4), rgba(0, 0, 0, 0.4)), url("/u/a.jpg") 50% 50% / cover no-repeat')
  assert.match(backgroundCss({ type: 'image', image_url: '/u/a.jpg', focal: [0.5, 0.5], overlay: { colour: 'primary', opacity: 0.3 } }),
    /color-mix\(in srgb, var\(--c-primary\) 30%, transparent\)/)
  assert.equal(backgroundCss({ type: 'gradient', from: 'background', to: '#112233', angle: 90 }), 'linear-gradient(90deg, var(--c-bg), #112233)')
})

test('schemes: Light is the theme; Dark, Brand and Accent have words that read on them', () => {
  assert.equal(schemeColours('light', THEME).bg, '#ffffff')
  assert.equal(schemeColours('light', THEME).onPrimary, null, 'the page keeps its own button ink')
  for (const k of ['dark', 'brand', 'accent']) {
    const s = schemeColours(k, THEME)
    assert.ok(contrast(s.text, s.bg) >= 4.5, k + ' text')
    assert.ok(contrast(s.primary, s.bg) >= 3 || s.primary === s.text, k + ' primary')
    assert.ok(contrast(s.onPrimary, s.primary) >= 3, k + ' button ink')
  }
  assert.equal(schemeColours('brand', THEME).bg, '#630812')
  assert.equal(schemeColours('brand', THEME).text, '#ffffff', 'the page colour when it reads')
  assert.equal(schemeColours('brand', THEME).primary, '#f4a7b9', 'the accent when the primary is the background')
  assert.equal(schemeColours('dark', THEME).bg, '#1a1a1a', 'a near-black text colour is the dark background')
  const darkTheme = siteColours({ theme: { colors: { background: '#0b0b0b', text: '#eeeeee' } } })
  assert.equal(schemeColours('dark', darkTheme).bg, '#0b0b0b', 'a dark page is its own dark scheme')
  assert.equal(schemeColours('dark', { primary: 'nope' }).bg, '#1a1a1a', 'a colour that is not a code falls back to the default')
})

test('the wrapper: a scheme sets the theme variables and paints; spacing and phones are variables', () => {
  const b = blockStyle({ scheme: 'brand', space: { top: 4, bottom: 0, mobile: { top: 1 } }, visibility: { devices: ['desktop'] } }, THEME)
  assert.equal(b.css['--c-bg'], '#630812')
  assert.equal(b.css.color, 'var(--c-text)')
  assert.equal(b.css.background, 'var(--c-bg)')
  assert.equal(b.css['--blk-bg'], 'transparent', 'a section with its own background lets the wrapper show')
  assert.equal(b.css['--blk-pt-d'], 'var(--boxed-step-4)')
  assert.equal(b.css['--blk-pb-d'], '0px')
  assert.equal(b.css['--blk-pt-m'], 'var(--boxed-step-1)')
  assert.equal(b.css['--blk-pb-m'], undefined)
  assert.deepEqual(b.attrs, { 'data-bg': 'scheme', 'data-hide': 'mobile' })
  assert.equal(blockStyle({ scheme: 'light' }, THEME).css['--c-on-primary'], 'initial',
    'Light inside a coloured block drops its button ink, back to the page\'s')
  const plain = blockStyle(undefined, THEME)
  assert.deepEqual(plain.css, {})
  assert.deepEqual(plain.attrs, {})
  const pic = blockStyle({ bg: { type: 'image', image_url: '/u/a.jpg' } }, THEME)
  assert.equal(pic.attrs['data-bg'], 'image')
  assert.equal(pic.css['--c-bg'], undefined, 'a picture alone keeps the theme colours')
  assert.equal(blockStyle({ visibility: { devices: ['mobile'] } }, THEME).attrs['data-hide'], 'desktop')
})

test('the page-wide rules: each wrapper starts afresh; phones follow the window on the site, the preview in the builder', () => {
  const site = blockBaseCss()
  assert.match(site, /^\.blk\{--blk-bg:initial;--blk-pt-d:initial;/)
  assert.match(site, new RegExp('@media \\(max-width: ' + MOBILE_MAX + 'px\\)\\{\\.blk\\{--blk-pt:var\\(--blk-pt-m,var\\(--blk-pt-d\\)\\);'))
  // !important: a Minimum height writes display:flex on the wrapper itself.
  assert.match(site, /\.blk\[data-hide="mobile"\]\{display:none!important\}\}/)
  assert.match(site, /@media \(min-width: 701px\)\{\.blk\[data-hide="desktop"\]\{display:none!important\}\}$/)
  const preview = blockBaseCss({ preview: true })
  assert.doesNotMatch(preview, /@media/)
  assert.match(preview, /\[data-preview="mobile"\] \.blk\{--blk-pt:var\(--blk-pt-m,var\(--blk-pt-d\)\)/)
  assert.match(preview, /\[data-preview="mobile"\] \.blk\[data-hide="mobile"\]>:not\(\.blk-note\)/)
  assert.doesNotMatch(preview, /display:none/, 'the builder fades, never hides')
})

test('contrast, colour and the class', () => {
  assert.equal(designContrast({}, THEME), null)
  assert.ok(designContrast({ scheme: 'dark' }, THEME) >= 4.5)
  assert.ok(designContrast({ bg: { type: 'colour', colour: 'accent' } }, THEME) < 4.5 + 10)
  assert.ok(designContrast({ bg: { type: 'colour', colour: '#1a1a1a' } }, THEME) < 1.5, 'dark words on a dark colour')
  assert.equal(designContrast({ bg: { type: 'image', image_url: '/u/a.jpg' } }, THEME), null)
  assert.equal(onColour({ scheme: 'brand' }), true)
  assert.equal(onColour({ scheme: 'light', bg: { type: 'image', image_url: '/u/a.jpg' } }), false)
  assert.equal(onColour({ bg: { type: 'gradient' } }), true)
  assert.equal(onColour({ bg: { type: 'colour', colour: 'surface' } }), false)
  assert.equal(onColour(undefined), false)
  assert.equal(blockClass('a1-b_2'), 'blk-a1-b_2')
  assert.equal(blockClass('x"}<y', 'q'), 'blk-xy')
  assert.equal(blockClass(null, 'r1'), 'blk-r1')
})

test('white words: the hero and the CTA strip on a picture or gradient with no scheme; contrast measured with them', () => {
  assert.equal(whiteWords({ bg: { type: 'gradient' } }), true)
  assert.equal(whiteWords({ bg: { type: 'image', image_url: '/u/a.jpg' } }), true)
  assert.equal(whiteWords({ scheme: 'dark', bg: { type: 'gradient' } }), false, 'a scheme gives its own colours')
  assert.equal(whiteWords({ bg: { type: 'colour', colour: 'primary' } }), false)
  const grad = { bg: { type: 'gradient', from: 'primary', to: 'accent', angle: 135 } }
  assert.ok(designContrast(grad, THEME, 'hero') >= 4.5, 'white on the middle of the brand gradient reads')
  assert.ok(designContrast(grad, THEME, 'text') < 4.5, 'dark words on it do not')
  assert.equal(designContrast({ scheme: 'dark' }, THEME, 'hero'), designContrast({ scheme: 'dark' }, THEME, 'text'), 'a scheme: the same words for every block')
})

test('a picture background: a first picture is centred and shaded; a new one keeps the focal point and shade', () => {
  assert.deepEqual(withPicture({ scheme: 'dark' }, '/u/a.jpg'),
    { scheme: 'dark', bg: { type: 'image', image_url: '/u/a.jpg', focal: [0.5, 0.5], overlay: { colour: '#000000', opacity: 0.4 } } })
  const set = { bg: { type: 'image', image_url: '/u/a.jpg', focal: [0.2, 0.8] } }
  assert.deepEqual(withPicture(set, '/u/b.jpg').bg, { type: 'image', image_url: '/u/b.jpg', focal: [0.2, 0.8] }, 'a shade taken off stays off')
  assert.deepEqual(withPicture({ bg: { type: 'image', image_url: null } }, '/u/b.jpg').bg.overlay, { colour: '#000000', opacity: 0.4 }, 'Picture chosen, none picked: a first picture')
  assert.deepEqual(withPicture(set, null).bg, { type: 'image', image_url: null })
  assert.deepEqual(withPicture(undefined, '/u/c.jpg').bg.focal, [0.5, 0.5])
})

// Step D2: colours of parts, type and the box.
import { designContrasts, designFonts, blockCssClass, OWN_FONT_BLOCKS } from '../blockStyle.js'

test('D2: colours of parts, type and box keep known values only', () => {
  assert.deepEqual(normaliseDesign({
    colours: { heading: 'nope', text: 'red;x', button: { fg: '#FFF' }, card: '' },
    type: { heading: { weight: 450, case: 'lower', size: 'huge', font: 'Comic Sans"; } body {' }, text: { size: 'constructor', font: 'constructor' } },
    box: { border: { width: 3 }, radius: 'x', width: 'full', shadow: 'toString', min_height: 'screen' },
  }), { colours: { button: { fg: '#ffffff' } }, box: { min_height: 'screen' } })
  assert.deepEqual(normaliseDesign({ box: { border: { width: 4, colour: 'nope' } } }).box, { border: { width: 4, colour: 'border' } })
  assert.equal(normaliseDesign({ box: { border: { width: 0, colour: 'text' } } }).box, undefined, 'no border width is no border')
  assert.deepEqual(normaliseDesign({ type: { heading: { font: '@script', weight: '700' }, text: { font: 'Lora' } } }).type,
    { heading: { font: '@script', weight: 700 }, text: { font: 'Lora' } })
  // A group's own font (shared/brandFonts.js) is a font's name like Google's.
  assert.deepEqual(normaliseDesign({ type: { heading: { font: 'Acme Sans' } } }).type, { heading: { font: 'Acme Sans' } })
})

test('D2: the wrapper names what is set in data-set and writes the variables the page-wide rules read', () => {
  const { css, attrs } = blockStyle({
    colours: { heading: 'accent', text: '#333333', link: 'primary', button: { bg: '#ffff00' }, card: 'surface' },
    type: { heading: { font: 'Lora', size: 'lg', weight: 800, case: 'upper' }, text: { font: '@script', size: 'sm' } },
    box: { border: { width: 2 }, radius: 'md', shadow: 'sm', width: 'narrow', min_height: 'screen' },
  }, THEME)
  assert.equal(attrs['data-set'], 'heading link button hfont hsize hweight hupper tfont tsize')
  assert.equal(css['--blk-heading'], 'var(--c-accent)')
  assert.equal(css['--c-text'], '#333333')
  assert.match(css['--c-muted'], /^color-mix\(in srgb, #333333 72%/)
  assert.equal(css['--blk-btn-bg'], '#ffff00')
  assert.equal(css['--blk-btn-fg'], '#111111', 'dark words on a yellow button')
  assert.equal(css['--blk-card'], 'var(--c-surface)')
  assert.equal(css['--f-heading'], "'Lora', serif")
  assert.equal(css['--fw-heading'], '800')
  assert.equal(css['--f-body'], 'var(--f-script)')
  assert.equal(css.border, '2px solid var(--c-border)')
  assert.equal(css['border-radius'], '16px')
  assert.equal(css.overflow, 'hidden')
  assert.match(css['max-width'], /^min\(720px, /)
  assert.equal(css['margin-left'], 'auto')
  assert.equal(css['min-height'], '100vh')
  // Square corners don't clip; sentence case is its own flag.
  const sq = blockStyle({ box: { radius: 'none' }, type: { heading: { case: 'none' } } }, THEME)
  assert.equal(sq.css.overflow, undefined)
  assert.equal(sq.attrs['data-set'], 'hcase')
  // A scheme starts headings, links and buttons at its colours, with nothing in data-set.
  const dark = blockStyle({ scheme: 'dark' }, THEME)
  assert.equal(dark.css['--blk-btn-bg'], 'var(--c-primary)')
  assert.equal(dark.attrs['data-set'], undefined)
  // The page-wide rules: !important over the partials' inline styles; outline buttons keep a clear background.
  const base = blockBaseCss()
  assert.match(base, /\.blk\[data-set~="heading"\] :is\(h1,h2,h3,h4,h5,h6\)\{color:var\(--blk-heading\)!important\}/)
  assert.match(base, /\[data-set~="button"\] \[data-btn="2"\]\{background:transparent!important/)
  assert.match(base, /\[data-set~="link"\] a:not\(\[data-btn\]\)/)
})

test('D2: fonts to load, the CSS class, and the blocks with their own fonts', () => {
  assert.deepEqual(designFonts({ type: { heading: { font: 'Lora' }, text: { font: '@body' } } }), ['Lora'])
  assert.deepEqual(designFonts(null), [])
  assert.equal(blockCssClass('.my-class  blk-x 2bad hello,hello world four'), 'my-class hello world')
  assert.equal(blockCssClass('a"><script>'), 'ascript')
  assert.equal(blockCssClass(''), '')
  assert.ok(OWN_FONT_BLOCKS.has('hero') && !OWN_FONT_BLOCKS.has('text'))
})

test('D2: contrast of each part that was set', () => {
  const low = designContrasts({ colours: { heading: '#eeeeee', link: '#630812', button: { bg: '#ffff00', fg: '#ffffff' } } }, THEME, 'text')
  assert.deepEqual(low.map(x => x.part), ['heading', 'link', 'button'])
  assert.ok(low.find(x => x.part === 'heading').ratio < 4.5)
  assert.ok(low.find(x => x.part === 'link').ratio > 4.5)
  assert.ok(low.find(x => x.part === 'button').ratio < 4.5)
  // Button words worked out for the button read well.
  assert.ok(designContrasts({ colours: { button: { bg: '#ffff00' } } }, THEME, 'text')[0].ratio > 4.5)
  // Words: only once a scheme, a background or their colour is set.
  assert.deepEqual(designContrasts({}, THEME, 'text'), [])
  assert.equal(designContrasts({ colours: { text: '#dddddd' } }, THEME, 'text')[0].part, 'text')
  assert.ok(designContrast({ colours: { text: '#dddddd' } }, THEME, 'text') < 4.5)
  // A picture: words not measured.
  assert.deepEqual(designContrasts({ bg: { type: 'image', image_url: '/uploads/a.jpg' }, colours: { text: '#dddddd' } }, THEME, 'text'), [])
})

test('D2 review: no variable is set to itself, or two to each other', () => {
  const t = blockStyle({ colours: { text: 'text' } }, THEME).css
  assert.equal(t['--c-text'], undefined, 'Text keeps the scheme\'s or the theme\'s')
  assert.match(t['--c-muted'], /var\(--c-text\)/)
  assert.equal(t.color, 'var(--c-text)')
  const m = blockStyle({ colours: { text: 'muted' } }, THEME).css
  assert.equal(m['--c-text'], 'var(--c-muted)')
  assert.equal(m['--c-muted'], undefined)
  const sw = blockStyle({ type: { heading: { font: '@body' }, text: { font: '@heading' } } }, THEME).css
  assert.equal(sw['--f-heading'], undefined)
  assert.equal(sw['--f-body'], undefined)
  assert.equal(sw['--blk-hf'], 'var(--f-body)')
  assert.equal(sw['--blk-tf'], 'var(--f-heading)')
  const own = blockStyle({ type: { heading: { font: '@heading' }, text: { font: 'Lora' } } }, THEME).css
  assert.equal(own['--f-heading'], undefined)
  assert.equal(own['--f-body'], "'Lora', serif")
  assert.equal(own['font-family'], 'var(--blk-tf)')
  for (const css of [t, m, sw, own]) {
    for (const [k, v] of Object.entries(css)) assert.ok(!(k.startsWith('--') && String(v).includes('var(' + k + ')')), k + ': ' + v)
  }
  assert.match(blockBaseCss(), /\[data-set~="hfont"\] :is\(h1,h2,h3,h4,h5,h6\)\{font-family:var\(--blk-hf\)!important\}/)
})
