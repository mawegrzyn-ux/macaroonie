// src/pages/help/kitchen-designs.jsx
// The Help page's "Kitchen screen designs" section (migration 355). Help.jsx
// gathers every file in this folder (except parts.jsx) and shows them by
// order, then id.
import { H2, H3, P, InfoBox } from './parts.jsx'

export const id = 'kitchen-designs'
export const label = 'Kitchen screen designs'
export const order = 391

export function Section() {
  return (
    <section id="kitchen-designs" data-help="">
      <H2>Kitchen screen designs</H2>
      <P>
        A screen design says how tickets look on your kitchen screens: the colours of dishes, ticket tops,
        the timer, notes and allergies and options; which parts of a ticket show; and what stands out.
        Designs belong to the whole group, so one design can dress the kitchen at every venue. One is
        the default; a screen shows the default unless its own settings pick another.
      </P>

      <H3>Make a design</H3>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Store tech → Kitchen screens → <strong>Designs</strong> → <strong>New design</strong>, type a name and press <strong>Make the design</strong>. The group&apos;s first design becomes its default. A group can have up to 20.</li>
        <li><strong>Change it</strong> opens a design in the designer. The copy button makes a new design from it (named <em>Copy of ...</em>, which you can change first). Each row says how many screens show the design and at how many venues.</li>
        <li><strong>Make it the default</strong> makes it the one every screen without its own pick shows. The screens change at once, at every venue, so it asks first.</li>
        <li>The bin asks before it deletes a design. The default can&apos;t be deleted (make another the default first), and nor can a design a screen picks: the message names the screens, so pick another design for them first.</li>
      </ul>

      <H3>Colours and presets</H3>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li><strong>Start from</strong> sets every colour at once: <em>Standard</em> (the kitchen screen&apos;s own colours), <em>High contrast</em> (darker rows and tops, for bright kitchens and screens far away) or <em>Colour-blind friendly</em> (blue in place of green and orange in place of red). Dish names by section and the switches stay as they are.</li>
        <li>Then each colour on its own: tap its square and pick one (your website&apos;s colours come first, then any colour of your own); <strong>Standard colour</strong> puts one back. <strong>Dishes</strong>: a dish&apos;s row when it&apos;s to do, ticked off, on its way, held or voided. <strong>Ticket tops</strong>: an order being made, new, rush, prepared and all ticked off. <strong>Timer</strong>: amber and late. <strong>Notes and allergies</strong>: the yellow note and the red allergy lines. <strong>Options</strong>: the words of an option taken off (<em>No onion</em>) and added (<em>Cheese</em>) on their white chips.</li>
        <li>Words on a coloured row or band turn black or white by themselves, whichever reads better, so they always stay readable.</li>
        <li><strong>Dish names by section</strong>: pick a section from your menus and a colour, and those dishes&apos; names show in it, so drinks or sides stand out. Sections go by name, so one colour covers <em>Sides</em> in every menu at every venue.</li>
        <li>Colours that may be hard to read (a section colour or an option colour too close to its background) and hidden ticket place numbers are said at the top of the settings, and again beside the colour or the tick. They are warnings only: you can still save.</li>
      </ul>

      <H3>What can be hidden and what never is</H3>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li><strong>At the top</strong> of a ticket: the ticket place number (the 1, 2, 3 that matches the numbered buttons along the bottom; the order number in the title&apos;s badge always shows), covers, the server&apos;s name, the promised time of online and GloriaFood orders, and the GloriaFood chip can each be switched off.</li>
        <li><strong>Under the top</strong>: seat numbers, the <em>Also on this order</em> line, and the Waiting at, At, From and Then lines under a dish.</li>
        <li>Always shown, whatever the design: the title, the timer, RUSH, NEW, CHECKED and PREPARED, the order type, allergies, notes, options, course headers, VOID, ADD and REMAKE, and meal deal parts.</li>
      </ul>
      <InfoBox type="info">
        Allergies are always shown, always first, and never smaller than the dish names: the order&apos;s
        allergy line sits first under the ticket top, and a dish&apos;s own allergies first under its name.
        They are never faded either, even on a dish that is ticked off, on its way or held. A design can
        change their colour only, and the words on it stay readable.
      </InfoBox>

      <H3>Course bands and the order type edge</H3>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li><strong>Course colour bands</strong>: a fired course&apos;s header takes the course&apos;s own colour (set on the menu&apos;s courses). A held course stays grey.</li>
        <li><strong>Order type edge</strong>: a coloured edge down the left of each ticket, in its order type&apos;s colour, the same as its order type label.</li>
      </ul>

      <H3>The preview</H3>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>The right of the designer is a kitchen screen with three made-up orders from the venue&apos;s live menu: a late table order with an allergy, a note, options and a voided dish; a GloriaFood order with its promised time; and a rush with a remade dish. Each change shows in it at once. Nothing there reaches the kitchen.</li>
        <li><strong>At</strong>: whose menu and stations to use (venues with screens on this design first). <strong>On</strong>: one of that venue&apos;s screens (those with this design first), or any tablet, TV or portrait screen, with the <strong>Station</strong> to show. <strong>Showing</strong>: tickets or the On order counts. Save as keeps the venue and screen you were looking at.</li>
        <li>The server&apos;s name isn&apos;t in the preview (the test kitchen has no staff); the switch still works on your screens.</li>
        <li>A venue with no kitchen stations has nothing to preview, and says so; one whose live menu has no dishes says that instead.</li>
      </ul>

      <H3>Save, Discard and Save as</H3>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li><strong>Save changes</strong> stores the whole design, and every screen that shows it changes at once. Under the design&apos;s name it says how many screens show it; <strong>Which screens show it</strong> lists them and their venues.</li>
        <li><strong>Undo</strong> and <strong>Redo</strong> step through what you changed. <strong>Discard changes</strong> puts back what was last saved. <strong>Save as</strong> keeps your changes as a new design (the one you opened stays as it was) and opens it.</li>
        <li>If someone else saved the design after you opened it, Save says who and when: <strong>Show theirs and lose mine</strong>, or <strong>Save mine as a new design</strong>.</li>
        <li>Leaving with changes not saved asks first when you press the arrow at the top, open another page from the menu or the search (Ctrl K), or reload or close the tab. The browser&apos;s Back button leaves without asking, so save first.</li>
      </ul>

      <H3>The default and a screen&apos;s own design</H3>
      <P>
        Every kitchen screen shows the group&apos;s default design unless its own settings pick another:
        Store tech → Kitchen screens → a screen&apos;s Settings → <strong>Design</strong>. <em>The group&apos;s
        default</em> follows whichever design is the default; a design picked by name stays on that screen.
        A screen linked from the installer app shows the default until you pick one here. The test kitchen
        and the live view draw each screen in its own design.
      </P>

      <H3>Who can change designs</H3>
      <P>
        Anyone with Store tech at Manage can make, change, copy, delete and pick designs. With Store tech at
        View you can open a design and use its preview (venue, screen, station and view), but not change it.
      </P>
    </section>
  )
}
