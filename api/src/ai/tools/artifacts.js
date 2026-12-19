// src/ai/tools/artifacts.js
//
// What Pepper makes in the chat (5 Dec 2026):
//
//   make_picture   a picture from the group's image maker (ChatGPT, Gemini
//                  or Grok, migration 336), saved to the Media library in
//                  "Pepper pictures"; a card to confirm first, then the
//                  picture with its link                   website, menus, screens, pos_setup or vouchers, manage
//   show_table     a table in the chat, with a CSV download        anyone with Pepper
//   show_chart     a chart (bar, line, area, combo, pie), drawn by the
//                  reports' chart, with SVG, PNG and CSV downloads  anyone with Pepper
//   show_diagram   boxes and arrows (a flowchart, a process, an org chart),
//                  with SVG and PNG downloads                       anyone with Pepper
//   make_deck      a slide deck or a one-page handout in the group's
//                  colours and logo, kept as versions with its chat
//                  (migration 363, src/ai/decks.js, shared/pepperDecks.js);
//                  Pepper's own chat only (chatOnly)               anyone with Pepper
//
// What a card shows is in the result's `_card`: kept with the tool's result
// for the chat and never sent back to the model (shownResult(), chat.js),
// which gets a short line instead. A table, chart or diagram is the model's
// own figures, checked and cut to size (shared/chatArtifacts.js,
// shared/diagram.js); the picture card is built from what the server made,
// never from the model's words (pepper mistake 47).

import { z } from 'zod'
import { ToolError, callApi, staffPermissionLevels } from '../context.js'
import { permissionAtLeast } from '../../config/modules.js'
import { audited, tenantVenueList, pickByName } from './util.js'
import { withTenant } from '../../config/db.js'
import { ASSISTANT_NAME } from '../../../../shared/assistant.js'
import {
  IMAGE_MAKERS, IMAGE_MAKER_KEYS, IMAGE_SHAPES, PROMPT_MIN, PROMPT_MAX, REFERENCES_MAX,
  imageMakerLabel, pickMaker, noReferencesWords, PICTURES_CATEGORY, PICTURE_MODULES,
} from '../../../../shared/imageMakers.js'
import {
  ArtifactError, normaliseTable, normaliseChart, CELL_FORMATS, CHART_TYPES, SERIES_FORMATS,
  TABLE_MAX_COLUMNS, TABLE_MAX_ROWS, CHART_MAX_SERIES, CHART_MAX_POINTS, tableCell, chartTable,
} from '../../../../shared/chatArtifacts.js'
import { DiagramError, normaliseDiagram, SHAPES, TONES, DIRECTIONS, MAX_NODES, MAX_EDGES } from '../../../../shared/diagram.js'
import {
  DECK_KINDS, DECK_CAPS, DECK_TITLE_MAX, HEADING_MAX, SUB_MAX, SLIDE_NOTE_MAX,
  FIGURES_MAX, FIGURE_LABEL_MAX, FIGURE_VALUE_MAX, FIGURE_NOTE_MAX,
} from '../../../../shared/pepperDecks.js'
import { makeDeck } from '../decks.js'

// The Media library's changes need Manage on one of these (routes/media.js).
const MEDIA_MODULES = PICTURE_MODULES

async function requireMediaManage(ctx) {
  const levels = await staffPermissionLevels(ctx, MEDIA_MODULES)
  if (!MEDIA_MODULES.some(m => permissionAtLeast(levels[m], 'manage'))) {
    throw new ToolError('You don\'t have permission to add pictures to the Media library (Manage on Website, Menus, Menu screens, Till setup or Gift vouchers). Ask an owner or admin.', 403)
  }
}

/** The maker a picture will be made with: the one asked for, else the group's
 *  first choice; with pictures to work from, one that takes them (pickMaker()). */
