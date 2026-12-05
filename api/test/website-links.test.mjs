// Links on the tenant's website are checked before they are drawn
// (siteLink() in shared/links.js, rule 18): a javascript: or data: link typed
// into a button, a menu, the banner or a social link never reaches the page.
// The booking widget takes its confirmation text and buttons from its own
// address, which anyone can write: what it puts in its script and style can't
// end them, its confirmation text from the address keeps plain formatting
// only and its buttons' links are checked.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp, getApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { systemSql } from '../src/config/db.js'
import { env } from '../src/config/env.js'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'

let ids, owner, filled

const site = { host: 'zqx-links.' + env.PUBLIC_ROOT_DOMAIN }
async function get(url, headers = site) {
  const app = await getApp()
  const res = await app.inject({ method: 'GET', url, headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, ...headers } })
  return { status: res.statusCode, body: res.body }
}
const BAD = 'javascript:alert(1)'

before(async () => {
  ids = await resetAndSeed()
  filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  await ok(owner.patch('/api/website/tenant-site', { is_published: true, site_name: 'Zqx Links', subdomain_slug: 'zqx-links' }))
})
after(closeApp)

test('a social link or the banner\'s link the site can\'t draw is refused on the way in', async () => {
  const social = await owner.patch('/api/website/tenant-site', { social_links: { instagram: BAD } })
  assert.equal(social.status, 400, social.body)
  const banner = await owner.patch('/api/website/tenant-site', { banner_enabled: true, banner_text: 'Zqx news', banner_link_url: 'data:text/html,hi' })
  assert.equal(banner.status, 400, banner.body)
  await ok(owner.patch('/api/website/tenant-site', { social_links: { instagram: 'instagram.com/zqx', facebook: '' } }))
  const saved = await ok(owner.get('/api/website/tenant-site'))
  assert.equal(saved.social_links.instagram, 'https://instagram.com/zqx', 'a bare address is taken with https://')
  await ok(owner.patch('/api/website/tenant-site', { banner_enabled: true, banner_text: 'Zqx news', banner_link_url: '#menu' }))
})

test('no typed link the site refuses reaches the page: buttons, menus, cards, banner and social links', async () => {
  await ok(owner.patch('/api/website/tenant-site', { home_blocks: [
    { id: 'hd', type: 'header', data: { links: [{ label: 'Zqx bad nav', url: BAD }, { label: 'Zqx menu nav', url: '#menu' }], cta: { text: 'Zqx book', url: 'JavaScript:alert(2)' } } },
    { id: 'h1', type: 'hero', data: { heading: 'Zqx hero', ctas: [{ text: 'Zqx hero bad', link: BAD, style: 'primary' }, { text: 'Zqx hero good', link: '/p/about#menu', style: 'secondary' }] } },
    { id: 'c1', type: 'cta_strip', data: { heading: 'Zqx strip', ctas: [{ text: 'Zqx strip bad', link: ' javascript:alert(3)' }] } },
    { id: 'o1', type: 'order_options', data: { heading: 'Zqx order', cards: [{ title: 'Zqx card', cta_text: 'Go', cta_url: 'data:text/html,hi' }] } },
    { id: 'ct', type: 'contact', data: { heading: 'Zqx contact' } },
    { id: 'ft', type: 'footer', data: { columns: [{ title: 'Zqx col', items: [{ label: 'Zqx bad item', url: BAD }, { label: 'Zqx tel', url: 'tel:+441234' }] }] } },
  ] }))
  // Links saved before the check (or by hand): the site still won't draw them.
  await systemSql`UPDATE tenant_site SET social_links = ${systemSql.json({ instagram: BAD, facebook: 'https://facebook.com/zqx' })},
    banner_link_url = ${'vbscript:x'} WHERE tenant_id = ${ids.a}`
  // Its links go to made-up pages: the check before publishing would stop it.
  await ok(owner.post('/api/website/tenant-site/publish', { accept_errors: true }))
  const res = await get('/')
  assert.equal(res.status, 200, res.body.slice(0, 300))
  for (const words of ['Zqx hero', 'Zqx strip', 'Zqx menu nav', 'Zqx bad item']) assert.match(res.body, new RegExp(words), words)
  assert.doesNotMatch(res.body, /javascript:|data:text|vbscript:/i, 'no refused link on the page')
  assert.match(res.body, /<a href="#menu">Zqx menu nav<\/a>/)
  assert.match(res.body, /href="\/p\/about#menu"/, 'a page with an anchor is kept')
  assert.match(res.body, /<a href="tel:\+441234">Zqx tel<\/a>/)
  assert.match(res.body, /<a href="#">Zqx bad item<\/a>/, 'a refused link goes nowhere')
  assert.match(res.body, /href="https:\/\/facebook\.com\/zqx"/, 'the good social link stays')
  assert.match(res.body, /Zqx news/, 'the banner shows, without its refused link')
})

