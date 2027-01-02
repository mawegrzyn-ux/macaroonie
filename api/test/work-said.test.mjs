// What a typed method says (api/src/services/workSaid.js): Pepper's drafts
// take a time from it only when it says that time, and a figure of Pepper's own
// is pointed at. Both ways count: a made-up 75 degrees must never pass, and a
// cook who writes "2½ mins" must not be told the method has no time.
import test from 'node:test'
import assert from 'node:assert/strict'
import { figuresNotSaid, saysIt, secsSaid } from '../src/services/workSaid.js'

const M = 60, H = 3600, D = 86400
const secs = text => [...secsSaid(text)].sort((a, b) => a - b)

test('every ordinary way to write a time', () => {
  const cases = {
    [5 * M]: ['Fry for 5 minutes', 'fry 5mins', 'rest 5 min.', 'five minutes', 'a five-minute simmer', 'Cook for 5 or so minutes', 'cook for a good 5 minutes', '5 full minutes', 'for a further 5 minutes', '5 more minutes', 'for\u00a05\u200b minutes'],
    [30 * M]: ['1/2 hour', '\u00bd hour', 'half an hour', 'half hour', 'a half-hour', '1/2 an hour', '30 minutes', '0.5 hours', '.5 hours'],
    [90 * M]: ['1 1/2 hours', '1\u00bd hours', '1 \u00bd hours', 'one and a half hours', 'an hour and a half', '1 hour and a half', '1.5 hrs', '1,5 hours', '1h30', '1h 30', '1hr30min', '1hr 30mins', '1 hour 30 minutes', '1 hour and 30 minutes', '1:30 hours', 'ninety minutes'],
    [150]: ['2\u00bd minutes', '2 1/2 minutes', 'two and a half minutes', '2 and a half mins', 'two minutes and a half'],
    [90]: ['a minute and a half', '90secs', '1:30'],
    [15 * M]: ['a quarter of an hour', 'quarter of an hour', '1/4 hour', 'fifteen minutes'],
    [45 * M]: ['three quarters of an hour', 'three-quarters of an hour', '\u00be hour', 'forty five minutes', 'forty-five minutes'],
    [270]: ['4min30sec', '4 mins 30', '4:30'],
    [35 * M]: ['thirty-five minutes', 'thirty five minutes'],
    [60]: ['one minute', 'another minute', '1 more minute', 'a minute'],
    [120]: ['a couple of minutes', 'another 2 minutes'],
    [D]: ['a 24-hour cure', '1 day', 'a day'],
    [7 * D]: ['a week'],
  }
  for (const [want, texts] of Object.entries(cases)) for (const text of texts) assert.deepEqual(secs(text), [Number(want)], text)
})

test('ranges give both ends, sides and repeats the whole too, and hours with minutes only the whole', () => {
  for (const text of ['4 to 5 minutes', '4-5 mins', '4\u20135 minutes', 'four or five minutes', 'between 4 and 5 minutes']) assert.deepEqual(secs(text), [240, 300], text)
  assert.deepEqual(secs('one to two minutes'), [60, 120])
  for (const text of ['3 minutes per side', '3 minutes on each side', '3 minutes a side']) assert.deepEqual(secs(text), [180, 360], text)
  assert.deepEqual(secs('2 x 5 minutes'), [300, 600])
  assert.deepEqual(secs('Fry for 5 minutes, rest for 2 minutes'), [120, 300], 'two times are not one')
  for (const text of ['overnight', 'until golden', 'a second pan', '5 slices', '180 degrees', 'for 15', '3 m\u00e4hren']) assert.deepEqual(secs(text), [], text)
})

