// shared/faqBlock.js
//
// The FAQ block's answers and its search data, one rule for the live site
// (api/src/views/site/blocks/faq.eta, shared/chrome_footer.eta) and the
// page builder (FaqCanvas in canvas/blockCanvas.jsx, FaqEditor.jsx).
//
// An answer is plain text. A link is written [words](address): the address
// passes siteLink() (a page such as /menu, an anchor, a pop-up, a web
// address, mailto: or tel:), else only the words show. A new line in the
// answer is a line break.

import { siteLink } from './links.js'

// The address may hold spaces: siteLink() takes them out of a phone number
// (tel:0123 456) and refuses them in a web address.
const LINK = /\[([^\]\n]+)\]\(([^)\n]+)\)/g

/**
 * An answer as it is drawn: one array per line, each of parts
 * { text } or { text, href }.
 */
export function faqAnswerLines(answer) {
  return String(answer ?? '').replace(/\r\n?/g, '\n').split('\n').map(line => {
    const parts = []
    let last = 0
    for (const m of line.matchAll(LINK)) {
      if (m.index > last) parts.push({ text: line.slice(last, m.index) })
      const href = siteLink(m[2])
      parts.push(href ? { text: m[1], href } : { text: m[1] })
      last = m.index + m[0].length
    }
    if (last < line.length) parts.push({ text: line.slice(last) })
    return parts
  })
}

/** An answer's words, links as their words: the search data's answer. */
export function faqAnswerText(answer) {
  return faqAnswerLines(answer).map(l => l.map(p => p.text).join('')).join('\n').trim()
}

/**
 * The link a person adds from the editor, as the answer stores it. A
 * bracket in the address is written %28 / %29 (the same address to a
 * browser): the stored link ends at the first ")".
 */
export function faqLink(words, href) {
  const w = String(words ?? '').replace(/[[\]\n]/g, ' ').trim()
  const h = siteLink(href)
  if (!h) return null
  const stored = h.replace(/\(/g, '%28').replace(/\)/g, '%29')
  return '[' + (w || h.replace(/[[\]]/g, ' ')) + '](' + stored + ')'
}

/**
 * schema.org FAQPage for the questions on a page (every FAQ block on it,
 * in order; pop-ups left out), or null when there are none. Search engines
 * read one FAQPage per page.
 */
export function faqPageSchema(items) {
  const qs = (items || []).filter(i => i && String(i.q ?? '').trim() && faqAnswerText(i.a))
  if (!qs.length) return null
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: qs.map(i => ({
      '@type': 'Question',
      name: String(i.q).trim(),
      acceptedAnswer: { '@type': 'Answer', text: faqAnswerText(i.a) },
    })),
  }
}