async function makerFor(ctx, asked, { references = false } = {}) {
  const { makers } = await callApi(ctx, 'GET', '/api/ai/images/makers')
  if (!makers?.length) {
    throw new ToolError('No image maker is set up for your group yet. Ask Macaroonie support to add one (ChatGPT, Gemini or Grok).', 409)
  }
  const picked = pickMaker(makers, asked, { references })
  if (picked?.missing) throw new ToolError(imageMakerLabel(asked) + ' isn\'t set up for your group. It has: ' + makers.map(m => m.short).join(', ') + '.', 422)
  if (picked?.noReferences !== undefined) throw new ToolError(noReferencesWords(picked.noReferences, makers), 422)
  return makers.find(m => m.provider === picked)
}

/**
 * The pictures a new one is made from, by name: attached in this chat by
 * this person (the chat tells the model their names), or in the group's
 * Media library. [{ kind: 'attached' | 'media', id, name }].
 */
async function referencesFor(ctx, input) {
  const attached = input.attached_pictures || []
  const media = input.media_pictures || []
  if (!attached.length && !media.length) return []
  if (attached.length + media.length > REFERENCES_MAX) {
    throw new ToolError('A picture can be made from at most ' + REFERENCES_MAX + ' others. Pick the ones that matter most.', 422)
  }
  const out = []
  if (attached.length) {
    if (ctx.channel !== 'staff_chat' || !ctx.conversationId) {
      throw new ToolError('Pictures can only be attached in ' + ASSISTANT_NAME + '\'s own chat. Name a Media library picture to work from instead.', 422)
    }
    const files = await withTenant(ctx.tenantId, tx => tx`
      SELECT id, filename FROM ai_attachments
       WHERE tenant_id = ${ctx.tenantId} AND conversation_id = ${ctx.conversationId}
         AND user_sub = ${ctx.principal?.sub ?? ''} AND kind = 'image'
       ORDER BY created_at DESC`)
    for (const n of attached) {
      const f = pickByName(files, n, x => x.filename, 'picture attached in this chat', 'No pictures are attached in this chat. Attach one with the paper clip, then ask again.')
      out.push({ kind: 'attached', id: f.id, name: f.filename })
    }
  }
  if (media.length) {
    const items = await withTenant(ctx.tenantId, tx => tx`
      SELECT id, filename FROM media_items
       WHERE tenant_id = ${ctx.tenantId} AND mimetype LIKE 'image/%'
       ORDER BY created_at DESC LIMIT 2000`)
    for (const n of media) {
      const m = pickByName(items, n, x => x.filename, 'Media library picture', 'There are no pictures in the Media library yet.')
      out.push({ kind: 'media', id: m.id, name: m.filename })
    }
  }
  const seen = new Set()
  return out.filter(r => !seen.has(r.id) && seen.add(r.id))
}
const referenceWords = refs => refs.map(r => r.name + (r.kind === 'attached' ? ' (attached)' : ' (Media library)')).join(', ')

// Cards are drawn only in Pepper's own chat. In an AI app on the staff
// connector nothing is drawn (_card is never sent), so the tool hands back the
// figures for the app to put in its own answer, rather than saying a card is
// on screen.
const inOwnChat = ctx => ctx.channel === 'staff_chat'
const OUTSIDE = 'Nothing is drawn in this app: '
const cellsOf = (table) => table.rows.map(r => r.map((v, i) => tableCell(v, table.columns[i], table.currency)))

/** The group's currency, for money in a table or chart: its first venue's. */
async function currencyOf(ctx) {
  const venues = await tenantVenueList(ctx)
  return venues[0]?.currency || 'GBP'
}

// The model's figures, checked: a sentence back to it when they can't be shown.
function checked(fn) {
  try {
    return fn()
  } catch (err) {
    if (err instanceof ArtifactError || err instanceof DiagramError) throw new ToolError(err.message, 422)
    throw err
  }
}

const Words = max => z.string().trim().max(max)

