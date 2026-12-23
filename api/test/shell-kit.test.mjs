// The office kit's rules (admin/src/components/kit/rules.js) and the check
// that keeps hand-drawn controls from coming back (scripts/check-kit.mjs).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { losesWork, picksSomething, windowStack, outsideAction, wrapFocus, saveState, answersNow, ANSWER_AFTER_MS, askerAgain, numberTyped, errorText } from '../../admin/src/components/kit/rules.js'
import { issueWords } from '../../admin/src/components/forms/plainWords.js'
import { handDrawn, countsOf, rises, lowered, isOffice } from '../../scripts/check-kit.mjs'

// `is` holds the simple selectors the element answers to, as its closest() would.
const el = (tagName, attrs = {}) => {
  const node = { tagName, type: attrs.type, getAttribute: k => attrs[k] ?? null }
  node.closest = sel => (sel.split(', ').some(s => (attrs.is || []).includes(s)) ? node : null)
  return node
}

test('a window closes on Escape or a tap beside it only when it holds no work', () => {
  assert.equal(outsideAction({}), 'close')
  assert.equal(outsideAction({ typed: true }), 'ask')
  // A button tapped counts where there is something to finish with, not in a window that only shows things.
  assert.equal(outsideAction({ picked: true, form: true }), 'ask')
  assert.equal(outsideAction({ picked: true, form: false }), 'close')
  // The window's own word goes first, either way.
  assert.equal(outsideAction({ dirty: false, typed: true, picked: true, form: true }), 'close')
  assert.equal(outsideAction({ dirty: true }), 'ask')
  assert.equal(losesWork(el('INPUT', { placeholder: 'e.g. Front till' })), true)
  assert.equal(losesWork(el('TEXTAREA')), true)
  assert.equal(losesWork(el('SELECT')), true)
  // Looking for something in a list loses nothing.
  assert.equal(losesWork(el('INPUT', { placeholder: 'Search dishes' })), false)
  assert.equal(losesWork(el('INPUT', { 'aria-label': 'Find a report' })), false)
  assert.equal(losesWork(el('INPUT', { type: 'search' })), false)
  assert.equal(losesWork(el('DIV')), false)
  assert.equal(picksSomething(el('BUTTON', { is: ['button'] })), true, 'Add period, a plus or a minus')
  assert.equal(picksSomething(el('DIV', { is: ['[role="checkbox"]'] })), true)
  assert.equal(picksSomething(el('BUTTON', { is: ['button', '[role="tab"]'] })), false, 'a tab only moves about')
  assert.equal(picksSomething(el('BUTTON', { is: ['button', '[aria-expanded]'] })), false, 'so does something folded open')
  assert.equal(picksSomething(el('P')), false)
})

test('with several windows open only the one on top hears Escape', () => {
  const s = windowStack()
  s.add('a'); s.add('b')
  assert.equal(s.isTop('a'), false)
  assert.equal(s.isTop('b'), true)
  s.remove('b')
  assert.equal(s.isTop('a'), true)
  s.remove('a')
  assert.equal(s.size(), 0)
  assert.equal(s.isTop('a'), false)
})

test('Tab goes round inside the window', () => {
  const [a, b, c] = ['a', 'b', 'c']
  assert.equal(wrapFocus([a, b, c], c, false), a)
  assert.equal(wrapFocus([a, b, c], a, true), c)
  assert.equal(wrapFocus([a, b, c], b, false), null)
  assert.equal(wrapFocus([a, b, c], 'outside', false), a)
  assert.equal(wrapFocus([], a, false), null)
  // A question's box in the window has the keyboard (it is no control itself): its Yes is next, never the window's Close.
  const [close, box, yes, no, save] = ['close', 'box', 'yes', 'no', 'save']
  assert.equal(wrapFocus([close, yes, no, save], box, false, 1), yes)
  assert.equal(wrapFocus([close, yes, no, save], box, true, 1), close)
  assert.equal(wrapFocus([close, yes], box, false, 2), close, 'the last thing in the window: round to the first')
  assert.equal(wrapFocus([yes, close], box, true, 0), close)
})

test('a Save says what is true: not saved yet, saved, not saved', () => {
  const base = { dirty: false, isPending: false, isSuccess: false, failed: false, changedSince: false }
  assert.equal(saveState(base), 'none')
  assert.equal(saveState({ ...base, dirty: true }), 'unsaved')
  assert.equal(saveState({ ...base, dirty: true, isPending: true }), 'saving')
  // Saved, and the page's own copy hasn't come back yet.
  assert.equal(saveState({ ...base, dirty: true, isSuccess: true }), 'saved')
  assert.equal(saveState({ ...base, isSuccess: true }), 'saved')
  // Changed again after the save.
  assert.equal(saveState({ ...base, dirty: true, isSuccess: true, changedSince: true }), 'unsaved')
  assert.equal(saveState({ ...base, dirty: true, failed: true }), 'failed')
})

