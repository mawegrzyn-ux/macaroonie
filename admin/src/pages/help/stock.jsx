// src/pages/help/stock.jsx
// The Help page's "Stock" section (inventory phase 4a: the Stock page, stock
// on hand and each item's history, counting by storage area on the office
// and the phone, key-item counts, approval, blind counts, adjustments, the
// count day on Today, Pepper; phase 4b: waste, its reasons and WRAP's kinds,
// till voids marked wasted, transfers between venues, the phone's waste page;
// phase 5: usage from sales, the Usage tab, Recompute, ordering up to par;
// phase 6a: variance by period, food cost actual and theoretical, closing and
// reopening a period, why an item is out, reviewing, the variance band;
// phase 6b: food cost week by week (the Food cost widget; not on Cash Recon since 28 Nov 2026), the stock and costing
// widgets and the Overview tile, dishes over their cost target on Today,
// Home's set-up gaps, rules on food cost and waste; wave 11: prep batches kept as
// stock and food labels).
// Help.jsx gathers every file in this folder
// (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'stock'
export const label = 'Stock'
export const order = 377

export function Section() {
  return (
    <section id="stock" data-help="">
      <H2>Stock</H2>
      <P>
        <strong>Stock</strong> (main menu, under Stock) shows what you have at each venue and is where you count it.
        Nothing on it is typed in as a stock level: what is on hand is worked out from what happened, the last
        approved count plus every delivery booked in, adjustment, waste and transfer since, less what sales took
        off. The venue is the one in the bar at the top. The page has nine tabs: On hand, Usage, Variance, Counts, Prep, Waste,
        Transfers, Adjustments and Settings (a central kitchen has a tenth, Kitchen), and the line under its name says how each stands (<em>42 items. 3 are below
        the usual amount.</em>). How a figure is worked out is behind <strong>How this is worked out</strong> at the foot of a tab.
      </P>
      <InfoBox type="info">
        Sales are taken off by their recipes. Every few minutes Macaroonie works out what each dish sold on the
        till, the kiosks, online and on another till (Loyverse, Square) used, by the recipe it uses there (the
        takeaway version for a takeaway, the venue&apos;s own where it has one), with its options and a meal
        deal&apos;s picks. So today&apos;s sales are taken off <strong>up to the last run</strong>: How this is worked out, on the On hand and
        Usage tabs, says when that was (<em>up to the last run at 14:05</em>). A dish with no recipe takes nothing off,
        and the Usage tab lists it.
      </InfoBox>
      <H3>On hand and an item&apos;s history</H3>
      <P>
        <strong>On hand</strong> opens with <strong>To do first</strong>: what is below zero, stock another venue has sent
        here (Receive), a count half done (Carry on counting), a count waiting for approval, and what is below its usual amount (Show them).
        There can&apos;t be less than nothing on a shelf, so an item <strong>below zero</strong> has a delivery not booked in, or a
        recipe that takes too much: open its history to see which. Under To do first is
        every item in use at the venue with what is on hand, the storage areas it is kept in, and{' '}
        <strong>Below zero</strong>, or <strong>Below the usual</strong> and the amount when there is less than the usual amount on the venue&apos;s order lists (its par).
        All items, Below zero, Below the usual amount and Not counted narrow the list. An item never counted here says <em>Not counted</em>. With
        Costing view you also see what the stock is worth, at the average the venue paid for what it holds: each
        delivery or transfer in weighs against what was already on hand, and what went back to a supplier leaves at
        what was credited for it. Search by name, code or barcode; in the Macaroonie Office app
        the scan button reads a barcode.
      </P>
      <P>
        Tap an item for the rest: its last count, what moved it since (deliveries, sales, waste, transfers, adjustments),
        its usual amount (Par), and its <strong>history</strong>, every delivery, approved count, adjustment, waste, transfer and
        day of sales, newest first, each with what it changed and what was left after it. A day&apos;s sales are one line
        (<em>Sales on Fri 27 Nov</em>) with how much went through the till, online and other tills. A count shows what it found against what was expected
        then (for example <em>-2.1 kg on what was expected</em>). What was left starts at the item&apos;s first count.
      </P>
      <H3>Usage from sales</H3>
      <P>
        The <strong>Usage</strong> tab shows what sales took off at the venue over the days you pick (up to 31; the
        last 7 to start with). First comes what <strong>To fix</strong>: the dishes sold without a full recipe. Under
        it, <strong>What sales took off</strong> is each item with how much was used, how much of it went through the till,
        the kiosks, online orders, other tills, GloriaFood and dishes made again, and with Costing view what it was worth at what you paid for it;
        <strong> By day</strong> shows each day on its own. To fix lists the dishes that took nothing off (or not all they should), with why and how to fix each: no recipe linked, an
        option that doesn&apos;t say what it adds, an online order&apos;s option renamed since, a unit with no size, a draft Pepper read
        in that nobody has checked (its items are taken off, but marked), an item with no price (its items are taken
        off, the cost isn&apos;t known). <strong>Left out</strong> lists open items typed in on the till, services,
        which need no recipe, and dishes no longer on any menu whose recipe isn&apos;t known. A dish taken off the
        menus since it sold still takes its recipe off when its day is worked out again (as the menu last had it).
      </P>
      <P>
        What counts: closed till and kiosk checks on the till&apos;s trading day, online orders on their day,
        receipts from another till as the Item mapping maps them (a meal deal from another till is taken off at the
        dishes guests pick most in it), GloriaFood orders as their mapping has them, and dishes the kitchen made
        again. Test till
        sales are left out, and so is a void: one marked wasted is in Waste already. A refund on another till gives
        nothing back unless <strong>Refunds on other tills give stock back</strong> is on in Settings.
      </P>
      <P>
        A day is worked out again by itself when its sales change (a till that syncs late, an order cancelled,
        another till&apos;s line mapped), and every open day of the last two weeks is worked out again when a recipe,
        a dish&apos;s link or what an option does is saved, when an item&apos;s yield or the size of one of its
        units changes, and when a menu is saved. Someone with Stock manage can press <strong>Work these days out again</strong> (under How this is worked out; it
        asks first) to work the days picked out again now, for example after fixing a recipe for an
        older day. A day&apos;s sales are taken off at its last sale; a count taken in the middle of trading splits them
        (Counting while the restaurant is open).
      </P>
      <H3>Dishes made again</H3>
      <P>
        When a kitchen screen presses <strong>Remake</strong>, the dish is made twice, so its recipe comes off stock
        twice: once with the sale, once for the one made again, with the same options. The Usage tab lists these under
        <strong> Made again by the kitchen</strong>. They count in the week&apos;s food cost, never as dishes sold or in a
        dish&apos;s margin. Don&apos;t log the dropped one as waste as well, or it is counted a third time. A remake takes as many
        as the ticket&apos;s line had: two burgers on one line are two made again. Remakes from before this was added
        stay out.
      </P>
      <H3>Deliveroo and Just Eat orders</H3>
      <P>
        These name their dishes only too. Say once what each is on your menus, on <strong>Item mapping</strong> under Deliveroo
        and Just Eat, and the orders take the recipe off stock. First say in Cash-up settings, Deliveroo and Just Eat, whether
        you ring these orders up on a till as well: until someone does, they take nothing off.
      </P>
      <H3>GloriaFood orders</H3>
      <P>
        GloriaFood sends the names of its dishes only. Say once what each is on your menus, on <strong>Item
        mapping</strong> under GloriaFood, and its orders take the recipe off stock. A name nobody has mapped takes nothing
        off and stays under To fix: it is never guessed. A cancelled order puts its stock back. If the venue rings
        its GloriaFood orders up on another till too, say so there, so they come off once.
      </P>
      <H3>Storage areas</H3>
      <P>
        On the <strong>Settings</strong> tab, <strong>Storage areas</strong>, add the venue&apos;s areas (Walk-in, Dry store, Bar) and drag
        them into the order you walk round in. Tap <strong>Add items</strong> on an area (or how many it has) to put its items in shelf
        order (search to add one, drag to order, the cross to take one off, then Save changes). An item can be in two areas,
        for example chicken in the walk-in and in the line fridge: you count it in both and the count adds them up.
        Areas only order the count sheet; the stock is the venue&apos;s, so moving a box from one area to another is
        never recorded. An area can&apos;t be deleted while a count being taken has lines in it.
      </P>
      <H3>Counting</H3>
      <P>
        Tap <strong>Count stock</strong> on the On hand tab, or open the <strong>Counts</strong> tab, and tap <strong>Start
        counting</strong>. A <strong>full count</strong> covers
        every item at the venue (the ones in its areas and anything counted, delivered or adjusted there before). A
        <strong> key items</strong> count covers a short list you keep on the Settings tab (proteins, cheese, what
        goes missing) and leaves every other item&apos;s figure alone. Only one count can be taken at a venue at a
        time, so everyone counting adds to the same sheet: while one is going, <strong>Carry on counting</strong> opens it.
      </P>
      <P>
        The sheet goes area by area, one item a row with a big box and its unit beside it. The bar at the top says how far
        you are (<em>12 of 46 counted</em>) and whether everything is saved. Type what is on the shelf for each item, in whatever units it is easiest to
        count in: the item&apos;s standard units (kg or g, l or ml, each), its own units (a tray, a portion) or the
        supplier&apos;s packs (a case of 4 x 2.5 kg). Tap <strong>Another unit</strong> to count one item in
        several, for example 2 cases, 3 trays and 400 g on one line; the total shows beside it. Each line saves
        by itself a moment after you type it (it says <em>Saved</em>), so there is no Save button on a count and
        nothing is lost if the phone goes to sleep. Two people can count two areas of the same count at the same
        time. When an area is finished tap <strong>Done, next</strong>: it goes on to the next one nobody has done, and last to
        what is kept in no area. Each area shows how many of its items are counted in it; an item kept in two areas is
        counted in both, and its row says what was counted in the other. Found something that isn&apos;t on the sheet? Search for it: it is counted in the area you
        are in.
      </P>
      <P>
        No signal in the walk-in? A line that didn&apos;t get through says <em>Not saved</em>, and so does the bar at the
        top. It is sent again by itself when the connection is back, or tap <strong>Try again</strong>. What you typed
        stays on the sheet, also when you leave the page and come back to it, or when the count was sent in from
        another device meanwhile and is put back to counting. It goes when the app is closed or loaded again.
      </P>
      <P>
        When everything is counted tap <strong>Send in the count</strong>. It first waits for every line still
        saving; if one didn&apos;t save, it says so and the count isn&apos;t sent until it has. A line that can&apos;t be
        saved as it is (its item was switched off, say) is named with the reason: put it right, or tap{' '}
        <strong>Leave it out</strong>. In a full count, any item
        nobody counted is listed: <strong>There is none of these. Send it in</strong> counts them as zero, or go back and
        count them. A count that was started by mistake can be cancelled at the foot of the sheet (it asks first). Someone with Stock view can open a count being taken to look, read only.
      </P>
      <P>
        A count is as at the moment it was started. If another count at the venue, for a later moment, is already approved
        (a few items counted with Pepper meanwhile, say), the sheet says so: what that later count counted keeps its figures
        (on hand starts from each item&apos;s last count), so this one only changes items the later one didn&apos;t count.
      </P>
      <H3>Counting on the phone</H3>
      <P>
        On the phone, open <strong>Stock count</strong> on the home screen: it shows the count being taken at your
        venue (or lets you start one), one column, area by area, with the scanner in the Macaroonie Office app to
        find the line. Today&apos;s <em>Stock count due</em> and <em>Stock count to approve</em> cards open it at that venue and count; a count that was sent in shows its review there, with Approve for whoever may.
      </P>
      <H3>Expected against counted, and approval</H3>
      <P>
        A count that was sent in opens with <strong>what differs</strong>, the biggest first: for each item what was <strong>expected</strong> at the moment of the count (the
        last approved count, plus deliveries and transfers in since, less waste, transfers out and what sales used by
        their recipes, with adjustments either way), what was <strong>counted</strong> and the
        <strong> difference</strong>; with Costing view the value of each difference and the total missing, found and all
        together. Items counted for the first time come after, and what matches is behind a button. On hand doesn&apos;t change until the count is <strong>approved</strong>; then the
        counted figures are the new starting point. An approved count is never changed: if it was wrong, count
        again and the newer count replaces it. <strong>Back to counting</strong> puts a count that was sent in back to be
        corrected.
      </P>
      <DataTable
        head={['Who', 'Can']}
        rows={[
          ['Stock view', 'See on hand, counts, the history and the settings. No values (those need Costing view as well; a delivery\'s value is its supplier\'s price, so it needs View on Supplier orders setup too).'],
          ['Stock use', 'Start a count, count, send it in, cancel a count being taken; log waste; send and receive transfers.'],
          ['Stock manage', 'Approve counts, put them back to counting, adjust stock, and set up areas, key-item lists and the settings.'],
        ]}
      />
      <H3>Undoing an approval</H3>
      <P>
        Approved a count by mistake (the walk-in wasn&apos;t counted, the wrong venue)? Someone with Stock manage opens
        it on the Counts tab, taps <strong>Undo the approval</strong> and says why. The count waits for
        approval again, on hand goes back to what it was without it, and the stock periods it started or ended join up
        again. Fix it with <strong>Back to counting</strong>, or approve it again. Each undo is kept on the count with
        who and why. While a closed stock period starts or ends with the count, reopen that period on the Variance tab
        first.
      </P>
      <H3>A second person and blind counts</H3>
      <P>
        Two settings under Settings, <strong>Counting rules</strong>, for the whole group. <strong>A second person approves</strong>: whoever
        approves a count must be someone who neither counted a line of it nor sent it in. On a shared tablet the
        person is whoever switched in with their PIN, not the account the tablet is signed in as, so a manager who
        counted there can&apos;t approve the count from their own login, and another manager can approve it on the
        tablet. <strong>Blind counts</strong>: what is expected stays hidden while counting, on the count sheet and
        on Pepper&apos;s count card, so people count what is really there rather than what the screen says; it shows once the count is sent in.
      </P>
      <InfoBox type="info">
        Blind counts hide the count&apos;s expected figure only. The On hand tab, an item&apos;s history and asking
        Pepper how much there is still show today&apos;s figures to anyone with Stock view, also while a count is
        being taken: keep counters on the count sheet.
      </InfoBox>
      <H3>The count day</H3>
      <P>
        Under Settings, <strong>Count days</strong> is the venue&apos;s count rota: for each day of
        the week, no count, a full count, or a key-item list&apos;s count (Monday a full count, Thursday the proteins).
        On a count day Home and the phone&apos;s Today show <em>Stock count due</em> until that day&apos;s count is sent in: a full count, or for a key items day a count of its list (a full count does too). A few items
        counted on their own, or told to Pepper, don&apos;t count as the day&apos;s count. A count that was sent in shows
        <em> Stock count to approve</em> to whoever may approve it.
      </P>
      <P>
        A count day nobody counted doesn&apos;t disappear at midnight: the next days show <em>Stock count
        missed</em>, in the late group, until a count that covers it is sent in (a full count covers any day, a key
        items count its own list&apos;s). Home and the phone&apos;s Today look back a week.
      </P>
      <P>
        A key-item list is the group&apos;s, counted at any venue, or one venue&apos;s own: open a list and tick <strong>Only for</strong> this venue. Another venue doesn&apos;t see a venue&apos;s own list, can&apos;t
        count it, and its count days that used it are taken off. A key items count keeps its list as it was when the
        count started: an item added to the list while counting waits for the next count.
      </P>
      <H3>Counting while the restaurant is open</H3>
      <P>
        A count is for the moment it was started. Two things used to be counted twice
        when that moment fell in the middle of a busy day, and no longer are:
      </P>
      <DataTable
        head={['What happens', 'How the count reads it']}
        rows={[
          ['Sales on the day of the count', 'What sold before the count\'s moment is inside the count (the shelf was already short of it), and only what sold after comes off after it. The item\'s history shows the day\'s sales in two parts, before and after the count.'],
          ['A delivery booked in while the count is being taken', 'When an item is counted after the delivery was booked in, the delivery was on the shelf when it was counted: it sits inside the count (its history says booked in while counting). An item counted before the delivery was booked in has the delivery after the count, as before.'],
        ]}
      />
      <P>
        Sales are split by the usage job, every few minutes: right after a count, on hand can take a few minutes to
        show the split. Counting before opening or after closing is still the simplest.
      </P>
      <H3>Who counted</H3>
      <P>
        A count keeps the person who started it, counted each item, sent it in and approved it, not only their sign-in
        email: someone whose email changes is still the one who counted, so with the second person setting on they still
        can&apos;t approve their own count. On a shared tablet, staff with a <strong>till PIN</strong> can now count:
        start a count, count items, finish an area and send it in. Approving it still needs an office PIN (Stock manage).
      </P>
      <P>
        A count told to Pepper in its chat takes only the numbers you said in that message, in digits (&ldquo;3 kg of
        basmati&rdquo;); if one is missing or in words, Pepper asks you for it rather than working it out.
        &ldquo;We&apos;ve run out&rdquo; counts as none.
      </P>
      <H3>Ordering up to the usual amount</H3>
      <P>
        Settings, <strong>Limits and orders</strong>, <strong>Usual amounts on orders</strong> says what an order
        asks for when you tap <strong>Fill in the usual amounts</strong>. <strong>Up to the usual amount</strong>: that button, and each
        item&apos;s own Needs button, order its usual amount (its par) less what is on hand and what is on its way in time (orders and transfers in that arrive before the delivery after this
        one), in whole packs. What comes later is shown but not taken off. <strong>The whole usual amount</strong>: it is ordered as
        it is, whatever is on the shelf. Until someone picks one it is the whole amount until stock is counted at the venue, and up
        to it from then on; the setting says which it is now. On the order form each line shows on hand, on its way and what sales used in the
        last 7 days, and the form says which way it goes. Up to the usual amount needs <strong>Stock view</strong>, since it
        uses what is on hand: for someone without it the order form, and Pepper, order the whole of it, and the form
        says so.
      </P>
      <H3>Adjustments</H3>
      <P>
        The <strong>Adjustments</strong> tab (Stock manage) is for what fits nothing else, such as stock found in
        another area, food used for the staff or a correction. Tap <strong>Put a figure right</strong>, find the item, choose
        <strong> Take off</strong> or <strong>Add</strong>, how much in one of its units and why (needed). It says what on
        hand becomes before you save, and when that is below zero it asks you to check the amount and its unit. An adjustment is
        never edited or deleted: <strong>Reverse</strong> adds the same quantity the other way, dated at the
        adjustment it reverses (the list says when it was reversed), so the two cancel out as if neither had been
        made. A count since the adjustment keeps its figure: it counted what was really there. Wasted stock goes on the
        Waste tab, and stock sent to another venue on the Transfers tab, not here.
      </P>
      <H3>Prep batches kept as stock</H3>
      <P>
        Sauces, bases and doughs are made ahead. To begin with none of them is stock: a dish sold takes the ingredients
        of the sauce in it. On the <strong>Prep</strong> tab, someone with Manage on Stock can <strong>Keep a prep recipe
        as stock</strong>, at every venue at once. From that moment a dish sold takes the sauce itself, so each batch you
        make has to be logged, at each venue that makes it. Count what you have of it the same day, at each venue: until
        its first count, how much there is isn&apos;t known. After that, a venue that logs no batches goes below zero.
      </P>
      <P>
        <strong>Log a batch</strong> (Use on Stock): pick what you made and how much came out, in batches or in kg, l or
        each. Before you save, it says what goes on stock, what comes off and, with Costing view, what it cost. If more
        or less came out than the recipe says, type what came out and put how many batches of ingredients went in beside
        it. A batch made earlier can be logged up to two weeks back, but not before its recipe was kept.
      </P>
      <DataTable
        head={['What happens to a batch', 'What it does to stock']}
        rows={[
          ['It is made', 'Its ingredients come off, the batch goes on, at what its ingredients cost at that venue then'],
          ['A dish with it is sold, or wasted', 'The batch comes off. Its ingredients are not taken a second time'],
          ['It goes into another batch', 'If both are kept, the second takes the first. Log them both'],
          ['It is thrown away', 'Log it on the Waste tab as a prep batch: the batch comes off, not its ingredients'],
          ['It is counted, sent to another venue or valued', 'As any other item. It is in counts, transfers and Variance under its own name'],
          ['It was logged by mistake', 'Undo in the list: whoever logged it, that day, or Manage on any day. It counts as never made'],
        ]}
      />
      <P>
        What a batch cost isn&apos;t known when an ingredient has no price or its amount can&apos;t be measured: the
        batch still goes on, and the page says what is missing. <strong>Stop keeping it</strong> and dishes take its
        ingredients again from then on; what is left stays on your stock list until a full count finds none, so use it up or log it as
        waste.
        What sold while it was kept stays as it was, and a closed period never changes. While a recipe is kept, what it
        makes stays in the same kind of unit, and it can&apos;t be switched off. One that was ever kept can&apos;t be deleted: switch it off instead. A recipe costs its
        ingredients whether it is kept or not.
      </P>

      <H3>A central kitchen that supplies the venues</H3>
      <P>
        One venue can make food for the others. Nobody is a central kitchen to begin with. Someone with Manage on Stock
        and every venue sets one up: pick the venue at the top, then <strong>Settings</strong>, <strong>Central kitchen</strong>.
      </P>
      <DataTable
        head={['What to fill in', 'What it does']}
        rows={[
          ['What it supplies', 'Items, and prep recipes you keep as stock (keep them on Prep first). Keep back is what the kitchen needs for itself, if it sells food too'],
          ['Which venues', 'They see Ask and the kitchen\'s name on Supplier orders, Order. An item comes to a venue from one kitchen only'],
          ['Days it sends out', 'None ticked means any day'],
          ['Days\' notice and Ask by', 'How early a venue has to ask, on the kitchen\'s clock. After that they can\'t change what they asked for, only cancel it until something is sent'],
        ]}
      />
      <P>
        The kitchen then has a <strong>Kitchen</strong> tab, on the phone too (Apps, Central kitchen). It lists what is asked for
        up to the day you pick. <strong>To make</strong> is what is asked for and not sent, and what you keep back, less what
        is on hand; a base that goes into a sauce is on the list too. <strong>Log a batch</strong> opens filled in with that amount.
        <strong> To get in</strong> is what you buy and pass on. Something never counted there, or below zero, says <strong>Count it
        first</strong>: no figure would be right.
      </P>
      <P>
        <strong>Send</strong> on a venue&apos;s request fills in what they asked for, as far as you have it. Change what
        differs. If it is short, say whether the rest comes later (it stays on your list) or this is all (they are told). It is a
        transfer like any other: it leaves your stock at once, at what it cost you, and goes on theirs when they receive it. If
        you cancel it, their request opens again. <strong>Nothing more is coming</strong> closes a request without sending.
      </P>
      <InfoBox type="info">
        A prep recipe kept as stock is kept at every venue. A venue that makes its own logs its batches on its own Prep tab,
        and may be sent some as well: both go into one figure. A venue that does neither goes below zero, and the set-up names
        the ones that look so. No price is charged between venues, and the kitchen&apos;s labour isn&apos;t in the cost.
      </InfoBox>
      <H3>Food labels</H3>
      <InfoBox type="warn">
        We haven&apos;t checked these labels against the law. Whether one says all it has to, in the way it has to, is for
        you to confirm where you trade, with your local authority or a food safety adviser, before a guest gets it. A
        label is only as good as the recipe, the supplier&apos;s information and the menu under it.
      </InfoBox>
      <P>
        <strong>Label a dish for a guest</strong> on the Prep tab is for
        food packed before anyone orders it: its name, its ingredients heaviest first with the allergens in bold
        capitals (a product made of several things has them in brackets after the item&apos;s name, so give items a name a guest can read), what it may contain, when it was made and its use-by. Food for your own kitchen has a kitchen
        label: see the next part. A batch just logged offers its own, one for each tub, and <strong>Label</strong> on it in
        the list of batches prints more while any of its tubs is there.
      </P>
      <P>
        A guest&apos;s label prints only when everything on it is known and it says the same as your live menu. Until then
        the window lists what is missing and where to put it right:
      </P>
      <DataTable
        head={['What it needs', 'Where to put it']}
        rows={[
          ['The allergens of every ingredient\'s supplier product', 'Items and prices, the item, the price\'s allergens. Not known is never taken as free'],
          ['How the product is written in an ingredients list', 'The same window: Its ingredients, as the pack says. Name the cereal or the nut'],
          ['What one weighs, for an item counted in each', 'Items and prices, the item, Units and yield, On food labels'],
          ['A quantity it can measure for each line, and a checked recipe', 'The Recipes page'],
          ['How long it keeps', 'The recipe\'s Keeps for (hours). The use-by can be made sooner on the label, never later'],
          ['One product for each ingredient', 'After a different product was delivered in place of the usual one, make the new one the product this venue orders if it is the only one in the kitchen, or wait until the usual one comes again'],
          ['The same allergens as the live menu', 'Recipes, Allergens, then publish the menu'],
        ]}
      />
      <P>
        Pick the options that went into these (each needs saying what it does, on Recipes, Options), and how they are sold when that changes the recipe. An allergen the menu
        gives because of an option you didn&apos;t pick goes under may contain, so the label never says less than the
        menu. Tick <strong>It isn&apos;t food</strong> on a box or a napkin and it is left off. A meal deal is labelled
        dish by dish.
      </P>
      <P>
        A kitchen label prints with something missing, and says so on itself: <em>Allergens not all known. Ask before you
        use it for a guest with an allergy</em>. Labels come out of a receipt printer of the venue (Store tech,
        Printers), each cut apart, up to 30 at a time. Printing needs Use on Stock. Check the first one before you stick
        any on.
      </P>
      <H3>Thawed, opened and cut food: what is ready, and until when</H3>
      <P>
        Say once how long things keep, and every label has the right dates. In <strong>Settings</strong>,{' '}
        <strong>How long food keeps</strong>, a person with Manage on Stock picks an item or a prep recipe and says what
        was done to it: delivered, thawed, opened, cut, portioned or out on the counter. Then:
      </P>
      <DataTable
        head={['What to say', 'What it does']}
        rows={[
          ['Ready after', 'For food that has to wait first, such as a day in the fridge to thaw. The label has both dates: ready, and use by'],
          ['Keeps for', 'Minutes, hours or days, to the minute or to the end of the day. 0 days is the end of the same day'],
          ['Count it from', 'When it is ready, or when it starts. Only asked when it has to wait first'],
          ['Topping up', 'Never, or only from a batch with the same date. The label says so'],
        ]}
      />
      <InfoBox type="warn">
        Macaroonie doesn&apos;t know what is safe. Use the figures in your food safety plan, and what the pack says once it
        is opened. With no figure the label leaves its use-by empty, for you to write in.
      </InfoBox>
      <P>
        <strong>Label food for the kitchen</strong> on the Prep tab is for the person who takes it out of the freezer or
        opens the tub. Pick what it is, what you did, and how many trays or tubs. The label shows beside it as you choose:
        what it is, its allergens, when it was done, when it is ready and its use-by. <strong>Print</strong> makes one for
        each container and puts them on the list. If the printer can&apos;t print, they are on the list all the same and
        the window says to write the labels by hand.
      </P>
      <P>
        A use-by is never later than the date on the pack, or than what it was made from, when you say them. You can make
        it sooner, never later. Cut lettuce from a bag opened yesterday goes no further than the bag. When you gave a date
        on the pack and nobody has said how long it keeps, the label says <em>Never after</em> that date, and so does
        whatever you make from it.
      </P>
      <P>
        <strong>Ready in the kitchen</strong>, at the top of the Prep tab, is the list: soonest use-by first, with{' '}
        <em>Not ready yet</em>, <em>Use today</em> or <em>Past its use-by</em> beside each. Tap <strong>Used</strong> when
        a container is finished, or <strong>Throw away</strong>. A batch you log goes on it too, one for each tub, and
        undoing the batch takes them off. Tapped the wrong one? <strong>Gone in the last day</strong> puts it back.
      </P>
      <P>
        Food moved to a clean container keeps its first dates and its allergens: tap <strong>Label</strong> on its row for
        another label, not a new one. A recipe or a supplier changed since takes nothing off it. Want it used sooner? Say when
        there, and the list changes too. A container nobody taps leaves the list three days after its use-by, or a week after
        it was logged when it has none.
      </P>
      <InfoBox type="info">
        The list isn&apos;t your stock. Logging, using or throwing away a tray changes no stock figure: log what you threw
        away on the Waste tab, and the list offers to take you there.
      </InfoBox>

      <H3>What to prep and thaw today</H3>
      <P>
        Say how much you want ready, and the Prep tab tells the kitchen what is left to do. In <strong>Settings</strong>,{' '}
        <strong>How much to have ready</strong>, a person with Manage on Stock adds what you make or thaw every day. Then:
      </P>
      <DataTable
        head={['What to say', 'What it does']}
        rows={[
          ['Ready means', 'Made, thawed, opened, cut, portioned or out on the counter'],
          ['How many', 'Tubs, trays or boxes: the same every day, or a number for each day. 0 is none that day. A day you are closed needs nothing'],
          ['Ready by', 'The time it has to be ready that day'],
          ['When it is done', 'On the day, or up to 3 days before. Food that has to thaw first is on the list ahead by itself, from Ready after in How long food keeps. The window says when it has to come out'],
          ['Station', 'Whose job it is. Stations are set up in How we work'],
          ['Each holds', 'Optional. With it the list says how many batches to make, and a half-size tray counts as half'],
        ]}
      />
      <P>
        It is the same for every venue. If one sells more, tap <strong>Only</strong> and its name on the row, and give that
        venue its own numbers and time. <strong>Same as every venue</strong> takes them away again.
      </P>
      <P>
        Not sure how many? Under each one it says what <strong>sales suggest</strong>, from what the venue&apos;s sales used on
        each weekday of the last four weeks, in whole tubs or trays. Open the row and <strong>Fill these in</strong> puts
        those numbers in the boxes, for you to change or save. Nothing changes by itself. On the list, a line says{' '}
        <em>Sales suggest 6</em> when that day looks different from what you typed: bookings, a holiday and the weather
        are in that one.
      </P>
      <P>
        For this it needs to know what each tub or tray holds, and the dishes that use it need recipes. A prep recipe has
        to be one you keep as stock, and only the days since you started count: a weekday it hasn&apos;t sold on yet is left
        out, and <strong>Fill these in</strong> leaves that day as you typed it.
      </P>
      <P>
        <strong>To do today</strong>, at the top of the Prep tab, is the list, station by station: how many are wanted, how
        many are there, and when to start. Chicken that takes a day to thaw is there the day before: <em>By 11:00, for
        tomorrow at 11:00</em>. Tap <strong>Make 4</strong> or <strong>Take out 6</strong>. The batch or the label window
        opens filled in, and once you log it there the line goes to <strong>Done</strong>.
      </P>
      <P>
        What is there comes from the labels: each tray or tub on the Ready in the kitchen list that will still be good when it is
        needed. A tub used after that time still counts, so the list doesn&apos;t ask you to make it again in the evening. If
        nobody tapped Used, or a tub has no label, tap <strong>Count</strong> and type how many there really are. Half a
        tub is 0.5. Your count holds for that day: what you label after it is added, and what is used up or thrown away
        before it was needed comes off.
      </P>
      <P>
        Closed tomorrow? What the day after needs is on the list today, where it would still be good by then.
      </P>
      <P>
        <em>Check</em> beside a line means there is nothing left to do, but look before you rely on it: it was taken out
        too late to be ready in time, it is too late today to take out any more, or nobody has said how long it takes to thaw. Say that once in <strong>Settings</strong>,{' '}
        <strong>How long food keeps</strong>, under Ready after, and the list knows when to take it out.
      </P>
      <InfoBox type="info">
        Home shows one card for the whole list while anything on it is left, red once something should have been
        started. Seeing the list needs View on Stock, counting and logging need Use.
      </InfoBox>

      <H3>Waste</H3>
      <P>
        The <strong>Waste</strong> tab is where you log what was thrown away, and see each day&apos;s waste. It takes three
        steps: what, how much and why. Under <strong>Log waste</strong> choose what it was: <strong>An item</strong> (a tray of chicken thighs, 6 limes),
        <strong> A prep batch</strong> (half a kilo of curry paste) or <strong>A dish</strong> (2 burgers). Tap it if it was wasted this
        week already, or find it by name (an item also by code or barcode). Say how much in any of its units, tap the
        reason, and add a photo or a note if it helps. Before you save, the form shows what it takes off stock and, with Costing view, what it was
        worth: a batch or a dish is broken into its ingredients by its recipe, so 2 burgers take off 2 patties, 2 buns
        and the sauce in them. A dish taken away or delivered can have a recipe of its own: pick the order type and the
        right recipe is used. Tap <strong>Log waste</strong>. Logging waste needs Stock use.
      </P>
      <P>
        A dish with options shows them under <strong>What was on it</strong>: tap the ones it had (extra egg, with
        chicken) and what they add comes off too. For a meal deal, add <strong>the dishes that were in it</strong>,
        each with its own options; without them a deal takes nothing off. Pepper takes them in words too: &ldquo;we
        binned a pad thai with extra egg&rdquo;.
      </P>
      <InfoBox type="warn">
        When the recipe can&apos;t say what is in something, the line says so: a dish with no recipe linked takes
        nothing off stock, a unit the item has no size for is left out, and a recipe Pepper read in that nobody has
        checked yet is used as it is (<em>not checked yet</em>), so check it on the Recipes page.
      </InfoBox>
      <P>
        The day&apos;s list (pick another day with the date button or the arrows) shows every entry with its reason,
        its kind, who logged it and when, what it took off and its value, and the line at the top adds the day up. Made a mistake? <strong>Undo</strong> takes an entry back on the same trading day (it asks first), for whoever logged
        it or someone with Stock manage; it stays on the list marked <em>Undone</em>. Once the trading day is over,
        someone with Stock manage can <strong>Reverse</strong> it instead: a second entry the other way, dated with the
        first, so a count since keeps its figure (added up, the mistake and its reversal count as nothing). Under the
        list, <strong>Seven days</strong> adds waste up by reason, kind, item or person. When some of what
        an entry took off has no price paid at the venue yet, its value covers the rest and the line says so. On a
        shared tablet waste is logged, undone and photographed only for the tablet&apos;s own venue.
      </P>
      <H3>Waste reasons and WRAP&apos;s kinds</H3>
      <P>
        Every reason is one of the three kinds WRAP uses for food waste in hospitality: <strong>spoilage</strong> (gone
        off or out of date before it was used), <strong>preparation</strong> (lost in the kitchen: trim, made too much,
        dropped, burnt, a dish made and not served) and <strong>plate</strong> (what guests leave or send back). The
        group starts with nine reasons. Under Settings, <strong>Waste reasons</strong> (Stock manage), add your own with their
        kind, change one or stop offering one (the pencil, then <strong>Save changes</strong>), or drag them into the order the
        waste form shows them. A reason already used is switched off rather than deleted, so past waste keeps its
        reason.
      </P>
      <H3>Dishes voided on the till as wasted</H3>
      <P>
        When a dish is voided on the till after it was made and marked as wasted, it is waste already: it shows on the
        Waste tab by itself, marked <em>Voided on the till</em> with its check number and the void&apos;s reason, broken into its
        ingredients by its recipe and taken off stock. Don&apos;t log it again, and it can&apos;t be undone here: the
        till keeps its record. A void&apos;s reason counts under your waste reason of the same name (so
        <em> Sent back by a guest</em> is plate waste); any other reason counts as preparation. Test sales made on the
        Test data page are left out. What a void took off is kept within minutes of it: while the till&apos;s day is
        still open it follows the recipe as you put it right, and once the day is closed it never changes, so a dish
        taken off every menu later, or a recipe changed, leaves past waste, on hand and the Waste report as they
        were.
      </P>
      <H3>Transfers between venues</H3>
      <P>
        The <strong>Transfers</strong> tab moves stock from one of your venues to another in two steps. Tap
        <strong> Send stock</strong>, pick the venue it goes to, add the items with how much of each in any of their
        units, and tap <strong>Send</strong>: it leaves this venue&apos;s stock at once and shows under
        <em> Sent from here, on its way</em>. At the other venue it shows under <em>On its way here</em>, and on
        Home and the phone&apos;s Today as <em>Transfer to receive</em>. Tap <strong>Receive</strong>, say what
        actually arrived of each item (it starts as what was sent) and tap <strong>Receive it all</strong>. If less
        arrived the button says <strong>Receive it, the rest is lost</strong>, and the difference is kept on the transfer
        as <em>lost on the way</em>: the sending venue lost it, and
        the receiving venue gets only what came. A transfer still on its way can be cancelled at the venue that sent
        it (it asks first): the stock comes back there. Sending, receiving and cancelling need Stock use.
      </P>
      <P>
        A transfer is valued at the sending venue&apos;s average paid when it is sent (what came to it by transfer
        counts), so both venues see the same pounds (with Costing view), and the receiving venue&apos;s average takes
        it in like a delivery. When the sending venue has paid nothing for it yet, it has no value at either venue. On a shared tablet a person can only send from, and
        receive at, the tablet&apos;s own venue.
      </P>
      <H3>A transfer that arrives in parts, changed or sent by mistake</H3>
      <P>
        When only part of a transfer has arrived, type in what came and tap <strong>More is still
        coming</strong>: what came is in this venue&apos;s stock at once, and the transfer stays on its way with what
        is still to come beside each item. When the rest arrives, open it again and receive it;
        whatever never came is then lost on the way, at the sending venue.
      </P>
      <P>
        If the connection drops as you receive something, the window says <em>No answer</em>. Tap the button again:
        the same stock is never counted twice. If the first try was saved after all, the window says{' '}
        <strong>Your last try did get there</strong>, with what it saved. If someone else received part of the transfer
        while you had it open, or the sending venue changed it, the window says so and nothing of yours is saved yet:
        tap <strong>Look at it again</strong> and it starts from what is still to come.
      </P>
      <P>
        Until anything of it has arrived, the sending venue can <strong>Change it</strong>: where it goes, the items
        and how much. It keeps its number and the time it was sent. <strong>Cancel the transfer</strong> asks which:
        <em> it comes back here</em> (it went and came back: it is back from the moment you cancel), or
        <em> it was a mistake</em> (it never left), which takes it off both venues&apos; stock as if it was never
        entered, so a count at the sending venue in between keeps its figure. Once part of it has arrived, cancelling
        brings back only what hadn&apos;t.
      </P>
      <P>
        The sending venue hears about it on Home and the phone&apos;s Today for two days after it arrives
        (<em>Transfer 12 arrived at Leeds</em>, with how many items were short). A transfer still on its way after a
        day shows as late at both venues: <em>Transfer to Leeds not received yet</em> at the sender, the receiving
        card in the late group at the other. On the phone, the <strong>Transfers</strong> tile (and Today&apos;s
        transfer cards) open the same tab in one column.
      </P>
      <H3>If the connection drops as you save</H3>
      <P>
        Logging waste, sending stock and putting a figure right all say <em>No answer</em> when the connection drops
        before the answer comes back. Tap the button again: it is never saved twice, even if the first try did get
        there. The same goes for the <strong>Log waste</strong> and <strong>Send stock</strong> forms Pepper opens.
      </P>
      <P>
        If you changed something before trying again, and the first try did get there, nothing more is saved and you
        are told what is: for example <em>2 kg of Onions is logged as waste</em>. If that was wrong, undo it (or
        cancel the transfer, or reverse the adjustment) and save again. If you want both, tap{' '}
        <strong>Log this as well</strong>, <strong>Send this as well</strong> or{' '}
        <strong>Save this as well</strong>.
      </P>
      <P>
        Once you close the window, or leave the page, what you save next is new. Look in the list first if you
        aren&apos;t sure the last one got there.
      </P>
      <H3>Waste on the phone</H3>
      <P>
        In the Macaroonie Office app or on the phone, the <strong>Waste</strong> tile opens the same form in one
        column, with <strong>Add a photo</strong> taking a picture with the camera (if a photo doesn&apos;t get
        through, the entry is logged without it and says so), and today&apos;s waste at the
        venue under it with Undo for what you logged.
      </P>
      <H3>Pepper and reports</H3>
      <P>
        Ask Pepper <em>how much chicken have we got?</em>, <em>what happened to the rice this week?</em> (its
        history with the balance) or tell it a count, <em>2 cases and 3 trays of chicken in the walk-in</em>: the
        card shows each line in your units (and what was on hand before, unless counts are blind), and the count is
        saved when you confirm (approved at once if you may approve counts, else it waits for approval). A count told
        to Pepper is a few items only, never the count day&apos;s count. Pepper can also start a key items count from one of your lists.
        Reports have Stock on hand, Stock moves, Stock counts, Count lines (expected, counted, the difference and
        its value) and Stock adjustments (each with its value at what the item cost then, with Costing view), and the starter <strong>Last count&apos;s differences</strong>. In Stock
        moves a delivery&apos;s value is <strong>Paid</strong>, at its supplier&apos;s price, for people who see
        supplier prices. A count&apos;s row opens it on the Stock page at its venue.
      </P>
      <P>
        Tell Pepper <em>we dropped a tray of 12 chicken thighs</em> and it logs the waste with the right item and
        reason after you confirm its card (which shows what it takes off); <strong>Undo</strong> on the card takes it
        back for 10 minutes after (after that, undo it on the Waste tab on its trading day, or someone with Stock
        manage reverses it). Ask <em>what did we waste this week?</em> for waste by reason, kind, item or person. Pepper
        can send stock to another venue (<em>send 2 trays of chicken to Leeds</em>) and receive a transfer (<em>the
        rice from Soho came, but 2 limes short</em>), each confirmed first. When part of a transfer has arrived already,
        what you don&apos;t mention is taken as the rest of it. Reports have <strong>Waste</strong> (each
        item of each entry, till voids marked wasted included) and <strong>Stock transfers</strong> (sent, received
        and what was lost on the way, which the report calls Lost in transit), with the starters <strong>Waste by reason this week</strong> and <strong>Transfers in
        transit</strong>. A row of the Waste report opens the Waste tab on its trading day with that entry picked
        out.
      </P>
      <P>
        Someone with Stock manage can also ask Pepper to:
      </P>
      <ul className="list-disc pl-5 space-y-1 text-sm">
        <li><strong>Go through a count and approve it</strong>: <em>what is waiting for me to approve?</em>, then <em>approve it</em>. The card shows each difference from what was expected, the biggest first. If the count was sent back and counted again meanwhile, Confirm refuses. When a second person has to approve, that holds here too.</li>
        <li><strong>Put a figure right</strong>: <em>take 2 kg of rice off at Soho, we gave it to the school fair</em>. It asks why when you don&apos;t say, shows on hand now and after, and offers Undo for 10 minutes. Say how much there is now and it records a count instead.</li>
        <li><strong>Set up storage areas</strong>: <em>add a freezer at Soho with the chips and the prawns in it</em>, a new name, or the order you walk round in. Taking an area away is done in Settings.</li>
        <li><strong>Close a stock period</strong>: the card shows the food cost, what isn&apos;t explained and what nobody has reviewed yet. If the figures change before you confirm, it refuses and you look again.</li>
      </ul>
      <P>
        Sending a count back, undoing an approval, reviewing a flagged item and reopening a period are done on this page.
      </P>
      <P>
        Ask Pepper <em>how much chicken did we sell through yesterday?</em> or <em>why isn&apos;t the soup taking
        anything off stock?</em>: it answers from usage from sales, by day and by till, online and other tills, and
        for a dish with what couldn&apos;t be costed and why. Reports have <strong>Usage from sales</strong> (each item
        each trading day, by channel, with its value with Costing view) and <strong>Dish sales and theoretical
        cost</strong> (units, net sales, theoretical cost, GP and cost % of what really sold), with the starters
        <strong> Theoretical food cost by week</strong> and <strong>Uncosted dishes by sales</strong>.
      </P>

      <H3>Variance: what was used against what sales took</H3>
      <P>
        The <strong>Variance</strong> tab puts a pound figure on the gap between what the counts say was used and
        what the dishes sold should have used. It works by <strong>period</strong>: a period runs from one approved
        full count at the venue to the next, and is made when the later count is approved. Until then the tab shows
        the period running since the last full count, to now.
      </P>
      <DataTable
        head={['Figure', 'What it is']}
        rows={[
          ['Used', 'The opening count, plus what was received and sent here from another venue, less what was sent away (and lost on the way), less what went back to the supplier on a return, less the closing count.'],
          ['Sales took', 'What sales took off by their recipes in the period (the Usage tab). Late sales from a closed period that landed here are marked.'],
          ['Wasted', 'Waste logged, and dishes voided on the till as wasted.'],
          ['Variance', 'What was used less what sales took: above zero, more was used than sales explain.'],
          ['Not explained', 'The variance less waste and adjustments (an adjustment says why, so it explains its part). This is what the counts found against what the documents say.'],
        ]}
      />
      <P>
        The items are a table, what is missing most in pounds first: what was used, what sales took, what was wasted, what
        isn&apos;t explained (<em>1.2 kg missing</em>, or <em>over</em> when more was found than expected) and what that is
        worth. The ones over your limits are marked <strong>Too much missing</strong> or <strong>Too much over</strong>, and
        <strong> Flagged</strong> shows only those. At the top is what isn&apos;t explained as a share of food and drink sales,
        and whether it is over your limit (the line under the page&apos;s name says so too when no single item is flagged), then
        <strong> Food cost, what was used</strong> as a share of net food sales, beside{' '}
        <strong>Food cost by the recipes</strong> (what sales took) and the gap between them in points. Books and reports call
        the two actual and theoretical food cost. <strong>Drink cost</strong> has a row of its own when drinks were sold or used (Food cost and
        drink cost apart, below).
        Pounds need Costing view; the food cost % and shares of sales need Till reports view as well, in reports
        too (an item&apos;s share of food sales needs both, and whether a period was over the band needs Till
        reports view).
      </P>
      <P>
        In the period running since the last full count, what an item used is known only once it is counted again: a
        key-item count of the item is enough. The food cost of what was used and the gap are shown only when that is known for every item
        sales took (both sides then cover the same items), so in that period they wait for the next
        full count: it says <em>Not known yet</em> and how many items aren&apos;t counted. The food cost by the recipes
        shows all the time. <strong>Key items</strong> shows what each key-item count found
        against the documents since the count before it, for the last two weeks, so a daily count of proteins gives
        a daily figure. <strong>By venue</strong> shows one item at every venue (<em>which site loses most on
        chicken</em>), at each venue&apos;s latest period or since its last full count.
      </P>
      <H3>Why an item is out</H3>
      <P>
        Tap an item for what isn&apos;t explained, <strong>Why it may be</strong> and its figures: what the documents say about it in the
        period, each with where to put it right. Dishes sold without a recipe that may use it (by their names),
        deliveries changed after the count, on hand going below zero (a delivery not booked in, or a recipe taking
        too much off), a unit that changed, waste logged, adjustments, transfers not received yet, goods returned to
        the supplier (taken out of what was used, so not loss), late sales from a closed period, and what went into dishes the kitchen
        made again (taken off with the sales, so not loss). <strong>Between its
        counts</strong> shows the item&apos;s figures between each pair of its counts in the period.
      </P>
      <H3>Closing and reopening a period</H3>
      <P>
        Someone with Stock manage closes a period with <strong>Close the period</strong> (it asks first). Closing
        freezes its figures, like a Z on the till: they stay as they were, whatever changes later. Its trading days
        are closed too, so usage from sales never works them out again: a sale that reaches a closed day late (a
        till or hub that synced the next morning) counts in the next open period instead, marked <em>Has late sales in it</em>, which makes that period look a little better and the closed one a little worse.
        Only the sales that came late are in it: a recipe changed since the period was closed is not. They are also in the day&apos;s own
        dish figures (the Sold tab on Menu margins, the Dish sales report and the week&apos;s food cost).
        <strong> Open it again</strong> needs a note saying why; it works the period&apos;s days out again from the sales,
        late ones in them, and its figures follow the documents until it is closed again. A period can&apos;t be
        reopened while a later period at the venue is closed: reopen that one first. While usage from sales is being
        worked out for the venue (every few minutes, for a moment), closing and reopening say so: try again in a
        minute. Changing whether refunds give stock back (Settings) changes open days only: a closed period&apos;s
        days keep the setting they were closed with, so switching it makes no late sales.
      </P>
      <InfoBox type="info">
        A day&apos;s sales count at the day&apos;s last sale. A full count taken in the middle of trading splits that
        day in two: what sold before the count belongs to the period it ends, what sold after to the next, for the
        sales and for what they used alike.
      </InfoBox>
      <H3>Reviewing flagged items</H3>
      <P>
        When a closed period has flagged items nobody has looked at, Home and the phone&apos;s Today show <strong>Variance to review</strong>{' '}
        to people with Stock manage. Open the item, see why it may be, and tap <strong>Mark as reviewed</strong>{' '}
        (with what you found, if you like). Once every flagged item is reviewed it goes from there.{' '}
        <strong>Not reviewed after all</strong> asks first, as it takes the review and its note away. Without Stock
        manage the tab is view only (it says so): the figures show, but closing, reopening and reviewing don&apos;t.
        <strong> By venue</strong> shows a closed period&apos;s items as they were flagged when it was closed.
      </P>
      <H3>The variance band</H3>
      <P>
        Settings, <strong>Limits and orders</strong> has the limits, also called the band (Stock manage): a venue is flagged when
        more than a share of its net food and drink sales in a period can&apos;t be explained (1% by default), and an
        item when what isn&apos;t explained, missing or over, is more than a share of what sales took (3%) and more than a sum
        in pounds (£50).
      </P>
      <P>
        Ask Pepper <em>what was our food cost last week against theoretical?</em> or <em>where are we losing
        stock?</em> for a period&apos;s food cost and its flagged items, and <em>why are we short on chicken?</em> for
        one item&apos;s figures and evidence. Pepper can close a period when a manager asks; reopening one is done on the Variance tab. Reports have
        <strong> Stock variance by period</strong>, <strong>Food cost by period</strong> and <strong>Stock
        periods</strong>, with the starters <strong>Variance by item</strong> and <strong>Theoretical against
        actual food cost by week</strong>. A period whose counts left out an item sales used has no actual food
        cost there either, and the actual food cost % over several periods counts only the sales of the periods
        that have one.
      </P>
      <H3>Food cost and drink cost apart</H3>
      <P>
        <strong>Food cost %</strong> is what food used over what food sold for, and <strong>drink cost %</strong> the
        same for drinks. Retail goods are in neither, on either side: not their sales, nor the stock they took. A
        dish counts as a drink when it sits in a menu section that holds drinks. The first guess comes from the
        section&apos;s name (<em>Wine</em>, <em>Hot drinks</em>, <em>Cocktails</em>), else its menu&apos;s name.
        Someone with Costing manage puts it right on <strong>Menu margins</strong>, <strong>Cost targets</strong>, under{' '}
        <strong>Drinks</strong> at its foot: tick the sections that are drinks and press <strong>Save</strong>. The last two
        weeks are worked out again within minutes; a closed period keeps what it was closed with.
      </P>
      <P>
        A meal deal counts where its own section does, the drink in it included. An item needs no setting:
        what it cost is shared by what the dishes that used it were, so lemons used half in curries and half in
        cocktails are half food, half drink. An item nothing sold has used lately counts as food.
      </P>
      <H3>Food cost week by week</H3>
      <P>
        The <strong>Food cost</strong> card on a dashboard (Add a card, Stock and costing) shows it a week at a time
        (for people with Costing view and Till reports view). Cash-up shows the cash only, not food cost. <strong>By the recipes, this week</strong> is what the week&apos;s sales should have used
        by their recipes, as a share of its net food sales; dishes sold without a full recipe make it read low, and so
        do open items and dishes no longer on a menu (their sales count, with nothing to cost them by): <strong>How this is worked out</strong> on the card says
        how many of each. <strong>Counted</strong> needs a full count at the start and the end, and a week rarely starts and
        ends on a count: the card shows the actual of the stock period
        that covers the whole week (and says it is the period&apos;s figure, not the week&apos;s), else the latest
        closed period, named with its dates. With neither, it says it needs a full count at the start and the end. Drinks have
        the same figures under food.
      </P>
      <H3>A week between counts: the estimate</H3>
      <P>
        Most weeks fall between counts, so the card also gives an <strong>Estimate, this week</strong>, in a dashed
        box and with <em>about</em> before the figure: it is never a counted figure. It starts from the week&apos;s cost by the recipes,
        adds waste and takes off stock adjustments, and adds the week&apos;s part of the losses your counts found,
        spread evenly over the days between them. How this is worked out says each part in pounds and what it rests on:
      </P>
      <DataTable
        head={['It rests on', 'When', 'How firm it is']}
        rows={[
          ['A stock period', 'The week lies between two full counts', 'Firm on the total, but how the loss fell week by week isn\'t known'],
          ['Key-item counts', 'Some items were counted around the week since the last full count', 'As firm as the share of what sales used that was counted, which it says; the rest is taken at the recipes'],
          ['The running period', 'Nothing has been counted since the week began', 'The least firm: the losses of the last counts are carried on (for up to 62 days). A key-item count makes it firmer'],
        ]}
      />
      <P>
        An item that has never been counted twice adds only its waste, so counting your dearest items every week does
        most of the work. With no item counted twice there is no estimate, and the card says so.
      </P>
      <H3>On dashboards and the Overview</H3>
      <P>
        <strong>Add a card</strong> on any dashboard has a <strong>Stock and costing</strong> group:
      </P>
      <DataTable
        head={['Card', 'Shows', 'Needs']}
        rows={[
          ['Food cost % actual and theoretical', 'The week\'s food and drink cost with its estimate, and the latest closed periods\' actual against theoretical', 'Costing view and Till reports view'],
          ['Waste this week by reason', 'The dashboard week\'s waste by reason, till voids included', 'Stock view (values with Costing view)'],
          ['Top variance items', 'The newest stock period\'s flagged items and biggest unexplained losses', 'Stock view (pounds with Costing view)'],
          ['Margin by menu', 'What sold in the week by menu: net sales, gross profit and cost % at what was paid (a dish taken off since stays under the menu it sold on)', 'Costing view (sales with Till reports view)'],
        ]}
      />
      <P>
        While the dashboard is on today, these cards show the venue&apos;s trading week: between midnight and the day
        start on a Monday that is still last week, and each card names its week.
      </P>
      <P>
        Home shows the week&apos;s food cost by the recipes (and drinks) among the day&apos;s figures at the top, to people with
        Costing view and Till reports view. It opens Menu margins at Sold.
      </P>
      <P>
        The Overview has a <strong>Stock</strong> card (Change the layout, Add a card): each venue in a line with what
        waits (counts to approve, transfers to receive, flagged items to review), when it was last fully counted and,
        with Costing view and Till reports view, this week&apos;s food cost by the recipes and the latest counted one.
        This week is the venue&apos;s trading week: a trading day runs from the till&apos;s day start (04:00 when
        the venue has no till settings) to the next, so between midnight and the day start on a Monday the card
        still shows last week, which that night&apos;s sales and waste belong to.
      </P>
      <H3>Dishes over their cost target, and set-up gaps</H3>
      <P>
        Home and the phone&apos;s Today show <strong>Dishes over the cost target</strong> to people with Costing view when dishes on a
        venue&apos;s live menus cost more than the target on Menu margins (at today&apos;s supplier prices, at the order
        type where each is worst): the dearest first, and how many are over the limit. It opens Menu margins at the
        venue. Home suggests the set-up still missing to whoever manages it: no storage areas at a venue (Stock, opening
        Stock&apos;s Settings), best sellers with no recipe (Recipes, opening What to fix on the Recipes page),
        and items used in recipes with no supplier price (Supplier orders setup, opening Items and prices). An item counts
        as having no price when it has no supplier price that is switched on from a supplier that is switched on, and
        no delivery booked in: the same test Menu margins costs by. Someone who manages Supplier orders setup is offered it
        even when they can&apos;t open Supplier orders, the page Items and prices sits under in the menu.
      </P>
      <H3>Rules on food cost and waste</H3>
      <P>
        Rules (Settings, Rules, or say it to Pepper) can start from three more things: <em>When a dish goes over 35%,
        tell the owner</em>; <em>When a stock period closes over the band, add an H&amp;S action for the manager</em>;
        <em> When waste over £50 is logged, tell the owner</em>. A dish going over its target is looked for every hour,
        and at once when a supplier price changes in the app (Price creep and cost alerts), and tells once: it tells again only after the dish has come back under and gone over again (or from over the
        target to over the limit). A rule with a percentage of its own (<em>over 35%</em>) tells once as the dish passes
        that figure, whether that is the step that takes it over the target or a price rise after it, and not again
        while it stays above. A period tells when it is closed with its unexplained loss over the venue&apos;s band
        or with flagged items. Both can be about <strong>one item</strong>: <em>When a period closes with chicken over £20,
        tell the owner</em> looks at the chicken&apos;s own loss, flagged or not (with no amount, it tells when the item is
        flagged), and <em>When salmon is wasted, tell the chef</em> also hears of a wasted dish with salmon in it.
        Waste is logged waste and dishes voided on the till as wasted (within ten minutes). An undo or a
        reversal is only told by a rule that asks for one (<strong>How it came</strong>). Costs and shares of sales are left out of a notice for people who can&apos;t see them, and
        can&apos;t go into an H&amp;S action at all (everyone who reads the action log would see them). Making a rule on a
        dish&apos;s cost needs Costing view; on waste, Stock view (and Costing view to use an amount); on a period, Stock
        view (and Costing view and Till reports view to use an amount, or to put the unexplained loss in its text: the
        points over the band are a share of sales).
      </P>
      <H3>Forecasts and suggested orders</H3>
      <P>
        Macaroonie forecasts what each item will use from what sales took. For a day, it takes what sales used on the
        same weekday over the last four weeks, later weeks counting for more (Tuesdays use 6.2 kg), and moves it by what
        the <strong>sales forecast</strong> says that day will sell (<em>sales forecast 18% above recent Tuesdays (Boxing
        Day, bookings)</em>). The trend, the time of year, bank holidays, bookings, the weather and what is on nearby are
        all in that forecast (see Forecast). Bookings move only the part sold on the till: online orders and kiosks
        don&apos;t follow them.
      </P>
      <P>
        Where the sales forecast has too little to go on, the covers booked are used instead, against what was usually
        booked as far ahead (<em>18% more covers booked</em>). Days the venue was closed are left out of the usual, and a
        day it will be closed (its opening times) uses nothing. A weekday with no sales worked out yet uses an average
        day. Today counts only what is left after what sales took so far. What leaves the shelf without a sale (waste,
        staff food logged as waste, transfers to other venues) is added at what is usual for an open day; one bad week
        doesn&apos;t change it.
      </P>
      <P>
        <strong>Suggest</strong> on the order form (see Supplier orders in this guide) uses it: for each line from
        a supplier, the forecast until the <em>delivery after this one</em> (the order arrives on the supplier&apos;s next
        delivery, or the day you pick, and has to last until the one after), plus the <strong>buffer</strong>, less what is
        on hand and what is on its way in time, placed orders and transfers in, in whole packs up to the supplier&apos;s minimum. An item sales
        never used in the four weeks (cleaning stock, an item with no recipe) is filled up to its usual amount instead; with no
        usual amount either it isn&apos;t suggested.
      </P>
      <DataTable
        head={['Where', 'What']}
        rows={[
          ['Stock, Settings, Limits and orders', 'Suggested orders: how much more than the forecast to order, to be safe (the buffer; 10% unless you change it). Stock manage.'],
          ['Reports, Suggested orders', 'Every suggestion beside what was placed with the supplier (as those orders stand, after any change, split or cancellation) and what arrived, and, once its days have passed, what was really used against the forecast. The starter How good are the suggested orders sums it up by item (add the supplier as a column with View on Supplier orders). Stock view shows the suggestions and the forecast; what the restaurant order did with them (its supplier, what was placed and received, who and when) needs View on Supplier orders as well, as Restaurant orders does.'],
          ['Pepper', 'Ask "what should we order from Brakes?": suggested_order gives each item\'s packs and why. It orders nothing. Ask it to "fill the order with what you suggest from Brakes" and it puts the amounts on your draft once you confirm the card, over what is typed on those lines, and keeps each suggestion for the report as Suggest does. Then check the order and place it.'],
        ]}
      />
      <InfoBox type="info">
        The forecast reads usage from sales, so it is as good as the recipes: a dish with no recipe uses nothing, and
        its items look quieter than they are.
      </InfoBox>
      <H3>Goods returned to the supplier</H3>
      <P>
        A return to the supplier (Supplier orders, a delivery&apos;s <strong>Return items</strong>: see Supplier orders, Returns to
        the supplier and credit notes) takes the goods off stock at the venue the moment it is made, or at the
        delivery&apos;s time when they went back with the driver. The item&apos;s page on On hand says what was <em>returned to
        suppliers</em> since its count, its history shows the return (valued at what was paid, for people who see supplier prices), a count&apos;s expected
        figure leaves it out, and variance takes it out of what was used. Cancelling a return puts the stock back as it
        was; a refused one stays off (the goods went).
      </P>
    </section>
  )
}