// The table, chart and diagram inputs: show_table, show_chart and
// show_diagram at their own caps (their schemas as before), a deck's slides
// at a handout's caps with no title or note of their own (the slide has
// them). normaliseDeck() holds a slide deck to the smaller slide caps.
const tableInput = ({ rows, columns, cell, label = 60, titled = true }) => z.object({
  ...(titled ? { title: Words(120).optional() } : {}),
  columns: z.array(z.object({ label: Words(label).min(1), format: z.enum(CELL_FORMATS).optional() })).min(1).max(columns),
  rows:    z.array(z.array(z.union([z.string().max(cell), z.number(), z.boolean(), z.null()])).max(columns)).min(1).max(rows),
  ...(titled ? { note: Words(300).optional() } : {}),
})

const chartInput = ({ labels, series, titled = true }) => z.object({
  kind:     z.enum(CHART_TYPES),
  ...(titled ? { title: Words(120).optional() } : {}),
  label:    Words(60).optional(),
  labels:   z.array(z.union([z.string().max(80), z.number()])).min(1).max(labels),
  series:   z.array(z.object({
    label:  Words(60),
    values: z.array(z.union([z.number(), z.null()])).max(labels),
    format: z.enum(SERIES_FORMATS).optional(),
  })).min(1).max(series),
  stacked:  z.boolean().optional(),
  sideways: z.boolean().optional(),
  line:     z.number().int().min(0).max(series - 1).optional(),
  ...(titled ? { note: Words(300).optional() } : {}),
})

const diagramInput = ({ nodes, edges, titled = true }) => z.object({
  ...(titled ? { title: Words(120).optional() } : {}),
  direction: z.enum(DIRECTIONS).optional(),
  nodes:     z.array(z.object({
    id:    Words(60).min(1),
    label: Words(120),
    shape: z.enum(SHAPES).optional(),
    tone:  z.enum(TONES).optional(),
  })).min(1).max(nodes),
  edges:     z.array(z.object({ from: Words(60), to: Words(60), label: Words(40).optional() })).max(edges).optional(),
  ...(titled ? { note: Words(300).optional() } : {}),
})

// A deck's slides: one object per slide, picked by its layout.
const S = DECK_CAPS.slides
const H = DECK_CAPS.handout
const Heading = Words(HEADING_MAX).min(1)
const SlideNote = Words(SLIDE_NOTE_MAX).optional()
const slideInput = z.discriminatedUnion('layout', [
  z.object({ layout: z.literal('keep'), slide: z.number().int().min(1) }),
  z.object({ layout: z.literal('title'), heading: Heading, sub: Words(SUB_MAX).optional() }),
  z.object({ layout: z.literal('points'), heading: Heading, points: z.array(Words(H.point).min(1)).min(1).max(H.points) }),
  z.object({
    layout: z.literal('figures'), heading: Heading,
    figures: z.array(z.object({ label: Words(FIGURE_LABEL_MAX).min(1), value: Words(FIGURE_VALUE_MAX).min(1), note: Words(FIGURE_NOTE_MAX).optional() })).min(1).max(FIGURES_MAX),
  }),
  z.object({ layout: z.literal('chart'), heading: Heading, chart: chartInput({ labels: H.labels, series: H.series, titled: false }), note: SlideNote }),
  z.object({ layout: z.literal('table'), heading: Heading, table: tableInput({ rows: H.rows, columns: H.columns, cell: H.cell, label: H.cell, titled: false }), note: SlideNote }),
  z.object({ layout: z.literal('diagram'), heading: Heading, diagram: diagramInput({ nodes: H.boxes, edges: H.arrows, titled: false }), note: SlideNote }),
  z.object({ layout: z.literal('steps'), heading: Heading, steps: z.array(Words(H.step).min(1)).min(1).max(H.steps) }),
  z.object({ layout: z.literal('checklist'), heading: Heading, items: z.array(Words(H.item).min(1)).min(1).max(H.checklist) }),
])
const capsWords = c => c.slides + ' at most; points and steps ' + c.points + (c.steps !== c.points ? ' and ' + c.steps : '') + ', each up to ' + c.point +
  ' characters; a checklist ' + c.checklist + ' items of ' + c.item + '; a table ' + c.rows + ' rows by ' + c.columns + ' columns, cells up to ' + c.cell +
  '; a chart ' + c.labels + ' labels and ' + c.series + ' series; a diagram ' + c.boxes + ' boxes and ' + c.arrows + ' arrows'

