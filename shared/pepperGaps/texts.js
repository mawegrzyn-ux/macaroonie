// shared/pepperGaps/texts.js: what a person can do with text messages to guests, and how far
// Pepper gets with each. shared/pepperGaps/index.js says what a line holds; the Docs page section
// "What Pepper can't do yet" draws it. Read against the code on 1 Jan 2027: when a tool, a
// route or a page of this area changes, change its line here in the same pull request.

export const area = 'texts'
export const checked = '2027-01-01'

const NONE = 'No tool calls a route under /api/texts (grep of api/src/ai/tools finds none).'

export const lines = [
  {
    id: 'texts.sent-log', page: '/texts', where: 'Texts, Sent', kind: 'see',
    what: 'See the texts sent to guests, whether each arrived, and why one didn\'t',
    pepper: 'page', tools: ['open_page'], routes: ['GET /api/texts/log'],
    says: 'Did Sam get the text about tonight\'s table?',
    buildOn: 'GET /api/texts/log, with the words in admin/src/components/texts/textWords.js; email_log is the neighbour for emails.',
    size: 'small', worth: 'medium', who: 'Front of house, when a guest says nothing came',
    risk: ['guest_data'], riskNote: 'The rows hold guests\' numbers.',
    proof: NONE, check: 'read',
  },
  {
    id: 'texts.usage', page: '/texts', where: 'Texts, Set up', kind: 'see',
    what: 'See how many texts were used today and this month, and whether the account works',
    pepper: 'page', tools: ['open_page'], routes: ['GET /api/texts/account'],
    says: 'How many texts have we sent this month?',
    buildOn: 'GET /api/texts/account returns used { today, month, last_month } and the daily limit.',
    size: 'small', worth: 'low', who: 'The owner, now and then', risk: [],
    proof: NONE, check: 'read',
  },
  {
    id: 'texts.booking-texts', page: '/texts', where: 'Texts, Bookings', kind: 'setup',
    what: 'Switch the booking texts on or off at a venue, change their words and the time of day, and the words of the phone order text',
    pepper: 'page', tools: ['open_page'], routes: ['GET /api/texts/venues/:venueId', 'PUT /api/texts/venues/:venueId'],
    says: 'Ask guests to confirm at 11 instead of 10.',
    buildOn: 'PUT /api/texts/venues/:venueId saves every field, so a tool reads GET first and sends all of them back. wordsProblem() and measure() in shared/texts.js say what words may hold and how many texts they are charged as.',
    size: 'small', worth: 'low', who: 'A manager, once a venue',
    risk: ['guests_see', 'money'], riskNote: 'Each text is paid for, and longer words are charged as two or three.',
    proof: NONE, check: 'read',
  },
  {
    id: 'texts.stop-number', page: '/texts', where: 'Texts, Set up, Numbers that get no texts', kind: 'change',
    what: 'Add a number that must get no texts, or take one off the list',
    pepper: 'page', tools: ['open_page'], routes: ['GET /api/texts/stops', 'POST /api/texts/stops', 'DELETE /api/texts/stops/:stopId'],
    says: 'This guest doesn\'t want texts from us any more.',
    buildOn: 'POST and DELETE on /api/texts/stops; unsubscribe_customer is the neighbour for the newsletter.',
    size: 'small', worth: 'medium', who: 'Front of house, when a guest asks',
    risk: ['guest_data'], riskNote: 'Taking a number off the list sends texts to someone who asked for none: that way round needs a confirm.',
    proof: NONE, check: 'read',
  },
  {
    id: 'texts.account', page: '/texts', where: 'Texts, Set up', kind: 'setup',
    what: 'Connect the group\'s texting account, change the sender\'s name or the daily limit, and send a test',
    pepper: 'page', tools: ['open_page'],
    routes: ['PUT /api/texts/account', 'PATCH /api/texts/account', 'DELETE /api/texts/account', 'POST /api/texts/test'],
    onPurpose: { why: 'The account\'s key is typed by a person on the page, never in a chat.', where: 'docs/TEXT_MESSAGES.md, section 9' },
    proof: NONE, check: 'read',
  },
  {
    id: 'texts.guest-stop', page: null, where: 'The page a text\'s link opens', kind: 'change', guest: true,
    what: 'Ask for no more texts to my number',
    pepper: 'no', tools: [], routes: ['POST /manage/:token/no-texts'],
    says: 'Please stop texting me.',
    buildOn: 'stopByLink() in api/src/services/textLinks.js goes by the text\'s own link. A chat has no link: on WhatsApp the number is known, and on the website it would have to be proved first.',
    size: 'medium', worth: 'low', who: 'Guests, now and then',
    risk: ['guest_data'], riskNote: 'A number nobody proved would let one person stop another\'s texts.',
    proof: 'None of the guest tools in api/src/ai/tools/guest.js writes text_stops.', check: 'read',
  },
]

export const skipped = [
  ['POST /webhooks/texts/:token/:textId', 'The texting provider\'s own report on a text'],
]

export const toolNotes = []