test('the words a time was read from stand in the method whole', () => {
  const yes = [['Fry the fish for 4 to 5 minutes', 'Fry the fish\nfor 4 to\r\n5 minutes at 180'], ['"Fry for 5 minutes."', 'Fry for 5 minutes at 180'], ['Don\'t move it', 'Don\u2019t move it for 5 minutes'], ['Saut\u00e9 for 5 minutes', 'Saute\u0301 for 5 minutes'],
    ['Press "go"', 'Press \u201cgo\u201d for 5 minutes'], ['Fry \u2026 for 5 minutes', 'Fry, turning once, for 5 minutes'], ['Fry for 5 minutes, then\u2026', 'Fry for 5 minutes, then rest it']]
  const no = [['5 minutes', 'Roast for 25 minutes'], ['1 minute', 'Fry for 11 minutes'], ['2 hours', 'Chill for 12 hours'], ['5 hours', 'Bake 1.5 hours'], ['2 hours', 'Simmer for 1/2 hours'], ['', 'Fry'], ['...', 'Fry'], ['Rest for 5 minutes', 'Fry for 5 minutes'], ['5 min', 'for 5 minutes']]
  for (const [quote, method] of yes) assert.equal(saysIt(quote, method), true, quote + ' in ' + method)
  for (const [quote, method] of no) assert.equal(saysIt(quote, method), false, quote + ' in ' + method)
})

test('a time, a temperature or a count of Pepper\'s own is found', () => {
  const cases = [
    ['Cook to 75 degrees', 'Melt 75 g butter. Cook the chicken through.', ['75 degrees']], ['Fry at 180 degrees', 'Flour the fish (180 g). Fry it.', ['180 degrees']], ['Fry at 180', 'Flour the fish (180 g). Fry it.', ['180']],
    ['Cook for 4 minutes', 'Cook the 4 fillets', ['4 minutes']], ['Boil for 1 hour', 'Boil it', ['1 hour']], ['Chill for an hour', 'Chill it', ['1 hour']], ['Fry for a couple of minutes', 'Fry it', ['2 minutes']],
    ['Hold above 63 degrees', 'Keep hot', ['63 degrees']], ['Cook to seventy-five degrees', 'Cook it', ['75 degrees']], ['Fry at a hundred and eighty', 'Fry it', ['180']], ['Bake at 180C', 'Bake at 350F', ['180c']],
    ['Cut into \u00bc inch slices', 'Slice it', ['0.25']], ['Cut into sixteen', 'Cut it up', ['16']], ['Cut into 8 and fry 5 minutes', 'Cut it and fry it', ['5 minutes', '8']], ['Bake for 1 hour 20 minutes', 'Bake for 1 hour. Rest 20 minutes', ['1 hour 20 minutes']],
  ]
  for (const [words, method, want] of cases) assert.deepEqual(figuresNotSaid(words, method), want, words + ' | ' + method)
})

test('what the method says, written another way, is no alarm', () => {
  const cases = [
    ['Cut into 1/4 inch slices', 'Cut into \u00bc inch slices'], ['Simmer for 1.5 hours', 'Simmer for 1\u00bd hours'], ['Simmer for 1 hour 30 minutes', 'Simmer for 90 minutes'], ['Fry 90 minutes', 'Fry 1 hour 30 minutes'], ['Chill for 24 hours', 'Chill for 1 day'],
    ['Cook for 15 minutes', 'Cook for quarter of an hour'], ['Heat the oven to 180C', 'Oven 180\u00b0C / gas mark 4'], ['Fry at 180\u00b0', 'Heat the oil to 180. Fry.'], ['Fry at 180 degrees', 'Fry at one hundred and eighty degrees'], ['Gas mark 6', 'gas mark six'],
    ['Use 1000 ml of water', 'Use 1,000 ml of water'], ['Cut 12 wedges', 'Cut a dozen wedges'], ['Cut 3cm pieces', 'Cut into 3 cm pieces'], ['Turn it on one side', 'Turn it'], ['Fry 4 to 5 minutes', 'Fry for 4-5 mins'], ['Turn the 2nd side', 'Turn the second side'],
    ['Fry 3 minutes on each side', 'Fry 3 mins per side'], ['Hold at -18', 'Hold at minus 18'], ['Fry until golden', 'Fry for 5 minutes'], ['Fry three at a time', 'Fry 3 at a time'], ['Bake 170-180\u00b0C', 'Bake at 170 to 180 degrees C'],
  ]
  for (const [words, method] of cases) assert.deepEqual(figuresNotSaid(words, method), [], words + ' | ' + method)
  assert.deepEqual(figuresNotSaid('Warm the 12 inch tortilla', 'Warm the tortilla', 'Tortilla 12 inch'), [], 'a figure in an ingredient\'s name')
})
