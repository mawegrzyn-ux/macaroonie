// How we work on paper and on the phone, without a browser: the printed sheets
// (admin/src/components/work/paper.js) and what the phone's page says
// (workWords.js).
import test from 'node:test'
import assert from 'node:assert/strict'
import { processPaper, stationPaper } from '../../admin/src/components/work/paper.js'
import { phoneList, stepTimeWords, timeMissing, timed } from '../../admin/src/components/work/workWords.js'

const AT = new Date('2027-01-02T12:00:00Z')
const step = (id, words, over = {}) => ({ id, kind: 'other', station_id: 'fry', words, hands_secs: 10, wait_secs: 0, takes: [], picture: null, ...over })
const station = { id: 'fry', name: 'Fry & <drain>', colour: 'teal', type: 'work' }
const one = (over = {}) => ({
  name: 'Fish "burger"', kind: 'dish', stations: [station], lines: [{ key: 'i:1', qty: 120, unit: 'g', name: 'Cod' }], names: { 'i:1': 'Cod' },
  draft: false, recipe: { name: 'Fish "burger"', kind: 'dish', portions: 4, photo_url: null, head: null }, head_doc: null,
  work: { status: 'live', doc: { parts: [
    { id: 'p1', name: 'The fish', together: false, steps: [step('a', 'Fry the <cod>', { takes: ['i:1'], picture: '/uploads/t/a.jpg', wait_secs: 300 }), step('b', 'Drain', { hands_secs: null })] },
    { id: 'p2', name: '', together: true, steps: [step('c', '')] },
  ] } }, ...over,
})
const textOf = html => html.slice(html.indexOf('<body>')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

test('a process on paper: every step by its number, its picture, the amounts and what they make', () => {
  const html = processPaper(one(), AT), says = textOf(html)
  assert.match(says, /1 Fry the &lt;cod&gt; Fry &amp; &lt;drain&gt; 10 sec of hands, then 5 min to wait Goes in: Cod 120 g/)
  assert.match(says, /2 Drain .* Part 2 At the same time as The fish, to be ready together .* 3 Nobody has written this step yet/)
  assert.match(says, /The amounts make 4 portions/)
  assert.match(says, /at least 5 min 10 sec from start to ready/, 'a time nobody knows is never added up as if it were there')
  assert.match(says, /Printed 2 January 2027/)
  assert.equal(html.match(/<img /g).length, 1)
  const twice = one(); twice.work.doc.parts[1].steps[0].takes = ['i:1']
  assert.match(textOf(processPaper(twice, AT)), /Goes in: Cod \(also in another step\)/)
  assert.doesNotMatch(says, /draft/)
  assert.doesNotMatch(html, /<cod>|<drain>/, 'what people typed is text')
})

test('a draft says so on paper, and a variation whose steps it prints', () => {
  assert.match(textOf(processPaper(one({ draft: true }), AT)), /This is a draft\. Nobody has checked it yet\./)
  const follows = one({ head_doc: one().work.doc, work: null }); follows.recipe.head = { name: 'Fish supper' }
  assert.match(textOf(processPaper(follows, AT)), /Made as Fish supper\..*Fry the/)
  assert.match(textOf(processPaper({ ...follows, draft: true }, AT)), /Made as Fish supper\. This is a draft\./, 'the steps it follows are one')
  const own = one({ recipe: null, kind: 'own', lines: null })
  assert.doesNotMatch(textOf(processPaper(own, AT)), /amounts|120 g/)
})

test('a station on paper: only what somebody wrote, and everything done there', () => {
  const here = [{ name: 'Fish burger', status: 'head', draft: true, steps: [{ no: 1, words: 'Fry' }, { no: 3, words: '' }] }]
  const full = textOf(stationPaper({ station, here, page: { about: 'Hot & busy', picture: null, kit: [{ name: 'Blue tongs', note: 'fish' }, { name: 'Timer', note: '' }], always: ['Drain'], never: [] } }, AT))
  assert.match(full, /Hot &amp; busy What you need here Blue tongs : fish Timer Always Drain What is done here Fish burger , steps 1 and 3: Fry; not written yet \(a draft\)/)
  assert.doesNotMatch(full, /Never/)
  const bare = textOf(stationPaper({ station, here: [], page: { about: '', picture: null, kit: [], always: [], never: [] } }, AT))
  assert.doesNotMatch(bare, /need here|Always|done here/)
})

test('the phone says a step\'s times in words, and which of them nobody knows', () => {
  assert.equal(stepTimeWords(step('a', '', { hands_secs: 30, wait_secs: 240 })), '30 sec of hands, then 4 min to wait')
  assert.equal(stepTimeWords(step('a', '', { hands_secs: 0, wait_secs: 240 })), '4 min to wait')
  assert.equal(stepTimeWords(step('a', '', { hands_secs: null, wait_secs: 0 })), '')
  assert.equal(timeMissing(step('a', '')), '')
  assert.match(timeMissing(step('a', '', { hands_secs: null })), /hands are busy/)
  assert.match(timeMissing(step('a', '', { wait_secs: null })), /this waits/)
  assert.match(timeMissing(step('a', '', { hands_secs: null, wait_secs: null })), /how long this takes/)
})

test('the stopwatch: whole seconds, never none, never more than a step may take', () => {
  assert.equal(timed(1000, 43_400), 42)
  assert.equal(timed(1000, 1100), 1)
  assert.equal(timed(0, 30 * 86400_000), 7 * 86400)
})

test('the phone\'s list: what has steps; a search also names what has none yet', () => {
  const works = [{ name: 'Fish burger', category: 'Mains', status: 'live' }, { name: 'Fish cakes', category: 'Mains', status: 'none' }, { name: 'Close the bar', status: 'draft' }]
  assert.deepEqual(phoneList(works, ''), { shown: [works[0], works[2]], without: [] })
  assert.deepEqual(phoneList(works, 'fish '), { shown: [works[0]], without: ['Fish cakes'] })
  assert.deepEqual(phoneList(works, 'soup'), { shown: [], without: [] })
})
