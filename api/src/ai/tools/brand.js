// src/ai/tools/brand.js
//
// Pepper and the brand (28 Dec 2026): Brand & theme and Website, Look and
// layout from the chat. The owner's choice: these two pages, and not the
// website's own pages, the till, the kiosk or the signage screens (outstanding
// 788 to 790).
//
//   brand_look       the group's brand or one venue's own look: name, tagline,
//                    pictures, colours, fonts, corners, page width and spaces;
//                    what is hard to read; what waits for Publish; the fonts
//                    and ready-made looks to pick from             website, view
//   change_brand     the name, tagline, logo, browser icon and sharing
//                    picture; a picture by its name in the Media library, or
//                    one attached in the chat                      reversible
//   change_look      colours, fonts, sizes, corners, the page's width and
//                    spaces, or a ready-made look to start from    reversible
//   set_own_look     gives a venue a look of its own (a copy of the group's),
//                    or takes it back to the group's               reversible
//
// Everything goes through the pages' own routes as the person (callApi), so
// their gates stay the real ones: Website at Manage, and a login that has
// every venue. The rules (what a colour or space is called, when a colour
// can't be read, what a save writes) are the pages' own, in
// shared/brandLook.js. A theme is saved whole, so changeTheme() keeps
// everything the call doesn't name.

import { z } from 'zod'
import { ToolError, callApi, requireStaffPermission } from '../context.js'
import {
  SeenPin, attachedPictures, audited, capSides, cardStamp, mediaPictures, pictureUrl, sameAsCard, tenantVenueList, venueFor,
} from './util.js'
import { withTenant } from '../../config/db.js'
import {
  BRAND_COLOURS, READY_LOOKS, SPACE_WORDS,
  changeTheme, colourName, colourProblems, fullTheme, lookColumns, lookLines, ownLookCopy, themeParts,
} from '../../../../shared/brandLook.js'
import { BRAND_OVERRIDE_FIELDS, ownLook } from '../../../../shared/siteConfig.js'
import { FONT_OPTIONS } from '../../../../shared/fonts.js'
import { brandFamilies } from '../../../../shared/brandFonts.js'
import { cleanHex, isHexColour } from '../../../../shared/themeKit.js'

const clean = v => String(v ?? '').replace(/\s+/g, ' ').trim()
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const pick = (row, keys) => Object.fromEntries(keys.map(k => [k, row?.[k] ?? null]))
const PICTURES = [
  { key: 'logo', column: 'logo_url', label: 'Logo' },
  { key: 'browser_icon', column: 'favicon_url', label: 'Browser icon' },
  { key: 'sharing_picture', column: 'og_image_url', label: 'Sharing picture' },
]
const LOOK_COLUMNS = ['theme', 'primary_colour', 'font_family']
const PUBLISH_FIRST = 'The website shows it when you publish.'

// ── Whose brand ─────────────────────────────────────────────────

/** Changing it: Website at Manage. A login limited to certain venues has View
 *  at most on what the group shares (venueAccess/modules.js), so it stops here. */
const mayChange = ctx => requireStaffPermission(ctx, 'website', 'manage')

const groupBrand = ctx => callApi(ctx, 'GET', '/api/website/brand-defaults')
const venueRow = (ctx, venue) => callApi(ctx, 'GET', '/api/website/config?venue_id=' + venue.id)

/** The venues with a look of their own, by name. */
async function ownLookVenues(ctx) {
  return (await callApi(ctx, 'GET', '/api/website/configs')).filter(ownLook).map(c => c.venue_name)
}

/**
 * The brand a call is about: { venue, row, own }. No venue, or the only one
 * the group has: the group's (venue null). `own` is false for a venue that
 * uses the group's brand; `row` is then the group's.
 */
async function brandOf(ctx, text) {
  const site = await groupBrand(ctx)
  if (!clean(text)) return { venue: null, row: site, own: false }
  const venue = await venueFor(ctx, text)
  if ((await tenantVenueList(ctx)).length === 1) return { venue: null, row: site, own: false }
  const row = await venueRow(ctx, venue)
  return ownLook(row) ? { venue, row, own: true } : { venue, row: site, own: false }
}

