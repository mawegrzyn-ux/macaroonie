// shared/pepperGaps/work.js: what a person can do in How we work, and how far Pepper
// gets with each. shared/pepperGaps/index.js says what a line holds; the Docs page section
// "What Pepper can't do yet" draws it. Read against the code on 2 Jan 2027: when a tool, a
// route or a page of this area changes, change its line here in the same pull request.

export const area = 'work'
export const checked = '2027-01-02'

const FILE = 'api/src/ai/tools/work.js'

export const lines = [
  {
    id: 'work.see-list', page: '/how-we-work', where: 'How we work, the list', kind: 'see',
    what: 'See which dishes, prep recipes and processes of your own have their steps, how long each takes, the stations it goes through, and which are drafts or miss something',
    pepper: 'yes', tools: ['find_processes'],
    routes: ['GET /api/work'],
    note: 'Up to 40 an answer.',
    proof: FILE + ' find_processes reads GET /api/work and filters by words, state and station, as WorkList.jsx does.',
    check: 'ran',
  },
  {
    id: 'work.see-steps', page: '/how-we-work', where: 'How we work, one process', kind: 'see',
    what: 'See the steps of one: what happens at which station, hands and waiting, what goes in, what is missing, and the typed method',
    pepper: 'yes', tools: ['process_steps'],
    routes: ['GET /api/work/recipes/:recipeId', 'GET /api/work/own/:workId'],
    note: 'The clock picture is on the page only; the tool gives the totals and which parts are made at the same time.',
    proof: FILE + ' process_steps reads the page\'s own route and returns every step by number, the totals of timesOf() and docProblems().',
    check: 'ran',
  },
  {
    id: 'work.write', page: '/how-we-work', where: 'How we work, one process', kind: 'add',
    what: 'Write the steps of a recipe, or of a process of your own',
    pepper: 'yes', tools: ['write_process'],
    routes: ['PUT /api/work/recipes/:recipeId', 'POST /api/work/own'],
    note: 'Always a draft. Times nobody said show as not known, and the card says how many.',
    proof: FILE + ' write_process makes the whole doc from names and saves it with status draft; Undo puts back what was there.',
    check: 'ran',
  },
  {
    id: 'work.draft-many', page: '/how-we-work', where: 'How we work, First drafts by Pepper', kind: 'add',
    what: 'Have the steps of many recipes drafted in one go, look at each, and keep the ones that are right',
    pepper: 'part', tools: ['write_process', 'find_processes'],
    routes: ['POST /api/ai/work/recipes/:recipeId/draft', 'PUT /api/work/recipes/:recipeId'],
    missing: 'In the chat Pepper writes one recipe a card. For many it gives the link to the page, where it drafts them and the person looks.',
    says: 'Write the steps of all my dishes that have none',
    buildOn: 'draftSteps() (api/src/services/workDraftAi.js) drafts one recipe; a card would have to show every step of every draft.',
    size: 'medium', worth: 'low', who: 'Whoever writes the book, once at the start',
    risk: [],
    proof: 'admin/src/components/work/DraftMany.jsx asks the route for one recipe at a time and saves each kept draft with the page\'s own PUT; ' + FILE + ' find_processes gives the page\'s address.',
    check: 'ran',
  },
  {
    id: 'work.change', page: '/how-we-work', where: 'How we work, one process', kind: 'change',
    what: 'Change a step\'s words, station, kind, times, picture or what goes in; add, move, copy or delete a step or a part; name a part, or make it at the same time as the one above; give a process of your own another name',
    pepper: 'yes', tools: ['change_process'],
    routes: ['PUT /api/work/recipes/:recipeId', 'PUT /api/work/own/:workId'],
    note: 'A picture is one sent in the chat, or one in Media by its name. A copy of a step is a step added with the same words. A variation that follows its head recipe gets steps of its own with write_process.',
    proof: FILE + ' changePlan() covers change_step, add_step, move_step, remove_step, change_part, add_part, move_part, remove_part, rename.',
    check: 'ran',
  },
  {
    id: 'work.checked', page: '/how-we-work', where: 'How we work, one process, Checked', kind: 'approve',
    what: 'Tick that the steps are checked and are how you do it, or make them a draft again',
    pepper: 'yes', tools: ['change_process'],
    routes: ['PUT /api/work/recipes/:recipeId', 'PUT /api/work/own/:workId'],
    note: 'Only when the person says they checked it: the tool\'s description says so.',
    proof: FILE + ' change_process takes checked and refuses it while something that stops it is missing, as the route does (422 not_ready).',
    check: 'ran',
  },
  {
    id: 'work.delete', page: '/how-we-work', where: 'How we work, one process, Delete', kind: 'delete',
    what: 'Delete the steps of a recipe, or a process of your own',
    pepper: 'yes', tools: ['delete_process'],
    routes: ['DELETE /api/work/recipes/:recipeId', 'DELETE /api/work/own/:workId'],
    proof: FILE + ' delete_process is destructive: its card asks for a typed word.',
    check: 'ran',
  },
  {
    id: 'work.stations', page: '/how-we-work', where: 'How we work, Stations', kind: 'setup',
    what: 'Name the stations, say what each is for, give it a colour, put them in order, and take one away that no step uses',
    pepper: 'yes', tools: ['change_stations'],
    routes: ['GET /api/work/stations', 'PUT /api/work/stations'],
    proof: FILE + ' change_stations sends the whole list with its version, as Stations.jsx does; Undo puts the list back.',
    check: 'ran',
  },
  {
    id: 'work.station-page', page: '/how-we-work', where: 'How we work, Stations, one station\'s page', kind: 'change',
    what: 'Read and write a station\'s own page: what it is for, its picture, its kit, always and never; and see everything done there',
    pepper: 'yes', tools: ['station_page', 'change_station_page'],
    routes: ['GET /api/work/stations/:workStationId', 'PUT /api/work/stations/:workStationId'],
    proof: FILE + ' station_page and change_station_page go through the page\'s own two routes; Undo puts back what the page said.',
    check: 'ran',
  },
  {
    id: 'work.print', page: '/how-we-work', where: 'How we work, one process or one station, Print', kind: 'print',
    what: 'Print the steps of a process, or a station\'s page, on A4',
    pepper: 'page', tools: [], routes: [],
    says: 'Print the steps of the fish burger for the wall',
    buildOn: 'processPaper() and stationPaper() (admin/src/components/work/paper.js) make the sheet in the browser.',
    size: 'small', worth: 'low', who: 'Whoever keeps the folder, now and then',
    risk: [],
    proof: 'admin/src/components/work/paper.js draws the sheet in the browser; no route makes it.',
    check: 'read',
  },
  {
    id: 'work.follow', page: null, where: 'How we work on the phone', kind: 'change',
    what: 'Follow the steps one at a time, take a photo of one, and time it with the stopwatch',
    pepper: 'yes', tools: ['process_steps', 'change_process'],
    routes: ['PUT /api/work/recipes/:recipeId', 'PUT /api/work/own/:workId'],
    note: 'It tells the steps, and saves a time it is told or a photo sent in the chat. The stopwatch itself is the phone page\'s.',
    proof: FILE + ' change_process takes hands and waiting; admin/src/components/work/phone/ holds the stopwatch.',
    check: 'ran',
  },
]

// Routes that change something and are no line of their own, with why.
export const skipped = []

// What was found about a tool beside the lines.
export const toolNotes = []
