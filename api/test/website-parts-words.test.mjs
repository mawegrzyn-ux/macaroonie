// The Website page's parts: what stays when a fresh copy comes in, links typed
// without https, the week of opening hours, and why a part can't be saved yet.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  settleDraft, draftDirty, webAddress, socialProblem, mapProblem, spotProblem, noticeProblem, buttonsProblem,
  WEEK, weekOf, hoursRows, hoursProblem, openDay, addSitting, dayWords, containsWords, makePagesWords,
} from '../../admin/src/components/website/partsWords.js'

test('a fresh copy changes what nobody touched and keeps what was typed', () => {
  const base = { phone: '1', email: 'a@b.c', socials: { x: '' } }
  const value = { ...base, phone: '2', socials: { x: 'x.com/a' } }
  assert.equal(draftDirty({ value, base }), true)
  const after = settleDraft({ value, base }, { phone: '9', email: 'new@b.c', socials: { x: '' } })
  assert.deepEqual(after.value, { phone: '2', email: 'new@b.c', socials: { x: 'x.com/a' } })
  assert.equal(draftDirty(after), true)
})

test('after a save, what was sent is what is kept: only what was typed since is unsaved', () => {
  const sent = { url: 'example.com', text: 'one' }
  const kept = { url: 'https://example.com', text: 'one' }
  assert.deepEqual(settleDraft({ value: sent, base: sent }, kept).value, kept)
  const typedSince = settleDraft({ value: { ...sent, text: 'one two' }, base: sent }, kept)
  assert.deepEqual(typedSince.value, { url: 'https://example.com', text: 'one two' })
  assert.equal(draftDirty(typedSince), true)
})

test('nothing touched is nothing unsaved, also for a box that was never there', () => {
  assert.equal(draftDirty({ value: { a: null }, base: {} }), false)
  assert.equal(draftDirty({ value: {}, base: {} }), false)
  assert.equal(draftDirty({ value: {}, base: { a: 1 } }), true)
})

test('a web address typed without https gets it, anything else is refused in words', () => {
  assert.equal(webAddress('instagram.com/thai'), 'https://instagram.com/thai')
  assert.equal(webAddress(' https://x.com/a '), 'https://x.com/a')
  for (const bad of ['@thai', 'javascript:alert(1)', '/menu', 'mailto:a@b.c', '']) assert.equal(webAddress(bad), null)
  assert.equal(socialProblem({ instagram: 'instagram.com/a', x: ' ' }), null)
  assert.equal(socialProblem(undefined), null)
  assert.equal(socialProblem({ instagram: '@a' }), 'Instagram needs a web address, such as instagram.com/yourname.')
  assert.equal(socialProblem({ instagram: '@a', tiktok: '@b' }), 'Instagram and TikTok need a web address, such as instagram.com/yourname.')
})

