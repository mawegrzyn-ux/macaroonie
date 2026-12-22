// The CTA strip's look (shared/ctaBlock.js), drawn by the site's
// cta_strip.eta and the builder's CtaStripCanvas.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { ctaLayout, ctaIconSrc, CTA_ICONS, CTA_DEFAULTS } from '../ctaBlock.js'
import { HEADING_SIZES, headingLayout } from '../headingBlock.js'

test('defaults: the theme\'s fonts, centred, no icon or picture, the theme\'s button corners', () => {
  const c = ctaLayout({})
  assert.equal(c.visual, 'none')
  assert.equal(c.iconPlace, null)
  assert.equal(c.align, 'center')
  assert.deepEqual(c.fonts, [])
  assert.equal(c.styles.heading['font-family'], 'var(--f-heading)')
  assert.equal(c.styles.sub['font-family'], 'var(--f-body)')
  assert.equal(c.styles.buttonPrimary['font-family'], 'var(--f-body)')
  assert.equal(c.styles.heading['font-size'], HEADING_SIZES.md)
  assert.equal(c.styles.buttonPrimary['border-radius'], 'var(--btn-r, 4px)')
  assert.equal(c.styles.section.background, undefined, 'the wrapper paints it (the Design tab)')
  assert.equal(c.styles.section['padding-top'], 'var(--blk-pt, 48px)')
  assert.equal(c.styles.buttonPrimary.background, 'var(--c-primary)', 'on the page colours, a brand button')
  assert.equal(c.styles.inner['max-width'], '780px')
  assert.equal(CTA_DEFAULTS.ctas[0].link, '#reservations')
})

test('a built-in icon is a mask in a colour that reads on the band, turned to face the heading on the right', () => {
  const c = ctaLayout({ visual: 'icon', icon: 'star-anise', icon_place: 'sides' })
  assert.equal(c.visual, 'icon')
  assert.equal(c.iconPlace, 'sides')
  assert.equal(c.iconIsOwn, false)
  assert.equal(c.iconSrc, '/template-assets/onethai/icons/icon-star-anise.png')
  assert.match(c.styles.iconSide.mask, /url\('\/template-assets\/onethai\/icons\/icon-star-anise\.png'\)/)
  assert.equal(c.styles.iconSide['-webkit-mask'], c.styles.iconSide.mask)
  assert.equal(c.styles.iconSide['background-color'], 'var(--c-primary)', 'on the page colours, the brand colour')
  const brand = ctaLayout({ visual: 'icon', icon: 'star-anise', design: { scheme: 'brand' } })
  assert.equal(brand.styles.iconAbove['background-color'], 'var(--c-text)', 'on a scheme, its text colour')
  assert.deepEqual([brand.styles.buttonPrimary.background, brand.styles.buttonPrimary.color], ['var(--c-text)', 'var(--c-bg)'])
  const picture = ctaLayout({ visual: 'icon', icon: 'star-anise', design: { bg: { type: 'image', image_url: '/uploads/a.jpg' } } })
  assert.equal(picture.styles.iconAbove['background-color'], '#fff', 'on a picture with no scheme, white')
  assert.equal(picture.styles.buttonPrimary.color, 'var(--c-primary)')
  assert.equal(c.styles.iconSideRight.transform, 'scaleX(-1)')
  assert.equal(c.styles.headingInRow.margin, '0')
  assert.equal(c.styles.headingInRow['overflow-wrap'], 'anywhere', 'a word breaks only when wider than the row')
  // Either side: at most a sixth of the row, and never squeezed by a long heading.
  assert.equal(c.styles.iconSide.width, 'min(64px, 16%)')
  assert.equal(c.styles.iconSide.flex, '0 0 auto')
  assert.equal(c.styles.iconSide['min-width'], '24px')
  assert.equal(ctaLayout({ visual: 'icon', icon_size: 'lg' }).styles.iconAbove.width, '96px', 'above: the size chosen')
})

