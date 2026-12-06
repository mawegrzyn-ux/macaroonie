// shared/siteConfig.js: the site's language (migration 335) as a page
// writes it, a location's config keeps the site's language, a location's
// own name is not merged (the names rule reads it), the legal pages
// (shared/sitePages.js), and the emergency banner a page shows (siteBanner(),
// website S3 part 1).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  siteLanguage, SITE_LANGUAGES, SITE_LANGUAGE_CODES, DEFAULT_SITE_LANGUAGE, mergeLocationConfig, BRAND_OVERRIDE_FIELDS,
  siteBanner, SITE_BANNER_FIELDS, BANNER_SEVERITIES,
} from '../siteConfig.js'
import { LEGAL_SLUGS, isLegalPage } from '../sitePages.js'

test('the language for <html lang> and og:locale', () => {
  assert.deepEqual(siteLanguage('it-IT'), { lang: 'it-IT', locale: 'it_IT' })
  assert.deepEqual(siteLanguage(null), { lang: 'en-GB', locale: 'en_GB' }, 'none set: English (UK)')
  assert.deepEqual(siteLanguage('xx-XX'), { lang: 'en-GB', locale: 'en_GB' }, 'not on the list')
  assert.equal(DEFAULT_SITE_LANGUAGE, 'en-GB')
  assert.ok(SITE_LANGUAGE_CODES.includes(DEFAULT_SITE_LANGUAGE))
  assert.equal(new Set(SITE_LANGUAGE_CODES).size, SITE_LANGUAGES.length, 'no code twice')
  for (const c of SITE_LANGUAGE_CODES) assert.match(c, /^[a-z]{2}-[A-Z]{2}$/, c)
})

test('a location page keeps the site\'s language', () => {
  const merged = mergeLocationConfig({ language: 'fr-FR', tagline: 'Zqx' }, { use_brand_override: true, tagline: 'Zqx Lyon' })
  assert.equal(merged.language, 'fr-FR')
  assert.equal(merged.tagline, 'Zqx Lyon')
})

test('a location\'s own Site name is not merged: the names rule reads it live', () => {
  const merged = mergeLocationConfig({ tagline: 'Zqx' }, { use_brand_override: true, site_name: 'Zqx Lyon' })
  assert.equal(merged.site_name, undefined, 'the group has no Site name, and the location\'s is not laid over it')
  assert.ok(!BRAND_OVERRIDE_FIELDS.includes('site_name'))
})

test('legal pages (shared/sitePages.js): the three generated ones and any page marked legal', () => {
  assert.deepEqual([...LEGAL_SLUGS], ['terms', 'privacy', 'cookies'])
  assert.equal(isLegalPage({ slug: 'privacy' }), true)
  assert.equal(isLegalPage({ slug: 'allergy-policy', is_legal: true }), true)
  assert.equal(isLegalPage({ slug: 'about', is_legal: false }), false)
  assert.equal(isLegalPage(null), false)
})

test('the banner a page shows: off or with no words is none; an unknown urgency is information; the link as saved', () => {
  const on = { banner_enabled: true, banner_text: ' Zqx closed today ', banner_severity: 'alert', banner_link_url: '#menu', banner_link_text: 'Menu' }
  assert.deepEqual(siteBanner(on), { text: 'Zqx closed today', severity: 'alert', link_url: '#menu', link_text: 'Menu' })
  assert.equal(siteBanner({ ...on, banner_enabled: false }), null, 'switched off')
  for (const blank of [null, undefined, '', '   \n ']) assert.equal(siteBanner({ ...on, banner_text: blank }), null, 'no words: ' + JSON.stringify(blank))
  assert.equal(siteBanner(null), null, 'no site at all')
  assert.equal(siteBanner({ ...on, banner_severity: 'panic' }).severity, 'info', 'an unknown urgency')
  assert.equal(siteBanner({ ...on, banner_severity: null }).severity, 'info', 'none set')
  const bare = siteBanner({ banner_enabled: true, banner_text: 'Zqx', banner_link_url: '  ', banner_link_text: '' })
  assert.deepEqual(bare, { text: 'Zqx', severity: 'info', link_url: null, link_text: null }, 'no link')
  assert.equal(siteBanner({ ...on, banner_link_url: 'javascript:alert(1)' }).link_url, 'javascript:alert(1)',
    'the link is passed on as saved: the page draws it through siteLink()')
})

test('the banner\'s fields: one list, its urgencies, a location config carries none of its own', () => {
  assert.deepEqual(SITE_BANNER_FIELDS, ['banner_enabled', 'banner_text', 'banner_link_url', 'banner_link_text', 'banner_severity'])
  assert.deepEqual(BANNER_SEVERITIES, ['info', 'warn', 'alert'])
  const merged = mergeLocationConfig({ banner_enabled: true, banner_text: 'Zqx group' }, { use_brand_override: true, banner_text: 'Zqx own' })
  assert.equal(merged.banner_text, 'Zqx group', 'a location never lays a banner of its own over the group\'s')
})
