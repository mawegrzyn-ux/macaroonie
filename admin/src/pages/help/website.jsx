// src/pages/help/website.jsx
// The Help page's "Website Builder" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, InfoBox, DataTable } from './parts.jsx'

export const id = 'website'
export const label = 'Website Builder'
export const order = 300

// ── WEBSITE BUILDER ────────────────────────────
export function Section() {
  return (
    <section id="website" data-help="">
      <H2>Website Builder</H2>
      <P>
        Your restaurant&apos;s own website: pages with pictures, your menus, opening hours, a booking
        calendar and online ordering. It has an address at <Mono>macaroonie.com</Mono>, and you can
        use one of your own too, such as <Mono>www.yourrestaurant.co.uk</Mono>.
      </P>
      <P>
        It has three pages in the menu, under Brand &amp; web. <strong>Website</strong> has what isn&apos;t
        a page: opening hours, your address and contact details, the header and footer, the web address, how
        Google shows you, and the rest. <strong>Page builder</strong> is where the pages are made, from
        blocks. <strong>Booking widget</strong> is how the booking calendar looks. Website and Page builder
        both open with the website&apos;s address, whether guests can see it, and what guests don&apos;t see
        yet, with <strong>See the website</strong>, <strong>Preview</strong> and <strong>Publish</strong> beside it.
      </P>

      <H3>Getting started</H3>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Set your brand name, logo and colours on <strong>Brand &amp; theme</strong>.</li>
        <li>
          Open <strong>Website</strong>. It lists every part and how it stands. What still needs doing is said in
          amber, such as <em>No address yet</em>. Tap a part to open it, then <strong>Save</strong> in it.
        </li>
        <li>
          A venue that isn&apos;t on the website yet says so, with a button to add it. The first time, that is
          every venue. Pick the venue in the bar at the top.
        </li>
        <li>Open <strong>Page builder</strong> and make the home page, from a ready-made page or block by block.</li>
        <li>Tap <strong>Preview</strong> to see it all before guests do.</li>
        <li>
          Under <strong>Web address</strong>, switch on <strong>Guests can open the website</strong> and save.
          Then tap <strong>Publish</strong>.
        </li>
      </ol>

      <H3>The parts of the Website page</H3>
      <P>
        The first screen shows every part with a line on how it stands. Open one and the others are in the
        list on the left, with <strong>Overview</strong> on top to go back. The first group is the venue&apos;s,
        under its name: it follows the venue in the bar at the top. The rest are the whole website&apos;s, the
        same for every venue, and the bar then says <em>Every venue</em>.
      </P>

      <DataTable
        head={['Part', 'What it is for']}
        rows={[
          ['Opening hours', 'The hours guests read: the same as your booking hours, or typed in here.'],
          ['Find us', 'The venue\'s address and map.'],
          ['Contact', 'Its phone, email and social pages.'],
          ['PDF menus', 'Menus as PDFs, for ones you haven\'t made on the Menus page.'],
          ['Allergens', 'A PDF, or a table of dishes and what they contain.'],
          ['Booking', 'Whether the booking widget is light or dark on this venue\'s pages, with the way to its other settings.'],
          ['Notice across the site', 'A strip at the top of every page, for a closure or a change. Guests see it as soon as you save: it isn\'t part of publishing.'],
          ['Header, Footer', 'The top and the foot of every page.'],
          ['Social pages', 'Your group\'s Instagram, Facebook and the rest, for the footer and the Contact block.'],
          ['Look and layout', 'The picture shown when someone shares the website, the space around pages, and a venue\'s own look and name.'],
          ['Venues page', 'The page that lists your venues, when you have more than one.'],
          ['Web address', 'Where guests find the website, an address of your own, and whether guests can open it at all.'],
          ['On Google', 'The title, description and language search engines read.'],
          ['Legal pages and cookies', 'Your terms, privacy and cookies pages, and the cookie notice.'],
          ['Visitor numbers', 'Google Analytics and Meta. They count visits to the live website, never to the preview.'],
        ]}
      />
      <P>
        A gallery, links to order online and links to delivery partners are blocks now: add them to a page in
        the Page builder. A block for bookings through Guestplan is there too: paste your Guestplan access key
        in it, and Guestplan shows its own booking button on that page.
      </P>

      <H3>Building a page: the bar at the top</H3>
      <P>
        Open a page in the <strong>Page builder</strong> and it shows as guests will see it. The bar above it has
        the page&apos;s name, <strong>Undo</strong> and <strong>Redo</strong>, and <strong>Save</strong>, with{' '}
        <em>Saved</em> or <em>Not saved yet</em> beside it. <strong>Computer</strong> and <strong>Phone</strong>{' '}
        show the page on each. <strong>Blocks</strong> lists what is on the page, and <strong>Ask Pepper</strong>{' '}
        has Pepper add or change things for you (see Pepper in the page builder).
      </P>
      <P>
        <strong>More</strong> holds what is rarely needed: whether this page has the website&apos;s header and
        footer, its own or none, a ready-made page to start from (on the home page and a venue&apos;s own page),{' '}
        <strong>Go back to the last save</strong>, <strong>Full screen</strong>, which puts the menus out of the
        way until you tap <strong>Leave full screen</strong>, the live website, and the keys on a keyboard.
      </P>

      <H3>Adding a block</H3>
      <P>
        A page is made of blocks: a picture, a heading, your menu, your opening hours. Tap a <strong>+</strong>{' '}
        between two blocks, or <strong>Add another block</strong> at the end, to open the list. The blocks are in
        groups, each with a line that says what it is. You can also type what you are after, such as{' '}
        <em>map</em>, <em>photos</em> or <em>gift card</em>: the best one comes first and Enter adds it. On an empty
        page you can start from a ready-made page, from Pepper or from a first block.
      </P>
      <P>
        The new block is picked with its settings open. Write in the settings, or tap the words on the page and type
        there. The older names still find a block: Hero is now <strong>Welcome banner</strong>, CTA strip is{' '}
        <strong>Banner with buttons</strong>, Rich text is <strong>Text</strong>, Image is <strong>Picture</strong>,
        Story with stamp is <strong>Story</strong>, Menu (inline) is <strong>Menu</strong>, Dish menu is{' '}
        <strong>Dishes you type in</strong>, Order options is <strong>Ways to order</strong>, Reviews band is{' '}
        <strong>Reviews</strong>, Promo is <strong>Promotion</strong>, FAQ is <strong>Questions and answers</strong>{' '}
        and Divider is <strong>Line or space</strong>.
      </P>

      <H3>Changing, moving and deleting a block</H3>
      <P>
        Tap a block and its tools show beside it, in the margin:
      </P>
      <DataTable
        head={['Tool', 'What it does']}
        rows={[
          ['Move', 'Drag it to put the block somewhere else, into a column or a tab too.'],
          ['Settings', 'What the block says, how it looks and the rest.'],
          ['Copy', 'Puts a copy under it and picks the copy.'],
          ['Delete', 'Takes the block off. A line at the foot of the screen says so, with Undo.'],
          ['More', 'Add a block above or below it, move it to another place (the top or the end of the page, a column, a tab), move it up or down one place, or go to the Columns or Tabs block around it.'],
        ]}
      />
      <P>
        One place up or down goes into and out of columns: down from above a Columns block goes into its first
        column, and down from the end of the last column comes out under it. A Tabs block is stepped over. Columns
        and Tabs can&apos;t go inside a column or a tab.
      </P>
      <P>
        With a keyboard, while a block is picked and you aren&apos;t typing:
      </P>
      <DataTable
        head={['Key', 'What it does']}
        rows={[
          ['Ctrl Z, Ctrl Shift Z', 'Undo and Redo (Cmd on a Mac).'],
          ['Ctrl D', 'Copies the block.'],
          ['Delete or Backspace', 'Deletes the block, unless you are in its settings.'],
          ['Alt and the up or down arrow', 'Moves the block one place.'],
          ['Escape', 'Closes the settings. Again, lets the block go.'],
          ['Space on a drag handle', 'Picks the block up. The arrows move it, Space puts it down and Escape puts it back.'],
        ]}
      />

      <H3>The list of blocks, names, hiding and locking</H3>
      <P>
        <strong>Blocks</strong> in the bar lists the page&apos;s blocks, with those inside a column or a tab under
        it. Tap one to go to it, or drag it by its handle to move it. The eye hides a block from guests, and the
        padlock locks it. The builder remembers whether the list is open.
      </P>
      <P>
        A block&apos;s settings have three tabs. Under <strong>More</strong> you can give the block a name of your
        own (&quot;Lunch offer&quot;): the list, the page and the check before publishing show it, and guests
        don&apos;t. <strong>Hide from guests</strong> keeps a block here, faded, until you want it back. To hide a
        block only on phones or only on computers, use <strong>Look</strong>, Computers and phones.
      </P>
      <P>
        <strong>Lock this block</strong> is for owners and admins. Nobody can change, hide or delete a locked block,
        or what is inside it, until an owner or an admin unlocks it. It can still be moved up and down the page, but
        not into a block that is hidden or shows on one device only. A save that would change it is refused,
        whatever is used: Undo past a lock someone else set, or going back to an earlier version. A copy of a locked
        block isn&apos;t locked.
      </P>
      <P>
        <strong>Link to this block</strong>, also under More, gives the block a name a link can go to, such as{' '}
        <Mono>menu</Mono> for <Mono>#menu</Mono>. The Booking widget, Opening hours, Find us and Contact have one
        already (<Mono>#reservations</Mono>, <Mono>#hours</Mono>, <Mono>#find-us</Mono>, <Mono>#contact</Mono>). Two
        blocks can&apos;t share one, so a copy starts without. A link to a name that no block has is pointed out
        under the link. <strong>For a web designer</strong> takes up to three CSS class names for a style your
        designer adds; names that start with <Mono>blk-</Mono> are the website&apos;s own and are left out.
      </P>

      <H3>How a block looks</H3>
      <P>
        <strong>What it says</strong> is the block&apos;s own words, pictures and choices, with what is rarely
        needed folded at the end. <strong>Look</strong> is the same for every block. Everything starts{' '}
        <em>As usual</em>, the way your website draws it. A part you change gets a <strong>Reset</strong>.
      </P>
      <DataTable
        head={['Part', 'What it does']}
        rows={[
          ['Colours', 'One tap for the whole block: Light (the page\'s colours), Dark (light words on dark), Brand (your main colour) or Accent. Words, links and buttons change with it so they read, and blocks inside a Columns or Tabs block follow.'],
          ['Background', 'A colour, two colours that blend, or a picture. For a picture, tap the part that must always show, and pick a shade so the words read. A note says when words are hard to read on it.'],
          ['Space above and below', 'None to Very large, each with its size. Tap Phones to give phones a space of their own. The sizes are the ones under Website, Look and layout.'],
          ['Colours of each part', 'Headings, words, links, buttons and the boxes inside the block, one by one. A note says when one is hard to read.'],
          ['Letters', 'The font, size and boldness of headings and words. The Welcome banner, Heading, Banner with buttons and Scrolling text have theirs under What it says.'],
          ['Size and edges', 'How wide and how tall the block is, its corners, a shadow and a line round it.'],
          ['Computers and phones', 'Whether it shows on both. A phone is a screen up to 700 px wide. A block hidden on one is drawn faded in that view, with a note.'],
          ['Width', 'Normal, Wide or Edge to edge, and the space at the sides. A block in a column or a tab takes its width.'],
        ]}
      />
      <P>
        On a tablet the list of pages makes room for the settings while they are open, and comes back when you close
        them with the cross. Full screen gives more room still.
      </P>

      <H3>Welcome banner</H3>
      <P>
        The big opening of a page: a small line above, the heading, a line below and buttons, over a picture or a
        colour. Type them on the page or in the settings. To make some words of the heading stand out in your accent
        font, select them and tap <strong>Accent words</strong> (Ctrl I on a keyboard), and again to take them
        out. In the settings Enter starts a new line; on the page the heading stays as it is. The background is
        under Look: a new banner starts with your brand colours, and dropping a picture on it from your computer
        makes it the background. On a picture or two colours the words are white, unless you pick one of the Colours.
      </P>
      <P>
        Folded at the end: a logo above the heading with a decoration on either side and a dotted line, and the
        letters of the heading, the accent words, the lines above and below, and the buttons.
      </P>

      <H3>Heading and Text</H3>
      <P>
        A <strong>Heading</strong> is a title for the next part of the page, with a small line above and a line
        below if you want them. You can set its size (big ones shrink to fit on phones), a short bar or lines beside
        it, its letters and its colours. <strong>Its place on the page</strong> tells search engines which heading it
        is: use one Main title on a page. An empty Heading shows nothing to guests.
      </P>
      <P>
        In a <strong>Text</strong> block, tap the words on the page and the keys for bold, headings, lists, lining up
        and links show under them.
      </P>

      <H3>Banner with buttons</H3>
      <P>
        A coloured band that asks guests to do one thing: book, order, sign up. It has a heading, a line of text and
        up to three buttons, each with where it goes and whether it is filled or outlined. Under{' '}
        <strong>Icon or picture</strong> you can add one of 20 icons above the heading or on both sides of it, an
        icon of your own, or a picture beside the words (above or below them on a phone). Its colours are under Look.
        With no heading, text or button it shows nothing to guests.
      </P>

      <H3>Questions and answers</H3>
      <P>
        Add questions in the settings and drag one by its handle to move it. For a link in an answer, tap{' '}
        <strong>Add a link</strong>, type the words to tap, choose where they go and tap{' '}
        <strong>Add it to the answer</strong>. It is written as <Mono>[our menu](/menu)</Mono>, and you can type it
        that way too. A new line in an answer starts a new line on the page. Search engines get the questions and
        answers of a page in one list (not those in pop-ups), which they may show in search results.
      </P>

      <H3>Gallery, with words and buttons on the pictures</H3>
      <P>
        Show a whole folder from Media, or the pictures you pick, in the order you tap them. Choose how they are
        laid out, their shape and the space between them. A tap opens a picture full size, unless you switch that
        off.
      </P>
      <P>
        Under <strong>Words and buttons on the pictures</strong>, tap a picture to give it a few words along its
        bottom (up to 140 letters) and a round button that goes to a page, booking, ordering, a phone number or
        another website. Pick the button&apos;s picture, and say what it does for guests who use a screen reader.{' '}
        <strong>Behind the words</strong> and <strong>Size of the words</strong> are for the whole gallery. A picture
        you take out of the gallery loses its words and button.
      </P>

      <H3>Menu, or dishes you type in</H3>
      <P>
        The <strong>Menu</strong> block shows one of your menus and stays up to date with it. Pick the sections or
        the dishes to show, how many columns, and whether prices, pictures of the dishes, pictures of the sections
        and the allergen notice show. This changes only this block: online ordering, the kiosks and the printed menu
        stay as they are. Prices are in the venue&apos;s own currency, &quot;from&quot; the cheapest when a
        dish&apos;s options set its price. <strong>Dishes you type in</strong> is a short list written by hand, which
        doesn&apos;t change when a menu does.
      </P>

      <H3>Columns</H3>
      <P>
        Puts blocks side by side, up to four columns. Tap <strong>Add a block</strong> in a column, or drag a block
        in. Choose how the columns share the row and the space between them. <strong>One under the other</strong> says
        where the columns stack: on phones, on phones and tablets, or never. The Phone view shows it. A pop-up is
        narrow, so there phones and tablets means always. When they stack, drag the columns into the order they
        should come in; <strong>Same as side by side</strong> puts them back.
      </P>

      <H3>Tabs</H3>
      <P>
        Puts blocks behind tabs, such as Lunch, Dinner and Drinks. On the page, tap a tab and add blocks to it, or
        drag a block onto a tab&apos;s name to move it there. In the settings you name the tabs, drag them into
        order, add up to ten and take one off (it asks first, and its blocks go with it). Choose how the tabs look
        and whether phones show them in a row or as sections that open. Under <strong>Links to a tab</strong>, give a
        tab a name such as <Mono>dinner</Mono> and a link to <Mono>#dinner</Mono> opens it.
      </P>

      <H3>The accent font</H3>
      <P>
        Your brand has three fonts on the <strong>Brand &amp; theme</strong> page: heading, text and{' '}
        <strong>accent</strong>. The accent font is for the few words that should stand out: the accent words of the
        Welcome banner, the titles above dishes you type in, the line under a menu&apos;s heading, the line in Ways
        to order, the stamp on a story and the scrolling text. It is Caveat unless you choose another. Where a block
        lets you choose a font, the accent font is one of the choices. A handwriting font stands upright; any other
        accent font leans.
      </P>

      <H3>Live blocks in the page builder</H3>
      <P>
        Some blocks show things that change by themselves: <strong>Online ordering</strong> (your live menu, prices
        and what is sold out), the <strong>Loyalty card</strong>, the <strong>AI chat</strong>, the{' '}
        <strong>Guestplan booking widget</strong> and <strong>Reviews</strong> set to show reviews from Reviews. Your
        website draws these in a frame on the page, exactly as guests see them, from what you have now, published or
        not. A setting you change shows in the frame a moment later, before you save.
      </P>
      <P>
        Tap the block once to pick it. Then you can use it in the frame: open a dish, switch tabs, scroll. What you
        do there is real: an order placed there is a real order, signing in or joining on the loyalty card emails a
        real code, and a chat answers from your live data and counts towards Pepper&apos;s allowance.{' '}
        <strong>Reload</strong> under the block loads it again. In the Phone view the frame is as wide as a phone.
        Links in the frame open in a new tab.
      </P>
      <P>
        The Loyalty card has <strong>Signed out</strong> and <strong>Signed in (sample)</strong> above it: Signed in
        shows the card of a sample member, Sam Sample, and nothing done on it is saved. When the AI chat has a
        booking, a change or a cancellation ready to confirm, its card opens over the frame, as it opens over the
        whole page on your website. For half a second after it opens it takes no answer, so a double tap can&apos;t
        confirm by accident. While the chat on your website is switched off, the block says guests don&apos;t see it.
        A block can only be shown this way once the website has its address (Website, Web address).
      </P>

      <H3>Photos from your computer</H3>
      <P>
        Drag a photo from your computer onto the page. Dropped on a <strong>Picture</strong>,{' '}
        <strong>Welcome banner</strong>, <strong>Story</strong> or <strong>Banner with buttons</strong> it becomes
        that block&apos;s picture. Dropped on any other block, a new Picture block goes after it. Every place that
        asks for a picture takes a dropped photo too. They go into Media, as an upload does.
      </P>

      <H3>Undo, saving and leaving</H3>
      <P>
        <strong>Undo</strong> and <strong>Redo</strong> step back and forward through your changes since you opened
        the page: blocks added, moved, deleted or changed, the header and footer, a ready-made page and what Pepper
        did. Typing in one box counts as one change until you pause. While you are typing, the keyboard&apos;s Ctrl Z
        undoes your typing.
      </P>
      <P>
        Nothing is kept until you tap <strong>Save</strong>. Beside it the bar says <em>Saved</em> or{' '}
        <em>Not saved yet</em>. When a save is refused, the bar says why and your changes stay on the page. A
        ready-made page shows straight away and is kept when you save. On the home page it brings its own look, and
        that is the look of the whole website. If the page was saved somewhere else while you were changing it, in
        another tab or by someone else, the bar says so: <strong>Load the saved page</strong> (Undo brings yours
        back) or <strong>Keep my changes</strong> (your next Save takes the other one&apos;s place).
      </P>
      <P>
        With something not saved, going anywhere else asks first, in the Website page as in the Page
        builder: another part or page, another venue in the bar at the top, the menu, the search, or
        closing the browser tab. Choose <strong>Keep editing</strong> or <strong>Leave without
        saving</strong>. Only the browser&apos;s Back button doesn&apos;t ask, so save first.{' '}
        <strong>Publish</strong> puts what is saved live: with something not saved, it says so.
      </P>

      <H3>What shows on your live site</H3>
      <P>
        Guests see what the builder shows. A block with nothing to show yet, such as Find us with no address or map,
        Contact with no phone, email or social link, Opening hours with no hours, or Reviews with none approved,
        shows nothing to them; in the builder it says <em>Not shown on your site until then</em>. With several
        venues the home page has no one venue&apos;s hours, so an Opening hours block there stays hidden: put it on
        each venue&apos;s page. A Welcome banner with no picture has your brand&apos;s colours.
      </P>

      <H3>Publishing the website</H3>
      <P>
        What you save shows on the preview straight away. Guests see it once you publish. The line under the
        page&apos;s name says how it stands: <em>Live at yourrestaurant.macaroonie.com. 3 changes guests
        don&apos;t see yet.</em> The same number is in the small circle on the <strong>Publish</strong> button.
        Each page, pop-up, location or setting counts once, however often you saved it. No circle means
        guests have it all, or the website has never been published.
      </P>
      <P>
        Tap <strong>Publish</strong> to open its window. It says how many changes wait and what the check found.
        Then:
      </P>
      <ul className="list-disc ml-5 space-y-1.5 text-sm text-muted-foreground mb-4">
        <li><strong>Now</strong>: tap <strong>Publish now</strong>.</li>
        <li>
          <strong>At a set time</strong>: pick the day and the time, and tap the button that names them. It
          publishes whatever is saved by then. <strong>Don&apos;t publish then</strong> takes it off again, and
          publishing now does too.
        </li>
      </ul>
      <P>
        The <strong>Changes</strong> tab lists what guests will see differently. A page, pop-up or setting counts
        once, however much of it changed. A page that moved says its new address, and a new order of pages is one
        line, <em>Page order</em>. A page still marked Draft isn&apos;t listed. A live page you make a draft is:
        it comes off the website when you publish. <strong>Show changes</strong> under a page names its blocks
        that are new, gone, changed or moved, with <strong>As it is now</strong> and <strong>As it will
        be</strong> to look at both.
      </P>
      <P>
        Some things aren&apos;t part of publishing. Guests see them as soon as you save: the notice across the
        site, the PDFs under PDF menus, what is under Allergens, the opening hours themselves, and the menus you
        publish on the Menus page. Whether PDF menus and allergens show at all, and whether the website follows your
        booking hours or a week typed in, wait for Publish.
      </P>
      <P>
        When guests already see everything, the window says so, and publishing again changes nothing. Publish and
        Preview are there for people who can change the website.
      </P>

      <H3>The check before publishing</H3>
      <P>
        Each time you open the Publish window, it checks what is about to go live. The <strong>Check</strong>{' '}
        tab lists what it found, each with a button that goes to where you put it right.{' '}
        <strong>Check again</strong> runs it once more.
      </P>
      <DataTable
        head={['Kind', 'What it finds']}
        rows={[
          ['Problems to fix', 'Links that go nowhere: to a page, pop-up or venue that isn\'t on the published website, or to a place on a page that isn\'t there. Pages whose title or address look like a test (test, dummy, temp, untitled).'],
          ['Things to look at', 'Blocks that will show nothing (opening hours with no hours, a picture block with no picture), pictures with no description for blind guests, pages with no description for Google, colours that are hard to read, links to a page\'s old address, a name placeholder typed wrong, and a live page inside a page that isn\'t live.'],
        ]}
      />
      <P>
        While there is a problem to fix, publishing waits, now or at a set time, until you fix it or tick{' '}
        <strong>Publish anyway</strong> in the Check tab. Things to look at never stop it. Hidden blocks
        aren&apos;t checked. A publish at a set time is checked when you set it, not again when it goes live.
        If the check can&apos;t run, the window says so and you can still publish. When you ask Pepper to
        publish, its card lists the problems, and saying yes to the card publishes anyway.
      </P>

      <H3>Going back to an earlier version</H3>
      <P>
        In the Publish window, tap <strong>History</strong> for the last 10 publishes, newest first: when, by
        whom and what changed. The one guests see now is marked <em>What guests see now</em>.
      </P>
      <DataTable
        head={['Button', 'What it does']}
        rows={[
          ['See it', 'Opens that version in a new tab, as guests would have seen it, for an hour. Nothing changes.'],
          ['Share a link', 'Makes a preview link of that version to send to someone.'],
          ['Bring it back', 'Puts that version back into the page builder and the website\'s settings, to look at, change and publish when you are ready. Guests see nothing new until then.'],
          ['Undo what isn\'t published', 'On the version guests see now: throws away what you saved since, back to what guests see.'],
          ['Put it live now', 'Puts that version straight back in front of guests, and into the page builder too. The quick way out of a publish that went wrong. It runs the check, and asks before anything changes.'],
        ]}
      />
      <P>
        Before anything changes, the window lists what is lost, what stays as it is now, and what happens to
        pages that version doesn&apos;t have:
      </P>
      <ul className="list-disc ml-5 space-y-1.5 text-sm text-muted-foreground mb-4">
        <li>
          <strong>Stays as it is now</strong>: each venue&apos;s address, phone, email and hours, the web
          addresses, the preview&apos;s password, whether the website is switched on, the notice across the site,
          your names, visitor numbers and the booking widget&apos;s settings. Menus, PDF menus, allergens,
          reviews and promotions are never part of a version.
        </li>
        <li>
          <strong>Your brand and theme</strong> stay too, unless you tick <strong>Bring back the brand and theme
          too</strong>. Ticked, the old logo, colours and fonts come back at once everywhere they are used: the
          till, emails, prints and this office as well.
        </li>
        <li>
          <strong>Pages made since</strong> stay as drafts. One that is live comes off the website. Where the
          version has a page at the same address, the draft gets a new one ending in -2. A draft whose place
          inside another page is gone moves to the top level. The window names each one.
        </li>
        <li>
          <strong>Drafts the version has as pages</strong> are replaced by them and go live again. The window
          names each draft with work of its own that would go.
        </li>
        <li><strong>Pictures no longer in your files</strong> would show blank. The window counts them.</li>
        <li><strong>A publish set for later</strong> would publish this version too. Tick the box to cancel it.</li>
      </ul>
      <P>
        Going back is refused while something on the page isn&apos;t saved: save or undo it first. When it would
        change a locked block, it needs an owner or an admin. A publish that changed nothing adds no row, and
        the version guests see is always kept.
      </P>

      <H3>The preview and its password</H3>
      <P>
        <strong>Preview</strong>, beside Publish, is the website as you saved it last, before guests see it. Tap{' '}
        <strong>Open the preview</strong>, or copy its address to send to someone. Google never lists it.
      </P>
      <P>
        Anyone who has the address can open it. To keep it private, tap <strong>Add a password</strong> in the
        same window. Visitors are asked for it once, and their browser remembers it for 30 days. You go straight
        in when you open the preview from the office. <strong>Change the password</strong> signs everyone out of
        the preview. <strong>Remove the password</strong> asks first.
      </P>
      <P>The website itself never asks for a password, and preview links work without it.</P>

      <H3>Preview links to share</H3>
      <P>
        A preview link shows someone, such as the owner or a designer, one fixed version of the website, with no
        password. In the Publish window, tap <strong>Preview links</strong>. Choose <strong>What you have saved
        now</strong> or <strong>An earlier publish</strong>, how long it lasts (1, 7 or 30 days) and who it is
        for, then <strong>Make the link</strong>.
      </P>
      <P>
        The link is shown only once: copy it and send it. If it gets lost, make another one. What you save later
        doesn&apos;t change what they see. A band on every page says it is a preview and when the link ends.
      </P>
      <DataTable
        head={['On a preview link', 'What it shows']}
        rows={[
          ['Pages, pop-ups and design', 'As they are in that version.'],
          ['Menus, opening hours, prices, reviews and the notice across the site', 'As they are today.'],
          ['Booking, ordering, loyalty, vouchers and the chat', 'Switched off: nobody can book, order or buy from a preview.'],
        ]}
      />
      <P>
        <strong>Stop it</strong>, in the list below, ends a link at once for everyone who has it, and can&apos;t
        be undone. Up to 50 links can work at once. A version shared on a link is kept while the link works, even
        after it leaves History.
      </P>
      <InfoBox type="warn">
        Changing the website&apos;s Macaroonie address stops every preview link. Web address says so before you
        save. Make new ones afterwards.
      </InfoBox>

      <H3>The look of the whole website</H3>
      <P>
        The website&apos;s colours and fonts are your brand&apos;s: change them on{' '}
        <strong>Brand &amp; theme</strong>, under <strong>Colours and fonts</strong>, and every page follows once you
        publish (see Brand &amp; Theme). There are seven colours (<strong>Main colour</strong>,{' '}
        <strong>Accent</strong>, <strong>Page</strong>, <strong>Cards</strong>, <strong>Text</strong>,{' '}
        <strong>Quiet text</strong> and <strong>Lines</strong>), three fonts, the size of the text and the size of
        headings. <strong>Start again from the standard look</strong> brings back the ones you began with. How wide the
        pages are, and the space round them, is under Website, <strong>Look and layout</strong>.
      </P>

      <H3>Colours on blocks and in the other builders</H3>
      <P>
        Wherever a block asks for a colour, your brand&apos;s seven come first. One of those follows the brand: give
        the brand another Main colour and every block that uses Main colour changes with it. The last one, the rainbow,
        is <strong>Another colour</strong>: tap it to pick any colour, or type its code, such as #336699, in the box
        that appears. A colour of its own stays when the brand&apos;s colours change. Tap a brand colour to go back.
      </P>
      <P>
        The signage screen designer, the kiosk designer, menu tag colours and the text colour in guest emails show the
        same brand colours, then any other. The kiosk designer also has a set called{' '}
        <strong>Website colours</strong> to start from.
      </P>
      <P>
        Background colours can also be <strong>See-through</strong> (the chequered one): nothing is drawn, so what is
        behind shows. On a signage screen board: the board&apos;s background (the designer shows a chequered pattern
        behind it), a box, a scrolling text&apos;s background and the order board&apos;s Ready and Preparing boxes. On
        a kiosk design: Cards, Buttons and Highlights (the page and the words always have a colour, and the pop-up
        windows keep the page colour so they stay readable). Text colours have no See-through. A printed menu&apos;s
        colours are inks on the paper, so they don&apos;t have it either.
      </P>

      <H3>Make a look from a picture</H3>
      <P>
        A whole look (colours, fonts, corners and capitals) can be made from a picture, a few words or both. On{' '}
        <strong>Brand &amp; theme</strong> tap <strong>Make it from a picture</strong>, beside Start from an idea. The
        kiosk designer (Colours, logo and fonts), the signage screen designer (Board settings) and the printed menu designer
        (Page setup) have <strong>Make a look</strong>. You need Manage on that page.
      </P>
      <DataTable
        head={['Step', 'What to do']}
        rows={[
          ['Start from a picture', 'Upload a picture, choose one of yours, drop one on the box or tap Use our logo: a logo, a photo of the restaurant or the food, anything with the look you want. Its main colours show under it, and three looks made straight from them (light, dark and bold) show at once.'],
          ['Say the look you want', 'You can leave this out. Say it in your own words ("relaxed Italian, terracotta and olive") or tap an example. "Make it warmer" works from the look you have now. Then tap Make 3 looks: Pepper makes them from the picture and your words, in a few seconds.'],
          ['Pick one', 'Make 3 new ones makes three more, and More like this makes three close to the one you tap it on. See them on shows every look on the website, a kiosk, a signage screen or a printed menu, so one look can go everywhere.'],
          ['Use this', 'Fills in the page\'s colours and fonts. Nothing changes until you save, so check it first.'],
        ]}
      />
      <P>
        Every look is checked before you see it: words are made dark or light enough to read on what they sit on, the
        website&apos;s buttons always have white words, and a signage screen gets a deep background with light words, which
        reads from across the room. A printed menu keeps its cream paper and takes the fonts and inks. The window also
        shows <strong>Your brand</strong> and <strong>Looks you used before</strong> (on this device), so the look you
        gave the website can go on the kiosks and screens too.
      </P>
      <InfoBox type="tip">
        Without Pepper the window still makes three looks from the picture&apos;s colours. Pepper&apos;s looks count
        towards your AI allowance like a chat. The picture isn&apos;t kept.
      </InfoBox>

      <H3>How wide your pages are</H3>
      <P>
        Under Website, <strong>Look and layout</strong>: how wide everything on a page can be, and the{' '}
        <strong>space at the sides</strong>, from Very small to Very large. <strong>On a phone held upright</strong> picks
        another size for narrow screens; <em>The same size</em> leaves it as it is. A block can pick a size of its
        own in the Page builder.
      </P>
      <P>
        <strong>Change what the five sizes are</strong> shows each one, in px or as a part of the page&apos;s
        width, and whether it is different on a phone: Very small can be 16 px on a computer and 8 px on a phone. A
        size you change changes every block that uses it. Tap <strong>Save the layout</strong>, then publish:
        guests see the last version you published.
      </P>
      <P>
        You can also ask Pepper: <em>"Make the pages wider"</em>, <em>"Less space at the sides on phones"</em>. The
        space above and below each section is only changed that way: <em>"More space between sections"</em>. You
        confirm a card first (see Brand &amp; Theme, Changing the brand with Pepper).
      </P>

      <H3>Give a venue its own look</H3>
      <P>
        Every venue&apos;s page starts with the group&apos;s brand and the website&apos;s layout. With several venues
        you can give one a look of its own: its own logo, colours and fonts, even its own name. Open Website,{' '}
        <strong>Look and layout</strong>, tap <strong>Give a venue its own look</strong>, pick the venue and tap{' '}
        <strong>Give it its own look</strong>. It starts as a copy of the group&apos;s brand, without the name: the
        venue shows your brand name until you type one under <strong>Name on its pages</strong>, and the line under the
        box says which name is in use.
      </P>
      <P>
        The venue then has a tab of its own beside <strong>The whole website</strong>. What you change there shows on
        that venue&apos;s pages only, and a change to the group&apos;s brand doesn&apos;t reach it. The Page builder
        shows the venue&apos;s pages with its own look too. A new venue can get its look while you set it up.
      </P>
      <P>
        To go back to the group&apos;s brand, open the venue&apos;s tab and tap <strong>Stop its own look</strong>. It
        asks first. Guests see a new look, or the end of one, once you publish. Pepper can do both, and change the
        look of a venue that has its own: <em>"Give North its own look, in dark green"</em>.
      </P>

      <H3>An address of your own</H3>
      <P>
        Guests can find the website at an address you own, such as <Mono>www.yourrestaurant.co.uk</Mono>. The
        Macaroonie address keeps working too. Open <strong>Website</strong>, <strong>Web address</strong>:
      </P>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Buy the address from a company such as GoDaddy, 123 Reg or Cloudflare, if you don&apos;t have it yet.</li>
        <li>
          Type it under <strong>An address of your own</strong> and save. With <Mono>www.</Mono> and without are two
          different addresses: type the one you want guests to see.
        </li>
        <li>
          The page now shows a record. Add it where you bought the address, or tap <strong>Copy a message for
          whoever looks after it</strong> and send it to them. <strong>Where do I add it?</strong> says where to
          look at the best known companies.
        </li>
        <li>Come back and tap <strong>Check it now</strong>. A new record often works within the hour, and can take a day.</li>
        <li>We do the rest: we switch the address on and make it secure, usually within a few minutes.</li>
      </ol>
      <DataTable
        head={['It says', 'What it means']}
        rows={[
          ['Waiting for the record', 'We can\'t find the record yet, or it points somewhere else. The page says what we found. An old record with the same name has to go.'],
          ['Being switched on', 'The record is right. It takes a minute or two, and the page follows by itself.'],
          ['Not on yet', 'The address opens but browsers call it not secure, or it still has to be switched on. We try again by ourselves, and the page says when. On Cloudflare the usual cause is the orange cloud: set the record to DNS only (the grey cloud).'],
          ['Connected', 'Guests can open the website there.'],
        ]}
      />
      <InfoBox type="info">
        Want it to work with and without <Mono>www.</Mono>? Type one of the two here and point the other one at us
        too, with the same kind of record. It sends guests to the first.
      </InfoBox>
      <InfoBox type="info">
        A browser that tried the address before it was on can keep showing the old answer. Try a private window
        before deciding something is wrong.
      </InfoBox>
      <InfoBox type="warn">
        Typing a different address stops the one you had, and the new one has to be connected first. To stop using
        an address of your own, empty the box and save.
      </InfoBox>
      <P>
        Your <strong>Macaroonie address</strong> can change too: small letters, numbers and dashes, 55 at most.
        The old one stops working, and so does every preview link. A few names, such as <Mono>office</Mono> and{' '}
        <Mono>loyalty</Mono>, are kept for Macaroonie itself.
      </P>

      <H3>Uploading images and PDFs</H3>
      <P>
        A picture can be uploaded, picked from Media, or dropped on its box. The largest a file can be:
      </P>
      <DataTable
        head={['File type', 'Max size', 'Formats']}
        rows={[
          ['Pictures (logos, blocks, the sharing picture)', '8 MB each', 'JPG, PNG, WebP, SVG, GIF, and ICO for the browser icon'],
          ['PDF menus',    '25 MB each', 'PDF'],
          ['Allergen PDF', '25 MB',      'PDF'],
        ]}
      />

      <H3>Saving a part</H3>
      <P>
        Every part has one <strong>Save changes</strong> at its foot, which stays in sight. Beside it the page
        says <em>Not saved yet</em>, <em>Saved</em>, or why it can&apos;t be saved, and{' '}
        <strong>Undo changes</strong> puts everything back as it was. Going to another part, page or venue
        with something not saved asks first.
      </P>

      <H3>Opening hours</H3>
      <P>
        The hours are <strong>the same as booking hours</strong> to start with: change those and the website
        follows. Tap <strong>Typed in here</strong> to give the website hours of its own; they start from what
        guests read now. Each day is a row: tick <strong>Closed</strong>, or type when it opens and closes.{' '}
        <strong>More hours that day</strong> adds a second time, such as lunch and dinner, and each can have a
        name. For a night past midnight type the time you close: 17:00 to 01:00. Going back to booking hours
        keeps the week you typed, in case you want it again.
      </P>
      <P>
        Changing from one to the other reaches guests when you publish: until then they read the hours they had.
        After that the hours are always up to date: a change to the week, here or in your booking hours, shows as
        soon as you save it.
      </P>

      <H3>Find us and Contact</H3>
      <P>
        <strong>Find us</strong> is the venue&apos;s address and its map. For the map, open your restaurant in
        Google Maps, tap Share, then Embed a map, then Copy HTML, and paste all of it: the page keeps the part it
        needs, and says so when what you pasted is only a link to the map. <strong>Contact</strong> is the phone,
        the email and the venue&apos;s own social pages; for one it doesn&apos;t have, your group&apos;s is used,
        from <strong>Social pages</strong>. You can type <Mono>instagram.com/yourname</Mono> without the https:// in front.
        Guests see both wherever a page has the Find us or Contact block.
      </P>

      <H3>PDF menus</H3>
      <P>
        For a menu you only have as a file, such as a wine list. Say what it is called, then choose the PDF. A
        menu made on the Menus page doesn&apos;t need one: the Menu block shows it, with a PDF of its own. The PDFs
        are listed wherever a page has the PDF menus block; <strong>Guests can open these PDFs</strong> switches
        them all off for the venue. A PDF you add or remove shows at once; the switch waits for Publish.
      </P>

      <H3>Allergens on the website</H3>
      <P>
        For a page of allergen information of its own: <strong>a PDF</strong>, or <strong>a list of dishes</strong>{' '}
        where you tick what each one contains and can add a note. Guests see it wherever a page has the Allergens
        block. The PDF or the list shows as soon as you save it; the switch <strong>Guests can see it</strong> waits
        for Publish. A menu made on the Menus page already shows each dish&apos;s allergens.
      </P>

      <H3>Notice across the site</H3>
      <P>
        Switch on <strong>Show the notice</strong>, write what it says, and pick whether it is news, a change or
        urgent, which gives the strip its colour. Tapping it can open a page of yours, another website, a phone
        number or an email. The page shows the strip as guests will see it. It is on the website as soon as you
        save.
      </P>

      <H3>Picking where a link goes</H3>
      <P>
        Wherever a link is asked for, tap the box and choose <strong>A page of yours</strong>,{' '}
        <strong>A web address</strong>, <strong>Phone</strong> or <strong>Email</strong>. Under a page are the
        parts of it a link can go to: a block gets one from the name in its settings, under Link to this block. A
        web address can be typed without https://. A link your website can&apos;t use is refused with the reason,
        and one to a page that has moved offers the new address.
      </P>
      <P>
        Inside a text, pick the words, tap <strong>Link</strong> above them and type the address under{' '}
        <strong>Where it goes</strong>. <strong>Take the link off</strong> is in the same window.
      </P>

      <H3>Booking widget</H3>
      <P>
        <strong>Booking widget</strong> in the menu has the settings on the left and the widget itself on the
        right, at the venue in the bar at the top. It changes as you do; guests get it when you save. The
        settings are the same for every venue.
      </P>
      <ul className="list-disc ml-5 space-y-1.5 text-sm text-muted-foreground mb-4">
        <li>
          <strong>Your name at the top</strong>, with the line under it. Left empty, the name is your
          website&apos;s, or a venue&apos;s own where it has a look of its own; the line under the box says which.
        </li>
        <li><strong>A line for bigger parties</strong>, under the number of guests: your words, or none.</li>
        <li><strong>Button, lines and corners</strong>: the colours, from your brand, and how round the corners are.</li>
        <li><strong>Letters</strong>: a font and a size for the words, the calendar and the times.</li>
        <li><strong>Colours of the days</strong>: days with tables free, and closed days.</li>
        <li>
          <strong>After booking</strong>: the heading, the words under the booking and up to four buttons. Tap{' '}
          <em>Their name</em>, <em>The day</em> and so on to put in what is filled in for each guest. A Booking
          widget block&apos;s own words travel in the widget&apos;s link, so only plain formatting stays:
          paragraphs, line breaks, bold, italic, underline, lists, headings and links.
        </li>
      </ul>
      <P>
        On your own website, add the Booking widget block to a page in the Page builder; there it can also have a
        look of its own. For <strong>another website</strong>, tap{' '}
        <strong>Put it on another website</strong>, pick the venue, and tap{' '}
        <strong>Copy a message for them</strong>: it has the code and says what to do with it, to send to whoever
        looks after that website. The same window has a link that opens the widget by itself, for an email, a text
        message or a QR code. A copy already on a website keeps the look it was given, so send the code again
        after a change.
      </P>
      <InfoBox type="info">
        For whoever builds the other website: the widget posts a <Mono>macaroonie:booking-confirmed</Mono>{' '}
        message to the page around it when a booking succeeds, which can start a thank-you page or your own
        counting. A table is held while the guest types, for as long as Booking rules say.
      </InfoBox>

      <H3>Pages</H3>
      <P>
        The <strong>Page builder</strong> lists your pages on the left: <strong>Home</strong>, then each page by
        name, <strong>All pages</strong> and <strong>New page</strong>, and the same for pop-ups below. A page
        inside another is set in under it: the arrow shows or hides them. A page guests don&apos;t see says{' '}
        <em>Draft</em>. With several venues, choose above the list whether you want the whole website&apos;s
        pages or the venue&apos;s own.
      </P>
      <P>
        Tap a page to open it and build it with blocks. <strong>Details</strong> has the rest:
      </P>
      <ul className="list-disc ml-5 space-y-1.5 text-sm text-muted-foreground mb-4">
        <li>Its <strong>title</strong>.</li>
        <li>
          Its <strong>address</strong>. The line under the box says where guests find it. Two pages can&apos;t have
          the same one, also when they sit inside different pages.
        </li>
        <li><strong>How it opens</strong>: as a page, or as a pop-up over the page a guest is on.</li>
        <li><strong>Inside another page</strong> (see Pages inside pages below).</li>
        <li><strong>Goes live when you next publish</strong>: untick it to keep the page as a draft.</li>
        <li><strong>On Google and in shared links</strong> (see below).</li>
      </ul>
      <P>
        To make a page, tap <strong>New page</strong> and give it a title. Its address follows the title, and you can
        change it. Tap <strong>Make the page</strong> and it opens, ready to build. <strong>New page inside</strong>,
        on a page you have open, makes one inside it.
      </P>
      <P>
        The bin on a page, or on its row in All pages, asks before it deletes. Links to a deleted page go nowhere,
        and the check lists them before you publish. A page with pages inside it can&apos;t be deleted until you
        move or delete those.
      </P>
      <P>
        Three pages are built in and always there: <strong>Order online</strong> at <Mono>/order</Mono>,{' '}
        <strong>Loyalty</strong> at <Mono>/loyalty</Mono> and <strong>Gift vouchers</strong> at{' '}
        <Mono>/vouchers</Mono>. Rename them and put blocks around the main one, but their address stays and they
        can&apos;t be deleted. They show while ordering, loyalty or gift vouchers are switched on. Gift vouchers
        works even before the website is published.
      </P>
      <P>
        Someone who can only view the website can open every page and its details, and change nothing.
      </P>

      <H3>Pages inside pages</H3>
      <P>
        A page can sit inside another, and its address says so: <em>Lunch</em> inside <em>Menus</em> is at{' '}
        <Mono>/p/menus/lunch</Mono>. Pages go 3 levels deep at most.
      </P>
      <P>
        Open the page, tap <strong>Details</strong>, choose under <strong>Inside another page</strong> and save.
        Each choice shows the address it would give. The list leaves out what can&apos;t hold it: pop-ups, the
        built-in pages, and anything that would go too deep. A page takes the pages inside it along, and their
        addresses change too: the details say so before you save.
      </P>

      <H3>Changing the order of pages</H3>
      <P>
        On <strong>All pages</strong> or <strong>All pop-ups</strong>, drag a page by its handle to another place
        among the pages beside it. The pages inside it move along. The order is kept as soon as you let go, and
        guests see it when you next publish. If someone else changed the pages meanwhile, it isn&apos;t kept: the
        list says why and shows them as they are now.
      </P>

      <H3>Pop-ups</H3>
      <P>
        A pop-up opens over the page a guest is on, from any link or button you point at it. It suits an offer,
        a notice or a sign-up. Make one with <strong>New pop-up</strong> and build it like a page. To turn a page
        into a pop-up, or back, open its <strong>Details</strong> and change <strong>How it opens</strong>. A page
        with pages inside it can&apos;t be a pop-up.
      </P>

      <H3>Old addresses still work</H3>
      <P>
        When a page moves into another page, or the page it sits inside gets a new address, its old address sends
        guests on to the new one. Links on other websites and printed QR codes keep working. Only when you change
        the page&apos;s own address does the old one stop: its details say so before you save. Change your own
        links to the new address anyway. The check before publishing lists them.
      </P>

      <H3>A venue&apos;s own pages</H3>
      <P>
        With several venues, each one has a page of its own, and can have more. Choose the venue above the list in
        the Page builder, and another one in the bar at the top. <strong>Its own page</strong> is what guests see
        at <Mono>/locations/</Mono> and the venue&apos;s name. Its other pages work like the website&apos;s, with
        addresses that start with the venue&apos;s. A venue that isn&apos;t on the website yet has a button to
        add it first.
      </P>

      <H3>What Google shows for each page</H3>
      <P>
        A page&apos;s <strong>Details</strong> has its <strong>Title on Google</strong>, a{' '}
        <strong>Description</strong> and a <strong>Picture when someone shares it</strong>. Leave one empty and the
        page uses its own title, and the website&apos;s description and picture (Website, On Google). Tick{' '}
        <strong>Keep it off Google</strong> for a page people should reach only from your links: All pages then
        marks it <em>Not on Google</em>. Pop-ups have none of this.
      </P>

      <H3>Alt text for pictures</H3>
      <P>
        Alt text says what a picture shows. Screen readers read it out to people who can&apos;t see the
        picture, and search engines use it to understand your pages. Add it once, in{' '}
        <strong>Media</strong>: tap a picture, fill in <strong>What it shows (alt text)</strong> (for example{' '}
        <em>Pad Thai with prawns</em>) and tap <strong>Save</strong>. Or tap{' '}
        <strong>Write it with Pepper</strong>: Pepper looks at the picture and writes the words in your
        website&apos;s language, in the box, for you to change before you save. Your website then uses them:
      </P>
      <ul className="list-disc ml-5 space-y-1.5 text-sm text-muted-foreground mb-4">
        <li>the <strong>Gallery</strong> block, for each picture, and along its bottom when Show each picture&apos;s description is ticked and the picture has no words of its own (a picture without alt text shows its file name);</li>
        <li>a <strong>Picture</strong> block with nothing under What the picture shows;</li>
        <li>the logo in a <strong>Welcome banner</strong> (else the banner&apos;s heading).</li>
      </ul>
      <P>
        New words show on your website straight away, without publishing, as new pictures in a gallery&apos;s folder
        do.
      </P>

      <H3>On Google and visitor numbers</H3>
      <P>
        <strong>On Google</strong> has the title and the description search engines show for your home page, with
        about how it looks as you type, and the picture that comes with the link when someone shares it (1200 by
        630 works best). <strong>Your pages are written in</strong> is the language screen readers, browsers and
        search engines go by, one for the whole website. Each page can have words and a picture of its own: see
        What Google shows for each page. Publish to put a change live.
      </P>
      <P>
        The website also keeps a page for AI assistants up to date by itself, at <Mono>/llms.txt</Mono>: your
        venues, their addresses and hours, and where to book.
      </P>
      <P>
        <strong>Visitor numbers</strong> takes your Google Analytics measurement ID (it starts with{' '}
        <Mono>G-</Mono>) and your Meta Pixel. Both count visits to the live website once you publish, never to
        the preview, so your own checks aren&apos;t in the numbers. The law expects you to ask visitors first:
        switch on the cookie notice under Legal pages and cookies.
      </P>
      <P>
        <strong>Social pages</strong> has your group&apos;s Instagram, Facebook and the rest, for the footer and the
        Contact block. A venue with a page of its own has it under Contact, and that one is used there.
      </P>

      <H3>Your name on the site, the footer and legal pages</H3>
      <P>
        The website shows your <strong>brand name</strong> (Brand &amp; theme) in the header, the footer,
        tab titles, search results, both booking widgets and the preview. A new name shows at once: names are
        never waiting to publish. Only a venue with a look of its own can have a name of its own, shown on its
        pages.
      </P>
      <P>
        The footer&apos;s <strong>Copyright line</strong> can use <Mono>{'{year}'}</Mono>,{' '}
        <Mono>{'{brand}'}</Mono> and <Mono>{'{legal_name}'}</Mono>; left empty it reads, for example,{' '}
        <em>{'\u00a9 2026 One Thai Restaurants Ltd.'}</em> (your legal business name from Settings, Your
        business). The box shows what guests will see, and a placeholder typed wrong is refused in words.
        When Your business has a company number or registered office, the footer shows them on
        a line of their own.
      </P>
      <P>
        <strong>Legal pages and cookies</strong> makes your Terms, Privacy and Cookies pages from our wording;
        tap <strong>Open</strong> beside one to change it. They fill in your names each time a guest opens them,
        so a new name shows by itself. The part says which legal name they use, and warns when there is no privacy
        contact email. <strong>Make fresh copies</strong> asks first, then replaces the three with new ones that
        have your contact email and company details as they are now; what you changed on them, and any blocks, are
        lost. A locked block on one of them stops it unless you are an owner or admin. They go live when you next
        publish. Have the wording checked for your business: it is a start, not legal advice.
      </P>
      <P>
        The <strong>cookie notice</strong> on the same part asks visitors once, at the foot of the page. Leave the
        button for no empty to show only the one for yes.
      </P>

      <H3>Switching the website on and off</H3>
      <P>
        <strong>Guests can open the website</strong>, under Web address, switches the whole website on or off. Off,
        anyone who tries finds a page that says it isn&apos;t there, whatever you have published. The preview keeps
        working. The switch counts once you save.
      </P>

      <H3>Common issues</H3>
      <div className="space-y-2.5">
        <div className="space-y-1.5 border rounded-xl px-4 py-3">
          <p className="text-sm font-semibold">Someone else has this address</p>
          <p className="text-sm text-muted-foreground">
            Every restaurant on Macaroonie has its own address. Add your town, for example:{' '}
            <Mono>thaihouse-ware</Mono> instead of <Mono>thaihouse</Mono>.
          </p>
        </div>
        <div className="space-y-1.5 border rounded-xl px-4 py-3">
          <p className="text-sm font-semibold">Changes don't appear on the site</p>
          <p className="text-sm text-muted-foreground">
            Save first, then <strong>Publish</strong>: the line under the page&apos;s name says how many changes
            guests don&apos;t see yet. After that, wait a minute and load the page again.
          </p>
        </div>
        <div className="space-y-1.5 border rounded-xl px-4 py-3">
          <p className="text-sm font-semibold">Not there yet, though I added the record</p>
          <p className="text-sm text-muted-foreground">
            A new record can take a day. Try again in 10 minutes. The page says what we found: compare it with the
            record it asks for.
          </p>
        </div>
        <div className="space-y-1.5 border rounded-xl px-4 py-3">
          <p className="text-sm font-semibold">A page still has the old colours</p>
          <p className="text-sm text-muted-foreground">
            Every page follows the colours and fonts on Brand &amp; theme once you publish. Two things don&apos;t: a
            block with a colour of its own (its settings, under Look), and a venue with a look of its own. If neither is
            it, close the page and open it again.
          </p>
        </div>
      </div>
    </section>
  )
}