test('the booking widget: nothing from its address ends its script or style; its text from the address keeps plain formatting only; its links are checked', async () => {
  const venue = filled.ids.venue
  const q = new URLSearchParams({
    confHead: '</script><script>alert(1)</script>',
    confBody: '<p class="x" onclick="alert(1)">Zqx <strong>line</strong> one</p><img src=x onerror=alert(1)><script>alert(3)</script>'
      + '<p>Zqx &amp; line two & <a href="javascript:alert(4)">bad</a> <a href=\'/menu?a=1&amp;b=2\' onclick=x>menu</a></p><img src=x onerror=alert(5)'
      + '<div>Zqx div one</div><div>Zqx div two</div>',
    ctas: JSON.stringify([{ label: 'Zqx bad', url: BAD }, { label: 'Zqx good', url: '/menu' }, { label: 'Zqx call', url: 'tel:+44 20 1234' }]),
    font: '</style><script>alert(2)</script>',
  })
  const res = await get('/reservations/' + venue + '?' + q, {})
  assert.equal(res.status, 200, res.body.slice(0, 300))
  assert.doesNotMatch(res.body, /<\/script><script>alert|<\/style><script>/, 'nothing ends the script or the style')
  assert.doesNotMatch(res.body, /<img src=x onerror|javascript:|onclick=(\\"alert|x)/)
  const conf = /var CONFIRM_BODY_HTML = (.*);/.exec(res.body)
  assert.ok(conf, 'the confirmation text is in the page')
  assert.equal(JSON.parse(conf[1]),
    '<p>Zqx <strong>line</strong> one</p>alert(3)<p>Zqx &amp; line two &amp; <a>bad</a> '
    + '<a href="/menu?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">menu</a></p>&lt;img src=x onerror=alert(5)'
    + '<p>Zqx div one</p><p>Zqx div two</p>',
    'plain formatting kept (a div as a paragraph), no attributes, a refused link goes nowhere, a broken tag is text')
  const ctas = JSON.parse(/var CONFIRM_CTAS\s*= (.*);/.exec(res.body)[1])
  assert.deepEqual(ctas.map(c => [c.label, c.url]), [['Zqx good', '/menu'], ['Zqx call', 'tel:+44201234']],
    'a refused link drops its button; a phone number typed with spaces works')
  assert.match(res.body, /var CONFIRM_HEADING\s*= "\\u003c\/script>\\u003cscript>alert\(1\)\\u003c\/script>";/, 'the heading as text')
})

test('the widget\'s saved confirmation: saved, its buttons checked, its text drawn as saved; the group\'s widget too', async () => {
  const BODY = '<p style="color:#123456">Zqx saved text</p>'
  const bad = await owner.patch('/api/website/tenant-site', { widget_settings: { confirmation_ctas: [{ label: 'Zqx x', url: BAD }] } })
  assert.equal(bad.status, 400, bad.body)
  await ok(owner.patch('/api/website/tenant-site', { widget_settings: {
    confirmation_heading: 'Zqx booked', confirmation_body_html: BODY,
    confirmation_ctas: [{ label: 'Zqx menu', url: '/menu', bg: 'primary' }],
  } }))
  const back = (await ok(owner.get('/api/website/tenant-site'))).widget_settings
  assert.equal(back.confirmation_heading, 'Zqx booked', 'the confirmation settings are kept')
  assert.equal(back.confirmation_ctas[0].url, '/menu')
  // A link saved before the check: the widget drops its button.
  await systemSql`UPDATE tenant_site SET widget_settings = widget_settings || ${systemSql.json({
    confirmation_ctas: [{ label: 'Zqx menu', url: '/menu' }, { label: 'Zqx old', url: BAD }] })} WHERE tenant_id = ${ids.a}`
  // The share link copies the saved text into the address: drawn as saved.
  for (const path of ['/reservations/tenant/' + ids.a, '/reservations/' + filled.ids.venue]) {
    const res = await get(path + '?' + new URLSearchParams({ confBody: BODY, confHead: '</script>x' }), {})
    assert.equal(res.status, 200, path + ' ' + res.body.slice(0, 200))
    assert.equal(JSON.parse(/var CONFIRM_BODY_HTML = (.*);/.exec(res.body)[1]), BODY, path + ': the saved text as written')
    const ctas = JSON.parse(/var CONFIRM_CTAS\s*= (.*);/.exec(res.body)[1])
    assert.deepEqual(ctas.map(c => c.label), ['Zqx menu'], path + ': the old refused link drops its button')
    assert.doesNotMatch(res.body, /javascript:|<\/script>x/, path)
  }
})
