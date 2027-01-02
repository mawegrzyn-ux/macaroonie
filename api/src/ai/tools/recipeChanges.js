// src/ai/tools/recipeChanges.js
//
// A recipe changed by chat (1 Jan 2027, no migration). Reading, drafting and
// linking recipes are tools/recipes.js.
//
//   change_recipe     what goes in (add, change the amount, take out), what it
//                     makes, its name, category, method and how long it keeps;
//                     the cost before and after for people with Costing view;
//                     Undo                                         reversible
//   set_recipe_live   a draft checked by the person and set live, or a recipe
//                     put back to draft: one at a time, the whole recipe on the
//                     card; never from a connected AI app         consequential
//                                                          recipes, manage
//
// A recipe is saved whole (PUT /api/recipes/:recipeId, RecipeSave is strict:
// rule 13), so bodyOf() sends back every field it was read with and only what
// was asked for changes. A card is held to the recipe as it was read (stamp()):
// changed by someone since, neither Confirm nor Undo writes over it. The route
// checks nesting, units and what is kept as stock, and opens the allergen
// checks of the dishes that use it again.

import { z } from 'zod'
import { callApi, requireStaffPermission, ToolError } from '../context.js'
import { SeenPin, audited, capSides, cardStamp, pickByName, plural } from './util.js'
import { findThing, namedExactly, kindText, makesText, perText, unitText } from './recipes.js'
import { COVERAGE, YIELD_UNITS, inRecipeUnit, needsCheck, toBase } from '../../../../shared/costing.js'
import { fmtNum } from '../../../../shared/procurement.js'
import { normName } from '../../../../shared/itemMatch.js'

export const order = 85.5
export const sections = {}
export const promptLines = [
  'Changing a recipe: change_recipe (put 40 g of cheddar in instead of 30, take the gherkin out, it makes 12 portions, a new method; the ' +
    'cost before and after), set_recipe_live (a draft the person has checked goes live, one at a time, or back to draft). ' +
    'set_recipe_live runs only in Pepper\'s own chat in Macaroonie. Only the person can say a draft is checked: never offer it as done.',
]

const FIELDS = ['name', 'kind', 'category', 'code', 'status', 'yield_qty', 'yield_unit', 'portions', 'loss_pct', 'method', 'photo_url', 'shelf_life_hours', 'variant_of', 'notes', 'is_active']
/** A recipe as GET has it, as PUT takes it: every field. */
const bodyOf = r => ({
  ...Object.fromEntries(FIELDS.map(k => [k, r[k] ?? null])), loss_pct: Number(r.loss_pct || 0), is_active: r.is_active !== false,
  lines: r.lines.map(l => ({ item_id: l.item_id ?? null, sub_recipe_id: l.sub_recipe_id ?? null, qty: Number(l.qty), unit: l.unit, yield_pct: l.yield_pct ?? null, note: l.note ?? null })),
})
const stamp = body => cardStamp(body)
const lineName = l => l.name || (l.item_id ? 'an item that is gone' : 'a recipe that is gone')
const lineText = l => unitText(l.qty, l.unit) + ' ' + lineName(l) + (l.yield_pct != null ? ', ' + fmtNum(l.yield_pct) + '% usable' : '') + (l.note ? ', ' + l.note : '')
const CHANGED = 'The recipe was changed since. Look at it again first.'

/** The recipe named, in full. */
async function recipeFor(ctx, name) {
  const all = await callApi(ctx, 'GET', '/api/recipes?active=all')
  const pick = pickByName(all.recipes, name, r => r.name, 'recipe', 'No recipes yet: they are made on the Recipes page (/recipes).')
  return callApi(ctx, 'GET', '/api/recipes/' + pick.id)
}

