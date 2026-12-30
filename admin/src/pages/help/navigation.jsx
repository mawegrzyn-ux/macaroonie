// src/pages/help/navigation.jsx
// The Help page's "Navigation" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, InfoBox, DataTable } from './parts.jsx'

export const id = 'navigation'
export const label = 'Side menu'
export const order = 270

// ── NAVIGATION ───────────────────
export function Section() {
  return (
    <section id="navigation" data-help="">
      <H2>Side menu</H2>
      <H3>The menu down the left</H3>
      <P>
        The rail on the left of every page has a key for each part of the work: <strong>Home</strong>,{' '}
        <strong>Service</strong>, <strong>Money</strong> and so on. Tap a key and its pages open beside it, each
        with a line saying what it is for; tap one to go there. Tap beside the panel, or press Escape, to close
        it. The key you are in is filled. <strong>More</strong> has the parts that don&apos;t fit on your screen.
        The letters at the top are your group: tap them to go to Home.
      </P>
      <P>
        Your own key is at the foot, with your initials: Help, <strong>Switch restaurant</strong> if you work at
        more than one, the privacy policy, deleting your account and <strong>Sign out</strong>.
      </P>
      <P>
        An owner can arrange this menu for everyone in the restaurant from the <strong>Side menu</strong> page
        (More, then Admin). Each person&apos;s own shortcuts are their pins on Home (see Home, Your pins). Its
        colour is set in Settings, <strong>Your group&apos;s look</strong>.
      </P>
      <H3>The venue you are working at</H3>
      <P>
        The bar at the top of every page names the venue the page is about. Pick another there and every page
        follows: go from the Rota to Stock and you are still at the same venue, also tomorrow and after signing
        in again on this device. Pages no longer have a venue list of their own.
      </P>
      <P>
        A page about the whole group, such as Logins or Menus, shows <strong>Every venue</strong> there instead.
        Some lists that cover every venue keep a filter of their own, such as Reviews and Local info. If you
        have changes not saved, picking another venue asks first.
      </P>
      <P>
        Beside the search, a red <strong>2 late</strong> says how many tasks are late at your venue. Tap it for
        the list on Home.
      </P>
      <H3>Searching the menu</H3>
      <P>
        <strong>Find a page</strong>, in the bar at the top (or Ctrl+K, or <strong>/</strong>), searches the menu as you type. Type a page&apos;s name or what you want
        to do — <strong>&ldquo;change staff pay&rdquo;</strong>,{' '}
        <strong>&ldquo;fridge temperatures&rdquo;</strong>, <strong>&ldquo;allergy&rdquo;</strong> — and the
        pages that fit show under the box, best match first, each saying what the page is for and which
        section it sits in. The search looks in those words too, so a page is found by what it does as well
        as by what it is called. It knows what people say for a job: <strong>&ldquo;new booking&rdquo;</strong>,{' '}
        <strong>&ldquo;close a day&rdquo;</strong> and <strong>&ldquo;add a user&rdquo;</strong> put the right page first.
        After that a match in a page&apos;s own name comes first, then its everyday words, then
        its description. A plural finds the singular and the other way round, so{' '}
        <strong>&ldquo;designers&rdquo;</strong> lists every designer and{' '}
        <strong>&ldquo;tickets&rdquo;</strong> finds the Receipt &amp; ticket designer. Filler words (how, do,
        I, change…) are ignored, so a whole question works. It only ever offers pages your role can open, and
        a page renamed on the Side menu page is still found by its old words. When nothing fits, or you
        would rather ask, press Enter and Pepper takes the words (see Home, The ask bar).
      </P>
      <H3>Leaving a page with changes not saved</H3>
      <P>
        Open another page from the menu or the search while you have changes not
        saved, and Macaroonie asks <strong>Leave without saving?</strong> first. To stay, tap{' '}
        <strong>Keep editing</strong>: it closes the question and leaves everything as it was, so you can press
        Save. <strong>Leave without saving</strong> drops the changes and opens the page you picked.
        With nothing to save, links open at once.
      </P>
      <P>
        It asks in every part of Settings, a new venue&apos;s steps, Pepper&apos;s settings, the menu editor and Menu times, the rota, the wages of a week, a role&apos;s details and
        permissions (Roles and access), Online ordering setup, Floor plan, the report builder and report pages, the designers
        (menus for print, receipts and tickets, tills, kiosks, kitchen screens, signage screens, emails), gift
        voucher designs and settings, and the website&apos;s page builder. A figure on Cash-up that
        couldn&apos;t be saved asks too. <strong>All menus</strong>, at the top of the menu editor, asks too.
        Reloading or closing the browser tab shows your browser&apos;s own question.
      </P>
      <P>
        Switching restaurant and signing out ask the same way. They also ask when the rota or the sales
        forecast holds changes for a week you worked on earlier, as those would be lost.
      </P>
      <InfoBox type="warn">
        A few pages don&apos;t ask, nor does your browser&apos;s Back button or a link in one of
        Pepper&apos;s answers. Where it says <strong>Not saved yet</strong>, press Save before you go.
      </InfoBox>
      <H3>What each menu entry is for</H3>
      <P>
        Every entry in the menu has a short description: a sentence or two, 260 characters at
        most, saying what the page is for. It shows under the entry&apos;s name in the menu and in the
        search results, and on each row of the Side menu page.
      </P>
      <P>
        Each page comes with standard words. To write your own (your group&apos;s name for a
        job, a note on who uses the page), open <strong>Side menu</strong>, tap the pencil on a
        row and type in <strong>What it is for</strong>. The counter shows how much room is left,
        and Save changes waits while the text is over 260 characters. Leave the box empty, or tap{' '}
        <strong>Use the standard words</strong>, to go back to the standard description.
        A section can have a description as well; it shows at the top of the section&apos;s panel and under it in More, and
        the search doesn&apos;t look in it (it would match every page in the section).
      </P>
      <H3>Designers in the menu</H3>
      <P>
        The designers have their own entries in the menu, so the search finds each by its name
        and one tap opens it. They used to sit inside other pages (a list at the bottom of
        Kiosks, a tab of Digital signage, a card on Kitchen screens, a button in the menu editor,
        a section of Website).
      </P>
      <DataTable
        head={['Entry', 'Where in the menu', 'What it is']}
        rows={[
          ['Kiosk designer', 'Store tech, after Kiosks', 'The kiosk designs: screens, colours, pictures and words. Kiosks keeps the devices and which design each one uses.'],
          ['Kitchen flow designer', 'Store tech, after Kitchen screens', 'Where dishes go in the kitchen, and the kitchen test. Kitchen screens keeps the stations and the screens.'],
          ['Signage boards', 'Store tech, after Digital signage', 'The boards your signage screens show.'],
          ['Signage playlists', 'Store tech, after the board designer', 'Boards taking turns, by time of day.'],
          ['Signage walls', 'Store tech, after the playlists', 'Several screens side by side as one picture.'],
          ['Receipt & ticket designer', 'Store tech, after What prints where', 'The designs for printed kitchen tickets, bills and receipts. Which design each kind of ticket uses is on What prints where.'],
          ['Menu print designer', 'Menus, under Menus (after Menu times)', 'Every menu with its printed designs. Under Menus in the menu, or search for it.'],
          ['Page builder', 'Brand & web, after Website', 'The website\'s Home page and its other pages, built from blocks. Website keeps the site\'s settings.'],
          ['Booking widget', 'Brand & web, after the Page builder', 'How the booking widget looks, and its link and code to share.'],
        ]}
      />
      <P>
        Nothing was taken away: the page each designer came out of has a card that opens it,
        and the designer has one that goes back. Old links and bookmarks still open (they go
        on to the new address). Who can open a designer hasn&apos;t changed: it follows the
        same permission as the page it came out of (Store tech, Digital signage, Menus, Website).
        A group whose menu had been changed got each new entry straight after the page it
        belongs with; if that page had been taken out of your menu, add the entry on the
        Side menu page with <strong>Add a page</strong>.
      </P>
      <H3>Links that open a page at a venue, day or week</H3>
      <P>
        Six pages can be opened straight at a venue, a day or a week, and one of their tabs, from
        a link: Timeline and Bookings (venue and day), Rota (venue and week), Food safety (venue,
        day and tab: Today, Deliveries, Holds or Cooking), Online orders (venue, day and tab:
        Orders, Report or Transactions) and Cash-up (venue, and a day, a week or the
        week&apos;s wages). Pepper gives such links when you ask for a page with a venue or a
        day in mind. The page opens where the link says once; after that the venue in the bar,
        the page&apos;s day and week buttons and tabs work as usual, and reloading the page doesn&apos;t take you
        back to the link&apos;s day. A link naming a venue you can&apos;t see, or a day that
        doesn&apos;t exist, opens the page as usual instead.
      </P>
      <H3>Pages with a new name</H3>
      <P>
        In December 2026 some pages took a plainer name. The page, its address and what it does are
        the same, and the search still finds each by its old name. A name your group typed itself in
        the menu stays as it is.
      </P>
      <DataTable
        head={['Was', 'Now']}
        rows={[
          ['Cash recon', 'Cash-up'],
          ['Cash Recon link', 'Till to cash-up'],
          ['Integrations', 'Sales imports'],
          ['Kiosk analytics', 'Kiosk reports'],
          ['Schedule', 'Booking hours'],
          ['Ordering setup', 'Online ordering setup'],
          ['Reservations widget', 'Booking widget'],
          ['Widget test', 'Try the booking widget'],
          ['Allergens (under Service)', 'Allergy check'],
          ['Allergens & dietary', 'Allergen and diet tags'],
          ['Allergen matrix', 'Allergens by dish'],
          ['Variant groups', 'Dish options'],
          ['Monitor (under Emails)', 'Emails sent'],
          ['Tech board', 'Device status'],
          ['Printing', 'What prints where'],
          ['Staff and PINs', 'Till staff and PINs'],
          ['Roles (under Staff)', 'Job roles'],
          ['Team', 'Logins'],
          ['Access', 'Roles and access'],
          ['Navigation', 'Side menu'],
          ['Legacy import', 'Import old records'],
          ['Issues', 'Report a problem'],
          ['Documentation', 'Developer notes'],
        ]}
      />
      <H3>The standard menu</H3>
      <P>
        Every group starts with the same menu, grouped by job: <strong>Home</strong> (Home, Local info,
        Overview, Dashboards, Reports, Pepper, For review, Done by Pepper), <strong>Service</strong> (Timeline, Bookings,
        Customers, Loyalty, Gift vouchers, Online orders, Allergy check), <strong>Money</strong> (Till reports, Forecast,
        Kiosk reports, Cash-up, Sales imports, Cash dashboard),{' '}
        <strong>Health &amp; safety</strong>,{' '}
        <strong>Stock</strong> (Supplier orders, with Order lists, Items and prices and Suppliers under it, Recipes, Stock, Menu margins),{' '}
        <strong>People</strong> (Staff, Rota, Rota dashboard), <strong>Menus</strong> (Menus with its pages
        under it, the Menu print designer among them, and Promotions),{' '}
        <strong>Brand &amp; web</strong> (Brand &amp; theme, Website, Page builder, Booking widget,
        Media, Reviews, Emails), <strong>Venues</strong> (Venues and New venue, Booking hours, Tables, Booking
        rules, Online ordering setup), <strong>Store tech</strong> (Device status, Tills, Till layouts, Floor plan, Kiosks, Kiosk
        designer, Kitchen screens, Kitchen flow designer, Digital signage, Signage boards, Signage
        playlists, Signage walls, Venue hub, Printers, What prints where, Receipt &amp; ticket designer, Card machines,
        Device updates, Remote access, Order types, Discounts, Charges, Order flows, Revenue streams, Courses, Till staff and
        PINs, Till roles, Receipts and payments, Till to cash-up), <strong>Admin</strong> and{' '}
        <strong>Help</strong>. Each page is in it once.
        Pages your role can&apos;t open, and modules switched off, don&apos;t show.
      </P>
      <P>
        The standard menu replaced every group&apos;s menu once, in October 2026 (changes made to the menu
        before then went, and the menu went back to the side). In October 2026 the Store tech section
        replaced the Till setup link (whose tabs are now its pages) and took Digital signage from Menus; other
        changes made here were kept. <strong>Put the standard menu back</strong>, at the foot of the Side menu page, does that
        at any time: type RESET first, as your group&apos;s own names, order and what you hid are lost.
      </P>
      <H3>Arranging the menu</H3>
      <P>
        <strong>Side menu</strong> (More, then Admin) has your sections on the left, in the order of the keys, and the
        section you tap on the right, as its panel shows it. Everything you do here changes the menu for everyone in the
        group straight away: watch the keys at the left of the screen.
      </P>
      <ul className="list-disc ml-5 space-y-1.5 text-sm text-muted-foreground mb-4">
        <li>
          <strong>Put them in order</strong>: drag a section or a page by the dots at its left. The first sections have a
          key, up to eight on a tall screen, and the rest are under More: put the ones used every day first.
        </li>
        <li>
          <strong>Move a page to another section</strong>: drag it onto the section&apos;s name. To put a page under another
          page, tap its pencil and choose the page in <strong>Where it goes</strong>.
        </li>
        <li>
          <strong>Rename one</strong>: tap its pencil and change <strong>Name on the menu</strong>. The search still finds it
          by its old words.
        </li>
        <li>
          <strong>Hide one</strong>: tap its pencil and tick the roles under <strong>Hide it from</strong>. Its row then says{' '}
          <strong>Hidden from Host</strong>. That only takes it off their menu; what a role may open is set in Roles and access.
        </li>
        <li>
          <strong>Add a page</strong> puts a page on the menu (the ones not on it yet come first in the list), with its
          usual name, picture and words. <strong>Add a section</strong> makes a new section; it shows once it has a page in it.
        </li>
        <li>
          <strong>Take one off</strong> with the bin. Nobody finds the page on the menu or by searching any more, until you add
          it again. Taking a section off takes its pages with it: the question names them.
        </li>
      </ul>
      <H3>What you can set on each</H3>
      <DataTable
        head={['Setting', 'What it does']}
        rows={[
          ['Name on the menu', 'What it is called on the menu, the key and in the search.'],
          ['Where it goes', 'Its section, a page to be under, or on its own with a key.'],
          ['What it is for', '260 characters at most. Shown under its name in the menu and the search, and searched. Empty uses the page\'s standard words.'],
          ['Hide it from', 'Roles that don\'t see it, though they could open it.'],
          ['Picture', 'On the key of a section, and beside a page. Choose one, or find one by a word: pizza, truck. A section without one has the standard picture for its name.'],
          ['Shown to people who can use', 'Someone whose role can\'t open that part of the app doesn\'t see the entry. Choosing a page sets this for you.'],
        ]}
      />
    </section>
  )
}
