// src/pages/help/purchasing.jsx
// The Help page's "Supplier orders" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'purchasing'
export const label = 'Supplier orders'
export const order = 370

// ── PURCHASING ────────────────────────────────
export function Section() {
  return (
    <section id="purchasing" data-help="">
      <H2>Supplier orders</H2>
      <P>
        Supplier orders is how your restaurants order what they need and book it in. Managers set up what can be
        ordered once: <strong>Items and prices</strong> (every product you buy and what each supplier sells it
        for), the <strong>Suppliers</strong>, and <strong>Order lists</strong>. Staff then open a list, say how
        many packs, and tap <strong>Review and order</strong>: each supplier gets an order of its own, the ones
        that go by email are emailed, and the deliveries are booked in as they arrive. It works at the venue in
        the bar at the top, and on your phone at <strong>/mobile → Supplier orders</strong>. This part used to be called
        Purchasing, and an order to a supplier a purchase order (PO): to raise a purchase order, start from a list.
      </P>

      <H3>1. Suppliers (Stock → Suppliers)</H3>
      <P>
        The list says for each supplier when it delivers and by when to order (<em>Delivers Monday to Friday. Order by
        14:00 the day before.</em>), how its orders reach it and how many items it sells. The line under the page&apos;s name
        points out one that gets its orders by email and has no address. <strong>New supplier</strong> asks for the
        name and how to reach them; tap a supplier to open it.
      </P>
      <DataTable
        head={['A supplier\'s parts', 'What is there']}
        rows={[
          ['Orders', 'Its delivery days, the time to order by, its minimum order and delivery charge, and how orders reach it.'],
          ['Closed days', 'Days it doesn\'t deliver, and whether it stops for bank holidays.'],
          ['Venues', 'Each venue\'s account number, and anything the supplier does differently there.'],
          ['Contact', 'Its name, phone, the email orders go to, your account number, notes, your own fields, and switching it off or deleting it.'],
          ['Items', 'What it sells and for how much. Tap one to open it on Items and prices.'],
        ]}
      />
      <P>
        Each part has its own <strong>Save changes</strong>. Going to another part, or closing, with something not saved asks first.
      </P>
      <DataTable
        head={['Orders go by', 'What happens when an order is sent']}
        rows={[
          ['Email', 'Emailed straight to the supplier\'s order address from the venue\'s email account, with a PDF or Excel copy attached (your choice). The addresses under Send a copy to get it too.'],
          ['Print', 'Staff print it and hand it over, then mark it as sent.'],
          ['Excel file', 'Staff download the Excel file (for a supplier\'s own website), then mark it as sent.'],
          ['PDF file', 'Staff download the PDF and send it themselves, then mark it as sent.'],
        ]}
      />
      <P>
        Every order and return a supplier gets, however it goes (email, print, PDF, or an order&apos;s
        Excel file), carries your <strong>Legal business name</strong> at the top, from{' '}
        <strong>Settings → Your business</strong>, because suppliers invoice the company. Left empty, your brand
        name is used (Brand &amp; theme), else your account name. The name is put in each time a copy is made:
        change it and the next copy has the new name, while copies already sent keep the one they had.
      </P>
      <P>
        Under <strong>Orders</strong>, tap the days they deliver on (none tapped means any day), then pick the time to
        order by (the supplier&apos;s cutoff, or cut-off) and how long before the delivery. The page says it back as a sentence with an example: <em>For Tuesday,
        order by 14:00 on Monday.</em> An order after that time counts as the next day&apos;s. These work out the day
        each order is for. Tick <strong>They give a reference for each order</strong> for a supplier who confirms with a
        reference of its own (its website, app or confirmation email, e.g. S043172591): nobody can mark an order sent
        without typing it in.
      </P>
      <P>
        <strong>Closed days</strong> says when they don&apos;t deliver at all: add the first and
        last day (a stocktake, Christmas week) and switch on <strong>Doesn&apos;t deliver on bank holidays</strong> if they
        stop for them. Their next delivery then skips those days, and an order for one asks for the supplier&apos;s
        agreement first. With the switch off, an order for a bank holiday only reminds you to check. Bank holidays are
        those of England and Wales.
      </P>
      <P>
        Under <strong>Venues</strong>, each venue is a line that says what is its own there. Tap it to give it an account
        number, its own delivery days or time to order by (<strong>As the rest</strong> is the supplier&apos;s), and its
        delivery details:
      </P>
      <DataTable
        head={['For each venue', 'Where it is used']}
        rows={[
          ['Drivers may come', 'From and until when; either can be Any time. Shown when ordering, on the order and its printed copy.'],
          ['Phone for the driver', 'The number the driver rings. Printed on the order and in Delivery details to copy. Empty: the venue\'s own phone.'],
          ['Instructions for the driver', 'Start the note to the supplier on every order from this venue (it can be changed or cleared when ordering), and print on the order.'],
        ]}
      />

      <H3>2. Items and prices (Stock → Items and prices)</H3>
      <P>
        Everything you buy, once, however many suppliers sell it. This page used to be called Inventory. The table has a row for each supplier an item comes
        from: the pack, the price, and what that comes to per kg, litre or each, so you can compare down the column. The
        one you order first is on top, and <strong>Cheapest</strong> marks the cheapest. The line under the page&apos;s
        name says how many items have no price yet, and how many are cheaper from another supplier: pick{' '}
        <strong>No price yet</strong> or <strong>Cheaper elsewhere</strong> in the first list to see them. The search
        finds an item by its name, your code, a barcode, or a supplier&apos;s code or name for it.
      </P>
      <InfoBox type="tip">
        <strong>To put a new price in</strong>: find the item, tap it, tap <strong>New price</strong> beside the supplier,
        type what one pack costs now and save. It says how much more or less that is before you save.
      </InfoBox>
      <P>
        An item opens with three parts. <strong>Prices</strong> is who sells it. <strong>About it</strong> has its name,
        category, how it is counted (weight, volume or count) and how it is kept: <strong>chilled</strong> and{' '}
        <strong>frozen</strong> items ask for a probe temperature when a delivery is booked in. <strong>Units and
        yield</strong> is what recipes need (see 17).
      </P>
      <P>
        An item has no price of its own: its prices are its suppliers&apos;. <strong>Add a price</strong> asks for the
        supplier, the pack (Case of 6 × 2 kg), what one pack costs before VAT, the VAT, and if you have them their
        product code, a barcode, a minimum order and a step (half cases). One supplier can have several prices for one
        item (different pack sizes). Under <strong>More</strong> on a price: <strong>Pack and details</strong>,{' '}
        <strong>Venue prices</strong>, <strong>Price history</strong>, <strong>Allergens</strong>, Out of stock, and the
        bin to delete it. Its <strong>Allergens</strong> also hold its ingredients as the pack says, which a food label
        prints (see Stock, Food labels).
      </P>
      <DataTable
        head={['Which price a venue orders', '']}
        rows={[
          ['The venue\'s own choice', 'Picked under Which one each venue orders, shown when an item has more than one price.'],
          ['Else your choice', 'Tap Always order this one on a price. Go back to the cheapest takes the choice away.'],
          ['Else the cheapest', 'Per kg, litre or each, at that venue\'s price.'],
        ]}
      />
      <P>
        <strong>What they call it</strong> is the supplier&apos;s name for the item when it isn&apos;t just yours, such as a
        brand (item <em>Ketchup</em>, supplier&apos;s name <em>Heinz Tomato Ketchup</em>). Staff still order{' '}
        <em>Ketchup</em>; the supplier&apos;s name shows under it on the order form and is what they see on their copy of the
        order. For two brands from one supplier, give each its own price with its own name: staff pick between
        them by tapping the pack, and <strong>Always order this one</strong> decides which is ordered normally.
      </P>
      <P>
        <strong>Venue prices</strong> set what one venue pays when it differs from
        what everyone pays. Every price change (by hand, from a file or from an invoice) is kept, with the pack size it
        was for (a new pack size is a change too): tap <strong>Price history</strong> to see them. Each change also checks
        the dishes made with the item: any it takes over their cost target show on Menu margins (Price creep and cost
        alerts).
      </P>
      <InfoBox type="tip">
        <strong>More</strong>, <strong>Import from a spreadsheet</strong> loads a whole price list from a CSV or Excel file
        (<strong>A file to fill in</strong> has the headings, with Product name, Minimum order and Order in steps of): new
        items, suppliers and categories are added, prices you have are updated. Minimum order and Order in steps of are in
        packs; left blank they stay as they are. <strong>Read the file</strong> shows what would come in before anything is
        saved, and the rows left out with why.
      </InfoBox>
      <P>
        Deleting an item that has been ordered, is on an order being filled in, or has been counted or adjusted
        on the Stock page, switches it off instead, so those orders and stock records keep it. A price or a supplier that an open order uses (a draft with a quantity,
        or one waiting for approval) can&apos;t be deleted: switch it off instead, and the order shows the item as
        needing another price (see Placing an order).
        <strong> Categories</strong>, under More, are the headings items come under on lists and orders; drag them into the order you want.
      </P>
      <P>
        Changing a price&apos;s pack size (by hand or by import) keeps the amount on open orders: 3 bags of
        5 kg become 2 bags once the bag is 10 kg (never less than was asked for), fitted to the new minimum and
        steps.
      </P>

      <H3>3. Order lists (Stock → Order lists)</H3>
      <P>
        A list is what a venue orders from, e.g. &quot;Daily fresh&quot; or &quot;Weekly dry goods&quot;. It can mix any
        suppliers. The lists are on the left, in the order staff see them (drag to change it); the open one is beside them.
        <strong> New list</strong> asks for its name and the venues that use it. <strong>Add items</strong> puts items on it,
        and you drag them into order within each category.
      </P>
      <P>
        Beside each item is the <strong>usual amount</strong> for each venue, in packs (with more than two venues, pick the
        venue above the items). It used to be called the par, or par level: to set your pars, type them here. Staff can fill an order to its usual amounts in one tap. Type them and tap{' '}
        <strong>Save the amounts</strong>; adding, moving and taking off items is saved as you do it.{' '}
        <strong>Name and venues</strong> has the list&apos;s name, its venues, a note for staff, a switch to stop using it,
        a copy and delete.
      </P>

      <H3>4. Placing an order (Supplier orders → Order)</H3>
      <P>
        The <strong>Order</strong> tab opens on what is waiting: orders to approve, orders not sent yet and orders
        somebody began. Under it is <strong>Start an order</strong>, your order lists, each with its suppliers&apos;
        next deliveries and the time to order by (in amber when that is today). The filled button at the top is
        the next step.
      </P>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Tap a list, or <strong>Order other items</strong> for something that isn&apos;t on one.</li>
        <li><strong>Fill in the usual amounts</strong> puts the usual amount on every item that has none yet. Then go down the list and change what you need with <strong>−</strong> and <strong>+</strong>, or type it. Under each item is what is on hand, its usual amount and what is on its way; the pack, its size and its price are beside the quantity. Where the supplier has a minimum, the first <strong>+</strong> goes straight to it.</li>
        <li><strong>Add an item</strong> finds anything you buy by its name or code. To order from another supplier, or in another pack, tap the item&apos;s pack. The amount stays the same: each choice says what it becomes, for example 3 × Bag, 5 kg (15 kg) becomes 2 × Sack, 10 kg (20 kg).</li>
        <li>The bar at the bottom says how many items from how many suppliers, the total, and who is still <strong>under their minimum</strong>. Tap <strong>Review and order</strong>.</li>
        <li>Check each supplier&apos;s <strong>delivery day</strong>: tap one of their next days, or the date for any other. Under it is when to order by. Write a note for them if you like; it starts as the venue&apos;s driver instructions. <strong>Go back</strong> keeps the days and the notes while you change a quantity.</li>
        <li>Tap <strong>Order from</strong> and the supplier. The next page says which orders are being emailed and which are yours to send. An email that doesn&apos;t go has <strong>Open it to send it</strong>.</li>
      </ol>
      <P>
        Every quantity is saved as you type it, and the bar says <strong>Saved</strong>. If one doesn&apos;t save, the item
        says so with <strong>Try again</strong>, and the order can&apos;t be reviewed until it has. A comma works as the
        point does: 2,5 is two and a half. If somebody else changes the order while you review it, nothing is ordered: the review
        shows what is on it now, to check again. An order you leave
        waits on the Order tab as <strong>Not finished</strong>. Amounts below a supplier&apos;s minimum, or not in
        their steps, are rounded up. Staff see prices only if their role can view Supplier orders setup.
      </P>
      <P>
        <strong>The usual amount (par).</strong> Once the venue counts its stock, it is what should be on the shelf:
        what is on hand and on its way is taken off, and the button beside the item says <strong>Needs 7</strong>.
        Without a count it is what to order whatever is on the shelf, and the button says <strong>Usual 10</strong>.
        Taking off what is on hand needs View on Stock. The Stock page&apos;s Settings say which way each venue reads it.
      </P>
      <DataTable
        head={['Behind More, on an order', 'What it does']}
        rows={[
          ['Put the items together by', 'Category, or supplier: then each heading says that supplier\'s next delivery and when to order by.'],
          ['Show with each item', 'The price (on to start with), the supplier, their code, the last order, and the last quantity in a column. Remembered on that device.'],
          ['Bring in a supplier\'s basket', 'Sets the order to match what you picked on their website (section 12).'],
          ['Codes for their website', 'The order as codes to paste there (section 10).'],
          ['Clear every quantity', 'Takes every amount off the order. It asks first.'],
        ]}
      />
      <DataTable
        head={['The delivery day', 'What happens']}
        rows={[
          ['A delivery day, in time', 'Says when to order by for it. Order as normal.'],
          ['A day they don\'t deliver or are closed, a bank holiday they stop for, or too late for it', 'Says why. Pick another day, or switch on Agreed with the supplier if you have arranged it with them, and say who agreed it there if you know. The order keeps who said it was agreed, when and with whom, under its delivery day.'],
          ['A day in the past', 'Can\'t be ordered for: pick another day.'],
        ]}
      />
      <P>
        When the venue already has an order from the same supplier for the same day, the review says so and
        waits for an answer:
      </P>
      <DataTable
        head={['The order already there', 'What you can do']}
        rows={[
          ['Not sent yet', 'Add these items to it (one already on it has its quantity topped up), or make a separate order for the same day.'],
          ['Already with the supplier', 'Only a second order: switch on Make a second order, or pick another day. To change what they already have, phone them.'],
        ]}
      />
      <P>
        The review also points out an order that looks the same: most of the same things in about the same amounts,
        already ordered for the day before, the same day or the day after, from this supplier or another. It only asks you
        to check; you can still order.
      </P>
      <P>
        Each item keeps the supplier&apos;s price it was filled in on, even if another becomes the usual one
        later. If that price, its supplier or the item is switched off while the order waits, the item says so in
        red, and the order can&apos;t go until it has <strong>Pick another price</strong> (the amount is kept, as above) or{' '}
        <strong>Take it off</strong>. It is never moved to another price or supplier by itself.
      </P>

      <H3>Asking the central kitchen</H3>
      <P>
        If a central kitchen supplies your venue, the Order tab has <strong>From the central kitchen</strong> at the top. Tap{' '}
        <strong>Ask</strong>, pick the day, and say how much of each thing you want. <strong>Suggest</strong> fills in what you
        are likely to need, less what is on hand and on its way (it needs Stock view). Where nothing says how much you use, it
        puts what you asked for last time. One request is made for a day: if somebody has asked already, open theirs and change it.
      </P>
      <P>
        There is no price, no approval and no email. You can change a request until the time to ask by, and cancel it until
        something is sent. After that, ring the kitchen. The list says where each request is: asked for, part sent, on its way, arrived, or
        not coming, and what came short. You receive it on Stock, Transfers. Home tells you when the kitchen sends less than you
        asked for.
      </P>
      <P>
        On an order to a supplier, an item the kitchen supplies says it comes from there. It isn&apos;t filled in or suggested, so
        it isn&apos;t ordered twice. You can still type an amount.
      </P>
      <H3>5. Deliveries (Supplier orders → Deliveries)</H3>
      <P>
        The page says first what is going on (<em>1 delivery due today. 2 orders still to send.</em>), then lists
        the orders in the order you want them:
      </P>
      <DataTable
        head={['List', 'What to do']}
        rows={[
          ['Due today', 'Tap Book it in when it arrives.'],
          ['Late', 'Sent, and its day has gone without being booked in. Check whether it came, then book it in, or cancel it.'],
          ['To send', 'The supplier doesn\'t have it yet. Open it to send it. Past their cut-off: ring them to see if they can still make that day, or pick another.'],
          ['On their way', 'Sent, and due another day.'],
          ['Past orders', 'One tap at the foot of the list: what was booked in or cancelled.'],
        ]}
      />
      <P>
        <strong>Find an order</strong> finds one in any state by its number, by the supplier&apos;s reference (part of it is
        enough) or by a whole product code on it. An order is <em>Order 10</em> on the screen and <em>PO-00010</em> on the
        paper, email or file a supplier gets and in reports: the same order, and either finds it. Home lists the same
        late orders, and <strong>Book it in</strong> there opens the booking in.
      </P>
      <P>
        An order opens with its state in a sentence and one filled button, the next step: <strong>Email it</strong>,{' '}
        <strong>Send it</strong> or <strong>Book it in</strong>. Under it are the delivery day, the supplier&apos;s own reference and
        what was ordered: how many and of what pack stand side by side, large, so you can run down them against the goods, with the
        price of one and the line&apos;s total at the end. The same columns are on the review before ordering, the booking in and a
        return. Everything else is behind <strong>More</strong>: changing the quantities, adding items, splitting it, ordering
        part of it from another supplier, emailing it again, <strong>Print</strong>, <strong>PDF</strong> and <strong>Excel</strong>,
        the codes and delivery details to copy, <strong>Correct the delivery</strong> (once it is booked in),{' '}
        <strong>Details and history</strong> (who asked for it, ordered it, sent it and booked it in, and when, the account number,
        their phone, the delivery slot and your note to them) and <strong>Cancel the order</strong>. Cancelling doesn&apos;t tell the
        supplier: if they have the order, ring them too.
      </P>
      <H3>Booking a delivery in</H3>
      <P>
        Made for the back door, on a phone or a tablet. Tap <strong>Book it in</strong> beside the order, then:
      </P>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Tap <strong>Everything came as ordered</strong>, or tick the items one by one. For one that was different, tap <strong>Change</strong>: how many came (fewer is Short), or Damaged, Substituted or Not delivered, with a note.</li>
        <li>Type the temperature of the chilled goods (8°C or colder) and of the frozen goods (-15°C or colder). You are only asked for what came.</li>
        <li>Say if the packaging, damage or quality and dates were not right, or if you didn&apos;t accept it. When something is wrong, say what was done about it.</li>
        <li>Tap <strong>Book it in</strong>, which is always at the foot of the screen. With something left to do it takes you to it.</li>
      </ol>
      <P>
        It also writes the delivery check in Food safety, so nobody types it twice. What you type is kept on that phone or tablet
        until it is booked in: if it goes to sleep, or you go back to the list, the order says{' '}
        <strong>Carry on</strong>. With no connection you can fill it all in and tap Book it in: it is booked in by itself when the
        connection is back, if you leave the page open. Trying again never books a delivery in twice. If a try got there after all
        and you changed something since, the page says that change isn&apos;t saved: correct the delivery.{' '}
        <strong>Correct the delivery</strong> (behind More) puts right one that is booked in; its food safety check stays on the
        day the goods came, and its notes say who corrected it and when. If nothing had come the first time, the check is of the
        day it did.
      </P>
      <P>
        If somebody else books the delivery in or corrects it while you have it open, theirs stays and what you typed isn&apos;t
        saved. The page says who and when, with <strong>See what was booked in</strong>. If something in it is wrong, correct it there. If
        they only changed the order, nothing is booked in yet: see the order as it is now, then carry on.
      </P>
      <H3>Sending an order</H3>
      <P>
        Orders to suppliers that take email go in the background, so ordering never waits for the mail. The order says how its
        email is doing, and what to do:
      </P>
      <DataTable
        head={['The email', 'What it means, and what to do']}
        rows={[
          ['Emailing it', 'It goes within a minute or so. You can leave the page. The items can\'t change while it is being sent.'],
          ['Hasn\'t gone yet', 'Still waiting after a few minutes. It is tried for two hours, then stopped. If it can\'t wait, tap Send it another way: the email then doesn\'t go.'],
          ['Emailed', 'The order is Sent, with the time and the address.'],
          ['Not emailed', 'The order stays under To send and says why. Email it again, or send it another way.'],
          ['We can\'t tell whether this email went', 'It was cut off while it was being sent. Ask the supplier whether they have it. If so, tap Mark as sent, else Email it again. Macaroonie never sends an order a second time by itself.'],
        ]}
      />
      <P>
        <strong>Send it</strong>, or <strong>Send it another way</strong>, asks how the order reaches the supplier and gives you what
        that takes: the paper to print, the PDF or the Excel file, a link to their website with the items, the{' '}
        <strong>Codes for quick order</strong> and the <strong>Delivery details to copy</strong>, or their phone number with the items
        to read out. Then tap <strong>Mark as sent</strong>. You can add their <strong>order reference</strong> (suppliers can be set to
        need it) and say when it went, up to 14 days back. The reference can be added or changed later on the order&apos;s page. If
        another of that supplier&apos;s orders has the same one, the order says which.
      </P>
      <P>
        <strong>Delivery details to copy</strong> has what a supplier&apos;s website asks for at its checkout: your account
        number, the address (from the Website page, under Find us), the day and slot, the phone, the instructions and our order
        number. Copy them all, or one at a time.
      </P>
      <P>
        Print, PDF and Excel have prices only for people whose role can view Supplier orders setup. The copy emailed to the supplier
        always has them. The phone, slot and account number on a sent order are the ones the supplier was sent, even if you
        change them later.
      </P>
      <H3>Changing an order before it goes</H3>
      <P>
        While an order waits under <strong>To send</strong>, someone with Order approval can change it, behind{' '}
        <strong>More</strong>. <strong>Change quantities</strong>: 0 takes an item off, and an amount below the supplier&apos;s minimum or
        between their steps is rounded up, and says so. <strong>Add items</strong> lists what that supplier sells you: tap what to
        add, tap Done and set how many. Added items go on at today&apos;s price for the venue. Then tap{' '}
        <strong>Save changes</strong>. Once an order has been sent its items can&apos;t change: cancel it and order again.
      </P>
      <P>
        The delivery day can be moved until the delivery is booked in. A day the supplier doesn&apos;t deliver, or one past their
        cut-off, asks first: tap <strong>Agreed with</strong> the supplier to move it anyway, or keep the old day. A day gone by
        can&apos;t be picked.
      </P>

      <H3>6. Orders that need approval</H3>
      <P>
        A role&apos;s <strong>Order approval</strong> permission (Roles and access → Roles) decides who can place
        orders. People who can fill in orders (Supplier orders: Use or Manage) but not approve fill one in the
        same way, tap <strong>Review the order</strong> and then <strong>Send for approval</strong>: they pick the day
        they would like from each supplier and can leave a note for the manager. A day the supplier can&apos;t make is
        only a note here (the manager agrees it with them, or picks another day before ordering); a day in the
        past can&apos;t be asked for. Nothing reaches the suppliers yet. To have somebody always ask, set their
        role&apos;s Order approval to None.
      </P>
      <P>
        For a supervisor who orders but shouldn&apos;t send orders to suppliers or book deliveries in, give their
        role <strong>Use</strong> on Supplier orders: they start an order, fill it in, send it for approval and take
        their own request back, in the office, on the phone and through Pepper. Sending orders to suppliers and
        booking deliveries in need <strong>Manage</strong>. On a shared device the order shows what
        the person who typed their PIN may do: Send for approval for a supervisor, even when the account
        signed in on the device could order, and the request is recorded as theirs. Once the device
        locks, <strong>Take it back to change</strong> stays on the order there: the supervisor taps it and
        types their PIN. With nobody switched in, only the device the request was sent from offers it.
        A supervisor can also say when a supplier is out of a product (section 13).
      </P>
      <P>
        <strong>Orders placed without approval, up to</strong> (the Deliveries tab, Settings) lets people with
        Manage on Supplier orders but no approval place smaller orders themselves: type an amount, before VAT and delivery charges.
        An order over it still goes for approval. If that supplier already has an order for the same day, both count
        together (moving a placed order to another day later isn&apos;t checked again). Only someone with Order
        approval can change the amount. Leave it empty and they always ask; people with Use always ask.
      </P>
      <P>
        <strong>Who is told.</strong> When a request comes in, people who can approve it at that venue get a
        notice on their phone or browser (if they switched notices on, outside their quiet hours). The person
        who asked gets one when it is ordered or sent back. Home shows everyone who fills in orders for the venue
        an order that was sent back, and the suppliers to order from today: those whose deadline is today, and
        who usually deliver to the venue that weekday.
      </P>
      <DataTable
        head={['Who', 'What they can do with an order waiting for approval']}
        rows={[
          ['The person who asked', 'See it under Waiting on the Order tab, and Take it back to change (it is theirs to fill in again).'],
          ['Someone with Order approval', 'Open it from Waiting. Change any quantity: an item you change says what was asked for. Change the day or note. Then Review and order (the days are picked already), Split for another day, Send it back with a reason, or Delete it.'],
        ]}
      />
      <P>
        <strong>Changing the delivery day before you order.</strong> The top of an order waiting for approval says each
        supplier&apos;s delivery day and the note for them. Tap <strong>Change the day or note</strong>, pick another day or
        write the note, then <strong>Save changes</strong>. Nothing is ordered yet: the order keeps waiting, with your day on
        it, and says which day was asked for and who changed it. A day the supplier can&apos;t make needs{' '}
        <strong>Agreed with</strong> the supplier, and a day gone by can&apos;t be picked. If the amounts were suggested for
        another day, suggest again or check them. You can still change both in Review and order.
      </P>
      <P>
        An order that was sent back is marked <strong>Sent back</strong> on the Order tab, with the reason:
        change it and send it for approval again. An order records who asked for it and
        who placed it. Changing a placed order&apos;s quantities, adding items to it, splitting it and
        cancelling it also need Order approval; sending it, moving its delivery day and booking the
        delivery in don&apos;t.
      </P>

      <H3>7. Splitting an order for another day</H3>
      <P>
        <strong>Split for another day</strong> moves part of an order to a second order with its own
        delivery day. Say how much of each item moves (or tap <strong>All</strong>), then pick the
        day from the supplier&apos;s next delivery days or the calendar. It must be another day than the first
        order&apos;s, and something has to stay on the first one (to move everything, change its delivery day).
        The new day is checked like ordering (Agreed with the supplier, for a day they can&apos;t make), and both
        parts of each item must still meet the supplier&apos;s minimum and steps: with a minimum of 20, an amount of 30
        can only move whole or not at all, and the item says why.
      </P>
      <DataTable
        head={['Split', 'What happens']}
        rows={[
          ['An order waiting for approval', 'The moved part becomes a second request from the same person, also waiting for approval. Each is ordered (or sent back) on its own.'],
          ['An order not sent yet', 'A second order to the same supplier for the new day, with the same prices, note and delivery charge. Both wait under To send.'],
          ['An order the supplier already has', 'The first one goes back under To send marked Changed, and its copy says Amended and that it replaces the earlier one. Suppliers that take email get both straight away; for the others, send both again.'],
        ]}
      />
      <P>
        The two orders link to each other (under Details and history), and the second one&apos;s copy
        tells the supplier which order it was split from.
      </P>
      <P>
        <strong>Order part from another supplier</strong>, behind More on an order that hasn&apos;t arrived, moves part of it to
        another supplier who sells the same things (it needs Order approval). Pick the supplier, how much
        to move and their delivery day: the amount becomes their packs at their prices, up to their own minimum, and the new order goes to them
        as usual. If the first supplier already has the order, choose whether to email them the changed one now.
        If you don&apos;t, it waits under To send as Changed until you send it or phone them. The changed copy
        says what is different from the one they have. To move everything, cancel the order and order again.
      </P>

      <H3>8. Reading the invoice when a delivery comes</H3>
      <P>
        While you book a delivery in, tap <strong>Read the invoice</strong>, photograph the supplier&apos;s invoice or delivery
        note (or choose photos or a PDF of it) and tap <strong>Read it with Pepper</strong>. You can carry on ticking while it
        reads. Pepper matches every line to what was ordered, or to another product you buy from that supplier, and fills the form in.
        Check it against what is there: nothing is saved until you tap Book it in.
      </P>
      <DataTable
        head={['On the invoice', 'What the form does']}
        rows={[
          ['A line that was ordered', 'Sets how many came (fewer marks it Short) and shows the line as invoiced. An item you counted yourself keeps your count, and says when you are charged for another number; so does every item of a delivery that is booked in already. People who see prices get the invoice\'s price, with how much it differs from the ordered one, and can correct it.'],
          ['Something else instead of what was ordered', 'Marks the ordered item Substituted, with what came instead.'],
          ['Not ordered, but one of the supplier\'s products', 'Listed under On the invoice, not ordered, set to Add it: it is booked in as well.'],
          ['Not ordered and not recognised', 'Listed there too, waiting for you: Add it (pick your item, then one of the supplier\'s packs or the pack as on the invoice; with Supplier orders setup you can make a new item), Came instead (of an ordered item), or Leave out. Each one needs an answer before you can book it in.'],
          ['An ordered item that isn\'t on the invoice', 'Says so: check whether it came.'],
          ['Delivery charges, deposits, discounts', 'Said under Their invoice, for people who see prices.'],
        ]}
      />
      <P>
        If Pepper matched a line wrongly, tap <strong>Not this line</strong> beside it: the invoice line moves to the list below, for
        you to say what it is. The order keeps the prices it was made at, with the invoice&apos;s prices beside them. The invoice
        stays with the order. Items that came without being ordered are marked Not ordered on the order&apos;s page, and for
        people who see prices their total is under the order&apos;s own, which stays as ordered.
      </P>
      <P>
        Once it is booked in, the order&apos;s page says under <strong>Does the invoice agree?</strong> whether they charged for what
        came. It lists what they owe you: packs charged for that didn&apos;t come, a price above the one you ordered at, and a delivery
        charge above the one set on the supplier. A line nothing was booked in for is asked about and not ticked: it may have come
        and not be stock, like paper towels. What can&apos;t be compared (sold by the kilo, or VAT that isn&apos;t shown) is left out. It
        also says when the invoice&apos;s own sums don&apos;t add up, and when a delivery you corrected no longer matches what you asked
        for. Untick anything you don&apos;t want to ask for, then tap <strong>Ask for £12.40 back</strong>. That makes a{' '}
        <strong>credit request</strong>: email it, then add their credit note when it comes, as for a return (section 19). Nothing
        comes off stock. When they credit a price that was too high, what you paid on average comes down.
      </P>
      <P>
        The photos and PDFs of an invoice are private. Only people who see supplier prices can open them, on the order&apos;s page. One
        that was read and never used to book a delivery in is deleted after 45 days.
      </P>

      <H3>9. Updating the price list from an invoice</H3>
      <P>
        With Supplier orders setup (Manage), booking in a delivery whose invoice differs from the price list asks{' '}
        <strong>Update the price list from the invoice</strong>. The order&apos;s page keeps the same button until nothing differs.
      </P>
      <DataTable
        head={['Line', 'Choices']}
        rows={[
          ['A price that changed', 'Everywhere (the supplier\'s price), this venue only (its own price), or Keep the old price.'],
          ['Something not in the price list', 'Add to price list: the supplier\'s name for it, code and pack come from the invoice and can be changed. Always order this one makes it the one ordered from now on, at this venue or everywhere.'],
          ['A substitute', 'Just this time, or add it as another product for the same item (another brand from that supplier).'],
        ]}
      />
      <P>
        Each change shows in the item&apos;s <strong>Price history</strong> as from the invoice. People who book deliveries in without Supplier orders
        setup still record the invoice&apos;s prices, for a manager to look at.
      </P>
      <H3>10. Supplier codes and quick orders</H3>
      <P>
        A supplier price's <strong>product code</strong> (the code in the supplier's own catalogue, e.g.{' '}
        <em>MEA161</em>) shows in a small grey box where you need it: Add an item, an item&apos;s own window, the
        review, splitting, an order&apos;s page, booking a delivery in and the Items and prices table. On an order you
        are filling in it shows while you search, or always with <strong>Their code</strong> behind More.
      </P>
      <DataTable
        head={['Searching by code', 'Finds']}
        rows={[
          ['The order form\'s search box', 'Items by name, our own code, any supplier\'s code (whole or part) or the supplier\'s product name.'],
          ['Add an item, Add items on an order', 'The same. A supplier\'s code typed in full offers that supplier\'s product, even when the item is usually ordered from someone else.'],
          ['The Deliveries search', 'An order with that product code on it (the whole code), besides their reference and our order number.'],
          ['Items and prices', 'Items by name, code or any supplier\'s code or product name.'],
        ]}
      />
      <P>
        <strong>Codes for quick order</strong> (on an order to a supplier, under More) and <strong>Codes for their
        website</strong> (on an order you are filling in, behind More) give each supplier's codes with how many packs, ready for the quick order box on their website
        or app: <em>MEA161:20,POR106:7</em>, on one line or one a line (remembered on this device). Copy puts
        them on the clipboard; <strong>CSV file</strong> downloads the same as code, name and quantity,
        with no prices. Lines whose price has no product code are listed underneath to add by hand: add the
        code to the price on Items and prices and it is there next time.
      </P>
      <P>
        <strong>Their website wants it another way?</strong> On <strong>Suppliers</strong>, open the supplier: under{' '}
        <strong>Codes for quick order</strong> pick <strong>A layout of its own</strong>. Say if you paste it or upload a file, drag the
        columns into their order (their code, how many packs, the name, the pack), pick what goes between them, and add a first line with
        headings in their words if they ask for one. An order of theirs shows how it will look as you change it. Save changes, and every
        order to them comes that way. Every other supplier keeps the usual layout.
      </P>
      <P>
        <strong>A code typed wrong?</strong> When a search finds nothing, codes much like it are offered: a figure missing or two swapped,
        an O for a 0. Check the code and tap the one you meant. It is never picked for you.
      </P>
      <H3>11. Tidying the catalogue</H3>
      <P>
        A supplier&apos;s product code names one product, so it can&apos;t be on two of that supplier&apos;s prices in use:
        saving a price with a code the supplier already has on another item is refused, naming that item (an
        import or an invoice&apos;s price list leaves such a row out with the reason). Change one of the codes, or
        switch the other price off first. A switched-off price or item can keep its code, but switching it back
        on waits until the code is free again.
      </P>
      <P>
        Naming an item like one already there (capitals and spaces at the ends don&apos;t count) shows a warning
        with <strong>Open it</strong>: staff can&apos;t tell two items with one name apart on an order. Rename one,
        or make the two one if they are the same thing.
      </P>
      <P>
        <strong>The same thing twice?</strong> Open the item you want to keep, then <strong>About it → Make it one with
        another</strong> (or <strong>Make them one</strong> in Check for mistakes). Pick the other item and read what will happen:
        its prices with their history, its place in recipes, on order lists, in storage areas and on orders on their way all go to the
        one you keep. <strong>Look at these first</strong> says where a venue would order from another supplier than now, and where
        both had a usual amount on one list (the kept item&apos;s stays). What each venue has of the two is added up, and what you
        paid on average with it. Past orders, deliveries, counts, waste and sales stay under the old name, which is switched off
        for good, and nothing about it can be changed. It can&apos;t be undone. A stock count can&apos;t be dated before it: count
        what is there now. As it changes recipes, it needs <strong>Recipes</strong> at Manage as well as Supplier orders setup.
      </P>
      <P>
        It waits when something is in the way, and says what: a stock count not finished, both items on one order not placed yet, a unit
        with one name and two sizes, or an option that swaps one for the other. An item counted by weight and one
        counted one by one can&apos;t be made one.
      </P>
      <DataTable
        head={['On Items and prices, under More', 'What it does']}
        rows={[
          ['Update a supplier\'s prices', 'One supplier\'s new prices matched by their product code, or by the product\'s whole name when it has no code. Pick the supplier, then type or paste a code (or a name) and a price on each line, or choose a CSV or Excel file with a Price column and a Code or an Item column (their prices now come as one to change). Two products with one name are told apart by the Pack column of that file. See what changes lists every change, with one of 20% or more marked, and the codes it couldn\'t use (not found, switched off, on two products, unreadable). Update saves them into each price\'s history. A venue\'s own price stays as it is; a collection price column is left out (a price here is for a pack delivered).'],
          ['Check for mistakes', 'A code on two products, two items in use with one name, items nobody sells (no price from a supplier that is switched on), and prices without a product code. Tap an item to open it. Anyone who can see the page can run it.'],
          ['Switch several items off or on', 'Tap items to pick them (or Pick all shown), then Switch off or Switch on. The window first says what will change, which items are on open orders (they then have to come off before the order can be sent) and which codes another item already uses (switching on waits until that is put right). Switched-off items keep their prices and history.'],
        ]}
      />
      <H3>12. Bringing a supplier's basket into an order</H3>
      <P>
        Picked it on a supplier&apos;s own website or app? <strong>Bring in a supplier&apos;s basket</strong> (on the order,
        behind More) sets the order to match what is in their basket, by their product codes (or the product&apos;s exact name where there is no code), so the order here (and the delivery
        check, the costs and the history) says what was really ordered. Nothing is sent to the supplier.
      </P>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Pick the <strong>supplier</strong> (the only one on the order is picked for you).</li>
        <li><strong>Choose a file</strong> of their basket (CSV, Excel or text), or their <strong>order email or page saved as a file</strong> (in your email, Download message or Save as gives an .eml file; in the browser, Save page as gives an .html file), or <strong>paste</strong> it: <em>MEA161:20, POR106:7</em> on one line or one a line (<em>MEA161 20</em>, <em>MEA161 x 20</em> and <em>20 x MEA161</em> work too), or the basket&apos;s rows copied with their headings (a Code or a Product column, and Qty). Quantities are their packs.</li>
        <li><strong>Take off their items that aren&apos;t in the basket</strong> is on at first. Off, only what is in the basket changes.</li>
        <li><strong>See what would change</strong> lists it: <strong>Add</strong>, <strong>Change</strong> (from and to, and &quot;was&quot; when the item was on another price) and <strong>Take off</strong>, then what is left out. The button then makes the changes; <strong>Change the basket</strong> goes back.</li>
      </ol>
      <DataTable
        head={['In the basket', 'What happens']}
        rows={[
          ['A code of one of their products here', 'The item is set to the basket\'s quantity, on that price (moved from another supplier or pack when it was on one).'],
          ['A code twice', 'The quantities are added up.'],
          ['A quantity below the minimum, or not in its steps', 'It goes up to what can be ordered, and the item says so.'],
          ['No code, or one not found, but exactly the name of one of their products', 'It is filled in and marked By name. Check it before you make the changes.'],
          ['A name that fits more than one (or one product in two packs), a name or a code that is only close', 'Listed under Not clear which one, with the likely products. Tap the one it is, or Another one to find it. Until you do it is left out, and those products stay on the order as they are.'],
          ['Any other code not found here', 'Left out. Find it picks one of their products for this time. Someone with Manage on Supplier orders setup can tap Add it, so the code is known next time: pick the item, then give one of the supplier\'s prices for it the code, or make a new price with it. Then it checks again.'],
          ['A code on a price or item that is switched off, or on two products', 'Left out, and listed.'],
          ['Two codes of one item', 'The second is left out: an order has each item once.'],
          ['A line that can\'t be read', 'Left out with its line number. Two numbers either side of an x (12 x 20) could be either way round: write code:quantity.'],
        ]}
      />
      <P>
        Anyone who can fill the order in can do it (while an order waits for approval, somebody with
        Order approval). Up to 2,000 lines at a time.
      </P>

      <H3>13. Out of stock until a date</H3>
      <P>
        When a supplier says a product is out of stock, mark that price: tap the item&apos;s pack on the
        order (or open the item on Items and prices), then <strong>Out of stock?</strong>, and pick{' '}
        <strong>the first day it can be delivered again</strong> (Tomorrow, In a week, In 2 weeks, In 4
        weeks, or any day), with what they said if you like, and <strong>Mark out of stock</strong>. From that day it counts as back in stock by
        itself; <strong>Back in stock</strong> clears it sooner and <strong>Change</strong> moves the day.
        Or ask Pepper: <em>&ldquo;JJ say the prawns are out of stock until the 14th&rdquo;</em>, and later <em>&ldquo;make it the
        20th&rdquo;</em>. When only the day moves, what the supplier said stays.
        It is for every venue, and says who marked it and when.
      </P>
      <DataTable
        head={['Where', 'What it says']}
        rows={[
          ['An order you are filling in', 'Out of stock at Brakes until Fri 6 Nov, for a next delivery before then, with Pick another price.'],
          ['The review', 'Each supplier\'s items out of stock for the day picked, with the first day they are all back: deliver then or later, order them from another supplier, or order anyway.'],
          ['Splitting an order, an order\'s page', 'The items out of stock for that order\'s (or the new) delivery day.'],
          ['Items and prices, Add an item', 'Which price is out of stock now.'],
        ]}
      />
      <P>
        <strong>What can stand in for it</strong>, on an item&apos;s Prices, lists what to order instead, the best first. When
        the item can&apos;t come for an order, its line then offers <strong>Order Chicken thigh instead</strong>: one tap puts
        the same amount of the other item on, in its own packs, and takes this one off. <strong>Put it back</strong> undoes it.
        The other item has to be counted the same way (both by weight, say).
      </P>
      <P>
        Marking a price out of stock tells the people who order at each venue it catches: one with it on an order not
        placed yet, or on an order on its way for a day before it is back. For an order waiting for approval, the approvers are told. They get a notice on their devices, by their own notice settings.
      </P>
      <P>
        Nothing moves to another supplier by itself and nothing is stopped: staff pick another price (the
        amount is kept), another day, or order anyway. Marking it needs Use on Supplier orders, or Manage on
        Order approval or Supplier orders setup, also on an order they can&apos;t change. It shows at every venue, not only theirs.
        People with View see it but can&apos;t mark it, and neither can someone limited to certain venues. On a shared device it says
        the person who typed their PIN marked it.
      </P>

      <H3>14. Booking in a delivery without an order</H3>
      <P>
        Some goods arrive that nobody ordered here: extras the driver brought, a standing delivery, a cash and carry run. To book
        them in, someone with Supplier orders setup (Manage) switches it on first: on Supplier orders, Deliveries, tap{' '}
        <strong>Settings</strong>, pick who may book in a delivery that has no order, and tap Save changes.
      </P>
      <DataTable
        head={['Setting', 'Who can book one in']}
        rows={[
          ['Nobody', 'Deliveries are only booked in against an order. This is how it starts.'],
          ['Anyone who books deliveries in', 'Everyone with Manage on Supplier orders or on Order approval.'],
          ['Only people with Order approval', 'Managers only: people who send their orders for approval can\'t.'],
        ]}
      />
      <P>
        Then the Deliveries tab has <strong>Book in without an order</strong>. Pick who brought it, then fill the form in like any
        delivery:
      </P>
      <DataTable
        head={['On the form', 'What to do']}
        rows={[
          ['When it came', 'Today, or the day it came (up to a month back), and their delivery note or invoice number if there is one.'],
          ['Read the invoice', 'As for an order: the supplier\'s products Pepper finds are added; anything else waits for you to add it or leave it out.'],
          ['What came', 'Add an item: find it and tap one of the supplier\'s packs, or give the pack as it came. Set how many came; the cross takes one off. People who see prices can type what was paid (it starts at the price list\'s).'],
          ['The temperatures and the checks', 'The same as for any delivery. They are kept in Food safety for the day it came.'],
        ]}
      />
      <P>
        One you started and didn&apos;t save waits at the top of Deliveries, on the phone or tablet it was typed on:{' '}
        <strong>Carry on</strong>, or throw it away. Once it is booked in it is under Past orders, marked{' '}
        <strong>No order</strong>, with what came and its total at the prices paid. It is never sent to the supplier, so
        it has no Print, PDF or Excel copy, and it doesn&apos;t count as the last order. <strong>Correct the delivery</strong>{' '}
        changes how many came (0 takes an item off), adds items or moves the day. You can ask Pepper to book one in
        (&quot;the cash and carry run is here: 3 boxes of rice and 2 of beans&quot;).
      </P>
      <P>
        <strong>Somewhere it is different?</strong> In the same Settings, add a venue or a supplier and pick who may book in without
        an order there. A supplier&apos;s own answer comes before a venue&apos;s, and a venue&apos;s before everyone&apos;s: nobody in general, say, but
        anyone from the cash and carry.
      </P>
      <P>
        Someone who doesn&apos;t see prices, or doesn&apos;t know one, can still book it in. It then waits under{' '}
        <strong>Waiting for a price</strong> on Deliveries until someone who sees prices opens it and types what each cost. Until then it
        isn&apos;t in what you pay on average, and is never counted as free.
      </P>
      <H3>15. Barcodes on items and supplier products</H3>
      <P>
        An item and each supplier&apos;s price can carry a <strong>Barcode</strong>: the number printed under the
        bars (8, 12, 13 or 14 digits). It is checked as you type: a number whose last digit doesn&apos;t match the
        rest is refused, as for dishes. <strong>Your own code</strong> and the supplier&apos;s product code stay
        free text beside it. The search on Items and prices and on the order form finds a barcode typed or
        scanned in whole; in the Macaroonie Office app the scan button reads it with the camera. A supplier
        product&apos;s barcode picks that supplier&apos;s price on the order.
      </P>
      <P>
        The import and <strong>Update a supplier&apos;s prices</strong> take a <strong>Barcode</strong> column too
        (headed Barcode, GTIN, EAN or UPC). In the import it is the supplier product&apos;s barcode on a row with a
        supplier, else the item&apos;s; a column headed <strong>Item barcode</strong> is always the item&apos;s. A
        barcode that isn&apos;t right is left out and listed with its row: the rest of the row still goes in.
        Pepper can read and set a supplier price&apos;s barcode as well as an item&apos;s.
      </P>
      <H3>16. Stock on hand and stock counts</H3>
      <P>
        Stock on hand and counting are on a page of their own: <strong>Stock</strong> (main menu, under Stock),
        with counts by storage area, approval, adjustments and each item&apos;s history. See the Stock section of
        this guide. Items and prices links there under More. An item with less than its usual amount at a venue (the
        highest one on the venue&apos;s order lists) says <strong>Below the usual amount</strong> on the Stock page.
      </P>
      <H3>17. Units, yield and energy for recipes</H3>
      <P>
        An open item has a <strong>Units and yield</strong> part, which recipes cost the item by (see
        Recipes). <strong>Yield</strong> is the share left after trimming (an onion about 88%): a recipe using 100
        g needs 100 ÷ 0.88 = about 114 g bought. <strong>In recipes, given in</strong> and <strong>In a stock count,
        counted in</strong> are the units it is usually used and counted in. <strong>Units of its own</strong> are sizes beyond g, kg, ml
        and the rest: 1 slice = 20 g, 1 each = 150 g for an item kept in grams. <strong>Energy</strong> is its kcal, which
        recipes add up. <strong>On food labels</strong> is what one weighs, for an item counted in each, and whether it is
        food at all (a box isn&apos;t). Each has its own Save. A unit a recipe uses can&apos;t be deleted until the recipe changes (the page names it), and an
        item in a recipe, or with units of its own, keeps how it is counted. Changing how an item is counted
        clears a usual unit that no longer fits (kg for an item now counted in ml). Deleting an item a recipe uses
        switches it off instead.
      </P>
      <H3>18. Suggested quantities from sales</H3>
      <P>
        <strong>Suggest</strong> on an order works out how much of each item to order from one supplier: what
        sales should use until the supplier&apos;s <em>delivery after the one you pick</em> (the same weekday over the last
        four weeks, at what the sales forecast says each day will sell), plus waste and transfers out, plus the buffer,
        less what is on hand and what is on its way in time (placed orders and transfers in), in whole packs up to the supplier&apos;s minimum. An item sales never used is filled up to its
        usual amount. It needs View on Stock, as it reads what is on hand (see Stock, Forecasts and suggested orders).
      </P>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Tap <strong>Suggest</strong>, pick the delivery day, then <strong>Suggest</strong> under the supplier. It says what the order has to last until. The review then starts on the day you suggested for. With the items together by supplier, each heading has a Suggest of its own.</li>
        <li>A line at the top says what was filled in and why, once. The items it changed are blue and say <strong>Suggested</strong>. <strong>Why</strong> says what one is made of, and <strong>How it was worked out</strong> each day&apos;s forecast, waste, transfers out, the buffer, what is on hand and what is on its way.</li>
        <li>Check them and tap <strong>OK</strong>, or <strong>OK all</strong>, or type another amount. Nothing is saved until you do, and the order can&apos;t go while one waits. <strong>Put back</strong> returns the ones still waiting to what they were.</li>
      </ol>
      <P>
        Every suggestion is kept, also when you suggest again, so the report <strong>Suggested orders</strong>{' '}
        can show how often they were taken (against what was ordered from the supplier and what arrived, not what was
        typed) and how close the forecast came to what was really used. An item with another amount than was suggested
        says so, and its own window (tap the pack) has the working and <strong>Use</strong> to take it. A suggestion is in packs of the price it was
        worked out on: if the item has moved to another pack or supplier since, it says which pack it was in, and Use
        orders the same amount in the item&apos;s own packs (4 × 5 kg becomes 2 × 10 kg).
      </P>
      <H3>19. Returns to the supplier and credit notes</H3>
      <P>
        When goods from a delivery go back to the supplier (damaged, the wrong item, short dated or poor quality),
        record a <strong>return</strong> against that delivery once it is booked in. What goes back comes off stock at
        the venue straight away, and the credit you expect for it (what you paid, before VAT) is chased until the
        supplier&apos;s <strong>credit note</strong> comes. Marking an item Damaged when you book the delivery in stays as it
        was (it is the delivery check&apos;s record). A return is what you then send back.
      </P>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Open the delivery (Deliveries, then Past orders). Under what was ordered, <strong>Sent back to</strong> the supplier lists its returns. An item that came damaged, or came as something else, offers <strong>Return it</strong>, filled in: all that is left of it, the reason and the note.</li>
        <li>Or tap <strong>Return items</strong>: tick what goes back, set how many (never more than came, less what other returns took), pick why, add a note (Other needs one), and say whether it goes back <strong>Now</strong> or went back <strong>With the delivery</strong> (the driver took it). Tap <strong>Return</strong>.</li>
        <li>Tell the supplier: <strong>Email it</strong> sends it with a PDF (what goes back, why, the price paid and the credit you expect). If your email provider can't be reached it is tried again by itself, four times over about five hours, and the return says so. Or <strong>Mark as sent</strong> when they heard another way (handed to the driver, phoned, on their website). <strong>PDF</strong> and <strong>Print</strong> give the same paper.</li>
        <li>When their credit note comes, tap <strong>The credit note came</strong>: photograph it for Pepper to read, or type its number, its date and the amount before VAT. Pepper says when it seems to be for something else. (The amount is only for people who see the prices; someone else can add it later.) A different amount than expected is said. <strong>They refused it</strong>, with why, when the supplier won&apos;t credit it: the goods stay off stock.</li>
        <li>Not going back after all? <strong>Cancel the return</strong> (it asks first) puts the stock back as it was. A return the supplier has been told of can only be cancelled by someone with Order approval, and a credited or refused one not at all.</li>
      </ol>
      <DataTable
        head={['Status', 'What it means']}
        rows={[
          ['Not sent yet', 'Made: the stock has gone out, the supplier not told yet.'],
          ['Waiting for the credit note', 'Emailed to the supplier, or marked sent.'],
          ['Credited', 'Their credit note came (its number, and the amount).'],
          ['Refused', 'The supplier won\'t credit it. The goods stay off stock: if they are still here, cancel the return instead.'],
          ['Cancelled', 'Not returned: nothing went out.'],
        ]}
      />
      <P>
        The <strong>Returns</strong> tab (beside Order and Deliveries) says how many credit notes you are owed and lists them first.
        One waiting 14 days or more since the goods went back says so, and is on <strong>Home</strong> as{' '}
        <em>Chase the credit note</em> for whoever can record it. A supplier can have its own number of days: on Suppliers, open it,
        Orders, <strong>Days their credit notes may take</strong>. <strong>Ask for them again</strong> sends a supplier one email listing every
        credit note it owes that venue, at most once a day. Who can do what: starting a return (and cancelling one
        not sent yet) needs <strong>Use</strong> or more on Supplier orders. Sending it, the credit note and refused need{' '}
        <strong>Order approval</strong>. Money shows only to people who see supplier prices. Stock shows what went back as{' '}
        <em>returned</em> on the item&apos;s history, and variance takes it out of what was used, so goods sent back
        aren&apos;t counted as loss. The report starter <strong>Credits still owed</strong> lists each supplier&apos;s returns waiting for
        a credit note. Pepper can start a return too (&quot;send back the two crushed cases of chicken from today&apos;s
        Brakes delivery&quot;), list what is owed (&quot;which credits is Brakes still owing us?&quot;), and, for someone with Order
        approval, email a return or mark how it went, and keep the credit note (&quot;credit note CN-204 for RT-00012, £7.50 before VAT&quot;):
        the card shows it beside the credit expected. Refused, cancelling, chasing and credit requests for an invoice stay on this page.
      </P>
      <InfoBox type="info">
        All of this can also be done by chat with Pepper (Ask Pepper): ordering, booking deliveries
        in, changing prices and importing a supplier's price list from an Excel file, a PDF or a photo. Pepper understands
        suppliers' codes too ("order 20 MEA161", "add 2 POR106 to order 12"), gives the quick order codes
        for an order, checks the catalogue, switches several items off or on, updates a supplier's prices
        by their codes, brings a supplier's basket into an order and marks a price out of stock. See
        Pepper → Supplier orders by chat.
      </InfoBox>
    </section>
  )
}