export { artifactTools as tools }
export const order = 135
export const sections = {
  artifacts: { label: 'Tables, charts, diagrams and slide decks in the chat', open: true },
  pictures: { label: 'Making pictures for the Media library', modules: MEDIA_MODULES },
}
export const promptLines = [
  'Tables, charts and diagrams: show_table, show_chart, show_diagram (each in the chat, with a download).',
  'Slide decks and handouts: make_deck (in ' + ASSISTANT_NAME + '\'s own chat only: a deck for a meeting or a one-page handout, in the group\'s colours and logo).',
  'Pictures: make_picture (a picture from the group\'s image maker, into the Media library).',
]
export const promptNotes = [
  'Tables, charts and diagrams: a table of up to five rows and four columns can be a markdown table in your ' +
    'reply; anything larger, or anything the person may want to download, is show_table. A chart (show_chart) for ' +
    'a trend or for which is biggest, a table for exact figures: not both for the same figures, since a chart card ' +
    'can show its figures. A diagram (show_diagram) when they ask for one, or for a process, a flow with decisions ' +
    '(shape diamond), who reports to whom, or how things connect. Each card opens full size and downloads. Use ' +
    'figures you read with your tools or that the person gave you, never made-up ones. Around a card, write a line ' +
    'or two with the one figure or point that answers the question, not the whole card again. A chart: bar to ' +
    'compare things, line or area for a trend over days, weeks or months, pie only for the parts of one whole (six ' +
    'at most), combo for an amount with a rate.',
  'Slide decks and handouts (make_deck): get the figures with your tools first. Put on a slide only figures your ' +
    'tools gave you in this chat or the person gave you, never made-up or estimated ones, and say what period they ' +
    'cover. One idea per slide, with a heading that says the point (\'Soho up 12% on last week\', not \'Sales\'). Short ' +
    'words a phone can show, no paragraphs; a chart or a table rather than a list of numbers. The colours and logo are ' +
    'the group\'s own and added for you: never describe them. To change a deck, call make_deck again with deck set to ' +
    'its title and every slide in the new order: { layout: \'keep\', slide: n } for each that stays as it is, the new or ' +
    'changed ones written out. A sheet to print is kind handout. Afterwards say in a line what it shows and ask if ' +
    'anything should change; don\'t repeat the slides.',
  'Pictures: when someone asks for a picture, photo, illustration or image to be made, call make_picture with ' +
    'instructions written for the image maker: the subject, the setting, the style (a photo, an illustration, a ' +
    'flat icon), the light, the colours and the mood, and any words that must appear in it in quotes. Keep to what ' +
    'they asked for; ask first when you can\'t tell what they want. The card shows your instructions and they can ' +
    'change them before anything is made: each picture costs the group money at the maker. When they attach a ' +
    'picture or name one in the Media library to work from (their logo, a dish, a style), pass it in ' +
    'attached_pictures or media_pictures and say in the instructions what to take from it. After it is made, ' +
    'don\'t repeat its name or where it went (the card under it says so and links to it): ask if it needs anything else.',
]

