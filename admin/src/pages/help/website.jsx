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
        Build a public-facing website for your restaurant — hero image, menus, gallery,
        opening hours, booking widget, links to delivery partners, SEO and analytics.
        Your site is hosted at <Mono>{'{slug}.macaroonie.com'}</Mono> and you can later
        point your own domain at it (e.g. <Mono>book.yourrestaurant.co.uk</Mono>).
      </P>
      <P>
        The website has three pages in the menu, under Brand &amp; web. <strong>Website</strong>{' '}
        holds the site&apos;s settings: the header and footer, the locations index, look and
        layout, domain, SEO, legal and cookies, analytics, the emergency banner, and each
        location&apos;s details (opening hours, find us, contact, gallery, PDF menus, allergens,
        booking, online ordering, delivery). <strong>Page builder</strong> is where the pages are
        built from blocks: Home, your pages and your modals (the <strong>Pages</strong> and{' '}
        <strong>Modals</strong> groups of its menu), and each location&apos;s page and its own
        pages. <strong>Reservations widget</strong> is how the booking widget looks, with its link
        and code to share. The left rail of Website and Page builder links to the other two, and
        Publish sits at the top of both.
      </P>

      <H3>Getting started</H3>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Go to <strong>Website</strong> in the sidebar (globe icon).</li>
        <li>
          On first visit you'll see an onboarding card. Pick a <strong>subdomain</strong>
          &nbsp;(lowercase letters, numbers, hyphens — e.g. <Mono>wingstop-covent-garden</Mono>)
          and click <strong>Create website</strong>.
        </li>
        <li>
          Your site is created but <strong>not yet published</strong> — it only goes live
          when you flip the <em>Publish</em> toggle in Setup &amp; domain.
        </li>
        <li>
          Fill in sections in any order. Each section has its own <strong>Save</strong>
          button — changes only go live when you save.
        </li>
      </ol>

      <H3>The 18 sections</H3>
      <P>The left rail groups sections into logical steps:</P>

      <DataTable
        head={['Section', 'What it does']}
        rows={[
          ['Setup & domain',   'Subdomain slug, custom domain (with DNS verification), publish toggle.'],
          ['Template',         'Visual layout. Pick Classic (warm, traditional) or Modern (editorial, full-bleed hero).'],
          ['Theme',            'Your look & feel — independent of template. Colours, fonts, sizes, spacing, corners, buttons.'],
          ['Look & layout',    'The Sharing picture (shown when a page is shared), the boxed inset layout, and a location\'s own look and name. There is no separate website name for the group: the website is called by your brand name. The brand name, logo, colours and fonts are on the Brand & theme page (see Brand & Theme): the website shows the brand name at once, and the logo, colours and fonts once published.'],
          ['Hero',             'The first screen guests see: image, heading, subheading, call-to-action button.'],
          ['About',            'Short story / description with an optional image.'],
          ['Gallery',          'Photo grid. Drag to reorder, add captions, upload new images. In the page builder\'s Gallery block, each picture can have words along its bottom and an icon button with a link.'],
          ['PDF menus',        'Upload PDF menus with labels (e.g. Lunch, Dinner, Drinks), only for menus you haven\'t built on the Menus page: those show with the Menu (inline) block and have their own printable PDF. Show PDF menus switches them on or off for the location. On, add the PDF menus block to a page to list them (every page template includes it). Off, the block shows nothing, isn\'t offered when adding blocks, and the location\'s menu page is hidden.'],
          ['Allergens',        'Either a PDF document OR a structured dish-by-dish table with allergen pills.'],
          ['Opening hours',    '7-day grid. Multiple sessions per day (Lunch/Dinner) supported.'],
          ['Find us',          'Address, latitude/longitude, Google Maps embed URL.'],
          ['Contact',          'Phone, email, Instagram, Facebook, X, TikTok, YouTube.'],
          ['Online ordering',  'Links to takeaway/pre-order services (e.g. GloriaFood).'],
          ['Delivery',         'Links to Deliveroo, Just Eat, Uber Eats, Gogetters, Foodhub.'],
          ['Reservations widget', 'Embed the live reservations widget inline. Per-block: header, button, fonts (3 tracks), day colours. Every block also has an Anchor ID in its settings for in-page links.'],
          ['Guestplan widget', 'If you take bookings with Guestplan: paste your access key in the block. Guestplan shows its own floating booking button and form on the page (on a computer it may open the form by itself). The heading is optional and shows where the block sits. In the page builder the widget runs in a frame on the block.'],
          ['Pages',            'On the Page builder: your pages (a page can sit inside another) and, in a group of their own, your modal overlays. The link selector lists them plus block anchors.'],
          ['SEO',              'Meta title, description and social-preview image (Open Graph).'],
          ['Analytics',        'Google Analytics 4 and Meta (Facebook) Pixel IDs. They run on your live site and custom domain once published, never on staging, so your own checks there are not counted as visits.'],
          ['Emergency banner', 'A strip at the top of every page of your website (every location too): your words, how urgent it is (Info, Warn or Alert) and an optional link. It shows on the live site and staging as soon as you save, with no publish, and goes as soon as you switch it off.'],
        ]}
      />

      <H3>Heading block</H3>
      <P>
        Add a <strong>Heading</strong> block (Content) for a section title on its own: type straight onto
        the page or in the panel. While the block is selected you can also fill in a small line above (for
        example OUR MENU) and a line below. In the panel choose the heading level (H1 to H4: use one H1 per
        page, usually its main title, so search engines read the page outline correctly), the size
        (Automatic follows the level; large sizes shrink to fit on phones), alignment, font (the theme's
        heading, body or accent font, or any font from the list), weight, italic, capitals, a decoration (a short
        bar underneath, or lines either side), colours from your theme and the space above and below. Its
        background is in the Design tab, like every block&apos;s; Spacing there, when set, replaces the
        heading&apos;s own. An empty Heading block shows nothing on the live site.
      </P>

      <H3>CTA strip</H3>
      <P>
        A <strong>CTA strip</strong> (Content) is a coloured band that asks guests to do one thing: book,
        order, sign up. Type the heading, a line of text and the buttons straight onto the page, or in the
        panel, where you can add up to three buttons, choose where each goes and whether it is a primary
        or secondary button, and choose the alignment. The band&apos;s colours are in the Design tab: a
        new strip uses the Brand scheme; pick Dark, Accent, a light background colour or a picture
        there. Under <strong>Icon or picture</strong> you can add one of 20 icons (chillies, herbs,
        spices, chopsticks, flowers and more), drawn in a colour that suits the band, above the heading or
        on both sides of it, in three sizes; or upload your own icon, which shows in its own colours; or
        put a picture beside the text, on the left or the right (on a phone it goes above or below the
        text), with a short description for screen readers and search engines. You can also drop a picture
        file from your computer onto the strip. The heading, the text and the buttons each take a font of their own: the theme&apos;s
        heading, body or accent font, or any font from the list, with a size, weight, italic and capitals where
        they apply. A strip with no heading, text or button shows nothing on the live site.
      </P>

      <H3>Words and a button on gallery pictures</H3>
      <P>
        Each picture in a <strong>Gallery</strong> block can have a few words along its bottom and a round
        button with an icon that takes guests somewhere: book a table, order, see the menu, call you, find
        you, a page of your site or another website. In the Gallery&apos;s panel, under{' '}
        <strong>Words and buttons on the pictures</strong>, tap a picture to open its settings:
      </P>
      <DataTable
        head={['Setting', 'What it does']}
        rows={[
          ['Words', 'Up to 140 characters along the picture\'s bottom, such as Our Pad Thai, made to order.'],
          ['Button goes to', 'Where the button takes guests: a page, a pop-up, a section of a page, a phone number, an email or a web address. Leave it empty for no button.'],
          ['Button icon', 'One of 12 icons: an arrow, a calendar, a bag, a menu, a phone, a pin, information, a gift, a star, play, open and more.'],
          ['What the button says to screen readers', 'What people who can\'t see the icon hear. Blank, the icon says it (the calendar says Book a table); say where it goes when that is more useful.'],
        ]}
      />
      <P>
        Above the pictures, <strong>Band behind the words</strong> sets the look for the whole gallery:{' '}
        <strong>Fade to dark</strong> (the picture darkens towards the bottom), a dark band, a light band or
        your brand colour, and{' '}
        <strong>Size of the words</strong> sets Small, Medium or Large. A tap on the words or the picture
        still opens it full size when the lightbox is on; only the button goes to its link. The button is a
        finger wide on phones too, and the words wrap when the picture is narrow. A picture you take out of
        the gallery loses its words and button; <strong>Take the words and button off this picture</strong>{' '}
        asks first. <strong>Show each picture&apos;s alt text</strong> (Display)
        puts the alt text along the bottom of the pictures that have no words of their own. The pre-publish
        check names a button whose link goes nowhere, such as a section no page has.
      </P>

      <H3>Hero block fonts</H3>
      <P>
        At the end of the hero&apos;s Content tab are four font sections:
      </P>
      <DataTable
        head={['Part', 'What you can set']}
        rows={[
          ['Heading font', 'The font (the theme\'s heading font unless you pick another), the size (Small, Medium, Large or Huge, each shrinking to fit on phones), the weight (the theme\'s heading weight unless you pick one), italic and capitals.'],
          ['Accent words', 'The words you put in <em> in the heading. They use your theme\'s accent font unless you pick another. A handwriting font stands them upright; any other font leans them.'],
          ['Text font', 'The small line above the heading and the line below it, with the size of the line below and whether it is in italics.'],
          ['Button font', 'The font of the hero\'s buttons, and capitals.'],
        ]}
      />
      <P>
        A hero you made before uses your theme&apos;s heading weight now, so its heading may look bolder
        than it did. Set the weight to Regular (400) to keep the old look. On the Thai cafe template the
        hero&apos;s heading was always Fraunces at Regular on your live site, whatever you chose; it now
        follows these settings there too, and a new Thai cafe site starts its hero at Regular. Scrolling
        text you added before takes the accent font as well.
      </P>

      <H3>The accent font</H3>
      <P>
        Your theme has three fonts on the <strong>Brand &amp; theme</strong> page: heading, body and
        <strong> Accent font</strong>. The accent font is for the few words you want to stand out, such
        as the hero&apos;s accent words, the column titles of the dish list, the line under the menu
        block&apos;s heading, the order options&apos; accent line, the stamp on the story block and the
        scrolling text. It is Caveat unless you choose another. The Heading block, the CTA strip, the
        hero and the scrolling text offer <strong>Accent</strong> beside the theme&apos;s heading and body
        fonts when you choose a font, so you can use it there too. A handwriting font stands upright; any other accent
        font is drawn in italics where the words were written in italics.
      </P>
      <P>
        The <strong>Reservations widget</strong> block offers the same three theme fonts for its text, its
        calendar and its time buttons, beside <strong>Widget default</strong> and the fonts on the list.
        Words in italics use the font&apos;s own italic letters, on your live site and in the builder, rather
        than a slanted copy of the upright letters (Caveat, Space Grotesk and Manrope have no italics, so
        theirs are slanted). On the Thai cafe template, block headings use your theme&apos;s heading font, or
        the font a block picks for its own heading: they were always Fraunces before.
      </P>

      <H3>Columns block</H3>
      <P>
        Add a <strong>Columns</strong> block (Layout) to put blocks side by side, up to four columns. Use
        the + inside a column to add blocks to it, or drag a block in. In the block&apos;s settings,{' '}
        <strong>Widths</strong> sets how the row is shared: equal, or for two columns 1/3 and 2/3, 2/3 and
        1/3, 1/4 and 3/4 or 3/4 and 1/4, and for three columns a wide middle, left or right column.
      </P>
      <P>
        <strong>Stack on</strong> decides when the columns go one under the other: on phones (the block 700
        px wide or less), on phones and tablets (900 px or less), or never. It follows the block&apos;s own
        width, so columns in a narrow pop-up stack too. Tap the phone button at the top of the page builder
        to see it: the desktop view keeps the columns side by side, even when the settings panel leaves
        little room. A pop-up is at most 720 px wide, so in a pop-up <em>Phones and tablets</em> always
        stacks. <strong>Order when stacked</strong> lists the columns in the order they stack: drag one by
        its handle to put it first (a picture on the right that should come first on phones, say).{' '}
        <strong>Same as side by side</strong> puts them back in the row&apos;s order. Duplicating the block
        keeps its order. A block inside a column takes the column&apos;s width, so its settings have no
        Container width, except FAQ, Allergens, PDF menus, Loyalty, AI chat, Contact, Opening hours and
        Guestplan, which keep their own narrower width unless you pick Full bleed.
      </P>

      <H3>Tabs block</H3>
      <P>
        Add a <strong>Tabs</strong> block (Layout) to put other blocks behind tabs, for example Lunch,
        Dinner and Drinks menus. On the page, tap a tab to open it and use the + inside it to add blocks
        to that tab. To move a block into another tab, drag it onto that tab's name. In the panel you can
        rename tabs, drag them into a new order, add more (up to 10) and remove one (with a confirm, which
        also removes its blocks). Choose the tab style (underline, pills or boxed), alignment, the colour
        of the open tab, and how phones show it: the tab strip (scrolls sideways) or
        drop-down sections. Give a tab a <strong>link anchor</strong> (e.g. <Mono>dinner</Mono>) and a
        link to <Mono>#dinner</Mono> opens that tab; a link to any anchor inside a tab opens it too.
        Columns and Tabs can't be put inside a tab or a column.
      </P>

      <H3>Menu block without pictures</H3>
      <P>
        The <strong>Menu (inline)</strong> block shows the dish photos and the small section pictures
        you set on the Menus page. To show a menu in words only, select the block and, under Display,
        switch off <strong>Show dish photos</strong> and <strong>Show section pictures</strong> (either
        one on its own works too). It only changes that block: the same menu elsewhere on the site,
        online ordering, the kiosks and the printed menu keep their pictures.
      </P>

      <H3>Live blocks in the page builder</H3>
      <P>
        Some blocks show things that change by themselves: the <strong>Online ordering</strong> block
        (your live menu, prices and sold out), the <strong>Loyalty card</strong>, the{' '}
        <strong>AI chat</strong>, the <strong>Guestplan widget</strong> and a{' '}
        <strong>Reviews band</strong> set to show reviews from your reviews list. In the page builder
        these aren&apos;t drawn as a copy: your site draws them, in a frame on the page, exactly as guests
        see them (with your draft site, as staging shows it). A setting you change in the block&apos;s
        panel shows in the frame a moment later, before you save.
      </P>
      <P>
        Tap the block once to select it, as with any block. Then you can use it in the frame: open a
        dish, switch tabs, scroll. What you do there is real: an order placed there is a real order,
        signing in or joining on the loyalty card emails a real code, and a chat answers from your live
        data and counts towards Pepper&apos;s allowance. <strong>Reload</strong> under the selected block
        loads it again (for example after changing the menu in another tab). In the Mobile preview the
        frame is phone-wide, so these blocks show your site&apos;s own phone layout. Links in the frame
        open in a new tab.
      </P>
      <P>
        The Loyalty card has <strong>Signed out</strong> and <strong>Signed in (sample)</strong> above
        it: Signed in shows the card of a sample member, Sam Sample, with your programme&apos;s stamp
        cards and rewards (and, while gift vouchers are on and the block shows them, a sample gift
        voucher on its Vouchers tab), and nothing done on it is saved. Guestplan&apos;s button sits in
        the corner of its frame, as it sits in the corner of your pages. When the AI chat has a booking
        (or a change or cancellation) ready to confirm, its card opens as a window over the frame, as it
        opens over the whole page on your site (the whole screen on a phone): the guest presses Confirm
        (or Change booking, Cancel booking), No (No, thanks, or No, keep my booking on a
        cancellation) or Back to chat. For half a second after it opens the window takes no
        Confirm or No, so a quick double tap can&apos;t confirm by accident. Once the guest has
        answered one card, another card still waiting stays in the chat until the next answer.
        When the chat on your website is
        switched off, the AI chat block says it is hidden instead. A block can only be shown this way
        once the website has its address (Website, Domain).
      </P>

      <H3>Photos from your computer</H3>
      <P>
        Drag a photo from your computer onto the page: dropped on an <strong>Image</strong>,{' '}
        <strong>Hero</strong> or <strong>Story</strong> block it becomes that block&apos;s picture;
        dropped on any other block, a new Image block with it goes after that block. Every picture
        field in the block settings (and on the Website pages) takes a dropped photo too. They go
        into Media like an upload. Blocks move by the grip handle on their left edge: it shows when
        you point at a block, on the selected block, and always on a touch screen. A block inside a
        column or a tab has its handle inside its own top corner, in your theme colour, so it can&apos;t
        be taken for the column&apos;s.
      </P>

      <H3>Adding, copying and linking blocks</H3>
      <P>
        Tap <strong>+</strong> between blocks (or <strong>Add block after</strong> on the selected
        block&apos;s toolbar) and type to search: the best match comes first and{' '}
        <strong>Enter</strong> adds it. Inside a column or a tab, Columns and Tabs aren&apos;t offered.
        <strong> Duplicate</strong> puts a copy after the block and selects the copy, so you can change it
        straight away; the copy has no anchor of its own (two blocks can&apos;t share one).
      </P>
      <P>
        A button or link can go to a block on a page by its anchor (the block&apos;s{' '}
        <strong>Anchor ID</strong>, under <em>Link to this block</em> in its settings&apos;{' '}
        <strong>Advanced</strong> tab). If no block on that
        page has the anchor, the link picker warns you under the link, since the link would go nowhere,
        and says which block to add when the anchor is one of the built-in ones below. Reservations widget,
        Opening hours, Find us and Contact have an anchor of their own (<Mono>#reservations</Mono>,{' '}
        <Mono>#hours</Mono>, <Mono>#find-us</Mono>, <Mono>#contact</Mono>) unless you set another.
      </P>
      <P>
        <strong>Add block before</strong> (under <strong>More</strong>, the three dots on the toolbar) puts
        the new block just above the selected one, in the same column or tab when it is in one.
      </P>
      <P>
        Under <em>Custom URL</em> you can type a web address (<Mono>example.com/menu</Mono> gets{' '}
        <Mono>https://</Mono> added), a page (<Mono>/menu</Mono>), an anchor (<Mono>#menu</Mono>), or{' '}
        <Mono>mailto:</Mono> or <Mono>tel:</Mono> followed by an email address or phone number (spaces in
        the number are fine). Anything else, such as an address that starts <Mono>javascript:</Mono> or{' '}
        <Mono>data:</Mono>, is refused and the picker says why. Your site never draws such a link: a button
        that still has one goes nowhere, and the picker shows it in red so you can pick another. The same
        goes for the social links in Website settings and the banner&apos;s link, which can&apos;t be saved
        with such an address. A social link can be typed without <Mono>https://</Mono>, as{' '}
        <Mono>instagram.com/yourname</Mono>; it is saved with it.
      </P>

      <H3>Moving blocks and keyboard keys</H3>
      <P>
        The selected block&apos;s toolbar moves it. <strong>Move up</strong> and <strong>Move down</strong>{' '}
        go one step at a time, into and out of Columns blocks: down from above a Columns block goes into
        its first column, down from the end of a column goes into the next column, and from the last
        column out below the Columns block (up does the same the other way). A Tabs block is stepped
        over; use Move to for a tab. <strong>More</strong> (the three dots) holds the rest, in words.{' '}
        <strong>Move to</strong> lists the top and the end of the page and every column and tab on it, as{' '}
        <em>Columns › Column 1</em> or <em>Tabs › Lunch tab</em> (the one the block is in says{' '}
        <em>here now</em>, a locked one says <em>locked</em>): tap one to put the block at its end.
        Columns and Tabs blocks can only go to the top or the end of the page.{' '}
        <strong>Select the Columns or Tabs block around it</strong> (on a block in a column or a tab)
        selects that block. The toolbar sits at the block&apos;s right edge, or its left when there
        isn&apos;t room (a narrow column, the phone preview).
      </P>
      <P>
        With a keyboard, while a block is selected and you aren&apos;t typing in it:
      </P>
      <DataTable
        head={['Key', 'What it does']}
        rows={[
          ['Delete or Backspace', 'Deletes the block (Undo brings it back). Not while a setting in the block\'s settings has the focus.'],
          ['Ctrl+D (Cmd+D on a Mac)', 'Duplicates the block and selects the copy.'],
          ['Alt+Up, Alt+Down', 'Move up and Move down, as on the toolbar.'],
          ['Escape', 'Closes the block\'s settings; again, lets the block go.'],
          ['Space on a drag handle', 'Picks the block up: the arrow keys move it, Space puts it down, Escape puts it back.'],
        ]}
      />

      <H3>Editing the hero on the page</H3>
      <P>
        Tap the hero&apos;s words to change them where they are: the line above the heading (it shows
        while the hero is selected, to add one), the heading, the line under it, and the buttons&apos;
        words. In the heading, select words and press Ctrl+I (Cmd+I) to put them in the accent style
        (your Accent font and colour); press it again to take them out. Without a keyboard, select the
        words and tap <strong>Accent words</strong>, which shows above the heading while you type in it.
        Enter does nothing in the heading:
        it stays one line, as on the site. The buttons&apos; links and styles are in the hero&apos;s
        Content tab.
      </P>

      <H3>The Design tab: colours, background, spacing and devices</H3>
      <P>
        A block&apos;s settings have three tabs. <strong>Content</strong> is the block&apos;s own words,
        pictures and choices; a button at its foot opens the Design tab. <strong>Design</strong> is how
        it looks, the same for every block: its width, and the four parts below. Colours, Background and
        Spacing start at <strong>Theme</strong> (the block as it is drawn without them) and Show on at both
        devices. A part you change shows a dot and a <strong>Reset</strong>, and the Design tab&apos;s name
        shows a dot while any part is changed. <strong>Advanced</strong> holds the block&apos;s name,
        Hide on the site, the anchor for links, a CSS class name and, for owners and admins, Lock.
      </P>
      <DataTable
        head={['Part', 'What it does']}
        rows={[
          ['Colours', 'A scheme for the block: Light (your page colours), Dark (a dark band with light words), Brand (your primary colour) or Accent. The words, links and buttons change with it so they read, and blocks inside a Columns or Tabs block follow it. Theme leaves the block as it is; Light paints your page colours behind it, which shows on a block inside a coloured one or over a page background picture.'],
          ['Background', 'Theme, a colour from your theme (or your own), a gradient between two colours, or a picture. For a picture, tap the part that must always stay in view (its focal point) and choose a shade over it, with its strength, so the words read. If the words would be hard to read on a colour or gradient, a note under it says so.'],
          ['Spacing', 'The space above and below the block, in the Boxed inset steps from Brand & theme (0 to 5, each button shows its size; changing a step there changes every block that uses it). Tap Phones to give phones their own values; Same uses the desktop values. Theme is the block\'s own space, which for some bands is more than step 5.'],
          ['Show on', 'Desktop, phones or both. Phones are screens 700 px wide or less. A block hidden on one is drawn faded in that preview, with a note, so you can still select it.'],
          ['Colours of parts', 'The colour of the block\'s headings, text, links, buttons, button words and cards (the boxes inside it, such as menu items and reviews). Theme follows the scheme, or Brand & theme. Each one you set has its own Reset. If headings, text, links or button words would be hard to read, a note says so, with how hard (aim for 4.5 to 1 or more).'],
          ['Type', 'The headings\' font, size, weight and letters (as typed or in capitals), and the words\' font and size. The hero, Heading, CTA strip and Scrolling text blocks have their fonts in their Content tab instead.'],
          ['Box', 'Largest width (no limit, 720, 960 or 1200 px: the whole block, background too, centred on the page; Container width above is for what is inside it), minimum height (Short, Medium, Tall or Full screen; its content sits in the middle), corners, shadow, and a border with its colour.'],
        ]}
      />
      <P>
        The hero&apos;s background is its Design tab too: <strong>Open the Design tab</strong> in its
        Content tab goes there, and a new hero starts with your brand gradient. Dropping a picture file on a
        hero makes it the hero&apos;s background. On a picture or gradient with no scheme the hero and the
        CTA strip write in white, as before; with a scheme they take its colours. The Columns and Tabs
        blocks, the reviews band, the order options and the scrolling text have no background setting of
        their own any more: their old choices were moved into the Design tab for you.
      </P>

      <H3>The outline, names, hiding and locking blocks</H3>
      <P>
        <strong>Outline</strong> at the top of the page builder lists the page&apos;s blocks, with the
        blocks inside each column and tab under it. Tap a row to select its block (the page scrolls to
        it); drag a row by its handle to move the block, into or out of a column or a tab too. It sits
        above the block&apos;s settings on the right, and the builder remembers whether it is open.
      </P>
      <P>
        Give a block a <strong>Name</strong> in its Advanced tab (&quot;Lunch offer&quot;, &quot;Legal
        words&quot;): the outline, the block&apos;s toolbar and the check before publishing show it. Only
        you see it; your site doesn&apos;t.
      </P>
      <P>
        <strong>Hide on the site</strong> (Advanced, or the eye in the outline) keeps a block on the page
        here, faded with <em>Hidden: not on the site</em>, while visitors don&apos;t see it, so you can get
        it ready or keep it for later. It is different from Show on in the Design tab, which hides a block
        on phones or on desktops only. The header and footer have their own switches.
      </P>
      <P>
        <strong>Lock</strong> (Advanced, or the padlock in the outline) is for owners and admins. A locked
        block, and everything inside it, can&apos;t be changed, deleted, hidden or moved out of a column
        by anyone until an owner or an admin unlocks it; it shows <em>Locked</em> on the page, its
        settings show but are greyed, and its Delete is dimmed (a tap says why). Moving it up or down the
        page still works, but not into a block that is hidden or shown on one device only. Others see a
        padlock and a note that only an owner or an admin can change it, and the website refuses their
        saves that would change it, whatever they use: Undo past a lock someone else set, and a roll back
        from the publish window&apos;s History that would change a locked block or take a lock away, are
        refused too. A copy of a locked block isn&apos;t locked.
      </P>
      <P>
        Under <strong>CSS class name</strong> (Advanced) you can give a block up to three class names for
        a style your web designer adds to the site, such as <Mono>summer-offer</Mono>. Names start with a
        letter and use letters, numbers, - and _; names starting with <Mono>blk-</Mono> are the
        site&apos;s own and are left out. When what is saved differs from what you typed, it says so
        under the box.
      </P>

      <H3>Undo, saving and leaving</H3>
      <P>
        The <strong>Undo</strong> and <strong>Redo</strong> arrows at the top of the page builder step back
        and forward through your changes since you opened the page: blocks added, moved, deleted or changed,
        the header and footer switches, and a template. Ctrl+Z and Ctrl+Shift+Z (Cmd on a Mac) do the same,
        except while the cursor is in a box or in text on the page, where they undo your typing there.
        Typing in one box counts as one change until you pause; each separate choice (a size, then a
        weight) is a change of its own, however quickly you make them. After you delete a block, <strong>Undo</strong> also
        shows at the bottom of the screen for a few seconds. <strong>Back to saved</strong> goes back to
        your last save, and Undo brings your changes back.
      </P>
      <P>
        Nothing is saved until you tap <strong>Save</strong>, and that includes a template: picking one
        shows it on the page straight away (on the home page with its look too), Save keeps it and Undo takes
        it back. A template&apos;s colours and fonts are laid over your theme when you save, so a change you
        made in Brand &amp; theme in the meantime is kept where the template has no setting of its own.
        Saving keeps the block you were working on selected, with its settings open. If the page was saved
        somewhere else while you have changes here (in another tab, or by someone else), the builder says so
        when it next reads the page (after a save, or when you come back to the tab):{' '}
        <strong>Load the saved page</strong> (Undo brings yours back) or <strong>Keep my changes</strong>{' '}
        (your next Save replaces the other version).
      </P>
      <P>
        With changes not saved (in the builder, a page&apos;s details, or the new page form), going to
        another page or section, another location, Website settings or the Reservations widget asks first:{' '}
        <strong>Keep editing</strong> or <strong>Leave without saving</strong>. Closing or reloading the
        browser tab asks too. In the page builder, so do the app&apos;s own menu and the search. For a
        page&apos;s details and the new page form those two don&apos;t ask, and the browser&apos;s Back
        button never does, so save first. <strong>Publish</strong> puts what is saved live: with changes not saved, it says so.
      </P>

      <H3>What shows on your live site</H3>
      <P>
        The live site shows what the builder shows. A block with nothing to show yet, such as Find us
        with no address or map, Contact with no phone, email or social link, Opening hours with no
        hours, or a Reviews band with no approved reviews, shows nothing on your site; in the builder
        it says <em>Not shown on your site until then</em>. On a site with several locations the home
        page has no single location&apos;s hours, so an Opening hours block there stays hidden: put it on
        each location&apos;s page. The <strong>Menu (inline)</strong> block shows prices in the
        location&apos;s own currency, &quot;from&quot; the cheapest price when a dish&apos;s options set its
        price, and each option&apos;s price as online ordering does (an included option shows no price,
        an extra a &quot;+&quot;). A hero with no picture has your theme&apos;s colour gradient.
      </P>

      <H3>Full screen editing</H3>
      <P>
        The <strong>Full screen</strong> button at the top of the page builder hides the app menu and the
        website menu so you only see the page and the block settings. Each scrolls on its own. Tap{' '}
        <strong>Exit full screen</strong> to get the menus back. The builder remembers your choice.
      </P>

      <H3>Publishing your site</H3>
      <P>
        Every change you make in the website builder shows on your <strong>staging</strong> address straight
        away. Guests only see it once you publish. The <strong>Publish</strong> button sits at the top of the
        website menu, above Home. Underneath it says whether your live site matches staging:{' '}
        <em>Live matches staging · published 3 days ago</em>, or <em>4 parts of your site not live yet · last published
        yesterday</em> with the number on the Publish button too (or <em>Not published yet</em>). It updates
        by itself after each save. The number counts the parts of your site that differ from the live
        site (each page, pop-up, location or setting once), not edits: saving a page that is already
        counted again leaves the number as it was. A new page still marked Draft isn&apos;t counted; a live
        page you switch to Draft is (it comes off the live site when you publish). The publish window lists what would change: Home page, Brand &amp; theme (also changes made on the Brand &amp; theme page),
        each page or pop-up (new, changed, removed or hidden), each location&apos;s page and details. A page
        put inside another page, or taken out of one, reads <em>moved to</em> and its new address (<em>Page
        &quot;Lunch&quot; moved to /p/menus/lunch</em>). A new order of pages is one line, <em>Page order</em>{' '}
        (for a location, <em>Soho: page order</em>). A published page whose address changed because the
        unpublished page it sits inside was moved or got a new slug reads <em>now at</em> and its new address,
        so that change isn&apos;t missed. Gallery
        photos, PDF menus, allergens, opening hours from your schedule and menus built on the Menus page
        aren&apos;t part of publishing: they show on the live site as soon as you save them.
        Nor is the <strong>emergency banner</strong>: it shows on staging and on the live site the moment you
        save it, and goes the moment you switch it off. It is never counted as waiting to publish, and a
        roll back from History leaves it as it is.
        The <strong>Staging</strong> button next to it opens the staging window: your staging address to copy,{' '}
        <strong>Open staging</strong> to check your edits in a new tab before publishing, and the staging
        password (see Staging password below). Staging gets its address once your site has one under Domain.
      </P>
      <P>
        Tap Publish to open the publish window. It has five tabs. <strong>Publish</strong> is the summary:{' '}
        <em>You have 4 changes to publish</em> with <strong>See changes</strong>, what the check found
        (<em>Check: 1 problem to fix, 2 warnings to look at</em>) with <strong>See check</strong>, then{' '}
        <strong>Publish now</strong>, or a time and <strong>Schedule</strong> to publish later (or cancel one
        already scheduled). <strong>Changes</strong> lists what would change, and <strong>Check</strong> the
        check before publishing (both below); each tab shows its count. The Publish tab also says when the live site was last published, by whom and how: <em>Last published
        6 Dec 2026, 14:05 · Published now by Sam</em>, <em>Scheduled by Sam</em> for a scheduled publish,{' '}
        <em>Pepper, for Sam</em> when Pepper published it for Sam, or <em>Put live now by Sam</em> for an
        earlier version put back live. When staging already matches the live site, Publish now says{' '}
        <em>Nothing new</em> and adds nothing to History. <strong>History</strong> lists the last 10
        publishes and rolls back to any of them (see Publish history and rolling back below).{' '}
        <strong>Preview links</strong> makes links to show someone a version of the site without
        publishing it (see Preview links to share below). Your address,
        custom domain and the <strong>Site is live</strong> switch are under <strong>Domain</strong>; while
        the site is switched off, the publish window reminds you that visitors see a 404 page.
      </P>
      <P>
        Each changed page in the Changes tab (the home page, a page or pop-up, a location&apos;s page) has{' '}
        <strong>Show changes</strong>: the blocks on that page that publishing would add, remove, change or
        move, by name, for example <em>Hero changed</em>, <em>&quot;Summer offer&quot; (Image) added</em>,{' '}
        <em>Opening hours moved up</em> or <em>FAQ moved into Columns</em>. Which setting changed inside a
        block isn&apos;t shown. When no block changed, it says the change is in the page&apos;s other
        settings (its title, address, search details, header and footer). <strong>View live</strong> opens
        the page on your live site and <strong>View staging</strong> opens it on staging, straight in even
        while staging has a password. A page that isn&apos;t live yet says <em>Not on the live site
        yet</em>; one you deleted says <em>Deleted on staging</em>.
      </P>
      <P>
        To throw away edits you haven&apos;t published, open History and tap <strong>Copy to staging</strong> on
        the version marked <em>Live</em>: staging&apos;s pages, pop-ups and design go back to what your live site
        shows now. What a roll back keeps (see Publish history below) stays as staging has it, so a brand or
        theme change you haven&apos;t published stays waiting unless you also tick <strong>Bring back the brand
        and theme too</strong>. The Publish and Staging buttons, and their windows, are there only for
        people with Manage on Website.
      </P>

      <H3>The check before publishing</H3>
      <P>
        Each time you open the publish window, it checks what is about to go live. The Publish tab says
        how many problems and warnings it found, and the <strong>Check</strong> tab lists them, each with <strong>Go to block</strong> (the page builder opens on that page with the block
        selected and its settings open) or <strong>Go to page</strong>.{' '}
        <strong>Check again</strong> runs it again after you fix something in another tab.
      </P>
      <DataTable
        head={['Kind', 'What it finds']}
        rows={[
          ['Problems to fix (red)', 'Links that go nowhere: to a page, pop-up or location that isn\'t on the published site, or to an anchor (#menu) that no block on that page has. Pages and pop-ups whose title or address look like a test (test, dummy, temp, untitled, lorem ipsum).'],
          ['Things to look at (amber)', 'Blocks that will show nothing (Opening hours with no hours, Find us with no address or map, a Gallery or Image with no picture, a menu that no longer exists...), pictures with no alt text, pages with no description for search engines, two blocks on a page asking for the same anchor, colours that are hard to read, and a name placeholder typed wrong ({brnad} for {brand}) in the footer\'s copyright line or on a legal page, which guests would see as typed. Links to a page\'s old address (the page moved: the old address forwards, but change the link), in blocks and in the header\'s and footer\'s menus. A published page inside a page that isn\'t published: the page it sits inside shows Page not found while this one is live.'],
        ]}
      />
      <P>
        A link to an old address in the header or footer is listed under <strong>Header</strong> or{' '}
        <strong>Footer</strong>, and Go to opens that part of Website. For a published page inside an
        unpublished one, publish the page it sits inside too, or move the page out of it (see Pages inside
        pages below).
      </P>
      <P>
        While there are problems to fix, <strong>Publish now</strong> and <strong>Schedule</strong> wait,
        and the Publish tab says so with <strong>Go to Check</strong>, until you fix them or tick{' '}
        <strong>Publish anyway: I know about these problems</strong> in the Check tab. Things to look at
        never stop a publish. Hidden blocks aren&apos;t checked, since your site doesn&apos;t show them. A
        publish you schedule is checked when you schedule it, not again when it goes live. If the check
        itself can&apos;t run, the window says so and publishing still works. Asking Pepper to publish
        lists the problems on its card, and confirming the card publishes anyway.
      </P>

      <H3>Publish history and rolling back</H3>
      <P>
        Open the publish window and tap <strong>History</strong> to see the last 10 publishes, newest first.
        Each row says when it went live, who published it and how (published now, scheduled, Pepper for
        someone, or put back live from an earlier version, with that version&apos;s time), what it changed,
        and how many check problems it went out with when someone ticked Publish anyway. The version your
        live site shows now is marked <em>Live</em>. A publish that changes nothing adds no row. Older
        publishes drop off the list; the Live one is always kept. On a site published before History was
        added, the oldest row reads <em>Published before history was kept</em>: what it changed wasn&apos;t
        recorded.
      </P>
      <DataTable
        head={['Button', 'What it does']}
        rows={[
          ['Preview', 'Opens that version in a new tab, as guests would have seen it, without changing staging or the live site. It is a preview link of your own that lasts 1 hour, listed in Preview links as Preview from History while it runs.'],
          ['Share link', 'Opens Preview links with that version chosen, to make a link to send someone (see Preview links to share below).'],
          ['Copy to staging', 'Puts that version back into staging, to look at on your staging link, change and publish when you are ready. Nothing goes live until someone publishes. On the Live row it throws away the page and design edits you haven\'t published: staging goes back to what your live site shows now, apart from what a roll back keeps (below). A brand or theme change you haven\'t published stays unless you tick Bring back the brand and theme too.'],
          ['Put live now', 'Puts that version straight back on your live site, and into staging too: the quick undo of a publish that went wrong. It runs the check first, and asks Are you sure? before anything changes. Not on the Live row. If your live site already shows that version (published again since), it stays as it is and only staging takes the version.'],
        ]}
      />
      <P>
        Before either one, the window lists what happens: the staging changes since your last publish that
        will be lost, and what is <strong>kept as it is now</strong>. A change is listed only when the roll
        back writes over it: one where staging already has the version&apos;s words or setting, or one the
        roll back keeps, isn&apos;t. A draft of a page the version has is
        replaced too: the window names each draft with work of its own that the version&apos;s page replaces
        (words or details you changed since your last publish, or any, for a page your live site doesn&apos;t
        have), and that page is published again (on staging with Copy to staging, so it goes live at your next publish;
        on staging and your live site with Put live now). A page the version has that is on your live site and
        that you only hid since your last publish, its words as your live site or the version has them, is
        shown again: hiding it is one of the staging changes lost, listed as hidden. A draft that already
        matches the version and isn&apos;t on your live site isn&apos;t named,
        as staging and your live site already agree it is off. A page on your live site that you deleted
        since your last publish comes back when the version has it, and is listed as deleted; a page the
        version has that is on neither staging nor your live site comes back as the version had it. A roll back brings back the words,
        pages, pop-ups and design of that version. It keeps each location&apos;s address, map, phone,
        email and where its opening hours come from, the analytics IDs and the booking widget settings,
        your site address, custom domain, staging password, the Site is live switch, the emergency banner,
        and your names. Menus, gallery photos, PDF menus, allergens, opening hours, reviews and promotions
        are never part of a version, so they always stay as they are today.
      </P>
      <P>
        Your <strong>brand and theme</strong> (logo, colours, fonts, template, tagline and each
        location&apos;s own look) stay as they are too. When the version&apos;s brand differs from
        staging&apos;s (for Put live now, from staging&apos;s or your live site&apos;s), a tick{' '}
        <strong>Bring back the brand and theme too</strong> appears. Left unticked, Put live now keeps the
        brand your live site has and staging keeps its own. Ticked, the old
        brand comes back at once everywhere it is used, not only on the website: the till, order screens,
        voucher pages, emails, prints, loyalty and this office&apos;s colours. The window names every place
        before you confirm.
      </P>
      <P>
        Pages and pop-ups made since that version, or not published then, stay in staging as drafts
        (one that is on your live site comes off it, at your next publish after Copy to staging, or at once
        with Put live now; the window marks those). When the version has a page at the same address, the
        draft gets a new one ending in -2 and the window says so. The pages the app makes for you (Order online, Loyalty and Gift
        vouchers) are matched by kind, so you never end up with two of them. Other pages are matched as the
        same page: a privacy page deleted and made again since is a new page, so the version&apos;s privacy
        page comes back and the new one stays as a draft at a new address (the window lists it). A location
        deleted since is skipped; a location added since stays as
        it is. Pictures and PDFs that are no longer in your files are counted among what the roll back
        takes from the version, which Copy to staging puts into staging and Put live now puts into staging
        and live: they would show blank. A logo or picture it keeps as it is now, in staging or on your live
        site, isn&apos;t counted, so the count changes with the brand tick. A location&apos;s own logo, favicon
        and sharing picture count only while it uses its own look after the roll back. While a publish is
        scheduled the window says it would publish the rolled back staging
        too, with a tick to cancel it.
      </P>
      <P>
        Pages inside pages come back as the version had them: each of the version&apos;s pages goes back
        inside the page it sat in then, where that page is still there. A page kept as a draft stays inside
        the page it sits in now where it can. Sometimes the version&apos;s pages and the drafts can&apos;t fit
        together as they were: the page a draft sits inside is a modal or gone in that version, the draft would
        end up more than 3 levels deep, or two pages would sit inside each other. Then the draft moves to the
        top level instead (a page of the version only when there is no draft to move), and before you confirm
        the window lists each draft that moves, with its new address. A draft whose address changes because the
        roll back moves or renames the page it sits inside is listed with its new address too. Old addresses
        forward as after any move (see Old addresses still work below).
      </P>
      <P>
        A roll back is refused while the page builder or a page&apos;s details has changes not saved: save
        or discard them first. After it, the page you are on starts afresh, so Undo can&apos;t bring the old
        blocks back. A roll back that would change or remove a locked block, or lock or unlock one, on the
        pages it replaces needs an owner or an admin.
      </P>

      <H3>Staging password</H3>
      <P>
        Your staging site is hidden from search engines, but anyone who has its link can open it. To keep it
        private, tap the <strong>Staging</strong> button beside Publish, then <strong>Add a password</strong>,
        type one (at least 6 characters) and tap <strong>Save password</strong>. From then on, visitors to your
        staging address see a page asking for the password; once they enter it, their browser remembers it for 30
        days. Send the password to whoever needs to see the preview (your designer, the owner, a manager).
      </P>
      <P>
        You don&apos;t need to type it yourself: <strong>Open staging</strong> in the staging window and{' '}
        <strong>View staging</strong> in the publish window&apos;s Changes tab take you straight in (the Staging
        button shows a small lock while a password is set).
        <strong> Change password</strong> signs everyone out of staging, so they need the new one.{' '}
        <strong>Remove password</strong> (asks you to confirm) opens staging to anyone with the link again. Only
        owners and admins can set, change or remove it. Your live site never asks for a password.
      </P>
      <P>
        Preview links don&apos;t use the staging password: adding, changing or removing it leaves every
        preview link working. To stop one, stop it in Preview links.
      </P>

      <H3>Preview links to share</H3>
      <P>
        A preview link shows someone (the owner, a landlord, a designer, a franchisor) a version of your
        site before it goes live, without a password and without seeing your staging site. Open the publish
        window and tap <strong>Preview links</strong>. Under <strong>New preview link</strong>, choose what it
        shows: <strong>What Publish would put live now</strong> (a copy taken the moment you make the link:
        edits you make afterwards don&apos;t show on it) or <strong>A version from History</strong>. Choose how
        long it lasts, <strong>1 day</strong>, <strong>7 days</strong> (the usual) or <strong>30 days</strong>,
        add a label if you like (who it is for), and tap <strong>Make the link</strong>. History&apos;s{' '}
        <strong>Share link</strong> opens the same form with that version chosen.
      </P>
      <P>
        The link is shown <strong>once</strong>: tap <strong>Copy link</strong> and send it. It can&apos;t be shown
        again (only its last 4 characters are kept, to tell links apart), so if you lose it, make another.
        It opens on your site&apos;s preview address (<Mono>{'preview-{slug}.macaroonie.com'}</Mono>), never
        on your own domain. Whoever opens it can move around every page of that version. A band at the top
        says it is a preview, which version it is, and when the link ends.
      </P>
      <DataTable
        head={['On a preview', 'What it shows']}
        rows={[
          ['Pages, pop-ups, locations, design', 'As they are in that version.'],
          ['Menus, opening hours, prices, reviews, promotions, the emergency banner', 'As they are today, as on your live site.'],
          ['Online ordering, booking, loyalty, vouchers, the chat', 'The block shows switched off ("Not available in a preview"): nobody can order, book, buy or sign up from a preview.'],
          ['A link that has ended or been stopped', 'A page that says the preview link has ended. A day later the link is removed, and the page says the link has ended or isn\'t the whole link, with the same advice: ask whoever sent it for a new one.'],
        ]}
      />
      <P>
        The list shows each link&apos;s label, what it shows, who made it and when it ends, marked{' '}
        <em>Running</em>, <em>Stopped</em> or <em>Ended</em>. <strong>Stop link</strong> (asks you to confirm)
        ends a link at once for everyone who has it, and can&apos;t be undone. Ended and stopped links stay in the list for a day.
        Up to 50 links can run at once. Preview links, like History, need Manage on Website.
      </P>
      <InfoBox type="warn">
        Changing your site&apos;s address (Website, Domain) stops every preview link: they are on the old
        address. The Domain section says so before you save. Make new ones afterwards.
      </InfoBox>
      <P>
        A version shared on a link is kept while the link runs, even after it drops off History&apos;s 10,
        and goes a day after its last link ends. Once off History it can&apos;t be copied to staging, put live
        or shared on a new link: the link it is on is all that shows it.
      </P>

      <H3>Theme manager — how it works</H3>
      <P>
        The theme (colours and fonts on the <strong>Brand &amp; theme</strong> page, spacing
        on Website &gt; Look &amp; layout) controls the look &amp; feel of your site
        regardless of which template you chose. A theme change to Classic instantly
        applies the same way if you switch to Modern.
      </P>
      <P>You can fine-tune seven areas:</P>
      <DataTable
        head={['Group', 'Controls']}
        rows={[
          ['Colours',    '7 colours: Primary (brand/CTA), Accent (highlights), Background, Surface (alt-band background), Body text, Muted text, Borders.'],
          ['Typography', 'Heading, body and accent fonts (Google Fonts loaded for you), base size, heading scale, weights, line-height.'],
          ['Spacing',    'Container max width, section padding (desktop + mobile), grid gap, and the boxed-inset "Layout" card below (side padding on boxed/wide blocks — see next).'],
          ['Corners',    'Small / medium / large border-radius.'],
          ['Logo',       'Header logo height.'],
          ['Buttons',    'Radius, padding, font weight.'],
        ]}
      />
      <InfoBox type="tip">
        Start with colours + fonts. Everything else is fine-tuning. <strong>Reset to
        defaults</strong> is always available if you mess something up.
      </InfoBox>

      <H3>Colours on blocks and in the other builders</H3>
      <P>
        A block&apos;s colour (a heading, the footer, a promo, the basket, the reservations
        widget&apos;s buttons) offers the seven theme colours first. A theme colour follows the
        theme: change Primary on the Theme page and every block using Primary changes with it.
        The last swatch, the rainbow, is a <strong>custom colour</strong>: tap it for your
        device&apos;s colour picker, or type a code like #336699 in the box that appears. A
        custom colour stays as it is when the theme changes. Tap a theme swatch to go back to
        the theme.
      </P>
      <P>
        The menu screen designer, the kiosk designer, menu tag colours and the booking email
        editor&apos;s text colour show the same theme colours as swatches, then a custom colour.
        The kiosk designer also has a <strong>Website colours</strong> set to start from.
      </P>
      <P>
        Background colours can also be <strong>See-through</strong> (the checkered swatch first
        in the row): nothing is drawn, so what is behind shows. On a menu screen board: the
        board&apos;s background (the designer shows a checkerboard behind it), a box, a scrolling
        text&apos;s background and the order board&apos;s Ready and Preparing boxes. On a kiosk
        design: Cards, Buttons and Highlights (the page and the words always have a colour; the
        pop-up windows keep the page colour so they stay readable). Text colours have no
        See-through. A printed menu&apos;s colours are inks on the paper, so they don&apos;t have it either.
      </P>

      <H3>Make a theme from a picture</H3>
      <P>
        <strong>Make a theme</strong> builds a whole look (colours, fonts, corners and capitals)
        from a picture and a few words. It is on the Brand &amp; theme page (Theme ideas),
        in the kiosk designer (Brand), in the menu screen designer (Board &gt; Theme maker) and
        in the printed menu designer (Page setup &gt; Colours). You need Manage on that page.
      </P>
      <DataTable
        head={['Step', 'What to do']}
        rows={[
          ['1. A picture', 'Upload one, drop it on the box, pick one from Media, or tap Use my logo. A logo, a photo of the restaurant or the food, or anything with the look you want. Its main colours show under it, and three themes made straight from them (light, dark and bold) show at once.'],
          ['2. The look you want', 'Optional. Say it in your own words ("relaxed Italian, terracotta and olive"), or tap an example. "Make it warmer" works from what you have now.'],
          ['3. Make themes', 'Pepper makes three themes from the picture and the words (it takes a few seconds). Try again for three more; More like this on a theme for three close to it.'],
          ['4. Show on', 'See every theme on the website, a kiosk, a menu screen or a printed menu, so one theme can go everywhere.'],
          ['5. Use this', 'Fills in the page\'s colours and fonts. Nothing changes until you save, as usual: check it, then Save.'],
        ]}
      />
      <P>
        Every theme is checked before you see it: words are made dark or light enough to read on
        what they sit on, the website&apos;s buttons always carry white words, and a menu screen
        gets a deep background with light words, which reads from across the room. A printed menu
        keeps its cream paper and takes the theme&apos;s fonts and inks. The window also lists{' '}
        <strong>Themes you used</strong> (on this device), so the theme you gave the website can
        go on the kiosks and screens too.
      </P>
      <InfoBox type="tip">
        Without Pepper (switched off, or no AI key on the server) the window still makes the three
        themes from the picture&apos;s colours. Pepper&apos;s themes count towards your AI allowance
        like a chat; the picture isn&apos;t kept.
      </InfoBox>

      <H3>Boxed inset (margins) — customisable per step</H3>
      <P>
        The <strong>Layout</strong> card (Website &gt; Look &amp; layout, tenant-wide — applies to every
        venue's site) controls the side padding inside "boxed" and "wide" blocks. Padding is
        picked from 5 numbered <strong>steps</strong>, and you can now redefine what each
        step actually means: give it a plain pixel value (e.g. step 1 = 20px) or a
        percentage (e.g. step 3 = 5%) — mix units freely across the 5 steps.
      </P>
      <P>
        Below the step editor, two pickers set which step is the <strong>default</strong>
        (used everywhere) and which step applies only on narrow phones held upright (the{' '}
        <strong>mobile portrait override</strong> — tablets, phone landscape, and desktop
        always use the default). Any individual block can still override its own inset in
        the page builder's block inspector, picking one of the same 5 steps.
      </P>
      <P>
        Each step can also have its own <strong>mobile value</strong> — tick "Mobile" under
        any step card to give it a different px/% value on narrow phone portraits (≤600px)
        than on everything else, e.g. step 1 = 16px on desktop, 8px on mobile. This applies
        everywhere that step number is used — the site-wide default AND any individual
        block that's set its own inset to that step — so you don't need to separately tune
        mobile spacing per block.
      </P>
      <P>
        After clicking <strong>Save layout</strong>, publish the site again: the live site
        shows the last published version, so a new mobile value appears there only after the
        next publish. The mobile value applies on phones held upright; turn the phone sideways
        and the normal value is used.
      </P>
      <P>
        The two rows of step buttons below show what each step means on phones. The default
        step row shows a second line (for example &ldquo;8px mobile&rdquo;) when a step has a
        mobile value. The mobile portrait override row shows only the phone value, because it
        only applies on phones. If the override is set, it decides the phone padding for
        blocks that use the default, not the default step.
      </P>
      <InfoBox type="tip">
        A practical use: set step 1 to a fixed 20px for tight mobile margins, and set a
        different step to 5% so wide-screen margins scale with the page instead of staying
        a fixed width forever.
      </InfoBox>

      <H3>Give a location its own look</H3>
      <P>
        Every location&apos;s page starts on the group&apos;s brand (the logo, colours and fonts on the{' '}
        <strong>Brand &amp; theme</strong> page) and the website&apos;s layout. If you run more than one
        venue and want one location&apos;s page to look different (its own logo, colours, even its own
        name), open Website &gt; <strong>Look &amp; layout</strong> and tap{' '}
        <strong>Give a location its own look</strong>, then pick the venue. This copies today&apos;s
        look as a starting point (not the name: the location shows your brand name until you type one in
        its <strong>Site name</strong> box, and the line under the box says which name it uses) and adds
        the venue as its own pill: from then on, editing that pill
        only changes that location, and the group&apos;s brand only changes locations without their own
        look. A new venue can get its own look while it is set up (New venue &gt; Brand &amp; theme).
      </P>
      <P>
        To go back to the group&apos;s brand, open that venue&apos;s pill and tap{' '}
        <strong>Remove override</strong> (with an inline confirm). The pills only show once you have more
        than one venue.
      </P>
      <P>
        The page builder previews every page in the site&apos;s template and brand:
        the home page, extra pages and modals, and each location page. A location page, and
        any page belonging to that location, previews with its own look when the
        location has one. The small label next to "Page builder" shows the template in use.
      </P>

      <H3>Custom domain</H3>
      <P>
        You can point your own domain (e.g. <Mono>www.yourrestaurant.com</Mono>) at your
        Macaroonie site. Open <strong>Domain → How to connect your domain</strong>
        for the full walkthrough (including the exact DNS records to add at GoDaddy,
        Cloudflare, Namecheap, and the rest). The short version:
      </P>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>
          In <strong>Website → Domain</strong>, type the address guests will use, exactly:{' '}
          <Mono>www.yourrestaurant.com</Mono> and <Mono>yourrestaurant.com</Mono> are different.
          Save. You&apos;ll see <strong>DNS not verified</strong>.
        </li>
        <li>
          At your DNS provider (Cloudflare, GoDaddy, 123-reg etc.), add the record the guide
          shows: a <strong>CNAME</strong> to your Macaroonie address for <Mono>www.</Mono>, or an{' '}
          <strong>A record</strong> to the IP address it lists for the bare domain. On Cloudflare,
          set the record to <strong>DNS only</strong> (grey cloud).
        </li>
        <li>Wait a few minutes, then click <strong>Verify DNS</strong>.</li>
        <li>
          Once DNS is verified, our server switches the domain on by itself and gets its HTTPS
          certificate, usually within a minute or two. Until then the domain shows a plain{' '}
          <strong>404</strong> page: that is expected, not a fault in your DNS. Stay on the Domain
          section: it updates by itself and the link to your domain appears once it works.
        </li>
      </ol>
      <P>What the Domain section can say while it switches the domain on:</P>
      <DataTable
        head={['Message', 'What it means']}
        rows={[
          ['Switching … on', 'All good; it usually takes a minute or two.'],
          ['Waiting for …\'s DNS', 'Your domain doesn\'t point only at us yet. The message says where it points. Fix the record at your DNS provider; we check again every minute. A leftover IPv6 (AAAA) record that points elsewhere stops it too: delete it.'],
          ['Works on http:// only for now', 'The site is on, but the HTTPS certificate couldn\'t be issued yet. We try again by ourselves (the time is shown); pressing Verify DNS tries again sooner. Usual cause: Cloudflare\'s orange cloud (switch it to DNS only).'],
        ]}
      />
      <InfoBox type="info">
        Want both <Mono>yourrestaurant.com</Mono> and <Mono>www.yourrestaurant.com</Mono>? Enter one in
        the Domain section (that is the site&apos;s address) and point the other one at us too. It is
        switched on with the first and sends visitors to it, also if you add its DNS record later
        (within a minute of it pointing at us). Without that record, the other name doesn&apos;t work
        and browsers show it as not secure.
      </InfoBox>
      <InfoBox type="info">
        A browser that opened your domain before it was switched on can keep offering the old address
        from its history (an <Mono>http://</Mono> or <Mono>www.</Mono> one). Type the full{' '}
        <Mono>https://</Mono> address once, or try a private window, before deciding something is wrong.
      </InfoBox>
      <InfoBox type="warn">
        Typing a different domain clears the verified flag, and you&apos;ll need to verify again.
        Saving the Domain section without changing the domain keeps it verified.
      </InfoBox>
      <InfoBox type="warn">
        Changing the <strong>Subdomain</strong> (your site&apos;s address) stops every preview link, since
        they open on the old address: the section says so, with how many are running, before you save. An
        address can be at most 55 characters and can&apos;t start with <Mono>preview-</Mono> or{' '}
        <Mono>staging-</Mono>. A few names are kept for Macaroonie itself and can&apos;t be your address
        (type one and the field says <em>That subdomain is reserved</em>, and Save refuses it with the same
        words): the addresses of its own apps, such as <Mono>office</Mono>,{' '}
        <Mono>ops</Mono>, <Mono>pos</Mono>, <Mono>kiosk</Mono>, <Mono>screens</Mono> and{' '}
        <Mono>loyalty</Mono>, and the sign-in addresses <Mono>auth</Mono> and <Mono>login</Mono>.
      </InfoBox>

      <H3>Uploading images and PDFs</H3>
      <P>
        Any section with an image uses a standard upload button. Images are compressed
        on upload where sensible. Size limits:
      </P>
      <DataTable
        head={['File type', 'Max size', 'Formats']}
        rows={[
          ['Images (logo, favicon, hero, about, gallery, OG image)', '8 MB each', 'JPG, PNG, WebP, SVG, GIF, and ICO (for the favicon)'],
          ['PDF menus',    '25 MB each', 'PDF'],
          ['Allergen PDF', '25 MB',      'PDF'],
        ]}
      />

      <H3>Gallery — drag to reorder</H3>
      <P>
        The gallery section shows a grid of images. <strong>Drag any image</strong>
        by the grip handle (top-left) to reorder. Captions are edited inline — changes
        aren't saved until you click <strong>Save order &amp; captions</strong> at the
        bottom of the section.
      </P>
      <InfoBox type="tip">
        On touch devices, press-and-hold an image for a moment before dragging (so
        you don't trigger a page scroll by accident).
      </InfoBox>

      <H3>Menus (PDF viewer)</H3>
      <P>
        Upload a PDF (e.g. <em>Lunch Menu</em>) and Macaroonie embeds a nice inline
        viewer on your site at <Mono>{'{slug}.macaroonie.com/menu'}</Mono>. You can upload
        multiple PDFs — each appears as a tab button so guests can switch between them.
        A "Download PDF" link is always visible.
      </P>

      <H3>Allergen information</H3>
      <P>Two ways to tell guests about allergens:</P>
      <ul className="list-disc ml-5 space-y-1.5 text-sm text-muted-foreground mb-4">
        <li><strong>Upload PDF</strong> — simplest. Link to your existing allergen guide.</li>
        <li>
          <strong>Dish-by-dish table</strong> — add each dish and toggle which of the 14
          common UK/EU allergens it contains (gluten, dairy, egg, peanut, etc). Free-text
          notes per dish.
        </li>
      </ul>

      <H3>Opening hours</H3>
      <P>
        A 7-day grid with one or more <strong>sessions</strong> per day. A session is a
        continuous block (e.g. <em>Lunch 12:00–15:00</em>). Most restaurants will have two
        sessions per day — click <strong>Add session</strong> to add a second one.
        Tick <strong>Closed</strong> to mark a whole day (or a specific session) as closed.
      </P>

      <H3>Online ordering &amp; delivery</H3>
      <P>
        Both sections are lists. <strong>Add a row</strong>, paste the URL, click
        Save. The entries appear as buttons in their respective bands on your site.
        Delivery providers have a dropdown for a clean logo/label; Online ordering is free-text.
      </P>
      <InfoBox type="tip">
        These sections are hidden by default. Flip the "Show section on site" toggle at
        the top of each to make them visible.
      </InfoBox>

      <H3>Reservations widget</H3>
      <P>
        Guests book directly via an embeddable widget. <strong>Reservations widget</strong>
        in the sidebar (Brand &amp; web, after Page builder) lets you set the tenant-wide defaults
        that apply to every embed of the widget across all your venues.
      </P>
      <P>
        The flow visitors see: covers → date → time → details → confirmation.
        A month-view calendar with prev/next navigation, jump-to-date input, and
        closed days greyed out (hatched) so they can't waste clicks on the venue's
        day off.
      </P>
      <P>What you can customise on the Reservations widget page:</P>
      <ul className="list-disc ml-5 space-y-1.5 text-sm text-muted-foreground mb-4">
        <li>
          <strong>Header</strong> — show/hide the brand line at top, override the
          header text, override the "Book a table" sub-line. Left empty, the header shows the website
          name: your brand name, or a location&apos;s own name where it has its own look (the line under the
          box says which).
        </li>
        <li>
          <strong>Button</strong> — background and text colour (pick from your brand
          palette), corner radius.
        </li>
        <li>
          <strong>Borders + radii</strong> — border colour, card/chip corner radius.
        </li>
        <li>
          <strong>Typography</strong> — three independent font tracks: <em>Body</em>
          (header, button labels, form fields), <em>Calendar</em> (date numbers),
          <em>Time slots</em> (HH:MM buttons). Each has its own font picker and
          size slider — mix a script font for the calendar with a sans-serif for
          slots, etc.
        </li>
        <li>
          <strong>Calendar day colours</strong> — Open day vs Closed day, each with
          background, text, and border. Pick from the brand palette.
        </li>
        <li>
          <strong>Messages</strong> — "Larger party? Call us" copy override.
        </li>
        <li>
          <strong>Confirmation</strong>: the heading, the text under the booking summary and up to four
          buttons. The widget uses the text as you wrote it, on your own site and through the{' '}
          <em>Share &amp; embed</em> link. A Reservations widget block&apos;s own text travels in the
          widget&apos;s link, so only plain formatting stays: paragraphs, line breaks, bold, italic,
          underline, lists, headings and links. A button or link whose address your site can&apos;t use is
          left out, and a button&apos;s address the site can&apos;t use can&apos;t be saved.
        </li>
        <li>
          <strong>Debug</strong> — diagnostic overlay at top of widget showing live
          state. Leave off for normal customers; flip on to debug.
        </li>
      </ul>

      <P>Two ways to use it on a site:</P>
      <ul className="list-disc ml-5 space-y-1.5 text-sm text-muted-foreground mb-4">
        <li>
          <strong>On your Macaroonie site</strong> — add a <em>Reservations widget</em>
          block from the Page builder. Same controls as the tenant defaults but
          per-block, so a specific page can override fonts/colours without changing
          the tenant default. Set <em>Anchor ID</em> in the block to make it linkable
          with <Mono>&lt;a href="#book-now"&gt;</Mono> from anywhere.
        </li>
        <li>
          <strong>On any other site</strong> — the <em>Share &amp; embed</em> card on
          the Reservations widget page generates both a direct URL (for email links,
          QR codes, link-in-bio) and an iframe embed code (for embedding inline on
          third-party sites). Both bake your saved defaults into URL query params.
        </li>
      </ul>
      <InfoBox type="info">
        The widget posts a <Mono>macaroonie:booking-confirmed</Mono> message to the
        parent window when a booking succeeds — your dev can hook this for analytics,
        redirects, or thank-you popups. The hold TTL (configurable per venue in Rules,
        default 5 min) reserves the slot client-side; abandoning the form releases it.
      </InfoBox>

      <H3>Pages</H3>
      <P>
        Your pages are on the <strong>Page builder</strong> page, for what doesn&apos;t fit on Home:{' '}
        <em>Private dining</em>, <em>Careers</em>, <em>Events</em>, <em>Terms &amp; Conditions</em>. The
        builder&apos;s menu, on the left, has two groups: <strong>Pages</strong> and <strong>Modals</strong>{' '}
        (see Modals (pop-ups) below). Pages has <strong>New page</strong>, <strong>All pages</strong>,{' '}
        <strong>Home</strong>, then each of your pages by name. A page that sits inside another is listed
        under it, set in a little. A page with pages inside it has an arrow beside it that shows or hides
        them; the page you have open always shows. A page that isn&apos;t published says <em>Draft</em> under
        its name.
      </P>
      <P>
        Tap a page to open it. Its name is at the top, and under it its address, <em>Draft</em> when it
        isn&apos;t published, and the pages it sits inside (<em>Inside Menus &rsaquo; Lunch</em>). The block
        builder is below. <strong>Edit details</strong> opens the page&apos;s details:
      </P>
      <ul className="list-disc ml-5 space-y-1.5 text-sm text-muted-foreground mb-4">
        <li>The <strong>title</strong>.</li>
        <li>
          The <strong>URL slug</strong>, its part of the address. A page at the top level lives at{' '}
          <Mono>/p/{'{slug}'}</Mono>, a page inside another at <Mono>/p/menus/lunch</Mono>; the line under the
          box shows where it lives. A slug is used once on your site, modals included, even by pages inside
          different pages: two pages can&apos;t both be <Mono>lunch</Mono>.
        </li>
        <li><strong>Opens as</strong>: standalone page or modal overlay.</li>
        <li><strong>Inside</strong>: the page it sits inside, or the top level (see Pages inside pages below).</li>
        <li><strong>Published</strong>: untick it to keep a page as a draft, off your live site.</li>
        <li><strong>Search and sharing</strong> (see Search and sharing for each page below).</li>
      </ul>
      <P>
        <strong>Save details</strong> keeps them and <strong>Cancel</strong> puts them back. Details changed
        and not saved are kept while you close them, and the page says so. Then build the page:
      </P>
      <ul className="list-disc ml-5 space-y-1.5 text-sm text-muted-foreground mb-4">
        <li>The same <strong>block builder</strong> as the home page. Set Anchor ID on a block to deep-link a section.</li>
        <li>Every nav / button / footer link uses a <strong>link selector</strong>: this page (with or without an anchor), other pages, modals, or a custom URL. It lists your pages as the menu does, set in by how deep they sit.</li>
      </ul>
      <P>
        To make a page, tap <strong>New page</strong> in the menu or on All pages, give it a title and a URL
        slug, choose <strong>Inside</strong> if it goes inside another page, and tap{' '}
        <strong>Create &amp; build</strong>. It opens straight away with its details showing, ready to build.
        On a page you have open, <strong>New page inside</strong> makes one inside it, while there is room
        for another level (see below).
      </P>
      <P>
        <strong>Delete</strong> is next to Edit details, and on each row of All pages and All modals, and asks
        again before it deletes. Links to a deleted page go nowhere: the check before publishing lists
        them. The built-in pages can&apos;t be deleted, and nor can a page with pages inside it until they are
        moved out or deleted: a note says so where Delete would be.
      </P>
      <P>
        With <strong>View</strong> on Website you can open every page and modal, from the menu or with{' '}
        <strong>Open</strong> on All pages, and read its details, but not change, move, reorder or delete
        anything. If your pages can&apos;t be read (the connection dropped, say), the builder says why, with{' '}
        <strong>Try again</strong>.
      </P>
      <P>
        Pages always includes <strong>Order online</strong>, your online ordering page at{' '}
        <Mono>/order</Mono> (marked <em>Built in</em> on All pages). Design it like any other page: add a hero,
        some text or photos around the <strong>Online ordering</strong> block, which shows the menu,
        basket and checkout. You can rename it, but it always stays at <Mono>/order</Mono>, at the top
        level, stays published and can&apos;t be deleted; switch ordering on or off in Online orders, Setup.
        The Online ordering block can also go on another page (one per page).
      </P>
      <P>
        Pages also always includes <strong>Loyalty</strong>, your loyalty page at{' '}
        <Mono>/loyalty</Mono> (marked <em>Built in</em>), holding the <strong>Loyalty card</strong>{' '}
        block where guests join, sign in and see their card. It works the same way: rename it and
        design around the block, but it stays at <Mono>/loyalty</Mono>, stays published and
        can&apos;t be deleted. See Loyalty, The Loyalty page on your website.
      </P>
      <P>
        And <strong>Gift vouchers</strong>, your gift voucher page at <Mono>/vouchers</Mono> (marked{' '}
        <em>Built in</em>), holding the <strong>Gift voucher shop</strong> block where guests buy a
        voucher and pay by card, and under it the <strong>Gift voucher balance</strong> block where they
        check what is left on one and see the vouchers on their guest account. It works the same way, and
        shows only while gift vouchers are switched on. It works before your website is published too, as
        a plain page with your logo and colours. See Gift vouchers, The gift voucher shop on your website,
        and Checking what is left on a gift voucher.
      </P>

      <H3>Pages inside pages</H3>
      <P>
        A page can sit inside another page, and its address says so: <em>Lunch</em> inside <em>Menus</em>{' '}
        lives at <Mono>/p/menus/lunch</Mono>. Pages go 3 levels deep at most, for example{' '}
        <Mono>/p/menus/lunch/kids</Mono>.
      </P>
      <P>
        To put a page inside another, open it, tap <strong>Edit details</strong>, pick the page under{' '}
        <strong>Inside</strong> and tap <strong>Save details</strong>. Each choice shows the address the page
        would have there; <strong>Top level</strong> takes it back out. The choices leave out the pages it
        can&apos;t go inside: itself and the pages inside it, modals, the built-in pages, and any page that would
        put a page more than 3 levels deep. When none is left, a line under Inside says why. A moved page goes
        last among the pages beside it in its new place.
      </P>
      <P>
        A page takes the pages inside it along. Move <em>Menus</em>, or give it a new slug, and{' '}
        <em>Lunch</em> and <em>Kids</em> get new addresses too: the details say so before you save.
      </P>
      <P>
        Modals and the built-in pages (Order online, Loyalty and Gift vouchers) never sit inside a page, and
        no page sits inside them. A page with pages inside it can&apos;t be made a modal or deleted until they
        are moved out or deleted: <strong>Modal overlay</strong> can&apos;t be picked, with the reason under it,
        and a note takes the place of Delete.
      </P>

      <H3>Changing the order of pages</H3>
      <P>
        <strong>All pages</strong> lists your pages as the menu does, each with its address and, where they
        apply, <em>Built in</em>, <em>Draft</em> and <em>Not in search</em>. Drag a page by its handle to change
        its place among the pages beside it: the pages at the top level, or the pages inside one page. A page
        moves with the pages inside it. A drag can&apos;t put a page inside another page or take it out of one:
        for that, open the page and change Inside. <strong>All modals</strong> lists your modals, and you drag
        them the same way.
      </P>
      <P>
        A new order is saved as soon as you drop the page, and the menu follows it. If someone changed the
        pages in the meantime, it isn&apos;t saved: the list says why and shows the pages as they are now, to
        drag again. The new order goes out with your next publish, which lists it once as{' '}
        <em>Page order</em>.
      </P>

      <H3>Modals (pop-ups)</H3>
      <P>
        A modal is a pop-up: it opens over the page a guest is on, from a link to{' '}
        <Mono>#modal/{'{slug}'}</Mono> (pick it in any link selector). It also opens as a page of its own at{' '}
        <Mono>/p/{'{slug}'}</Mono>. Modals have their own group in the builder&apos;s menu:{' '}
        <strong>New modal</strong>, <strong>All modals</strong>, then each modal by name. Open one to build it
        as you would a page. A modal sits inside no page, so it has no Inside, and it has no Search and
        sharing box. The page&apos;s header and footer choices don&apos;t apply to it: it opens over a page
        that has its own.
      </P>
      <P>
        To turn a page into a modal, open it, tap <strong>Edit details</strong> and choose{' '}
        <strong>Opens as</strong>, <strong>Modal overlay</strong>: it leaves the page it sat inside. A modal
        turns back into a page the same way, at the top level unless you choose Inside.
      </P>

      <H3>Old addresses still work</H3>
      <P>
        When a page moves into another page or out of one, or the page it sits inside moves or gets a new
        slug, its old address keeps working: the site sends guests on to the new one, with anything after a{' '}
        <Mono>?</Mono> in the address. Links on other sites, in emails and on printed QR codes still find the
        page, for as long as it keeps its own slug. Give a page a new slug of its own and its old address
        shows <em>Page not found</em>; the pages inside it still forward from theirs. On a page with pages
        inside, the details say which before you save.
      </P>
      <P>
        Still, change your own links to the new address. The check before publishing lists each link to an
        old address, in blocks and in the header&apos;s and footer&apos;s menus, as a thing to look at, and a
        link to an address that goes nowhere as a problem to fix (see The check before publishing above). In
        a link selector, a link to an old address shows the page&apos;s name with <em>(old address)</em> and
        where the page lives now, with <strong>Use the new address</strong> to change the link.
      </P>

      <H3>A location&apos;s pages</H3>
      <P>
        With more than one location, pick one under <strong>This location</strong> at the top of the menu.
        The menu then lists that location&apos;s own pages and modals, with <strong>Location page</strong> in
        place of Home, and <strong>Site</strong> takes you back to your site&apos;s own. A location&apos;s
        pages work as your site&apos;s do: pages sit inside pages, you drag them into order, and old addresses
        forward. Their addresses start with the location&apos;s, for example{' '}
        <Mono>/locations/soho/p/menus/lunch</Mono>. A slug is used once in each location, so a location&apos;s
        page can share a slug with one of your site&apos;s pages or another location&apos;s. A location whose
        page isn&apos;t set up yet lists no pages: set it up first. A new venue started{' '}
        <strong>Like a venue you have</strong> (New location) gets that venue&apos;s pages, each inside the
        same page as there.
      </P>

      <H3>Search and sharing for each page</H3>
      <P>
        Each standalone page, the built-in pages included, has a <strong>Search and sharing</strong> box in
        its details: the <strong>Title in search results</strong> (used exactly as you type it), a{' '}
        <strong>Description</strong> and a <strong>Picture for link previews</strong>. Leave one empty and
        the page uses its own title with your brand name after it (the box shows it, for example{' '}
        <em>Private dining – One Thai</em>), and your site&apos;s description and
        picture (Website, SEO). Tick <strong>Hide from search engines</strong> for a page you only want
        people to reach from your links, such as a staff page: search engines are asked not to list it, and
        it is left out of your sitemap and <Mono>llms.txt</Mono>. All pages marks it{' '}
        <em>Not in search</em>. Save details keeps the changes, and Publish puts them live. Pop-ups have no
        box: they open inside another page.
      </P>

      <H3>Alt text for pictures</H3>
      <P>
        Alt text says what a picture shows. Screen readers read it out to people who can&apos;t see the
        picture, and search engines use it to understand your pages. Add it once in the{' '}
        <strong>Media library</strong>: pick a picture, type in <strong>Alt text</strong> (for example{' '}
        <em>Pad Thai with prawns</em>) and tap <strong>Save alt text</strong>. Or tap{' '}
        <strong>Write it with Pepper</strong>: Pepper looks at the picture and writes its alt text in your
        site&apos;s language, in the box, for you to change before you save it. Your website then uses it:
      </P>
      <ul className="list-disc ml-5 space-y-1.5 text-sm text-muted-foreground mb-4">
        <li>the <strong>Gallery</strong> block, for each picture, and along its bottom when Show each picture&apos;s alt text is on and the picture has no words of its own (a picture without alt text shows its file name);</li>
        <li>an <strong>Image</strong> block whose own Alt text is empty;</li>
        <li>the <strong>hero</strong>&apos;s centred logo (else the hero&apos;s heading).</li>
      </ul>
      <P>
        Alt text changes show on your site straight away, without publishing, as new pictures in the Media
        library do.
      </P>

      <H3>FAQ block</H3>
      <P>
        Add questions and answers in the block&apos;s settings, and drag a question by its handle to move it.
        An answer can hold links: tap <strong>Add a link</strong> under it, type the words to show, choose
        where they go (a page, a part of a page, a pop-up, a web address, an email or a phone number) and tap{' '}
        <strong>Add to the answer</strong>. The link is written into the answer as{' '}
        <Mono>[our menu](/menu)</Mono>, and you can type it that way too. A new line in an answer starts a
        new line on the page. Your site also gives search engines the questions and answers of every FAQ
        block on a page in one list (FAQ pop-ups are left out), which they may show in search results.
      </P>

      <H3>SEO &amp; Analytics</H3>
      <P>
        Set the meta title (what shows in browser tabs and search results) and meta
        description (the preview snippet under the title). Upload a social preview image
        (ideally 1200×630 — this is what appears when someone shares your URL on Facebook,
        WhatsApp, iMessage, LinkedIn etc.).
      </P>
      <P>
        <strong>Language of the site</strong> is the language your pages are written in (English (UK)
        unless you choose another; one language per site). Browsers, screen readers, search engines and
        link previews read it, so a site in Italian is read out and listed as Italian. Publish to put a
        change live. Each page can have its own title, description and picture: see Search and sharing for
        each page.
      </P>
      <P>
        <strong>Restaurant details for search</strong> — fill in <em>Cuisine type</em>
        (e.g. Thai, Italian, Japanese) and <em>Price range</em> ($–$$$$). These appear
        directly in Google search results and are also read by AI assistants such as
        ChatGPT, Perplexity, and Google Gemini when they summarise your restaurant. The
        system embeds them as <Mono>schema.org/Restaurant</Mono> structured data (JSON-LD)
        on every page of your site automatically.
      </P>
      <P>
        Your site also serves an <Mono>llms.txt</Mono> file at{' '}
        <Mono>{'https://{slug}.macaroonie.com/llms.txt'}</Mono> — a plain-text index
        that AI crawlers read to discover your venues, addresses, opening hours, and booking
        links without having to parse HTML. No action required on your part; it is generated
        automatically from your published content.
      </P>
      <P>
        Analytics: paste your <strong>Google Analytics 4 measurement ID</strong> (starts
        with <Mono>G-</Mono>) and / or a <strong>Meta Pixel ID</strong>. Once published, both are added
        to every page of your live site and custom domain automatically. Your <strong>staging</strong>{' '}
        address never runs them, so the checks you and your team make there are not counted as visits
        (the cookie banner still shows there, so you can check it). Make sure you comply with your
        cookie-consent rules.
      </P>

      <H3>Your name on the site, the footer and legal pages</H3>
      <P>
        The website shows your <strong>brand name</strong> (Brand &amp; theme) in the header, the footer,
        tab titles, search results, both booking widgets and the staging page. A location with its own look
        shows its own name on its pages. A new name shows at once: names are never waiting to publish.
        The header has no separate brand text box any more, and the group has no website name of its own (the
        old Site name box on Look &amp; layout is gone): only a location with its own look can have a name of
        its own, in its <strong>Site name</strong> box.
      </P>
      <P>
        The footer&apos;s <strong>Copyright text</strong> can use <Mono>{'{year}'}</Mono>,{' '}
        <Mono>{'{brand}'}</Mono> and <Mono>{'{legal_name}'}</Mono>; left empty it reads, for example,{' '}
        <em>{'\u00a9 2026 One Thai Restaurants Ltd.'}</em> (your legal business name from Settings &gt; Your
        business). The box shows what guests will see, and a placeholder typed wrong is refused in words.
        When Settings &gt; Your business has a company number or registered office, the footer shows them on
        a line of their own.
      </P>
      <P>
        Website &gt; <strong>Legal &amp; cookies</strong> makes your Terms, Privacy and Cookies pages. They
        hold <Mono>{'{brand}'}</Mono> and <Mono>{'{legal_name}'}</Mono>, filled in when a guest opens the page,
        so a new name shows on them at once; the same goes for text in blocks on those pages, if you rebuild
        one in the page builder. The card shows the legal name the pages use and warns when there is no
        privacy contact email. <strong>Make fresh copies</strong> (with an &quot;Are you sure?&quot; step)
        replaces the three pages with new ones, with your current contact email and company details, and
        clears any blocks they had (a page with blocks never shows its own text). A locked block on one of
        them stops it, in words, unless you are an owner or admin. Fresh copies go live on the next Publish.
        Have the wording checked for your business: it is a starting point, not legal advice.
      </P>

      <H3>Publishing &amp; going live</H3>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Fill in at minimum: the brand name and logo (Brand &amp; theme), hero image + heading, opening hours, contact details.</li>
        <li>Preview by visiting <Mono>{'https://{slug}.macaroonie.com'}</Mono> — works even while unpublished for admins.</li>
        <li>
          When you're ready, go to <strong>Setup &amp; domain</strong>, flip
          <em>&nbsp;Site is live</em> on, and save.
        </li>
        <li>Your site is now public. Changes you save show on staging; <strong>Publish</strong> puts them live, and History can put an earlier version back.</li>
      </ol>
      <InfoBox type="warn">
        Publishing is a hard on/off switch. When off, visitors see a 404 page — regardless
        of how much content you've filled in.
      </InfoBox>

      <H3>Common issues</H3>
      <div className="space-y-2.5">
        <div className="space-y-1.5 border rounded-xl px-4 py-3">
          <p className="text-sm font-semibold">"Subdomain already taken"</p>
          <p className="text-sm text-muted-foreground">
            Subdomains are global — one per Macaroonie customer. Try adding a city or brand
            qualifier: <Mono>wingstop-london</Mono> instead of <Mono>wingstop</Mono>.
          </p>
        </div>
        <div className="space-y-1.5 border rounded-xl px-4 py-3">
          <p className="text-sm font-semibold">Changes don't appear on the site</p>
          <p className="text-sm text-muted-foreground">
            Make sure you clicked <strong>Save</strong> at the bottom of the section
            (changes are never auto-saved). Then hard-refresh your browser (Ctrl-Shift-R or
            ⌘-Shift-R) — your site is cached for about a minute.
          </p>
        </div>
        <div className="space-y-1.5 border rounded-xl px-4 py-3">
          <p className="text-sm font-semibold">"DNS not verified" after I added the CNAME</p>
          <p className="text-sm text-muted-foreground">
            DNS can take up to 24 hours to propagate. Try again in 10 minutes. The verify
            button's error message shows what records we saw — use it to double-check your
            DNS provider.
          </p>
        </div>
        <div className="space-y-1.5 border rounded-xl px-4 py-3">
          <p className="text-sm font-semibold">Gallery images don't reorder</p>
          <p className="text-sm text-muted-foreground">
            Grab the image by the grip handle (top-left of each card), not by the image
            itself. On touch devices, press-and-hold briefly before dragging.
          </p>
        </div>
        <div className="space-y-1.5 border rounded-xl px-4 py-3">
          <p className="text-sm font-semibold">Theme changes didn't apply to my custom pages</p>
          <p className="text-sm text-muted-foreground">
            Custom pages inherit the theme automatically — no action needed. If you're
            still seeing the old style, hard-refresh your browser to bypass the cache.
          </p>
        </div>
      </div>
    </section>
  )
}
