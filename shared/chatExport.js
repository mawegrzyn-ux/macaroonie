// A Pepper chat as a Markdown file: what the chat shows (GET
// /api/ai/conversations/:id's items), in words a person can keep, print or
// paste. Used by the export route (api/src/routes/ai.js) and the admin's
// Export button, which names the file the same way.
//
//   chatMarkdown({ title, items, exportedAt, origin })  -> the file's text
//   chatExportName(title, exportedAt)                   -> pepper-<title>-<yyyy-mm-dd>.md
//   chatSearchWords(q)                                  -> the words Earlier chats' search looks for
//
// Every card is written as text: a table as a Markdown table, a chart as its
// figures, a diagram as its boxes and arrows, a slide deck or handout as its
// name and version (the deck stays in the chat), a picture as an image link, a
// card that asked first as its lines and what became of it. Addresses inside
// the app (a picture in /uploads, a page link) are made whole with `origin`.

import { tableCell, chartTable, fileStem } from './chatArtifacts.js'
import { ASSISTANT_NAME } from './assistant.js'

export const TITLE_MAX = 80

const STATUS_WORDS = {
  pending:   'Waiting for Confirm',
  done:      'Done',
  cancelled: 'Cancelled',
  failed:    'Failed',
  expired:   'Expired (not confirmed in time)',
  undone:    'Undone',
}

const pad = n => String(n).padStart(2, '0')
const dayOf = d => d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate())
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const whenOf = d => d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear() + ', ' +
  pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ' UTC'

/** A chat's name as kept: one line, at most TITLE_MAX characters; '' when there is none. */
export function cleanTitle(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX).trim()
}

/** The words a search of Earlier chats looks for in the chats' names
 *  (GET /api/ai/conversations?q=): one line, at most TITLE_MAX characters
 *  and SEARCH_WORDS_MAX words, case ignored; [] finds every chat. */
export const SEARCH_WORDS_MAX = 6
export function chatSearchWords(q) {
  const line = typeof q === 'string' ? cleanTitle(q).toLowerCase() : ''
  return line ? [...new Set(line.split(' '))].slice(0, SEARCH_WORDS_MAX) : []
}

/** The export's file name: pepper-<the chat's name>-<the day>.md. */
export function chatExportName(title, exportedAt = new Date()) {
  return 'pepper-' + fileStem(title, 'chat') + '-' + dayOf(new Date(exportedAt)) + '.md'
}

// A table cell: one line, with its pipes kept as text.
const cell = v => String(v ?? '').replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim()

function markdownTable(columns, rows) {
  const head = '| ' + columns.map(cell).join(' | ') + ' |'
  const rule = '| ' + columns.map(() => '---').join(' | ') + ' |'
  return [head, rule, ...rows.map(r => '| ' + r.map(cell).join(' | ') + ' |')].join('\n')
}

// Words for a link's text: square brackets would end it early.
const linkText = s => String(s ?? '').replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim()

