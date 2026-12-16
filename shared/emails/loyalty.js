// shared/emails/loyalty.js (loyalty): the guest's sign-in code email as a kind
// of the guest email designer (the email designer's spec 2.6 and 6, PR 4).
//
// One kind, loyalty.code, one design for the whole group (venue: false): the
// six-digit code a guest types to sign in to their card on the loyalty web
// app, the Loyalty card block or the online ordering page, or to their
// account only (gift vouchers, with the programme off). Its details block
// (the code, large) can't be left out, and its subject may hold {brand},
// {account_name} and {code} only: the subject carries the code, as it always
// has, so a guest can read it off the inbox line. Its built-in design
// carries the words of the old HTML (requestSignInCode() in
// api/src/services/loyaltySvc.js), which now calls fieldsFor() and
// detailsFor() and renders through buildGuestEmail().
//
// Imports shared/emailDesign.js only, never shared/emails/index.js or
// files.js (rule 31).

import { kindFields, richText, makeDesign } from '../emailDesign.js'

export const group = 'Loyalty'

export const CODE_KIND = 'loyalty.code'

const OWN_FIELDS = [
  { key: 'account_name', label: 'The programme, or the account', type: 'text', example: 'Thai Garden Rewards', group: 'Sign-in' },
  { key: 'what_words', label: 'What the code signs in to', type: 'text', example: 'Thai Garden Rewards at Thai Garden', group: 'Sign-in' },
  { key: 'minutes', label: 'Minutes the code works for', type: 'text', example: '15', group: 'Sign-in' },
  { key: 'code', label: 'The code', type: 'text', example: '123456', group: 'Sign-in' },
]

const FIELDS = kindFields(OWN_FIELDS, { venue: false })

/**
 * The code email's field values. loyalty: the points programme is on (the
 * code signs in to it), else it is the guest's account only (gift vouchers,
 * the programme off); programmeName: the programme's name guests see;
 * business: the group's Brand name by the names rule (the sender's
 * fallback, never empty); minutes: how long the code works; code: the six
 * digits. The common fields (brand, legal name, year, links) come from the
 * brand when it is drawn.
 */
export function fieldsFor({ loyalty, programmeName, business, minutes, code }) {
  const name = String(programmeName || '')
  return {
    account_name: loyalty ? name : business + ' account',
    what_words: loyalty ? name + ' at ' + business : 'your account at ' + business,
    minutes: String(minutes ?? ''),
    code: String(code ?? ''),
  }
}

/** The details block's parts: the code, large, on its own line. */
export function detailsFor(fields) {
  return [{ type: 'code', code: fields?.code || '', caption: '' }]
}

const SAMPLE_FIELDS = Object.fromEntries(OWN_FIELDS.map(f => [f.key, f.example]))
const SAMPLE = { fields: SAMPLE_FIELDS, details: detailsFor(SAMPLE_FIELDS) }

// The built-in: the old email's words, the code in the middle.
const line = words => ({ type: 'text', data: { doc: richText(words), size: 15, align: 'left', colour: 'text' } })
const details = { type: 'details', data: { heading: '', options: {} } }

export const kinds = [{
  id: CODE_KIND,
  area: 'loyalty',
  label: 'Sign-in code',
  venue: false,
  fields: FIELDS,
  subject_fields: ['brand', 'account_name', 'code'],
  recommends: [],
  details: 'required',
  detail_options: [],
  builtIn: {
    subject: 'Your {account_name} code: {code}',
    preheader: 'Type it in to sign in. It works for {minutes} minutes.',
    design: makeDesign('lc', [
      line('Your code for {what_words}:'),
      details,
      line('It works for {minutes} minutes. If you didn\'t ask for it, ignore this email: nothing happens without the code.'),
    ]),
  },
  sample: SAMPLE,
}]
