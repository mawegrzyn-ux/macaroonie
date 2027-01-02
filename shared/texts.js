// shared/texts.js
//
// Text messages (docs/TEXT_MESSAGES.md): what each kind says, how its words
// are filled and how many texts it is charged as. One rule for the server
// (services/textSvc.js) and the Texts page. No imports.
//
// A text holds 160 characters of the phone networks' own alphabet, or 70 once
// one character isn't in it (a curly quote, an emoji, a Thai letter). Longer
// ones are joined and lose a few characters each: 153 and 67.

const PLAIN = '@\u00a3$\u00a5\u00e8\u00e9\u00f9\u00ec\u00f2\u00c7\n\u00d8\u00f8\r\u00c5\u00e5\u0394_\u03a6\u0393\u039b\u03a9\u03a0\u03a8\u03a3\u0398\u039e\u00c6\u00e6\u00df\u00c9 !"#\u00a4%&\'()*+,-./0123456789:;<=>?'
  + '\u00a1ABCDEFGHIJKLMNOPQRSTUVWXYZ\u00c4\u00d6\u00d1\u00dc\u00a7\u00bfabcdefghijklmnopqrstuvwxyz\u00e4\u00f6\u00f1\u00fc\u00e0'
const ONE = new Set(PLAIN)
const TWO = new Set('^{}\\[~]|\u20ac')   // these count as two characters

/** The most texts one message may be charged as. */
export const MOST_PARTS = 3

const SWAPS = [[/[\u2018\u2019\u201a\u2032]/g, "'"], [/[\u201c\u201d\u201e\u2033]/g, '"'], [/[\u2010-\u2015\u2212]/g, '-'], [/\u2026/g, '...'], [/[\u00a0\u2000-\u200a\u202f]/g, ' '], [/[\u200b-\u200f\u2060\ufeff]/g, ''], [/\u0142/g, 'l'], [/\u0141/g, 'L']]

/** Words with what has a plain twin made plain: curly quotes, long dashes, most accents. The rest stays. */
export function plainWords(text) {
  let t = String(text ?? '')
  for (const [from, to] of SWAPS) t = t.replace(from, to)
  return [...t.normalize('NFC')].map(c => {
    if (ONE.has(c) || TWO.has(c)) return c
    const bare = c.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    return bare && [...bare].every(x => ONE.has(x)) ? bare : c
  }).join('')
}

/** { length, plain, parts }: how long a text is, whether it is all plain, and how many texts it is charged as. */
export function measure(text) {
  const chars = [...String(text ?? '')]
  const plain = chars.every(c => ONE.has(c) || TWO.has(c))
  const length = plain ? chars.reduce((n, c) => n + (TWO.has(c) ? 2 : 1), 0) : String(text ?? '').length
  const [single, joined] = plain ? [160, 153] : [70, 67]
  return { length, plain, parts: length <= single ? 1 : Math.ceil(length / joined) }
}

export const FIELDS = [
  { key: 'venue', label: 'Venue' }, { key: 'name', label: 'First name' }, { key: 'guests', label: 'Guests' },
  { key: 'date', label: 'Date' }, { key: 'time', label: 'Time' }, { key: 'link', label: 'Link' },
]

const ORDER_FIELDS = [
  { key: 'venue', label: 'Venue' }, { key: 'name', label: 'First name' }, { key: 'total', label: 'Total' }, { key: 'time', label: 'Pay by' }, { key: 'link', label: 'Link' },
]
/** The fields a kind's words may hold. */
export const fieldsOf = kind => (kind === 'order_pay' ? ORDER_FIELDS : FIELDS)

/** Each kind of text a venue can word: its words until a venue writes its own. */
export const KINDS = {
  booking_made: { label: 'Booking made', words: '{venue}: your table for {guests} is booked, {date} at {time}. Your booking: {link}' },
  booking_day:  { label: 'Please confirm', words: '{venue}: are you still coming? Your table for {guests}, {date} at {time}. Please answer here: {link}' },
  order_pay:    { label: 'Phone order', words: '{venue}: your order is {total}. See it and pay by {time} to confirm it: {link}' },
  test:         { label: 'Test', words: '{venue}: this is a test text from Macaroonie. Your texts work.' },
}

/** What a box is counted with: a link as long as a real one. */
export const SAMPLE = { venue: 'One Thai Cafe', name: 'Sam', guests: '4', date: 'Fri 2 Jan', time: '19:00', total: '\u00a323.50', link: 'https://example.macaroonie.com/manage/Ab3dE5fGh1Jk' }

const FIELD = /\{([a-z_]+)\}/g

/** The words with their fields filled, made plain. A field with no value is left out with nothing in its place. */
export function fillWords(words, values) {
  const filled = String(words ?? '').replace(FIELD, (_, k) => (Object.hasOwn(values, k) ? String(values[k] ?? '') : ''))
  return plainWords(filled).replace(/[ \t]+/g, ' ').trim()
}

/**
 * A guest's name for a text: its first word, letters only. Anyone can type a
 * name into the booking widget with somebody else's number, so a web address,
 * a price or a sentence must not travel in it.
 */
export function nameForText(name) {
  const first = plainWords(name).trim().split(/\s+/)[0] || ''
  return /^[A-Za-z\u00c0-\u00ff][A-Za-z\u00c0-\u00ff'-]{0,19}$/.test(first) && measure(first).plain ? first : 'guest'
}

/** Why words can't be saved, or null. kind: a key of KINDS. */
export function wordsProblem(words, sample = SAMPLE, kind = 'booking_made') {
  const text = String(words ?? '').trim()
  const order = kind === 'order_pay'
  if (!text) return 'Write the words of the text.'
  for (const [, k] of text.matchAll(FIELD)) if (!fieldsOf(kind).some(f => f.key === k)) return '{' + k + '} isn\'t one of the fields.'
  if (text.includes('[link]')) return 'Use {link} for the link.'
  if (text.split('{link}').length !== 2) return 'Put {link} in once: it is how the guest ' + (order ? 'sees and pays for the order.' : 'sees, confirms or cancels the booking.')
  // A link that asks for money says who it is from.
  if (order && !text.includes('{venue}')) return 'Put {venue} in: a guest doesn\'t pay a link from a stranger.'
  if (measure(fillWords(text, sample)).parts > MOST_PARTS) return 'That is too long: ' + MOST_PARTS + ' texts at most.'
  return null
}

/** Why a sender can't be used, or null: a name of 11 letters, digits and spaces at most, or a UK mobile number (+447...). */
export function senderProblem(sender) {
  const s = String(sender ?? '').trim()
  if (/^\+447\d{9}$/.test(s)) return null
  if (/^\+?\d+$/.test(s)) return 'A number starts with +447 and has 12 digits. A name needs a letter in it.'
  if (!/^[A-Za-z0-9 ]{3,11}$/.test(s)) return 'Use 3 to 11 letters, digits or spaces.'
  return /[A-Za-z]/.test(s) ? null : 'A name needs a letter in it.'
}