/** An address in the app made whole; one that is whole already stays. Anything else is dropped. */
function whole(url, origin) {
  const u = String(url ?? '')
  if (/^https?:\/\//i.test(u)) return u
  if (/^\/(?!\/)/.test(u)) return String(origin || '').replace(/\/+$/, '') + u
  return null
}

function tableText(t) {
  const columns = (t.columns || []).map(c => c.label)
  const rows = (t.rows || []).map(r => (t.columns || []).map((c, j) => tableCell(r[j], c, t.currency)))
  return markdownTable(columns, rows)
}

function cardLines(item, origin) {
  switch (item.type) {
    case 'table': {
      const t = item.table
      return [
        '**Table' + (t.title ? ': ' + t.title : '') + '**',
        '',
        tableText(t),
        ...(t.note ? ['', '_' + t.note + '_'] : []),
      ]
    }
    case 'chart': {
      const c = item.chart
      return [
        '**Chart' + (c.title ? ': ' + c.title : '') + '** (' + c.kind + ', its figures)',
        '',
        tableText(chartTable(c)),
        ...(c.note ? ['', '_' + c.note + '_'] : []),
      ]
    }
    case 'diagram': {
      const d = item.diagram
      const label = new Map((d.nodes || []).map(n => [n.id, n.label]))
      const arrows = (d.edges || []).map(e => '- ' + (label.get(e.from) ?? e.from) + ' -> ' + (label.get(e.to) ?? e.to) + (e.label ? ' (' + e.label + ')' : ''))
      const alone = (d.nodes || []).filter(n => !(d.edges || []).some(e => e.from === n.id || e.to === n.id)).map(n => '- ' + n.label)
      return ['**Diagram' + (d.title ? ': ' + d.title : '') + '**', '', ...arrows, ...alone]
    }
    case 'deck': {
      // The deck itself stays in the chat (GET /api/ai/decks/:id): the file names it.
      const d = item.deck || {}
      const title = String(d.title || '').replace(/\s+/g, ' ').trim()
      return [d.kind === 'handout'
        ? '**Handout: ' + title + '** (version ' + d.version + '; open the chat to view or download it)'
        : '**Slide deck: ' + title + '** (version ' + d.version + ', ' + d.count + (d.count === 1 ? ' slide' : ' slides') + '; open the chat to view or download it)']
    }
    case 'picture':
      return pictureLines(item.picture, origin)
    case 'nav':
      return (item.pages || []).map(p => {
        const url = whole(p.link, origin)
        return '- ' + (url ? '[' + linkText(p.page) + '](' + url + ')' : linkText(p.page))
      })
    case 'form': {
      const f = item.form
      const where = [f.venue, f.date].filter(Boolean).join(', ')
      return [
        '**Form: ' + f.title + '**' + (where ? ' (' + where + ')' : ''),
        ...(item.saved?.summary ? ['Saved: ' + item.saved.summary] : []),
      ]
    }
    default:
      return []
  }
}

function pictureLines(p, origin) {
  if (!p) return []
  const url = whole(p.url, origin)
  const where = [p.filename, p.category ? 'in the Media library (' + p.category + ')' : null].filter(Boolean).join(', ')
  return [
    ...(url ? ['![' + linkText(p.alt_text || p.filename || 'Picture') + '](' + url + ')'] : []),
    ...(where ? ['_' + where + (p.maker ? ', made with ' + p.maker : '') + '_'] : []),
  ]
}

function actionLines(a, origin) {
  const status = STATUS_WORDS[a.status] || a.status
  return [
    '**' + (a.title || 'A change') + '** (' + status + ')',
    '',
    ...(a.lines || []).map(l => '- ' + String(l).replace(/\r?\n/g, ' ')),
    ...(a.result ? ['', a.result] : []),
    ...(a.error ? ['', 'Failed: ' + a.error] : []),
    ...(a.shown?.type === 'picture' ? ['', ...pictureLines(a.shown.picture, origin)] : []),
  ]
}

/**
 * The chat as Markdown. `items` as GET /api/ai/conversations/:id returns
 * them; `origin` the app's address (https://group.macaroonie.com), for the
 * addresses inside the app.
 */
export function chatMarkdown({ title, items, exportedAt = new Date(), origin = '' }) {
  const name = cleanTitle(title) || 'Chat with ' + ASSISTANT_NAME
  const out = ['# ' + name, '', '_Exported from ' + ASSISTANT_NAME + ' on ' + whenOf(new Date(exportedAt)) + '._']
  for (const item of Array.isArray(items) ? items : []) {
    const block = []
    if (item.type === 'user') {
      block.push('**You:**' + (item.text ? ' ' + item.text : ''))
      if (item.attachments?.length) block.push('', '_Attached: ' + item.attachments.map(f => f.name).join(', ') + '_')
    } else if (item.type === 'assistant') {
      block.push('**' + ASSISTANT_NAME + ':**', '', item.text)
      if (item.sources?.length) {
        block.push('', 'Sources: ' + item.sources.map(s => '[' + linkText(s.title || s.url) + '](' + s.url + ')').join(', '))
      }
    } else if (item.type === 'step') {
      block.push('_' + item.text + '_')
    } else if (item.type === 'note') {
      block.push('> ' + String(item.text).replace(/\r?\n/g, '\n> '))
    } else if (item.type === 'action') {
      block.push(...actionLines(item, origin))
    } else {
      block.push(...cardLines(item, origin))
    }
    if (block.length) out.push('', ...block)
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n') + '\n'
}
