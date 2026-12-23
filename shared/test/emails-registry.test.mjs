// The guest email kinds (shared/emails/, the email designer's spec 2.6, 3.8
// and 7.1): every area's file in files.js, every kind's fields and built-in
// design sound, the ids as the database's CHECK has them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { FILES } from '../emails/files.js'
import { KIND_LIST, KINDS, GROUPS, KIND_ID, kindOf } from '../emails/index.js'
import { designProblems, lookProblems, defaultLook, fieldsUsed, FIELD_TYPES, COMMON_FIELDS, VENUE_FIELDS } from '../emailDesign.js'
import { FIELD_KEY } from '../emailRichText.js'
import { designToMjml } from '../emailMjml.js'

const DIR = new URL('../emails/', import.meta.url)
const AREAS = fs.readdirSync(new URL('../../docs/claude/areas/', import.meta.url)).filter(f => f.endsWith('.md')).map(f => f.slice(0, -3))
const BRAND = { name: 'Thai Garden', legal_name: 'Thai Garden Ltd', origin: 'https://thaigarden.test', privacy_link: '/privacy', year: 2026, legal: ['Thai Garden Ltd'], colours: {} }

test('every file in shared/emails is an area, and files.js lists each one; nothing waits at its top level', () => {
  const files = fs.readdirSync(DIR).filter(f => f.endsWith('.js') && !['index.js', 'files.js'].includes(f)).map(f => f.slice(0, -3))
  for (const f of files) assert.ok(AREAS.includes(f), f + ' is not an area (docs/claude/areas/<area>.md)')
  assert.deepEqual(FILES.map(([a]) => a).sort(), files.sort(), 'files.js lists every area file in shared/emails, and only those')
  for (const [area, mod] of FILES) {
    assert.equal(typeof mod.group, 'string', area + ' exports its group')
    assert.ok(Array.isArray(mod.kinds) && mod.kinds.length, area + ' exports its kinds')
  }
  for (const f of fs.readdirSync(DIR)) {
    const src = fs.readFileSync(new URL(f, DIR), 'utf8')
    assert.ok(!/^\s*await /m.test(src), f + ' has a top-level await')
    if (!['index.js', 'files.js'].includes(f)) assert.ok(!/from '\.\/(index|files)\.js'/.test(src), f + ' imports the gathered list back')
  }
  assert.deepEqual(GROUPS.map(g => g.label), FILES.map(([, m]) => m.group))
  assert.equal(GROUPS[0].label, 'Table bookings')
})

test('kind ids: as the database CHECK has them, each once, in its own area', () => {
  assert.equal(Object.keys(KINDS).length, KIND_LIST.length, 'each id once')
  for (const k of KIND_LIST) {
    assert.match(k.id, KIND_ID)
    assert.equal(kindOf(k.id), KINDS[k.id])
    assert.ok(AREAS.includes(k.area), k.id)
  }
  assert.equal(kindOf('constructor'), null)
  assert.equal(kindOf('booking.nope'), null)
  assert.deepEqual(KIND_LIST.filter(k => k.area === 'bookings').map(k => k.id), ['booking.confirmation', 'booking.reminder', 'booking.modification', 'booking.deposit_request', 'booking.cancellation'])
  // The migration that makes the kinds column, once it is written.
  const mig = fs.readdirSync(new URL('../../migrations/', import.meta.url)).find(f => /_emails_designs\.sql$/.test(f))
  if (mig) {
    const sql = fs.readFileSync(new URL('../../migrations/' + mig, import.meta.url), 'utf8')
    assert.ok(sql.includes("'" + KIND_ID.source + "'"), mig + ' checks kind ids with ' + KIND_ID.source)
  }
})

test('every kind\'s fields: typed, named once, the common ones and the location\'s for a venue kind', () => {
  for (const k of KIND_LIST) {
    const keys = k.fields.map(f => f.key)
    assert.equal(new Set(keys).size, keys.length, k.id + ' names a field twice')
    for (const f of k.fields) {
      assert.match(f.key, FIELD_KEY, k.id + ' ' + f.key)
      assert.ok(FIELD_TYPES.includes(f.type), k.id + ' ' + f.key + ' type')
      assert.ok(f.label && f.group && typeof f.example === 'string', k.id + ' ' + f.key + ' label, group and example')
    }
    for (const f of COMMON_FIELDS) assert.ok(keys.includes(f.key), k.id + ' has ' + f.key)
    for (const f of VENUE_FIELDS) assert.equal(keys.includes(f.key), k.venue !== false, k.id + ' ' + f.key)
    for (const r of k.recommends || []) assert.ok(keys.includes(r.key) && r.why, k.id + ' recommends ' + r.key)
    for (const key of k.subject_fields || []) assert.ok(keys.includes(key), k.id + ' subject field ' + key)
    for (const o of k.detail_options || []) assert.ok(FIELD_KEY.test(o.key) && o.label && typeof o.default === 'boolean', k.id + ' option ' + o.key)
    assert.ok(['required', 'optional'].includes(k.details), k.id + ' details')
    assert.ok(k.label && k.group, k.id + ' label and group')
  }
})

