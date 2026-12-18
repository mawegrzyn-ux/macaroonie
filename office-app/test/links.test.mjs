// Where Macaroonie Office opens and what stays inside it (links.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { opsUrl, staysInApp, bridgeAllowed, noticeUrl, hostOf } from '../links.js'

const ROOT = 'macaroonie.com'

test('the phone pages on ops., and the office, stay in the app; nothing else does', () => {
  assert.equal(opsUrl(ROOT), 'https://ops.macaroonie.com/mobile')
  assert.equal(opsUrl(ROOT, '/mobile/today'), 'https://ops.macaroonie.com/mobile/today')
  assert.ok(staysInApp('https://ops.macaroonie.com/mobile/cash-up', ROOT))
  assert.ok(staysInApp('https://office.macaroonie.com/reports/1', ROOT))
  assert.ok(!staysInApp('http://ops.macaroonie.com/mobile', ROOT), 'https only')
  assert.ok(!staysInApp('https://pos.macaroonie.com/', ROOT), 'a device app is not the office')
  assert.ok(!staysInApp('https://ops.macaroonie.com.evil.example/', ROOT))
  assert.ok(!staysInApp('https://evil.example/?ops.macaroonie.com', ROOT))
  assert.ok(!staysInApp('javascript:alert(1)', ROOT))
  assert.equal(hostOf('https://OPS.macaroonie.com:443/x'), 'ops.macaroonie.com')
})

test('only our pages may use the bridge (the token above all)', () => {
  assert.ok(bridgeAllowed('https://ops.macaroonie.com/mobile', ROOT))
  assert.ok(!bridgeAllowed('about:blank', ROOT))
  assert.ok(!bridgeAllowed('https://accounts.google.com/', ROOT))
})

test('an address with a user name in it is not ours, whatever it starts with', () => {
  // The host of https://ops.macaroonie.com:443@evil.example/ is evil.example:
  // what comes before the @ is a user name and password.
  for (const url of ['https://ops.macaroonie.com:443@evil.example/', 'https://ops.macaroonie.com@evil.example/mobile',
    'https://office.macaroonie.com:x@evil.example/', 'https://ops.macaroonie.com:@evil.example', 'https://x@ops.macaroonie.com/mobile',
    'https://ops.macaroonie.com:443:1@evil.example/']) {
    assert.ok(!staysInApp(url, ROOT), url)
    assert.ok(!bridgeAllowed(url, ROOT), url + ': never the bridge')
  }
  // Odd ways of writing an address open in the phone's browser, not the app.
  for (const url of ['https://ops.macaroonie.com:abc/', 'https:///ops.macaroonie.com/', 'https:\\\\ops.macaroonie.com/']) {
    assert.ok(!staysInApp(url, ROOT), url)
  }
  assert.equal(hostOf('https://ops.macaroonie.com:443@evil.example/'), null)
  // A backslash ends the host, as the browser reads it: this one is ops.
  assert.equal(hostOf('https://ops.macaroonie.com\\@evil.example/'), 'ops.macaroonie.com')
  assert.equal(hostOf('https://ops.macaroonie.com:/mobile'), 'ops.macaroonie.com')
  assert.ok(staysInApp('https://ops.macaroonie.com:443/mobile', ROOT), 'a port is fine')
})

test('a tapped notice opens its page on the phone pages', () => {
  assert.equal(noticeUrl('/', ROOT), 'https://ops.macaroonie.com/mobile/today', 'Home: the phone\'s Today')
  assert.equal(noticeUrl('/mobile/cash-up', ROOT), 'https://ops.macaroonie.com/mobile/cash-up')
  assert.equal(noticeUrl('//evil.example/x', ROOT), 'https://ops.macaroonie.com/mobile', 'never another host')
  assert.equal(noticeUrl('https://evil.example/', ROOT), 'https://ops.macaroonie.com/mobile')
  assert.equal(noticeUrl(undefined, ROOT), 'https://ops.macaroonie.com/mobile')
})
