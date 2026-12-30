// What the menu screens' pages say (admin/src/components/screens/screenWords.js).
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  boardToDraw, boardsSentence, firstBoard, goesFrom, mergeOrder, messageReach, messageWhere, placeName, placesUsed, playlistSays, playlistsSentence, screenNow, screenShows, screenWall, screensSentence, usedOn, wallSays, wallsSentence,
} from '../../admin/src/components/screens/screenWords.js'

const NOW = Date.UTC(2026, 11, 23, 12, 0, 0)
const ago = mins => new Date(NOW - mins * 60_000).toISOString()
const screen = (name, more = {}) => ({ id: name, name, paired: true, last_seen_at: ago(1), status: {}, wall: null, shows: { kind: 'board', name: 'Lunch board' }, ...more })

test('how a screen stands, with what to do when it isn\'t working', () => {
  assert.deepEqual(screenNow(screen('A'), NOW), { word: 'Working', tone: 'done', todo: '' })
  assert.equal(screenNow(screen('A', { last_seen_at: ago(5) }), NOW).word, 'Last seen 5 minutes ago')
  assert.equal(screenNow(screen('A', { last_seen_at: ago(5) }), NOW).tone, 'late')
  assert.equal(screenNow(screen('A', { last_seen_at: null }), NOW).word, 'Not seen yet')
  assert.equal(screenNow(screen('A', { paired: false }), NOW).word, 'Not linked')
  assert.equal(screenNow(screen('A', { status: { error: 'The video won\'t play' } }), NOW).todo, 'It says: The video won\'t play')
})

test('what a screen shows now', () => {
  assert.equal(screenShows(screen('A', { status: { showing: { name: 'Lunch board' } } }), NOW), 'Shows Lunch board.')
  assert.equal(screenShows(screen('A', { shows: { kind: 'playlist', name: 'Weekday' }, status: { showing: { name: 'Dinner board' } } }), NOW), 'Shows Dinner board now, from the playlist Weekday.')
  assert.equal(screenShows(screen('A', { last_seen_at: ago(60), status: { showing: { name: 'Old board' } } }), NOW), 'Set to show Lunch board.', 'what it showed before it went off isn\'t now')
  assert.equal(screenShows(screen('A', { shows: null }), NOW), 'Nothing is picked for it to show yet.')
  const inWall = screen('A', { wall: { name: 'Counter wall', cols: 2, rows: 1, col: 1, row: 0 } })
  assert.equal(screenShows(inWall, NOW), 'Shows its part of Lunch board.')
  assert.equal(screenWall(inWall), 'Wall: Counter wall, right')
  assert.equal(placeName({ cols: 4, rows: 2, col: 2, row: 1 }), 'bottom screen 3')
})

test('the board drawn for a screen is the one it shows, or will show', () => {
  const lists = [{ id: 'p', items: [{ design_id: 'first' }, { design_id: 'second' }] }, { id: 'empty', items: [] }]
  const draw = more => boardToDraw(screen('A', more), lists, NOW)
  const showing = { status: { showing: { design_id: 'now' } } }
  assert.equal(draw({ design_id: 'own', ...showing }), 'now')
  assert.equal(draw({ design_id: 'own', ...showing, last_seen_at: ago(60) }), 'own', 'what it showed before it went off isn\'t what it is set to show')
  assert.equal(draw({ playlist_id: 'p' }), 'first')
  assert.deepEqual([draw({ playlist_id: 'empty' }), draw({})], [null, null])
  // In a wall its own board waits.
  const wall = { name: 'Counter wall', cols: 2, rows: 1, col: 1, row: 0 }
  assert.equal(draw({ paired: false, design_id: 'own', wall: { ...wall, design_id: 'wide' } }), 'wide')
  assert.equal(draw({ paired: false, design_id: 'own', wall: { ...wall, playlist_id: 'p' } }), 'first')
  assert.equal(draw({ paired: false, design_id: 'own', wall }), null)
})

test('the page says who needs a look', () => {
  assert.equal(screensSentence([], NOW), 'No screens here yet.')
  assert.equal(screensSentence([screen('A'), screen('B')], NOW), 'Both screens are working.')
  assert.equal(screensSentence([screen('A'), screen('Window', { last_seen_at: ago(180) })], NOW), '2 screens, 1 working. Window was last seen 3 hours ago.')
  assert.equal(screensSentence([screen('A', { paired: false }), screen('B', { paired: false }), screen('C', { paired: false })], NOW), '3 screens, none working. 3 need a look.')
})

test('a new order of one venue\'s screens leaves the others in their places', () => {
  assert.deepEqual(mergeOrder([{ id: 'a' }, { id: 'x' }, { id: 'b' }], ['b', 'a']), ['b', 'x', 'a'])
})

const ALL = [0, 1, 2, 3, 4, 5, 6]
const at = (id, start, end, days = ALL) => ({ design_id: id, schedule: { from: null, until: null, times: [{ days, start, end }] } })
const name = id => ({ l: 'Lunch board', d: 'Dinner board', o: 'Offers' })[id]

