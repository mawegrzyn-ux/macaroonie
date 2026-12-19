// shared/pepperDecks.js
//
// Slide decks and handouts Pepper makes in its own chat (task #270, 19 Dec
// 2026). The model sends structured slides (make_deck, api/src/ai/tools/
// artifacts.js); these rules check them and write the whole document from
// fixed layouts. The model never writes HTML: every word it sent goes
// through esc(), tables, charts and diagrams through their one
// implementation each (shared/chatArtifacts.js, shared/reports/chart.js,
// shared/diagram.js). Pure: no DOM, no I/O, no node:crypto (the hash is
// passed in).
//
//   normaliseDeck(input, { previous, currency }) -> { title, kind, slides }
//   slideLines(deck)                              -> ['1. Heading (layout)', ...]
//   density(slide, kind)                          -> 0.7 to 1, the slide's type scale
//   diagramText(diagram)                          -> its words' size on a slide, against the slide's text
//   figureSize(figures, { kind, s })              -> { base, fit, fallback }: how big the values are
//   deckHtml(deck, { look, brand, logo, as, hash }) -> the document
//   DECK_RUNTIME                                  -> the one script (a slide deck in view mode)
//
// A slide deck is held to the slide caps (so a slide never needs to scroll),
// a handout to the looser handout caps; make_deck's Zod schema carries the
// handout caps. Each throws DeckError (a sentence for the model) for what it
// can't show; a table's, chart's or diagram's own ArtifactError or
// DiagramError is passed on with the slide's number in front.

import { ArtifactError, normaliseTable, normaliseChart, chartResult, tableCell } from './chatArtifacts.js'
import { DiagramError, normaliseDiagram, diagramSvg, layoutDiagram, DIAGRAM_TEXT_SIZE } from './diagram.js'
import { chartModel, drawChart } from './reports/chart.js'
import { FONT_OPTIONS, fontStack } from './fonts.js'

export const DECK_KINDS = ['slides', 'handout']
export const DECK_LAYOUTS = ['keep', 'title', 'points', 'figures', 'chart', 'table', 'diagram', 'steps', 'checklist']
export const DECK_MODES = ['view', 'file']

export const DECK_TITLE_MAX = 120
export const HEADING_MAX = 70
export const SUB_MAX = 140
export const SLIDE_NOTE_MAX = 120
export const FIGURES_MAX = 4
export const FIGURE_LABEL_MAX = 32
export const FIGURE_VALUE_MAX = 16
export const FIGURE_NOTE_MAX = 48

/** What one slide (or handout section) may hold, by kind. */
export const DECK_CAPS = {
  slides: {
    slides: 16, points: 5, point: 80, steps: 5, step: 80, checklist: 6, item: 60,
    rows: 6, columns: 4, cell: 24, labels: 12, series: 4, boxes: 12, arrows: 16,
  },
  handout: {
    slides: 12, points: 8, point: 160, steps: 10, step: 160, checklist: 15, item: 90,
    rows: 20, columns: 6, cell: 40, labels: 31, series: 6, boxes: 24, arrows: 32,
  },
}

/** A make_deck call's input as written, in UTF-8 bytes, at most, and the deck it
 *  makes with its kept slides filled in; and every make_deck input in a chat's
 *  history together, refused and cut-off calls too (decks.js counts them). */
export const DECK_BYTES_MAX = 32 * 1024
export const CHAT_DECK_BYTES_MAX = 160 * 1024
/** Versions kept of one deck. */
export const DECK_VERSIONS_MAX = 10

export class DeckError extends Error {}

const squash = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
const words = v => String(v ?? '').replace(/\s+/g, ' ').trim()
const lowerFirst = s => s.charAt(0).toLowerCase() + s.slice(1)
const isWhole = v => typeof v === 'number' && Number.isInteger(v)

// ── Checking ───────────────────────────────────────────────

/** The words a cap breaks with: "Slide 4: a table slide shows at most ... Split it over two slides, or make a handout." */
function capWords(kind) {
  const slides = kind === 'slides'
  const thing = slides ? 'slide' : 'section'
  return {
    thing,
    split: slides ? ' Split it over two slides, or make a handout.' : ' Split it over two sections.',
    shorten: slides ? ' Shorten it, or make a handout.' : ' Shorten it.',
  }
}