const Ingredient = z.object({
  do: z.enum(['add', 'change', 'take_out']),
  ingredient: z.string().trim().min(1).max(200).describe('add: the inventory item or prep recipe, by name. change, take_out: the one in the recipe'),
  qty: z.number().positive().max(10000000).optional().describe('add: needed. change: the new amount, when it changes'),
  unit: z.string().trim().min(1).max(30).optional().describe('g, kg, ml, l, each, or the item\'s own unit (slice, tbsp). change: left out, as it is'),
  usable_pct: z.number().min(1).max(100).nullable().optional().describe('How much of it is used after trimming, in %; null: as the item says'),
  note: z.string().trim().max(500).nullable().optional(),
  is: z.enum(['item', 'prep recipe']).optional().describe('add: only when an inventory item and a prep recipe share the name'),
})
const ChangeInput = z.object({
  recipe: z.string().trim().min(1).max(200).describe('The recipe\'s name'),
  // As many as a card shows in full, with the other fields and the cost (20 lines).
  ingredients: z.array(Ingredient).min(1).max(12).optional().describe('12 at most in one go: more go on a second card'),
  portions: z.number().positive().max(1000).optional().describe('A dish: how many portions it makes'),
  makes_qty: z.number().positive().max(100000).optional().describe('A prep recipe: how much it makes'),
  makes_unit: z.string().trim().max(30).optional().describe('A prep recipe: g, kg, ml, cl, l, each or portion'),
  loss_pct: z.number().min(0).max(99).optional().describe('A prep recipe: what cooking loses, in %'),
  name: z.string().trim().min(1).max(200).optional().describe('A new name'),
  category: z.string().trim().max(100).nullable().optional(),
  keeps_hours: z.number().int().min(1).max(8760).nullable().optional().describe('How long it keeps once made, in hours'),
  method: z.string().trim().max(20000).nullable().optional().describe('The whole method: it replaces what is written'),
  seen: SeenPin,
})

const num = n => n.toLocaleString('en-GB')
/** A method before and after, as a card shows them: from a little before the first word that differs, with how long each is. */
function methodSides(a, b) {
  const [x, y] = [a, b].map(m => (m || '').replace(/\s+/g, ' ').trim())
  let at = 0
  while (at < x.length && x[at] === y[at]) at++
  const from = at > 60 ? x.lastIndexOf(' ', at - 50) + 1 : 0
  const side = m => 'Method' + (m.length > 160 ? ' (' + num(m.length) + ' characters)' : '') + ': ' + (m ? (from ? '...' : '') + m.slice(from, from + 160) + (m.length > from + 160 ? '...' : '') : 'none')
  return x === y ? ['Method: as it is', 'Method: the same words, set out another way'] : [side(x), side(y)]
}

const thingOf = l => l.item_id ?? l.sub_recipe_id
/**
 * The line an ingredient named means. By the item's name first; one item can be in a recipe twice
 * (salt in the brine and in the sauce), and then only its amount or note says which. Never a longer
 * name instead: "Salt" in twice is not the salted butter.
 */
function lineNamed(left, text, r) {
  const want = text.trim().toLowerCase(), said = l => lineText(l).toLowerCase(), name = l => lineName(l).toLowerCase()
  const exact = left.find(l => said(l) === want)
  if (exact) return exact
  const byText = left.filter(l => want.length > name(l).length && said(l).includes(want))
  if (byText.length === 1) return byText[0]
  const one = pickByName(left.filter((l, i) => left.findIndex(x => thingOf(x) === thingOf(l)) === i), text, lineName, 'ingredient of ' + r.name, r.name + ' has no ingredients.')
  const same = left.filter(l => thingOf(l) === thingOf(one)), ways = [...new Set(same.map(lineText))]
  if (ways.length > 1) throw new ToolError(lineName(one) + ' is in ' + r.name + ' ' + (same.length === 2 ? 'twice' : same.length + ' times') + ': ' + ways.join('; ') + '. Which one? Name it with its amount or its note.', 409)
  return one
}
/** What goes in, by its name or its code; kind: only an item or only a prep recipe. Two that fit are asked about. */
function thingNamed(text, is, pickers) {
  const of = is ? { items: is === 'item' ? pickers.items : [], recipes: is === 'item' ? [] : pickers.recipes } : pickers
  const fit = namedExactly(text, of)
  if (fit.length === 1) return fit[0]
  const coded = [...(of.items || []).map(t => ({ kind: 'item', thing: t })), ...(of.recipes || []).map(t => ({ kind: 'recipe', thing: t }))]
    .filter(x => x.thing.is_active !== false && x.thing.code && [x.thing.code, x.thing.name + ' ' + x.thing.code].some(n => normName(n) === normName(text)))
  if (coded.length === 1) return coded[0]
  if (fit.length > 1) throw new ToolError('There is more than one ' + text + ': ' + fit.map(x => (x.kind === 'item' ? 'an inventory item' : 'a prep recipe') + (x.thing.code ? ' (' + x.thing.code + ')' : '')).join(' and ') + '. Which one?', 409)
  const hit = findThing(text, of)
  if (!hit) throw new ToolError('There is no ' + (is || 'item or prep recipe') + ' called ' + text + '. Add it on ' + (is === 'prep recipe' ? 'Recipes' : 'Items and prices') + ' first, or use the name it has there.', 404)
  return hit
}