test('the second tap of a double tap does not answer the question it opened', () => {
  assert.equal(answersNow(1000, 1000 + ANSWER_AFTER_MS - 1), false)
  assert.equal(answersNow(1000, 1000 + ANSWER_AFTER_MS), true)
})

test('a question gives the keyboard back to what asked it, also when its button was drawn again', () => {
  const btn = (words, attrs = {}) => ({ ...el('BUTTON', attrs), textContent: words, isConnected: !attrs.gone })
  const undo = btn('Undo', { 'data-testid': 'waste-undo' })
  assert.equal(askerAgain(undo, []), undo, 'still on the page')
  const gone = btn('Undo', { 'data-testid': 'waste-undo', gone: true })
  const again = btn(' Undo ', { 'data-testid': 'waste-undo' })
  assert.equal(askerAgain(gone, [btn('Close'), btn('Undo'), again]), again, 'its test id and its words')
  assert.equal(askerAgain(btn('', { 'aria-label': 'Delete rice', gone: true }), [btn('', { 'aria-label': 'Delete beef' })]), null, 'another row\'s is not it')
  // Two alike: it can't be told which, so neither.
  assert.equal(askerAgain(gone, [again, btn('Undo', { 'data-testid': 'waste-undo' })]), null)
  assert.equal(askerAgain(null, [again]), null, 'nobody asked: it was there as the page opened')
})

const PAGE = `
export default function Page() {
  return (
    <div>
      <h1 className="text-lg">Till</h1>
      <button type="button" onClick={() => a > b && go()} className="border">Go</button>
      <input value={x} className={cn(inputCls, 'w-28')} />
      <input type="checkbox" checked={x} />
      <input placeholder="e.g. 4" />
      {/* kit-ok: the whole row is one tap target */}
      <button onClick={open} className="w-full">Row</button>
      <div className="fixed inset-0 bg-black/40" />
    </div>
  )
}
function Card({ title }) {
  return <section>{title}</section>
}
export const Toggle = ({ value, ...props }) => <Switch checked={value} {...props} />
`

test('the check counts what is drawn by hand, and not what takes the kit', () => {
  assert.deepEqual(countsOf(handDrawn(PAGE)), { title: 1, button: 1, field: 1, window: 1, part: 1 })
})

test('the check reads what is drawn: not a comment, not a list called Tabs, and both orders of a window\'s classes', () => {
  const kinds = src => countsOf(handDrawn(src))
  assert.deepEqual(kinds('// a <button> and an <h1>\n/* <input> */\n{/* <select> */}\nconst x = 1 // <button>'), {})
  assert.deepEqual(kinds('<input type="file" accept="image/*" />\n<button>Go</button>\n/* end */'), { button: 1 }, 'the /* of accept is no comment')
  assert.deepEqual(kinds('const Tabs = [\'one\', \'two\']\nconst Drawer = lazy(() => import(\'./x\'))\n'), {})
  assert.deepEqual(kinds('function Card({ title }) {\n  return (\n    <Section title={title} />\n  )\n}\n'), {}, 'the kit under another name')
  assert.deepEqual(kinds('const Card = ({ title }) => (\n  <div className="border">{title}</div>\n)\n'), { part: 1 })
  assert.deepEqual(kinds('<div className="inset-0 z-50 fixed" />\n<div className="fixed z-40 inset-0" />\n<p className="absolute inset-0" />'), { window: 2 })
})

test('a count may fall and never rise, and a new file starts at none', () => {
  const f = 'admin/src/pages/Till.jsx'
  const was = { [f]: { title: 1, button: 1, field: 1, window: 1, part: 1 } }
  assert.deepEqual(rises({ [f]: PAGE }, was), [])
  const more = PAGE.replace('<h1', '<button className="border">More</button><h1')
  assert.deepEqual(rises({ [f]: more }, was).map(r => [r.kind, r.was, r.now]), [['button', 1, 2]])
  assert.deepEqual(rises({ 'admin/src/pages/New.jsx': '<button>x</button>' }, was).map(r => r.kind), ['button'])
  // --lower writes a fall and never a rise, and forgets a file that is gone.
  assert.deepEqual(lowered({ [f]: '<button>x</button><button>y</button>' }, { ...was, 'gone.jsx': { button: 2 } }), { [f]: { button: 1 } })
})

test('the phone app, the guides and the website canvas are not the office', () => {
  assert.equal(isOffice('admin/src/pages/Rota.jsx'), true)
  assert.equal(isOffice('admin/src/components/layout/AskBar.jsx'), true)
  assert.equal(isOffice('admin/src/components/staff/rota.jsx'), true)
  for (const f of ['admin/src/pages/mobile/MobileMore.jsx', 'admin/src/pages/help/rota.jsx', 'admin/src/pages/docs/kds.jsx',
    'admin/src/components/kit/button.jsx', 'admin/src/components/bookings/phone.jsx', 'admin/src/components/website-builder/canvas/BlockNode.jsx', 'admin/src/components/layout/Rail.jsx', 'admin/src/lib/x.jsx']) {
    assert.equal(isOffice(f), false, f)
  }
})

