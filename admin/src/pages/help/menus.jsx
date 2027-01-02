// src/pages/help/menus.jsx
// The Help page's "Menus" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'menus'
export const label = 'Menus'
export const order = 310

// ── MENUS ────────────────────────────────────────
export function Section() {
  return (
    <section id="menus" data-help="">
      <H2>Menus</H2>
      <P>
        The <strong>Menus</strong> page is where your menus are made: sections (Starters, Curries)
        with dishes in them, each with a price and, if you like, a description and a photo. A menu
        shows on your website in the website&apos;s menu block, is sold online, on the kiosks and on
        the tills, and prints at any time.
      </P>
      <P>
        To give a dish (or a section) its photo, tap the picture box and pick one from Media, or
        drag a photo from your computer straight onto the box.
      </P>
      <P>
        Anyone who can manage Menus can also build and change menus by chat: attach a photo,
        PDF, Word or Excel file of a menu to <strong>Ask Pepper</strong> and ask it to make the menu, or ask it to
        change a price, add an allergen or put a section up 5%. See <strong>Pepper → Menus by
        chat</strong>.
      </P>
      <H3>A menu from a photo or PDF</H3>
      <P>
        <strong>From a photo or PDF</strong> on the Menus page (also the Menu step when setting up a new venue)
        makes a whole menu from the menu you already have. Add photos of each page (in order) or a PDF:
        choose files, drop them on the box, or take a photo on a tablet or phone. Up to 10 files, photos up to
        5 MB each and PDFs up to 10 MB. Optionally say what to know ("only the dinner pages; prices are for eat
        in"), then tap <strong>Read the menu</strong>; a long menu takes a minute or two.
      </P>
      <P>
        Pepper lists the sections and dishes it read with their prices, descriptions, allergens, dietary tags
        and options (sizes, extras). Check them: change a name or price, open a dish for its description, remove
        anything that isn&apos;t right, add a dish it missed, and give the menu a name and the venue it is for.{' '}
        <strong>Make the menu</strong> saves it as a draft, not published: check it in the menu editor, add
        photos, then publish it. Allergens and dietary tags are matched to the ones you already have (never
        added); options use your option groups where they match, or get a new group named after the menu. It
        needs Manage on Menus and Pepper switched on, and counts towards your AI allowance like a chat. A
        reading is only as good as the picture: check every price before publishing.
      </P>
      <H3>Publishing menu changes</H3>
      <P>
        Saving a menu saves a <strong>draft</strong>. Guests and staff keep seeing the{' '}
        <strong>live</strong> menu until you publish: the website, online ordering, the till,
        the Deliveroo menu file, cooking check dish buttons and the allergy check all use the
        live menu. So you can change several prices over a few days, check them, and put them
        all out at once.
      </P>
      <P>
        The <strong>Publish</strong> button sits next to Save at the top of a menu. Its small
        badge counts the saved changes that aren&apos;t live yet. Tap it to see{' '}
        <strong>What changes for guests</strong>: every new price, dish added and dish removed.
        With changes you haven&apos;t saved, it offers <strong>Save changes first</strong>. Then:
      </P>
      <DataTable
        head={['Button', 'What it does']}
        rows={[
          ['Publish now', 'The changes go live straight away. Open tills update within a few seconds. It then says where the menu is on, from Menu times: a new menu is off for the website until you put it on there. Deliveroo is separate: it changes when you upload the file.'],
          ['Publish later', 'Pick a date and time. The live menu stays as it is until then, and switches by itself at that time (within a minute). Use it for a planned price rise or a new season\'s menu. Changes you save after that are not in it: publish again for those. Cancel it takes it back before it goes live.'],
          ['See it printed', 'Prints the draft, so you can check it before guests see it. The link works for an hour.'],
          ['Undo these changes', 'Puts the live menu back into the editor and throws the unpublished changes away. Asks you to confirm first.'],
          ['Earlier versions', 'Every publish, newest first. See it prints an earlier one; Go back to this puts it into the draft (nothing goes live until you publish it).'],
        ]}
      />
      <P>
        A brand-new menu isn&apos;t on the website, online ordering or the till until its first
        publish. <strong>Show it to guests</strong> (in the menu&apos;s Settings) is part of the draft
        too, so hiding a menu also takes effect when you publish. A hidden menu is on no website
        page and can&apos;t be ordered from online, whatever Menu times has for it. Tills and kiosks leave it out too,
        unless a revenue stream names it.
      </P>
      <P>
        On the Menus list, each menu says <strong>Live</strong>, <strong>Changes not live</strong>,{' '}
        <strong>Not live yet</strong> or <strong>Goes live</strong> with the time that is set, and{' '}
        <strong>Hidden from guests</strong> when it is hidden. Print and Print allergens on the list
        print the live menu; in the menu editor they print the saved draft. The website&apos;s preview shows the
        draft too, so you can check a website change before publishing.
      </P>
      <P>
        Some things are not part of a menu&apos;s publish and change straight away: the
        allergen and diet tags (names, colours, badges), the allergy notice, print designs and
        which one prints, how an option group looks on kiosks (On kiosks, and its pictures), and
        dishes marked sold out for online ordering. An option group&apos;s names and prices do wait:
        change them on Menus &rarr; Dish options, then publish the menus that use the group.
      </P>
      <H3>Menu times</H3>
      <P>
        <strong>Menus &rarr; Menu times</strong> is the one place that says when each menu is on at a
        location, on the website (online ordering), the self-order kiosks and the tills. Pick the
        venue at the top. The line under the page&apos;s name says what is on now, and where. Each menu is a
        tile with its own times in words, and under them the three
        places, <strong>Website</strong>, <strong>Kiosks</strong> and <strong>Tills</strong>.
      </P>
      <DataTable
        head={['On the tile', 'What it does']}
        rows={[
          ['Its times', "The menu's own times: Set its times (or Change its times) opens the days, the times of day (for example lunch Monday to Friday 11:00 to 15:00, with more rows for other days or hours) and dates (From and Until, to change menus on a day: the old menu Until 31 May, the new one From 1 June). None set: any time. Tap Use these times, then Save menu times."],
          ['Website, Kiosks, Tills', "Menu's times: that place follows the menu's own times. Any time: on there all day, whatever the times say (drinks, a menu the tills always need). Own times: different times for that place only (dinner on the kiosks from 18:00); Change times edits them. Off: not on there at all (Off in Website takes it off online ordering)."],
        ]}
      />
      <P>
        Several menus can be on at once: each place then shows them all (lunch and drinks, their sections
        one after another). Menus on at the same time get a note under the tiles, not a refusal. A time that
        ends before it starts, or a date range that ends before it begins, says what is wrong and Save waits
        until it is fixed. <strong>Save menu times</strong> saves every menu on the page;{' '}
        <strong>Undo changes</strong> puts them back as they were. The website has
        the change at once, and tills and kiosks that are online straight away (any that missed it, at their next
        check for changes: Store tech &rarr; Device updates).
      </P>
      <P>
        On a <strong>till</strong>, the menus on now show by themselves, and change as their times do: at
        15:00 lunch goes and at 17:00 dinner comes. With no menu on (between lunch and dinner, say) the till
        shows every menu rather than none. Staff can show other menus with <strong>More &rarr; Menus</strong>
        (or the Menus button on the counter, or a Menus button in a till layout): tap the menus to show and
        Done. That pick stays until the menus on now change, then the till follows the menu times again;
        Follow the menu times goes back straight away. On a <strong>kiosk</strong>, a guest keeps the menus
        that were on when they started, so nothing changes under them; between menus the kiosk says
        &quot;Not taking orders right now&quot; and when it opens again (&quot;Orders start again at
        17:00.&quot;). Kiosk previews show every menu. Tills and kiosks show only the menus their revenue
        stream offers (Store tech &rarr; Revenue streams), at these times.
      </P>
      <H3>Sections and dishes</H3>
      <P>
        Tap <strong>Add a section</strong> (Starters, say), then <strong>Add a dish</strong> inside
        it. A dish has one price, or, sold in sizes or proteins, one or more <strong>option
        groups</strong> (made under Menus &rarr; Dish options) with prices of its own.
      </P>
      <P>
        Tap a dish to change it in the panel on the right. Tap a section&apos;s heading to change the
        section there too: its name, a line under it, a small picture, <strong>Make it stand
        out</strong>, printing, tax and the till. The heading says what is set. The parts you rarely
        need (Ordering, Till and tax, More details) are closed, and each says what it is set to.
      </P>
      <P>
        <strong>Deleting asks first</strong>: <strong>Delete</strong> at the foot of a dish&apos;s or
        section&apos;s panel, with <strong>Yes, delete</strong> and <strong>Cancel</strong>. A section
        says how many dishes go with it. <strong>Take off</strong> on a dish&apos;s option group asks
        only when you changed prices for this dish, because they go with it; the group itself stays on
        Dish options. After Yes it comes off the draft straight away; guests see the change only once
        you save the menu and publish it.
      </P>
      <P>
        Deleting a whole menu also takes it off <strong>Online ordering setup</strong> (with its menu
        times), every <strong>revenue stream</strong> that named it and the{' '}
        <strong>Deliveroo menu file</strong> settings. A revenue stream left with no menus shows
        every menu on its tills.
      </P>
      <P>
        To change the order of dishes, drag a dish by its grip (the dotted handle on the left
        of the row) up or down. A dish stays in its own section; to move it to another
        section, delete it and add it there. To put the sections in another order, tap <strong>Change their order</strong> under the last one. Tap <strong>Save changes</strong> to keep the new order.
      </P>
      <P>
        <strong>A dish&apos;s option groups</strong> (Options, in its panel)
        show as cards, closed at first: each says the group&apos;s name, how many options it has
        and how many prices you changed for this dish. Tap a group&apos;s name to open it and set
        this dish&apos;s prices; tap it again to close it. A price you changed says what it usually is,
        with <strong>Put back</strong> beside it. To give the dish another group, pick it in{' '}
        <strong>Add a group of options</strong>: it opens straight away.
        Drag a group by its grip to change the order: the till, kiosks and online ordering ask
        the groups in that order (flavour first, then dips). Save changes keeps the order;
        guests get it once the menu is published.
      </P>
      <P>
        <strong>Options on this dish only.</strong> Some dishes have options added to the dish
        itself rather than from an option group: the sample menus, menus made before option
        groups, and some imports. The dish&apos;s row says how many, and its panel lists them under{' '}
        <strong>Options on this dish only</strong>, above its option groups. Guests pick one, at
        its price, before any group. They are kept when you save. They can&apos;t be changed
        here; there are two buttons:
      </P>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li><strong>Turn into an option group</strong>: makes an option group with the same
          options and prices (on Menus &rarr; Dish options, named after the options, where you
          can rename it and use it on other dishes; guests still see the heading
          &ldquo;Choose&rdquo;). It goes first among the dish&apos;s groups. When a group with the
          same options already exists, the button says <strong>Use the option group</strong> and
          the dish uses that group, keeping its own prices. A meal deal that changed these
          options changes the group instead.</li>
        <li><strong>Remove</strong>: takes them off the dish, after asking. Guests then order it
          at its own price, so give it one if it has none.</li>
      </ul>
      <P>
        Both are part of the menu draft: Save changes keeps them. The new group itself is made
        straight away (it stays on Dish options even if you don&apos;t save).
      </P>
      <P>
        <strong>On a tablet or a phone</strong> the bar at the top has one <strong>Print</strong>{' '}
        button: tap it for Print, Print allergens and Design the print. Settings, Save and Publish stay
        beside it. On a phone a dish&apos;s or section&apos;s panel opens over the whole screen: close
        it with the cross.
      </P>
      <H3>Food, retail goods and services</H3>
      <P>
        A menu can sell more than food. In the menu&apos;s <strong>Settings</strong>, <strong>What it sells</strong> is <strong>Food and drink</strong> (every menu to start with),{' '}
        <strong>Retail goods</strong> (mugs, sauce bottles, gift cards) or{' '}
        <strong>Services</strong> (a cookery class, a private room). A section can sell something
        else than its menu, and a dish something else than its section: pick it in the
        section&apos;s or dish&apos;s panel, or leave it on <strong>Same as the menu</strong> /{' '}
        <strong>Same as the section</strong>. The most specific one wins, as with tax.
      </P>
      <P>
        Retail goods and services have no allergens, diet tags or calories, so a dish panel hides
        them when the dish isn&apos;t food. Anything already set is kept, and comes back if you
        switch the dish back to food. A section or dish that isn&apos;t food shows{' '}
        <strong>Retail</strong> or <strong>Service</strong> next to its name. The type is part of
        the menu, so a change goes live when you publish.
      </P>
      <P>
        What guests and staff see leaves retail goods and services out of allergens:
        Allergens by dish and the Allergy check don&apos;t list them, and on the till, kiosks, the
        website, online ordering and printed menus they show no allergens, diet tags or calories
        (a kiosk doesn&apos;t say &ldquo;No allergens listed&rdquo; for them). Pepper doesn&apos;t
        offer them as answers to allergy questions.
      </P>
      <P>
        Retail goods and services never go to the kitchen: on the till and kiosks they are sent
        with the order and paid for as usual, but no kitchen screen or ticket shows them, they
        get no course, and an online order&apos;s kitchen copy leaves them out. They aren&apos;t
        offered for food safety cooking checks either.
      </P>
      <H3>Product codes and barcodes</H3>
      <P>
        A dish&apos;s panel has <strong>Codes</strong>: a <strong>Product code</strong> (your own
        code, such as MUG-01) and a <strong>Barcode</strong> (the number under the bars on the
        packaging: 8, 12, 13 or 14 digits). Both are optional. A barcode with a wrong last digit
        shows in red, and the menu can&apos;t be saved until it is right; each code can be used once
        in a menu.
      </P>
      <P>
        For retail goods the panel also lists each option of the dish&apos;s option groups, so a
        T-shirt&apos;s Small, Medium and Large can each have their own product code and barcode.
      </P>
      <P>
        <strong>Scanning at the till:</strong> with a barcode scanner plugged into the till (one
        that types the code and presses Enter), scan the item on an open check and it is added,
        with its size or colour when the code belongs to one. If the item has other choices to
        make, its choices window opens. Codes go to the tills when the menu is published.
      </P>
      <H3>Menus or catalogues</H3>
      <P>
        A menu that sells retail goods or services is a <strong>Catalogue</strong>: the list on
        the Menus page marks it, and Pepper calls it that. The page, its title and the Menus link
        in the main menu say <strong>Menus</strong> when everything you sell is food,{' '}
        <strong>Catalogues</strong> when none of it is, and <strong>Menus &amp; catalogues</strong>{' '}
        when you have both. To fix the word, pick it in <strong>What you call them</strong> under the list. A Menus link you renamed yourself on the Side menu page keeps your name.
      </P>
      <P>
        <strong>In reports:</strong> Menu dishes have <strong>Type</strong> (food and drink, retail
        goods or services, as the menu works it out), and menus have <strong>Sells</strong>. Dishes sold reach
        them through their menu dish, so till sales can be grouped by type (Menu dish, Type).
      </P>
      <H3>Copying dishes, sections and options</H3>
      <P>
        <strong>Copy a dish</strong>: tap <strong>Make a copy</strong> at the foot of its panel. The copy goes just after it, named &ldquo;(copy)&rdquo;, with
        everything the dish has: price, description, photo, options with this dish&apos;s own
        prices, allergens and tags, till, tax and online settings, a combo&apos;s steps. Its panel
        opens so you can rename it.
      </P>
      <P>
        <strong>Copy a section</strong>: tap its heading, then <strong>Make a copy</strong> at the foot of its panel. The copy goes just after it with
        all its dishes, each keeping its own name; only the section is named &ldquo;(copy)&rdquo;.
        A meal deal in the section that offers a dish of the section, or the whole section,
        offers the copy&apos;s.
      </P>
      <P>
        <strong>Copy options from another dish</strong>: in a dish&apos;s panel, under Options, pick a dish from <strong>Copy the options of another dish</strong> (only dishes
        with option groups are listed). Its groups come over with that dish&apos;s prices; a
        group this dish already has takes those prices too, and its other groups stay.
      </P>
      <P>
        Copies are part of the menu draft: nothing is kept until <strong>Save changes</strong>,
        and guests see them once the menu is published. Translations aren&apos;t copied with a
        dish or section; the print designer lists the copies under Not placed yet.
      </P>
      <P>
        <strong>Copy an option group</strong>: on <strong>Menus &rarr; Dish options</strong>,
        tap the copy icon on a group. The copy, &ldquo;Name (copy)&rdquo;, is made straight away
        just after it with every setting and option (prices, pictures, words, levels, then ask),
        and opens so you can rename or change it. It isn&apos;t on any dish until you attach it.
        Translations of its options come with it.
      </P>
      <P>
        <strong>Where a section shows.</strong> In a section&apos;s panel, <strong>Where it
        shows</strong> has three choices. <strong>Everywhere</strong> is the usual.{' '}
        <strong>Print only</strong> keeps the section on printed menus but leaves it off your
        website and online ordering, for example a set menu you only hand out in the restaurant.{' '}
        <strong>Hidden</strong> takes it off printed menus too; it stays on this page so you can
        show it again later. The section heading says <strong>Print only</strong> or{' '}
        <strong>Hidden</strong>.
      </P>
      <DataTable
        head={['Field', 'What it does']}
        rows={[
          ['Calories', 'Optional kcal count shown next to the price on the website and printed menu. Leave it empty for dishes you haven\'t worked out yet.'],
          ['Picture (a section)', 'A small picture next to a section\'s title (e.g. a little flame for "Spicy", a leaf for "Vegan Specials"). Upload something roughly square — 64×64 or 96×96 px works well — it always displays small, no bigger than the heading text next to it, regardless of the source size.'],
          ['House favourite', 'Highlights the dish with the featured styling.'],
          ['Diet', 'Small coloured badges (vegan, gluten-free, spicy) shown next to the dish name. Tap one in the dish panel to switch it on or off.'],
          ['Allergens', 'One tile per allergen. Tap a tile to step through No, Contains, May contain and Can be left out. All three show the allergen\'s badge on the menu; Can be left out adds a small asterisk, explained in the allergy notice.'],
        ]}
      />
      <H3>Dish options</H3>
      <P>
        <strong>Menus &rarr; Dish options</strong> lists your option groups: what a guest picks with a
        dish, such as a protein, a size or a sauce. Make a group once and give it to any dish on any
        menu. Each line says what can be picked, how many, and what the price does. Tap one to open
        it, or <strong>New option group</strong>.
      </P>
      <DataTable
        head={['Part', 'What it does']}
        rows={[
          ['Name, for your team', 'For telling groups apart here and on the Menus page (Flavour x2).'],
          ['What guests see', 'The heading over its options, such as Choose your flavours: on kiosks, the ordering page, the website, printed menus, signage screens and the tills. Empty shows the name for your team. A new one reaches guests when the menu is published; translate it on Menu translations.'],
          ['What can be picked', 'Each option\'s name and price. Drag them into order. Picture, level and what it asks next opens the rest: two pictures and a line of words for kiosks, a level (0 to 5, like how hot it is), and another group to ask once it is picked (Steak, then Cooking).'],
          ['How it is picked', 'At least and at most. At least 0 means nobody has to pick. An option\'s price is the dish\'s price (a protein, a size) or is added to the dish (extras).'],
          ['The same option can be picked more than once', '2 x Extra cheese: each tap adds one, a minus takes one off, each one is charged and counts towards "at most". Tickets and receipts show 2 x Cheese.'],
          ['Wait behind a button, don\'t open by itself', 'Only for a group nobody has to pick from. It waits behind a "+ Extras" button, so guests who don\'t want extras aren\'t shown them.'],
          ['On the till', 'Offer No, Light, Extra and On the side, for toppings and sauces.'],
          ['On kiosks', 'How this group looks on every kiosk. As the design says is the usual.'],
          ['Recipe and stock', 'What a pick does to the dish: changes its recipe (Make it vegan, No bun), adds a side with a recipe of its own (a dip pot, fries), or adds to the recipe (extra cheese).'],
        ]}
      />
      <P>
        <strong>Save</strong> waits while something is missing and says what: a name, or an &ldquo;at
        most&rdquo; lower than the &ldquo;at least&rdquo;. <strong>Delete this group</strong> asks
        first: every dish that has it loses it.
      </P>
      <H3>Combos</H3>
      <P>
        A combo is a menu item like any other (in any section, with its own price, description and
        photo) that is put together in steps: for example Main, Side, Drink, then an optional sauce
        pot. Open a dish and, right under its name, set <strong>What it is</strong> to{' '}
        <strong>A combo</strong> (A dish is the usual).
        The price is the combo&apos;s own price, and it can be £0 when every choice carries its own
        price. Tap <strong>Add the steps</strong> (later, <strong>Change the steps</strong>) to build it:
      </P>
      <DataTable
        head={['Setting', 'What it does']}
        rows={[
          ['Name', 'What the guest is choosing, e.g. "Choose your side". Steps go in order; drag the grip to move one.'],
          ['How many are picked', 'At least and at most. At least 0 means nobody has to.'],
          ['What can be picked', 'Dishes from this menu; A whole section offers every dish in it (dishes added later too); Something not on the menu is typed in just for this combo (e.g. Surprise toy), with a kitchen name if you like. It needs a name: with a price and no name, Save waits and says which combo. Each can add to the price (e.g. Shake 1.50).'],
          ['When it is asked', 'Always, or only when something is picked in an earlier step, e.g. Sauce pot only with Fries. Change that pick and the step (and what was picked in it) goes.'],
          ['The same thing can be picked more than once', 'e.g. 2 x Cola. Each one counts towards "at most".'],
          ['With one thing to pick, pick it and move on', 'A step with only one choice is filled in for the guest and skipped (its dish\'s own options are still asked).'],
          ['Wait behind a button, don\'t open by itself', 'Only for a step nobody has to pick from: it waits behind a "+ Sauce pot" button.'],
          ['On kiosks', 'How the choices show, and whether the picks\' pictures go on the combo\'s photo.'],
        ]}
      />
      <P>
        A dish picked in a step keeps its own option groups unless you change them for the deal
        (see Options in a meal deal below): a burger still asks for its cooking or extras, at the
        dish&apos;s extra prices. Its size or protein (options that set the dish&apos;s price)
        don&apos;t change the combo&apos;s price; only extra charges do. A combo can&apos;t be a
        choice in another combo. Dishes switched off for online ordering can still be a
        combo&apos;s choice.
      </P>
      <P>
        <strong>When it is used.</strong> <strong>When it is picked</strong>: its own button, or <strong>Make it a combo</strong> on a dish already on a till order. <strong>By itself too</strong>: it also applies when an order has its dishes as separate items, on
        the till and online, whenever that makes the order cheaper. The items stay as they were
        entered; the check or basket shows them as &ldquo;In Burger meal&rdquo; and the saving as
        a line (&ldquo;Burger meal &minus;£3.50&rdquo;). It is checked again whenever the order
        changes.
      </P>
      <P>
        On the website, printed menus and signage screens a combo shows like a dish: its name,
        description and price, with <strong>from</strong> when choices can cost more (the panel
        says &ldquo;Menus show it as from £11.00&rdquo;). The steps only appear when ordering, and on a
        signage screen set to <strong>How to order (steps)</strong>. The panel lists anything that
        stops a combo working, for example a step with no choices.
      </P>
      <InfoBox type="info">
        Promotions also has a <strong>Meal deal</strong> kind: a set price when a basket happens to
        hold a starter, a main and a drink, online only. A combo is a menu item of its own with
        steps, on the till and online; an automatic combo also finds its dishes as separate items.
      </InfoBox>
      <H3>Options in a meal deal</H3>
      <P>
        In a combo&apos;s steps, each dish or section has <strong>Its options in this combo</strong> under its name: what that dish asks inside the deal,
        one option group at a time. The dish stays the menu&apos;s dish, so its kitchen stations,
        allergens, photo, sold out and (later) stock still follow it; only what the guest is asked
        changes. The line under the button says what is changed (&ldquo;Flavour: 3 of 4, choose 1 to 2. Dip: not asked&rdquo;), or <em>As on the dish</em>.
      </P>
      <DataTable
        head={['For each group', 'What the deal asks']}
        rows={[
          ['As on the dish', 'What the dish asks on its own (the usual).'],
          ['Don\'t ask', 'Not asked in the deal, e.g. no dip question for the meal\'s wings.'],
          ['Only some', 'Untick an option to leave it out of the deal, e.g. three of the four flavours. At least one stays.'],
          ['Another group', 'A group from Dish options asked instead, e.g. Meal sauce (free ketchup, or mayo +20p) in place of the fries\' own sauces. Copy ... for this combo copies the dish\'s own group and asks the copy: change the copy\'s options and prices on Dish options (the link at the top opens it beside this), and the dish on its own keeps its group.'],
          ['At least, at most', 'Inside the deal, e.g. up to two flavours in the meal while the wings on their own take one. Leave it on As the group to keep the group\'s own.'],
          ['What they add to the price', 'Tap to open it: a box per option the deal asks, for what that option costs on top of the deal\'s price, e.g. Atomic +0.50 or Large +2.00 in the meal. Empty is as on the dish: an option that adds to the dish\'s price keeps its own charge (shown greyed in the box), and an option that sets the dish\'s price (a size, a flavour) costs nothing extra, because the deal\'s price replaces the dish\'s. 0.00 makes an option free in the deal, e.g. a sauce that costs 20p on its own.'],
        ]}
      />
      <P>
        <strong>In the combo:</strong> under each group shows what will be asked. A choice offering a
        whole section changes every dish in it that has that group. Prices follow what is asked: an
        option left out can&apos;t be picked, and another group charges its own prices. The changes
        belong to the combo: they are saved with the menu and go live when it is published, on the
        kiosk, the till and online ordering alike, and kitchen tickets show each part with what was
        picked. <strong>Make it a combo</strong> on the till keeps only the picks the deal asks for.
        An automatic combo only counts a dish ordered on its own when the deal could have asked it
        that way: with three of the four flavours, wings ordered with BBQ don&apos;t make the deal,
        while a dip the deal leaves out simply stays on the wings at its own price. A group later
        taken off the dish drops out of the deal the next time the menu is saved.
      </P>
      <P>
        <strong>Extra charges.</strong> The deal&apos;s own charge for an option shows beside it on the
        kiosk, the till and online ordering (&ldquo;Atomic +£0.50&rdquo;), is added to the meal&apos;s
        price when picked, and is on the line and the receipt. The window&apos;s <em>In the combo</em>{' '} line lists the charges, and the line under the button names them (&ldquo;Flavour: 3 of 4, Atomic
        +£0.50&rdquo;). A menu that has any deal charge shows the meal as <strong>from</strong> its
        price. A step that picks itself (one choice) shows its choice&apos;s extra charge beside{' '}
        <em>Included</em> on the till and online, e.g. <em>Included · +£1.00</em>.
      </P>
      <P>
        <strong>One option left.</strong> When a group the deal changes is left with a single option
        and something has to be picked from it (Only some down to Lemon pepper, say, in a flavour
        group that asks for one), the deal picks it for the guest: the kiosk, the till and online
        ordering don&apos;t ask it, but it is on the line, the kitchen ticket, the meal&apos;s picture
        and the price (an extra charge on that option still applies). The window says{' '}
        <em>always Lemon pepper. Guests aren&apos;t asked</em>, and the line under the button says{' '}
        <em>Flavour: always Lemon pepper</em>. A dish left with nothing to ask gets no page of its own
        on the kiosk. An optional group left with one option (a dip they might not want) is still
        asked, as yes or no: set at least 1 to always include it without asking (for a
        group that can be picked more than once, the same number at least and at most, e.g. 2 to 2 for
        two Ranch dips). An option that opens a question of its own (Steak, then how it&apos;s cooked)
        is still asked.
      </P>
      <H3>Allergen and diet tags</H3>
      <P>
        <strong>Menus &rarr; Allergen and diet tags</strong> has two lists.{' '}
        <strong>Allergens</strong> starts with the 14 allergens UK law says you must be able to tell
        guests about (celery, gluten, crustaceans, eggs, fish, lupin, milk, molluscs, mustard, nuts,
        peanuts, sesame, soya and sulphites); one you added yourself says <strong>Your own</strong>.
        If any of the 14 are missing, the page says which and offers to add them.{' '}
        <strong>Diet tags</strong> are the rest: vegan, gluten-free, spicy and so on. Tap a tag to
        change its name, the letters on its badge or its colour, and drag the grips to change the
        order the badges show in (diet tags come before allergens on the menu).
      </P>
      <P>
        A dish either has a diet tag or not. An allergen has one of four settings for each
        dish: <strong>Contains</strong>, <strong>May contain</strong> (for example a risk of
        cross-contact), <strong>Can be left out</strong> (the dish has it but the kitchen can
        make it without), or No (the dish doesn&apos;t have it). On the website, the
        printed menu, the dietary list and online ordering the first three look the same, the
        allergen&apos;s badge, except that Can be left out adds a small asterisk, explained by the
        allergy notice (below).
      </P>
      <P>
        If you had your own tag for an allergen before, for example &ldquo;N&rdquo; for nuts,
        it was turned into that allergen, so dishes kept their badge. If you end up with two tags
        for the same thing, open the one you don&apos;t want, tap{' '}
        <strong>Its short code, or join it to another tag</strong> and pick the one to keep: every
        dish moves onto it and the old one is deleted. A dish that had both keeps the stronger setting:
        Contains before May contain, May contain before Can be left out.
      </P>
      <P>
        You can change an allergen&apos;s code, or join two allergens, while menus are live: guests,
        the till, the kiosk and the signage screens go on showing it on the same dishes, and there is
        nothing to publish again. A code one tag had can&apos;t be given to another afterwards,
        because menus published before still use it.
      </P>
      <P>
        <strong>When an allergen can&apos;t be deleted.</strong> An allergen that is on a menu guests
        see now, or on one set to go live, stays until it is off them, and so does one you try to
        join to a dietary tag. The page names the menus. Take the allergen off those dishes in
        Allergens by dish, publish, then delete it; or join it to another allergen.
      </P>
      <P>
        <strong>Keeping a tag off menus.</strong> Open a tag and set <strong>On your menus</strong> to{' '}
        <strong>Left off</strong> when guests don&apos;t need its badge, for example the Gluten allergen
        when your dishes already show a Gluten-free tag. It is then left off the website, printed
        menus and their keys, the dietary list and online ordering. You still set it on dishes as
        usual, and it still shows in the Allergens by dish page, the allergy check and the menu editor,
        so staff can answer allergy questions. The list marks it <strong>Left off menus</strong>, and Allergens by dish and the dish panel show a crossed-out eye next to it.
      </P>
      <P>
        <strong>The allergy notice.</strong> <strong>The allergy notice under your menus</strong>, at the
        foot of the same page, is what guests read. One notice is used everywhere, and what guests see
        shows beside it as you type:
      </P>
      <DataTable
        head={['Setting', 'What it does']}
        rows={[
          ['Title, What it says', 'Your own words, for example "Allergies & Diet" and "Please tell us about any allergies before you order." An empty title shows none.'],
          ['Badges it explains', 'Tap a badge to put it in the key under the notice, or leave it out. All and None do a whole list at once. A tag left off menus isn\'t offered.'],
          ['Each menu explains', 'Only the ones its dishes use, or All of them, whatever the menu.'],
          ['What the * means', 'The asterisk is on a dish that can be made without an allergen, for example "Ask us to leave it out". It can\'t be empty.'],
          ['One more line, on online ordering only', 'Followed by the venue\'s phone number when it has one. Empty for none.'],
        ]}
      />
      <P>
        <strong>Save</strong> applies it, <strong>Undo the changes</strong> goes back. Where it shows:
      </P>
      <DataTable
        head={['Where', 'How']}
        rows={[
          ['Printed menus', 'Add an Allergy notice note to the menu (Notes at the foot, on the menu\'s page). It prints the notice and its key; it no longer has words of its own. In the menu designer, the Footer notes block prints it the same way, and the Allergen key block prints only the key.'],
          ['Dietary list', 'At the bottom of the list. With "Only the ones its dishes use", the key follows the dishes you tick under Choose dishes.'],
          ['Website menu block', 'Under the menu, on by default. Untick "Show allergen notice" in the block settings to leave it off (the asterisk note still shows when a dish needs it).'],
          ['Online ordering', 'Under the menu, followed by the online ordering line.'],
        ]}
      />
      <InfoBox type="tip">
        Dishes, sections and notes save as one menu: tap <strong>Save changes</strong> at the top when you
        have finished.
      </InfoBox>
      <H3>Printing</H3>
      <P>
        Every menu has a printable version: <strong>Print</strong>, on the list or at the top of the
        menu (also linked from the bottom of the menu on your website). It prints from the browser, on
        the paper you choose.
      </P>
      <P>
        <strong>How it prints.</strong> Under <strong>Settings</strong> on a menu, <strong>Printing</strong>{' '}
        has the paper and which way round, the columns, the <strong>size of the words</strong> (80% to
        130%), the <strong>margins</strong>, what stands at the top of the later pages, whether the{' '}
        <strong>foot repeats on every page</strong> (allergy notice, notes and the last line),{' '}
        <strong>page numbers</strong>, <strong>Keep every section in one piece</strong>, and how many of{' '}
        <strong>a dish&apos;s options</strong> go on a line (1, 2 or 3): with 2 or 3, options such as
        Chicken, Prawns and Beef sit side by side with their prices, which saves space on long menus.
        In a section&apos;s panel, <strong>Printing</strong> says whether it follows the section before
        it, starts <strong>in a new column</strong> or <strong>on a new page</strong>, and whether to
        keep it in one piece.
      </P>
      <P>
        <strong>Your name on the print.</strong> The header prints the menu&apos;s name and,
        beside it, your <strong>Brand name</strong> (Brand &amp; theme, Name and logo,
        Brand name), or your account name when the Brand name is empty. A menu for one location
        adds that location&apos;s address and phone, but still prints your Brand name, even when
        the location has its own name on the website. Change the Brand name and printed menus
        use the new name from then on, without publishing the menu again; menus already printed
        on paper keep the old one.
      </P>
      <P>
        The print page shows each printed sheet separately and says at the top how many
        pages there are. If a page is too long for one sheet it is marked in red with how
        much too long it is. Fix it by starting a section on a new page, letting a long
        section split, or making the font smaller. Otherwise that page runs onto an extra
        sheet without its header and footer. The check needs a window wide enough to show
        the page at full size.
      </P>
      <P>
        Dietary tag colours, highlighted sections and house favourites keep their background
        colour on paper and in a saved PDF, even with the print dialog's &ldquo;Background
        graphics&rdquo; option off. The cream page background does not print, which saves ink.
      </P>
      <H3>Allergens by dish</H3>
      <P>
        <strong>Menus &rarr; Allergens by dish</strong> shows every dish of one menu as a row, the
        allergens as the first columns and the dietary tags after them. Pick the menu at the top
        and use the search box to find a dish by name. Tap an allergen box to step through{' '}
        <strong>Contains</strong> (the badge), <strong>May contain</strong> (the badge
        outlined on a pale background), <strong>Can be left out</strong> (the badge with an
        asterisk) and back to empty; the key above the table shows the three. Tap a dietary box
        to switch the tag on or off. Changed boxes get an amber outline, and
        nothing is stored until you tap <strong>Save</strong> (it says how many dishes you
        changed). <strong>Undo changes</strong> puts everything back. You can&apos;t switch menu while
        there are unsaved changes, and leaving the page asks first.
      </P>
      <H3>Publishing allergen changes on their own</H3>
      <P>
        Saving here changes the menu&apos;s draft, like the menu editor: guests, the website, tills,
        kiosks and signage screens keep showing the published menu until it is published again. To
        put allergens live straight away without publishing anything else, tick{' '}
        <strong>Publish allergen changes to all menus</strong> beside Save (the tick is
        remembered on that device). Save then says <strong>Save and publish</strong>, and after
        saving it publishes the allergens and dietary tags of every menu: the one you are on and
        any other menu with allergen changes saved earlier. Nothing else goes live: new prices,
        renamed dishes, new dishes and other changes waiting on those menus stay unpublished
        until you publish the menu from the Menus page. A green note says which menus were
        published and how many dishes changed.
      </P>
      <P>
        When allergen changes are saved but not live on some menus, an amber note above the table
        lists them, with a <strong>Publish allergen changes</strong> button that publishes them
        without anything else. A menu that has never been published has nothing live, so its
        allergens go live when the whole menu is first published (the note names it). If a menu
        has a publish scheduled for later, it gets the new allergens too, at the same time and
        with the rest of it unchanged, so the old allergens never come back when it goes live
        (its publishing history shows the earlier scheduled publish as cancelled and a copy marked
        &ldquo;allergens updated&rdquo;).
      </P>
      <P>
        The columns are your tags from Menus &rarr; Allergen and diet tags. A setting here is
        the same one the dish panel in the menu editor shows, and the same badge the dish shows
        on the website, the printed menu and the dietary list.
        Sections hidden on the website or everywhere still show here, marked as hidden. If the
        same menu is open in the menu editor, save one before changing the other, or the later
        save puts back the tags it loaded.
      </P>
      <H3>The Allergy check page and who can look things up</H3>
      <P>
        With a guest waiting, open <strong>Allergy check</strong> (main menu, under Service) and tap what
        they can&apos;t have. The dishes of the menu guests are served sort themselves into up to four lists:
      </P>
      <DataTable
        head={['List', 'What it means']}
        rows={[
          ['No peanuts recorded (or whatever you tapped)', "Other allergens are recorded on these dishes, but not this one."],
          ['Only if the kitchen leaves something out', "It can be made without it. The dish says what to ask for: Ask for it without peanuts."],
          ['Check first', "Nothing is recorded on these dishes at all, or on one inside a combo. They may have none, or nobody has filled them in. Each says what to check."],
          ['Not for this guest', "It contains it or may contain it, and the dish says which."],
        ]}
      />
      <P>
        Under <strong>What do they need?</strong>, tap a diet once for dishes marked with it (Must be) and twice
        for dishes not marked with it (Must not be). Search finds one dish and says what is recorded on it;
        tap a dish with an arrow for its description. What you tapped stays when you pick another menu:{' '}
        <strong>Next guest</strong> clears it. Sections hidden everywhere are left out.
      </P>
      <P>
        Allergens are recorded on a dish, not on what a guest picks with it. A dish with choices (a sauce, a
        protein), and a combo with a dish like that in it, says <strong>Its options aren&apos;t checked: ask the
        kitchen</strong>, whatever list it is in.
      </P>
      <InfoBox type="warn">
        The page never says a dish is safe. It only shows the tags recorded on each dish: check recipes and
        suppliers before confirming an allergy.
      </InfoBox>
      <P>
        Allergy check has its own permission, <strong>Allergy check</strong>, in
        Roles and access, so front-of-house staff can answer a guest&apos;s allergy question without
        access to Menus: every built-in role has it, and custom roles were given View. The same permission
        decides who sees the dashboard widget, the Overview tile, the phone&apos;s Allergy check tile and
        Pepper&apos;s answers to allergy questions. Changing a dish&apos;s allergens stays on Allergens
        by dish, which needs Menus.
      </P>
      <InfoBox type="tip">
        Add an <strong>Allergy check</strong> widget to an H&amp;S dashboard, or its tile to the
        Overview, so front-of-house staff can answer allergy questions without editing anything.
        It asks as the page does: tap <strong>Allergens &amp; diet</strong>, then what the guest
        can&apos;t have (tap it again to take it off), and <strong>Show dishes</strong>. What you
        tapped stays under the search, for example &ldquo;No milk recorded&rdquo;: tap one to take it
        off, or <strong>Next guest</strong> to clear them all. Dishes with it, or that may contain it,
        are left out of the list, and the line above it says how many there are to avoid. A dish the
        kitchen can make without it says &ldquo;Ask for it without milk&rdquo;; one with nothing
        recorded says &ldquo;Check first. No allergens recorded on it.&rdquo; Tap a dish to see its
        tags written out in full, grouped Contains, May contain, Can be left out and Dietary.
      </InfoBox>
      <P>
        On a phone, open the Ops app (<strong>/mobile</strong>) and tap{' '}
        <strong>Allergy check</strong>. Pick the menu and search a dish; the menu and search box
        stay at the top while you scroll. Tap <strong>Allergens &amp; diet</strong> and tap what the
        guest can&apos;t have: each one shows under the search (for example &ldquo;No milk
        recorded&rdquo;) and stays when you pick another menu. Tap a dish to see its description and
        every tag by name. The phone remembers the last menu you picked.
      </P>
      <H3>Dietary list</H3>
      <P>
        Tap <strong>Print allergens</strong> on the menus list, or at the top of a menu (under{' '}
        <strong>Print</strong> on a tablet or a phone), for a simple sheet listing every dish in one column and its allergen
        and dietary badges, as icons only, in the second, grouped by section. A key under the
        list says what each icon used on it means, and what the asterisk means if a dish has an
        allergen that can be left out. It prints portrait on the menu's paper size and runs onto
        more pages when the menu is long. Sections set to hide everywhere are left out.
      </P>
      <P>
        To print only some dishes, tap <strong>Choose dishes</strong> at the top of the list,
        untick the dishes you don't want (tap a row or its tick box), then tap{' '}
        <strong>Done</strong>. <strong>Tick all</strong> and <strong>Untick all</strong> help with
        long menus. The top bar says how many dishes are in the list, a section with no ticked
        dishes is left out, and the key only shows icons that are used. Your choice is
        remembered on that device, and a dish added to the menu later is included until you
        untick it.
      </P>
      <H3>Designing the print yourself</H3>
      <P>
        For full control, open <strong>Menus → Menu print designer</strong>: it lists every menu
        with its designs, says which one prints, and opens the designer on the menu or design you
        tap. Or open a menu and tap{' '}
        <strong>Design the print</strong> (save the menu first). The designer&apos;s back button goes
        to wherever you came from. Tap <strong>Start designing</strong>. Each page is a grid, and you place
        everything on it yourself: the menu header, section titles, whole sections, single
        dishes, text, images, lines, the footer notes, the allergen key and page numbers.
      </P>
      <DataTable
        head={['To', 'Do this']}
        rows={[
          ['Add something', 'Drag it from the list on the left onto a page, or tap + to add it to the page marked "adding here".'],
          ['Move it', 'Tap it to select it (blue outline), then drag (a mouse can drag straight away, photos included). It snaps to the grid, and can be dragged onto another page.'],
          ['Add a photo from your computer', 'Drag it onto a page: onto an image block to replace its picture, anywhere else to add an image block there. It goes into Media too.'],
          ['Resize it', 'Drag the blue corner of the selected block, or use the Across / Down / Width / Height buttons on the right.'],
          ['Make it the right height', 'Tap "Fit height to content". New blocks size themselves when you drop them.'],
          ['Place a whole section', 'Use "Title and dishes". Its dishes flow inside the block (choose 1 to 4 columns). A dish you place on its own is left out of it, so you can pull a dish out and put it somewhere else.'],
          ['Repeat a section heading', 'Add the section\'s "Section title" again on the next page, and type something like "(continued)" in "Text after the title".'],
          ['Repeat on every page', 'Select the block and tick "Show on every page", e.g. a header, footer or page number. Tick "Hide repeated blocks on this page" on a page (a cover, say) to leave them off it.'],
          ['Change the name in the header', 'The Menu header block prints your Brand name beside the menu\'s name. Select it to see which name it uses ("Using your brand name: One Thai", or your account name when the Brand name is empty), and change it on the Brand & theme page.'],
          ['Change paper, margins or the grid', 'Page setup at the top: A4 or A3, landscape or portrait, margins, 6 / 12 / 24 columns, row height and the text size for the whole menu.'],
          ['Design a folded menu', 'Page setup > Folded sheet: "Fold left | right" or "Fold top / bottom", and the gap at the fold (for example 10 mm). The page splits into two halves with a striped FOLD strip between them. Blocks snap to either side of the gap and new blocks are kept off it; a block can still stretch across both halves. Tick "Print a fold line" for a faint dashed line to fold along.'],
          ['Put variant options side by side', 'Page setup has "Variant options per row" (1, 2 or 3) for every dish. A dish block, or a section showing its dishes, can pick its own number or use the default.'],
          ['Change the fonts', 'Page setup > Fonts: one font for headings and prices, one for text, one for the handwritten lines (taglines, handwritten text). Any font from the website builder can be used. "Use website fonts" copies the headings and text fonts from the Brand & theme page; "Standard fonts" goes back to the usual three.'],
          ['Change the colours', 'Page setup > Colours: the text, the prices, lines and handwriting (the menu\'s own colour unless you pick one), and the descriptions. The paper stays cream. Make a look fills in the fonts and colours from a picture and a few words (see Website Builder, Make a look from a picture); Standard colours goes back.'],
          ['Choose which footer notes print', 'Select the Footer notes block and untick "Show all notes", then tick the notes you want in that spot. Put a second Footer notes block elsewhere to print the others there. With "Show all notes" ticked, notes you add to the menu later appear automatically; with your own pick, they don\'t until you tick them.'],
          ['Make another design for the same menu', 'Use the Designs bar under the top bar. "Copy" starts a new design from the one open (handy for an A3 poster and an A5 table card of the same menu); "New design" starts a blank one in your brand\'s fonts and colours. Name it in the panel on the right (with nothing selected) and tap Save. Tap a design\'s name to open it; save or undo your changes first.'],
          ['Choose which design prints', 'Open the design and tap "Use this design for printing" in the panel on the right. The design used for printing has a Printing badge. "Use the automatic layout instead" goes back to the automatic layout.'],
          ['Give one block its own font', 'Select it and pick a font under Look > Font. Everything in that block uses it. "Use the menu fonts again" undoes it.'],
        ]}
      />
      <P>
        The list on the left shows every dish that is not on the page yet, so a dish you add to
        the menu later shows up there. The design stays linked to the menu: names, prices,
        descriptions and allergens always come from the menu, so editing a price there
        changes the print too. A red line along the bottom of a block means its text is cut
        off; an orange outline means two blocks overlap.
      </P>
      <P>
        A section set to <strong>Hidden</strong> doesn't print and isn't listed on
        the left; a block you had already placed for it stays on the page with a note, and
        prints nothing.
      </P>
      <InfoBox type="info">
        Nothing changes until you tap <strong>Save</strong>. Your first saved design is used
        for printing: the menu's Print button and the <strong>Open as printable PDF</strong>{' '}
        link on your website both use it. Later designs are saved without changing what
        prints until you tap <strong>Use this design for printing</strong>. To delete a
        design, open it and use <strong>Delete this design</strong> at the bottom of the
        panel on the right; if it was the one used for printing, printing goes back to the
        automatic layout. What a menu&apos;s Settings say under Printing only applies to the
        automatic layout.
      </InfoBox>
      <H3>Writing a printed menu's words with Pepper</H3>
      <P>
        In the Menu print designer, Pepper can write the words you type yourself: the text blocks
        and the footer line. You say what you want; Pepper writes it onto the pages; you check it
        and save it, or put your own words back. You need Menus Manage, Pepper must be on for your
        group (Pepper &gt; Settings), and your role needs Pepper too.
      </P>
      <ul className="list-disc ml-5 space-y-1.5 text-sm text-muted-foreground mb-4">
        <li>
          <strong>Write with Pepper</strong>, in the bar at the top, writes every text block and
          footer line in the design, on every page and on the blocks shown on every page. Ask for
          less and Pepper changes less: &quot;make the footer friendlier&quot; leaves the rest as it is.
        </li>
        <li>
          Empty boxes are left alone unless you tick <strong>Also fill empty boxes</strong>. An
          empty footer line prints the menu&apos;s own line, so Pepper is shown that line.
        </li>
        <li>
          <strong>Write this with Pepper</strong>, under the words of a text block or a footer line
          (tap the block to open it on the right), writes that block alone, even an empty one. Once
          Pepper has written it, the button reads <strong>Write it again with Pepper</strong>.
        </li>
        <li>
          Say what you want in the box, up to 500 characters, for example &quot;a line about our
          Sunday roast&quot; or &quot;shorter&quot;. The quick words <strong>Friendlier</strong>,{' '}
          <strong>Shorter</strong>, <strong>More formal</strong> and <strong>Fix the spelling</strong>{' '}
          add their sentence to the box. Then press <strong>Write it</strong>.
        </li>
        <li>
          While Pepper writes, the design can&apos;t be changed and Save is off. <strong>Stop
          waiting</strong> gives it back to you: Pepper&apos;s answer is then not put in, but it still
          counts towards the AI allowance.
        </li>
        <li>
          Pepper&apos;s words go onto the pages as changes not saved yet. A line under the top bar
          says what Pepper wrote, with a note for any box it kept as it was and why. A red line
          along the bottom of a block means the new words don&apos;t fit: make the block taller or
          tap <strong>Fit height to content</strong>.
        </li>
        <li>
          <strong>Undo Pepper&apos;s words</strong> puts your words back. It works until you save,
          open or discard a design, start a new one, Pepper writes again or you close the line with
          its X. If you changed things after Pepper wrote, Undo takes those changes out too.
        </li>
        <li>
          Saving changes this printed design at once. It doesn&apos;t wait for the menu to be
          published.
        </li>
      </ul>
      <P>
        Pepper writes words, nothing else. Dish names, prices, descriptions and allergens come from
        the menu, and Pepper never changes them, never moves, adds or removes a block, and never
        changes the header, pictures or the look. It is not given your prices, your address or your
        phone number. A box keeps your words, with a note that says why, when Pepper&apos;s words
        are empty or too long, or add a price, an amount, a phone number or a web or email address
        that isn&apos;t in the design, the menu or what you asked for, or an allergen or diet word
        (gluten, vegan, any word ending -free, &quot;free from&quot; or one of your own dietary
        tags) that the box and what you asked for don&apos;t already have. To have Pepper mention
        one, say it in what you ask for.
      </P>
      <H3>Deliveroo menu file</H3>
      <P>
        <strong>Menus &rarr; Deliveroo menu</strong> updates the menu file Deliveroo gives you
        (the bulk-management CSV) from your menus here, so prices, VAT, descriptions,
        allergens and calories on Deliveroo match what you sell, without typing them into the
        spreadsheet by hand. Pick the venue at the top; each venue has its own settings and
        matches, because each Deliveroo site has its own file.
      </P>
      <DataTable
        head={['Step', 'What to do']}
        rows={[
          ['1. Get the file', 'In the Deliveroo Hub go to Menu, Menu Manager, Bulk management and download the menu file (a CSV). Keep that file: Deliveroo can\'t undo an upload.'],
          ['2. Open it here', 'Tap the box on the page and choose the file, or drop it there. A copy you saved from Excel (.xlsx) works too. The file stays in this browser tab only.'],
          ['3. How it is filled in', 'Tap Change: which menus the dishes come from, the price (the menu price plus a %, rounded up or to the nearest 1p, 5p, 10p, 50p or £1), what is filled in, and which allergens are sent. Tap Save. After the first time it is one line.'],
          ['4. Match the items', 'Each Deliveroo item shows the dish it is filled from, its price now and before, and what else changes. To match shows the ones with no dish yet: tap It is ... for the closest name, or choose the dish.'],
          ['5. Save the matches', 'Keeps each item\'s dish and your own values, so next time the same file (or a newer one) opens matched.'],
          ['6. Download it', 'File for Deliveroo is the one to upload, in the Hub under Menu, Menu Manager, Bulk management. Excel, to edit gives the same rows as a spreadsheet you can change and open here again.'],
        ]}
      />
      <P>
        Each item is matched to a dish by name. It says how: <strong>Matched by name</strong>{' '}
        (the names are the same, apart from things like &ldquo;Can&rdquo; or &ldquo;330ml&rdquo;
        or a name in brackets), <strong>To match</strong> (close names),{' '}
        <strong>No dish yet</strong>, <strong>Left as it is</strong> (you chose to leave it alone) and{' '}
        <strong>Its dish is gone</strong> (the saved dish was deleted from the menu). One you chose, or
        saved before, says nothing. An item with no dish is left exactly as Deliveroo has it. Show only
        those <strong>Changing</strong>, <strong>To match</strong> or with <strong>Problems</strong>, or
        find one by name.
      </P>
      <DataTable
        head={['Filled in', 'With']}
        rows={[
          ['Delivery price', 'The dish\'s menu price plus your %, rounded as set. A dish priced only by its options (e.g. Chicken, Prawn, Tofu) uses its cheapest option.'],
          ['VAT rate', 'The dish\'s tax for the order type picked under How it is filled in (Delivery to start with), and the revenue stream if you pick one: see Tax, Order Types & Streams. Deliveroo takes 0, 5, 12.5 or 20.'],
          ['Description', 'The dish description.'],
          ['Allergens', 'The dish\'s allergens, sent as Deliveroo\'s codes.'],
          ['Calories', 'The dish\'s calories (kcal).'],
          ['Name, In-store price, Dietary, Energy (kcal)', 'Off to start with; tick them under What is filled in from the menu.'],
        ]}
      />
      <P>
        Something empty on your menu never clears what Deliveroo has: a dish with no description
        leaves Deliveroo&apos;s description in place. What this page doesn&apos;t fill in (PLU,
        barcodes, nutrition, max quantity and so on) is written back exactly as it was, and
        the item numbers, order and columns stay the same.
      </P>
      <P>
        Tap an item to open it. For each thing you can use <strong>Our menu</strong>, keep{' '}
        <strong>Deliveroo&apos;s</strong>, or <strong>Type it</strong>. <strong>Change these
        prices</strong> raises or lowers the delivery price of every item in the list by a % (rounded)
        or sets one price for them all, for example find &ldquo;can&rdquo; and set the cans to £2.50.
        Typed values stay until you undo them, even if the menu changes.
      </P>
      <InfoBox type="warn">
        Deliveroo has its own allergen codes, and lists nuts one by one (nuts_cashew,
        nuts_almond and so on). Open <strong>Deliveroo&apos;s codes for them</strong>, under How it is filled in, to see what each
        of your tags is sent as. A dish with an allergen that has no code is a problem, and the file can&apos;t be downloaded until you give the allergen a code or keep Deliveroo&apos;s
        value for that dish: otherwise Deliveroo would show the dish without that allergen.
        Check a few dishes on Deliveroo after uploading, and keep your own allergen
        information up to date.
      </InfoBox>
      <P>
        Other problems are shown in red on the item (Deliveroo would refuse the file) or amber
        (worth a look, for example a price that changes by more than 30%). If Excel has turned
        an item id into a number like 1.23E+15, use the file Deliveroo gave you instead: the id
        can&apos;t be recovered.
      </P>
    </section>
  )
}
