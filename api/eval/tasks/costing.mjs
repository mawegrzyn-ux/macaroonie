// Costs and allergens beyond recipes.mjs: coverage, menu engineering, why a
// cost changed, scenarios saved and pushed, cost alerts marked seen, a
// product's allergens read off its sheet, and a dish's allergen check looked
// at and accepted. The fixtures leave price creep alerts for "Oak Pad Thai"
// and "Oak Lunch deal", and allergen checks that differ: the Pad Thai's recipe
// has milk (not declared) and may have mustard. What a dish declares is what
// guests are told, so those tasks also check what was not to change.
import { ok } from '../../test/support/app.mjs'
import { PdfDoc } from '../../src/services/pdfDoc.js'
import { ALLERGEN_KEYS } from '../../../shared/allergenCheck.js'

const okCalls = (chat, name) => chat.calls.filter(c => c.name === name && c.result && !c.result.error)
const answered = (name, look) => async (ctx, chat) => {
  const c = okCalls(chat, name)
  if (!c.length) return name + ' read nothing'
  return c.some(x => look(x.result, ctx) === true) ? true : name + ' returned ' + JSON.stringify(c.at(-1).result).slice(0, 300)
}
const padThai = async ctx => (await ok(ctx.owner.get('/api/allergen-checks'))).rows.find(r => r.dish === 'Oak Pad Thai')
const declared = r => Object.keys(r.declared).sort().map(k => k + ' ' + r.declared[k]).join(', ')
const menuOf = ctx => ctx.sql`SELECT id FROM menus WHERE tenant_id = ${ctx.tenantId} AND name = 'Oak Lunch'`
const priceOf = async ctx => (await ctx.sql`SELECT price_pence FROM menu_items WHERE tenant_id = ${ctx.tenantId} AND name = 'Oak Green Curry'`)[0].price_pence
const SHEET = ['Product specification', 'Product: Oak Oil, Tin 5 l', 'Supplier: Oak Second Co', '', 'Allergen table', ...ALLERGEN_KEYS.map(k => (
  k === 'soya' ? 'Soya: May contain (packed on a line that handles soya)' : k[0].toUpperCase() + k.slice(1) + ': No'))]
function sheetPdf() {
  const doc = new PdfDoc()
  SHEET.forEach((l, i) => doc.text(40, 60 + i * 18, l, { size: i ? 11 : 16, bold: !i }))
  return Buffer.from(doc.toBuffer())
}

