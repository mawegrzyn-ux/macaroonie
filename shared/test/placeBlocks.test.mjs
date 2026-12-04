// The website's Find us and Contact blocks (shared/placeBlocks.js), used by
// find_us.eta, contact.eta and the page builder's canvases.
// Run: node --test shared/test/placeBlocks.test.mjs

import test from 'node:test'
import assert from 'node:assert/strict'
import { hasText, mapsEmbedSrc, directionsUrl, findUsContent, contactHasContent, contactSocials } from '../placeBlocks.js'

test('a cleared rich text field is not text', () => {
  assert.equal(hasText('<p></p>'), false)
  assert.equal(hasText('<p>&nbsp; </p>'), false)
  assert.equal(hasText(null), false)
  assert.equal(hasText('<p>Park behind</p>'), true)
  assert.equal(hasText('<p><img src="x.png"></p>'), true)
})

test('a pasted map iframe gives its src', () => {
  assert.equal(mapsEmbedSrc('<iframe src="https://maps.example/e?x=1" width="600"></iframe>'), 'https://maps.example/e?x=1')
  assert.equal(mapsEmbedSrc('https://maps.example/e'), 'https://maps.example/e')
  assert.equal(mapsEmbedSrc('<iframe width="600"></iframe>'), null)
  assert.equal(mapsEmbedSrc(''), null)
  assert.equal(mapsEmbedSrc('javascript:alert(1)'), null, 'only a web address goes in the frame')
  assert.equal(mapsEmbedSrc('<iframe src="javascript:alert(1)"></iframe>'), null)
  assert.equal(mapsEmbedSrc('<iframe src="https://maps.example/e?a=1&amp;b=2"></iframe>'), 'https://maps.example/e?a=1&b=2')
})

test('directions go to the address, else the pin', () => {
  assert.match(directionsUrl({ address_line1: '1 High St', city: 'Ware' }), /destination=1%20High%20St%2C%20Ware$/)
  assert.match(directionsUrl({ latitude: 51.8, longitude: -0.03 }), /destination=51\.8%2C-0\.03$/)
  assert.equal(directionsUrl({}), null)
})

test('find us has nothing to show with everything hidden, no map and cleared directions', () => {
  const c = { address_line1: '1 High St', phone: '01920', email: 'a@b.c' }
  assert.equal(findUsContent(c, {}).has, true)
  const hidden = findUsContent(c, { hide_address: true, hide_phone: true, hide_email: true, directions_html: '<p></p>' })
  assert.equal(hidden.has, false)
  assert.equal(hidden.directionsHtml, '')
  assert.equal(findUsContent({}, { directions_html: '<p>Park behind</p>' }).has, true)
  assert.equal(findUsContent({ google_maps_embed_url: 'https://maps.example/e' }, {}).has, true)
})

test('contact has something with a phone, an email or a social link', () => {
  assert.equal(contactHasContent({}), false)
  assert.equal(contactHasContent({ social_links: { instagram: '' } }), false)
  assert.equal(contactHasContent({ social_links: { instagram: 'https://instagram.com/x' } }), true)
  assert.equal(contactHasContent({ social_links: { instagram: 'javascript:alert(1)' } }), false, 'a link the site refuses shows nothing')
  assert.equal(contactHasContent({ phone: '01920' }), true)
  assert.deepEqual(contactSocials({ social_links: { tiktok: 'tiktok.com/@zqx', instagram: 'https://instagram.com/x', x: 'javascript:1' } }),
    [{ key: 'instagram', label: 'Instagram', url: 'https://instagram.com/x' }, { key: 'tiktok', label: 'TikTok', url: 'https://tiktok.com/@zqx' }],
    'in label order, usable links only, a bare address with https://')
})
