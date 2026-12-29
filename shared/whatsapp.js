// shared/whatsapp.js: the rules of the WhatsApp guest chat that need no
// database (docs/WHATSAPP.md): its limits, the lines the code writes itself,
// and how an answer becomes WhatsApp messages. Pure.
//
// The fixed lines are English, as docs/WHATSAPP.md 2.3 says: one in another
// language is added only once a person has checked it.

import { STANDARD_ALLERGENS } from './menuTags.js'

/** What the platform pays for a group's WhatsApp guests in a month, in usageUnits(): apart from the staff's. */
export const MONTHLY_UNITS = 1_000_000
export const DEFAULT_MONTHLY_MESSAGES = 2000
/** One guest: messages in ten minutes, and in a day. */
export const BURST_MAX = 20
export const BURST_MINUTES = 10
export const DAY_MAX = 60
/** The longest message read; Meta's limits for a text, a message with buttons and a button. */
export const MESSAGE_MAX = 2000
export const TEXT_MAX = 4096
export const CARD_MAX = 1024
export const BUTTON_MAX = 20
/** Replies in any words are allowed this long after the guest's last message. */
export const WINDOW_HOURS = 24
/** After this many quiet hours the assistant starts a new conversation. */
export const FRESH_HOURS = 12
/** A Confirm pressed after its table hold ran out is tried again for this long. */
export const LATE_CONFIRM_HOURS = 24

export const ALLERGY_LINE =
  'This comes from the allergen information on our menu. Recipes and kitchens change, so please tell our staff ' +
  'about any allergy when you book and again when you order.'

const name = r => String(r || '').trim() || 'the restaurant'
const call = phone => (phone ? 'call us on ' + phone : 'phone the restaurant')

export const LINES = {
  greeting: ({ restaurant, phone, privacy }) =>
    `Hi, you've reached ${name(restaurant)}. I'm an AI assistant, not a person. I can help with bookings, the menu and opening times. ` +
    `For a person, ${call(phone)}.` + (privacy ? ` How we use your messages: ${privacy}` : ''),
  person: ({ phone }) => `I can't pass you to a person in this chat yet. To speak to someone, ${call(phone)}.`,
  emergency: ({ phone }) =>
    `If someone is having an allergic reaction, call 999 now. Then ${call(phone)} so the team can help.`,
  down: ({ phone, site }) => `Sorry, I can't answer just now. Please ${call(phone)}` + (site ? ` or book at ${site}` : '') + '.',
  limit: ({ phone }) => `That's a lot of messages for me at once. If you need us, please ${call(phone)}.`,
  long: () => 'That message is too long for me. Please send it in shorter parts.',
  voice: () => "I can't listen to voice notes yet. Please type it instead.",
  file: () => "I can't open pictures or files here. Please tell me in words.",
  other: () => 'I can only read written messages here.',
  released: () => 'No problem, nothing has been changed.',
  answered: () => 'That one has already been answered.',
  outOfDate: () => "That's out of date now, so nothing has been changed. Tell me what you'd like and I'll check again.",
  notNow: ({ why, tool }) => (tool === 'confirm_booking' ? 'Nothing has been booked. ' : 'Your booking hasn\'t been changed. ') + why,
  unsure: ({ phone }) => `I'm not sure that went through. Please ${call(phone)} to check.`,
}

const plain = s => String(s ?? '').normalize('NFKC').replace(/[\u2018\u2019]/g, "'").toLowerCase()

/** A whole message that only says yes: the button is what books, so the card is shown again. */
export const saysYes = text => /^\s*(yes|yes please|yeah|yep|y|ok|okay|sure|confirm|confirmed|please do|book it)\s*[.!]*\s*$/i.test(String(text || ''))

/** Somebody asking for a person rather than the assistant. */
export function wantsPerson(text) {
  const t = plain(text)
  const who = '(human|person|someone|somebody|staff|manager|team|agent|owner)\\b'
  return new RegExp('\\b(speak|talk|chat|pass me|put me through|connect me|transfer me)\\b( to| with| through to| over to)?( a| an| the| your| my| some| real| actual| any| member of){0,3} ' + who).test(t) ||
    new RegExp('\\bget me( a| an| the| your| real| actual){0,3} ' + who).test(t) ||
    /\b(someone|somebody|a person|the manager|staff)\b.{0,12}\b(call|ring|phone|contact) me\b/.test(t) ||
    /^\s*(a |an )?(real )?(human|person|agent|manager|operator)( please)?\s*[.!]*\s*$/.test(t) ||
    /\b(real|actual) (person|human)\b/.test(t)
}

// Someone ill now, not someone with an allergy: a sign of a reaction, or a
// reaction in the present. One told in the past with its time is a question
// about the menu; "had" with no time could be either.
const SIGNS = new RegExp([
  "\\b(can'?t|cannot|can not|not|struggling to|hard to|trouble|difficulty|problems?) (breath|breathe|breathing|swallow|swallowing)\\b",
  '\\b(throat|tongue|lips?|face|mouth)\\b.{0,25}\\b(closing|swelling|swollen|swelled|tight(ening)?|itchy|tingling)\\b',
  '\\b(swelling|swollen)\\b.{0,20}\\b(throat|tongue|lips?|face|mouth)\\b',
  '\\banaphyla(xis|ctic shock)\\b', '\\bhives\\b', '\\bcollapsed\\b',
  '\\bepi-?pen\\b.{0,20}\\b(used|now|need)', '\\b(used|need|needs)\\b.{0,20}\\bepi-?pen\\b',
].join('|'))
const REACTION = /\b(allergic|bad|severe) reaction\b|\bhaving a reaction\b/
const PAST = /\b(last (year|month|week|time|summer|winter)|ago|once|before|years?|previously|in the past|used to|when i was|as a (child|kid))\b/
const HAD = /\bhad\b.{0,25}\breaction\b/
/** 'now': only the 999 line. 'maybe': the 999 line, and the question is still answered. null: neither. */
export function reactionNow(text) {
  const t = plain(text)
  const past = PAST.test(t) && !/\b(now|help|just|minutes?)\b/.test(t)
  if (SIGNS.test(t)) return past ? 'maybe' : 'now'
  if (past) return null
  if (HAD.test(t)) return 'maybe'
  return REACTION.test(t) ? 'now' : null
}

