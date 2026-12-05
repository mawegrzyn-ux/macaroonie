// shared/siteConfig.js: the site's language (migration 335) as a page
// writes it, and a location's config keeps the site's language.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { siteLanguage, SITE_LANGUAGES, SITE_LANGUAGE_CODES, DEFAULT_SITE_LANGUAGE, mergeLocationConfig } from '../siteConfig.js'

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
  const merged = mergeLocationConfig({ language: 'fr-FR', site_name: 'Zqx' }, { use_brand_override: true, site_name: 'Zqx Lyon' })
  assert.equal(merged.language, 'fr-FR')
  assert.equal(merged.site_name, 'Zqx Lyon')
})