/** The brand to change: a venue without a look of its own has none to change. */
async function brandToChange(ctx, text) {
  await mayChange(ctx)
  const b = await brandOf(ctx, text)
  if (b.venue && !b.own) {
    throw new ToolError(b.venue.name + ' uses the group\'s brand. Change the group\'s (leave the venue out), which every venue without a look of its own shows, or give ' +
      b.venue.name + ' a look of its own first with set_own_look.', 409)
  }
  return b
}

const save = (ctx, venueId, body) =>
  callApi(ctx, 'PATCH', venueId ? '/api/website/config?venue_id=' + venueId : '/api/website/brand-defaults', { body })

/** The card's line on where a change shows. */
async function whereLine(ctx, venue) {
  if (venue) return 'For: ' + venue.name + '\'s own look'
  const own = await ownLookVenues(ctx)
  return 'For: the group\'s brand' + (own.length ? ' (not ' + own.join(', ') + ': a look of their own)' : '')
}

/** Undo of change_brand and change_look: the columns as they were, unless they were changed since. */
async function putBack(ctx, undo) {
  await mayChange(ctx)
  const row = undo.venue_id ? await venueRow(ctx, { id: undo.venue_id }) : await groupBrand(ctx)
  if (undo.venue_id && !ownLook(row)) throw new ToolError(undo.venue + ' went back to the group\'s brand since, so there is nothing to put back.', 409)
  if (!same(pick(row, Object.keys(undo.saved)), undo.saved)) {
    throw new ToolError('It was changed again since, so Undo would throw that change away. Change it on ' + (undo.venue_id ? 'Website, Look and layout.' : 'Brand & theme.'), 409)
  }
  await save(ctx, undo.venue_id, undo.was)
}
const undoOf = (venue, was, row, keys = Object.keys(was)) => ({
  venue_id: venue?.id ?? null, ...(venue ? { venue: venue.name } : {}), was, saved: pick(row, keys),
})

// ── Pictures ────────────────────────────────────────────────────

const PictureIn = z.object({
  attached: z.string().trim().min(1).max(200).optional().describe('The name of a picture attached in this chat'),
  media: z.string().trim().min(1).max(200).optional().describe('The name of a picture in the Media library'),
  remove: z.boolean().optional().describe('true: none any more'),
}).refine(p => [p.attached, p.media, p.remove].filter(Boolean).length === 1, 'Give one of attached, media or remove')

/** The picture an input names: { kind, id, name, url? }, or null for none. */
async function pictureFor(ctx, input) {
  if (input.remove) return null
  const [p] = input.attached ? await attachedPictures(ctx, [input.attached]) : await mediaPictures(ctx, [input.media])
  return p
}
const pictureName = p => (p ? p.name + (p.kind === 'attached' ? ' (attached here)' : '') : 'None')

/** What saved pictures are called in the Media library: { url: name }. */
async function namesOfPictures(ctx, urls) {
  const wanted = urls.filter(Boolean)
  if (!wanted.length) return {}
  const rows = await withTenant(ctx.tenantId, tx => tx`
    SELECT url, filename FROM media_items WHERE tenant_id = ${ctx.tenantId} AND url = ANY(${wanted})`)
  return Object.fromEntries(rows.map(r => [r.url, r.filename]))
}
const savedPicture = (url, names) => (url ? names[url] || 'The one there now' : 'None')

// ── change_brand ────────────────────────────────────────────────

