// src/pages/help/online-orders.jsx
// The Help page's "Online Orders" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, InfoBox, DataTable } from './parts.jsx'

export const id = 'online-orders'
export const label = 'Online Orders'
export const order = 340

// ── ONLINE ORDERS ───────────────────────────────
export function Section() {
  return (
    <section id="online-orders" data-help="">
      <H2>Online Orders</H2>
      <P>
        Guests can order food on your website, for collection or for delivery, now or for a day to
        come. They pay online, when they collect or at the door. Orders arrive on the <strong>Online orders</strong> page (Service in the
        menu), and on a phone at <strong>/mobile → Online orders</strong>.
      </P>
      <H3>Setting it up</H3>
      <P>
        Open <strong>Online ordering setup</strong> (in the menu, or at the foot of Online orders), at
        the venue in the bar at the top. It says whether guests can order there and lists what still stops them,
        each with a button to where it is put right: no menu online, no hours, no way to pay, or your website
        switched off. The settings are in five parts, <strong>Taking orders</strong>,{' '}
        <strong>Menus and times</strong>, <strong>Delivery</strong>, <strong>Payment</strong> and <strong>Messages</strong>, with one{' '}
        <strong>Save changes</strong> for all of them. Nothing changes on your website until you switch on{' '}
        <strong>Take online orders</strong> and save.
      </P>
      <P>
        To send guests there, point a button at <strong>Order online</strong>: any link on your website
        offers it. Services such as Deliveroo or Uber Eats go in a <strong>Ways to order</strong> block.
      </P>
      <P>
        Your ordering page is in the <strong>Page builder</strong>, under Pages: <strong>Order online</strong>.
        Add a Welcome banner, your opening hours or any other blocks around the Online ordering block to make
        it your own. On a phone the category tabs scroll sideways and a basket bar sits at the
        bottom of the screen.
      </P>
      <P>
        Select the Online ordering block in the page builder to change how it looks and works:
      </P>
      <DataTable
        head={['Setting', 'What it does']}
        rows={[
          ['Title and Words under the title', "Yours in place of the venue's name and \"Order for collection\", or hide either. Type {venue} or {address} to fill in the venue's name or address."],
          ['Basket, Where it shows', "Beside the menu (the usual; on phones it is always behind a button), or Behind a button: it floats at the bottom on every screen and the menu has the full width."],
          ['Keep the basket in view while scrolling', "On computers and tablets, the basket beside the menu stays on screen as guests scroll. A long basket scrolls inside itself."],
          ['Show promotions', "The promo box, with the promotions marked to show in it (see Promo box on the ordering page)."],
          ['Behind the basket, Words in the basket', "Its colours, from your brand. Pick one for the words when what is behind them is dark; the basket's buttons then use it too."],
          ['Show the VAT under the total', "Adds \"Includes VAT £x\" in the basket and at checkout."],
          ['Keep the categories in view while scrolling', "The menu and category tabs (and the search) stay at the top, with the one the guest is in marked."],
          ['Room for your website\'s header', "Leave it at 0: what stays in view sits just below your website's header by itself. Type a height only if it doesn't."],
          ['A search box', "Guests search every menu by a dish's name or description. How the search shows: a box across the page, or a magnifier at the start of the categories, on phones or everywhere, which takes less room. A tap on it opens the box and the cross closes it."],
          ['Make house favourites stand out', "Dishes ticked as House favourite on the Menus page get a badge (your words) and a coloured edge, and a colour behind them and for their words if you pick one."],
          ['Let guests add a note to a dish', "Turn off to remove the \"Note for the kitchen\" box on dishes. The allergy and order notes at checkout stay."],
        ]}
      />
      <P>
        These settings are part of the page, so on your live site they appear after you
        Publish, like any other page change. The preview shows them straight away.
      </P>
      <P>
        Dishes a guest already has in their basket show a small basket badge with how many they
        have, and an outline in your main colour, so they can see what they've picked while they
        browse.
      </P>
      <P>
        When a guest taps Add, the dish&apos;s picture zooms out and flies into the basket (the
        basket beside the menu, or the View basket bar on a phone), which gives a little bounce as
        it lands. A meal deal&apos;s last page has no picture, so its picture flies from the Add
        button. Dishes without a picture, and guests whose phone or computer is set to reduce
        motion, get no flight. No setting: always on.
      </P>
      <P>
        A menu with set times shows them to guests ("Dinner is available every day
        18:00–22:00"), and guests can browse and add from it outside those hours to order for
        later. At checkout only collection times when every dish in the basket is served are
        offered, and the order is checked again when it is placed. A menu whose dates have not
        started or have ended is not shown.
      </P>
      <DataTable
        head={['Setting', 'What it does']}
        rows={[
          ['Menus', "The menus guests can order from at this location, with their times. Which menus are online, and when each is on, are set on Menus > Menu times (the Website column), together with the kiosks and tills: Change on Menu times opens it. Dishes you switch off for ordering, or dishes without a price, are left out."],
          ['When guests can collect', "For each day. Filled in from your opening hours the first time. Add times gives a day more than one, such as lunch and dinner. A day with none takes no orders. For a night that runs past midnight, end it at 23:59 and start the next day at 00:00. Deliveries are offered in the same hours."],
          ['Days with times of their own', "A date with other times, or none (closed): see New Year's Eve and other days below."],
          ['An order is ready ... minutes after it comes in', "The earliest a new order can be ready. An order for as soon as possible is promised this many minutes from now."],
          ['Guests choose a time every ... minutes, at most ... orders for each', "Guests pick a collection time from these. A time that is full can't be picked; leave the number empty for no limit."],
          ['Guests can order ... days ahead', "0 is today only."],
          ['Guests can ask for it as soon as possible', "On: they needn't pick a time."],
          ['Pause for now', "Guests still see the menu but can't order. It stays paused until someone resumes it, here or with Resume orders on Online orders. You can write what guests read meanwhile."],
          ['Smallest order and tips', "The least a basket can come to, and the tips offered at checkout: up to five whole numbers from 1 to 50, with a comma between them. One that can't be offered, such as 12.5, is named beside the box and nothing is saved until you change it."],
          ['Collection orders are / Count online sales under', "The order type online collection orders count as (Collection to start with): it decides each dish's tax (Menus, Tax rates) and how the order shows in the kitchen. Optionally, the revenue stream online sales count under (Store tech), for reports and tax exceptions that name it."],
          ['Accept new orders without asking', "Off: each new order waits on the board until someone taps Accept. On: it goes straight to Being made."],
          ['How guests pay', "Pay at the counter, Card (Stripe) once your Stripe account is connected (see Card payments with Stripe below), and Test payment for trying the flow before going live: no money moves, so turn it off before real orders. With more than one, drag them into the order guests see."],
          ['Messages', "Collection instructions (on the ordering page, and in the order confirmed and order ready emails) and a note for the order confirmed email. Each is left out of an email while it is empty. The buttons under them open each order email on the Emails page."],
        ]}
      />
      <P>
        Staff can pause orders, or take them later today, from Online orders while you have the setup open:
        your save keeps what they did, and changes only what you changed.
      </P>
      <P>
        On your website, the ordering page is <Mono>/order</Mono> (with several venues, guests
        pick a location first). Link to it from any button: the link picker lists{' '}
        <strong>Order online</strong>, and the Ways to order block&apos;s &quot;Order with us&quot; card
        points there.
      </P>
      <H3>Collection only, delivery only, or both</H3>
      <P>
        In <strong>Online ordering setup</strong>, on <strong>Taking orders</strong>, choose{' '}
        <strong>How guests get their order</strong>, then <strong>Save changes</strong>. It is set for each venue.
      </P>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li><strong>Collection only</strong>: delivery isn&apos;t offered. Your areas and charges are kept for when you offer it again.</li>
        <li><strong>Delivery only</strong>: the ordering page asks for a postcode straight away, and nobody can order to
          collect. A guest you don&apos;t deliver to can&apos;t order.</li>
        <li><strong>Both</strong>: guests choose on the ordering page.</li>
      </ul>
      <P>
        Orders already in aren&apos;t changed. A guest who was ordering when you changed it is told at checkout, and
        keeps their basket. To stop every online order, use <strong>Pause for now</strong> or switch{' '}
        <strong>Take online orders</strong> off.
      </P>
      <H3>Delivery by postcode</H3>
      <P>
        Your own driver brings the orders: no courier is booked, and there is no map. In{' '}
        <strong>Online ordering setup</strong>, open <strong>Delivery</strong>:
      </P>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Tap <strong>Offer delivery</strong> if it is off.</li>
        <li><strong>Add an area</strong> for each charge you want. Type its postcodes with commas between them: a
          whole one (SG12 9DP), or the start of one (SG12 9, or SG12 for the whole district). SG1 never takes in SG12.
          Type each one: a range such as SG12-SG14 isn&apos;t taken.
          Where two areas fit, the closer one counts, so one street can cost more than the district round it.</li>
        <li>Give each area its <strong>Delivery charge</strong> (£0.00 is free) and its <strong>Smallest order</strong>.
          Leave the smallest order empty to use the one on Payment.</li>
        <li>Say how many <strong>minutes on the road</strong> to allow, and if you like the most deliveries for each time.</li>
        <li>Choose how they are paid: online (Payment), or switch on <strong>Guests can pay the driver</strong>. With
          neither, guests don&apos;t see Delivery and the page says why. If you only deliver, they can&apos;t order at all until you choose one.</li>
        <li><strong>Save changes</strong>.</li>
      </ol>
      <P>
        On your ordering page guests choose <strong>Collection</strong> or <strong>Delivery</strong> and type their
        postcode. They read at once whether you deliver there, the charge and the smallest order. The basket shows the
        charge as its own line, and at checkout they type the address and a note for the driver. The address isn&apos;t
        checked: only the postcode decides whether you deliver.
      </P>
      <P>
        Macaroonie also looks up whether the postcode exists, on a free list. If it isn&apos;t there, or Royal Mail no
        longer uses it, the page asks the guest to check it. They can still order, because the list can be up to three
        months old and a new street may be missing. Northern Ireland postcodes (BT) aren&apos;t looked up, and nothing is
        said when the list can&apos;t be reached. There is nothing to set up.
      </P>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>The time a guest picks is when the food reaches them. The kitchen sees it that many minutes on the road earlier.</li>
        <li>On Online orders a delivery says so on its card with its postcode. Open it for the address, the note for the
          driver and when it should leave. <strong>Print ticket</strong> prints the address too.</li>
        <li>Tap <strong>Ready</strong>, then <strong>Sent out</strong> when the driver leaves: the guest gets the Order on
          its way email. When a driver was paid at the door, open the order under Done and mark it paid. Until then the
          page says how many deliveries were sent out and not marked paid.</li>
        <li>The delivery charge takes the highest VAT rate of the dishes in the order. Check with your accountant that
          this is right for you.</li>
        <li>The <strong>Delivery confirmed</strong> and <strong>Order on its way</strong> emails can be changed on the
          Emails page, like the others.</li>
      </ul>
      <H3>Guests pick their address from a list</H3>
      <P>
        At checkout a guest can tap <strong>Find my address</strong> and pick theirs from the list for their postcode, so
        the driver gets the right door number. It is off until you add a key from <strong>Ideal Postcodes</strong>, a
        company that has Royal Mail&apos;s list. You have your own account with them and pay them for each lookup.
      </P>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Open an account at Ideal Postcodes and buy lookups there. Copy the <strong>API key</strong>, which starts with ak_. Leave its list of allowed websites empty.</li>
        <li>In <strong>Online ordering setup</strong>, open <strong>Delivery</strong> and find <strong>Guests pick their address from a list</strong>.</li>
        <li>Paste the key and tap <strong>Save key</strong>. It works at every venue in your group that delivers.</li>
        <li>Say how many addresses to look up in a day at most. It starts at 50.</li>
      </ol>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>One tap on Find my address uses one lookup, whether or not they order. A postcode with no addresses uses none, and neither does a guest who types their address.</li>
        <li>The page shows how many were used today, this month and last month. What you have left is in your Ideal Postcodes account.</li>
        <li>One visitor can look up five postcodes an hour. After that, or once your limit for the day is reached, guests type their address as before. The same happens when the service is down or you run out of lookups, and the page here says why.</li>
        <li>A guest can change what they picked, or type an address that isn&apos;t in the list. Only the postcode decides whether you deliver, and what it costs.</li>
        <li>The lists aren&apos;t kept: only the address on an order is.</li>
      </ul>
      <H3>New Year's Eve and other days with their own times</H3>
      <P>
        In <strong>Menus and times</strong>, under <strong>Days with times of their own</strong>, tap{' '}
        <strong>Add a day</strong>, pick the date, name it and change its times (it starts with that weekday&apos;s usual
        ones). On that date these are used, not the week&apos;s. Take every time off to close the day: do this for
        1 January if you are shut. Closed days set for bookings
        don&apos;t close online ordering.
      </P>
      <P>
        Tick <strong>Guests can order for it already</strong> to take orders for it now, however far ahead it is. Your
        ordering page then offers <strong>Order for this day</strong>. For a menu that is only on that day, give the menu
        its dates on Menus &gt; Menu times.
      </P>
      <H3>Orders for a later day</H3>
      <P>
        Orders for days to come are said at the top of today&apos;s board (&quot;4 orders for Thursday 31 December, 2 to
        accept&quot;), with a button to that day. The sound plays for them too, and Today lists the ones waiting to be
        accepted. The kitchen screens get an accepted order about 10 hours before it is due, so tomorrow&apos;s orders
        don&apos;t sit among today&apos;s.
      </P>
      <H3>Card payments with Stripe</H3>
      <P>
        Guests can pay online by card, Apple Pay or Google Pay. The money goes straight to your own Stripe
        account (you see the payments, payouts and any disputes in your Stripe dashboard); the platform&apos;s
        fee for online orders, if it has one, is taken from each payment by Stripe.
      </P>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Online orders → <strong>Online ordering setup</strong> → Payment → <strong>Your Stripe account</strong> →{' '}
          <strong>Connect Stripe</strong> (an owner or admin). Stripe&apos;s own page asks for your business details and
          bank account, then sends you back here.</li>
        <li>Back here the card says how it went: <strong>Your Stripe sign-up isn&apos;t finished</strong> (tap{' '}
          <strong>Carry on at Stripe</strong>), <strong>Stripe is checking your details</strong> (Stripe emails you if it
          needs anything; tap <strong>Check again</strong> later), or <strong>Stripe is connected and can take payments</strong>.</li>
        <li>Tick <strong>Card (Stripe)</strong> under How guests pay and save. Until Stripe says your account can
          take payments, guests don&apos;t see it.</li>
      </ol>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>At checkout guests see <strong>Card</strong>: Stripe&apos;s card form opens on the next page. A declined card
          says so and they can try another; the order reaches the kitchen only once the payment goes through.</li>
        <li>A guest who leaves before paying can pay from the order&apos;s page (<strong>Pay now</strong>). Unpaid orders
          are cancelled after a while, as with any online payment.</li>
        <li>Refunds from the order (Online orders, the order, <strong>Refund</strong>) go back to the guest&apos;s card
          through Stripe, with the platform&apos;s fee on that amount. Rejecting or cancelling a paid order refunds it.</li>
        <li>Apple Pay and Google Pay are set up for your website&apos;s address when the account is ready (the card lists
          each address). A custom domain added later is added the next time you tap <strong>Check again</strong>.</li>
        <li><strong>Disconnect</strong> (asks first) takes Card (Stripe) off checkout and stops Stripe card machines on the
          account. The account and its payments stay at Stripe, still linked to the platform there, so orders, deposits
          and voucher sales paid on it are still refunded from here onto it, after you disconnect it and after you connect another
          account. Only Stripe itself can refuse that (if the account was closed or cut off from the platform), in its
          own words.</li>
        <li>The same account can run your Stripe card machines on tills and kiosks (Card machines, below).</li>
      </ul>
      <H3>Your own Stripe account</H3>
      <P>
        Some groups take card payments on a Stripe account of their own that isn&apos;t linked to Macaroonie at all.
        The platform sets this for your group (ask your Macaroonie contact); Your Stripe account then says{' '}
        <strong>The platform has set your group to take card payments on its own Stripe account</strong> and asks for
        the account&apos;s keys instead of offering Connect Stripe.
      </P>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>In your Stripe dashboard open <strong>Developers → API keys</strong>. Copy the <strong>Secret key</strong>{' '}
          (sk_live_...) and the <strong>Publishable key</strong> (pk_live_...). Test keys (sk_test_, pk_test_) work for
          trying it out; both keys must be from the same account and both live or both test.</li>
        <li>Online orders → <strong>Online ordering setup</strong> → <strong>Your Stripe account</strong> (or Card machines, or
          Gift vouchers → Settings: it is the same card), paste them and tap <strong>Check and save keys</strong>{' '}
          (an owner or admin).</li>
        <li>We check the keys with Stripe, set up payment notices on your Stripe account (you will see an endpoint
          called Macaroonie in Developers → Webhooks: leave it there) and store the keys locked. Only their last four
          characters are shown again. The card then says <strong>Your own Stripe account is ready</strong>.</li>
      </ol>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>To check the publishable key is from the same account, we start a payment of 1.00 (in your account&apos;s currency) with the secret key, look it
          up with the publishable key and cancel it at once. It is never paid; you may see it in your Stripe dashboard
          as a cancelled payment called &quot;Macaroonie: checking your publishable key&quot;. Keys from two accounts
          are refused in words.</li>
        <li>With live keys, Stripe must have activated the account (business details, bank account). Until it has, the
          card says <strong>Stripe can&apos;t take payments on your account yet</strong>, and card payments online,
          deposits, gift voucher sales and Stripe card machines stay off. Finish it in your Stripe dashboard, then tap{' '}
          <strong>Check again</strong> (the card also checks by itself when it was last checked over 5 minutes ago).
          Test keys take test payments either way; the card says when Stripe hasn&apos;t activated the account for real
          payments yet.</li>
      </ul>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>A restricted key (rk_live_...) works too. Give it Account read, and write for PaymentIntents, Refunds,
          Webhook endpoints, Payment method domains and, for card machines, Terminal. If something is missing the card
          says which.</li>
        <li>No platform fee is taken on payments to your own account: Stripe allows one only through Connect, so
          orders and gift voucher sales record a fee of 0.</li>
        <li><strong>Change the keys</strong> after rolling a key in Stripe: the new keys are checked and the notices set up
          again, and the old notices endpoint is taken off your account (with the new key when the old one was rolled
          and Stripe no longer takes it). Until you add the new key, refunds and payments say{' '}
          <strong>Stripe doesn&apos;t accept your group&apos;s saved secret key any more</strong>: add your keys again
          here. Once <strong>Check again</strong> (or the card&apos;s own check after 5 minutes) finds the key refused,
          the card says <strong>Stripe doesn&apos;t accept your saved secret key</strong>, and card payments online,
          deposits, gift voucher sales and Stripe card machines stay off until the keys are added again (test keys
          too). That is about the key, not the account: it never says to finish activating.{' '}
          <strong>Remove the keys</strong> (asks first) stops card payments until keys are added again.</li>
        <li>Each payment is refunded on the account it was paid to, in the mode it was paid in. If the platform later
          moves your group back to Connect (or you add keys of another account), payments taken before can&apos;t be
          refunded here any more: the order or sale says so, and you refund them in that account&apos;s Stripe
          dashboard. The same goes for test payments once you change to live keys (and live payments if you go back to
          test keys): refund or look at them in your Stripe dashboard with Test mode on (or off). Through Macaroonie
          (Stripe Connect) the keys are the platform&apos;s: when the platform changes from test keys to live ones, a
          test payment says the platform&apos;s Stripe keys are live keys now, and you refund it in your Stripe
          dashboard with Test mode on.</li>
      </ul>
      <H3>Dishes and options</H3>
      <P>
        On the <strong>Menus</strong> page, open a dish and then <strong>Ordering</strong>: tick{' '}
        <strong>Guests can order it online</strong>. Its VAT comes from <strong>Tax</strong> on the
        dish (under More details), its section or its menu, with exceptions for order types such as Collection,
        so you can set a whole section of cold dishes to 0% for takeaway once instead of dish by
        dish (see Tax, Order Types &amp; Streams). In the UK hot takeaway food is 20% and most cold
        takeaway food is 0%.
      </P>
      <P>
        <strong>The fewest they can order</strong>, in the same place (&minus; and + buttons; None is no
        minimum), makes guests order at least that many of a dish, for example 2 spring rolls. It counts every
        portion of the dish in the basket whatever the options. The dish card on your ordering page
        shows <em>Min 2</em>, the dish window starts at the minimum and won't go below it, and taking
        the basket below the minimum removes the dish. The dish&apos;s row on the Menus page says{' '}
        <em>at least 2 online</em>.
      </P>
      <P>
        Choices come from <strong>Menus → Dish options</strong>. Each group says how many a guest
        picks and what the price does: a protein or size group says{' '}
        <strong>Pick 1. The option sets the price.</strong> An extras group says, for example,{' '}
        <strong>Pick up to 3. Prices are added to the dish.</strong> Where the option sets the price, one
        left empty or at £0 keeps the dish&apos;s own price: a flavour group with every flavour at £0 on
        a £12.99 dish sells at £12.99 (not £0), and the menu doesn&apos;t say &quot;from&quot; unless the
        options really change the price.
      </P>
      <P>
        Two choices in the menu&apos;s <strong>Settings</strong>, under <strong>Prices and tax</strong>, apply
        to online ordering, the self-order kiosks and the tills too, the same as on your website and printed
        menu. <strong>Leave out options with no price</strong> leaves options with no price (or £0) out, so
        guests and staff can&apos;t pick them. <strong>Don&apos;t show £0.00 beside an option</strong>{' '}
        keeps a £0 option but shows no price next to it.
        An option with no price of its own leaves the dish at its own price.
      </P>
      <P>
        <strong>Combos online.</strong> A combo&apos;s card shows its price (&ldquo;from £11.00&rdquo;
        when choices can cost more). Tapping it goes one step at a time: Step 1 of 4 at the top,
        Back and Next at the bottom (Next says what&apos;s missing until the step is done), each
        picked dish&apos;s options under it (as the deal asks them, see Menus &rarr; Options in a
        meal deal), and a last page that lists the whole combo with the
        quantity, a note and Add. Groups set to <strong>Wait behind a button, don&apos;t open by
        itself</strong> wait behind &ldquo;+ Extras&rdquo;, and groups that allow more than once have &minus; and + counters. The basket lists each
        combo&apos;s picks under it, and an automatic combo found among separate dishes shows its saving
        as a line in the basket. Orders, the confirmation email, the orders board and the kitchen screens
        show the picks too.
      </P>
      <H3>Privacy at checkout</H3>
      <P>
        Guests see a <strong>Your privacy</strong> section before they can place an order, with
        two boxes:
      </P>
      <DataTable
        head={['Box', 'What it means']}
        rows={[
          ['Order details (required)', "The guest agrees that your business uses their name, email, phone and any allergy information only to prepare the order and contact them about it. Place order stays greyed out until it is ticked."],
          ['Newsletter (optional, unticked)', "Your group's newsletter sentence (Settings → Your business). Ticking it adds the guest to the newsletter (see Customers & GDPR)."],
        ]}
      />
      <P>
        The order box names your <strong>Legal business name</strong> (Settings → Your business),
        for example &ldquo;I agree that One Thai Restaurants Ltd uses my details&hellip;&rdquo;. When
        it is empty the box uses your Brand name (Brand &amp; theme), and when that is empty too,
        your account name. Its wording is fixed: only the name in it changes. The newsletter box
        shows the newsletter sentence from Settings → Your business, or its default (&ldquo;Send me
        the One Thai newsletter&hellip;&rdquo;), with your names filled in.
      </P>
      <P>
        A change to these names or to the newsletter sentence shows at checkout straight away; it
        doesn&apos;t wait for Publish. If you change them while a guest has the checkout open, the
        guest&apos;s order isn&apos;t placed: they see the new words with both boxes unticked, and
        are asked to read them and tick again.
      </P>
      <P>
        If your live website shows a Privacy Policy page (Website, Legal pages and cookies), a link to
        it shows under the boxes. A privacy page you make or rename is linked once you publish your
        website, so guests are never sent to a page they can&apos;t open. Each order keeps a record of exactly what the guest agreed to
        and when, and the order shows it under the guest&apos;s details. Orders placed before a
        change keep the words their guest agreed to.
      </P>
      <H3>Handling orders</H3>
      <DataTable
        head={['To', 'Do this']}
        rows={[
          ['See how it stands', "The line under the page's name says it: how many new orders to accept, how many are being made and how many of those are late, and how many are ready. The Orders tab carries the number of new ones, also while you look at the Report or another day."],
          ['See new orders', "A new order is an amber card under New. The board updates by itself when an order comes in or changes, when orders are paused or resumed and when a dish is sold out, on every tablet and phone showing it, for everyone whose role has Online orders at View or above. It also checks every 30 seconds. If it can't be reached, the orders it has stay on screen and a red line says new ones may be missing."],
          ['Hear new orders', "Tap Turn the sound on once when you open the board (browsers only play sound after a tap). It then says Sound is on. On the phone it is the speaker button."],
          ['Accept', "Tap Accept on the card. Need longer? Open it and tap Accept, 10 min, up to 45 min: the ready time moves only if that is later than the guest's."],
          ['Move it along', "Each card has one filled button, the next step: Ready (the guest gets an email), then Collected. When a card moves, the next one takes its place, so taps do nothing for a moment: a double tap never moves two orders. To mark one as Preparing first, open it."],
          ['See what is late', "Each card says how far off its time is: in 12 minutes, or 4 minutes late in red. A ready order past its time says 4 minutes ago: the guest is late, not the kitchen."],
          ['Push the time back', "Open the order and tap +10 min, +15 min or +30 min. The guest sees the new time on their order page."],
          ['Record payment at the counter', "Open an unpaid order and tap Paid cash or Paid card. Or just tap Collected: with money still to take it asks first (Take £29.61 first?), and Paid cash or Paid card records it and marks the order collected. Collected without paying leaves it Not paid: find it under Done, open it, and the two buttons are still there."],
          ['Refund', "Open the order, tap Refund, say how much to give back (at most what was paid), then Yes, refund. Online payments go back to the card; cash or card-terminal payments are only recorded, so hand the money back."],
          ['Reject or cancel', "Open the order and tap Reject this order (a new one) or Cancel this order. Say why if you like (the guest is told), then Yes. Anything paid online is refunded automatically. If that refund doesn't go through, the order says so in red beside Refund: tap Refund to try again."],
          ['Print a ticket', "Open the order and tap Print ticket: an 80mm ticket, through the browser."],
          ['Run out of a dish', "Sold out at the top of the page, then Today (back on at midnight) or Until back on beside the dish. Back on puts it back. Each tap is saved at once. The till and the signage screens show it too (and the till can set it: hold a dish down)."],
          ['Stop orders for a while', "Pause orders, with an optional message. The box holds the message guests saw last time: change it or clear it. Guests can still see the menu. Tap Resume orders when you are ready."],
          ['Take orders later tonight', "Hours today (the clock on the phone): pick a time, or type one, and Take orders until. Guests can choose collection times up to then, today only: tomorrow goes back to the usual hours. On a day with no ordering hours it opens online ordering from now. Back to the usual hours undoes it. Menus with set times still follow them."],
        ]}
      />
      <InfoBox type="warn">
        Allergy notes show in red on the card, in the order and on the printed ticket. Always
        read them before cooking.
      </InfoBox>
      <P>
        Guests get an email when the order is confirmed (its dishes and totals, with the VAT
        included), when it is ready, and if it is cancelled (with your reason and any refund).
        Each email links to their order page, which updates by itself. You change their words
        and layout on the Emails page (see Order emails below). An unpaid online order is
        released after 30 minutes. The{' '}
        <strong>Report</strong> tab shows orders, sales, average order, tips, refunds, how
        it was paid, your top dishes, discounts given and how often each promotion was used.
      </P>
      <H3>Phone orders paid by a texted link</H3>
      <P>
        A guest rings, you take the order at the till, and they get a text with a link. They see the order and pay on
        their phone. Only then does it go to the kitchen.
      </P>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Connect your texting account first (Texts, Set up), and have card payments working (Payment).</li>
        <li>Under <strong>Online ordering setup</strong>, <strong>Taking orders</strong>, switch on <strong>Phone orders at the till</strong> and choose how many minutes a guest has to pay. It works while online orders are off or paused.</li>
        <li>At the till, tap <strong>Phone</strong>, then <strong>New phone order</strong>. Tap the dishes, then <strong>Guest and time</strong>: collection or delivery, name, mobile, address, when, and allergies. Always ask about allergies: it can&apos;t be sent without an answer.</li>
        <li>Tap <strong>Text the link</strong>. The order waits in the list, with the time left to pay.</li>
        <li>When they pay, the till says so on whatever page it is, and the order is on the kitchen screen and under Online orders, marked <strong>By phone</strong>.</li>
      </ol>
      <DataTable
        head={['When', 'Do this']}
        rows={[
          ['The text didn\'t come', 'Look under the guest\'s name: it says whether the text arrived. Tap Send again, or tap Change and put the number right.'],
          ['They want something else', 'Before they pay: tap Change. They get a new link and the old one stops. Or let guests do it themselves (below). Once they have paid it can\'t be changed: take a second order for more, or cancel it under Online orders, which gives the money back.'],
          ['They didn\'t pay in time', 'The order is dropped and nothing is cooked. Tap Send a new link to start it again with the same dishes.'],
          ['They paid too late, or twice', 'The money goes back to their card by itself, and the list says so.'],
        ]}
      />
      <P>
        <strong>Guests can change it themselves.</strong> Under <strong>Phone orders at the till</strong>, tick what they may
        change before they pay: the dishes, the time, the delivery address, the note for the kitchen. All are off to begin with.
        Their link then has a <strong>Change my order</strong> button. Your menu, sold out dishes, smallest order, delivery areas
        and times are checked again, and they get no extra time to pay. They can add an allergy but never take one off. The till
        tells you when an order changed, what changed and what it cost before. Once it is paid, or after ten changes, they have to ring.
      </P>
      <InfoBox type="tip">
        Phone orders use your online menu, prices, hours, delivery areas and charges. A dish you don&apos;t sell online can&apos;t be
        on one. They count as online sales, so they aren&apos;t in the till&apos;s X or Z report. Who may take one is a till
        role&apos;s <strong>Take phone orders</strong>; anyone else needs a manager&apos;s PIN.
      </InfoBox>
      <H3>Gift vouchers at checkout</H3>
      <P>
        Guests can pay for an online order with your money gift vouchers. At checkout there is a{' '}
        <strong>Gift voucher</strong> box, just above Payment: they tap Have a gift voucher?, type
        the code and Apply, and the order shows what the voucher pays and what is left to pay. Up
        to two vouchers go on one order. A voucher only ever pays up to the order&apos;s total: the
        rest of its balance stays on it for next time.
      </P>
      <DataTable
        head={['When', 'What happens']}
        rows={[
          ['The vouchers pay for everything', "There is no payment to choose: the guest taps Place order and the order comes in paid, like an order paid online. The card shows Paid by gift voucher."],
          ['They pay part, the rest by card', "The guest pays the rest by card. The voucher is held for the order first, so nobody else can spend it, and it is only taken off once the card payment goes through."],
          ['They pay part, the rest at the counter', "The order comes in unpaid with the voucher part already paid. The order says Take £X when the guest collects: take that and tap Paid cash or Paid card as usual. The guest's order page and emails show the same amount still to pay. If the voucher could not be taken when the order was placed (spent elsewhere in the meantime), the whole order is still to pay, and the page and the order say so. A cancelled or released order no longer asks for it."],
          ['The card fails or the guest leaves', "Nothing is taken from the voucher. The hold is let go when the order is released (after 30 minutes unpaid), and the guest can use the voucher again. If the card payment could not even be started, the order is let go at once and so is the voucher. While an order waits for payment, its card shows Gift voucher held until the order is paid; once it is let go, Gift voucher held, then let go."],
          ['The rest is less than the card minimum', "A card payment must be at least 30p (50 in other currencies). When a voucher would leave less than that to pay by card, it pays a little less and keeps the rest on its balance, and the box tells the guest why."],
          ['You reject or cancel the order, or refund it', "The card part goes back to the card first, then the voucher part back onto the voucher, with the refund in its history. A voucher that has expired or been cancelled since keeps the refund in its history but stays expired or cancelled; extending an expired one gives back all it had, the refund included. The cancelled email says the card part and the voucher part separately."],
        ]}
      />
      <P>
        The guest sees a clear answer when a code can&apos;t be used: a code that doesn&apos;t exist, a
        voucher that has been used, one that can&apos;t be used online or at this venue, or a printed card
        (those are for the till only). A voucher held for an order still waiting for payment (the
        guest&apos;s own, left at the card step) says so, with the time it is free again: about 15 minutes
        after that order is let go. When only part of it is held, the rest can still be used and the
        box says how much is held. After ten wrong codes
        from one place in an hour, the box stops taking codes for a while. Only money vouchers work
        online; item vouchers are for the till.
      </P>
      <InfoBox type="info">
        The box shows at checkout while <strong>Gift vouchers are on</strong> (Gift vouchers, Settings).
        A voucher can be used online when its design has <strong>Online ordering</strong> ticked under
        Spent, and the venue is one it can be spent at. In the{' '}
        <strong>Report</strong> and on the <strong>Transactions</strong> tab, Gift voucher is its own
        payment method, and the Online orders report has a Paid by gift voucher figure. Sales still
        count the whole order: the voucher&apos;s money was taken when it was sold, so when you add up
        takings, the Paid by gift voucher amount is not new money.
      </InfoBox>
      <H3>Order emails</H3>
      <P>
        The three order emails, <strong>Order confirmed</strong>, <strong>Order ready</strong>{' '}
        and <strong>Order cancelled</strong>, are designed on the <strong>Emails</strong> page (Guest
        emails explains the designer), like the booking emails: open one from the buttons under Messages in Online ordering setup, or
        tap it on the Emails page under Online orders. Each venue can have words of its own, or
        send the group's; until you save any, guests get the standard ones. Change the subject and
        the words, add pictures and buttons, and move the order's details block (its dishes, options,
        meal deal parts, notes and totals; untick Show the VAT included in the block to leave the VAT
        lines out).
      </P>
      <P>
        Besides the fields every guest email has (Guest emails, Text and fields), such as{' '}
        {'{venue_name}'} in the built-in subjects, words in braces are filled in for each order:{' '}
        {'{guest_name}'}, {'{order_number}'},{' '}
        {'{collect_day}'}, {'{collect_time}'} and {'{collect_words}'} (from for as soon as possible,
        at for a chosen time), {'{order_link}'} for the order page, {'{payment_line}'} (paid online, or
        please pay when you collect, with the amount still to pay when a gift voucher paid part),{' '}
        {'{allergy_note}'}, your {'{collection_instructions}'} and{' '}
        {'{confirmation_note}'}, and on the cancelled email {'{cancel_reason}'} and {'{refund_line}'}
        (the card part refunded to the guest&apos;s account and the gift voucher part put back on the
        voucher, each said on its own).
        A line whose field is empty for an order, such as no allergy note or no refund, is left out.
        Each email sent is listed on Emails sent.
      </P>
      <H3>Transactions: every online sale and how it was paid</H3>
      <P>
        The <strong>Transactions</strong> tab lists every online order of the venue over the days you
        pick, your own online orders and GloriaFood orders together, each with how it
        was paid: Cash, Card at the counter, Card by phone, Paid online, Not marked paid yet, or
        the wording GloriaFood&apos;s export used for imported orders. Pick Today, 7, 30 or 90 days,
        or <strong>Choose days</strong> for any range up to a year.
      </P>
      <DataTable
        head={['Part', 'What it shows']}
        rows={[
          ['Totals', 'Counted orders, sales (tips included, discounts taken off), refunded, net (sales less refunds), tips and the average order.'],
          ['How it was paid', 'Net and number of orders for each way of paying, split between your own online ordering and GloriaFood, and what was refunded.'],
          ['Where they came from', 'The same for your own online ordering and GloriaFood.'],
          ['Every order', 'Each order, newest first: day and time, number, where it came from, status, how it was paid, total, refunded and net. Tap a row for its type, ready time, tips, discounts, delivery and fees, and VAT.'],
        ]}
      />
      <P>
        Narrow it to one place orders come from, to one way of paying (Paid any way shows them all), or
        tick <strong>Only orders that count as sales</strong>. Rejected and cancelled orders,
        and GloriaFood test orders, are listed with a <strong>Not counted</strong> label and left out
        of the totals; online orders still waiting for their online payment aren&apos;t listed. The
        list shows 100 at a time (Show more); <strong>Download as a spreadsheet</strong> saves every row of the
        current view as a CSV file, with money in pounds, for you or your accountant. Guest names and
        contact details are never in the report or the file.
      </P>
      <InfoBox type="info">
        GloriaFood orders are on the same day Cash-up puts them: by fulfil time (or accepted
        time) with your trading day&apos;s start, as set on the GloriaFood link in Cash-up settings.
        Your own online orders are on the day they were for. Refunds of GloriaFood orders happen in
        GloriaFood and aren&apos;t shown here.
      </InfoBox>
      <H3>Deliveroo and Just Eat orders</H3>
      <P>
        Where another tool sends in Deliveroo and Just Eat orders (see Cash-up), they show on past days, under Done, and in
        Transactions. They come after the day, so today&apos;s board never has them, and they can only be looked at. A cancelled,
        rejected or refunded one is listed and not counted. Deliveroo shows a subtotal only, so that is its total here, and
        neither app sends VAT. In Transactions an order is on the trading day it was placed.
      </P>
      <H3>GloriaFood orders on the board</H3>
      <P>
        If the venue takes orders through GloriaFood and is linked in Cash-up settings &gt;
        GloriaFood, switch on <strong>Show GloriaFood orders on the Online orders board</strong> there.
        They then appear on this board (and on the phone) next to your own online orders, with an
        orange <strong>GloriaFood</strong> label, their type (pickup, delivery...) and how they were
        paid. They arrive already accepted, so they start under Being made and chime like new orders.
      </P>
      <P>
        Tap one to see the dishes, notes, delivery address and totals, print a ticket, or move it to
        Preparing, Ready and Collected (Sent for deliveries), or Back to Being made. Those moves only change this board:
        GloriaFood isn&apos;t told, and payments and refunds stay in GloriaFood. An order cancelled in
        GloriaFood shows as Cancelled. GloriaFood orders aren&apos;t in the Report tab; they are in
        the Transactions tab.
      </P>
      <P>
        With kitchen screens, GloriaFood orders can go to the kitchen too (Store tech → Kitchen
        screens → Online orders, see Kitchen screens). The kitchen then moves them to Ready and
        Collected here, and Ready or Collected here takes them off the kitchen screens.
      </P>
      <P>
        Orders you imported from GloriaFood&apos;s order export show too, but only on past days (go back
        with the arrows or pick a day): under <strong>Done</strong>, which opens by itself on a past day,
        with a grey <strong>Imported</strong> label. They are a record, so they can be looked at but not
        moved or printed, and they have no dishes or customer details (the export doesn&apos;t include
        them). The count at the top leaves out GloriaFood test orders. To check orders against a cash-up
        day, use <strong>GloriaFood orders</strong> on that day instead (see Cash-up): the board
        groups orders by calendar day, Cash-up by your trading day.
      </P>
      <H3>Promotions</H3>
      <P>
        Discounts for online ordering and the till live on <strong>Promotions</strong> (under Menus, or at
        the foot of Online orders). Each one says in words what it gives and when, for example
        &quot;20% off orders of £30 or more, Mon to Thu, until 31 Jan&quot;, and whether it is on:
        On now, Next on (and when), Starts (and when), Ended, Used up or Switched off.
      </P>
      <P>
        Tap <strong>New promotion</strong>, fill it in and press <strong>Add promotion</strong>. The line above
        that button says the offer in words as you make it. Tap one in the list to change it, then{' '}
        <strong>Save changes</strong>. The switch in the list turns one on or off (it asks first), the two
        sheets copy it, and the bin deletes it (then Yes, delete; orders that used it keep their discount).
      </P>
      <DataTable
        head={['Setting', 'What it does']}
        rows={[
          ['Name, Description', "What guests see in the basket, on the order page and on their receipt email."],
          ['Order discount', "A % or an amount off the whole order."],
          ['Dish discount', "A % or an amount off each of the dishes you pick. Tap Choose dishes to open the menu: tick single dishes, or Whole section so dishes added to that section later count too, then Done (Cancel drops the ticks). What you picked shows as tags you can remove with the x. Every dish covers the whole menu."],
          ['Buy X get Y', "For every X + Y of the chosen dishes, the Y cheapest are free (or a % off). Buy 1 get 1 free, 3 for 2 (buy 2 get 1), half-price second dish."],
          ['Free dish', "Once the order qualifies (for example a minimum spend), one of the dishes you pick is free, or a % off. Pick a whole section such as Desserts to let guests choose. The basket tells guests they have earned it, with a Choose button that takes them to the dishes. The free dish doesn't count towards the minimum spend. More than one free, or the cheapest of several: set how many."],
          ['Meal deal', "Parts, each with a name, how many and which dishes count (for example Starter from the Starters section, Main from Mains, Drink from Soft drinks), and a price. Every complete set in the basket costs the deal price; the dearest dishes that fit are used so guests save the most, and anything extra is at full price. A guest with part of a deal sees 'Add Drink to get Lunch deal' with a button to the drinks."],
          ['Spend more, save more', "Spend levels, each with its own % or £ off the whole order: for example spend £20 get 10% off, spend £40 get 15% off. The highest level reached applies. Guests see how much more to spend for the next level."],
          ['Dish label', "A small badge (for example 2 FOR 1) on the dishes a dish or Buy X get Y offer covers."],
          ['Most it can take off', "Under Set a limit, or a dish they must buy. A cap on the discount, for example 20% off up to £10."],
          ['Minimum spend', "The basket (before any discount) must reach this. Guests who are close see 'Spend £x more to get ...'."],
          ['Needs one of these dishes in the basket', "Under Set a limit, or a dish they must buy. Only applies when at least one of these dishes is in the basket."],
          ['Automatic', "Taken off as soon as the basket qualifies."],
          ['Tap to apply', "Shown in the basket with the saving and an Apply button; the guest chooses it."],
          ['Promo code', "Only applies when the guest types the code (any capitals). Make one up gives you a random one. Codes are never shown on your site unless you put them in a Promotion block."],
          ['Number of uses', "How many orders can use it in total. Cancelled, rejected and unpaid-then-expired orders give their use back. The list says how often it has been used and how much it has taken off."],
          ['When it runs', "Any time, or On days or dates I pick, the same way as menu times: days with hours (happy hour, lunch deal) and From and Until dates. Untick Switched on to keep one ready without giving it. Checked when the guest places the order."],
          ['Where it works', "Online ordering, the till or both. On the till, staff use tapped and code offers from the check's Offers button; the rest come off by themselves."],
          ['Venues', "Every venue, or only the ones you pick. Only your own restaurant group's venues are listed."],
          ["Can't be combined with other promotions", "It only applies if no promotion above it in the list already has, and then nothing below it applies."],
        ]}
      />
      <P>
        <strong>The order of the list is the priority</strong>: drag a promotion up or down by its
        grip. The top one is taken off first and each one after it takes its discount off what is
        left, so 10% off then £5 off a £30 order is £3 then £5. Put an exclusive offer higher
        than the ones it should beat. Spend levels are judged on the full basket before any
        discount.
      </P>
      <P>
        In the basket guests see each discount on its own line, offers they can tap to apply,
        hints such as &quot;Add 1 more to get Rice 2 for 1&quot;, and a <strong>Have a promo
        code?</strong> link when any code promotion is running. A promotion that runs out or ends
        while a guest is checking out is taken off with a message before the order is placed.
        Staff see the discounts on the order, the printed ticket and the Report.
      </P>
      <H3>Promo box on the ordering page</H3>
      <P>
        Tick <strong>Show in the promo box</strong> on a promotion (open it, What guests see)
        to give it a card on your ordering page: above the basket on desktop, under the title
        on phones. Choose its background colour from your theme, an optional background picture (a dark shade
        is added so the text stays readable) and a text colour (Automatic picks dark or white text to suit the
        background); How it looks shows it as you choose. The card shows the dish label (or OFFER), the name, the
        description (or what it takes off) and the small print, with <strong>Apply offer</strong> for a
        tap-to-apply promotion, <strong>See dishes</strong> / <strong>Start your deal</strong> for dish offers
        and meal deals, and <em>Applied −£x</em> once it counts. Several promotions share one box: guests swipe
        or tap the dots. Code promotions never appear there, so the code stays private. To hide the box, turn
        off <strong>Show promotions</strong> in the Online ordering block&apos;s settings.
      </P>

      <H3>A promotion on your website</H3>
      <P>
        In the Page builder, add a <strong>Promotion</strong> block and pick a promotion. It shows
        the name, what it takes off, the small print (minimum spend, times, dates) and an{' '}
        <strong>Order now</strong> button that opens the ordering page with the offer ready: a
        code is applied for the guest, a tap-to-apply offer is already chosen. You can change the
        heading, the words, the button, its shape (Banner or Voucher card) and colours. The block disappears by
        itself when the promotion is switched off, ends or is used up. Putting a code promotion in
        a Promotion block shows its code to everyone, unless you untick Show the code. You can also share a link yourself:{' '}
        <Mono>/order?promo=YOURCODE</Mono>.
      </P>
    </section>
  )
}
