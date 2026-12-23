// The office kit's rules (admin/src/components/kit/rules.js) and the check
// that keeps hand-drawn controls from coming back (scripts/check-kit.mjs).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { losesWork, picksSomething, windowStack, outsideAction, wrapFocus, saveState, answersNow, ANSWER_AFTER_MS } from '../../admin/src/components/kit/rules.js'
import { handDrawn, countsOf, rises, lowered, isOffice } from '../../scripts/check-kit.mjs'

const el = (tagName, attrs = {}) => ({ tagName, type: attrs.type, getAttribute: k => attrs[k] ?? null, closest: sel => (attrs.matches?.includes(sel) || (attrs.pressed && sel.includes('[aria-pressed]')) ? {} : null) })

test('a window closes on Escape or a tap beside it only when nothing was typed or chosen in it', () => {
  assert.equal(outsideAction({ typed: false }), 'close')
  assert.equal(outsideAction({ typed: true }), 'ask')
  assert.equal(losesWork(el('INPUT', { placeholder: 'e.g. Front till' })), true)
  assert.equal(losesWork(el('TEXTAREA')), true)
  assert.equal(losesWork(el('SELECT')), true)
  // Looking for something in a list loses nothing.
  assert.equal(losesWork(el('INPUT', { placeholder: 'Search dishes' })), false)
  assert.equal(losesWork(el('INPUT', { 'aria-label': 'Find a report' })), false)
  assert.equal(losesWork(el('INPUT', { type: 'search' })), false)
  assert.equal(losesWork(el('DIV')), false)
  assert.equal(picksSomething(el('BUTTON', { pressed: true })), true)
  assert.equal(picksSomething(el('BUTTON')), false)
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