/** { venue, changes: [{ label, before, after }], body, pictures } of a change_brand call. */
async function brandPlan(ctx, input) {
  const { venue, row } = await brandToChange(ctx, input.venue)
  const names = await callApi(ctx, 'GET', '/api/website/names' + (venue ? '?venue_id=' + venue.id : ''))
  const changes = [], body = {}, pictures = {}
  if (input.name !== undefined) {
    const column = venue ? 'site_name' : 'brand_name'
    const next = clean(input.name) || null
    const without = venue ? names.brand.name : names.account
    const words = v => clean(v) || 'None of its own: ' + without + ' is used'
    if (next !== (clean(row[column]) || null)) {
      body[column] = next
      changes.push({ label: venue ? 'Name on its pages' : 'Brand name', before: words(row[column]), after: words(next) })
    }
  }
  const empty = venue ? 'The group\'s' : 'None'
  if (input.tagline !== undefined) {
    const next = clean(input.tagline) || null
    if (next !== (clean(row.tagline) || null)) {
      body.tagline = next
      changes.push({ label: 'Tagline', before: clean(row.tagline) || empty, after: next || empty })
    }
  }
  const asked = PICTURES.filter(p => input[p.key])
  const saved = await namesOfPictures(ctx, asked.map(p => row[p.column]))
  for (const p of asked) {
    const next = await pictureFor(ctx, input[p.key])
    if (next ? next.url === row[p.column] : !row[p.column]) continue
    pictures[p.column] = next
    changes.push({ label: p.label, before: savedPicture(row[p.column], saved), after: next ? pictureName(next) : empty })
  }
  if (!changes.length) {
    const given = ['name', 'tagline', ...PICTURES.map(p => p.key)].some(k => input[k] !== undefined)
    throw new ToolError(given ? 'That is how it is already: nothing to change.' : 'Say what to change: the name, tagline, logo, browser icon or sharing picture.', 422)
  }
  return { venue, row, changes, body, pictures, seen: cardStamp([venue?.id ?? null, changes, Object.values(pictures).map(p => p?.id ?? null)]) }
}

const sides = changes => capSides(changes.map(c => c.label + ': ' + c.before), changes.map(c => c.label + ': ' + c.after))

/** When guests see a change to the name and pictures. */
function brandShows(body, pictures) {
  const name = 'brand_name' in body || 'site_name' in body
  const rest = 'tagline' in body || Object.keys(pictures).length > 0
  return [
    name && 'Guests see the new name straight away.',
    rest && (name ? 'The website shows the rest when you publish.' : PUBLISH_FIRST),
    'logo_url' in pictures && 'Guest emails use the logo straight away.',
  ].filter(Boolean).join(' ')
}

// ── change_look ─────────────────────────────────────────────────

const Hex = z.string().trim().refine(isHexColour, 'a colour is written #rrggbb').transform(v => cleanHex(v))
const SPACES = SPACE_WORDS.slice(1)
const Space = z.enum(SPACES)
const SAME_SIZE = 'The same size'
const step = word => SPACES.indexOf(word) + 1
const Font = z.string().trim().min(1).max(60)
const Size = z.number().min(0).max(200)
const Unit = z.enum(['px', '%'])

/** The group's own fonts, uploaded on Brand & theme. */
const ownFonts = async ctx => brandFamilies(await callApi(ctx, 'GET', '/api/website/fonts'))

/** The input's fonts by the theme's own keys, each one the pages can draw. */
async function fontsFor(ctx, input) {
  const asked = { heading_font: input.heading_font, body_font: input.text_font, script_font: input.accent_font }
  const given = Object.entries(asked).filter(([, v]) => v !== undefined)
  if (!given.length) return {}
  const own = await ownFonts(ctx)
  return Object.fromEntries(given.map(([key, v]) => {
    const font = [...own, ...FONT_OPTIONS].find(f => f.toLowerCase() === v.toLowerCase())
    if (!font) {
      throw new ToolError('"' + v + '" isn\'t a font you can use. Pick from: ' + [...own, ...FONT_OPTIONS].join(', ') +
        '. A font of your own can be added on Brand & theme, Your own fonts.', 422)
    }
    return [key, font]
  }))
}

