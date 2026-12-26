// src/pages/help/recipe-packs.jsx
// The Help page's "Recipe packs" section (inventory.franchisor-recipes): recipes
// one restaurant group shares with others. Help.jsx gathers every file here.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'recipe-packs'
export const label = 'Recipe packs'
export const order = 375.5

export function Section() {
  return (
    <section id="recipe-packs" data-help="">
      <H2>Recipe packs</H2>
      <P>
        A brand can pass its recipes to its franchisees, each of them a restaurant group of its own. It is all on{' '}
        <strong>Recipes</strong>, tab <strong>Packs</strong>. Nothing is shared until one group gives a code and the other accepts it, and
        nothing a franchisor does changes a franchisee&apos;s recipes by itself.
      </P>
      <H3>Making a pack</H3>
      <P>
        Tap <strong>New pack</strong>, name it and pick recipes. Prep recipes they use come with them. <strong>Exactly what goes out</strong> shows
        every word the other group will get. Recipes must be live and in use, with a size for every unit; the page says which
        aren&apos;t. It also points out words that look like a supplier, a price, an allergen claim or a file&apos;s address: read them, tick
        that you have, and tap <strong>Publish</strong>.
      </P>
      <P>
        Each publish is a numbered version, a copy that never changes. What you change later stays with you until you publish
        again. Nobody is sent a message about a new version: tell your franchisees to look at their Packs tab. A recipe you took from someone else&apos;s pack, or a copy of one, can&apos;t go into yours.
      </P>
      <H3>Giving a pack to a franchisee</H3>
      <P>
        Under <strong>Who gets it</strong>, say who it is for and tap <strong>Make a code</strong>. Pass the code on yourself: it is shown once,
        works once, and for 14 days. When it has been used, check that the group&apos;s name is the one you meant. <strong>Stop sharing</strong> ends
        it at any time: they get nothing new, and keep the recipes they took.
      </P>
      <H3>Getting a pack</H3>
      <P>
        An owner or admin taps <strong>Enter a code</strong>, sees who it is from and what they will see, and accepts. Then there are two steps.
        First <strong>match the ingredients</strong>: say which of your items each one is. An item of exactly the same name is filled in for you to
        check; the rest you pick, or add. If the usable part differs, say which counts. Save the matches: you can do some now and some later.
        Then <strong>tick the recipes</strong> you want and take them. They are your own from then on, with their photos in your Media library.
        They start as drafts to check and set to Live, unless you tick that you have checked them. If you have a recipe of the same
        name, yours stays and the new one gets the pack&apos;s name behind it.
      </P>
      <H3>A new version of a pack</H3>
      <P>
        The Packs tab says what is new or changed. For each recipe you see what the pack changed since you took it, and what you
        changed yourself. Taking it replaces the ingredients, amounts, method and photo, your own changes too; what yours said before is
        kept on the recipe, under <strong>From a recipe pack</strong>. Its name, category, notes, dish links and whether it is live stay yours, and of two
        shelf lives the shorter stays. Leave it, and nothing changes. A recipe they take out of the pack stays with you.
      </P>
      <InfoBox type="warn">
        A pack says nothing about allergens. They come from your own suppliers&apos; products, so a recipe you took is unknown until your
        items have theirs. If a new version brings something unknown into a dish whose allergens you had accepted, that check opens again.
        Words such as &quot;nut free&quot; in a name or a method are the other group&apos;s: nobody has checked them for you.
      </InfoBox>
      <H3>What each side sees</H3>
      <DataTable
        head={['', 'Sees', 'Never sees']}
        rows={[
          ['The franchisee', 'The recipes, methods, photos and item names in the latest version', 'Your supplier list, prices, costs, margins, stock, sales, venues, people, recipe notes, codes and allergens. (Words you typed in a name, a method or a note beside an ingredient go as they are.)'],
          ['The franchisor', 'The franchisee group\'s name, the day it accepted, and if the link ended', 'Which recipes it took, what it changed, or anything else'],
        ]}
      />
      <P>
        Making packs, giving codes and accepting them is for an owner or admin with Recipes at Manage. Matching and taking need Recipes at
        Manage; adding a missing item needs Items and prices at Manage. Someone limited to certain venues can&apos;t use packs, as recipes belong to
        every venue. A practice group neither shares nor gets them.
      </P>
    </section>
  )
}