test('every built-in: no problems, every field it uses is the kind\'s, drawn from its sample', () => {
  for (const k of KIND_LIST) {
    const { subject, preheader, design } = k.builtIn
    assert.deepEqual(designProblems(design, k, { subject, preheader, brand: BRAND }), [], k.id)
    const keys = k.fields.map(f => f.key)
    for (const key of fieldsUsed(design, { subject, preheader })) assert.ok(keys.includes(key), k.id + ' uses {' + key + '}')
    for (const key of keys.filter(x => !COMMON_FIELDS.some(f => f.key === x))) assert.equal(typeof k.sample.fields[key], 'string', k.id + ' sample ' + key)
    const r = designToMjml({ kind: k, design, subject, preheader, brand: BRAND, fields: k.sample.fields, details: k.sample.details })
    assert.deepEqual(r.problems, [], k.id)
    assert.ok(!/\{[a-z_]+\}/.test(r.subject + r.preheader + r.text), k.id + ' leaves a field unfilled')
    assert.ok(r.subject && r.preheader && r.text.length > 50, k.id)
  }
  assert.ok(KINDS['booking.confirmation'].builtIn.design.blocks.some(b => b.type === 'button' && b.data.link === '{manage_link}'))
})

test('the built-in look has no problems', () => {
  assert.deepEqual(lookProblems(defaultLook({ venue: true }), { brand: BRAND }), [])
  assert.deepEqual(lookProblems(defaultLook({ venue: false }), { brand: BRAND }), [])
})

test('bookings: fields on the venue\'s clock, the reference, the details rows by option', () => {
  const mod = FILES.find(([a]) => a === 'bookings')[1]
  const f = mod.fieldsFor({
    booking: { id: 'abcd1234-0000', starts_at: '2026-07-03T18:30:00Z', ends_at: '2026-07-03T20:00:00Z', covers: 4, guest_name: 'Ann', status: 'confirmed', manage_token: 'tok', table_label: 'T5', guest_notes: '' },
    venue: { name: 'Soho', address_line1: '1 Road', city: 'London', postcode: 'W1', timezone: 'Europe/London' },
    customer: { email: 'ann@example.com', phone: '07700' },
    manageBaseUrl: 'https://thai.test',
  })
  assert.equal(f.booking_time, '19:30')
  assert.equal(f.booking_end_time, '21:00')
  assert.match(f.booking_date, /^Friday,? 3 July 2026$/, 'the comma is the ICU version\'s')
  assert.equal(f.booking_reference, 'SO-ABCD')
  assert.equal(f.manage_link, 'https://thai.test/manage/tok')
  assert.equal(f.guest_email, 'ann@example.com')
  assert.equal(f.venue_address, '1 Road, London, W1')
  const rows = mod.detailsFor(f)[0].rows
  assert.deepEqual(rows.map(r => r.label), ['Date', 'Time', 'Guests', 'Table', 'Reference', 'Notes'])
  assert.equal(rows.find(r => r.label === 'Table').option, 'show_table')
  const k = KINDS['booking.confirmation']
  const draw = options => designToMjml({ kind: k, design: { v: 1, blocks: [{ id: 'd', type: 'details', data: { options } }] }, subject: 'S', brand: BRAND, fields: f, details: mod.detailsFor(f) }).text
  assert.ok(!draw({}).includes('Table: T5'))
  assert.ok(draw({ show_table: true }).includes('Table: T5'))
  assert.ok(!draw({ show_notes: true }).includes('Notes'), 'an empty row left out')
  const utc = mod.fieldsFor({ booking: { id: 'x', starts_at: '2026-07-03T18:30:00Z' }, venue: { timezone: 'Not/AZone' }, manageBaseUrl: '' })
  assert.equal(utc.booking_time, '18:30')
  assert.equal(utc.booking_reference, 'BK-X')
})
