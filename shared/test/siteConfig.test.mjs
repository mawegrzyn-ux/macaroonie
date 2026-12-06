// shared/siteConfig.js: the site's language (migration 335) as a page
// writes it, a location's config keeps the site's language, a location's
// own name is not merged (the names rule reads it), and the legal pages
// (shared/sitePages.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { siteLanguage, SITE_LANGUAGES, SITE_LANGUAGE_CODES, DEFAULT_SITE_LANGUAGE, mergeLocationConfig, BRAND_OVERRIDE_FIELDS } from '../siteConfig.js'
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
