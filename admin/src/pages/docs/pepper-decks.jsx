// src/pages/docs/pepper-decks.jsx
// The Docs page's "Pepper slide decks and handouts" section. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, Code, DataTable, InfoBox } from './parts.jsx'

export const id = 'pepper-decks'
export const label = 'Pepper slide decks and handouts'
export const order = 342

export function Section() {
  return (
    <section id="pepper-decks" data-doc="">
      <H2>Pepper slide decks and handouts</H2>
      <P>
        Migration 363, 19 Dec 2026. In its own chat Pepper makes a slide deck (16:9 slides for a meeting) or a
        one-page handout (a briefing or staff sheet to print) with the <Mono>make_deck</Mono> tool. The model never
        writes HTML: it sends structured slides in fixed layouts, the server checks them
        (<Mono>normaliseDeck()</Mono> in <Mono>shared/pepperDecks.js</Mono>) and keeps them in <Mono>ai_decks</Mono>,
        and the page is written from those layouts on each GET by <Mono>deckHtml()</Mono>, with every word escaped,
        in the group&apos;s colours, name and logo. The chat shows it in a sandboxed frame with full screen and
        Download .html.
      </P>

      <H3>Pieces</H3>
      <DataTable
        head={['Piece', 'What it does']}
        rows={[
          ['shared/pepperDecks.js', 'Pure. normaliseDeck(input, { previous, currency }) -> { title, kind, slides } or a DeckError (a sentence for the model); slideLines() (what the model is told the deck holds); density() (the type size a slide needs, 0.7 to 1); deckHtml(deck, { look, brand, logo, as, hash }); deckPolicy(); DECK_RUNTIME; the caps (DECK_CAPS.slides and .handout) and sizes (DECK_BYTES_MAX 32 KB, CHAT_DECK_BYTES_MAX 160 KB, DECK_VERSIONS_MAX 10).'],
          ['api/src/ai/decks.js', 'makeDeck(ctx, input, { currency }): the version, the duplicate title, the sizes and the insert, in one withTenant; DeckError, ArtifactError and DiagramError become a 422 ToolError. loadOwnDeck(req, id): the row only when its chat is the caller\'s own staff chat, else 404 deck_gone. deckDocument(tenantId, row, as): the theme (kitFromBrand()), the business names and the logo, then deckHtml().'],
          ['make_deck (ai/tools/artifacts.js)', 'section artifacts, readOnly, chatOnly, busy "Writing the slides...", activity "Made a slide deck or handout". Input { title, kind?, deck?, slides } with slides a discriminatedUnion on layout. run() looks up the group\'s currency only when a new table or chart has money. display() puts { type: \'deck\', deck: { id, version, title, kind, count } } in the chat when the id is a uuid.'],
          ['GET /api/ai/decks/:deckId?as=view|file', 'routes/aiDecks.js: requireAuth (the file\'s preHandler hook), then requirePermission(\'ai_assistant\', \'view\'). Answers JSON { id, version, title, kind, count, html } with cache-control no-store, x-content-type-options nosniff and content-security-policy "sandbox; default-src \'none\'". as defaults to view; another value is 400; a deck that isn\'t the caller\'s, is gone or isn\'t a uuid is 404 { code: \'deck_gone\' }; no token 401; Pepper at none 403.'],
          ['ai_decks', 'One row per version: deck_key (the same for every version of a deck), version 1 to 10, title, kind (slides or handout), spec ({ slides }: the checked slides; a kept slide copied in), bytes (the call\'s input as written, in UTF-8). conversation_id cascades from ai_conversations. RLS forced.'],
          ['services/imageMakers.js', 'referencePicture(bytes, { side }) takes an optional side (default 1536, unchanged for the picture makers); a deck\'s logo is made 480 px at most.'],
        ]}
      />

      <H3>Layouts and caps</H3>
      <P>
        Layouts: title (heading, sub, the logo), points, figures (1 to 4 big numbers), chart, table and diagram (as{' '}
        <Mono>show_chart</Mono>, <Mono>show_table</Mono> and <Mono>show_diagram</Mono> take them, with no title or
        note of their own), steps and checklist, and <Mono>{'{ layout: \'keep\', slide: n }'}</Mono> to copy a slide of
        the latest version when changing a deck. The input schema holds the handout caps; <Mono>normaliseDeck()</Mono>{' '}
        holds a slide deck to its own, with words that say to split the slide or make a handout. Headings 70
        characters, sub 140, a slide&apos;s note 120, the title 120.
      </P>
      <DataTable
        head={['', 'Slides', 'Handout']}
        rows={[
          ['Slides or sections', '16', '12'],
          ['Points', '5, each 80', '8, each 160'],
          ['Steps', '5, each 80', '10, each 160'],
          ['Checklist', '6 items of 60', '15 items of 90'],
          ['Table', '6 rows by 4 columns, cells 24', '20 by 6, cells 40'],
          ['Chart', '12 labels, 4 series', '31 labels, 6 series'],
          ['Diagram', '12 boxes, 16 arrows', '24 boxes, 32 arrows'],
        ]}
      />

      <H3>Versions and sizes</H3>
      <P>
        Setting <Mono>deck</Mono> to the title of a deck made in this chat (<Mono>pickByName()</Mono> over the
        latest version of each) makes the next version; kept slides are deep copies, checked again against the
        current kind&apos;s caps, and keep their own currency. Every make_deck input is replayed with the chat on each
        later request, so the sizes are of the input: 32 KB a call (<Mono>Buffer.byteLength(JSON.stringify(input))</Mono>),
        160 KB for all the decks of a chat (the sum of <Mono>bytes</Mono>), 10 versions a deck. Each refusal has its
        own words for the model (&quot;This chat is full of slides: start a new chat for another deck (the decks here
        stay).&quot;).
      </P>

      <H3>The document</H3>
      <P>
        The head starts with the CSP meta, then charset, viewport, no referrer, format detection off, DNS prefetch
        off, the title and one style. The policy is <Mono>default-src &apos;none&apos;</Mono> with the style&apos;s
        sha256, <Mono>img-src data:</Mono>, and <Mono>&apos;none&apos;</Mono> for fonts, connections, media, forms,
        frames, workers, the manifest, base and objects. Only a slide deck as view carries a script: the runtime (7
        lines, its sha256 in <Mono>script-src</Mono>) shows one slide at a time and talks to the app by{' '}
        <Mono>postMessage</Mono>; it has no key handler (the app keeps the keys). A file download and a handout have{' '}
        <Mono>script-src &apos;none&apos;</Mono>. No <Mono>href</Mono> is ever written; the only <Mono>src</Mono> is
        the logo as <Mono>data:image/png</Mono> or <Mono>data:image/jpeg</Mono>. Each diagram gets its own marker id
        (<Mono>diagramSvg(d, {'{ arrowId }'})</Mono>). Slides use container query units with a <Mono>vw</Mono> line
        before them for older Safari.
      </P>
      <Code>{'postMessage from the frame: { type: \'pepper-deck:at\', slide, count }\npostMessage to the frame:   { type: \'pepper-deck:go\', slide }'}</Code>

      <H3>The logo</H3>
      <P>
        The Media library row at <Mono>tenant_site.logo_url</Mono> (found by tenant and address, as logoBitmap()
        does), read with <Mono>mediaBytes()</Mono> outside the transaction, made 480 px at most with{' '}
        <Mono>referencePicture()</Mono>, kept only when the result is a PNG or JPEG of 256 KB at most. Otherwise
        the title slide shows the brand name alone. The address never reaches the page.
      </P>

      <H3>Who sees it, and how long it is kept</H3>
      <P>
        A deck is part of its chat: only the person whose chat it is opens it, and it goes with the chat (Delete,
        the hourly clean-up by cascade, and <Mono>eraseFromAi()</Mono>, which deletes the decks of a chat it erases).
        make_deck is <Mono>chatOnly</Mono>: <Mono>mcp.js</Mono> leaves it out of the staff connector&apos;s list, so an
        AI app neither sees nor calls it. The reports catalogue decides <Mono>ai_decks</Mono> as a conversation
        table (not reported). The chat export writes a deck as a line naming it.
      </P>
      <InfoBox>
        Deck HTML comes only from <Mono>deckHtml()</Mono> and is only ever put in a sandboxed <Mono>srcdoc</Mono> frame
        (<Mono>allow-scripts</Mono>, never <Mono>allow-same-origin</Mono>) or saved as a file. The route answers JSON,
        never a page.
      </InfoBox>
    </section>
  )
}
