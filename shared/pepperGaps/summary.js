// shared/pepperGaps/summary.js: the words at the top of the Docs page section "What Pepper
// can't do yet" (admin/src/components/ai/PepperGaps.jsx), written by hand from the lines.
// The page works every count out from the lines themselves, so none is written here: when a
// gap is closed, take it out of FIRST and STEPS and leave the counting to the page.

/** The day the list was last read against the code as a whole. */
export const CHECKED = '2026-12-31'

export const SUMMARY = [
  'Pepper is good at finding things out and much weaker at doing them. It can answer about most of what the app shows, much of it through the report questions, but it makes fewer than a third of the changes a person can make.',
  'It is strongest in supplier orders, reports, recipes, the sales forecast and stock. It is weakest where a venue is set up and kept running: the till, the kitchen, printers, kiosks, signage screens, customer displays, dashboards and loyalty. On about thirty pages it can answer about something and change nothing.',
  'Most of the gaps are small, because the page already has what a tool would call. Most are also rare jobs, done a few times a year, and not worth building for their own sake. Fewer than forty are worth a lot, and they come first in the list below.',
  'Running the tools showed some that went wrong without saying so. The four worst were mended on 1 January 2027: a dish can be added to a menu again, a detail Pepper has no place for is refused by name and not dropped, a corrected reading or delivery keeps what was written with it, and closing a day says when online orders stay open. The same day nearly forty more were put right, allergy answers among them: they come from the live menu, and say what nobody checked. What is left is marked Looks wrong under the tools. Tables came the same day: which are free, one of your choice, a walk-in, a longer stay and a booking where guests pay a deposit. So did one online order, gift voucher or loyalty member in full, and whether every device is working. On the phone Pepper knows which venue it is at, and the links in its answers open the phone\'s own pages.',
  'Some things are left out on purpose: keys, passwords and PINs, card accounts, how guests pay, and the designs of the till, the kiosk and the signage screens. They are kept apart in the list, with where each was decided, and some have a question for the owner. Logins, roles and what a role may do were among them until the owner said on 1 January 2027 that they belong to Pepper too: they are gaps now.',
]

// The gaps to close first: { title, why, size, lines: [line ids], across: [ids in across.js] }.
export const FIRST = [
  {
    title: 'See what Pepper did, and what waits for a yes', size: 'small',
    why: '"What did you change yesterday?" and "is anything waiting for me?" are asked in the chat, and both pages already hold the answer. Pepper can link to them and read neither.',
    lines: ['pepper.done-see', 'pepper.review-see'],
  },
  {
    title: 'Loyalty: put the points right, give a reward, add a member', size: 'medium',
    why: '"Give Sam 50 points, we missed them on Friday" is said with the guest at the counter. Pepper opens a member in full since 1 January 2027 and can change nothing about one.',
    lines: ['loyalty.adjust-points', 'loyalty.give-reward', 'loyalty.add-member', 'loyalty.edit-member'],
  },
  {
    title: 'When something stops: close a station, print a lost ticket again', size: 'small',
    why: 'Pepper says which till, printer or screen has a problem and what to do about it since 1 January 2027. Closing a station and printing a lost ticket again are one step each on the page, and what is in the kitchen right now is only on its screens.',
    lines: ['hub.print-again', 'kitchen.pause-station', 'kitchen.now-on-screens'],
  },
  {
    title: 'Put a message or a picture on the screens', size: 'small',
    why: 'Digital signage opened both jobs to shift leads on 30 December 2026, and Pepper can do neither. "Kitchen closes at nine tonight" on every screen is one sentence said on the way past.',
    lines: ['screens.show-message', 'screens.see-messages', 'screens.message-off', 'screens.change-shows'],
    across: ['recent.signage-messages'],
  },
  {
    title: 'Keep the receipt and the invoice', size: 'medium',
    why: 'Pepper reads a photo of a receipt, saves one line and lets the photo go. It reads a supplier\'s invoice while a delivery is booked in, and the invoice isn\'t kept with the order, so nothing checks its prices. Both are done several times a week, and both pages already keep the file.',
    lines: ['cash.expense-from-photo', 'cash.phone-expenses', 'purchasing.delivery-invoice', 'purchasing.delivery-book-in'],
    across: ['files.file-not-kept', 'files.invoice-not-booked'],
  },
  {
    title: 'Online orders tonight: take them later, and close a day for them too', size: 'medium',
    why: 'Pepper can pause online orders and can\'t say or change the hours, the days with their own times, or where a venue delivers. Closing a day through Pepper closes table bookings only: it now says so when online orders stay open, and closing them too is still a job for the page.',
    lines: ['ordering.hours-today', 'ordering.setup-see', 'ordering.delivery-see'],
    across: ['recent.stale-assumptions', 'recent.ordering-setup'],
  },
  {
    title: 'Take it back', size: 'medium',
    why: 'People try things by chat because it is quick, and then want them undone. A copied rota week and a menu\'s changes can\'t be taken back through Pepper, and thirteen of its changes have one button on the page that undoes them and nothing in the chat.',
    across: ['undo.rota-week-copy', 'undo.menu-draft', 'undo.page-takes-back'],
  },
  {
    title: '"Remind me", "at five", "until Sunday"', size: 'large',
    why: 'People say these to an assistant without thinking, and nearly all of them fail. A reminder or a note for the next shift is the small half and useful alone. A clock that starts a rule is the large half, and needs the owner\'s say on what may run with nobody there.',
    across: ['later.remind-me', 'later.no-end-time', 'later.no-clock'],
  },
]

