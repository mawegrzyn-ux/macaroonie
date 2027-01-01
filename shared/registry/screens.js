// shared/registry/screens.js: the Signage screens area's business objects
// (shared/registry/index.js says what a record holds).

export const objects = [
  {
    key: 'screens.screens', label: 'Signage screen', plural: 'Signage screens', words: ['screen', 'board', 'playlist', 'wall', 'display', 'menu screen', 'signage', 'poster'],
    table: 'screens', subjects: ['screens.screens', 'screens.boards', 'screens.playlists', 'screens.walls', 'screens.plays'],
    page: '/screens',
    actions: ['reload_screen', 'show_screen_message', 'take_message_off', 'change_screen_shows'],
  },
]