/** What a change comes to: { r, was, body, before, after, warnings }, or why not. */
async function changePlan(ctx, input) {
  const r = await recipeFor(ctx, input.recipe)
  const was = bodyOf(r), body = structuredClone(was), before = [], after = [], warnings = []
  if (input.seen && stamp(was) !== input.seen) throw new ToolError(CHANGED, 409)
  const say = (b, a) => { before.push(b); after.push(a) }
  const lines = r.lines.map((l, i) => ({ ...l, at: i }))   // by their place, so two changes to one recipe find the same lines
  const gone = new Set()
  const pickers = input.ingredients?.some(c => c.do !== 'take_out') ? await callApi(ctx, 'GET', '/api/recipes/pickers') : null
  const unitProblem = (qty, unit, hit) => (hit.kind === 'item' ? toBase(qty, unit, hit.thing).problem : inRecipeUnit(qty, unit, { kind: 'prep', ...hit.thing }).problem)
  const cleanUnit = u => (/^each$/i.test(u) ? 'each' : u)
  for (const c of input.ingredients || []) {
    if (c.do === 'add') {
      if (!c.qty) throw new ToolError('How much ' + c.ingredient + ' goes in?', 422)
      const hit = thingNamed(c.ingredient, c.is, pickers)
      const key = hit.kind === 'item' ? 'item_id' : 'sub_recipe_id'
      if (body.lines.some((l, i) => l[key] === hit.thing.id && !gone.has(i))) throw new ToolError(hit.thing.name + ' is in the recipe already: change its amount instead.', 422)
      const line = { item_id: null, sub_recipe_id: null, [key]: hit.thing.id, qty: c.qty, unit: cleanUnit(c.unit || 'each'), yield_pct: c.usable_pct ?? null, note: c.note || null }
      const problem = unitProblem(line.qty, line.unit, hit)
      if (problem) warnings.push(problem + ' (the line shows as a gap until it has one)')
      body.lines.push(line)
      say('no ' + hit.thing.name, lineText({ ...line, name: hit.thing.name }) + (hit.kind === 'recipe' ? ' (prep recipe)' : ''))
      continue
    }
    const left = lines.filter(x => !gone.has(x.at)), l = lineNamed(left, c.ingredient, r)
    if (c.do === 'take_out') {
      gone.add(l.at)
      // The same thing in another line stays in the recipe, and is said to.
      const stay = left.filter(x => x !== l && thingOf(x) === thingOf(l)).map(lineText)
      say(lineText(l), stay.length ? lineText(l) + ' taken out; still in it: ' + stay.join('; ') : lineName(l) + ' taken out')
      continue
    }
    const now = body.lines[l.at], next = { ...now, ...(c.qty ? { qty: c.qty } : {}), ...(c.unit ? { unit: cleanUnit(c.unit) } : {}), ...(c.usable_pct !== undefined ? { yield_pct: c.usable_pct } : {}), ...(c.note !== undefined ? { note: c.note || null } : {}) }
    if (stamp(now) === stamp(next)) continue
    const thing = l.item_id ? (pickers.items || []).find(i => i.id === l.item_id) : (pickers.recipes || []).find(x => x.id === l.sub_recipe_id)
    const problem = thing && (c.qty || c.unit) ? unitProblem(next.qty, next.unit, { kind: l.item_id ? 'item' : 'recipe', thing }) : null
    if (problem) warnings.push(problem + ' (the line shows as a gap until it has one)')
    body.lines[l.at] = next
    say(lineText(l), lineText({ ...next, name: lineName(l) }))
    Object.assign(l, next)
  }
  body.lines = body.lines.filter((_, i) => !gone.has(i))
  const set = (key, label, value, text = v => v ?? 'none') => {
    if (value === undefined || (value ?? null) === (was[key] ?? null)) return
    body[key] = value ?? null
    say(label + ': ' + text(was[key]), label + ': ' + text(value ?? null))
  }
  if (r.kind === 'prep' && input.portions) throw new ToolError(r.name + ' is a prep recipe: say how much it makes and in what unit, not portions.', 422)
  if (r.kind === 'dish' && (input.makes_qty || input.makes_unit)) throw new ToolError(r.name + ' is a dish: say how many portions it makes.', 422)
  if (input.portions && input.portions !== Number(was.portions || 1)) { body.portions = input.portions; say('Makes ' + makesText(r), 'Makes ' + plural(input.portions, 'portion')) }
  if (input.makes_qty || input.makes_unit) {
    const next = { yield_qty: input.makes_qty ?? was.yield_qty, yield_unit: (input.makes_unit ?? was.yield_unit)?.toLowerCase() ?? null }
    if (!next.yield_qty || !next.yield_unit) throw new ToolError('Say how much it makes and in what unit.', 422)
    if (!YIELD_UNITS.includes(next.yield_unit)) throw new ToolError('A prep recipe is made in ' + YIELD_UNITS.join(', ') + '.', 422)
    if (next.yield_qty !== Number(was.yield_qty) || next.yield_unit !== was.yield_unit) { Object.assign(body, next); say('Makes ' + (was.yield_qty ? unitText(was.yield_qty, was.yield_unit) : 'not set'), 'Makes ' + unitText(next.yield_qty, next.yield_unit)) }
  }
  if (r.kind === 'dish' && input.loss_pct) throw new ToolError(r.name + ' is a dish, and only a prep recipe has a cooking loss. For an ingredient that loses some, say how much of it is usable.', 422)
  set('loss_pct', 'Lost in cooking', input.loss_pct, v => fmtNum(v || 0) + '%')
  set('name', 'Name', input.name)
  set('category', 'Category', input.category === undefined ? undefined : input.category || null)
  set('shelf_life_hours', 'Keeps for', input.keeps_hours, v => (v ? plural(v, 'hour') : 'not set'))
  if (input.method !== undefined && (input.method || null) !== (was.method || null)) {
    body.method = input.method || null
    say(...methodSides(was.method, body.method))
    const had = was.method?.length || 0, has = body.method?.length || 0
    if (had > 400 && has < had * 0.8) warnings.push('The new method is much shorter: ' + num(has) + ' characters where there were ' + num(had) + '. What it leaves out is gone, so check it.')
  }
  if (!before.length) throw new ToolError('That is how ' + r.name + ' is already, so there is nothing to change.', 422)
  return { r, was, body, before, after, warnings }
}

