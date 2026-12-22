// src/pages/help/brand-fonts.jsx
// The Help page's "Your own fonts" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox } from './parts.jsx'

export const id = 'brand-fonts'
export const label = 'Your own fonts'
export const order = 291

// ── YOUR OWN FONTS ────────
export function Section() {
  return (
    <section id="brand-fonts" data-help="">
      <H2>Your own fonts</H2>
      <P>
        Besides the fonts on the list, you can upload your brand&apos;s own fonts. They show first, under{' '}
        <strong>Your fonts</strong>, in every font list: Brand &amp; theme, the website&apos;s blocks, the booking
        widget, kiosk designs, menu screen boards, printed menus and gift voucher cards. Guest emails can use them
        too (see below).
      </P>

      <H3>Uploading a font</H3>
      <P>
        In Brand &amp; theme, the <strong>Your fonts</strong> card (below Save brand colours and fonts: a font is
        uploaded and removed on its own, with no Save): give the font its name (for example Acme Sans),
        pick the weight (Regular, Bold ...) and the style (Normal or Italic), choose the file, tick that you have a
        licence, and press <strong>Upload</strong>. A font family is one file for each weight and style you use: for
        Acme Sans in plain and bold words, upload a Regular file and a Bold one under the same name. The name you
        give is the name every font list shows.
      </P>
      <P>
        A font file&apos;s name ends .woff2, .woff, .ttf or .otf; each file can be 2 MB at most, and a group can
        have 20 files. .woff2 files are the smallest and load quickest. A font that came as a .zip (font shops and
        Google Fonts send them so): open the .zip first and upload the files inside. A name can&apos;t be one
        already on the font lists (Inter, Lora, Oswald ...), whatever its capitals, and a name you uploaded before
        in other capitals (acme sans) adds to that family. Once uploaded, pick the font in a font list and save
        there to use it. Uploading needs Manage on Website.
      </P>

      <H3>The licence</H3>
      <P>
        Fonts are licensed, and a licence for using a font on a computer often doesn&apos;t cover a website, an
        app (kiosks and menu screens) or what you print and send. Check the licence with whoever sold or made the
        font before you upload it. Macaroonie keeps who ticked the licence box and when.
      </P>

      <H3>Where they show</H3>
      <P>
        Pick your font wherever you pick a font. The website shows it once you publish the change that picked it;
        kiosks and menu screens show it as soon as the design is saved, and keep the file so it still shows without
        the internet. Printed menus and voucher cards print with it, and voucher PDFs carry the font inside them.
      </P>
      <P>
        <strong>Guest emails</strong>: in Emails, the look&apos;s <strong>Fonts</strong> card, choose{' '}
        <strong>Your brand&apos;s fonts</strong> to write emails in your Brand &amp; theme heading and body fonts.
        Apple Mail, iPhones and a few other email apps show them; the rest show Arial in their place, so check an
        email in the app your guests use most.
      </P>

      <H3>Removing a font</H3>
      <P>
        Press the bin beside a file and then <strong>Yes, remove</strong>. Words in that weight and style change to
        a standard font straight away, everywhere they were used, your live website included: pick another font in
        those places first if you want to choose what they become.
      </P>

      <InfoBox>
        A font shows only where it was picked: uploading one changes nothing until you choose it in a font list.
      </InfoBox>
    </section>
  )
}
