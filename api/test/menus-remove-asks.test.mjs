// The menu editor asks before it removes (fault 743, the menus half, 23 Dec
// 2026): a dish's bin deleted at one tap, and so did a footer note's bin and
// Take off on an option group with the dish's own prices. The rule is
// admin/src/components/menus/removeAsk.js; no database, no app.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dishAsk, sectionAsk, noteAsk, groupAsk, WHEN } from '../../admin/src/components/menus/removeAsk.js'

const said = a => a.question + ' ' + a.detail

test('1 a dish is asked about by name, and guests see the change only after save and publish', () => {
  const a = dishAsk({ name: 'Zqx Pad Thai', price_pence: 1250 })
  assert.equal(a.question, 'Delete Zqx Pad Thai?')
  assert.match(a.detail, /^It comes off the draft straight away\. /, 'the draft changes at once')
  assert.match(a.detail, /Guests see the change only once you save the menu and publish it\.$/)
  assert.match(a.detail, /\bsave\b/)
  assert.match(a.detail, /\bpublish\b/)
  assert.doesNotMatch(said(a), /nothing (is lost|changes)/i, 'the dish does leave the draft now')
  assert.equal(a.yes, 'Yes, delete')
  assert.equal(a.no, 'Cancel')
})

test('2 a dish with no name still gets a sensible question', () => {
  for (const item of [{ name: '' }, { name: '   ' }, { name: null }, {}, null, undefined]) {
    const a = dishAsk(item)
    assert.equal(a.question, 'Delete this dish?', JSON.stringify(item))
    assert.ok(a.detail.endsWith(WHEN))
  }
  assert.equal(dishAsk({ name: '  Zqx Lunch deal ' }).question, 'Delete Zqx Lunch deal?', 'spaces round a name are dropped')
})

test('3 a section says how many dishes go with it', () => {
  const two = sectionAsk({ title: 'Zqx Noodles', items: [{ name: 'a' }, { name: 'b' }] })
  assert.equal(two.question, 'Delete Zqx Noodles and its 2 dishes?')
  assert.match(two.detail, /^They come off the draft straight away\. /)
  assert.ok(two.detail.endsWith(WHEN))

  const one = sectionAsk({ title: 'Zqx Deals', items: [{ name: 'a' }] })
  assert.equal(one.question, 'Delete Zqx Deals and its 1 dish?')
  assert.match(one.detail, /^They come off the draft/)

  for (const empty of [{ title: 'Zqx Sides', items: [] }, { title: 'Zqx Sides' }]) {
    const none = sectionAsk(empty)
    assert.equal(none.question, 'Delete Zqx Sides?')
    assert.match(none.detail, /^It comes off the draft straight away\. /)
  }
  assert.equal(sectionAsk({ title: ' ', items: [{}, {}, {}] }).question, 'Delete this section and its 3 dishes?')
  assert.equal(two.yes, 'Yes, delete')
})

test('4 a footer note is asked about by its title, the allergen notice by what it is', () => {
  const a = noteAsk({ kind: 'custom', title: 'Zqx Ask us', body: 'Zqx about spice' })
  assert.equal(a.question, 'Delete the note Zqx Ask us?')
  assert.match(a.detail, /^It comes off the draft straight away\. /)
  assert.ok(a.detail.endsWith(WHEN))
  assert.equal(a.yes, 'Yes, delete')
  assert.equal(noteAsk({ kind: 'custom', title: '', body: 'words' }).question, 'Delete this note?')
  assert.equal(noteAsk({ kind: 'go_large', title: 'New callout', body: '' }).question, 'Delete the note New callout?', 'an empty note is still asked about: a bin never acts at one tap')

  // The notice's words are the group's, set on Allergens & dietary: only this menu's copy goes.
  const notice = noteAsk({ kind: 'allergens', title: 'Allergies & Diet' })
  assert.equal(notice.question, 'Take the allergen notice off this menu?')
  assert.equal(notice.yes, 'Yes, take it off')
  assert.ok(notice.detail.endsWith(WHEN))
})

test('5 Take off asks only when the dish has prices of its own on the group', () => {
  const group = (options, extra = {}) => ({ group_id: 'g1', name: 'Zqx Size', missing: false, options, ...extra })
  // As the library has it: Attach group puts it back as it was.
  assert.equal(groupAsk(group([{ label: 'Small', overridden: false }, { label: 'Large', overridden: false }])), null)
  assert.equal(groupAsk(group([])), null)
  assert.equal(groupAsk(null), null)

  const one = groupAsk(group([{ label: 'Small', overridden: false }, { label: 'Large', overridden: true }]))
  assert.equal(one.question, 'Take Zqx Size off this dish?')
  assert.match(one.detail, /^The price you changed for this dish goes with it\. /)
  assert.ok(one.detail.endsWith(WHEN))
  assert.equal(one.yes, 'Yes, take it off')
  assert.equal(one.no, 'Cancel')

  const two = groupAsk(group([{ overridden: true }, { overridden: true }, { overridden: false }]))
  assert.match(two.detail, /^The 2 prices you changed for this dish go with it\. /)
  assert.equal(groupAsk(group([{ overridden: true }], { name: '' })).question, 'Take this group off this dish?')

  // Deleted from the library: the save drops it from the dish whatever is asked.
  assert.equal(groupAsk(group([{ overridden: true }], { missing: true })), null)
})

test('6 every question has two buttons that say what they do, and plain words', () => {
  const all = [
    dishAsk({ name: 'Zqx Pad Thai' }), dishAsk({}),
    sectionAsk({ title: 'Zqx Noodles', items: [{}, {}] }), sectionAsk({}),
    noteAsk({ kind: 'custom', title: 'Zqx Ask us' }), noteAsk({ kind: 'allergens' }), noteAsk({}),
    groupAsk({ name: 'Zqx Size', options: [{ overridden: true }] }),
  ]
  for (const a of all) {
    assert.deepEqual(Object.keys(a).sort(), ['detail', 'no', 'question', 'yes'])
    assert.ok(a.question.endsWith('?'), a.question)
    assert.match(a.question, /^[A-Z]/, a.question)
    assert.match(a.yes, /^Yes, [a-z]/, 'the yes button says what it does: ' + a.yes)
    assert.equal(a.no, 'Cancel')
    assert.ok(a.detail.endsWith(WHEN), a.detail)
    // One space between sentences, none doubled, nothing left over from joining.
    assert.doesNotMatch(said(a), / {2}|\.\S|undefined|null|NaN/, said(a))
    // The office's words: no jargon, no dashes, no shouting.
    assert.doesNotMatch(said(a) + a.yes, /tenant|slot|release|\u2014|\u2013|!/i, said(a))
  }
  assert.equal(WHEN, 'Guests see the change only once you save the menu and publish it.')
})
