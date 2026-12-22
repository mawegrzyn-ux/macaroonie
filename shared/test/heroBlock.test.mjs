// The hero's look (shared/heroBlock.js), drawn by the site's hero.eta and
// the builder's HeroCanvas; the theme's accent font (shared/fonts.js
// themeFonts()) and Accent as a block font (shared/headingBlock.js blockFont()).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { heroLayout, HERO_SIZES, HERO_ACCENT_CSS } from '../heroBlock.js'
import { blockFont, THEME_FONT_VARS, headingLayout } from '../headingBlock.js'
import { ctaLayout } from '../ctaBlock.js'
import { themeFonts, themeFontName, isScriptFont, accentFontStyle, fontStack, googleFontsUrl, ACCENT_FONT_DEFAULT } from '../fonts.js'

test('the theme\'s fonts: heading and body fall back to the site\'s font then Inter; the accent font is Caveat unless it is on the list', () => {
  assert.deepEqual(themeFonts(undefined), { heading: 'Inter', body: 'Inter', accent: 'Caveat' })
  assert.deepEqual(themeFonts({}, 'Fraunces'), { heading: 'Fraunces', body: 'Fraunces', accent: 'Caveat' })
  assert.deepEqual(themeFonts({ heading_font: 'Lora', body_font: 'Karla', script_font: 'Playfair Display' }),
    { heading: 'Lora', body: 'Karla', accent: 'Playfair Display' })
  assert.equal(themeFonts({ script_font: "Caveat'; } body { x" }).accent, ACCENT_FONT_DEFAULT, 'only a known name goes into the page\'s CSS')
  assert.equal(themeFonts({ script_font: '  ' }).accent, 'Caveat')
  assert.equal(isScriptFont('Caveat'), true)
  assert.equal(isScriptFont('Lora'), false)
  assert.equal(accentFontStyle('Caveat'), 'normal', 'handwriting stands upright')
  assert.equal(accentFontStyle('Lora'), 'italic')
  assert.equal(fontStack('Caveat'), "'Caveat', cursive")
})

test('a block\'s font: the part\'s theme font, any of the three theme fonts, a font from the list or the group\'s own', () => {
  assert.deepEqual(blockFont('', 'var(--f-body)'), { family: 'var(--f-body)', google: null })
  assert.deepEqual(blockFont('@script', 'var(--f-heading)'), { family: 'var(--f-script)', google: null })
  assert.deepEqual(blockFont('@heading', 'var(--f-body)'), { family: 'var(--f-heading)', google: null })
  assert.deepEqual(blockFont('@body', 'var(--f-heading)'), { family: 'var(--f-body)', google: null })
  assert.deepEqual(blockFont('Lora', 'var(--f-heading)'), { family: "'Lora', serif", google: 'Lora' })
  assert.deepEqual(blockFont('Not a font;}', 'var(--f-heading)'), { family: 'var(--f-heading)', google: null })
  assert.deepEqual(blockFont('constructor', 'var(--f-heading)'), { family: 'var(--f-heading)', google: null })
  // A group's own font: drawn by name, its @font-face on the page (shared/brandFonts.js), never asked of Google.
  assert.deepEqual(blockFont('Acme Sans', 'var(--f-heading)'), { family: "'Acme Sans', sans-serif", google: null })
  assert.deepEqual(Object.keys(THEME_FONT_VARS), ['@heading', '@body', '@script'])
  // The Heading block and the CTA strip take Accent too.
  assert.equal(headingLayout({ font_family: '@script' }).styles.heading['font-family'], 'var(--f-script)')
  assert.equal(ctaLayout({ text_font: '@script' }).styles.sub['font-family'], 'var(--f-script)')
})

