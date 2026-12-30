// src/reports/catalogue/screens.js
//
// Signage screens (docs/REPORTS.md 20, phase 3d): the screens on the Menu
// screens page, the boards, playlists and walls they show. As those pages
// show them: what a screen shows is its wall's board or playlist when it is
// in a wall, else its own, a playlist before a board (routes/screens.js
// screenView()); online means it talked to us in the last two and a half
// minutes (ONLINE_MS there).
//
// Whether a screen is linked to a device now can't be reported: that is its
// device's key, which reports never read. "Last linked" is when a code last
// linked one.

import { subject, text, number, yesno, choice, moment, duration, count, sum, one, many } from './define.js'

const ROTATIONS = { 0: 'Upright', 90: 'Turned right', 180: 'Upside down', 270: 'Turned left' }
const FITS = { contain: 'Fit (bars if the shape differs)', cover: 'Fill (crop the edges)', stretch: 'Stretch' }

// Seconds since a screen last talked to us that still count as online. A
// screen that has never talked to us isn't online (no, not unknown).
const ONLINE = "COALESCE({t}.last_seen_at > now() - interval '150 seconds', false)"

// What a row (a screen or a wall) shows of its own: a playlist before a board.
const showsKind = (p, d) => `(CASE WHEN ${p} IS NOT NULL THEN 'playlist' WHEN ${d} IS NOT NULL THEN 'board' END)`
const showsName = (p, d) => `(CASE WHEN ${p} IS NOT NULL THEN (SELECT x.name FROM screen_playlists x WHERE x.id = ${p} AND x.tenant_id = {t}.tenant_id)
   WHEN ${d} IS NOT NULL THEN (SELECT x.name FROM screen_designs x WHERE x.id = ${d} AND x.tenant_id = {t}.tenant_id) END)`

// A screen in a wall shows the wall's; its own board or playlist waits.
const WALL = (col) => `(SELECT w.${col} FROM screen_walls w WHERE w.id = {t}.wall_id AND w.tenant_id = {t}.tenant_id)`
const inWall = '({t}.wall_id IS NOT NULL)'
const effective = col => `(CASE WHEN ${inWall} THEN ${WALL(col)} ELSE {t}.${col} END)`

const SHOWS = { playlist: 'A playlist', board: 'A board' }

/** Where these subjects come in the catalogue (index.js gathers this folder by it, then by file name). */
export const order = 150

/**
 * This area's tables that no subject reads, and why (decisions.js gathers
 * them): settings (how something is set up) and out ({ reason: [tables] }).
 */
export const decisions = {
  out: {
    'Tokens, codes and sessions': ['screen_pairings'],
    'Layouts and designs with nothing to count': ['screen_playlist_items'],
    'Notices that came and went': ['screen_messages'],
  },
}

