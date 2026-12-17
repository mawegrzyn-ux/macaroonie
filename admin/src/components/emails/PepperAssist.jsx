// components/emails/PepperAssist.jsx (emails)
//
// Pepper writes words in the guest email designer (the Pepper assist spec
// 7.1, 7.2, 7.3.8 and 7.5.5). Two places: Write the email with Pepper in the
// designer's header bar (the subject, the inbox line and every heading, text,
// button and footer) and Write this with Pepper under a text or footer
// block's words (BlockInspector.jsx). Words only: pictures, links, the
// details, the look and the blocks themselves never change.
//
// The ask, the row and the strip are Pepper's, shared by every designer:
// usePepperProposal(), AskRow and PepperStrip in components/ai/PepperAssist.jsx
// (EmailDesigner.jsx passes testId="email-pepper" and summary={wroteWords}).
// Only the email's own words are here:
//
//   wroteWords(changed)   what Pepper wrote, from the answer's changed list.
//
// The rule that decides what may change is shared/emailAssist.js
// (applyWords(), on the server); nothing here trusts the model.

import { ASSISTANT_NAME } from '@shared/assistant.js'

// 'a', 'a and b', 'a, b and c'.
function andList(parts) {
  return parts.length <= 1 ? (parts[0] || '') : parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1]
}

/** "Pepper wrote new words for the subject, the inbox line and 3 blocks. ..." from the answer's changed list. */
export function wroteWords(changed) {
  const list = Array.isArray(changed) ? changed : []
  const parts = []
  if (list.some(c => c.where === 'subject')) parts.push('the subject')
  if (list.some(c => c.where === 'preheader')) parts.push('the inbox line')
  const blocks = list.filter(c => c.where === 'block')
  if (blocks.length === 1) parts.push(blocks[0].name || 'a block')
  else if (blocks.length > 1) parts.push(blocks.length + ' blocks')
  return ASSISTANT_NAME + ' wrote new words for ' + (andList(parts) || 'the email') + '. Not saved: check them in the preview, then Save.'
}