/** A list of short lines (points, steps, checklist items), checked against the kind's caps. */
function lines(raw, { where, kind, layout, max, each, noun }) {
  const w = capWords(kind)
  const list = (Array.isArray(raw) ? raw : []).map(words).filter(Boolean)
  if (!list.length) throw new DeckError(where + ': a ' + layout + ' ' + w.thing + ' needs at least one ' + noun + '.')
  if (list.length > max) throw new DeckError(where + ': a ' + layout + ' ' + w.thing + ' shows at most ' + max + ' ' + noun + 's.' + w.split)
  const an = /^[aeiou]/.test(noun) ? 'an ' : 'a '
  if (list.some(l => l.length > each)) throw new DeckError(where + ': ' + an + noun + ' on a ' + w.thing + ' is ' + each + ' characters at most.' + w.shorten)
  return list
}

function heading(raw, where) {
  const h = words(raw)
  if (!h) throw new DeckError(where + ': give it a heading.')
  if (h.length > HEADING_MAX) throw new DeckError(where + ': a heading is ' + HEADING_MAX + ' characters at most. Say the point in fewer words.')
  return h
}

function note(raw, where) {
  const n = words(raw)
  if (n.length > SLIDE_NOTE_MAX) throw new DeckError(where + ': a note is ' + SLIDE_NOTE_MAX + ' characters at most.')
  return n || null
}

// A table's, chart's or diagram's own rules, with the slide's number in front.
function passOn(where, fn) {
  try {
    return fn()
  } catch (err) {
    if (err instanceof ArtifactError) throw new ArtifactError(where + ': ' + lowerFirst(err.message))
    if (err instanceof DiagramError) throw new DiagramError(where + ': ' + lowerFirst(err.message))
    throw err
  }
}

function tableOf(raw, { where, kind, caps, currency }) {
  const w = capWords(kind)
  const cols = Array.isArray(raw?.columns) ? raw.columns : []
  const rows = Array.isArray(raw?.rows) ? raw.rows : []
  if (rows.length > caps.rows || cols.length > caps.columns) {
    throw new DeckError(where + ': a table ' + w.thing + ' shows at most ' + caps.rows + ' rows and ' + caps.columns + ' columns.' + w.split)
  }
  const table = passOn(where, () => normaliseTable({ columns: cols, rows }, { currency }))
  const long = table.columns.some(c => c.label.length > caps.cell)
    || table.rows.some(r => r.some(v => typeof v === 'string' && v.length > caps.cell))
  if (long) throw new DeckError(where + ': a table\'s column headings and cells on a ' + w.thing + ' are ' + caps.cell + ' characters at most.' + w.shorten.replace('it', 'them'))
  delete table.title
  delete table.note
  return table
}

function chartOf(raw, { where, kind, caps, currency }) {
  const w = capWords(kind)
  const labels = Array.isArray(raw?.labels) ? raw.labels : []
  const series = Array.isArray(raw?.series) ? raw.series : []
  if (labels.length > caps.labels || series.length > caps.series) {
    throw new DeckError(where + ': a chart ' + w.thing + ' shows at most ' + caps.labels + ' labels and ' + caps.series + ' series.' + w.split)
  }
  const chart = passOn(where, () => normaliseChart({ ...raw, title: null, note: null }, { currency }))
  delete chart.title
  delete chart.note
  return chart
}

// A slide's picture box at full size (--s 1), in the slide's own text size
// (em): 32 across less the padding, and about 10 deep under a heading.
const ART_EM = { w: 28.2, h: 10 }
/** The smallest a diagram's words may be drawn on a slide, against the slide's own text. */
export const DIAGRAM_TEXT_MIN = 0.34

/** How big a diagram's words come out on a slide, against the slide's own text (1). */
export function diagramText(diagram) {
  const { width, height } = layoutDiagram(diagram)
  return DIAGRAM_TEXT_SIZE * Math.min(ART_EM.w / Math.max(1, width), ART_EM.h / Math.max(1, height))
}

function diagramOf(raw, { where, kind, caps }) {
  const w = capWords(kind)
  const nodes = Array.isArray(raw?.nodes) ? raw.nodes : []
  const edges = Array.isArray(raw?.edges) ? raw.edges : []
  if (nodes.length > caps.boxes || edges.length > caps.arrows) {
    throw new DeckError(where + ': a diagram ' + w.thing + ' shows at most ' + caps.boxes + ' boxes and ' + caps.arrows + ' arrows.' + w.split)
  }
  const diagram = passOn(where, () => normaliseDiagram({ ...raw, title: null, note: null }))
  delete diagram.title
  delete diagram.note
  // A diagram is drawn to fit its slide: too many boxes deep (or side by
  // side) and its words come out too small to read even in full screen.
  if (kind === 'slides' && diagramText(diagram) < DIAGRAM_TEXT_MIN) {
    throw new DeckError(where + ': this diagram is too big to read on a slide. Going down, a slide shows about 4 boxes deep; '
      + 'going right, about 5 side by side (fewer with long labels). Use direction right, fewer boxes or shorter labels, or make a handout.')
  }
  return diagram
}

