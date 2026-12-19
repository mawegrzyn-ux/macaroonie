import { test } from 'node:test'
import assert from 'node:assert/strict'
import { webLink, typedLink, siteLink, scriptJson, sameOriginPath } from '../links.js'

test('webLink: only http and https addresses can be opened', () => {
  assert.equal(webLink('https://example.com/a?b=1'), 'https://example.com/a?b=1')
  assert.equal(webLink('  http://example.com  '), 'http://example.com')
  assert.equal(webLink('HTTPS://EXAMPLE.COM'), 'HTTPS://EXAMPLE.COM')
  for (const bad of ['javascript:alert(1)', 'JavaScript:alert(1)', ' javascript:alert(1)', 'data:text/html,hi', 'ftp://x.y', '//x.y', 'https://a b', 'https://', '', null, undefined]) {
    assert.equal(webLink(bad), null, String(bad))
  }
})

test('typedLink: what an editor stores for a link typed in', () => {
  assert.equal(typedLink('https://example.com/a'), 'https://example.com/a')
  assert.equal(typedLink('  example.com/menu?x=1 '), 'https://example.com/menu?x=1', 'a bare address gets https://')
  assert.equal(typedLink('www.thai-house.co.uk'), 'https://www.thai-house.co.uk')
  assert.equal(typedLink('mailto:hello@example.com'), 'mailto:hello@example.com')
  assert.equal(typedLink('tel:+441234567890'), 'tel:+441234567890')
  assert.equal(typedLink('/menu'), '/menu', 'a page of the site')
  assert.equal(typedLink('{{manage_link}}'), null, 'a placeholder only where asked')
  assert.equal(typedLink('{{ manage_link }}', { tokens: true }), '{{manage_link}}', 'stored tidied')
  assert.equal(typedLink('/menu', { paths: false }), null)
  assert.equal(typedLink('mailto:a@b.c', { mail: false }), null)
  for (const bad of ['javascript:alert(1)', 'data:text/html,hi', '//evil.com', 'two words.com', 'notalink', 'ftp://x.y', 'mailto://x', '', null, '{{bad token}}']) {
    assert.equal(typedLink(bad, { tokens: true }), null, String(bad))
  }
})

test('siteLink: what a link on the website may be', () => {
  for (const good of ['#reservations', '#modal/about', '#modal/about:menu', '/p/about#menu', '/#hours', '/locations/soho/order',
    'https://example.com/a?b=1', 'mailto:hello@example.com', 'tel:+441234567890', '#']) {
    assert.equal(siteLink(good), good, good)
  }
  assert.equal(siteLink('  #menu '), '#menu')
  assert.equal(siteLink('example.com/menu'), 'https://example.com/menu', 'a bare address gets https://')
  assert.equal(siteLink('tel:+44 20 7946 0000'), 'tel:+442079460000', 'a phone number typed with spaces')
  assert.equal(siteLink('mailto:a@b.com?subject=Table booking'), 'mailto:a@b.com?subject=Table%20booking')
  assert.equal(siteLink('/my page'), null, 'a space in a page address is a mistake')
  for (const bad of ['javascript:alert(1)', 'JAVASCRIPT:alert(1)', ' javascript:alert(document.cookie)', 'vbscript:x',
    'data:text/html,<b>hi</b>', '//evil.example.com', 'mailto://x', 'menu', '# two words', 'java script:x', '', null, undefined,
    '#</script><script>alert(1)</script>', '/p/a"onmouseover=x', '/a\\b', '#`x`']) {
    assert.equal(siteLink(bad), null, String(bad))
  }
})

test('scriptJson: JSON that can never end the script it sits in', () => {
  const out = scriptJson({ name: '</script><script>alert(1)</script>', n: 2 })
  assert.ok(!out.includes('<'), out)
  assert.deepEqual(JSON.parse(out), { name: '</script><script>alert(1)</script>', n: 2 })
  assert.equal(scriptJson(undefined), 'null')
  assert.equal(scriptJson('a<b'), '"a\\u003cb"')
})


test('sameOriginPath: only a path of this site comes back (the page to go back to after sign-in)', () => {
  const O = 'https://office.macaroonie.test'
  assert.equal(sameOriginPath('/rota?venue=1#today', O), '/rota?venue=1#today')
  assert.equal(sameOriginPath('/', O), '/')
  assert.equal(sameOriginPath(O + '/cash-recon?week=2026-12-14', O), '/cash-recon?week=2026-12-14', 'a whole address on this site: its path')
  assert.equal(sameOriginPath('/bookings', 'http://localhost:5173'), '/bookings', 'http on a computer of its own')
  assert.equal(sameOriginPath('/%5C%5Cevil.example', O), '/%5C%5Cevil.example', 'an encoded backslash is only a path')
  // Paths that only collapse to //host come back with one slash: still this site.
  assert.equal(sameOriginPath('/.//evil.example/x', O), '/evil.example/x')
  assert.equal(sameOriginPath('/a/..//evil.example', O), '/evil.example')
  assert.equal(sameOriginPath('/./\\evil.example', O), '/evil.example')
  for (const bad of ['//evil.example', '//evil.example/rota', '/\\evil.example', '\\\\evil.example', '\\/evil.example',
    '/\t/evil.example', '/\n/evil.example', ' //evil.example', 'https://evil.example/x', 'HTTPS://EVIL.EXAMPLE',
    'http://office.macaroonie.test/x', 'https://office.macaroonie.test:8443/x', 'https://office.macaroonie.test@evil.example/',
    'https://office.macaroonie.test:443@evil.example/', 'https://evil.example\\@office.macaroonie.test/',
    'javascript:alert(1)', 'data:text/html,hi', 'blob:' + O + '/0b8f', '', null, undefined, 42, { toString: () => '/rota' }]) {
    assert.equal(sameOriginPath(bad, O), null, JSON.stringify(String(bad)))
  }
  for (const origin of ['', 'null', 'file:///tmp/x', 'not an origin', null]) {
    assert.equal(sameOriginPath('/rota', origin), null, String(origin))
  }
  // What the sign-in return checked before (admin/src/main.jsx): a leading
  // slash. Both of these passed it and left the site.
  const before = to => !!to && to !== '/' && to.startsWith('/')
  assert.ok(before('//evil.example') && before('/\\evil.example'))
})