test('a playlist in a sentence', () => {
  assert.equal(playlistSays([at('d', '15:00', '23:00'), at('l', '08:00', '15:00')], name), 'Lunch board from 08:00 until 15:00, then Dinner board until 23:00.')
  assert.equal(playlistSays([at('l', '11:00', '15:00', [1, 2, 3, 4, 5]), at('d', '17:00', '22:00', [1, 2, 3, 4, 5])], name), 'Lunch board from 11:00 until 15:00, then Dinner board from 17:00 until 22:00. Mon to Fri only.')
  assert.equal(playlistSays([{ design_id: 'l', schedule: null }, { design_id: 'o', schedule: null }], name), 'Lunch board and Offers take turns.')
  assert.equal(playlistSays([{ design_id: 'l', schedule: null }], name), 'Lunch board, all the time.')
  assert.equal(playlistSays([at('l', '11:00', '15:00'), { design_id: 'o', schedule: null }], name), 'Lunch board every day 11:00 to 15:00. Offers all the time.')
  assert.equal(playlistSays([], name), 'No boards in it yet, so its screens show nothing.')
})

test('boards, playlists and walls say what is left to do', () => {
  assert.equal(usedOn({ screen_count: 2, playlist_count: 1, wall_count: 0 }), 'On 2 screens and 1 playlist.')
  assert.equal(usedOn({}), 'Not used yet.')
  assert.equal(boardsSentence([{ name: 'A', screen_count: 1, playlist_count: 0 }, { name: 'B', screen_count: 0, playlist_count: 0 }]), '2 boards. B isn\'t used yet.')
  assert.equal(playlistsSentence([{ name: 'A', screen_count: 0 }]), '1 playlist. It isn\'t on a screen yet.')
  const of = (n, used) => Array.from({ length: n }, (_, i) => ({ name: 'P' + i, screen_count: i < used ? 1 : 0 }))
  assert.equal(playlistsSentence(of(4, 1)), '4 playlists. P1, P2 and P3 aren\'t on a screen yet.')
  assert.equal(playlistsSentence(of(6, 1)), '6 playlists. 5 aren\'t on a screen yet.')
  assert.equal(goesFrom({ screen_count: 1 }, 'goes dark', 'go dark'), 'On 1 screen, which goes dark.')
  assert.equal(goesFrom({ screen_count: 1, wall_count: 1 }, 'goes dark', 'go dark'), 'On 1 screen and 1 wall, which go dark.')
  assert.equal(goesFrom({ screen_count: 0, playlist_count: 1 }, 'stops showing it', 'stop showing it'), 'On 1 playlist, which stops showing it.')
  assert.equal(goesFrom({ screen_count: 0 }, 'goes dark', 'go dark'), '')
  assert.equal(wallSays({ cols: 2, rows: 1, places: [{}] }), '2 across, 1 down. 1 of 2 places has a screen.')
  assert.equal(wallsSentence([{ name: 'Counter', cols: 2, rows: 1, places: [{}, {}], shows: null }]), '1 wall. Counter has nothing to show yet.')
})

test('a message: where it is, until when, and which screens have it', () => {
  const m = { id: 'm', words: 'Hi', places: null, ends_at: null }
  assert.equal(messageWhere(m, NOW), 'On every screen, until it is taken off.')
  assert.match(messageWhere({ ...m, places: ['Window', 'Counter'], ends_at: ago(-30) }, NOW), /^On the screens in Window and Counter, until \d\d:\d\d\.$/)
  const has = (name, ids, more) => screen(name, { status: { messages: ids }, ...more })
  assert.equal(messageReach(m, [has('A', ['m']), has('B', ['m'])], NOW), 'It is on all 2 screens.')
  assert.equal(messageReach(m, [has('A', ['m']), has('B', [])], NOW), 'It is on 1 of 2 screens. B hasn\'t answered.')
  assert.equal(messageReach(m, [has('A', ['m'], { last_seen_at: ago(60) })], NOW), 'It is on 0 of 1 screen. A hasn\'t answered.', 'what it said before it went off isn\'t now')
  assert.equal(messageReach({ ...m, places: ['window'] }, [has('A', ['m'], { place: 'Window' }), has('B', [])], NOW), 'It is on A.')
  assert.equal(messageReach(m, [has('A', [], { paired: false })], NOW), 'No linked screen hangs there.')
  const newer = { id: 'n', places: ['Window'] }
  assert.equal(messageReach(m, [has('A', ['n'], { place: 'Window' }), has('B', ['m'])], NOW, [newer, m]), 'It is on 1 of 2 screens. A newer message is over it on A.')
  assert.deepEqual(placesUsed([{ place: 'Window' }, { place: null }, { place: 'window ' }, { place: 'Bar' }]), ['Bar', 'Window'])
})

test('a venue\'s turn in a playlist has no board of its own', () => {
  assert.equal(playlistSays([{ design_id: 'l', schedule: null }, { design_id: null, venue_turn: true, schedule: null }], name), 'Lunch board and The venue\'s own take turns.')
  assert.equal(firstBoard({ items: [{ design_id: null }, { design_id: 'l' }] }), 'l')
  assert.equal(firstBoard({ items: [{ design_id: null }], fallback_design_id: 'q' }), 'q')
})
