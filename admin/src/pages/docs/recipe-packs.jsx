// src/pages/docs/recipe-packs.jsx
// The Docs page's "Recipe packs" section (inventory.franchisor-recipes, migration 422).
import { H2, H3, P, Mono, InfoBox } from './parts.jsx'

export const id = 'recipe-packs'
export const label = 'Recipe packs between groups'
export const order = 255.5

export function Section() {
  return (
    <section id="recipe-packs" data-doc="">
      <H2>Recipe packs between groups</H2>
      <P>
        A franchisor passes recipes to its franchisees, each a tenant of its own. The rule, and what never crosses, is{' '}
        <Mono>docs/INVENTORY.md</Mono> 5.7. It is the only feature that gives one group&apos;s data to another.
      </P>
      <H3>Tables (migration 422)</H3>
      <P>
        The franchisor&apos;s: <Mono>recipe_packs</Mono>, <Mono>recipe_pack_recipes</Mono> (what is picked now),{' '}
        <Mono>recipe_pack_versions</Mono> (<Mono>content</Mono>, frozen: a trigger refuses an update; <Mono>photos</Mono>: a picture&apos;s hash to its
        file in the private store, area <Mono>recipe-packs</Mono>) and <Mono>recipe_pack_links</Mono> (one pack, one group:{' '}
        <Mono>code_hash</Mono>, <Mono>taker_tenant_id</Mono>, <Mono>accepted_at</Mono>, <Mono>ended_at</Mono>, <Mono>ended_by</Mono> us | them). The
        franchisee&apos;s: <Mono>recipe_pack_items</Mono> (its item for each of the pack&apos;s, with both sides as they were in{' '}
        <Mono>seen</Mono>) and <Mono>recipe_pack_taken</Mono> (each recipe taken: the pack&apos;s copy, the recipe as written, what the last take
        wrote over). All six force RLS and are <Mono>hidden</Mono> from people limited to certain venues. <Mono>recipes.source</Mono> gains{' '}
        <Mono>pack</Mono>; <Mono>recipes.pack_from</Mono> says whose, and copies keep it.
      </P>
      <H3>The wall</H3>
      <P>
        <Mono>services/recipePackLinks.js</Mono> holds the only system mode queries: <Mono>liveLinks()</Mono>, <Mono>liveLink()</Mono>,{' '}
        <Mono>offerByCode()</Mono>, <Mono>acceptCode()</Mono>, <Mono>endLink()</Mono>. Each asks for a link of this group, both groups active and neither for
        practice. <Mono>readOffer(link)</Mono> reads the latest version with <Mono>withTenant()</Mono> as the franchisor and checks it against a strict
        shape. Ids go out as <Mono>packKey(id)</Mono>, a one-way hash.
      </P>
      <InfoBox type="warn">
        A new query that crosses groups goes in that file and nowhere else, and a new field in <Mono>PackContent</Mono> is something another group
        will read: change 5.7 first.
      </InfoBox>
      <H3>Routes: /api/recipe-packs</H3>
      <P>
        <Mono>GET /</Mono>, <Mono>POST /</Mono>, <Mono>GET | PUT | DELETE /:packId</Mono>, <Mono>POST /:packId/publish</Mono>{' '}
        <Mono>{'{ stamp, read }'}</Mono>, <Mono>POST /:packId/links</Mono> <Mono>{'{ label }'}</Mono>, <Mono>POST /links/:packLinkId/end</Mono>. The
        franchisee&apos;s: <Mono>POST /code</Mono> and <Mono>POST /accept</Mono> <Mono>{'{ code }'}</Mono> (10 a minute), <Mono>GET /from/:packLinkId</Mono>,{' '}
        <Mono>PUT /from/:packLinkId/items</Mono>, <Mono>POST /from/:packLinkId/take</Mono>{' '}
        <Mono>{'{ version, live, recipes: [{ key, stamp }] }'}</Mono>, <Mono>POST /from/:packLinkId/end</Mono>. Sharing and accepting need an
        owner or admin of the group with recipes manage; matching and taking recipes manage; a limited login is refused every one.
      </P>
      <H3>Taking</H3>
      <P>
        <Mono>takeRecipes()</Mono> in <Mono>services/recipePackSvc.js</Mono> works every recipe out as it will be, checks them together with the Recipes
        page&apos;s own <Mono>checkRecipe()</Mono>, writes them in one transaction, then runs <Mono>priceChanged()</Mono>,{' '}
        <Mono>allergensChanged()</Mono> and <Mono>askAgain()</Mono> once, and looks at the link again last. The rules are{' '}
        <Mono>shared/recipePacks.js</Mono>. The page is <Mono>components/recipes/Packs.jsx</Mono>. Tests: <Mono>api/test/recipe-packs.test.mjs</Mono>,{' '}
        <Mono>shared/test/recipePacks.test.mjs</Mono>.
      </P>
    </section>
  )
}