test('what shows: the words, the buttons with words, an icon either side only with a heading', () => {
  const c = ctaLayout({ heading: '  Book now ', subheading: ' ', ctas: [{ text: ' Go ', link: '#reservations' },
    { text: '  ', link: '/menu' }, null, { text: 'Menu', style: 'secondary' }] })
  assert.equal(c.heading, 'Book now')
  assert.equal(c.text, '')
  assert.deepEqual(c.buttons, [{ text: 'Go', link: '#reservations', style: 'primary' }, { text: 'Menu', link: '#', style: 'secondary' }])
  assert.equal(c.has, true)
  assert.equal(ctaLayout({ heading: '', subheading: '', ctas: [{ text: ' ' }] }).has, false, 'nothing to show')
  assert.equal(ctaLayout({ ctas: [{ text: 'Go', link: 'javascript:alert(1)' }] }).buttons[0].link, '#', 'a link the site refuses goes nowhere')
  assert.equal(ctaLayout({ heading: '', subheading: 'Hi', ctas: 'nope' }).has, true)
  assert.equal(ctaLayout({ visual: 'icon', icon_place: 'sides', heading: 'Hi' }).iconPlace, 'sides')
  assert.equal(ctaLayout({ visual: 'icon', icon_place: 'sides', heading: ' ' }).iconPlace, 'above', 'no heading: above the text')
  assert.equal(ctaLayout({ visual: 'icon', icon_place: 'middle', heading: 'Hi' }).iconPlace, 'above')
  assert.equal(ctaLayout({ heading: 'Hi' }).iconPlace, null)
})

test('keys every object has are not choices', () => {
  const c = ctaLayout({ visual: 'icon', icon: 'constructor', icon_size: 'valueOf', design: { scheme: 'toString' },
    heading_size: 'constructor', text_size: '__proto__', heading_font: 'constructor', heading: 'Hi' })
  assert.equal(ctaIconSrc('constructor'), null)
  assert.equal(c.visual, 'none')
  assert.equal(c.styles.section.color, 'var(--c-text)', 'an unknown scheme is none')
  assert.equal(c.styles.heading['font-size'], HEADING_SIZES.md)
  assert.equal(c.styles.sub['font-size'], 'calc(var(--fs-base, 16px) * 1.1)')
  assert.equal(c.styles.heading['font-family'], 'var(--f-heading)')
  assert.equal(ctaLayout({ visual: 'icon', icon_size: 'toString' }).styles.iconAbove.width, '64px')
})

test('your own icon wins, as it is and never turned; a bad address or key draws none', () => {
  const own = ctaLayout({ visual: 'icon', icon: 'chilli', icon_url: '/uploads/t/logo.png', icon_place: 'sides' })
  assert.equal(own.iconIsOwn, true)
  assert.equal(own.iconSrc, '/uploads/t/logo.png')
  assert.equal(own.styles.iconSideRight.transform, undefined)
  assert.equal(own.styles.iconSide.mask, undefined)
  const bad = ctaLayout({ visual: 'icon', icon: 'chilli', icon_url: 'javascript:alert(1)' })
  assert.equal(bad.iconIsOwn, false, 'a refused address falls back to the built-in icon')
  assert.equal(bad.iconSrc, ctaIconSrc('chilli'))
  assert.equal(ctaLayout({ visual: 'icon', icon: 'nope' }).visual, 'none')
  assert.equal(ctaLayout({ visual: 'none', icon: 'chilli' }).iconSrc, null, 'the icon shows only when chosen')
})

test('a picture beside the text: wider, on the side asked; a bad address draws a plain strip', () => {
  const left = ctaLayout({ visual: 'image', image_url: '/uploads/t/room.jpg', image_side: 'left' })
  assert.equal(left.visual, 'image')
  assert.equal(left.imageUrl, '/uploads/t/room.jpg')
  assert.equal(left.imageFirst, true)
  assert.equal(left.styles.inner['max-width'], 'var(--cw, 1100px)')
  assert.equal(ctaLayout({ visual: 'image', image_url: 'https://cdn.example.com/a.jpg' }).imageFirst, false)
  for (const bad of ['javascript:alert(1)', 'data:image/png;base64,AAAA', '//evil.example.com/a.jpg', '']) {
    const c = ctaLayout({ visual: 'image', image_url: bad })
    assert.equal(c.visual, 'none', bad)
    assert.equal(c.imageUrl, null, bad)
  }
  assert.equal(ctaLayout({ visual: 'icon', image_url: '/uploads/a.jpg' }).imageUrl, null, 'only when Picture is chosen')
  assert.equal(ctaLayout({ visual: 'image', image_url: '/u/a.jpg', image_alt: ' Our room ' }).imageAlt, 'Our room')
  // The builder keeps the picture's layout while the picture is still to come.
  const waiting = ctaLayout({ visual: 'image' }, { preview: true })
  assert.equal(waiting.visual, 'image')
  assert.equal(waiting.imageUrl, null)
  assert.equal(waiting.styles.inner['max-width'], 'var(--cw, 1100px)')
  assert.equal(ctaLayout({ visual: 'image', container: 'wide' }).styles.inner['max-width'], '1100px')
})