/** The cost per portion (or unit) before and after, for someone who sees costs; what stops the save, when something does. */
async function costsOf(ctx, { r, was, body }) {
  const [a, b] = await Promise.all([was, body].map(x => callApi(ctx, 'POST', '/api/recipes/preview', { body: { ...x, id: r.id } })))
  if (b.nesting) throw new ToolError(b.nesting.message, 422)
  if (!b.costs_shown) return null
  const say = x => (perText(x) || 'no cost yet') + (x.coverage === 'full' ? '' : ' (' + COVERAGE[x.coverage].toLowerCase() + ')')
  return say(a) === say(b) ? null : ['Cost: ' + say(a), 'Cost: ' + say(b)]
}

export const tools = [
  {
    name: 'change_recipe',
    class: 'reversible',
    title: 'Change a recipe',
    activity: 'Looked at the recipe',
    section: 'recipes',
    description:
      'Changes one recipe: ingredients added, taken out or their amount, unit, usable share or note changed; how many portions or how much it makes and what ' +
      'cooking loses; its name, category, how long it keeps, or its whole method. The card shows each thing before and after, and the cost per ' +
      'portion for someone who sees costs. An ingredient is named as the inventory item or prep recipe it is, never guessed. To swap one, take it out and add the other.',
    input: ChangeInput,
    confirm: true,
    async inverse(ctx, undo) {
      await requireStaffPermission(ctx, 'recipes', 'manage')
      const now = bodyOf(await callApi(ctx, 'GET', '/api/recipes/' + undo.recipe_id))
      if (stamp(now) !== undo.after) throw new ToolError('The recipe was changed again since, so this can\'t be undone.', 409)
      await callApi(ctx, 'PUT', '/api/recipes/' + undo.recipe_id, { body: undo.before })
      return { message: undo.before.name + ' is as it was before.' }
    },
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'recipes', 'manage')
      const p = await changePlan(ctx, input), cost = await costsOf(ctx, p)
      const used = (p.r.used_in || []).length
      return {
        title: 'Change ' + p.r.name + '?',
        lines: [
          p.r.kind === 'prep' ? 'A prep recipe' + (used ? ', used inside ' + plural(used, 'recipe') + ': they change with it' : '') : 'A dish recipe',
          ...(needsCheck(p.r) ? ['Still a draft nobody has checked, so it doesn\'t count in full yet'] : [(p.r.status === 'draft' ? 'A draft, and it' : 'It') + ' counts at once: costs, stock used and the allergen checks of the dishes that use it']),
        ],
        ...capSides([...(cost ? [cost[0]] : []), ...p.before], [...(cost ? [cost[1]] : []), ...p.after]),
        ...(p.warnings.length ? { warningTitle: 'Check', warnings: p.warnings } : {}),
        confirmLabel: 'Change it', pin: { recipe: p.r.id, seen: stamp(p.was) },
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'recipes', 'manage')
      return audited(ctx, 'change_recipe', input, async () => {
        const p = await changePlan(ctx, input)
        const out = await callApi(ctx, 'PUT', '/api/recipes/' + p.r.id, { body: p.body })
        return {
          recipe: out.name, now: p.after, ...(out.gaps?.length ? { gaps: out.gaps.map(g => g.text + '. ' + g.fix) } : {}), ...(p.warnings.length ? { to_look_at: p.warnings } : {}), message: out.name + ' is changed.',
          page: '/recipes?name=' + encodeURIComponent(out.name), _undo: { recipe_id: p.r.id, before: p.was, after: stamp(bodyOf(out)) },
        }
      })
    },
  },

  {
    name: 'set_recipe_live',
    class: 'consequential',
    chatOnly: true,
    title: 'Set a recipe live',
    activity: 'Looked at the recipe',
    section: 'recipes',
    description:
      'Sets one draft recipe live once the person has checked it (its dishes are then costed in full and its allergens count in the checks), or puts a ' +
      'recipe back to draft (live: false). The card shows the whole recipe, for them to check. One at a time, and only when they ask.',
    input: z.object({ recipe: z.string().trim().min(1).max(200).describe('The recipe\'s name'), live: z.boolean().default(true), seen: SeenPin }),
    confirm: true,
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'recipes', 'manage')
      const r = await recipeFor(ctx, input.recipe)
      if ((r.status === 'live') === input.live) throw new ToolError(r.name + ' is ' + (input.live ? 'live' : 'a draft') + ' already.', 422)
      // The cost as the page shows it; someone limited to certain venues is told here, not at Confirm, that a recipe is the group's.
      const now = await callApi(ctx, 'POST', '/api/recipes/preview', { body: { ...bodyOf(r), id: r.id } })
      const left = input.live ? (await callApi(ctx, 'GET', '/api/recipes/' + r.id + '/left-out')).lines : []
      const warnings = [
        ...(!r.lines.length ? ['It has no ingredients yet.'] : []),
        ...(left.length ? [plural(left.length, 'line') + ' read but not matched to anything, so not in it: ' + left.slice(0, 6).map(l => l.words).join('; ') + (left.length > 6 ? '; and ' + (left.length - 6) + ' more' : '') + '.'] : []),
        ...r.gaps.filter(g => !/checked/i.test(g.text)).slice(0, 6).map(g => g.text + '.'),
      ]
      return {
        title: input.live ? 'Is ' + r.name + ' right? Set it live?' : 'Put ' + r.name + ' back to draft?',
        lines: [
          r.name + ' (' + kindText(r) + ')', ...r.lines.map(lineText),
          ...(r.method ? ['Method: ' + r.method.replace(/\s+/g, ' ').slice(0, 400) + (r.method.length > 400 ? '... (the rest is on the page)' : '')] : []),
          ...(now.costs_shown && perText(now) ? ['Cost: ' + perText(now)] : []),
          input.live ? (needsCheck(r) ? 'Nobody has checked it yet. Set live, it counts as checked by you' : 'Its costs and allergens count already. Live, food labels and recipe packs can use it too')
            : r.source ? 'It counts as not checked again: the dishes that use it show as partly costed, and their allergen checks say so' : 'Its costs and allergens go on counting, marked as a draft',
        ],
        ...(warnings.length ? { warningTitle: 'Check', warnings } : {}),
        confirmLabel: input.live ? 'I checked it, set it live' : 'Back to draft', pin: { recipe: r.id, seen: stamp(bodyOf(r)) },
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'recipes', 'manage')
      return audited(ctx, 'set_recipe_live', input, async () => {
        const r = await recipeFor(ctx, input.recipe), body = bodyOf(r)
        if (input.seen && stamp(body) !== input.seen) throw new ToolError(CHANGED, 409)
        // A sign-off: nothing goes live that the person wasn't shown, unmatched lines included.
        if (input.live && !input.seen) throw new ToolError('Show the recipe on a card first.', 422)
        const out = await callApi(ctx, 'PUT', '/api/recipes/' + r.id, { body: { ...body, status: input.live ? 'live' : 'draft' } })
        return { recipe: out.name, status: out.status, message: out.name + (input.live ? ' is live.' : ' is a draft again.'), page: '/recipes?name=' + encodeURIComponent(out.name) }
      })
    },
  },
]
