// src/pages/help/website-pepper.jsx
// The Help page's "Pepper in the page builder" section. Help.jsx gathers every
// file in this folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox } from './parts.jsx'

export const id = 'website-pepper'
export const label = 'Pepper in the page builder'
export const order = 301

// ── PEPPER IN THE PAGE BUILDER ────────
export function Section() {
  return (
    <section id="website-pepper" data-help="">
      <H2>Pepper in the page builder</H2>
      <P>
        Pepper can build and change your website pages with you, on the page itself. In Website, Page builder,
        press <strong>Build with Pepper</strong> in the builder&apos;s toolbar, say what you want and press{' '}
        <strong>Write it</strong>. Pepper can add sections (blocks), move them, take them out, write their words,
        pick their pictures and change their look: colours, backgrounds, spacing, fonts, corners and shadows. You see
        the changes on the page straight away.
      </P>
      <P>
        Nothing is saved until you press <strong>Save</strong>. Check the page first: <strong>Undo Pepper&apos;s
        changes</strong> takes the whole answer out, and the Undo arrow in the toolbar (Ctrl+Z on a keyboard) works
        as for your own changes. While Pepper works, the page, the outline and the block&apos;s settings are greyed
        out, so nothing changes under it; Stop waiting ends the wait.
      </P>

      <H3>What to ask</H3>
      <P>
        Say what you want as you would to a designer, for example: <em>&quot;Add our opening hours under the hero,
        on a darker background&quot;</em>, <em>&quot;Make the words on this page shorter and warmer&quot;</em>,{' '}
        <em>&quot;Add three questions and answers about parking, dogs and birthdays&quot;</em> or <em>&quot;Space the
        sections evenly&quot;</em>. The quick words above the box (Even spacing, More inviting, Shorter, Fix the
        spelling) add their sentence to what you write.
      </P>
      <P>
        With a block picked on the page, choose <strong>This block</strong> above the box to change only that block
        (and, for Columns and Tabs, what is inside it). <strong>The whole page</strong> lets Pepper change anything on
        the page.
      </P>

      <H3>A new page with Pepper</H3>
      <P>
        In the Page builder&apos;s menu, under <strong>Pages</strong>, press <strong>New page</strong> (or{' '}
        <strong>New page inside</strong> on a page you have open), give it a title and a URL slug (its address),
        choose <strong>Inside</strong> if it goes inside another page, and
        write what the page is for under <strong>Build it with Pepper</strong>, for example <em>&quot;Our story: how we started, the kitchen
        team, and a button to book&quot;</em>. Press <strong>Create &amp; build</strong>: the page is made, its
        builder opens, and Pepper builds a first version. It is unsaved, like any of Pepper&apos;s changes: check it
        and Save. A modal works the same way, from <strong>New modal</strong> under <strong>Modals</strong>.
      </P>

      <H3>Pictures</H3>
      <P>
        Pepper picks pictures from your Media library. When none fits, it leaves the block without one and lists what
        it suggests under <strong>Pictures Pepper suggests</strong>, with three ways to add it:
      </P>
      <P>
        <strong>Make it with Pepper</strong> shows Pepper&apos;s description for you to change and a shape (landscape,
        square or portrait). Nothing is made until you press <strong>Make the picture</strong>: the picture goes into
        your Media library (in Pepper pictures) and onto the block. Each picture counts towards your group&apos;s
        pictures for the day, and costs your group at the picture maker. This shows only when a picture maker is set
        up for your group. <strong>Upload</strong> takes a picture from your computer or tablet, and{' '}
        <strong>Pick from the library</strong> one from your Media library. Press X to leave a suggestion out.
      </P>

      <H3>What Pepper won&apos;t do</H3>
      <P>
        Pepper never writes prices, offers, opening times, addresses, phone numbers or web addresses of its own: only
        ones already on the page, in your group&apos;s details or in what you asked. Times, addresses and dishes come
        from the site&apos;s own blocks (Opening hours, Find us, Contact, Menu and the booking form), so Pepper adds
        those rather than typing them. It doesn&apos;t add allergen or diet words (gluten-free, vegan) unless the block
        or your request has them, and it never writes reviews or guest quotes: a Reviews band it adds shows your real
        reviews. Buttons go only to your own pages, a section on the page, a pop-up, or a web address, email or
        phone number already on the page or in what you asked. Locked blocks, the header and
        the footer stay as they are, and text with underlining, quotes or pictures in it is left for you to change.
      </P>
      <P>
        Under what Pepper did, a short list says what it left out and why. When it can&apos;t do what you asked, it
        says so and changes nothing.
      </P>

      <InfoBox>
        Pepper in the page builder needs Manage on Website and Pepper switched on for you. Each ask counts towards your
        group&apos;s AI allowance, and you can ask 10 times a minute. From Pepper&apos;s chat, ask it to open the page
        builder: it gives you the link, and you ask on the page.
      </InfoBox>
    </section>
  )
}