test('fonts: each part its own, a picked font loads once, a group\'s own font is drawn but not asked of Google, anything else falls back to the theme', () => {
  const c = ctaLayout({ heading_font: 'Caveat', text_font: '@heading', button_font: 'Caveat', heading_size: 'xl',
    heading_weight: '300', heading_italic: true, heading_caps: true, text_size: 'lg', text_italic: true, button_caps: true })
  assert.equal(c.styles.heading['font-family'], "'Caveat', cursive")
  assert.equal(c.styles.sub['font-family'], 'var(--f-heading)')
  assert.equal(c.styles.buttonSecondary['font-family'], "'Caveat', cursive")
  assert.deepEqual(c.fonts, ['Caveat'])
  assert.deepEqual(c.fontNames, { heading: 'Caveat', text: null, button: 'Caveat' })
  assert.equal(c.styles.heading['font-size'], HEADING_SIZES.xl)
  assert.equal(c.styles.heading['font-weight'], '300')
  assert.equal(c.styles.heading['font-style'], 'italic')
  assert.equal(c.styles.heading['text-transform'], 'uppercase')
  assert.equal(c.styles.sub['font-style'], 'italic')
  assert.equal(c.styles.sub['font-size'], 'calc(var(--fs-base, 16px) * 1.35)')
  assert.equal(c.styles.buttonPrimary['text-transform'], 'uppercase')
  const odd = ctaLayout({ heading_font: 'Comic Sans;}', heading_size: 'giant', heading_weight: '950', text_font: '@body' })
  assert.equal(odd.styles.heading['font-family'], 'var(--f-heading)')
  assert.equal(odd.styles.heading['font-size'], HEADING_SIZES.md)
  assert.equal(odd.styles.heading['font-weight'], 'var(--fw-heading, 700)')
  assert.equal(odd.styles.sub['font-family'], 'var(--f-body)')
  assert.deepEqual(odd.fonts, [])
  assert.equal(ctaLayout({ heading_font: '@body' }).styles.heading['font-family'], 'var(--f-body)')
  // The same font rule as the Heading block.
  assert.equal(headingLayout({ font_family: 'Comic Sans;}' }).styles.heading['font-family'], 'var(--f-heading)')
  const own = ctaLayout({ heading_font: 'Acme Sans' })
  assert.equal(own.styles.heading['font-family'], "'Acme Sans', sans-serif")
  assert.deepEqual(own.fonts, [], 'a group\'s own font has its @font-face on the page, never a Google address')
  assert.equal(headingLayout({ font_family: 'Acme Sans' }).styles.heading['font-family'], "'Acme Sans', sans-serif")
  assert.equal(headingLayout({ font_family: 'Caveat' }).styles.heading['font-family'], "'Caveat', cursive")
})

test('alignment moves the text, the buttons and an icon above', () => {
  const r = ctaLayout({ align: 'right', visual: 'icon', icon: 'spoon' })
  assert.equal(r.styles.body['text-align'], 'right')
  assert.equal(r.styles.buttons['justify-content'], 'flex-end')
  assert.equal(r.styles.iconAbove.margin, '0 0 16px auto')
  assert.equal(ctaLayout({ align: 'left' }).styles.headingRow['justify-content'], 'flex-start')
  assert.equal(ctaLayout({ align: 'sideways' }).align, 'center')
})

test('every built-in icon has its picture and a name', () => {
  const dir = fileURLToPath(new URL('../../api/public', import.meta.url))
  const keys = new Set()
  for (const ic of CTA_ICONS) {
    assert.ok(ic.label, ic.key)
    assert.ok(!keys.has(ic.key), 'one key each: ' + ic.key)
    keys.add(ic.key)
    assert.ok(existsSync(dir + ctaIconSrc(ic.key)), ic.file)
  }
  assert.ok(keys.has(CTA_DEFAULTS.icon))
  assert.equal(ctaLayout({ visual: 'icon', icon: 'spoon' }).iconKey, 'spoon')
  assert.equal(ctaLayout({ visual: 'icon', icon: 'spoon', icon_url: '/u/me.png' }).iconKey, null, 'your own icon is in use')
})