/** { venue, row, theme, changes, warnings, picture } of a change_look call; `picture` still to be saved. */
async function lookPlan(ctx, input) {
  const { venue, row } = await brandToChange(ctx, input.venue)
  const picture = input.page_picture ? await pictureFor(ctx, input.page_picture) : undefined
  const given = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))
  const { theme, changes } = changeTheme(row.theme, {
    from: input.start_from,
    colors: given({
      ...input.colours,
      // A picture attached here has no address until it is saved.
      background_image: picture === undefined ? undefined : picture && (picture.url || 'attached:' + picture.id),
    }),
    typography: given({ ...await fontsFor(ctx, input), base_size_px: input.text_size_px, heading_scale: input.heading_size }),
    corners: input.corners,
    spacing: given({
      container_max_px: input.page_width_px,
      boxed_step: input.side_space && step(input.side_space),
      boxed_step_mobile: input.side_space_phone && (input.side_space_phone === SAME_SIZE ? null : step(input.side_space_phone)),
      section_y_px: input.section_space_px, section_y_mobile_px: input.section_space_phone_px,
    }),
    steps: Object.fromEntries((input.space_sizes || []).map(s => [step(s.size), given({
      value: s.value, unit: s.unit, mobile_value: s.phone_value, mobile_unit: s.phone_value === undefined ? undefined : s.phone_unit || s.unit,
    })])),
  })
  if (!changes.length) {
    throw new ToolError(Object.keys(input).some(k => k !== 'venue' && k !== 'seen' && input[k] !== undefined)
      ? 'That is how it looks already: nothing to change.' : 'Say what to change: colours, fonts, sizes, corners, or the page\'s width and spaces.', 422)
  }
  const recoloured = changes.some(c => c.key.startsWith('colors.'))
  const problems = recoloured ? colourProblems(fullTheme(theme).colors) : {}
  return {
    venue, row, theme, changes, picture,
    seen: cardStamp([venue?.id ?? null, changes, picture?.id ?? null]),
    warnings: Object.entries(problems).map(([k, text]) => colourName(k) + ': ' + text),
    emails: changes.some(c => /^colors\.(?!background_image)|_font$/.test(c.key)),
  }
}

// ── set_own_look ────────────────────────────────────────────────

async function ownLookPlan(ctx, input) {
  await mayChange(ctx)
  const venue = await venueFor(ctx, input.venue)
  if ((await tenantVenueList(ctx)).length < 2) throw new ToolError('Your group has one venue, so it has one look: the group\'s brand. Change that with change_brand or change_look.', 422)
  const row = await venueRow(ctx, venue)
  if (ownLook(row) === input.own_look) {
    throw new ToolError(venue.name + (input.own_look ? ' has a look of its own already: change it with change_brand or change_look.' : ' uses the group\'s brand already.'), 409)
  }
  return { venue, row }
}

