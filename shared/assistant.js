// shared/assistant.js — the staff assistant's name, used by the API (prompts,
// staff connector, messages) and the admin (Ask Pepper, the Pepper page).
// The guest chat on restaurant websites is not Pepper: it stays a neutral
// "booking assistant".
//
// Also the one implementation of a capture's line (task #269, 19 Dec 2026):
// the first message of a chat about a capture, built the same way by Ask
// Pepper now in the Capture window and by For review's Open in Pepper
// (POST /api/ai/captures/:id/open), and the chat's longest message.

export const ASSISTANT_NAME = 'Pepper'

/** The chat's longest message: POST /api/ai/chat's ChatBody and the chat's message box. */
export const MESSAGE_MAX = 2000

/** What was captured, by the capture's kind (and the Capture window's mode). */
export const CAPTURE_WORDS = { photo: 'A photo', voice: 'A voice note', text: 'A note' }

const ASK = '. What does it need?'
const CUT = '...'

/**
 * A capture's line for Pepper:
 * `<what> captured for <venue>[ by <by>][ (<when>)][: "<note>"]. What does it need?`
 * Never longer than MESSAGE_MAX: only the note is cut, ending with "..."
 * inside its quotes (never between the two halves of a character); when even
 * the line without the note is too long, the note is left out.
 */
export function captureText({ what, venue, by = null, when = null, note = null }) {
  const head = what + ' captured for ' + venue + (by ? ' by ' + by : '') + (when ? ' (' + when + ')' : '')
  const words = note ? String(note) : ''
  if (!words) return head + ASK
  const whole = head + ': "' + words + '"' + ASK
  if (whole.length <= MESSAGE_MAX) return whole
  const room = MESSAGE_MAX - (head + ': "' + CUT + '"' + ASK).length
  if (room <= 0) return head + ASK
  let kept = words.slice(0, room)
  if (/[\uD800-\uDBFF]$/.test(kept)) kept = kept.slice(0, -1)
  kept = kept.trimEnd()
  return kept ? head + ': "' + kept + CUT + '"' + ASK : head + ASK
}