function figuresOf(raw, where) {
  const list = Array.isArray(raw) ? raw : []
  if (!list.length) throw new DeckError(where + ': a figures slide needs at least one figure.')
  if (list.length > FIGURES_MAX) throw new DeckError(where + ': a figures slide shows at most ' + FIGURES_MAX + ' figures.')
  return list.map(f => {
    const label = words(f?.label), value = words(f?.value), n = words(f?.note)
    if (!label || !value) throw new DeckError(where + ': each figure needs a label and a value.')
    if (label.length > FIGURE_LABEL_MAX || value.length > FIGURE_VALUE_MAX || n.length > FIGURE_NOTE_MAX) {
      throw new DeckError(where + ': a figure\'s label is ' + FIGURE_LABEL_MAX + ' characters at most, its value ' + FIGURE_VALUE_MAX + ' and its note ' + FIGURE_NOTE_MAX + '.')
    }
    return { label, value, note: n || null }
  })
}

/** One slide, checked against its kind's caps (a new one, or one kept from an earlier version). */
function slideOf(raw, { n, kind, currency }) {
  const caps = DECK_CAPS[kind]
  const where = (kind === 'slides' ? 'Slide ' : 'Section ') + n
  const at = { where, kind, caps, currency }
  const layout = raw?.layout
  switch (layout) {
    case 'title': {
      const sub = words(raw.sub)
      if (sub.length > SUB_MAX) throw new DeckError(where + ': the line under the title is ' + SUB_MAX + ' characters at most.')
      return { layout, heading: heading(raw.heading, where), sub: sub || null }
    }
    case 'points':
      return { layout, heading: heading(raw.heading, where), points: lines(raw.points, { where, kind, layout, max: caps.points, each: caps.point, noun: 'point' }) }
    case 'steps':
      return { layout, heading: heading(raw.heading, where), steps: lines(raw.steps, { where, kind, layout, max: caps.steps, each: caps.step, noun: 'step' }) }
    case 'checklist':
      return { layout, heading: heading(raw.heading, where), items: lines(raw.items, { where, kind, layout, max: caps.checklist, each: caps.item, noun: 'item' }) }
    case 'figures':
      return { layout, heading: heading(raw.heading, where), figures: figuresOf(raw.figures, where) }
    case 'table':
      return { layout, heading: heading(raw.heading, where), table: tableOf(raw.table, at), note: note(raw.note, where) }
    case 'chart':
      return { layout, heading: heading(raw.heading, where), chart: chartOf(raw.chart, at), note: note(raw.note, where) }
    case 'diagram':
      return { layout, heading: heading(raw.heading, where), diagram: diagramOf(raw.diagram, at), note: note(raw.note, where) }
    default:
      throw new DeckError(where + ': a slide\'s layout is one of ' + DECK_LAYOUTS.join(', ') + '.')
  }
}

/**
 * The deck to keep, from what the model sent: { title, kind, slides }.
 * `previous` is the latest version ({ kind, slides }) when this call changes
 * a deck: { layout: 'keep', slide: n } copies its slide n, checked again
 * against this version's caps, and a kind left out is the deck's own. Money
 * in tables and charts is `currency`.
 */
export function normaliseDeck(input, { previous = null, currency = 'GBP' } = {}) {
  // A change that leaves kind out keeps the deck's own (a handout stays a handout).
  const kind = DECK_KINDS.includes(input?.kind) ? input.kind : DECK_KINDS.includes(previous?.kind) ? previous.kind : 'slides'
  const title = squash(input?.title, DECK_TITLE_MAX)
  if (!title) throw new DeckError('A deck needs a title.')
  const raw = Array.isArray(input?.slides) ? input.slides : []
  if (!raw.length) throw new DeckError('A deck needs at least one slide.')
  const max = DECK_CAPS[kind].slides
  if (raw.length > max) {
    throw new DeckError(kind === 'slides'
      ? 'A slide deck has ' + max + ' slides at most: make two decks, or leave some out.'
      : 'A handout has ' + max + ' sections at most: make two handouts, or leave some out.')
  }
  const slides = raw.map((s, i) => {
    if (s?.layout !== 'keep') return slideOf(s, { n: i + 1, kind, currency })
    if (!previous) throw new DeckError('keep only works when changing a deck: set deck to the title of a deck made in this chat.')
    const k = s.slide
    const had = previous.slides.length
    if (!isWhole(k) || k < 1 || k > had) {
      throw new DeckError(previous.kind === 'handout'
        ? 'This handout has ' + had + (had === 1 ? ' section' : ' sections') + ': there is no section ' + k + '.'
        : 'This deck has ' + had + (had === 1 ? ' slide' : ' slides') + ': there is no slide ' + k + '.')
    }
    // A kept slide is checked again: a handout's table may be too big for a slide.
    return keptSlide(previous.slides[k - 1], { n: i + 1, kind, currency })
  })
  return { title, kind, slides }
}