const WORDS = [...new Set(STANDARD_ALLERGENS.flatMap(a => [a.key, a.label.toLowerCase()])
  .flatMap(w => [w, w.replace(/s$/, '')]))].concat(['dairy', 'wheat', 'shellfish', 'soy', 'egg', 'lactose', 'coeliac', 'celiac',
  'cashew', 'almond', 'walnut', 'pistachio', 'hazelnut', 'pecan', 'macadamia', 'groundnut', 'prawn', 'shrimp', 'crab', 'lobster',
  'mussel', 'oyster', 'squid', 'clam', 'cream', 'butter', 'cheese', 'tofu', 'tahini', 'sulfite'])
const ALLERGY = new RegExp('allerg|intoleran|\\b(' + WORDS.join('|') + ')s?\\b|(gluten|nut|dairy)[ -]free', 'i')
/** Whether a question or an answer touches allergens: then the code adds ALLERGY_LINE. */
export const aboutAllergens = (...texts) => texts.some(t => ALLERGY.test(plain(t)))

/** The model's text as WhatsApp shows it: its bold and italic marks, no headings, tables or link brackets. */
export function plainText(text) {
  return String(text ?? '')
    .replace(/^#{1,6}\s+(.*)$/gm, '*$1*')
    .replace(/\*\*(.+?)\*\*/g, '*$1*')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, (_, w, url) => (w === url ? url : w + ': ' + url))
    .replace(/^\s*[-*]\s+/gm, '- ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** A long text in pieces Meta takes, cut between paragraphs, lines or words. */
export function pieces(text, max = TEXT_MAX) {
  const out = []
  let rest = String(text || '').trim()
  while (rest.length > max) {
    const head = rest.slice(0, max)
    const at = [head.lastIndexOf('\n\n'), head.lastIndexOf('\n'), head.lastIndexOf(' ')].find(i => i > max / 2) ?? max
    out.push(rest.slice(0, at).trim())
    rest = rest.slice(at).trim()
  }
  if (rest) out.push(rest)
  return out
}

/** A pending card as a message: its words, and the two buttons with the card's id in them. */
export function cardMessage(card, before = '') {
  const words = '*' + card.title + '*\n' + (card.lines || []).join('\n')
  const whole = before ? before + '\n\n' + words : words
  const fits = whole.length <= CARD_MAX
  const cut = words.length <= CARD_MAX ? words : words.slice(0, CARD_MAX - 3) + '...'
  return {
    text: before && !fits ? before : null,
    body: fits ? whole : cut,
    buttons: [
      { id: 'yes:' + card.id, title: String(card.confirmLabel || 'Confirm').slice(0, BUTTON_MAX) },
      { id: 'no:' + card.id, title: 'No thanks' },
    ],
  }
}

/** { yes, id } of a pressed button's id, or null for one that isn't ours. */
export function pressed(id) {
  const m = /^(yes|no):([0-9a-f-]{36})$/.exec(String(id || ''))
  return m ? { yes: m[1] === 'yes', id: m[2] } : null
}

/**
 * What the assistant's turn becomes: [{ body, buttons? }]. `said` is what it
 * wrote, `card` the card it made, `asked` the guest's words, `avoided` whether
 * it searched the menu for dishes without an allergen.
 */
export function answerMessages({ said, card = null, asked = '', avoided = false }) {
  let text = plainText(said)
  if (text && (avoided || aboutAllergens(text, asked)) && !text.includes(ALLERGY_LINE)) text += '\n\n' + ALLERGY_LINE
  if (!card) return pieces(text).map(body => ({ body }))
  const m = cardMessage(card, text)
  return [...(m.text ? pieces(m.text).map(body => ({ body })) : []), { body: m.body, buttons: m.buttons }]
}

/** The line after a button did its work, from the tool's own result. */
export function doneLine(tool, result = {}) {
  if (tool === 'confirm_booking') {
    return `Booked. *${result.when}* for ${result.party_size} at ${result.restaurant}, reference *${result.reference}*.` +
      (result.guest_email ? ` A confirmation is on its way to ${result.guest_email}.` : '') +
      (result.status === 'unconfirmed' ? ' The restaurant may call to confirm.' : '') +
      ' To change or cancel it, ask me here with the reference and that email.'
  }
  if (tool === 'change_booking') return `Changed. Your booking ${result.reference} is now *${result.when}* for ${result.party_size}.`
  if (tool === 'cancel_booking') return `Cancelled. Booking ${result.reference} is cancelled.`
  return 'Done.'
}

/** A phone as WhatsApp sends it (447700900111), with its plus. */
export const plusPhone = v => { const d = String(v ?? '').replace(/\D/g, ''); return d.length >= 7 ? '+' + d : null }
