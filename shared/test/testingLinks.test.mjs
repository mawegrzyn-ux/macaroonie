// The Testing page's addresses (shared/testing/links.js): the one copy the
// pages and the weekly mail both build a test's view with.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { suiteLink, fileLink, testLink } from '../testing/links.js'

test('a suite, a file and a test\'s view: each part of the path encoded, the test by its name', () => {
  assert.equal(suiteLink('api'), '/testing/tests/api')
  assert.equal(suiteLink('api', '?area=core'), '/testing/tests/api?area=core')
  assert.equal(fileLink('api', 'api/test/a b.test.mjs'), '/testing/tests/api/api/test/a%20b.test.mjs')
  assert.equal(testLink('shared', 'shared/test/flaky.test.mjs', { name: 'flipper' }), '/testing/tests/shared/shared/test/flaky.test.mjs?test=flipper')
  const back = new URL('http://x' + testLink('api', 'api/test/x.test.mjs', { name: 'a week & a day > 7?' }))
  assert.equal(back.searchParams.get('test'), 'a week & a day > 7?', 'the name comes back as it was')
})

test('a Windows check is opened by its line, and the pages\' filters come first', () => {
  assert.equal(testLink('hub-windows', 'hub/test/windows/install-test.ps1', { name: 'the service runs', kind: 'check', line: 80 }),
    '/testing/tests/hub-windows/hub/test/windows/install-test.ps1?line=80')
  assert.equal(testLink('api', 'api/test/x.test.mjs', { name: 'one' }, [['area', 'core'], ['runs', 'nightly']]),
    '/testing/tests/api/api/test/x.test.mjs?area=core&runs=nightly&test=one')
  // A check with no line is found by its text.
  assert.equal(testLink('api', 'f.ps1', { name: 'no line', kind: 'check' }), '/testing/tests/api/f.ps1?test=no+line')
})