// A kept slide's spec is already normalised: check it against this kind's
// caps and keep it as it was (its figures can't drift between versions).
function keptSlide(slide, { n, kind, currency }) {
  const copy = JSON.parse(JSON.stringify(slide))
  const raw = { ...copy }
  if (copy.layout === 'table') raw.table = { columns: copy.table.columns, rows: copy.table.rows }
  slideOf(raw, { n, kind, currency: copy.table?.currency || copy.chart?.currency || currency })
  return copy
}

/** What the model is told the deck holds: "1. Week 50 at a glance (title)". */
export function slideLines(deck) {
  return (deck?.slides || []).map((s, i) => (i + 1) + '. ' + s.heading + ' (' + s.layout + ')')
}

// ── Density ────────────────────────────────────────────────

// About how many characters each layout shows at full size (--s 1) on a
// 16:9 slide; past that the type steps down to 0.7 at the caps.
const BUDGET = { title: 210, points: 330, steps: 330, checklist: 330, figures: 260, table: 150, chart: 160, diagram: 160 }

function charsOf(slide) {
  const h = slide.heading.length
  switch (slide.layout) {
    case 'title':     return h * 1.6 + (slide.sub || '').length
    case 'points':    return h + slide.points.reduce((a, p) => a + Math.max(p.length, 24), 0)
    case 'steps':     return h + slide.steps.reduce((a, p) => a + Math.max(p.length, 24), 0)
    case 'checklist': return h + slide.items.reduce((a, p) => a + Math.max(p.length, 24), 0)
    case 'figures':   return h + slide.figures.reduce((a, f) => a + f.label.length + f.value.length * 2 + (f.note || '').length, 0)
    case 'table': {
      const t = slide.table
      const widest = t.columns.map((c, j) => Math.max(c.label.length, ...t.rows.map(r => String(r[j] ?? '').length + 2)))
      // Rows times the widest line (the columns side by side).
      return h + (slide.note || '').length + (t.rows.length + 1) * Math.max(24, widest.reduce((a, b) => a + b, 0)) / 1.6
    }
    default:          return h + (slide.note || '').length
  }
}

/** A slide's type scale, 0.7 to 1 in steps of 0.05: 1 for a short slide, lower as it fills to its caps. */
export function density(slide) {
  if (!slide?.layout || !BUDGET[slide.layout]) return 1
  const ratio = Math.sqrt(BUDGET[slide.layout] / Math.max(1, charsOf(slide)))
  return Math.max(0.7, Math.min(1, Math.floor(ratio * 20) / 20))
}

// About how wide a figure's value is, in em of its own size, in a bold
// heading font (a wide one's figures are about 0.68em), with a little over.
function valueEm(text) {
  let w = 0
  for (const ch of String(text ?? '')) {
    if (/[0-9]/.test(ch)) w += 0.68
    else if (ch === ' ' || /[.,:;'!|]/.test(ch)) w += 0.3
    else if (/[-\/()\u00B0]/.test(ch)) w += 0.42
    else if (/[MWmw%@]/.test(ch)) w += 0.98
    else if (/[A-Z]/.test(ch)) w += 0.76
    else if (/[a-z]/.test(ch)) w += 0.6
    else w += 0.72
  }
  return Math.max(1, Math.ceil(w * 1.04 * 10) / 10)
}

/**
 * How big a figures slide's values are, so the longest stays on one line in
 * its tile (a value is never broken: 1,204,50 over 0 is a wrong figure).
 * base: the size in em when there is room (2.1 for one or two figures, 1.45
 * for three or four); fit: the longest value's width in em of its own size,
 * so 100cqw / fit fills a tile's width; fallback: the size worked out here
 * for a browser without container units, from the tile's width on a slide
 * at density s (32 / s em across), or a handout's narrowest tile (11rem).
 */
export function figureSize(figures, { kind = 'slides', s = 1 } = {}) {
  const n = Math.max(1, Math.min(FIGURES_MAX, figures?.length || 1))
  const base = n <= 2 ? 2.1 : 1.45
  const fit = Math.max(...(figures || []).map(f => valueEm(f?.value)), 1)
  const inner = kind === 'handout' ? 11 - 1.6 : (32 / s - 3 - 0.8 * (n - 1)) / n - 1.6
  const fallback = Math.max(0.3, Math.min(base, Math.floor((inner / fit) * 20) / 20))
  return { base, fit, fallback }
}

// ── The document ───────────────────────────────────────────

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }
/** Every word from the model or a tool goes through this. */
export const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ESC[ch])