test('the map: what Google copies is right, a link to the map is not', () => {
  assert.equal(mapProblem(''), null)
  assert.equal(mapProblem('https://www.google.com/maps/embed?pb=1'), null)
  assert.equal(mapProblem('<iframe src="https://www.google.com/maps/embed?pb=1" width="600"></iframe>'), null)
  assert.equal(mapProblem('https://www.openstreetmap.org/export/embed.html?bbox=1'), null)
  // A map of their own (Google My Maps), signed in to a second account too.
  assert.equal(mapProblem('https://www.google.com/maps/d/embed?mid=1abc'), null)
  assert.equal(mapProblem('<iframe src="https://www.google.com/maps/d/u/0/embed?mid=1abc&ehbc=2E312F"></iframe>'), null)
  assert.match(mapProblem('https://www.google.com/maps/d/viewer?mid=1abc'), /link to the map/)
  assert.match(mapProblem('https://maps.app.goo.gl/abc'), /link to the map/)
  assert.match(mapProblem('https://www.google.co.uk/maps/place/Thai'), /link to the map/)
  assert.match(mapProblem('our place'), /isn't a map/)
})

test('the exact spot is both numbers or neither', () => {
  assert.equal(spotProblem('', ''), null)
  assert.equal(spotProblem('51.8113', '-0.0290'), null)
  assert.match(spotProblem('51.8', ''), /both numbers/)
  assert.match(spotProblem('north', '1'), /two numbers/)
  assert.match(spotProblem('95', '1'), /two numbers/)
})

test('a notice switched on needs words', () => {
  assert.equal(noticeProblem({ banner_enabled: false, banner_text: '' }), null)
  assert.equal(noticeProblem({ banner_enabled: true, banner_text: 'Closed on Monday' }), null)
  assert.match(noticeProblem({ banner_enabled: true, banner_text: '  ' }), /Write what the notice says/)
})

test('a widget button after booking needs words and a link', () => {
  assert.equal(buttonsProblem(undefined), null)
  assert.equal(buttonsProblem([{ label: 'Menu', url: '/menu' }]), null)
  assert.equal(buttonsProblem([{ label: 'Menu', url: '/menu' }, { label: 'Map', url: '' }]), 'Button 2 after booking needs words and a link.')
})

test('a week of hours reads and saves the same, two sittings and closed days with it', () => {
  const rows = [
    { day_of_week: 1, opens_at: '12:00:00', closes_at: '15:00:00', is_closed: false, label: 'Lunch', sort_order: 0 },
    { day_of_week: 1, opens_at: '17:00:00', closes_at: '22:00:00', is_closed: false, label: null, sort_order: 1 },
    { day_of_week: 2, opens_at: null, closes_at: null, is_closed: true, label: null, sort_order: 0 },
  ]
  const week = weekOf(rows)
  assert.equal(dayWords(week[1]), '12:00 to 15:00 (Lunch), 17:00 to 22:00')
  assert.equal(dayWords(week[2]), 'Closed')
  assert.equal(dayWords(week[0]), 'Closed')
  const back = hoursRows(week)
  assert.equal(back.length, 8)
  assert.deepEqual(back[0], { day_of_week: 1, opens_at: '12:00', closes_at: '15:00', is_closed: false, label: 'Lunch', sort_order: 0 })
  assert.deepEqual(back[1], { day_of_week: 1, opens_at: '17:00', closes_at: '22:00', is_closed: false, label: null, sort_order: 1 })
  assert.deepEqual(back[7], { day_of_week: 0, opens_at: null, closes_at: null, is_closed: true, label: null, sort_order: 0 })
  assert.deepEqual(weekOf(back), week)
  assert.equal(WEEK.length, 7)
})

test('a day closed and opened again keeps its hours, and one with none gets some to start from', () => {
  const day = { closed: false, sittings: [{ opens_at: '11:00', closes_at: '14:00', label: '' }, { opens_at: '18:00', closes_at: '23:00', label: 'Dinner' }] }
  assert.deepEqual(openDay({ ...day, closed: true }), day)
  assert.deepEqual(openDay(weekOf([])[3]).sittings, [{ opens_at: '12:00', closes_at: '22:00', label: '' }])
  assert.equal(addSitting(day).sittings.length, 3)
})

test('hours with a time missing are refused by day, a closed day never is', () => {
  const week = weekOf([])
  assert.equal(hoursProblem(week), null)
  week[3] = { closed: false, sittings: [{ opens_at: '12:00', closes_at: '', label: '' }] }
  assert.equal(hoursProblem(week), 'Wednesday needs an opening and a closing time, or tick Closed.')
  week[3].sittings[0].closes_at = '12:00'
  assert.match(hoursProblem(week), /same time/)
  week[3].sittings[0].closes_at = '01:00'
  assert.equal(hoursProblem(week), null)
})

test('allergens and legal pages in words', () => {
  assert.equal(containsWords({ allergens: ['egg', 'fish', 'peanut'] }), 'Contains egg, fish and peanut')
  assert.equal(containsWords({}), 'No allergens ticked')
  assert.equal(makePagesWords([]), null)
  assert.equal(makePagesWords(['terms', 'privacy', 'cookies']), 'Make the 3 pages')
  assert.equal(makePagesWords(['privacy']), 'Make the Privacy page')
  assert.equal(makePagesWords(['terms', 'cookies']), 'Make the Terms and Cookies pages')
})
