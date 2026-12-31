// Each new design a guest will see starts from the group's Brand & theme
// (CLAUDE.md rule 33; outstanding website 840 and 841, 31 Dec 2026): a kiosk
// design, a kiosk whose group has no design, a gift voucher card and a printed
// menu; and the deposit page and the pages with words on the main colour. A
// group with nothing set gets each one's own standard look.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { withTenant } from '../src/config/db.js'
import { kioskConfig, previewDevice } from '../src/services/kioskSvc.js'
import { guestPageLook } from '../src/services/guestBookingSvc.js'
import { loyaltyPageData } from '../src/services/loyaltyPage.js'
import { normaliseDesign } from '../../shared/kiosk.js'
import { defaultVoucherLayout } from '../../shared/voucherLayout.js'

// A loud orange on near-black: white words on it read at 2.9 to 1.
const LOUD = {
  colors: { primary: '#ff6a13', accent: '#33d1ff', background: '#15131a', surface: '#221f29', text: '#f7f4ff', muted: '#a9a3b8', border: '#3a3545' },
  typography: { heading_font: 'Montserrat', body_font: 'Lora' },
}
const LOGO = 'https://zqx.test/logo.png'
let ids, owner, other

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  other = as(B.owner, ids.b)
  await ok(owner.patch('/api/website/tenant-site', { theme: LOUD, logo_url: LOGO }))
  await getApp()
})
after(closeApp)

const venues = {}
const venueOf = async who => (venues[who === owner ? 'a' : 'b'] ||= (await ok(who.post('/api/venues', { name: 'Zqx Place', slug: who === owner ? 'zqx-place' : 'yyx-place', timezone: 'Europe/London', currency: 'GBP' }))).id)
const kioskOf = (tenantId, venueId) => withTenant(tenantId, tx => kioskConfig(tx, tenantId, venueId, previewDevice({ designId: null, streamId: null }), { preview: true }))

test('a kiosk whose group has no design yet, and a new design, are in the brand with its logo', async () => {
  const before = (await kioskOf(ids.a, await venueOf(owner))).design
  assert.equal(before.id, null, 'no design yet')
  const made = await ok(owner.post('/api/pos/kiosk-designs', { name: 'Kiosk design', settings: {} }))
  for (const { brand } of [before, made.settings]) {
    assert.equal(brand.colors.background, '#15131a')
    assert.equal(brand.colors.primary, '#ff6a13')
    assert.equal(brand.colors.text, '#f7f4ff')
    assert.equal(brand.font_heading, 'Montserrat')
    assert.equal(brand.font_body, 'Lora')
    assert.equal(brand.logo_url, LOGO)
  }
  // Save as and a copy keep the look they were made from.
  const own = { ...made.settings, brand: { ...made.settings.brand, colors: { ...made.settings.brand.colors, primary: '#123456' } } }
  assert.equal((await ok(owner.post('/api/pos/kiosk-designs', { name: 'Own', settings: own }))).settings.brand.colors.primary, '#123456')
})

test('a new gift voucher card is in the brand, and stays in it when its kind changes', async () => {
  const d = await ok(owner.post('/api/vouchers/designs', { name: 'Gift voucher', kind: 'money' }))
  const look = l => [l.front.background.color, l.back.background.color, l.accent_color, l.ink_color, l.font_heading, l.font_body]
  const BRAND = ['#15131a', '#15131a', '#ff6a13', '#f7f4ff', 'Montserrat', 'Lora']
  assert.deepEqual(look(d.layout), BRAND)
  assert.deepEqual((await ok(owner.get('/api/vouchers/brand'))).card_look, { background: '#15131a', ink_color: '#f7f4ff', accent_color: '#ff6a13', font_heading: 'Montserrat', font_body: 'Lora' })
  const item = await ok(owner.put('/api/vouchers/designs/' + d.id, { name: d.name, kind: 'item', status: 'draft', product: d.product, layout: d.layout }))
  assert.ok(item.layout.front.blocks.some(b => b.type === 'item'), 'the item card')
  assert.deepEqual(look(item.layout), BRAND)
})

test('a new printed menu is offered the brand\'s fonts and inks, made to read on paper', async () => {
  const menu = await ok(owner.post('/api/menus', { name: 'Zqx dinner', slug: 'zqx-dinner' }))
  const { brand_look: look } = await ok(owner.get(`/api/menus/${menu.id}/design`))
  assert.equal(look.font_heading, 'Montserrat')
  assert.equal(look.font_body, 'Lora')
  assert.match(look.accent_color, /^#[0-9a-f]{6}$/)
  assert.notEqual(look.accent_color, '#ff6a13', 'darker, to be read on paper')
})

test('a location with its own brand: its kiosk is in it, with the group\'s logo until it has one', async () => {
  const venueId = await venueOf(other)
  await sql.begin(async tx => {
    await tx`SELECT set_config('app.bypass_rls', 'on', true)`
    await tx`INSERT INTO website_config (tenant_id, venue_id, use_brand_override, theme)
             VALUES (${ids.b}, ${venueId}, true, ${tx.json({ colors: { primary: '#14532d', background: '#fbf7ee' } })})
             ON CONFLICT (venue_id) DO UPDATE SET use_brand_override = true, theme = EXCLUDED.theme`
  })
  const own = (await kioskOf(ids.b, venueId)).design.brand
  assert.equal(own.colors.primary, '#14532d')
  assert.equal(own.colors.background, '#fbf7ee')
})

test('a group with nothing on Brand & theme gets each design\'s own standard look', async () => {
  const kiosk = await ok(other.post('/api/pos/kiosk-designs', { name: 'Kiosk design', settings: {} }))
  assert.deepEqual(kiosk.settings.brand, normaliseDesign({}).brand)
  const card = await ok(other.post('/api/vouchers/designs', { name: 'Gift voucher', kind: 'money' }))
  assert.deepEqual(card.layout, defaultVoucherLayout('money'))
  assert.equal((await ok(other.get('/api/vouchers/brand'))).card_look, null)
  const menu = await ok(other.post('/api/menus', { name: 'Yyx dinner', slug: 'yyx-dinner' }))
  assert.equal((await ok(other.get(`/api/menus/${menu.id}/design`))).brand_look, null)
})

test('a booking\'s pages and the loyalty page: dark words on a bright colour, the brand\'s fonts and logo once published', async () => {
  const venueId = await venueOf(owner)
  const look = () => withTenant(ids.a, tx => guestPageLook(tx, ids.a, venueId))
  assert.equal((await look()).logo_url, null, 'nothing published yet')
  await ok(owner.post('/api/website/tenant-site/publish', { accept_errors: true }))
  const l = await look()
  assert.equal(l.logo_url, LOGO)
  assert.equal(l.primary, '#ff6a13')
  assert.equal(l.on_primary, '#111111')
  assert.match(l.css, /--on-primary:#111111;/)
  assert.match(l.css, /--f-heading:'Montserrat'/)
  assert.match(l.css, /--f-body:'Lora'/)
  assert.match(l.fonts_url, /Montserrat/)
  const { programme } = await ok(owner.get('/api/loyalty/programme'))
  await ok(owner.put('/api/loyalty/programme', { enabled: true, settings: programme.settings }))
  const page = await loyaltyPageData(ids.a, 'zqx', '/loyalty')
  assert.equal(page.colors.onPrimary, '#111111')
  assert.equal(page.colors.cardText, '#111111')
})