// The one script: shows a slide deck's slides one at a time in the chat's
// frame. It takes { type: 'pepper-deck:go', slide } only from the app's
// window and tells it { type: 'pepper-deck:at', slide, count } after each
// move. No key or pointer handler: the frame never gets a tap or the focus,
// so the app's window moves the slides and closes full screen.
export const DECK_RUNTIME = [
  '(function () {',
  'var s = Array.prototype.slice.call(document.querySelectorAll("section.slide")), n = s.length;',
  'function go(k) { s.forEach(function (e, i) { e.hidden = i !== k - 1 }); parent.postMessage({ type: "pepper-deck:at", slide: k, count: n }, "*") }',
  'addEventListener("message", function (e) {',
  '  var d = e.data; if (e.source !== parent || !d || d.type !== "pepper-deck:go") return;',
  '  if (typeof d.slide === "number" && Math.floor(d.slide) === d.slide && d.slide >= 1 && d.slide <= n) go(d.slide) });',
  'go(1) })()',
].join('\n')

const HEX6 = /^#[0-9a-f]{6}$/i
const colour = (v, d) => (HEX6.test(String(v || '')) ? String(v).toLowerCase() : d)
const LOOK_DEFAULT = {
  background: '#ffffff', text: '#1f2328', primary: '#2a78d6', primary_text: '#ffffff',
  accent: '#e8eef8', muted: '#5f6670', border: '#d9dce1',
}
const RADIUS = { square: '0', soft: '0.35em', round: '0.9em' }
const SYSTEM = 'system-ui, -apple-system, \'Segoe UI\', Roboto, Helvetica, Arial, sans-serif'
const font = name => (FONT_OPTIONS.includes(name) ? fontStack(name).replace(/, (serif|sans-serif|cursive)$/, ', ' + SYSTEM) : SYSTEM)

// The style holds only this fixed CSS, checked colours, FONT_OPTIONS names and numbers.
const DENSITIES = [70, 75, 80, 85, 90, 95, 100]

