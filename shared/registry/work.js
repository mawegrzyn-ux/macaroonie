// shared/registry/work.js: the How we work area's business objects
// (shared/registry/index.js says what a record holds).

export const objects = [
  {
    key: 'work.processes', label: 'Process', plural: 'Processes', words: ['process', 'process flow', 'steps', 'how it is made', 'procedure', 'sop'],
    table: 'work_processes',
    page: '/how-we-work',
    actions: ['write_process', 'change_process', 'delete_process'],
  },
  {
    key: 'work.stations', label: 'Station', plural: 'Stations', words: ['station', 'work station', 'fry station'],
    table: 'work_stations',
    page: '/how-we-work',
    actions: ['change_stations', 'change_station_page'],
  },
]

export const notObjects = {}
