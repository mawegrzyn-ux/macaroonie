// The office's rail and its one venue (admin/src/components/layout): which
// sections have a key, which one the person is in, icons, and the venue kept.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { KEYS_MAX, initials, keysThatFit, linkAt, railSections, rowsOf, sectionIcon } from '../../admin/src/components/layout/railRule.js'
import { chosenVenue } from '../../admin/src/components/layout/venueRule.js'
import { SECTIONS } from '../../shared/nav/sections.js'

const link = (label, route, children = []) => ({ kind: 'link', id: route, label, route, icon: 'Dot', children })
const TREE = [
  { kind: 'section', id: 's1', label: 'Service', children: [link('Timeline', '/timeline'), link('Online orders', '/orders', [link('Ordering setup', '/orders/settings')])] },
  { kind: 'section', id: 's2', label: 'Our own', icon: 'Star', children: [link('Menus', '/menus'), link('Tax rates', '/menus/tax')] },
  { kind: 'section', id: 's3', label: 'Empty', children: [] },
  link('Home', '/'),
]

test('a section with no page in it has no key, and a link alone has its own', () => {
  assert.deepEqual(railSections(TREE).map(s => [s.label, s.links.length]), [['Service', 3], ['Our own', 2], ['Home', 1]])
  assert.deepEqual(railSections(undefined), [])
})

test('a section inside a section: its pages are in the outer one\'s panel', () => {
  const nested = [{ kind: 'section', id: 'o', label: 'Outer', children: [link('Menus', '/menus', [link('Tax rates', '/menus/tax')]),
    { kind: 'section', id: 'i', label: 'Inner', children: [link('Rota', '/rota')] }] }]
  const [outer] = railSections(nested)
  assert.deepEqual(outer.links.map(l => l.route), ['/menus', '/menus/tax', '/rota'])
  assert.deepEqual(rowsOf(outer.node).map(n => n.route), ['/menus', '/rota'], 'a page\'s own sub-pages stay under it')
  assert.equal(linkAt([outer], '/rota').section.label, 'Outer')
})

test('the key lit is the section of the page with the longest address the person is under', () => {
  const s = railSections(TREE)
  assert.equal(linkAt(s, '/orders/settings').link.route, '/orders/settings')
  assert.equal(linkAt(s, '/menus/tax').section.label, 'Our own')
  assert.equal(linkAt(s, '/menus/print-designs/7').link.route, '/menus')
  assert.equal(linkAt(s, '/').section.label, 'Home')
  // Home is only its own address, and a longer word is another page.
  assert.equal(linkAt(s, '/menuscreens'), null)
  assert.equal(linkAt(s, '/nowhere'), null)
})

test('as many keys as fit, two at the least and eight at the most', () => {
  assert.equal(keysThatFit(800, 11), KEYS_MAX)
  assert.equal(keysThatFit(700, 11), 7)
  assert.equal(keysThatFit(420, 11), 3)
  assert.equal(keysThatFit(200, 11), 2)
  assert.equal(keysThatFit(1000, 4), 4)
})

test('a section shows the icon the group picked, else the standard one, else its first page\'s', () => {
  const [service, own] = railSections(TREE)
  assert.equal(sectionIcon(service, SECTIONS), 'ConciergeBell')
  assert.equal(sectionIcon(own, SECTIONS), 'Star')
  assert.equal(sectionIcon({ node: {}, label: 'Something else', links: [{ icon: 'Dot' }] }, SECTIONS), 'Dot')
  for (const s of SECTIONS) assert.ok(/^[A-Z][A-Za-z0-9]+$/.test(s.icon || ''), s.label + ' has an icon')
})

test('a group with no logo shows two letters', () => {
  assert.equal(initials('Thai House'), 'TH')
  assert.equal(initials(' nando '), 'na')
  assert.equal(initials(''), 'M')
})

test('the venue is the one chosen while the group has it, else the first', () => {
  const venues = [{ id: 'a' }, { id: 'b' }]
  assert.equal(chosenVenue(venues, 'b'), 'b')
  assert.equal(chosenVenue(venues, 'gone'), 'a')
  assert.equal(chosenVenue(venues, ''), 'a')
  assert.equal(chosenVenue([], 'a'), '')
})
