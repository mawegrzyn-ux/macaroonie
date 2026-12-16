// Pepper's booking change code email as a guest email kind
// (shared/emails/pepper.js; the email designer's PR 6): per location, the code
// in the details only. The registry's own checks are the emails area's
// (shared/test/emails-registry.test.mjs).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as mod from '../emails/pepper.js'
import { KINDS } from '../emails/index.js'
import { designProblems } from '../emailDesign.js'
import { designToMjml } from '../emailMjml.js'

const BRAND = { name: 'Thai Garden', legal_name: 'Thai Garden Ltd', origin: 'https://thaigarden.test', privacy_link: '/privacy', year: 2026, legal: ['Thai Garden Ltd'], colours: {} }

test('pepper: the booking change code per location, its details required; the code only in the details, never a field, so no subject carries it', () => {
  const k = KINDS[mod.CODE_KIND]
  assert.equal(mod.CODE_KIND, 'pepper.booking_code')
  assert.equal(mod.group, 'Pepper', 'the group is the staff assistant\'s name')
  assert.deepEqual([k.area, k.venue, k.details, k.detail_options, k.subject_fields], ['pepper', true, 'required', [], undefined])
  assert.deepEqual(k.fields.filter(f => ['Guest', 'Code'].includes(f.group)).map(f => [f.key, f.type, !!f.maybe_empty]), [['guest_name', 'text', true], ['minutes', 'text', false]])
  assert.ok(!k.fields.some(f => f.key === 'code'), 'the code is no field')
  const venue = { name: 'Soho', address_line1: '1 Road', city: 'London', postcode: 'W1', phone: '020', email: 'soho@x.test' }
  const booking = { id: 'b1', guest_name: '<b>Bob</b> & {code}', guest_email: 'bob@x.test' }
  const f = mod.fieldsFor({ booking, venue, minutes: 15 })
  assert.deepEqual(f, { guest_name: '<b>Bob</b> & {code}', minutes: '15', venue_name: 'Soho', venue_address: '1 Road, London, W1', venue_phone: '020', venue_email: 'soho@x.test' })
  const details = mod.detailsFor({ code: '012345' })
  assert.deepEqual(details, [{ type: 'code', code: '012345', caption: '' }])
  assert.deepEqual(mod.detailsFor(), [{ type: 'code', code: '', caption: '' }])
  // The built-in: today's subject with no code, the old words round the code; the typed name escaped and never filled.
  const drawn = designToMjml({ kind: k, design: k.builtIn.design, subject: k.builtIn.subject, preheader: k.builtIn.preheader, brand: BRAND, fields: f, details })
  assert.deepEqual(drawn.problems, [])
  assert.equal(drawn.subject, 'Your code to change your booking at Soho')
  assert.equal(drawn.preheader, 'The code works for 15 minutes. Nothing changes without it.')
  assert.match(drawn.text, /Hi <b>Bob<\/b> & \{code\},\n\nSomeone asked an AI assistant to change or cancel your booking at Soho\. If that was you, give it this code:\n\n012345\n\nThe code works for 15 minutes\. If it wasn't you, ignore this email: nothing changes without the code\./)
  assert.equal(drawn.text.split('012345').length, 2, 'the code once, in the details')
  assert.ok(drawn.mjml.includes('>012345</p>'), 'the code drawn large in the details')
  assert.ok(drawn.mjml.includes('Hi &lt;b&gt;Bob&lt;/b&gt; &amp; {code},') && !drawn.mjml.includes('<b>Bob'), 'escaped, the braces left as typed')
  // A booking with no name: the greeting goes, the rest stays.
  const nameless = designToMjml({ kind: k, design: k.builtIn.design, subject: k.builtIn.subject, brand: BRAND, fields: mod.fieldsFor({ booking: { guest_name: '' }, venue, minutes: 15 }), details })
  assert.ok(!/^Hi\b/m.test(nameless.text) && nameless.text.includes('Someone asked an AI assistant'), nameless.text)
  // The code can't be put in the subject or the words (it is no field), and the details can't be left out.
  const inSubject = designProblems(k.builtIn.design, k, { subject: 'Your code {code}', preheader: '' })
  assert.ok(inSubject.some(p => p.code === 'field' && /\{code\}/.test(p.message)), 'no {code} field')
  const none = designProblems({ v: 1, blocks: [] }, k, { subject: 'Your code', preheader: '' })
  assert.ok(none.some(p => p.code === 'details_missing'))
})
