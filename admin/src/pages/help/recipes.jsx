// src/pages/help/recipes.jsx
// The Help page's "Recipes" section (inventory phases 1 to 3: recipes, links
// to menu dishes by venue, revenue stream and order type, option rules, Menu
// margins and cost targets; reading recipes in, making a recipe from a dish,
// coverage by sales, typical yields). Help.jsx gathers
// every file in this folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'recipes'
export const label = 'Recipes'
export const order = 375

export function Section() {
  return (
    <section id="recipes" data-help="">
      <H2>Recipes</H2>
      <P>
        <strong>Recipes</strong> (main menu, under Stock) is your kitchen&apos;s recipe book: what goes into each
        dish and each batch you make, how to make it and a photo. Because every line is something you buy from
        a supplier, Macaroonie can also say what each recipe costs at each venue&apos;s own supplier prices, and
        show you exactly how that cost is worked out.
      </P>
      <H3>Dishes and prep recipes</H3>
      <P>
        A <strong>dish</strong> is what a guest is served: its cost is per portion (a recipe that makes two
        portions is divided by two). A <strong>prep</strong> recipe is something you make in batches, like a
        sauce, a marinade or a dough: say how much one batch makes (2 litres, 40 portions) and how much cooking
        loses (a stock that reduces by a quarter: 25%), and its cost is per litre, kilo or portion of what is
        left. A prep recipe can go inside other recipes, and prep recipes can sit inside each other up to five
        levels deep. A recipe can never end up inside itself: if a change would do that, the page says which
        recipes make the loop and Save stays off.
      </P>
      <H3>Finding a recipe</H3>
      <P>
        The page opens on the list: search it, or show only <strong>Dish recipes</strong>, only <strong>Prep recipes</strong>, only what is not fully costed or
        what is switched off. Each row says what the recipe makes and, with Costing access, what a portion (or a
        litre, or a kilo) costs at the venue picked beside the search box. A yellow label shows only when something is missing:{' '}
        <strong>Nothing in it yet</strong>, <strong>2 lines to fix</strong>, <strong>Not checked yet</strong>. Tap a row to open the recipe.
        To start one, tap <strong>New recipe</strong>, name it, say what it makes and tap <strong>Make the recipe</strong>.
      </P>
      <H3>What goes into a recipe</H3>
      <P>
        Open a recipe and type in the box under <strong>Ingredients</strong> to add an item from
        Items and prices or a prep recipe. Give each one how much and in which unit: the standard units for what it is
        (g or kg, ml, cl or l, each), or one of the item&apos;s own units, such as a slice of cheese or a portion
        of chips (set on the Items and prices page, see below). Tap the arrow at the end of an ingredient for a note (diced, to garnish) and
        for how much of it is <strong>usable</strong>, when this recipe trims it harder than usual. Drag the grip on the left to
        change the order. While you change the ingredients the cost follows straight away, marked{' '}
        <strong>with your changes</strong>; nothing is kept until you press <strong>Save</strong> under them. Leaving with
        something not saved asks first.
      </P>
      <P>
        <strong>What it makes</strong> holds the portions (or what one batch makes) and whether the recipe is a draft or live: a{' '}
        <strong>draft</strong> is still being worked on, <strong>live</strong> is the one the kitchen follows. Its name, dish or prep,
        category, code, how long it keeps, what cooking loses and its notes are folded under{' '}
        <strong>Name and other settings</strong>. The method and photo have their own Save. A photo can be added by anyone who can change recipes, from the Media
        library or dropped on it (it goes into the library&apos;s recipes pictures).
      </P>
      <P>
        Untick <strong>In use</strong>, under Name and other settings, to keep a recipe out of the list
        without deleting it. <strong>Copy or delete it</strong>, at the end of the recipe, holds the rest. A prep recipe used inside other
        recipes can&apos;t be deleted until it is taken out of them. Deleting a recipe that menu dishes or options use also
        unlinks them (the page says how many first, and they then have no recipe there).
      </P>
      <H3>Variations</H3>
      <P>
        <strong>Make a variation</strong>, under Copy or delete it, copies a recipe as a version of it: a takeaway version, a smaller
        kitchen&apos;s version, or one venue&apos;s own way of making it. A variation is listed under the recipe it
        varies and is a recipe of its own, so it has its own lines and its own cost. <strong>Copy</strong> makes
        a separate recipe instead. Which variation a dish uses at which venue and for which way of selling it
        (eat in, takeaway, delivery) is set on the dish&apos;s page, under <strong>Which recipe it uses</strong> (below).
      </P>
      <H3>What a recipe costs</H3>
      <P>
        People with <strong>Costing</strong> access see costs. Pick the venue the cost is worked out at (Every venue is your
        group&apos;s own prices) and how items are priced (in a recipe, under How this is worked out):
      </P>
      <DataTable
        head={['Priced by', 'What an item costs']}
        rows={[
          ['Standard', 'The price the venue orders it at today: the venue\'s chosen supplier price, else the group\'s, else the cheapest per kg, litre or each. This is the usual cost.'],
          ['Last paid', 'What the venue last paid for it: the invoice\'s price when there was one, else the price ordered at. Stock that came in by transfer counts too, at what it cost the sending venue.'],
          ['Average paid', 'The average the venue paid for what it holds, carried through its stock: each delivery or transfer in weighs against what was already on hand, and stock sent back to a supplier leaves at what was credited for it, so what wasn\'t credited is paid for by what was kept. Picked with no venue, it is the group\'s average over the last 90 days.'],
        ]}
      />
      <P>
        An item&apos;s <strong>yield</strong> is the share you can use after trimming. A recipe divides what it
        uses by the yield to say what has to be bought: 60 g of onion at 80% yield is 75 g bought. The recipe
        shows its cost per portion (or per unit for prep). Tap <strong>How this is worked out</strong> for the three
        ways of pricing side by side and every step: each ingredient with its quantity, the price it was costed at and
        where that price came from, then the total and the division by portions.
      </P>
      <H3>Fully, partly or not costed</H3>
      <P>
        A line that can&apos;t be costed is left out of the cost, marked in yellow and listed under What it costs with how to fix it, so a
        cost is never a confident wrong number. The usual reasons: an item with <strong>no supplier
        price</strong> (add one on the Items and prices page), an item with <strong>no size for a unit</strong>{' '}
        (&ldquo;Cheddar has no size for a tbsp&rdquo;: give Cheddar a tbsp among its units, or use grams), a prep
        recipe with nothing in it or that doesn&apos;t say what it makes, or, on Last paid and Average paid,
        something never booked in at that venue (or sent to it from another venue).
        Deliveries booked in before an item&apos;s <strong>Counted in</strong> changed (from each to grams, say)
        don&apos;t count: their pack sizes are in the old unit, and the line says so (&quot;the deliveries of cheddar here
        were booked in each, before it was counted in g&quot;) so you know to cost it at the standard price until the next delivery. The list over the recipes shows
        only the <strong>Fully costed</strong>, <strong>Partly costed</strong> or <strong>Not costed</strong> ones, with how many there are of each.
      </P>
      <H3>Units, yield and energy of an item</H3>
      <P>
        On the <strong>Items and prices</strong> page, an open item has a <strong>Units and yield</strong> part:
        its yield (what is left after trimming: an onion about 88%), the unit recipes usually use it in and the
        unit it is usually counted in, and its own units, each as so much of what it is counted in (1 slice = 20
        g, 1 each = 150 g for an item kept in grams, 1 tbsp = 15 ml). A unit a recipe uses can&apos;t be deleted
        (the page names the recipes); renaming it renames it in those recipes too. Changing units needs
        Supplier orders setup.
      </P>
      <P>
        On <strong>What to fix</strong> (at the top of the Recipes page, see below), <strong>Units without a size</strong> lists every unit a recipe gives an item in that
        the item has no size for (&quot;Garlic: clove&quot;, a goods dish&apos;s 1 each of an item kept in grams), with the
        recipes using it. Fill in how much one is (1 clove = 5 g) and <strong>Save</strong>: it becomes the item&apos;s own
        unit, and every recipe using it is costed. Many items&apos; yields and energy can also be put in at once: the
        import on Items and prices has the columns <strong>Yield %</strong> and <strong>Energy kcal</strong> (per 100 g or 100 ml, or each
        for an item counted in each); a blank cell leaves an item as it is.
      </P>
      <H3>Who can do what</H3>
      <DataTable
        head={['Access', 'View', 'Manage']}
        rows={[
          ['Recipes', 'Read recipes, their lines, methods and photos, which recipe each dish uses where, and what options do: no money.', 'Make and change recipes, link dishes and say what options do.'],
          ['Costing', 'See what recipes and dishes cost, how it is worked out, and Menu margins.', 'Set the cost targets and save scenarios on Menu margins, and mark price alerts as seen.'],
        ]}
      />
      <P>
        Owners and admins have both; operators read recipes without costs; viewers have neither. Supplier names
        and pack prices in the explanation also need Supplier orders setup.
      </P>
      <H3>Linking dishes to their recipes</H3>
      <P>
        The <strong>Dishes</strong> tab at the top of Recipes lists every dish on your menus with the recipe it
        uses, how many places use another one, and whether that recipe can be costed. Pick a menu, or{' '}
        <strong>No recipe yet</strong>, to see only the dishes still to do. Beside each of those,{' '}
        <strong>Pick a recipe</strong> gives it one you have, for every venue, and <strong>Make one</strong> starts a new
        one. Tap a dish to see which recipe it uses where (below). A recipe can also be linked from its own page:{' '}
        <strong>Where it is used</strong> lists the dishes that use it, and <strong>Link a dish</strong> links one for every
        venue (a dish that already uses it keeps its portions).
      </P>
      <P>
        Dishes link to <strong>dish</strong> recipes, which are costed by the portion. A recipe that menu dishes
        use, or that an option is (a side), stays a dish recipe: to make it a prep recipe, link those dishes to
        another recipe first. A prep recipe that an option adds stays prep in the same way.
      </P>
      <P>
        To save typing, Macaroonie matches dishes with no recipe to recipes by product code, then by name, and
        offers <strong>Link 14 dishes to their recipes</strong>. It opens a list to check: sure matches are
        ticked, untick any that are wrong, then <strong>Link 14 dishes</strong>. Retail goods whose barcode is the barcode
        of a stock item are offered <strong>Link 6 to their stock items</strong>: each gets a recipe of one
        of that item. Services need no recipe. When a menu is copied, its dishes keep their links. A recipe whose
        dish has gone from every menu is listed at the end of the tab and is unlinked after 30
        days; if the dish comes back in that time it keeps its recipe.
      </P>
      <H3>Which recipe a dish uses: by venue, revenue stream and order type</H3>
      <P>
        A dish can be made one way everywhere and another way in some places. Open it and{' '}
        <strong>Which recipe it uses</strong> says so as a list: the recipe used everywhere, then each place that uses
        another, with what a portion costs there and its cost % (with Costing access). <strong>Change</strong> beside a
        line changes that one. <strong>Use another recipe somewhere</strong> adds a place: say where (every venue, a venue,
        or a revenue stream like the bar or the terrace) and the order type, pick the recipe, then{' '}
        <strong>Use this recipe here</strong>.
      </P>
      <P>
        Where two could apply, the closest wins, the same way the VAT on a dish is decided: a revenue stream beats an order
        type, an order type beats a venue, and a venue beats every venue (an order type at a venue beats both). For
        example, your burger uses <strong>Burger</strong> everywhere. Set <strong>Take out</strong> at{' '}
        <strong>Every venue</strong> to its variation <strong>Burger to go</strong> (two buns, a box) and every takeaway
        burger is costed that way. Soho makes it its own way: set <strong>Soho</strong>, for any order type, to{' '}
        <strong>Burger Soho</strong>. Soho takeaways still use Burger to go, because an order type is closer than
        a venue; if Soho&apos;s takeaway differs too, set <strong>Take out</strong> at <strong>Soho</strong>. A double burger can
        use the same recipe with 2 portions of it.
      </P>
      <P>
        <strong>Every place it is sold</strong>, under the list, is the whole of it as a grid: a row for every venue that
        sells its menu (a menu for one venue shows that venue only), each with its revenue streams under it, and a column for
        any order type, then each one. A recipe in bold with a line round it is set for that place; the others say whose they
        share (&quot;Same as Soho&quot;). Tap one to set its own: the recipe&apos;s own variations come first, then any
        recipe, and how many portions. <strong>Take it off</strong> asks first; the place then uses what the next closest one
        does. On a phone the grid is a list per venue. <strong>Costs at</strong> shows each place&apos;s cost at standard
        prices, last paid or average paid there.
      </P>
      <H3>Options</H3>
      <P>
        An option changes what goes into a dish: extra cheese adds 30 g of cheddar, oat milk swaps the milk, large
        is the recipe times 1.5, a side of fries is the fries recipe, well done changes nothing. The{' '}
        <strong>Options</strong> tab says what each of your options does, as a sentence. Open one and say{' '}
        <strong>What it does</strong>: <strong>Adds something</strong> (an item or a prep recipe, how much),{' '}
        <strong>Takes something out</strong>, <strong>Swaps something</strong> (an item for another, the same amount or a stated
        one), <strong>Changes the size</strong> (the recipe times a number), <strong>Is a recipe of its own</strong> (a side) or{' '}
        <strong>Changes nothing</strong>, then <strong>Save</strong>. One dish can do it its own way (from the option, with{' '}
        <strong>Set its own</strong>, or from the dish, under <strong>Its options</strong>, where its one-off options are too). It
        acts on whichever recipe the dish uses there, so oat milk has nothing to swap in a takeaway version made
        without milk. An option can add more than one thing: <strong>It adds something else too</strong> puts
        in another item or prep recipe (a loaded topping: 30 g bacon and 20 g cheddar), up to nine in all. What you said of an
        option deleted from Dish options is cleared overnight.
      </P>
      <P>
        Until you say, an option goes by its group&apos;s type (set under Menus, Dish options): one that{' '}
        <strong>adds to the recipe</strong>, one that is a <strong>side</strong>, and one that costs extra in a group with
        no type are marked <strong>Not said yet</strong>, and are in no cost until you do. One that changes the dish changes
        nothing in the recipe. The Options tab, a dish&apos;s page and its margin all agree on which. The till&apos;s
        No, Light and Extra act on the option&apos;s own ingredient: No onion takes the recipe&apos;s onion out (found
        by name when nothing is said about the option), Light halves it, Extra doubles it; On the side changes nothing.
      </P>
      <H3>Menu margins</H3>
      <P>
        <strong>Menu margins</strong> (main menu, under Stock) opens on the answer: how many dishes cost more than their limit
        at your venue, then every dish, the highest cost % first, with its price, its price before VAT, what it costs, its
        gross profit and its cost %. The row of lists at the top says what that is worked out for: the menu, the venue (its
        prices; it starts at the venue you are working in, and Sold and Engineering use the same one), a revenue stream if you
        like, and the order type. The line beside the list&apos;s order says which menu and prices are used; tap it for{' '}
        <strong>Live</strong> (what tills and online sell now) or <strong>Draft</strong> (the menu as it is being edited), and
        for the prices costs are at. A dish has one price on a menu; its VAT changes with the order type (take out is often zero
        rated), so the same burger can have two margins. Each dish is costed with the recipe it uses there.
      </P>
      <P>
        Dishes that can&apos;t be costed are the last part of the list, each with what to do and{' '}
        <strong>Give it a recipe</strong>: they are never hidden. Tick <strong>Show options with a price</strong> to see each
        option&apos;s own margin under its dish (extra cheese sells at 80p and costs 24p); a dish with an option over the limit
        says so either way. A meal deal shows the range of its cost, gross profit and cost % by what is picked in it. Each end of
        the range is over what those picks sell for: a premium main at +£4 or a dessert at +£3 adds to the price as well as
        to the cost. A deal is judged and sorted by its highest cost %, and tapping it names the picks that give
        the lowest and the highest. Tap a dish to see why: what it costs in a sentence, which recipe and why, each step of its
        cost, the price and VAT, and a link to its recipes by venue. <strong>Export CSV</strong> downloads the list.
      </P>
      <P>
        Under its range a meal deal also says what it <strong>usually</strong> costs: at the dishes guests picked most in each of
        its steps over the last weeks, at the venue picked (before there are sales, each step&apos;s first choice).{' '}
        <strong>Costs at</strong> switches every cost on the page between{' '}
        <strong>Standard</strong> (today&apos;s supplier prices), <strong>Last paid</strong> and{' '}
        <strong>Average paid</strong> at the venue; the cost targets apply to whichever is picked. The steps in a dish&apos;s
        window are always at today&apos;s supplier prices, and it says so when the list is on another.
        Scenarios have the same switch, saved with the scenario. In Reports, the{' '}
        <strong>Dish margins</strong> subject has each dish&apos;s cost, GP and cost % at last paid and at average
        paid beside the standard ones.
      </P>
      <H3>What really sold: the Sold tab</H3>
      <P>
        Menu margins&apos; <strong>Sold</strong> tab shows what really sold at a venue (or every venue) over the days
        you pick (the last 7 at first): how many, what was taken before VAT and after discounts, what the ingredients cost by the
        recipes (with the options and meal deal picks each sale had, at what you paid for
        the items then), the gross profit and the cost %, then each dish by section. It comes from usage from sales, worked out
        every few minutes (the Stock page&apos;s Usage tab). A dish with some that couldn&apos;t be costed says how many and
        isn&apos;t said to be on or over its target until every one is. Gross profit and cost % are worked out over the sales that
        could be costed, and while some dishes have no recipe a line says how much of your sales that is (<em>£2,000.00 of the
        £2,250.00 taken</em>). Tap a dish to open it on the Recipes page. <strong>By section</strong> sums each section,{' '}
        <strong>By order type</strong> and <strong>By revenue
        stream</strong> compare eat in with takeaway, or the bar with the restaurant. A sale that reached a closed day late is in its day here. What was taken, gross profit and
        cost % are the till&apos;s figures, so they need till reports view as well as Costing view: without it the tab
        shows how many sold and what their ingredients cost only. A dish none of whose items has a price says its cost is{' '}
        <strong>Not known</strong>, never £0.00.
      </P>
      <H3>Cost targets</H3>
      <P>
        Each dish&apos;s cost % is judged against two figures: at or under the <strong>target</strong> it is on target, up
        to the <strong>limit</strong> it is over target, and above the limit it is over its limit. They start
        at 30% and 35%. <strong>Cost targets</strong>, at the top of Menu margins, shows them: &quot;Aim for 30% and never more
        than 35%&quot;. People with Costing manage change them there, and can give a menu section its own (drinks often run
        lower) or one dish its own (a dish&apos;s own beats its section&apos;s), then <strong>Save the targets</strong>. The same
        page says which prices the price alerts follow (see Price creep), and <strong>Drinks</strong> at its foot which menu
        sections are drinks, for drink cost % (Stock, Food cost and drink cost apart). Targets of a section or dish no longer on
        any menu are cleared overnight.
      </P>
      <H3>How much of what you sell is costed</H3>
      <P>
        Under its name the Recipes page says how much of your sales can be costed: <strong>62% of the last 30 days&apos; sales can be costed</strong> (your own figure):
        of everything sold on the till, the self-order kiosks, online and any other till linked on the
        Sales imports page in the 30 days up to yesterday (the same days as a report&apos;s Last 30 days), the
        share whose cost Macaroonie can work out. Pick a venue, or every venue. A dish sold counts as costed
        when the recipe it uses where it was sold (that venue, revenue stream and order type) has no gaps and
        the options picked with it that add something say what they add: an extra nobody picked doesn&apos;t count
        against the sales without it. Sales from another till are judged by the
        options the dish offers, since their picks aren&apos;t known. Test till sales are left out, and so are services,
        dishes no longer on a menu and open items (an item typed in on the till with its own price: it isn&apos;t
        a menu dish, so there is no recipe to give it).
      </P>
      <P>
        When something is left to do, <strong>What to fix</strong> beside it opens the dishes not costed yet, the best sellers first, each with what to do: <strong>Link a
        recipe</strong> (opens the dish), <strong>Open</strong> the recipe to finish it, say what an option
        does, or, for an item sold on another till, map it to a menu dish on the
        Item mapping page. Costing the top few first costs most of what you sell. Sales show in pounds for
        people with till reports access, as in the Recipe coverage report; everyone else sees each dish&apos;s
        share of sales instead. <strong>By till and by venue</strong>, at the end, has the share for each till and channel;
        with Every venue picked, tap a venue there to see its own. A recipe, a dish or an option opened from here has a{' '}
        <strong>What to fix</strong> button that brings you back to the list.
      </P>
      <P>
        Recipes also take what is sold off stock (usage from sales, on the Stock page). Saving a recipe, a dish&apos;s
        link or what an option does works the last two weeks of sales out again with it within minutes, so on hand and
        the Sold tab follow the fix.
      </P>
      <H3>Reading recipes in</H3>
      <P>
        <strong>Read recipes</strong> (at the top of the Recipes page, for people who can change recipes) lets
        Pepper read the recipes you already have, in three steps: give it your recipes, check what it read, add them. It takes photos of recipe cards (on a phone or tablet,{' '}
        <strong>Take a photo</strong>), a PDF, a spreadsheet (Excel or CSV) or text pasted in. One file can hold
        many recipes, and a workbook is read sheet by sheet. A Word file (.docx) is read too; a photo from an iPhone
        (HEIC) is turned into a JPEG where your browser can read it, else save it as a JPEG first. Pepper writes out each recipe with its lines and matches each line to your items
        and prep recipes, then you check everything before anything is made.
      </P>
      <P>
        When you check it, each line shows what it was matched to, with the words that were read under it. A line found by Pepper, by the
        item&apos;s code or by its name just says so; one marked <strong>Suggested</strong> waits for you to tap <strong>Use</strong> if it is
        right, and one marked <strong>Not found</strong> matches nothing. For a line not found, <strong>Pick one</strong> from your items
        and prep recipes, or <strong>Add to Items and prices</strong> (people with Supplier orders setup access; others
        are told to ask). Fix a quantity or unit, <strong>Leave out</strong> a line, or untick a recipe you don&apos;t
        want. A recipe that uses another one read from the same file (a burger and its sauce) is linked to it.
        <strong> Add 3 draft recipes</strong> (the button counts the ticked ones) saves them all at once. Going
        back to the recipes or tapping <strong>Read something else</strong> asks first, since what Pepper read and
        your picks would be lost.
      </P>
      <InfoBox type="info">
        Recipes Pepper read in are <strong>drafts</strong>, marked <strong>Not checked yet</strong>. They are
        costed, but shown as partly costed, and so is every dish linked to them, until someone opens each one,
        checks it against the card, sets it to <strong>Live</strong> under What it makes and saves. Lines nobody matched are kept in the
        recipe&apos;s notes in the words read, so nothing is lost or guessed. A draft you make yourself (a copy, a
        variation) is costed as it is.
      </InfoBox>
      <P>
        Open such a draft and <strong>Read but not matched</strong> lists those lines, each with what it
        is most likely (&quot;Add 20 g Garlic&quot;): one tap adds it as an ingredient and takes it out of the notes. A line
        with no quantity, or nothing on Items and prices like it, is added under Ingredients by hand.
      </P>
      <H3>A recipe for a dish</H3>
      <P>
        On the <strong>Dishes</strong> tab a dish with no recipe (and no match to link) has{' '}
        <strong>Make one</strong>; a dish&apos;s own page has <strong>Make a recipe for this dish</strong>. The new recipe starts with the
        dish&apos;s name, its product code as the recipe&apos;s code and its section as the category, and is linked to
        the dish for every venue when the dish has no recipe yet. The dish&apos;s options are listed with what each
        does, each a tap from changing it. On the Menus page, a dish&apos;s editor has <strong>Recipe and cost</strong>:
        <strong> Its recipe</strong> opens the dish on the Recipes page, with the recipe it uses where, and <strong>Make a recipe for this dish</strong> starts one (save
        the menu first if you have just added the dish). From a recipe, <strong>Link a dish</strong> links it for every
        venue or, with <strong>Where</strong>, for one venue only.
      </P>
      <H3>A recipe&apos;s history</H3>
      <P>
        Each time a recipe&apos;s lines, portions, what it makes or its cooking loss change, the change is kept with the
        moment it was saved (changing only the method, the photo or the notes keeps nothing new). Open a recipe and tap{' '}
        <strong>History</strong>: each change is listed newest first with what
        changed (&quot;Cheddar: 30 g to 40 g&quot;, &quot;Portions 1 to 2&quot;) and, with Costing view, what a portion
        cost when it was saved and what those lines would cost at today&apos;s prices, so two versions compare on their
        lines alone. Costs are at the venue picked under What it costs, at standard prices. Changes made before recipe history started weren&apos;t kept: the first entry is the recipe as it was then, dated
        at its last change. In Reports, <strong>Recipe costs on past days</strong> gives each recipe&apos;s cost at the end
        of a period&apos;s first day and at the end of its last day, as the recipe was then and at that day&apos;s prices.
      </P>
      <H3>Recipes from another restaurant group</H3>
      <P>
        A franchisor can pass its recipes on as a pack, on the <strong>Packs</strong> tab. See Recipe packs in this Help.
      </P>
      <H3>A typical yield</H3>
      <P>
        In an open item&apos;s <strong>Units and yield</strong>, <strong>Suggest a typical yield</strong> asks
        Pepper what is usually usable of it once trimmed (a whole salmon about 55 to 60%). It is only a
        suggestion: tap <strong>Use</strong> to put it in the yield, then <strong>Save</strong>. The card then says the
        yield is Pepper&apos;s suggestion, not weighed here, until someone types their own figure. Weighing one before
        and after trimming gives your own figure.
      </P>
      <InfoBox type="tip">
        Ask Pepper &ldquo;read these recipes in&rdquo; with photos, a PDF, or a Word, Excel, PowerPoint or CSV file attached (or the recipe pasted),
        &ldquo;make a recipe for garlic butter: 400 g butter, 30 g garlic&rdquo;, &ldquo;use the burger to go recipe for
        take out&rdquo;, &ldquo;put 40 g of cheddar in the burger instead of 30&rdquo;, &ldquo;make the garlic butter
        live, I have checked it&rdquo; or &ldquo;how much of what we sell is costed?&rdquo;. Each change is shown on a card
        first; linking and changing a recipe can be undone.
      </InfoBox>
      <InfoBox type="tip">
        Ask Pepper &ldquo;what does the burger cost to take away at Soho?&rdquo;, &ldquo;which dishes on the lunch
        menu are over target?&rdquo;, &ldquo;which recipes aren&apos;t fully costed?&rdquo; or &ldquo;what goes into the
        cheese sauce?&rdquo;. Reports has <strong>Dishes over the target cost %</strong>, <strong>Dishes with no
        recipe</strong>, <strong>Recipe cost by venue</strong>, <strong>Recipes not fully costed</strong> and{' '}
        <strong>Uncosted dishes by sales</strong> (under Recipes and costing).
      </InfoBox>
    </section>
  )
}