export const brandTools = [
  {
    name: 'brand_look',
    activity: 'Looked at the brand',
    title: 'Brand, theme and layout',
    description:
      'The group\'s brand, or one venue\'s own look: its name, tagline, logo and other pictures, the seven brand colours with ' +
      'their codes, fonts, text and heading size, corners, how wide the website\'s pages are and the spaces at their sides and ' +
      'between sections. It also says which colours are hard to read, which venues have a look of their own, what waits for ' +
      'Publish, and the fonts and ready-made looks to pick from. Read this before change_brand, change_look or set_own_look, ' +
      'or to answer what the brand, theme or layout is now.',
    input: z.object({ venue: z.string().trim().max(120).optional().describe('One venue\'s look. Leave out for the group\'s brand.') }),
    readOnly: true,
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'website', 'view')
      const { venue, row, own } = await brandOf(ctx, input.venue)
      const [names, fonts, ownVenues, status, pictures] = await Promise.all([
        callApi(ctx, 'GET', '/api/website/names' + (venue ? '?venue_id=' + venue.id : '')),
        ownFonts(ctx), ownLookVenues(ctx),
        callApi(ctx, 'GET', '/api/website/tenant-site/publish-status'),
        namesOfPictures(ctx, PICTURES.map(p => row[p.column])),
      ])
      const problems = colourProblems(fullTheme(row.theme).colors)
      return {
        whose: !venue ? 'The group\'s brand' : own ? venue.name + '\'s own look' : 'The group\'s brand: ' + venue.name + ' has no look of its own',
        name: names.website.name,
        tagline: clean(row.tagline) || null,
        ...Object.fromEntries(PICTURES.map(p => [p.key, savedPicture(row[p.column], pictures)])),
        look: Object.fromEntries(lookLines(row.theme).map(l => [l.label, l.value])),
        ...(Object.keys(problems).length ? { hard_to_read: Object.entries(problems).map(([k, text]) => colourName(k) + ': ' + text) } : {}),
        venues_with_their_own_look: ownVenues,
        on_the_website: !status.exists || status.never_published ? 'The website has never been published.'
          : status.in_sync ? 'The website shows everything as it is saved.'
            : 'Waiting for Publish: ' + status.changes.slice(0, 12).map(c => c.label).join(', ') + (status.changes.length > 12 ? ' and ' + (status.changes.length - 12) + ' more' : '') + '.',
        fonts_to_pick_from: { ...(fonts.length ? { the_groups_own: fonts } : {}), listed: FONT_OPTIONS },
        ready_made_looks: READY_LOOKS.map(l => ({ start_from: l.key, name: l.label, about: l.description })),
      }
    },
  },

  {
    name: 'change_brand',
    class: 'reversible',
    title: 'Change the brand\'s name and pictures',
    description:
      'Changes who the brand is, as on Brand & theme: its name, the tagline under it, the logo, the small icon in the ' +
      'browser\'s tab and the picture shown when a page is shared. For the group, or for one venue that has a look of its own ' +
      '(its name is then the one on its own pages). A picture is one attached in this chat (saved to the Media library too) or ' +
      'one in the Media library, by name; to draw a new one, use make_picture first. Colours and fonts are change_look.',
    preconditions: ['Website at Manage, with a login that has every venue.'],
    input: z.object({
      venue: z.string().trim().max(120).optional().describe('One venue\'s own look. Leave out for the group\'s brand.'),
      name: z.string().trim().max(200).optional().describe('The name guests see. Empty: none of its own'),
      tagline: z.string().trim().max(300).optional().describe('A short line under the name in the website\'s header. Empty: none'),
      logo: PictureIn.optional(),
      browser_icon: PictureIn.optional().describe('A small square picture, 48 by 48 pixels or more'),
      sharing_picture: PictureIn.optional(),
      seen: SeenPin,
    }),
    confirm: true,
    async inverse(ctx, undo) {
      await putBack(ctx, undo)
      return { message: 'The brand is back as it was.' }
    },
    async describe(ctx, input) {
      const { venue, changes, body, pictures, seen } = await brandPlan(ctx, input)
      return {
        title: venue ? 'Change ' + venue.name + '\'s own brand?' : 'Change the brand?',
        lines: [await whereLine(ctx, venue), brandShows(body, pictures)],
        ...sides(changes),
        confirmLabel: 'Change it',
        pin: { seen },
      }
    },
    async run(ctx, input) {
      const { venue, row, changes, body, pictures, seen } = await brandPlan(ctx, input)
      sameAsCard(input, seen, 'The brand')
      return audited(ctx, 'change_brand', input, async () => {
        for (const [column, p] of Object.entries(pictures)) body[column] = p ? await pictureUrl(ctx, p) : null
        const saved = await save(ctx, venue?.id, body)
        return {
          brand: venue ? venue.name + '\'s own look' : 'The group\'s brand',
          changed: changes.map(c => c.label),
          message: 'Saved. ' + brandShows(body, pictures),
          _undo: undoOf(venue, pick(row, Object.keys(body)), saved),
        }
      })
    },
  },

  {
    name: 'change_look',
    class: 'reversible',
    title: 'Change the theme and layout',
    description:
      'Changes how the brand looks, as on Brand & theme and on Website, Look and layout: the seven brand colours, the fonts, ' +
      'text and heading size, corners, a picture behind the page, how wide pages are and the spaces at their sides and between ' +
      'sections. For the group, or for one venue that has a look of its own. Give only what changes: the rest stays. ' +
      'start_from fills in a ready-made look\'s colours and fonts first (or the standard look), and anything else given goes ' +
      'on top. To match a logo or photo attached in the chat, look at it and pick the colours yourself. The card warns about ' +
      'colours that are hard to read: put those right before offering it. It doesn\'t change kiosk, signage screen or printed ' +
      'menu designs, or one page or block of the website.',
    preconditions: ['Website at Manage, with a login that has every venue.'],
    input: z.object({
      venue: z.string().trim().max(120).optional().describe('One venue\'s own look. Leave out for the group\'s brand.'),
      start_from: z.enum(['standard', ...READY_LOOKS.map(l => l.key)]).optional(),
      colours: z.object(Object.fromEntries(BRAND_COLOURS.map(c => [c.key, Hex.optional().describe(c.label + ': ' + c.hint)]))).strict().optional()
        .describe('Codes like #630812. White words go on the main colour, so keep it dark enough'),
      page_picture: PictureIn.optional().describe('A picture behind the page'),
      heading_font: Font.optional(),
      text_font: Font.optional(),
      accent_font: Font.optional().describe('For handwritten touches'),
      text_size_px: z.number().int().min(12).max(22).optional().describe('16 is standard'),
      heading_size: z.number().min(1).max(1.8).optional().describe('How much bigger each heading is: 1.1 close to the text, 1.25 standard, 1.5 large'),
      corners: z.enum(['square', 'soft', 'round']).optional().describe('Cards, pictures and buttons'),
      page_width_px: z.number().int().min(640).max(1600).optional().describe('The widest a page gets; 1100 is standard'),
      side_space: Space.optional().describe('Space at the sides of a page'),
      side_space_phone: z.enum([SAME_SIZE, ...SPACES]).optional().describe('The same on a phone held upright'),
      section_space_px: z.number().int().min(16).max(200).optional().describe('Space above and below each section; 72 is standard'),
      section_space_phone_px: z.number().int().min(12).max(160).optional().describe('The same on a phone; 48 is standard'),
      space_sizes: z.array(z.object({
        size: Space, value: Size, unit: Unit.default('px'),
        phone_value: Size.optional(), phone_unit: Unit.optional(),
      })).min(1).max(5).optional().describe('What one of the five side spaces measures, for every block that uses it. Only when asked for by name'),
      seen: SeenPin,
    }),
    confirm: true,
    async inverse(ctx, undo) {
      await putBack(ctx, undo)
      return { message: 'The look is back as it was.' }
    },
    async describe(ctx, input) {
      const { venue, changes, warnings, emails, seen } = await lookPlan(ctx, input)
      const from = input.start_from === 'standard' ? 'the standard look' : READY_LOOKS.find(l => l.key === input.start_from)?.label
      return {
        title: venue ? 'Change ' + venue.name + '\'s look?' : 'Change the brand\'s look?',
        lines: [
          await whereLine(ctx, venue),
          ...(from ? ['Starting from: ' + from] : []),
          PUBLISH_FIRST + (emails ? ' Guest emails use new colours and fonts straight away.' : ''),
        ],
        ...sides(changes),
        ...(warnings.length ? { warningTitle: 'Hard to read', warnings } : {}),
        confirmLabel: 'Change it',
        pin: { seen },
      }
    },
    async run(ctx, input) {
      const { venue, row, theme, changes, warnings, picture, seen } = await lookPlan(ctx, input)
      sameAsCard(input, seen, 'The look')
      return audited(ctx, 'change_look', input, async () => {
        if (picture) theme.colors.background_image = await pictureUrl(ctx, picture)
        const saved = await save(ctx, venue?.id, lookColumns(theme))
        return {
          brand: venue ? venue.name + '\'s own look' : 'The group\'s brand',
          changed: changes.map(c => c.label),
          ...(warnings.length ? { hard_to_read: warnings } : {}),
          message: 'Saved. ' + PUBLISH_FIRST,
          _undo: undoOf(venue, { ...pick(row, LOOK_COLUMNS), theme: themeParts(row.theme) }, saved),
        }
      })
    },
  },

  {
    name: 'set_own_look',
    class: 'reversible',
    title: 'Give a venue its own look',
    description:
      'Gives one venue a look of its own on the website (own_look true), starting as a copy of the group\'s brand, to change ' +
      'then with change_brand and change_look; or takes it back to the group\'s brand (own_look false). Only for a group with ' +
      'more than one venue.',
    preconditions: ['Website at Manage, with a login that has every venue.'],
    input: z.object({
      venue: z.string().trim().min(1).max(120).describe('Venue name or venue_id'),
      own_look: z.boolean(),
    }),
    confirm: true,
    // Undo of giving one puts back what an earlier look of its own left there.
    async inverse(ctx, undo) {
      await mayChange(ctx)
      const row = await venueRow(ctx, { id: undo.venue_id })
      if (!same(pick(row, Object.keys(undo.saved)), undo.saved)) {
        throw new ToolError(undo.venue + '\'s look was changed again since, so Undo would throw that change away. Change it on Website, Look and layout.', 409)
      }
      await save(ctx, undo.venue_id, undo.was)
      return { message: undo.was.use_brand_override ? undo.venue + ' has its own look again.' : undo.venue + ' uses the group\'s brand again.' }
    },
    async describe(ctx, input) {
      const { venue, row } = await ownLookPlan(ctx, input)
      return {
        title: input.own_look ? 'Give ' + venue.name + ' a look of its own?' : 'Take ' + venue.name + ' back to the group\'s brand?',
        lines: input.own_look
          ? ['It starts as a copy of the group\'s brand, so nothing looks different yet.', 'After that, changes to the group\'s brand don\'t reach ' + venue.name + '.']
          : [venue.name + '\'s own logo, colours, fonts and layout stop being used.', PUBLISH_FIRST,
            ...(clean(row.site_name) ? ['Its own name, ' + clean(row.site_name) + ', goes from its pages straight away.'] : [])],
        confirmLabel: input.own_look ? 'Give it its own look' : 'Use the group\'s brand',
      }
    },
    async run(ctx, input) {
      const { venue, row } = await ownLookPlan(ctx, input)
      return audited(ctx, 'set_own_look', input, async () => {
        const body = input.own_look ? ownLookCopy(await groupBrand(ctx)) : { use_brand_override: false }
        if (input.own_look && !row.id) await callApi(ctx, 'POST', '/api/website/config', { body: { venue_id: venue.id } })
        const saved = await save(ctx, venue.id, body)
        // What a look of its own from before left there goes back with Undo.
        const was = { use_brand_override: !input.own_look, ...(input.own_look && row.id ? { ...pick(row, BRAND_OVERRIDE_FIELDS), theme: themeParts(row.theme) } : {}) }
        return {
          venue: venue.name,
          own_look: input.own_look,
          message: input.own_look ? venue.name + ' has a look of its own now, the same as the group\'s until you change it.' : venue.name + ' uses the group\'s brand. ' + PUBLISH_FIRST,
          _undo: undoOf(venue, was, saved, ['use_brand_override', ...BRAND_OVERRIDE_FIELDS]),
        }
      })
    },
  },
]

export { brandTools as tools }
export const order = 122
export const sections = {
  brand: { label: 'Brand & theme, and the website\'s look and layout: name, logo, colours, fonts, corners, page width and spaces', modules: ['website'] },
}
export const promptLines = [
  'Brand, theme and layout: brand_look (the name, logo, colours, fonts, corners, page width and spaces as they are now, and ' +
    'what is hard to read), change_brand (name, tagline, logo, browser icon, sharing picture), change_look (colours, fonts, ' +
    'sizes, corners, width and spaces, or a ready-made look), set_own_look (a venue\'s own look, or back to the group\'s).',
]
export const promptNotes = [
  'Brand and theme: read brand_look first, and say a colour by its name with its code. Put one whole change on one card, not a ' +
    'card for each colour. When the person asks for a feeling ("warmer", "more modern"), offer a complete set of colours and ' +
    'fonts and say why in a line. The website shows a new look only once it is published: after the card is confirmed, offer ' +
    'publish_website, and never publish without being asked.',
]