function styleOf({ look, kind, as, extra = [] }) {
  const c = look?.colors || {}
  const vars = ':root{'
    + '--bg:' + colour(c.background, LOOK_DEFAULT.background) + ';'
    + '--text:' + colour(c.text, LOOK_DEFAULT.text) + ';'
    + '--primary:' + colour(c.primary, LOOK_DEFAULT.primary) + ';'
    + '--primary-text:' + colour(c.primary_text, LOOK_DEFAULT.primary_text) + ';'
    + '--accent:' + colour(c.accent, LOOK_DEFAULT.accent) + ';'
    + '--muted:' + colour(c.muted, LOOK_DEFAULT.muted) + ';'
    + '--border:' + colour(c.border, LOOK_DEFAULT.border) + ';'
    + '--radius:' + (RADIUS[look?.shape] || RADIUS.soft) + ';'
    + '--heading-font:' + font(look?.fonts?.heading) + ';'
    + '--body-font:' + font(look?.fonts?.body) + '}'
  const base = [
    // Backgrounds print too (the title slide's colour, bullets, step circles,
    // figure tiles): a browser leaves them out by default.
    '*,*::before,*::after{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}',
    '[hidden]{display:none!important}',
    'html{-webkit-text-size-adjust:100%;text-size-adjust:100%}',
    'body{margin:0;background:var(--bg);color:var(--text);font-family:var(--body-font);line-height:1.3}',
    'h1,h2{font-family:var(--heading-font);margin:0;line-height:1.15;overflow-wrap:anywhere}',
    // A long word (an address, a code) wraps rather than running off the slide.
    'p{margin:0;overflow-wrap:anywhere}',
    'ul,ol{margin:0;padding:0;list-style:none}',
    'svg{max-width:100%;height:auto;display:block;print-color-adjust:exact;-webkit-print-color-adjust:exact}',
    '.art{background:#ffffff;border-radius:var(--radius);padding:0.4em;min-height:0;display:flex;align-items:center;justify-content:center}',
    '.why{color:var(--muted)}',
    '.points li,.steps li,.checklist li{position:relative;padding-left:1.4em;margin:0 0 0.45em;overflow-wrap:anywhere}',
    '.points li::before{content:"";position:absolute;left:0.2em;top:0.45em;width:0.45em;height:0.45em;border-radius:50%;background:var(--primary)}',
    '.steps{counter-reset:step}',
    '.steps li{counter-increment:step;padding-left:1.8em}',
    '.steps li::before{content:counter(step);position:absolute;left:0;top:0;min-width:1.35em;height:1.35em;border-radius:50%;background:var(--primary);color:var(--primary-text);font-size:0.8em;line-height:1.35em;text-align:center;font-weight:700}',
    '.checklist .box{position:absolute;left:0;top:0.15em;width:0.95em;height:0.95em;border:0.1em solid var(--text);border-radius:0.15em}',
    '.figures{display:grid;grid-template-columns:repeat(var(--n),minmax(0,1fr));gap:0.8em;align-content:center}',
    // A tile is a container: its values' size (each figures block's own
    // fv- rule) fits the longest on one line. A value never breaks.
    '.fig{background:var(--accent);border-radius:var(--radius);padding:0.7em 0.8em;min-width:0;container-type:inline-size}',
    '.fig .value{font-family:var(--heading-font);font-weight:700;color:var(--text);line-height:1.1;white-space:nowrap;overflow-wrap:normal}',
    '.fig .label{font-weight:600;margin-top:0.2em;overflow-wrap:anywhere}',
    '.fig .fnote{color:var(--muted);font-size:0.8em;margin-top:0.2em;overflow-wrap:anywhere}',
    'table{border-collapse:collapse;width:100%;font-size:0.85em}',
    '.slide table{font-size:0.72em}',
    'th,td{text-align:left;padding:0.25em 0.45em;border-bottom:0.06em solid var(--border);vertical-align:top;overflow-wrap:anywhere}',
    'th{font-weight:700;border-bottom:0.12em solid var(--primary)}',
    '.num{text-align:right;font-variant-numeric:tabular-nums}',
    '.note{color:var(--muted);font-size:0.75em}',
    '.logo{display:block;max-width:40%;max-height:4em;width:auto;height:auto;object-fit:contain}',
  ]
  const slides = [
    '.slide{container-type:inline-size;aspect-ratio:16/9;width:100%;overflow:hidden;position:relative;background:var(--bg)}',
    '.d-70{--s:0.7}.d-75{--s:0.75}.d-80{--s:0.8}.d-85{--s:0.85}.d-90{--s:0.9}.d-95{--s:0.95}.d-100{--s:1}',
    // Type from the slide's own width: a vw line for browsers without
    // container units (the slide fills its frame, or the file's window, so
    // they agree). Each density's numbers are written out: a line with var()
    // in it is kept even where cqw isn't known, and the vw line is lost.
    ...DENSITIES.map(d => '.d-' + d + '>.in{font-size:calc(100vw / 32 * ' + d / 100 + ');font-size:calc(100cqw / 32 * ' + d / 100 + ')}'),
    '.slide>.in{height:100%;display:grid;grid-template-rows:auto minmax(0,1fr) auto;gap:0.5em;padding:1.1em 1.5em 0.6em;overflow:hidden}',
    '.slide h2{font-size:1.45em;padding-bottom:0.2em;border-bottom:0.1em solid var(--primary)}',
    '.slide .body{min-height:0;overflow:hidden;display:flex;flex-direction:column;justify-content:center;gap:0.4em}',
    '.slide .art{flex:1 1 auto}',
    '.slide .art svg{width:100%;height:100%;max-height:100%}',
    '.slide footer{display:flex;justify-content:space-between;gap:1em;color:var(--muted);font-size:0.5em;white-space:nowrap;overflow:hidden}',
    '.l-title{background:var(--primary);color:var(--primary-text)}',
    '.l-title>.in{grid-template-rows:minmax(0,1fr) auto}',
    '.l-title .body{align-items:flex-start;gap:0.6em}',
    '.l-title h1{font-size:2.3em}',
    '.l-title .sub{font-size:1.1em;opacity:0.9}',
    '.l-title footer{color:var(--primary-text);opacity:0.85}',
    '.l-title .logo{background:#ffffff;border-radius:var(--radius);padding:0.3em}',
  ]
  const view = [
    'html,body{height:100%;overflow:hidden}',
    'main{height:100%}',
    '.slide{height:100%}',
  ]
  const file = [
    'main{display:flex;flex-direction:column;gap:12px;padding:12px 0;background:#3a3d42}',
    '@media print{main{display:block;padding:0;gap:0;background:none}',
    '.slide{width:338.67mm;height:190.5mm;aspect-ratio:auto;break-after:page;page-break-after:always}',
    '.slide>.in{font-size:calc(338.67mm / 32 * var(--s))}}',
    '@page{size:338.67mm 190.5mm;margin:0}',
  ]
  const handout = [
    '.handout{max-width:52rem;margin:0 auto;padding:1.5rem 1.25rem 2rem;font-size:1rem}',
    '.handout .top{display:flex;justify-content:space-between;align-items:center;gap:1rem;color:var(--muted);font-size:0.85rem;border-bottom:0.15rem solid var(--primary);padding-bottom:0.5rem;margin-bottom:1.25rem}',
    '.handout h1{font-size:2rem;margin-bottom:0.4rem}',
    '.handout h2{font-size:1.3rem;margin-bottom:0.6rem;color:var(--primary)}',
    '.part{margin:0 0 1.6rem;break-inside:avoid}',
    '.part .sub{font-size:1.1rem;color:var(--muted)}',
    '.part .logo{margin-bottom:0.8rem}',
    '.part .art svg{max-height:36rem;width:auto}',
    // A handout's figures wrap onto more rows on a narrow screen.
    '.part .figures{grid-template-columns:repeat(auto-fit,minmax(min(100%,11rem),1fr))}',
    '.handout footer{color:var(--muted);font-size:0.8rem;border-top:0.06rem solid var(--border);padding-top:0.5rem}',
    '@media print{.handout{max-width:none;padding:0}}',
    '@page{size:A4;margin:14mm}',
  ]
  const n4 = '.n-1{--n:1}.n-2{--n:2}.n-3{--n:3}.n-4{--n:4}'
  return [vars, ...base, n4, ...(kind === 'slides' ? [...slides, ...(as === 'view' ? view : file)] : handout), ...extra].join('\n')
}

