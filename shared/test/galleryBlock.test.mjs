// The Gallery block's words and buttons over its pictures (shared/galleryBlock.js,
// 5 Dec 2026): what to draw for a picture, the band's look, the editor's
// cleaning, the links the publish check reads, and the check itself.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  galleryOverlay, galleryOverlayLook, galleryIconSvg, galleryIconKey, galleryIconLabel,
  cleanOverlays, overlayFor, galleryLinks, GALLERY_ICONS, OVERLAY_TEXT_MAX,
} from '../galleryBlock.js'
import { checkSite } from '../publishCheck.js'

const pic = (id, extra = {}) => ({ id, url: '/uploads/t/media/' + id + '.png', filename: id + '.png', alt_text: '', ...extra })

test('a picture with words and a link: the words, the link drawn, the icon and what it says', () => {
  const data = { overlays: { p1: { text: '  Our   Pad Thai  ', link: 'tel:0123 456', icon: 'phone', label: '' } } }
  assert.deepEqual(galleryOverlay(data, pic('p1')), { text: 'Our Pad Thai', href: 'tel:0123456', icon: 'phone', label: 'Call us' })
  const own = { overlays: { p1: { text: '', link: '#modal/book', icon: 'calendar', label: 'Book for this dish' } } }
  assert.deepEqual(galleryOverlay(own, pic('p1')), { text: '', href: '#modal/book', icon: 'calendar', label: 'Book for this dish' })
})

test('nothing set: nothing drawn; Show captions puts the alt text, else the file name, in its place', () => {
  assert.equal(galleryOverlay({}, pic('p1')), null)
  assert.equal(galleryOverlay({ overlays: { p2: { text: 'Other' } } }, pic('p1')), null, 'another picture\'s words')
  assert.equal(galleryOverlay({ show_captions: true }, pic('p1', { alt_text: 'Pad Thai with prawns' })).text, 'Pad Thai with prawns')
  assert.equal(galleryOverlay({ show_captions: true }, pic('p1')).text, 'p1.png')
  const own = { show_captions: true, overlays: { p1: { text: 'Its own words' } } }
  assert.equal(galleryOverlay(own, pic('p1', { alt_text: 'Alt' })).text, 'Its own words', 'its own words win')
  assert.equal(galleryOverlay(own, pic('p1')).href, null, 'no link, no button')
})

test('a link that may not be opened is no button; an unknown icon is the arrow; words are cut', () => {
  for (const bad of ['javascript:alert(1)', '//evil.example/x', 'data:text/html,hi', '"><script>']) {
    const o = galleryOverlay({ overlays: { p1: { text: 'Hi', link: bad } } }, pic('p1'))
    assert.equal(o.href, null, bad)
  }
  assert.equal(galleryOverlay({ overlays: { p1: { link: 'javascript:alert(1)' } } }, pic('p1')), null, 'nothing left to draw')
  assert.equal(galleryOverlay({ overlays: { p1: { link: '/p/menu', icon: 'nope' } } }, pic('p1')).icon, 'arrow')
  assert.equal(galleryOverlay({ overlays: { p1: { link: '/p/menu', icon: 'constructor' } } }, pic('p1')).icon, 'arrow', 'never a key every object has')
  assert.equal(galleryOverlay({ overlays: { p1: { link: 'example.com/menu' } } }, pic('p1')).href, 'https://example.com/menu')
  assert.equal(galleryOverlay({ overlays: { p1: { text: 'x'.repeat(500) } } }, pic('p1')).text.length, OVERLAY_TEXT_MAX)
  assert.equal(galleryOverlay({ overlays: { constructor: { text: 'Hi' } } }, pic('constructor')).text, 'Hi', 'an id is only ever its own entry')
  assert.equal(galleryOverlay({ overlays: [] }, pic('p1')), null, 'a list is not overlays')
})

test('the icons: a known key, a label, and svg markup that holds only the fixed shapes', () => {
  assert.equal(galleryIconKey('bag'), 'bag')
  assert.equal(galleryIconKey(undefined), 'arrow')
  assert.equal(galleryIconLabel('calendar'), 'Book a table')
  for (const i of GALLERY_ICONS) {
    const svg = galleryIconSvg(i.key, 20)
    assert.match(svg, /^<svg [^>]*width="20" height="20"[^>]*aria-hidden="true"[^>]*>.*<\/svg>$/, i.key)
    assert.doesNotMatch(svg, /<script|on\w+=/i, i.key)
  }
  assert.match(galleryIconSvg('arrow', 9999), /width="64"/, 'kept to a sane size')
})