export const subjects = [
  subject({
    key: 'screens.screens',
    label: 'Signage screens',
    one: 'signage screen',
    area: 'tech',
    module: 'screens',
    about: 'The signage screens on the Digital signage page (menu boards and order ready boards): what each shows and when it last talked to us. A screen in a wall shows the wall\'s board or playlist.',
    from: 'screens',
    name: 'name',
    venue: 'venue_id',
    fields: {
      name: text('name'),
      place: text('place', { label: 'Where it hangs', empty: 'Not said' }),
      code: text('short_code', { label: 'ID', about: 'The short code the Digital signage page shows (S1).' }),
      shows_kind: choice({ sql: showsKind(effective('playlist_id'), effective('design_id')) }, SHOWS, { label: 'Shows a', empty: 'Nothing' }),
      shows: text({ sql: showsName(effective('playlist_id'), effective('design_id')) }, { label: 'Shows', empty: 'Nothing', about: 'The board or playlist on it now: its wall\'s when it is in a wall.' }),
      in_wall: yesno({ sql: inWall }, { label: 'In a wall' }),
      wall_place: text({ sql: "(CASE WHEN {t}.wall_id IS NOT NULL THEN 'Column ' || ({t}.wall_col + 1) || ', row ' || ({t}.wall_row + 1) END)" }, { label: 'Place in the wall' }),
      online: yesno({ sql: ONLINE }, { label: 'Online now', about: 'It talked to us in the last two and a half minutes, as on the Digital signage page.' }),
      last_seen_at: moment('last_seen_at', { label: 'Last seen' }),
      linked_at: moment('paired_at', { label: 'Last linked', about: 'When a code last linked a device to it. A screen disconnected since keeps the time.' }),
      app_version: text('app_version', { label: 'Player version' }),
      width: number('width', { label: 'Width (px)', decimals: 0 }),
      height: number('height', { label: 'Height (px)', decimals: 0 }),
      mounted: choice({ sql: '({t}.rotation::text)' }, ROTATIONS, { label: 'Mounted' }),
      fit: choice('fit', FITS, { label: 'When the board\'s shape differs' }),
      added_at: moment('created_at', { label: 'Added' }),
    },
    measures: {
      screens: count({ label: 'Signage screens' }),
      online_now: count({ label: 'Online now', where: ONLINE, about: 'Screens that talked to us in the last two and a half minutes.' }),
      in_walls: count({ label: 'In a wall', where: inWall }),
      showing_nothing: count({ label: 'Showing nothing', where: `(${showsKind(effective('playlist_id'), effective('design_id'))} IS NULL)`, about: 'Screens with no board or playlist (their wall\'s, when in a wall).' }),
    },
    links: {
      wall: one('screens.walls', 'wall_id', { label: 'Wall' }),
      board: one('screens.boards', 'design_id', { label: 'Its own board', about: 'The board it shows when it isn\'t in a wall.' }),
      playlist: one('screens.playlists', 'playlist_id', { label: 'Its own playlist', about: 'The playlist it shows when it isn\'t in a wall.' }),
    },
    list: ['name', 'code', 'venue.name', 'shows', 'online', 'last_seen_at'],
    sort: [{ by: 'name', dir: 'asc' }],
    // Its device's key, what the device last reported about itself, and its
    // place on the page.
    skip: ['practice_venue_id', 'secret_hash', 'device_info', 'status', 'sort_order', 'updated_at'],
  }),

  subject({
    key: 'screens.boards',
    label: 'Signage boards',
    one: 'board',
    area: 'tech',
    module: 'screens',
    about: 'The boards on the Signage boards page, and the pictures and videos put straight on a screen: shared by every location, or one location\'s own.',
    from: 'screen_designs',
    name: 'name',
    open: { page: '/screens/boards/:id', module: 'screens' },
    fields: {
      name: text('name'),
      kind: choice('kind', { board: 'A board', media: 'A picture or a video' }, { label: 'What it is' }),
      whose: text({ sql: "COALESCE((SELECT v.name FROM venues v WHERE v.id = {t}.venue_id AND v.tenant_id = {t}.tenant_id), 'Every location')" }, { label: 'Whose', about: 'Every location shares it, or it is one location\'s own.' }),
      width: number('width', { label: 'Width (px)', decimals: 0 }),
      height: number('height', { label: 'Height (px)', decimals: 0 }),
      blocks: number({ sql: "(CASE WHEN jsonb_typeof({t}.layout->'blocks') = 'array' THEN jsonb_array_length({t}.layout->'blocks') ELSE 0 END)" }, { label: 'Blocks', decimals: 0 }),
      made_by: text('created_by', { label: 'Made by', pii: true }),
      changed_by: text('updated_by', { label: 'Last changed by', pii: true }),
      made_at: moment('created_at', { label: 'Made' }),
      changed_at: moment('updated_at', { label: 'Last changed' }),
    },
    measures: {
      boards: count({ label: 'Boards' }),
    },
    links: {
      screens: many('screens.screens', 'design_id', { label: 'Screens with it as their own' }),
      walls: many('screens.walls', 'design_id', { label: 'Walls showing it' }),
    },
    list: ['name', 'whose', 'width', 'height', 'changed_at', 'changed_by'],
    sort: [{ by: 'name', dir: 'asc' }],
  }),

  subject({
    key: 'screens.playlists',
    label: 'Signage playlists',
    one: 'playlist',
    area: 'tech',
    module: 'screens',
    about: 'The playlists on the Signage playlists page: boards that take turns, each for some seconds.',
    from: 'screen_playlists',
    name: 'name',
    fields: {
      name: text('name'),
      whose: text({ sql: "COALESCE((SELECT v.name FROM venues v WHERE v.id = {t}.venue_id AND v.tenant_id = {t}.tenant_id), 'Every location')" }, { label: 'Whose', about: 'Every location shares it, or it is one location\'s own.' }),
      in_turn: yesno('in_turn', { label: 'Takes its turn', about: 'A location\'s own playlist that shows in the ones every location shares.' }),
      boards: number({ sql: '(SELECT count(*) FROM screen_playlist_items i WHERE i.playlist_id = {t}.id AND i.tenant_id = {t}.tenant_id)' }, { label: 'Boards in it', decimals: 0 }),
      seconds: number({ sql: '(SELECT COALESCE(sum(i.duration_secs), 0) FROM screen_playlist_items i WHERE i.playlist_id = {t}.id AND i.tenant_id = {t}.tenant_id)' }, { label: 'Seconds round', decimals: 0, about: 'How long it takes to show every board once, times of day aside.' }),
      made_at: moment('created_at', { label: 'Made' }),
      changed_at: moment('updated_at', { label: 'Last changed' }),
    },
    measures: {
      playlists: count({ label: 'Playlists' }),
    },
    links: {
      screens: many('screens.screens', 'playlist_id', { label: 'Screens with it as their own' }),
      walls: many('screens.walls', 'playlist_id', { label: 'Walls showing it' }),
    },
    list: ['name', 'whose', 'boards', 'seconds', 'changed_at'],
    sort: [{ by: 'name', dir: 'asc' }],
    skip: ['fallback_design_id'],
  }),

  subject({
    key: 'screens.plays',
    label: 'What the screens showed',
    one: 'thing shown on a day',
    area: 'tech',
    module: 'screens',
    about: 'How long each signage screen showed each board, picture or video each day, as the screen counted it itself, also while it had no internet. It can\'t tell whether the TV was switched on. Counted since 30 Dec 2026.',
    from: 'screen_plays',
    name: 'name',
    venue: 'venue_id',
    date: { sql: '{t}.day', label: 'Day' },
    fields: {
      name: text('name', { label: 'Shown' }),
      shown_for: duration('seconds', { label: 'Shown for' }),
      times: number('times', { label: 'Times it came on', decimals: 0 }),
    },
    measures: {
      time_shown: sum('seconds', { type: 'duration', label: 'Time shown' }),
      came_on: sum('times', { type: 'number', label: 'Times it came on' }),
      days: count({ label: 'Days and screens it was on' }),
    },
    links: {
      screen: one('screens.screens', 'screen_id', { label: 'Screen' }),
      board: one('screens.boards', 'design_id', { label: 'Board', about: 'Empty for one deleted since; its name is kept.' }),
    },
    list: ['date', 'screen.name', 'name', 'shown_for', 'times'],
    sort: [{ by: 'date', dir: 'desc' }],
    skip: ['run', 'updated_at'],
  }),

  subject({
    key: 'screens.walls',
    label: 'Signage walls',
    one: 'wall',
    area: 'tech',
    module: 'screens',
    about: 'The walls on the Signage walls page: screens side by side showing one board or playlist across them.',
    from: 'screen_walls',
    name: 'name',
    venue: 'venue_id',
    fields: {
      name: text('name'),
      columns: number('cols', { label: 'Across', decimals: 0 }),
      rows: number('rows', { label: 'Down', decimals: 0 }),
      places: number({ sql: '({t}.cols * {t}.rows)' }, { label: 'Places', decimals: 0, adds: true }),
      gap: number('gap', { label: 'Gap (px)', decimals: 0 }),
      shows_kind: choice({ sql: showsKind('{t}.playlist_id', '{t}.design_id') }, SHOWS, { label: 'Shows a', empty: 'Nothing' }),
      shows: text({ sql: showsName('{t}.playlist_id', '{t}.design_id') }, { label: 'Shows', empty: 'Nothing' }),
      made_at: moment('created_at', { label: 'Made' }),
    },
    measures: {
      walls: count({ label: 'Walls' }),
    },
    links: {
      board: one('screens.boards', 'design_id', { label: 'Board' }),
      playlist: one('screens.playlists', 'playlist_id', { label: 'Playlist' }),
      screens: many('screens.screens', 'wall_id', { label: 'Screens in it' }),
    },
    list: ['name', 'venue.name', 'columns', 'rows', 'shows'],
    sort: [{ by: 'name', dir: 'asc' }],
    skip: ['sort_order', 'updated_at'],
  }),
]
