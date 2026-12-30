// src/lib/accessAsks.js
//
// When Access's area switches and Team's role list and Deactivate ask first,
// and the words of each question: { question, detail, yes, no }, or null when
// nothing is asked. The pages draw it inline, in the row it is about.
//
// Pure, no React (tested by api/test/core-access-asks.test.mjs).

import { roleChange } from './roleSummary.js'

// Where a switch does more, or less, than its area's pages in the office: the
// till's and the signage screens' own calls are refused as well (routes/posApi.js,
// routes/screenApi.js), while nothing a guest uses reads the switches.
const BEYOND_THE_OFFICE = {
  bookings:     'Guests can still book online.',
  web_ordering: 'Guests can still order online.',
  website:      'The website itself stays up.',
  loyalty:      'Guests can still join, and earn and spend their points.',
  vouchers:     'Guests can still buy vouchers and spend them.',
  pos:          'The tills, kiosks and kitchen screens are cut off as well.',
  screens:      'The signage screens are cut off as well.',
}

/** An area's switch: off asks first, on is one tap. */
export function switchAsk(group, on) {
  if (on) return null
  return {
    question: 'Switch ' + group.label + ' off for everyone?',
    detail: ['Its pages leave the menu for the whole team, owners included, and nobody can change anything in it until it is switched back on.',
      BEYOND_THE_OFFICE[group.key], 'Nothing is deleted.'].filter(Boolean).join(' '),
    yes: 'Yes, switch it off',
    no:  'Keep it on',
  }
}

/** Another role picked in a person's row. `from` and `to` are roles with the
 *  list's label and, once loaded, their permissions. */
export function roleAsk({ name, from, to, modules }) {
  if (!from || !to || from.value === to.value) return null
  return {
    question: 'Change ' + name + ' from ' + from.label + ' to ' + to.label + '?',
    detail: [roleChange(from, to, modules), 'It applies straight away.'].filter(Boolean).join(' '),
    yes: 'Yes, change the role',
    no:  'Keep ' + from.label,
  }
}

/** Deactivate on a person's row. */
export function deactivateAsk({ name, group }) {
  return {
    question: 'Stop ' + name + ' signing in?',
    detail: 'They can\'t sign in to ' + (group || 'this group') + ' until an owner lets them back in. Nothing they did is deleted.',
    yes: 'Yes, stop them',
    no:  'Keep their login',
  }
}

/** Delete on a person's window: the login goes, not what they did. */
export function deleteLoginAsk({ name }) {
  return {
    question: 'Delete the login of ' + name + '?',
    detail: 'They can\'t sign in any more and leave this list. To let them back you would have to invite them again. This can\'t be undone.',
    yes: 'Yes, delete it',
    no:  'Keep it',
  }
}