const LOGO_MIME = new Set(['image/png', 'image/jpeg'])
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/
function logoTag(logo) {
  if (!logo || !LOGO_MIME.has(logo.mimetype) || !BASE64.test(String(logo.base64 || ''))) return ''
  return '<img class="logo" alt="" src="data:' + logo.mimetype + ';base64,' + logo.base64 + '">'
}

function tableHtml(t) {
  const numeric = c => c.format === 'money' || c.format === 'number' || c.format === 'percent'
  const cls = c => (numeric(c) ? ' class="num"' : '')
  return '<table><thead><tr>' + t.columns.map(c => '<th scope="col"' + cls(c) + '>' + esc(c.label) + '</th>').join('') + '</tr></thead><tbody>'
    + t.rows.map(r => '<tr>' + t.columns.map((c, j) => '<td' + cls(c) + '>' + esc(tableCell(r[j], c, t.currency)) + '</td>').join('') + '</tr>').join('')
    + '</tbody></table>'
}

// A slide's chart is drawn 560 wide: the slide's box is wide and short, so a
// wider drawing is scaled down further and its labels come out smaller.
function chartHtml(chart, primary, width) {
  const model = chartModel(chartResult(chart))
  if (!model.ok) return '<p class="why">' + esc(model.why || 'There is nothing to draw.') + '</p>'
  return '<div class="art">' + drawChart(model, { width, brand: primary, legend: 'inside' }).svg + '</div>'
}

function bodyOf(slide, { n, primary, slides }) {
  const noteHtml = slide.note ? '<p class="note">' + esc(slide.note) + '</p>' : ''
  switch (slide.layout) {
    case 'points':    return '<ul class="points">' + slide.points.map(p => '<li>' + esc(p) + '</li>').join('') + '</ul>'
    case 'steps':     return '<ol class="steps">' + slide.steps.map(p => '<li>' + esc(p) + '</li>').join('') + '</ol>'
    case 'checklist': return '<ul class="checklist">' + slide.items.map(p => '<li><span class="box" aria-hidden="true"></span>' + esc(p) + '</li>').join('') + '</ul>'
    case 'figures':
      return '<div class="figures n-' + slide.figures.length + ' fv-' + n + '">' + slide.figures.map(f => '<div class="fig"><p class="value">' + esc(f.value) + '</p><p class="label">'
        + esc(f.label) + '</p>' + (f.note ? '<p class="fnote">' + esc(f.note) + '</p>' : '') + '</div>').join('') + '</div>'
    case 'table':     return tableHtml(slide.table) + noteHtml
    case 'chart':     return chartHtml(slide.chart, primary, slides ? 560 : 960) + noteHtml
    // Each diagram its own arrowhead: a second one pointing at the first's
    // marker, inside a hidden slide, would lose its heads.
    case 'diagram':   return '<div class="art">' + diagramSvg(slide.diagram, { arrowId: 'dg-arrow-' + n }) + '</div>' + noteHtml
    default:          return ''
  }
}