// `export { Field } from '@/components/kit'` hands Field on and does not bring
// it into the file: a <Field> drawn there too crashes the page as it opens,
// and the build says nothing.
test('a file that hands the kit on also imports what it draws itself', () => {
  const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../admin/src')
  let read = 0
  for (const f of fs.readdirSync(src, { recursive: true })) {
    if (!f.endsWith('.jsx')) continue
    const text = fs.readFileSync(path.join(src, f), 'utf8')
    const handed = [...text.matchAll(/^export \{([^}]*)\} from ['"]@\/components\/kit/gm)].flatMap(m => m[1].split(',').map(n => n.trim().split(' as ')[0]))
    if (!handed.length) continue
    read++
    const own = [...text.matchAll(/^import \{([^}]*)\} from/gm)].flatMap(m => m[1].split(',').map(n => n.trim().split(' as ').pop()))
    const missing = handed.filter(n => /^[A-Z]/.test(n) && new RegExp('<' + n + '\\b').test(text) && !own.includes(n) && !new RegExp('^(export )?function ' + n + '\\b', 'm').test(text))
    assert.deepEqual(missing, [], f + ' draws these and never imports them')
  }
  assert.ok(read >= 3, 'the files that hand the kit on were found')
})

test('a box of whole numbers keeps the point it was given, and cuts there', () => {
  assert.deepEqual(numberTyped('12.5'), { text: '12.5', value: 12 })
  assert.deepEqual(numberTyped('12,5', { max: 100 }), { text: '12,5', value: 12 })
  assert.deepEqual(numberTyped('12.5', { decimals: 1 }), { text: '12.5', value: 12.5 })
  assert.deepEqual(numberTyped('1.234', { decimals: 2 }), { text: '1.234', value: 1.23 })
  assert.deepEqual(numberTyped('250', { max: 100 }), { text: '250', value: 100 })
  assert.deepEqual(numberTyped('12,50', { decimals: 2 }), { text: '12,50', value: 12.5 }, 'a decimal comma')
  assert.deepEqual(numberTyped('1,250', { decimals: 2 }), { text: '1,250', value: 1250 }, 'and one that parts the thousands')
  assert.deepEqual(numberTyped(''), { text: '', value: null })
  assert.equal(numberTyped('.').value, undefined)
  assert.deepEqual(numberTyped('4%'), { text: '4', value: 4 })
})

test('an error is said in words somebody can act on', () => {
  assert.equal(errorText({ status: 409, body: { error: 'That name is taken.' } }), 'That name is taken.')
  assert.doesNotMatch(errorText({ status: 500, body: { error: 'Internal server error' } }), /server|internal/i)
  assert.match(errorText({ status: 502, body: null, message: 'HTTP 502' }), /Try again/)
  assert.equal(errorText({ status: 503, body: { error: 'Pepper is busy. Try again in a moment.' } }), 'Pepper is busy. Try again in a moment.')
  assert.match(errorText(new TypeError('Failed to fetch')), /connection/)
  assert.equal(errorText(new Error('Pick a day first.')), 'Pick a day first.')
})

test('a refused save says what is wrong, never "Validation error" or the checker\'s own words', () => {
  const refused = issues => errorText({ status: 400, body: { error: 'Validation error', issues } })
  assert.equal(refused({ title: [], url: ['Use a web address starting with https://'] }), 'Use a web address starting with https://')
  assert.equal(refused({ email: 'Enter a valid email address' }), 'Enter a valid email address', 'one message on its own')
  assert.equal(refused({ rate: ['Expected number, received string'], email: ['Enter a valid email address', 'Too long'] }), 'Enter a valid email address', 'a sentence before the checker\'s words')
  assert.equal(refused({ name: ['Required'] }), 'Something needed is still empty.')
  for (const issues of [{}, undefined, { rate: ['Expected number, received nan'] }]) assert.equal(refused(issues), 'Something here isn\'t right. Look at it again.')
  assert.equal(errorText({ status: 400, body: { error: 'That day is closed.', issues: { day: ['Invalid'] } } }), 'That day is closed.', 'the route\'s own sentence stays')
  // PlainForm says a field's issue under the field: the same words count as a sentence in both.
  for (const said of ['Required', 'Invalid', 'Invalid uuid', 'Expected string, received null', 'String must contain at most 200 character(s)', 'Number must be greater than 0', 'Array must contain at least 1 element(s)', 'Unrecognized key(s) in object: \'x\'', 'Enter a valid email address', 'Pick one'])
    assert.equal(refused({ f: [said] }) === said, issueWords(said) === said, said)
})
