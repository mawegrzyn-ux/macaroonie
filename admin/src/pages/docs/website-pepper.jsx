// src/pages/docs/website-pepper.jsx
// The Docs page's "Pepper in the page builder" section. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, DataTable, InfoBox } from './parts.jsx'

export const id = 'website-pepper'
export const label = 'Pepper in the page builder'
export const order = 431

export function Section() {
  return (
    <section id="website-pepper" data-doc="">
      <H2>Pepper in the page builder</H2>
      <P>
        22 Dec 2026, no migration of its own (docs/WEBSITE_BUILDER.md, Pepper in the page editor). Pepper adds,
        moves, removes, fills and styles the blocks of the page open in the website&apos;s page builder. The model
        answers with a list of changes (ops); <Mono>applyPageAnswer()</Mono> in <Mono>shared/pageAssist.js</Mono> alone
        decides which go in and builds the page that comes out. The API sends the page back as the proposal, the
        builder puts it in its draft as one step of its history (<Mono>setBlocks()</Mono>), and nothing is saved
        until the builder&apos;s Save (design rule 5). Unlike the designers&apos; Write with Pepper, which writes words
        into boxes already there, this changes the page&apos;s structure and look; it reuses their parts
        (<Mono>usePepperProposal()</Mono>, <Mono>AskRow</Mono>, <Mono>PepperStrip</Mono> in
        components/ai/PepperAssist.jsx, and the fact and claim checks in <Mono>shared/pepperAssist.js</Mono>).
      </P>

      <H3>Pieces</H3>
      <DataTable
        head={['Piece', 'What it does']}
        rows={[
          ['shared/blockDefaults.js', 'Each block type\'s starting data (BLOCK_DEFAULTS, frozen), moved out of blockRegistry.js so the API builds a block Pepper adds as the builder does; newBlockOf(type, newId) gives { id, type, data } with anchor_id \'\' and fresh ids for a container\'s columns or tabs. blockRegistry.js newBlock() calls it with crypto.randomUUID.'],
          ['shared/pageAssist.js', 'The rule. PAGE_FIELDS (what Pepper may write, by type: line, accent (words with *starred* accent words and a new line for a line break, 3 lines at most, held as HTML in another field: the hero\'s heading and heading_html, read from heading_html when it has words; one with a star of its own or a named character other than &amp;amp; &amp;lt; &amp;gt; &amp;quot; &amp;nbsp; is read but not written, and the same words written back are no change), rich, words, choice, flag, picture, menu, buttons, items, phrases), ADDABLE_TYPES (never the header, footer, online ordering, a promo, Guestplan, order options or typed dishes), STYLE_SETTINGS (the Design tab by Pepper\'s names), ANSWER_SCHEMA, catalogueText() (the fixed instructions\' catalogue), pageView(blocks, ctx) (the model\'s data: refs b1, b2 ..., places, locks, fields, style; pictures m1 ..., menus u1 ...; never ids or picture addresses) and applyPageAnswer(blocks, answer, input, ctx). Also htmlToText() / textToHtml() (rich text as paragraphs, # ## ### headings (h1 to h3; # is an h2 in a text that had no h1, as the canvas\'s inline editor makes h2 and h3 only), --- for a line across (hr), - lists, **bold** and [words](link), the field\'s alignment kept; a paragraph that only starts like a heading, a line or a list item is read with a \\ before it and written back as words), richFixed() and designSettings().'],
          ['services/pageAssistAi.js', 'pageFacts(tx, tenantId, { venueId }): the brand, the locations\' address, phone and email, the newest 60 Media library pictures, 30 menus, the site\'s paths and pop-ups, the group\'s own fonts, the theme\'s colours and the dietary tag labels, read in the tenant\'s transaction. buildPage(): one askForJson() call (main model, medium effort for the page, low for one block; 14000 or 6000 tokens), use website_designer, then applyPageAnswer().'],
          ['POST /api/ai/website/assist', 'routes/pageAssistAi.js. The group\'s home page, or a location\'s page with venue_id (the location must be the group\'s: 404). Body { venue_id?, blocks (BlockSchema, the save\'s), scope page | block, block_id, brief (1 to 500), hidden (block types the builder doesn\'t offer here) }. Website Manage and Pepper View; 10 a minute; 2 MB of blocks.'],
          ['POST /api/ai/website/pages/:id/assist', 'The same for a page or pop-up of the Pages list (website_pages, the group\'s: else 404 with no model call).'],
          ['Answer', '{ proposal: { blocks }, changed: [{ block, what: added | changed | moved | removed, title }], notes, pictures: [{ block, field: url | image_url | background, describe }], say }. 422 code block (the block picked isn\'t on the page), too_big (the page\'s data passes 90,000 characters), unchanged (the message is Pepper\'s say only when it sent no changes: when the checks left every change out it is the code\'s words, as Pepper\'s would say what it did; with notes), locked; 413 past 2 MB of blocks; 422, 429, 502 and 503 as askForJson().'],
          ['admin: website-builder/PageAssist.jsx', 'usePageAssist() (the send, Pepper\'s say, the pictures it suggests and Undo of an answer with them), PageAssistPanel (the whole page or only the block picked, AskRow with PAGE_PICKS, PepperStrip, the notes) and the pictures: Pepper makes it (POST /api/ai/images with the description, after the person presses Make the picture), Upload one (uploadSiteImage) and Pick from Media (MediaLibraryModal); pictureInto() puts a picture in as a dropped file does.'],
          ['admin: PageBuilder.jsx', 'Ask Pepper in the bar, the Add a block window and an empty page (Website Manage and /api/ai/status can_chat), the panel under the bar, the whole builder read only while Pepper works (the canvas and the side column covered above the blocks\' own tools, handles and "+", and inert, so no tap, key or Tab reaches them; Undo, Redo, More, the deleted block\'s Undo and the picture cards off; the keys but Escape ignored; no ask starts while a picture is being made or uploaded; usePageAssist() keeps each ask\'s answer under its number, so a late answer to a stopped ask never speaks for the latest one, and notes an answer dropped because the page changed), Save waiting for it, the first ask of a new page from a timer its effect clears (React\'s strict mode runs a mount\'s effects twice, and the proposal hook\'s reset between them dropped the answer), loadSeq (the loadKey: the record replaced from outside, Load the saved page) and initialAsk (a new page\'s brief, asked once).'],
          ['admin: pages/PageLists.jsx', 'Have Pepper make a first version, in the new page window: the brief is asked in the builder once the page is made (askFor).'],
          ['ai/tools/site.js promptNotes', 'The chat sends people to the page builder for page changes, with open_page\'s link; its website tools don\'t change pages.'],
        ]}
      />

      <H3>What applyPageAnswer() keeps out</H3>
      <DataTable
        head={['Check', 'Rule']}
        rows={[
          ['Locks', 'A locked block (or one inside one) is never changed, moved or removed, and nothing is put into it; lockedChanges() runs again on the page that comes out and any hit refuses the whole answer (422 locked).'],
          ['Scope', 'For one block: only it and what is inside it; anything else is left out with a note.'],
          ['Facts', 'factTokens() of each text written: an address, phone number, email, web address or amount must be on the page now, in the brief or in the group\'s details, else the field keeps its words, with a note. A stamp\'s number must be on the page or in the brief.'],
          ['Claims', 'newClaims() with the field\'s own words and the brief as held, and the group\'s tag labels: a new allergen or diet word keeps the field\'s words.'],
          ['Links', 'siteLink() first, then a path of the site, an anchor on the page (or of a block added in the same answer, ANCHOR_FALLBACK), a pop-up of this page\'s place, a link already on the page exactly as it is (an email link with a subject too), or an address already known as what it is: a web address by its own host (or the whole address), an email (mailto: with nothing after ?) or a phone number (tel:), never by a number or email inside another address. A link in rich text or an answer that goes nowhere keeps only its words.'],
          ['Lists', 'Buttons, questions and answers, and scrolling phrases are cut to the list\'s most first (a note), each item checked against its own earlier words (the old item with the same words, else the one in its place), and change as a whole: one item refused (its words, its link, its length) keeps every item as it was, with a note, so an item is never lost to a check. A block Pepper adds keeps only the items that pass, never its template\'s (a placeholder question would be a claim the group never made).'],
          ['Pictures', 'A Media library ref (m3) sets the address (and an empty alt text from the library\'s); new: with a description is a suggestion in pictures, never a picture; none takes it out; anything else is left out.'],
          ['Style', 'Settings to the Design tab\'s shape, then normaliseDesign(); a font must be a theme font, one on the Google list or one of the group\'s own; own-font blocks (hero, heading, CTA strip, scrolling text) take it in their own fields. A changed look whose words fall under MIN_CONTRAST gets a note.'],
          ['Shape', 'Header first and footer last stay; Columns and Tabs never go inside each other; 60 ops, 20 adds and 200 blocks at most; rich text with underlining, quotes, pictures or its own styles (richFixed()) isn\'t rewritten. A Reviews band Pepper adds reads real reviews (source db).'],
        ]}
      />

      <InfoBox>
        Tests: shared/test/pageAssist.test.mjs and shared/test/blockDefaults.test.mjs (the rule);
        api/test/website-page-assist.test.mjs (the routes with the stand-in Claude: nothing saved, the use, refs and
        no ids or addresses, another group&apos;s page and location, permissions, Pepper off, no key, refusals, the
        allowance and the rate limit).
      </InfoBox>
    </section>
  )
}