export const artifactTools = [
  {
    name: 'show_table',
    core: true,
    section: 'artifacts',
    title: 'Show a table',
    description:
      'Shows a table in the chat, with a download as a spreadsheet file (CSV). columns: each one\'s label and format ' +
      '(text, number, money, percent: given as shown, 4.7 for 4.7%, or date: YYYY-MM-DD). rows: lists of cells in the ' +
      'columns\' order, ' + TABLE_MAX_ROWS + ' rows and ' + TABLE_MAX_COLUMNS + ' columns at most; figures as numbers. ' +
      'title: what it is. note: a line under it (where the figures come from, what is left out).',
    input: tableInput({ rows: TABLE_MAX_ROWS, columns: TABLE_MAX_COLUMNS, cell: 400 }),
    readOnly: true,
    async run(ctx, input) {
      const table = checked(() => normaliseTable(input, { currency: null }))
      if (table.columns.some(c => c.format === 'money')) table.currency = await currencyOf(ctx)
      if (!inOwnChat(ctx)) {
        return { shown: OUTSIDE + 'show this table in your answer.', title: table.title, columns: table.columns.map(c => c.label), rows: cellsOf(table), note: table.note }
      }
      return {
        shown: 'A table' + (table.title ? ' "' + table.title + '"' : '') + ' of ' + table.rows.length + (table.rows.length === 1 ? ' row' : ' rows') + ' is on screen, with a download.',
        _card: { table },
      }
    },
    display(out) {
      const t = out?._card?.table
      return t?.columns?.length ? { type: 'table', table: t } : null
    },
  },

  {
    name: 'show_chart',
    core: true,
    section: 'artifacts',
    title: 'Show a chart',
    description:
      'Shows a chart in the chat, with downloads (a picture, and the figures as a spreadsheet file). kind: bar ' +
      '(compare things), line or area (a trend over time), combo (bars with a line: an amount and a rate), pie (the ' +
      'parts of one whole, one series). labels: what each bar or point is (dates as YYYY-MM-DD), ' + CHART_MAX_POINTS +
      ' at most. series: up to ' + CHART_MAX_SERIES + ', each a label, its values in the labels\' order (null for ' +
      'none) and its format (number, money, percent: given as shown, 4.7 for 4.7%). label: what the labels are (Day, ' +
      'Venue). stacked: bars or areas on top of each other. sideways: bars across (long names). line: for combo, ' +
      'which series (from 0) is the line; the last by default. Money and percentages are drawn on scales of their own.',
    input: chartInput({ labels: CHART_MAX_POINTS, series: CHART_MAX_SERIES }),
    readOnly: true,
    async run(ctx, input) {
      const chart = checked(() => normaliseChart(input, { currency: null }))
      if (chart.series.some(s => s.format === 'money')) chart.currency = await currencyOf(ctx)
      if (!inOwnChat(ctx)) {
        const figures = chartTable(chart)
        return { shown: OUTSIDE + 'show these figures in your answer, as a chart if this app draws one, else as a table.', kind: chart.kind, title: chart.title, columns: figures.columns.map(c => c.label), rows: cellsOf(figures), note: chart.note }
      }
      return {
        shown: 'A ' + (chart.kind === 'pie' ? 'pie' : chart.kind) + ' chart' + (chart.title ? ' "' + chart.title + '"' : '') + ' is on screen, with downloads.',
        _card: { chart },
      }
    },
    display(out) {
      const c = out?._card?.chart
      return c?.series?.length ? { type: 'chart', chart: c } : null
    },
  },

  {
    name: 'show_diagram',
    section: 'artifacts',
    title: 'Show a diagram',
    description:
      'Shows a diagram in the chat: boxes joined by arrows, laid out in layers (a flowchart, a process, who reports ' +
      'to whom, how things connect), with downloads as a picture. nodes: up to ' + MAX_NODES + ', each an id (short, ' +
      'used by the arrows), a label (the words in the box), a shape (box, round: a start or an end, diamond: a ' +
      'question, circle) and a tone (plain, blue, green, amber, red, grey: to pick out a step). edges: up to ' + MAX_EDGES +
      ' arrows, from and to an id, with a short label (Yes, No). direction: down (default) or right.',
    input: diagramInput({ nodes: MAX_NODES, edges: MAX_EDGES }),
    readOnly: true,
    async run(ctx, input) {
      const diagram = checked(() => normaliseDiagram(input))
      if (!inOwnChat(ctx)) {
        const label = new Map(diagram.nodes.map(n => [n.id, n.label]))
        return {
          shown: OUTSIDE + 'describe it in your answer as steps, or draw it if this app can.', title: diagram.title,
          boxes: diagram.nodes.map(n => n.label),
          arrows: diagram.edges.map(e => label.get(e.from) + ' -> ' + label.get(e.to) + (e.label ? ' (' + e.label + ')' : '')),
        }
      }
      return {
        shown: 'A diagram' + (diagram.title ? ' "' + diagram.title + '"' : '') + ' of ' + diagram.nodes.length + ' boxes is on screen, with downloads.',
        _card: { diagram },
      }
    },
    display(out) {
      const d = out?._card?.diagram
      return d?.nodes?.length ? { type: 'diagram', diagram: d } : null
    },
  },

  {
    name: 'make_deck',
    section: 'artifacts',
    title: 'Make a slide deck or handout',
    activity: 'Made a slide deck or handout',
    busy: 'Writing the slides...',
    description:
      'Makes a slide deck (slides for a meeting or presentation) or a one-page handout (a briefing or staff sheet to ' +
      'print) in the chat, in the group\'s colours and logo, with full screen and Download .html. title: what it is ' +
      '(each deck in a chat has its own). kind: slides (default) or handout (a change keeps the deck\'s kind unless given). slides: in order, each a layout: title ' +
      '(heading, sub: a line under it; the logo is added), points, figures (up to ' + FIGURES_MAX + ' big numbers: label, ' +
      'value as shown, kept short: 12.4k rather than 12,431.50, note), chart, table, diagram (each as show_chart, ' +
      'show_table and show_diagram take them, with no title or note of their own: the slide\'s heading and note; a ' +
      'diagram on a slide is about 4 boxes deep going down, or 5 side by side going right, to be read), steps ' +
      '(numbered) or checklist (tick boxes). ' +
      'Every heading up to ' + HEADING_MAX + ' characters. Slides: ' + capsWords(S) + '. Handouts (sections): ' +
      capsWords(H) + '. To change a deck made in this chat: deck, its title, and every slide in the new order, ' +
      '{ layout: \'keep\', slide: n } for each that stays as it is; the change is a new version.',
    input: z.object({
      title:  Words(DECK_TITLE_MAX).min(1),
      kind:   z.enum(DECK_KINDS).optional(),
      deck:   Words(DECK_TITLE_MAX).min(1).optional(),
      slides: z.array(slideInput).min(1).max(S.slides),
    }),
    // It changes none of the group's records: the deck is part of the chat,
    // as a message is. Pepper's own chat only: AI apps make their own slides.
    readOnly: true,
    chatOnly: true,
    async run(ctx, input, call) {
      // Money in a deck's new tables and charts is the group's currency
      // (currencyOf() is this file's), looked up only when there is some, as
      // show_table does; a kept slide keeps its own. call: the model's call
      // as written, which the chat's history keeps (the budget counts it).
      const money = (input.slides || []).some(s => s.table?.columns?.some(c => c.format === 'money') || s.chart?.series?.some(x => x.format === 'money'))
      return makeDeck(ctx, input, { currency: money ? await currencyOf(ctx) : 'GBP', call })
    },
    display(out) {
      const d = out?._card?.deck
      if (!d || !/^[0-9a-f-]{36}$/i.test(String(d.id || ''))) return null
      return { type: 'deck', deck: { id: d.id, version: d.version, title: d.title, kind: d.kind, count: d.count } }
    },
  },

  {
    name: 'make_picture',
    section: 'pictures',
    title: 'Make a picture',
    description:
      'Makes a picture with the group\'s image maker (ChatGPT, Gemini or Grok, set up by Macaroonie support) and saves ' +
      'it to the Media library, in the category "' + PICTURES_CATEGORY + '". The person sees a card with the ' +
      'instructions and taps Make it before anything is made. prompt: the instructions for the image maker, ' +
      'detailed (subject, setting, style, light, colours, mood; words to show in quotes). shape: square (default), ' +
      'landscape (wide: a website banner) or portrait (tall: a phone screen, a poster). maker: only when the person ' +
      'names one (openai is ChatGPT, gemini, grok). name: a short name for the file. alt_text: one sentence on what ' +
      'the picture shows, for the website. To work from pictures (a logo to put on it, a dish to show, a style to ' +
      'follow), up to ' + REFERENCES_MAX + ' in all: attached_pictures, the names of pictures attached in this chat (the ' +
      'chat names each attached picture), and media_pictures, the file names of Media library pictures; then say in ' +
      'prompt what to take from each. Only ChatGPT and Gemini work from pictures (Grok draws from words only).',
    input: z.object({
      prompt:   z.string().trim().min(PROMPT_MIN).max(PROMPT_MAX),
      shape:    z.enum(Object.keys(IMAGE_SHAPES)).optional(),
      maker:    z.enum(IMAGE_MAKER_KEYS).optional(),
      name:     z.string().trim().max(120).optional(),
      alt_text: z.string().trim().max(300).optional(),
      attached_pictures: z.array(z.string().trim().min(1).max(200)).max(REFERENCES_MAX).optional(),
      media_pictures:    z.array(z.string().trim().min(1).max(200)).max(REFERENCES_MAX).optional(),
    }),
    // Each picture costs the group money at the maker, and can't be taken back.
    class: 'consequential',
    confirm: true,
    editable: {
      prompt:   { label: 'What to draw', kind: 'note' },
      alt_text: { label: 'What it shows (alt text)', kind: 'text' },
    },
    async describe(ctx, input) {
      await requireMediaManage(ctx)
      const refs = await referencesFor(ctx, input)
      const maker = await makerFor(ctx, input.maker || null, { references: refs.length > 0 })
      return {
        title: 'Make this picture?',
        lines: [
          'To draw: ' + input.prompt,
          ...(refs.length ? ['Working from: ' + referenceWords(refs)] : []),
          'Shape: ' + IMAGE_SHAPES[input.shape || 'square'],
          'Made by: ' + maker.label + ', charged to your group. It takes up to a minute or two.',
          'Saved to: Media library, ' + PICTURES_CATEGORY,
        ],
        confirmLabel: 'Make it',
        // The maker the card named, even if the group's first choice
        // changes while the card waits.
        pin: { maker: maker.provider },
      }
    },
    async run(ctx, input) {
      await requireMediaManage(ctx)
      // The same pictures the card named (found again by name: the card's
      // input keeps the names, never ids).
      const refs = await referencesFor(ctx, input)
      return audited(ctx, 'make_picture', input, async () => {
        const out = await callApi(ctx, 'POST', '/api/ai/images', {
          body: {
            prompt: input.prompt, provider: input.maker || null, shape: input.shape || 'square',
            name: input.name || null, alt_text: input.alt_text || null,
            ...(refs.length ? { references: refs.map(r => (r.kind === 'attached' ? { attachment_id: r.id } : { media_item_id: r.id })) } : {}),
          },
        })
        const maker = IMAGE_MAKERS[out.provider]?.label || out.provider_label
        return {
          message: 'Made with ' + maker + (refs.length ? ', from ' + referenceWords(refs) : '') + ': ' + out.item.filename + ', in the Media library (' + out.category.name + ').',
          file_name: out.item.filename,
          category: out.category.name,
          maker,
          // The chat's picture card (display()); never shown to the model.
          _card: {
            url: out.item.url, item_id: out.item.id, filename: out.item.filename,
            width: out.item.width, height: out.item.height, alt_text: out.item.alt_text || null,
            mimetype: out.item.mimetype, maker, category: out.category.name,
            link: '/media?item=' + out.item.id + '&category=' + out.category.id,
          },
        }
      })
    },
    // The picture under the done card (chat.js actionView()): from the stored result.
    display(out) {
      const c = out?._card
      if (!c?.url || !/^[0-9a-f-]{36}$/i.test(String(c.item_id || ''))) return null
      return { type: 'picture', picture: c }
    },
  },
]