test('the band\'s look: style and size chosen, shade and medium otherwise; the button is a finger wide', () => {
  const shade = galleryOverlayLook({})
  assert.match(shade.bar.background, /linear-gradient/)
  assert.equal(shade.text['font-size'], '15px')
  assert.equal(shade.button.width, '44px')
  assert.equal(shade.button.height, '44px')
  assert.equal(shade.bar['pointer-events'], 'none', 'a tap on the words opens the picture')
  assert.equal(shade.button['pointer-events'], 'auto')
  const light = galleryOverlayLook({ overlay_style: 'light', overlay_size: 'lg' })
  assert.equal(light.bar.color, '#111')
  assert.equal(light.text['font-size'], '18px')
  assert.equal(galleryOverlayLook({ overlay_style: 'toString' }).bar.background, shade.bar.background, 'an unknown style is the shade')
})

test('cleanOverlays: empty pictures go, an icon picked before its link stays, lengths are cut', () => {
  const out = cleanOverlays({
    a: { text: '', link: '', icon: 'arrow', label: '' },
    b: { text: 'Hi ', link: '', icon: 'arrow' },
    c: { text: '', link: '', icon: 'bag' },
    d: { text: 'x'.repeat(300), link: ' /p/menu ', icon: 'zzz', label: 'y'.repeat(300) },
    e: null,
  })
  assert.deepEqual(Object.keys(out), ['b', 'c', 'd'])
  assert.equal(out.b.text, 'Hi ', 'typing keeps its spaces')
  assert.equal(out.d.text.length, OVERLAY_TEXT_MAX)
  assert.equal(out.d.link, '/p/menu')
  assert.equal(out.d.icon, 'arrow')
  assert.equal(out.d.label.length, 60)
  assert.deepEqual(cleanOverlays(null), {})
  assert.deepEqual(overlayFor({}, 'x'), { text: '', link: '', icon: 'arrow', label: '' })
})

test('galleryLinks: only the pictures the gallery shows', () => {
  const data = { overlays: { p1: { link: '#nowhere' }, gone: { link: '#also-nowhere' } } }
  assert.deepEqual(galleryLinks(data, [pic('p1'), pic('p2')]), ['#nowhere'])
  assert.deepEqual(galleryLinks(data, undefined), [])
})

test('the publish check: a shown picture\'s button that goes nowhere is an error; a picture not shown is not', () => {
  const unit = (blocks, items) => ({
    place: { label: 'Home page', section: 'tenant-page', venue_id: null, page_id: null },
    kind: 'home', path: '/', blocks, ctx: { gallery_items_by_block: { g1: items } }, venue_slug: null,
  })
  const site = units => ({ units, homeBlocks: units[0].blocks, tenantPages: [], venues: [], venuePages: {}, locationBlocks: {}, siteDescription: 'A site' })
  const blocks = [{ id: 'g1', type: 'gallery', data: { source: 'items', item_ids: ['p1'], overlays: {
    p1: { text: 'Ours', link: '#nowhere' },
    gone: { text: 'Left the gallery', link: '#also-nowhere' },
  } } }]
  const r = checkSite(site([unit(blocks, [pic('p1', { alt_text: 'Ours' })])]))
  const broken = r.errors.filter(x => x.code === 'broken_link')
  assert.equal(broken.length, 1, JSON.stringify(r.errors))
  assert.match(broken[0].text, /a part of this page called nowhere/)
  assert.equal(broken[0].block_id, 'g1', 'Go to block finds the gallery')
  assert.doesNotMatch(JSON.stringify(r.errors), /also-nowhere/)

  const fine = [{ id: 'g1', type: 'gallery', data: { overlays: { p1: { link: 'tel:0123' } } } }]
  assert.equal(checkSite(site([unit(fine, [pic('p1', { alt_text: 'Ours' })])])).errors.length, 0)
})

test('galleryColumnsAt: the columns set, two at 800 px or under, one at 500 or under', async () => {
  const { galleryColumnsAt, GALLERY_BREAKS } = await import('../galleryBlock.js')
  assert.deepEqual(GALLERY_BREAKS, { two: 800, one: 500 })
  assert.equal(galleryColumnsAt(4, 1200), 4)
  assert.equal(galleryColumnsAt(4, 800), 2)
  assert.equal(galleryColumnsAt(3, 501), 2)
  assert.equal(galleryColumnsAt(3, 500), 1)
  assert.equal(galleryColumnsAt(9, 0), 4, 'unknown width: as set, kept to 2 to 4')
  assert.equal(galleryColumnsAt(undefined, 0), 3)
})
