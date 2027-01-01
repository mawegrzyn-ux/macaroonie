// shared/pepperGaps/testing.js: what a person can do in Test platform, and how far Pepper
// gets with each. shared/pepperGaps/index.js says what a line holds; the Docs page section
// "What Pepper can't do yet" draws it. Read against the code on 31 Dec 2026: when a tool, a
// route or a page of this area changes, change its line here in the same pull request.

export const area = 'testing'
export const checked = '2026-12-31'

export const lines = [
  {
    id: 'testing.tools-see', page: '/testing', where: 'The Testing page, Tools', kind: 'see',
    what: 'Platform admins: see each tool that tests Macaroonie and how it last did on main',
    pepper: 'no', tools: [],
    routes: ['GET /api/platform/testing/tools'],
    says: 'Is anything failing on main?',
    buildOn: 'GET /api/platform/testing/tools answers each tool with its state on main, its latest run and its last 30 days (api/src/routes/testing.js). backlog.js shows how a tool is kept to platform admins (an area marked platform in api/src/ai/tools/index.js).',
    size: 'small', worth: 'low', who: 'Platform admins, most days',
    risk: [], riskNote: 'The answer stays in the chat of whichever restaurant group the platform admin is in.',
    note: 'Platform admins\' pages have no tools, but nothing says that was decided for the Testing page, so this is a gap.',
    proof: 'no /api/platform/testing route has a tool; the test tables are left out of reports as the platform\'s own (group.js decisions); open_page can\'t link /testing.',
    check: 'second',
  },
  {
    id: 'testing.runs-see', page: '/testing', where: 'The Testing page, Runs', kind: 'see',
    what: 'Platform admins: see every run, and open one with its jobs, steps, test results and the end of its log',
    pepper: 'no', tools: [],
    routes: ['GET /api/platform/testing/runs', 'GET /api/platform/testing/runs/:id', 'GET /api/platform/testing/runs/:id/log'],
    says: 'Why did last night\'s simulator run fail?',
    buildOn: 'GET /api/platform/testing/runs with its filters, and /runs/:id for the jobs, steps and failing tests; /runs/:id/log reads the end of a job\'s log from GitHub, which is long for a chat (api/src/routes/testing.js). backlog.js shows how a tool is kept to platform admins (an area marked platform in api/src/ai/tools/index.js).',
    size: 'small', worth: 'low', who: 'Platform admins, when a run fails',
    risk: [], riskNote: 'The answer stays in the chat of whichever restaurant group the platform admin is in.',
    note: 'Platform admins\' pages have no tools, but nothing says that was decided for the Testing page, so this is a gap.',
    proof: 'api/src/routes/testing.js: GET runs, runs/:id and runs/:id/log are requirePlatformAdmin, with no tool in the list of routes made from the code.',
    check: 'second',
  },
  {
    id: 'testing.run-start', page: '/testing', where: 'The Testing page, Tools (each tool links to its workflow on GitHub)', kind: 'add',
    what: 'Start a test run, run one again or cancel one',
    pepper: 'no', tools: [],
    routes: [],
    onPurpose: { why: 'The page holds a read-only GitHub key and starts nothing: a run is started with GitHub\'s own Run workflow button. A key that could start runs was decided against.', where: 'docs/TESTING.md, Decisions, D4 (b), and section 9 Out of scope' },
    proof: 'docs/TESTING.md D4 (b): no start, cancel or re-run from the page; api/src/routes/testing.js has no route that starts a run.',
    check: 'second',
  },
  {
    id: 'testing.tests-see', page: '/testing', where: 'The Testing page, Tests', kind: 'see',
    what: 'Platform admins: see every test and check in the code, search them, and read a test\'s last 30 results',
    pepper: 'no', tools: [],
    routes: ['GET /api/platform/testing/tests', 'GET /api/platform/testing/tests/search', 'GET /api/platform/testing/tests/:suite', 'GET /api/platform/testing/tests/:suite/file'],
    says: 'Which tests cover the cash-up, and did they pass last time?',
    buildOn: 'GET /api/platform/testing/tests with its area filter, /tests/search and /tests/:suite/file for one test\'s last results (api/src/routes/testing.js). backlog.js shows how a tool is kept to platform admins (an area marked platform in api/src/ai/tools/index.js).',
    size: 'small', worth: 'low', who: 'Platform admins, now and then',
    risk: [], riskNote: 'The answer stays in the chat of whichever restaurant group the platform admin is in.',
    note: 'Platform admins\' pages have no tools, but nothing says that was decided for the Testing page, so this is a gap.',
    proof: 'testing.js: the four GET tests routes are requirePlatformAdmin with no tool; admin/src/pages/help/testing.jsx describes the tab.',
    check: 'second',
  },
  {
    id: 'testing.trends-see', page: '/testing', where: 'The Testing page, Trends', kind: 'see',
    what: 'Platform admins: see pass rates, times, the slowest part of CI and flaky tests over 7, 30 or 90 days',
    pepper: 'no', tools: [],
    routes: ['GET /api/platform/testing/trends'],
    says: 'Which tests were flaky this month?',
    buildOn: 'GET /api/platform/testing/trends with 7, 30 or 90 days (api/src/routes/testing.js; services/testingTrends.js, which the Monday mail reads too). backlog.js shows how a tool is kept to platform admins (an area marked platform in api/src/ai/tools/index.js).',
    size: 'small', worth: 'low', who: 'Platform admins, weekly',
    risk: [], riskNote: 'The answer stays in the chat of whichever restaurant group the platform admin is in.',
    note: 'Platform admins\' pages have no tools, but nothing says that was decided for the Testing page, so this is a gap.',
    proof: 'testing.js GET /trends has no tool; admin/src/pages/help/testing-trends.jsx describes the tab and the weekly mail.',
    check: 'second',
  },
  {
    id: 'testing.estimates-see', page: '/testing', where: 'The Testing page, Estimates', kind: 'see',
    what: 'Platform admins: see how long each piece of work took against its estimate, by week and area',
    pepper: 'no', tools: [],
    routes: ['GET /api/platform/testing/estimates'],
    says: 'Do our builds take longer than we said they would?',
    buildOn: 'GET /api/platform/testing/estimates answers every piece; shared/testing/estimates.js adds them up as the tab does. backlog.js shows how a tool is kept to platform admins (an area marked platform in api/src/ai/tools/index.js).',
    size: 'small', worth: 'low', who: 'Platform admins, weekly at most',
    risk: [], riskNote: 'The answer stays in the chat of whichever restaurant group the platform admin is in.',
    note: 'Platform admins\' pages have no tools, but nothing says that was decided for the Testing page, so this is a gap.',
    proof: 'testing.js GET /estimates has no tool; test_estimates is left out of reports (group.js decisions).',
    check: 'second',
  },
  {
    id: 'testing.manual-see', page: '/testing', where: 'The Testing page, Manual checks', kind: 'see',
    what: 'Platform admins: see the checks done by hand, their steps, their runs with evidence, and the changes since the last run',
    pepper: 'no', tools: [],
    routes: ['GET /api/platform/testing/manual', 'GET /api/platform/testing/manual/runs/:id/evidence/:file'],
    says: 'When was the printer trial last done, and what has changed since?',
    buildOn: 'GET /api/platform/testing/manual answers every check with its steps, its last 20 runs and its changes since (api/src/routes/testing.js). The evidence files stay on the page: their route asks for the platform admin in person. backlog.js shows how a tool is kept to platform admins (an area marked platform in api/src/ai/tools/index.js).',
    size: 'small', worth: 'low', who: 'Platform admins, before a release',
    risk: [], riskNote: 'The answer stays in the chat of whichever restaurant group the platform admin is in.',
    note: 'Platform admins\' pages have no tools, but nothing says that was decided for the Testing page, so this is a gap.',
    proof: 'testing.js: GET /manual has no tool and the evidence route asks manualInPerson().',
    check: 'second',
  },
  {
    id: 'testing.manual-record', page: '/testing', where: 'The Testing page, Manual checks, Record a run', kind: 'add',
    what: 'Platform admins: record a run of a check done by hand, with its result, notes, photos and files',
    pepper: 'no', tools: [],
    routes: ['POST /api/platform/testing/manual/:check/runs'],
    says: 'Record the hub printer trial as passed, done at Camden today.',
    buildOn: 'POST /api/platform/testing/manual/:check/runs takes the record as JSON alone, or with up to 10 files as a form (api/src/routes/testing.js). It asks for the platform admin in person, which Pepper\'s own chat is and a connected app is not: the tool would be marked chatOnly. The result comes from the person\'s own words, never a guess. callApi() sends one file, so photos stay on the page or need more. backlog.js shows how a tool is kept to platform admins (an area marked platform in api/src/ai/tools/index.js).',
    size: 'medium', worth: 'low', who: 'Platform admins, a few times a month',
    risk: [], riskNote: 'The answer stays in the chat of whichever restaurant group the platform admin is in.',
    note: 'Platform admins\' pages have no tools, but nothing says that was decided for the Testing page, so this is a gap.',
    proof: 'testing.js POST /manual/:check/runs has preHandler manualInPerson and takes a multipart form with up to 10 files; no tool calls it.',
    check: 'second',
  },
  {
    id: 'testing.manual-correct', page: '/testing', where: 'The Testing page, Manual checks, a run', kind: 'change',
    what: 'Platform admins: correct or delete a recorded run',
    pepper: 'no', tools: [],
    routes: ['PATCH /api/platform/testing/manual/runs/:id', 'DELETE /api/platform/testing/manual/runs/:id'],
    says: 'Delete the printer trial I recorded yesterday, it was the wrong check.',
    buildOn: 'PATCH and DELETE /api/platform/testing/manual/runs/:id (api/src/routes/testing.js). A correction sends the whole record, the version it was read at and the files it keeps, and another admin\'s run needs confirm: a card would show before and after. In person only, so chatOnly. backlog.js shows how a tool is kept to platform admins (an area marked platform in api/src/ai/tools/index.js).',
    size: 'medium', worth: 'low', who: 'Platform admins, rarely',
    risk: ['no_undo'], riskNote: 'A deleted run and its files are gone. Another admin\'s run asks first.',
    note: 'Platform admins\' pages have no tools, but nothing says that was decided for the Testing page, so this is a gap.',
    proof: 'testing.js PATCH and DELETE /manual/runs/:id both ask manualInPerson(); no tool calls them.',
    check: 'second',
  },
  {
    id: 'testing.github-key', page: '/testing', where: 'The Testing page, Settings', kind: 'setup',
    what: 'Platform admins: save or remove the read-only GitHub key',
    pepper: 'no', tools: [],
    routes: ['PUT /api/platform/testing/github-key', 'DELETE /api/platform/testing/github-key'],
    onPurpose: { why: 'Keys are left out, and this one is saved only by a platform admin signed in in person: Help says not Pepper\'s connector.', where: 'docs/PEPPER_FIRST.md 13, decision 12; api/src/routes/testing.js inPerson(); Help, Testing: tools and runs, Before anything shows: the GitHub key' },
    proof: 'testing.js PUT and DELETE /github-key have preHandler inPerson (platformAdminInPerson()); no tool calls them.',
    check: 'second',
  },
]

// Routes that change something and are no line of their own, with why.
export const skipped = [

]

// What was found about a tool beside the lines.
export const toolNotes = [

]
