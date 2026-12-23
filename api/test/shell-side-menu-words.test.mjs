// The office's Side menu page, redrawn (Counter step 8): where a page lands
// when it is dragged, and what the page says about the menu
// (admin/src/components/side-menu/sideMenuWords.js). A move is worked out
// here and sent to PATCH /api/nav/items/reorder or .../reparent, and shown
// at once as moved() has it: the two must agree.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as menu from '../../admin/src/components/side-menu/sideMenuWords.js'

const it = (id, parent_id, sort_order, more = {}) => ({ id, parent_id, sort_order, kind: 'link', label: id, route: '/' + id, hidden_role_ids: [], ...more })
const section = (id, sort_order) => it(id, null, sort_order, { kind: 'section', route: null })
const ITEMS = [
  section('Home', 0), section('Stock', 1), section('Empty', 2), it('Alone', null, 3),
  it('Today', 'Home', 0), it('Reports', 'Home', 1), it('Pepper', 'Home', 2),
  it('Orders', 'Stock', 0), it('Lists', 'Orders', 0), it('Suppliers', 'Orders', 1), it('Recipes', 'Stock', 1),
]
const under = (items, id) => (id ? menu.treeOf(items).flatMap(t => [{ node: t }, ...menu.rowsIn(t)]).find(r => r.node.id === id).node.children : menu.treeOf(items)).map(c => c.id)
const drop = (id, over, o) => { const m = menu.moveTo(ITEMS, id, over, o); return m && { m, items: menu.moved(ITEMS, m) } }

test('a row dropped on another of the same list takes its place', () => {
  assert.deepEqual(drop('Today', 'Pepper').m, { parent_id: 'Home', ids: ['Reports', 'Pepper', 'Today'] })
  assert.deepEqual(under(drop('Pepper', 'Today').items, 'Home'), ['Pepper', 'Today', 'Reports'])
  assert.deepEqual(under(drop('Stock', 'Home').items), ['Stock', 'Home', 'Empty', 'Alone'])
})

test('a page goes to the end of the section it is dropped in, or beside the page it is dropped on', () => {
  const into = drop('Reports', 'Stock', { into: true })
  assert.deepEqual(into.m, { id: 'Reports', parent_id: 'Stock', index: 2 })
  assert.deepEqual(under(into.items, 'Stock'), ['Orders', 'Recipes', 'Reports'])
  assert.deepEqual(under(into.items, 'Home'), ['Today', 'Pepper'])
  const rows = ['Orders', 'Lists', 'Suppliers', 'Recipes']
  assert.deepEqual(under(drop('Recipes', 'Suppliers', { rows }).items, 'Orders'), ['Lists', 'Recipes', 'Suppliers'], 'dragged up: in its place')
  assert.deepEqual(under(drop('Lists', 'Recipes', { rows }).items, 'Stock'), ['Orders', 'Recipes', 'Lists'], 'dragged down past it: after it')
  assert.equal(drop('Reports', 'Home', { into: true }), null, 'already there')
  assert.equal(drop('Orders', 'Lists'), null, 'never inside itself')
  assert.equal(drop('Orders', 'Orders'), null)
})

test('a page can be put in any section or under any page but its own', () => {
  const places = menu.placesFor(menu.treeOf(ITEMS), 'Orders').map(p => p.label)
  assert.ok(places.includes('In Stock') && places.includes('Under Recipes') && places.includes('Under Alone'))
  assert.ok(!places.some(p => /Orders|Lists|Suppliers/.test(p)))
})

test('the menu in words', () => {
  const tree = menu.treeOf(ITEMS)
  assert.equal(menu.menuSentence(tree, 8), '7 pages in 3 sections, and 1 on its own. Each has a key on the left.')
  assert.equal(menu.menuSentence(tree, 2), '7 pages in 3 sections, and 1 on its own. The first 2 have a key on the left, the rest are under More.')
  assert.equal(menu.menuSentence([], 8), 'The menu is empty.')
  assert.deepEqual([...menu.shownIds(tree)], ['Home', 'Stock', 'Alone'], 'a section with no page has no key')
  const roles = [{ id: 'o', label: 'Owner' }, { id: 'h', label: 'Host' }, { id: 'k', label: 'Kitchen' }, { id: 'x', label: 'Old', is_active: false }]
  assert.equal(menu.hiddenWords({ hidden_role_ids: [] }, roles), '')
  assert.equal(menu.hiddenWords({ hidden_role_ids: ['h', 'k'] }, roles), 'Hidden from Host and Kitchen')
  assert.equal(menu.hiddenWords({ hidden_role_ids: ['o', 'h', 'k'] }, roles), 'Hidden from everyone')
  assert.equal(menu.hiddenWords({ hidden_role_ids: ['gone'] }, roles), 'Hidden from 1 role')
})

test('taking a section off says which pages go with it', () => {
  const tree = menu.treeOf(ITEMS)
  const stock = menu.removeWords(tree.find(t => t.id === 'Stock'))
  assert.match(stock.text, /^The 4 pages in it go too\. Nobody finds them/)
  assert.match(menu.removeWords(tree.find(t => t.id === 'Home')).text, /^Today, Reports and Pepper go too\./)
  assert.equal(menu.removeWords(tree.find(t => t.id === 'Empty')).text, 'It has no pages in it.')
  assert.match(menu.removeWords(it('Menu', null, 0, { route: '/nav-designer' })).text, /this page, is one of them/)
})