// A suggested order, each step small enough to ship by itself.
export const STEPS = [
  { title: 'Mend the rest of what goes wrong', what: 'The few notes still marked Looks wrong: a report changed through its plan, a week switched between shifts and hours, order numbers for a new location\'s tills, and a reply to a Google review. No new tools.' },
  { title: 'Say what is true', what: 'Help and Pepper\'s own list leave out stock, recipes, vouchers and more, and promise a few things no tool does. The words come first, then the one missing tool Help promises: taking an order back from approval.' },
  { title: 'The phone', what: 'A long paste that isn\'t cut short, a check said aloud when it is saved, and the phone\'s own pages opened by name.' },
  { title: 'Loyalty', what: 'Points put right and a reward given, then a member added or their details changed.' },
  { title: 'When something stops', what: 'The kitchen\'s stations closed and opened, a ticket printed again, and what the kitchen has on now.' },
  { title: 'The screens', what: 'A message, what a screen shows, and what is on it now.' },
  { title: 'Receipts, invoices and files', what: 'The photo kept with the expense, an invoice booked in from the chat, and Excel and Word files read there as the pages read them.' },
  { title: 'Online ordering', what: 'The hours, tonight\'s change, days with their own times and where a venue delivers: to read first, then to change.' },
  { title: 'Take it back', what: 'Undo for a copied rota week and for a menu\'s changes, and the changes the page takes back with one button.' },
  { title: 'Logins and roles', what: 'A leaver\'s login stopped first, and someone\'s role and venues changed. Then what a role may do, in the office and on the till. Every card says who can do more or less afterwards, and giving someone more asks for a typed word.' },
  { title: 'Later', what: 'Reminders and notes for the next shift first. Then an end time for what is switched off. Then a rule that starts by the clock, and more of the things that happen in the app.' },
]

export const HOW = [
  'The list began from the code, not from memory: every address the app answers at, every page in the menu, every tool and every form Pepper opens was listed by a script. A second script then checked that nothing was left over. Every page of the menu has lines, every tool is named in at least one, and every address that changes something is in a line or is listed as no line of its own, with why.',
  'One reader wrote each area\'s lines from the page, its addresses and the tools. A second reader, who had not written them, then tried to prove each line wrong. About one line in five was corrected. Most corrections were to the words or to what there is to build on; in about one line in twenty Pepper got less far than first written or, less often, further.',
  'For eleven areas the tools were also run, one by one, against a copy of the app with made up restaurants in it, and the result was compared with what the page saves. No real restaurant, no real guest and no real AI model was used. A line says which of these it had.',
  'A gap counts as left out on purpose only where that was written down: a decision by the owner, a principle in a design document, or a comment in the code that says why. A note that something "stays on its page" was read as not built yet.',
  'On 1 January 2027 the owner settled one part of that: keys, passwords, PINs and card accounts stay on their pages, and logins, roles and access are for Pepper too (docs/PEPPER_FIRST.md 13, decision 12). The platform admins\' own pages, how guests pay, and the page where a person lets an AI app in are still left out on the word of the brief for this list alone: those lines say so.',
]

export const NOT_CHECKED = [
  'What the real AI model does with a sentence: whether it finds the right tool, asks the right question back, or words an allergy answer well. Every tool was run by itself, without the model.',
  'What someone limited to certain venues gets from each tool. The rule was read, not tried tool by tool.',
  'Text messages for bookings and phone orders paid by a texted link, which came on 1 January 2027, by anyone but the session that built them: its lines are in the list, read by one reader.',
  'How often each job is really done. The worth of a gap is a judgement from what the page is for: no restaurant\'s use was counted.',
  'Pepper on a real phone, a shared tablet or a real till. The phone was read in the code.',
  'Most answers through the report questions. What each report holds was read, and a few were run; whether the model builds the right question was not.',
]

export const KEEPING = [
  'Each area has a file of its own, shared/pepperGaps/<area>.js. Whoever adds a tool, a page or an address that changes something changes its line in the same piece of work. A gap that is closed becomes "Pepper does it", with the tool\'s name.',
  'Since 1 January 2027 the project\'s checks fail when the list falls behind: when a page of the menu, a tool, a form or an address that changes something has no place in it, and when it names one that is gone. The check says what is missing and which file to put it in.',
  'What no check can see is a line that is out of date: a gap somebody closed, or a tool that learned something new. Whoever does it changes the line.',
]
