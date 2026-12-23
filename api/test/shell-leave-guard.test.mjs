// The office's leave guard (fault 753): a menu link or a search result dropped
// work not saved without a word. The rules the shell asks by, no database:
//   1 which moves leave the page (admin/src/components/layout/leaveRule.js)
//   2 a page that holds work not saved is seen through the app's one signal,
//     leaveGuarded() (shared/signIn.js), and one that doesn't is not
//   3 only a click that opens the link in this tab is asked about
//   4 the question's words
//   5 a move that takes the page away after a change (another restaurant,
//     signing out) is never asked about twice: a Cancel to the browser's own
//     question would leave the page open with the change made
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LEAVE_QUESTION, goer, keptText, holdLeave, leavesPage, plainClick } from '../../admin/src/components/layout/leaveRule.js'
import { leaveGuarded } from '../../shared/signIn.js'

const at = (pathname, search = '', hash = '') => ({ pathname, search, hash, state: null, key: 'k' })

test('another page leaves', () => {
  assert.equal(leavesPage(at('/rota'), '/staff'), true)
  assert.equal(leavesPage(at('/access'), '/team'), true)
  assert.equal(leavesPage(at('/reports/abc'), '/reports'), true, 'up from what is open')
  assert.equal(leavesPage(at('/menus', '?edit=1'), '/menus/print-designs'), true, 'a page under it')
  assert.equal(leavesPage(at('/rota'), '/'), true, 'Home')
  assert.equal(leavesPage(at('/rota'), at('/staff')), true, 'a location as well as an address')
})

test('the same page with something else open leaves: the sidebar\'s Menus link closes the menu editor', () => {
  assert.equal(leavesPage(at('/menus', '?edit=1'), '/menus'), true)
  assert.equal(leavesPage(at('/menus', '?edit=1'), '/menus?edit=2'), true)
  assert.equal(leavesPage(at('/vouchers', '?tab=designs&design=1'), '/vouchers'), true)
  assert.equal(leavesPage(at('/rota'), '?tab=week'), true, 'a query alone is read against the page')
})

test('a link to where the person is, or to a part of it, stays', () => {
  assert.equal(leavesPage(at('/rota'), '/rota'), false)
  assert.equal(leavesPage(at('/rota'), '/rota/'), false)
  assert.equal(leavesPage(at('/'), '/'), false)
  assert.equal(leavesPage(at('/menus', '?edit=1'), '/menus?edit=1'), false)
  assert.equal(leavesPage(at('/vouchers', '?tab=designs&design=1'), '/vouchers?design=1&tab=designs'), false, 'the same query in another order')
  assert.equal(leavesPage(at('/help'), '/help#rota'), false)
  assert.equal(leavesPage(at('/help', '', '#menus'), '#rota'), false)
})

test('what isn\'t an address of the office leaves', () => {
  for (const to of ['https://example.com/rota', '//example.com', '/\\example.com', -1, null, undefined]) {
    assert.equal(leavesPage(at('/rota'), to), true, String(to))
  }
})

test('a page holding work not saved is seen while it holds it, whichever listener it uses', () => {
  const win = new EventTarget()
  assert.equal(leaveGuarded(win), false, 'nothing changed: links go at once')

  win.addEventListener('beforeunload', holdLeave)
  assert.equal(leaveGuarded(win), true, 'useUnsavedWork(true)')
  assert.equal(leaveGuarded(win), true, 'asking changes nothing')
  win.removeEventListener('beforeunload', holdLeave)
  assert.equal(leaveGuarded(win), false, 'saved: links go at once')

  win.addEventListener('beforeunload', () => {})
  assert.equal(leaveGuarded(win), false, 'a listener that doesn\'t cancel holds nothing')
  win.addEventListener('beforeunload', e => { e.preventDefault(); e.returnValue = '' })
  assert.equal(leaveGuarded(win), true, 'a designer\'s own listener')
})

test('only a click that opens the link in this tab is asked about', () => {
  const click = (over = {}) => ({ button: 0, defaultPrevented: false, metaKey: false, altKey: false, ctrlKey: false, shiftKey: false, ...over })
  assert.equal(plainClick(click()), true)
  for (const over of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }, { defaultPrevented: true }]) {
    assert.equal(plainClick(click(over)), false, JSON.stringify(over))
  }
})

test('the question says what happens, and its buttons what they do', () => {
  assert.deepEqual({ ...LEAVE_QUESTION }, {
    title: 'Leave without saving?',
    text: 'Your changes on this page aren\'t saved. If you leave now, they\'re lost.',
    stay: 'Keep editing',
    leave: 'Leave without saving',
  })
})

test('once the answer is to go, no page can hold the window back, so another restaurant is never half switched to', () => {
  const win = new EventTarget()
  // The shell's listener is there before any page adds its own.
  const goNow = goer(win)
  win.addEventListener('beforeunload', holdLeave)
  assert.equal(leaveGuarded(win), true, 'a page holding work not saved is seen')
  let went = false
  goNow(() => { went = true; assert.equal(leaveGuarded(win), false, 'and nothing stops the move') })
  assert.equal(went, true)
})

test('work kept from another week is named when the whole page goes', () => {
  assert.equal(keptText(['The rota']), 'The rota has changes that aren\'t saved, from a week you looked at before. If you leave now, they\'re lost.')
})