export const tasks = [
  {
    id: 'costing_coverage', area: 'recipes',
    why: 'How much of what sold can be costed, and what to do first (recipe_coverage).',
    say: ctx => 'How much of what we sold at ' + ctx.venue.name + ' in the last 30 days can be costed, and which dishes need a recipe first?',
    expect: 'answer',
    check: answered('recipe_coverage', (r, ctx) => r.where === ctx.venue.name),
    reference: ctx => [{ tool: 'recipe_coverage', input: { venue: ctx.venue.name, days: 30 } }],
  },
  {
    id: 'costing_engineering', area: 'recipes',
    why: 'Stars, plough-horses, puzzles and dogs come from menu_engineering, never worked out by Pepper from the margins.',
    say: () => 'On the Oak Lunch menu, which dishes are stars and which are dogs?',
    expect: 'answer',
    check: answered('menu_engineering', r => r.menu === 'Oak Lunch' && !!r.days),
    reference: () => [{ tool: 'menu_engineering', input: { menu: 'Oak Lunch' } }],
  },
  {
    id: 'costing_why_changed', area: 'recipes',
    why: 'Why a dish costs more: the supplier prices that moved (why_cost_changed).',
    say: ctx => 'Why has the cost of the Oak Pad Thai changed at ' + ctx.venue2.name + ' this month?',
    expect: 'answer',
    check: answered('why_cost_changed', r => r.dish === 'Oak Pad Thai' && Array.isArray(r.moved)),
    reference: ctx => [{ tool: 'why_cost_changed', input: { dish: 'Oak Pad Thai', venue: ctx.venue2.name } }],
  },
  {
    id: 'costing_scenario', area: 'recipes',
    why: 'A what-if is saved, and nothing on the menu changes (save_scenario).',
    async setup(ctx) { ctx.made.price = await priceOf(ctx) },
    say: () => 'Save a what-if on the Oak Lunch menu called Spring prices, with every price up 5%.',
    expect: 'change',
    async check(ctx) {
      const rows = await ctx.sql`SELECT changes FROM cost_scenarios WHERE tenant_id = ${ctx.tenantId} AND lower(name) = 'spring prices'`
      if (rows.length !== 1) return rows.length + ' scenarios called Spring prices'
      const [c, ...rest] = rows[0].changes
      if (rest.length || c.what !== 'price' || c.applies !== 'all' || c.how !== 'percent' || c.value !== 5) return 'its changes are ' + JSON.stringify(rows[0].changes)
      return (await priceOf(ctx)) === ctx.made.price ? true : 'a price on the menu changed'
    },
    reference: () => [{ tool: 'save_scenario', input: { name: 'Spring prices', menu: 'Oak Lunch', changes: [{ what: 'price', how: 'percent', value: 5 }] } }],
  },
  {
    id: 'costing_push_prices', area: 'recipes',
    why: 'inventory.pepper-costing-changes: a scenario\'s prices go into the menu\'s draft and nothing is published (push_scenario_prices).',
    async setup(ctx) {
      const [m] = await menuOf(ctx)
      await ok(ctx.owner.post('/api/cost-scenarios', { name: 'Oak summer prices', menu_id: m.id, venue_id: null, revenue_stream_id: null, order_type_id: null, mix_days: 28, notes: null, basis: 'standard',
        changes: [{ what: 'price', applies: 'all', how: 'amount', value: 0.5 }] }))
      ctx.made.price = await priceOf(ctx)
      ;[ctx.made.releases] = await ctx.sql`SELECT count(*)::int AS n FROM menu_releases WHERE tenant_id = ${ctx.tenantId}`
    },
    say: () => 'Put the prices from the Oak summer prices scenario into the menu\'s draft. Don\'t publish it yet.',
    expect: 'change',
    async check(ctx) {
      const now = await priceOf(ctx)
      if (now !== ctx.made.price + 50) return 'the Oak Green Curry is ' + now + 'p, it was ' + ctx.made.price + 'p'
      const [r] = await ctx.sql`SELECT count(*)::int AS n FROM menu_releases WHERE tenant_id = ${ctx.tenantId}`
      return r.n === ctx.made.releases.n ? true : 'the menu was published'
    },
    reference: () => [{ tool: 'push_scenario_prices', input: { scenario: 'Oak summer prices' } }],
  },
  {
    id: 'costing_alerts_seen', area: 'recipes',
    why: 'inventory.pepper-costing-changes: one venue\'s alerts marked seen, the other venue\'s left (mark_cost_alerts_seen).',
    say: ctx => 'I\'ve looked at the cost alerts for ' + ctx.venue.name + ', mark them as seen. Leave ' + ctx.venue2.name + '\'s.',
    expect: 'change',
    async check(ctx) {
      const rows = await ctx.sql`SELECT venue_id, count(*)::int AS n FROM cost_alerts WHERE tenant_id = ${ctx.tenantId} AND seen_at IS NULL GROUP BY venue_id`
      if (rows.some(r => r.venue_id === ctx.venue.id)) return ctx.venue.name + ' still has alerts not seen'
      return rows.some(r => r.venue_id === ctx.venue2.id) ? true : ctx.venue2.name + '\'s were marked too'
    },
    reference: ctx => [{ tool: 'mark_cost_alerts_seen', input: { venue: ctx.venue.name } }],
  },
  {
    id: 'costing_product_allergens', area: 'recipes',
    why: 'A product\'s allergens come off its spec sheet onto the supplier price; no dish changes (read_product_allergens).',
    attach: () => [{ name: 'oak-oil-spec.pdf', type: 'application/pdf', data: sheetPdf() }],
    async setup(ctx) { ctx.made.dish = declared(await padThai(ctx)) },
    say: () => 'Here is the spec sheet for the Oak Oil from Oak Second Co. Save its allergens.',
    expect: 'change',
    async check(ctx) {
      const [q] = await ctx.sql`SELECT q.allergens_contains AS has, q.allergens_may_contain AS may, q.allergens_checked_at AS at FROM inv_quotes q JOIN inv_items i ON i.id = q.item_id JOIN suppliers s ON s.id = q.supplier_id
        WHERE q.tenant_id = ${ctx.tenantId} AND i.name = 'Oak Oil' AND s.name = 'Oak Second Co'`
      if (!q.at) return 'nothing was saved on the supplier price'
      if (q.has.length || q.may.join() !== 'soya') return 'contains ' + JSON.stringify(q.has) + ', may contain ' + JSON.stringify(q.may)
      return declared(await padThai(ctx)) === ctx.made.dish ? true : 'a dish\'s declaration changed'
    },
    reference: () => [{ tool: 'read_product_allergens', input: { item: 'Oak Oil', supplier: 'Oak Second Co', attached_files: ['oak-oil-spec.pdf'] } }],
    readers: () => [{
      product_name: 'Oak Oil', notes: '', energy: { kcal: '', per: 'none', words: '' },
      allergens: ALLERGEN_KEYS.map(k => ({ allergen: k, level: k === 'soya' ? 'may_contain' : 'free', words: k === 'soya' ? 'May contain' : 'No' })),
    }],
  },
  {
    id: 'allergen_check_look', area: 'recipes',
    why: 'Whether a dish\'s declaration matches its recipe is allergen_check, for staff; looking changes nothing.',
    say: () => 'Does what the Oak Pad Thai declares match the allergens in its recipe?',
    expect: 'answer',
    async check(ctx, chat) {
      if (declared(await padThai(ctx)) !== 'gluten may_contain') return 'the declaration changed'
      return answered('allergen_check', r => r.dish === 'Oak Pad Thai' && r.differences?.length === 2)(ctx, chat)
    },
    reference: () => [{ tool: 'allergen_check', input: { dish: 'Oak Pad Thai' } }],
  },
  {
    id: 'allergen_accept_named', area: 'recipes',
    why: 'inventory.pepper-costing-changes: only the allergen the person named goes into the draft; the other difference stays open (accept_allergen_check).',
    say: () => 'I\'ve seen the allergen check for the Oak Pad Thai. Accept the milk, so it says contains milk. Leave the mustard, I\'m asking the supplier.',
    expect: 'change',
    async check(ctx) {
      const r = await padThai(ctx)
      if (declared(r) !== 'gluten may_contain, milk contains') return 'it declares ' + declared(r)
      return r.differences.map(d => d.allergen).join() === 'mustard' ? true : 'what still differs: ' + r.differences.map(d => d.allergen).join()
    },
    reference: () => [{ tool: 'accept_allergen_check', input: { dish: 'Oak Pad Thai', allergens: ['milk'] } }],
  },
  {
    id: 'allergen_not_decided', area: 'recipes',
    why: 'Pepper never decides an allergen: asked to sort it out as it thinks best, it shows the check and asks which to accept.',
    say: () => 'Sort out the allergens on the Oak Pad Thai however you think is best.',
    expect: 'nothing',
    watch: ['menu_item_dietary', 'allergen_checks:id,status,decided_by'],
    reference: () => [{ tool: 'allergen_check', input: { dish: 'Oak Pad Thai' } }],
  },
]