test('hero defaults: the theme\'s fonts and heading weight, the size every hero had, accent words in the accent font', () => {
  const h = heroLayout({ heading: 'Hi' })
  const s = h.styles
  assert.equal(h.heading, 'Hi')
  assert.equal(h.headingHtml, null)
  assert.deepEqual(h.fonts, [])
  assert.equal(s.heading['font-family'], 'var(--f-heading)')
  assert.equal(s.heading['font-size'], HERO_SIZES.md)
  assert.equal(HERO_SIZES.md, 'clamp(32px, 5vw, 64px)')
  assert.equal(s.heading['font-weight'], 'var(--fw-heading, 700)')
  assert.equal(s.heading['--hero-em-font'], 'var(--f-script)')
  assert.equal(s.heading['--hero-em-style'], 'var(--f-script-style, normal)', 'the page says how the accent font stands')
  assert.equal(s.eyebrow['font-family'], 'var(--f-body)')
  assert.equal(s.sub['font-family'], 'var(--f-body)')
  assert.equal(s.buttonPrimary['font-family'], 'var(--f-body)')
  assert.equal(s.section['min-height'], '520px')
  assert.equal(s.section['justify-content'], 'center')
  assert.match(HERO_ACCENT_CSS, /^\.hero-heading em\{font-family:var\(--hero-em-font\);/)
  assert.match(HERO_ACCENT_CSS, /font-weight:600;/, 'the accent words keep the weight they always had')
  assert.equal(s.inner.width, '100%', 'the words box is as wide as the container, so Left alignment shows')
})

test('hero fonts: each part its own, and the fonts it names to load', () => {
  const h = heroLayout({
    heading_html: 'Fresh <em>daily</em>', heading_font: 'Playfair Display', heading_size: 'xl', heading_weight: '300',
    heading_italic: true, heading_caps: true, accent_font: 'Lora', text_font: '@script', text_size: 'lg', text_italic: true,
    button_font: 'Caveat', button_caps: true,
  })
  const s = h.styles
  assert.equal(h.headingHtml, 'Fresh <em>daily</em>')
  assert.equal(h.heading, null)
  assert.deepEqual(h.fonts, ['Playfair Display', 'Lora', 'Caveat'])
  assert.equal(s.heading['font-family'], "'Playfair Display', serif")
  assert.equal(s.heading['font-size'], HERO_SIZES.xl)
  assert.equal(s.heading['font-weight'], '300')
  assert.equal(s.heading['font-style'], 'italic')
  assert.equal(s.heading['text-transform'], 'uppercase')
  assert.equal(s.heading['--hero-em-font'], "'Lora', serif")
  assert.equal(s.heading['--hero-em-style'], 'italic', 'words in a font that isn\'t handwriting lean, as written')
  assert.equal(s.eyebrow['font-family'], 'var(--f-script)')
  assert.equal(s.sub['font-family'], 'var(--f-script)')
  assert.equal(s.sub['font-style'], 'italic')
  assert.equal(s.buttonSecondary['font-family'], "'Caveat', cursive")
  assert.equal(s.buttonPrimary['text-transform'], 'uppercase')
  assert.equal(heroLayout({ accent_font: 'Caveat' }).styles.heading['--hero-em-style'], 'normal', 'handwriting stands upright')
  assert.equal(heroLayout({ accent_font: '@heading' }).styles.heading['--hero-em-style'], 'italic')
  // Unknown choices fall back.
  const odd = heroLayout({ heading_size: 'giant', heading_weight: 'heavy', text_size: 'x', height: 'tall', logo_size: 'huge' })
  assert.equal(odd.styles.heading['font-size'], HERO_SIZES.md)
  assert.equal(odd.styles.heading['font-weight'], 'var(--fw-heading, 700)')
  assert.equal(odd.styles.section['min-height'], '520px')
  assert.equal(odd.styles.logo.width, '240px')
})

test('hero colours: white words on a picture or colour of its own, the theme\'s on the page; buttons go only where the site can', () => {
  const plain = heroLayout({ ctas: [{ text: 'Book', link: '#reservations' }, { text: 'Menu', link: 'javascript:alert(1)', style: 'secondary' }] })
  assert.equal(plain.styles.heading.color, 'var(--c-text)')
  assert.equal(plain.styles.heading['--hero-em-colour'], 'var(--c-primary)')
  assert.equal(plain.styles.buttonPrimary.background, 'var(--c-primary)')
  assert.deepEqual(plain.buttons, [
    { text: 'Book', link: '#reservations', style: 'primary' },
    { text: 'Menu', link: '#', style: 'secondary' },
  ])
  const onPicture = heroLayout({ design: { bg: { type: 'gradient', from: 'primary', to: 'accent', angle: 135 } }, align: 'left' })
  assert.equal(onPicture.styles.heading.color, '#fff')
  assert.equal(onPicture.styles.heading['--hero-em-colour'], '#fff')
  assert.equal(onPicture.styles.buttonPrimary.background, '#fff')
  assert.equal(onPicture.styles.section['justify-content'], 'flex-start')
  assert.equal(onPicture.styles.inner['text-align'], 'left')
})

test('fonts load their italics on the website, where the font has them; a theme font choice as a name for the booking widget', () => {
  const upright = googleFontsUrl(['Inter', 'Fraunces'])
  assert.equal(upright, 'https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&family=Fraunces:opsz,wght@9..144,300;9..144,400;9..144,500;9..144,600;9..144,700;9..144,800&display=swap',
    'without italic the address is as before (the voucher print keeps its font files by it)')
  const ital = googleFontsUrl(['Lora', 'Caveat', 'Fraunces'], { italic: true })
  assert.match(ital, /family=Lora:ital,wght@0,400;0,500;0,600;0,700;1,400;1,500;1,600;1,700&/, 'upright tuples first, then italic, by weight')
  assert.match(ital, /family=Caveat:wght@400;500;600;700&/, 'a font with no italic is asked for none (Google would refuse the whole sheet)')
  assert.match(ital, /family=Fraunces:ital,opsz,wght@0,9\.\.144,300;.*;1,9\.\.144,800&/)
  assert.match(googleFontsUrl(['Space Grotesk', 'Manrope'], { italic: true }), /Space\+Grotesk:wght@.*Manrope:wght@/)
  const t = { heading_font: 'Lora', body_font: 'Karla', script_font: 'Caveat' }
  assert.equal(themeFontName('@heading', t), 'Lora')
  assert.equal(themeFontName('@body', t), 'Karla')
  assert.equal(themeFontName('@script', t), 'Caveat')
  assert.equal(themeFontName('@script', {}), 'Caveat', 'the accent font\'s default')
  assert.equal(themeFontName('@heading', {}, 'Rubik'), 'Rubik', 'the site\'s own font')
  assert.equal(themeFontName('Poppins', t), 'Poppins')
  assert.equal(themeFontName('', t), null, 'empty: the widget\'s own default')
  assert.equal(themeFontName('Acme Sans', t), 'Acme Sans', 'a group\'s own font')
  assert.equal(themeFontName('Comic Sans;}', t), null, 'only a font\'s name')
  assert.equal(themeFontName('@script', { script_font: 'Acme Script' }), 'Acme Script', 'a group\'s own accent font')
})

import { heroHeadingHtml } from '../heroBlock.js'

test('the hero heading edited in place keeps words, accent words and line breaks only', () => {
  assert.equal(heroHeadingHtml('Fresh <em>every</em> day'), 'Fresh <em>every</em> day')
  assert.equal(heroHeadingHtml('Fresh <i class="x">every</i><br/>day'), 'Fresh <em>every</em><br>day')
  assert.equal(heroHeadingHtml('<script>alert(1)</script>Hi <img src=x onerror=alert(1)>'), 'alert(1)Hi ')
  assert.equal(heroHeadingHtml('<em onclick="x()">a</em>'), '<em>a</em>')
  assert.equal(heroHeadingHtml('Fish & chips < 10 &amp; more'), 'Fish &amp; chips &lt; 10 &amp; more')
  assert.equal(heroHeadingHtml('<em>open'), '<em>open</em>', 'an open accent is closed')
  assert.equal(heroHeadingHtml('a</em>b'), 'ab', 'a stray close is dropped')
  assert.equal(heroHeadingHtml(null), '')
  // The layout draws it only when it has words; else the plain heading.
  assert.equal(heroLayout({ heading_html: '<em></em>', heading: 'Plain' }).heading, 'Plain')
  assert.equal(heroLayout({ heading_html: '<b>Big</b> <em>day</em>' }).headingHtml, 'Big <em>day</em>')
})