function slideHtml(slide, { n, count, brand, logo, primary, hidden }) {
  const label = 'Slide ' + n + ' of ' + count + ': ' + slide.heading
  const foot = '<footer><span>' + esc(brand) + '</span><span>' + n + ' / ' + count + '</span></footer>'
  const open = '<section class="slide l-' + slide.layout + ' d-' + Math.round(density(slide) * 100) + '" aria-label="' + esc(label) + '"' + (hidden ? ' hidden' : '') + '><div class="in">'
  if (slide.layout === 'title') {
    return open + '<div class="body">' + logoTag(logo) + '<h1>' + esc(slide.heading) + '</h1>'
      + (slide.sub ? '<p class="sub">' + esc(slide.sub) + '</p>' : '') + '</div>' + foot + '</div></section>'
  }
  return open + '<h2>' + esc(slide.heading) + '</h2><div class="body">' + bodyOf(slide, { n, primary, slides: true }) + '</div>' + foot + '</div></section>'
}

function partHtml(slide, { n, count, logo, primary }) {
  const label = 'Section ' + n + ' of ' + count + ': ' + slide.heading
  const open = '<section class="part l-' + slide.layout + '" aria-label="' + esc(label) + '">'
  if (slide.layout === 'title') {
    return open + logoTag(logo) + '<h1>' + esc(slide.heading) + '</h1>' + (slide.sub ? '<p class="sub">' + esc(slide.sub) + '</p>' : '') + '</section>'
  }
  return open + '<h2>' + esc(slide.heading) + '</h2>' + bodyOf(slide, { n, primary, slides: false }) + '</section>'
}

/** The Content-Security-Policy the document carries in its first <meta>. */
export function deckPolicy({ script, style }) {
  return [
    'default-src \'none\'',
    'script-src ' + (script ? '\'sha256-' + script + '\'' : '\'none\''),
    'style-src \'sha256-' + style + '\'',
    'img-src data:', 'font-src \'none\'', 'connect-src \'none\'', 'media-src \'none\'', 'form-action \'none\'',
    'frame-src \'none\'', 'child-src \'none\'', 'worker-src \'none\'', 'manifest-src \'none\'', 'base-uri \'none\'',
    'object-src \'none\'',
  ].join('; ')
}

/**
 * The deck as a whole HTML document. deck: { title, kind, slides } (a
 * normalised spec). look: a theme kit (shared/themeKit.js). brand: the
 * group's name. logo: { mimetype: 'image/png' | 'image/jpeg', base64 } or
 * null. as: 'view' (in the chat's frame: a slide deck shows one slide and
 * has the runtime) or 'file' (the download: every slide one under another,
 * no script). hash(text): sha256 as base64, for the policy.
 */
export function deckHtml(deck, { look = null, brand = '', logo = null, as = 'view', hash } = {}) {
  if (typeof hash !== 'function') throw new Error('deckHtml needs a hash function')
  const kind = DECK_KINDS.includes(deck?.kind) ? deck.kind : 'slides'
  const mode = DECK_MODES.includes(as) ? as : 'view'
  const slides = deck?.slides || []
  const count = slides.length
  const primary = colour(look?.colors?.primary, LOOK_DEFAULT.primary)
  const name = words(brand)
  // Each figures block's values, sized to fit (figureSize()): numbers only.
  const extra = slides.flatMap((s, i) => {
    if (s?.layout !== 'figures') return []
    const { base, fit, fallback } = figureSize(s.figures, { kind, s: density(s) })
    return ['.fv-' + (i + 1) + ' .value{font-size:' + fallback + 'em;font-size:min(' + base + 'em,calc(100cqw / ' + fit + '))}']
  })
  const style = styleOf({ look, kind, as: mode, extra })
  const runs = kind === 'slides' && mode === 'view'
  const policy = deckPolicy({ script: runs ? hash(DECK_RUNTIME) : null, style: hash(style) })
  let body
  if (kind === 'slides') {
    body = '<main>' + slides.map((s, i) => slideHtml(s, { n: i + 1, count, brand: name, logo, primary, hidden: runs && i > 0 })).join('') + '</main>'
  } else {
    const titled = slides[0]?.layout === 'title'
    body = '<article class="handout"><div class="top"><span>' + esc(name) + '</span></div>'
      + (titled ? '' : '<h1>' + esc(deck.title) + '</h1>')
      + slides.map((s, i) => partHtml(s, { n: i + 1, count, logo, primary })).join('')
      + '<footer>' + esc(name) + '</footer></article>'
  }
  return '<!doctype html>\n<html lang="en"><head>'
    + '<meta http-equiv="Content-Security-Policy" content="' + policy + '">'
    + '<meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<meta name="referrer" content="no-referrer">'
    + '<meta name="format-detection" content="telephone=no,date=no,address=no,email=no">'
    + '<meta http-equiv="x-dns-prefetch-control" content="off">'
    + '<title>' + esc(deck?.title || '') + '</title>'
    + '<style>' + style + '</style>'
    + '</head><body class="' + kind + ' ' + mode + '">' + body
    + (runs ? '<script>' + DECK_RUNTIME + '</script>' : '')
    + '</body></html>\n'
}
