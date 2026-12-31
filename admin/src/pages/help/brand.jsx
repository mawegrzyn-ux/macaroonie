// src/pages/help/brand.jsx
// The Help page's "Brand & Theme" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox } from './parts.jsx'

export const id = 'brand'
export const label = 'Brand & Theme'
export const order = 290

// ── BRAND & THEME ───────────────────────────────
export function Section() {
  return (
    <section id="brand" data-help="">
      <H2>Brand &amp; Theme</H2>
      <P>
        <strong>Brand &amp; theme</strong> (under Brand &amp; web in the menu) holds your restaurant
        group&apos;s brand: its name, tagline, logo and browser icon, its colours and its fonts. It is
        more than the website: every designer offers its colours and fonts (kiosk designs, signage screen
        boards, printed menus), and the colours to tap in every builder start with it. The sentence under the
        page&apos;s name says how it stands: what is missing, and whether the website shows it yet. Changing it
        needs Manage on Website; everyone else who can open it sees it, View only.
      </P>
      <P>
        It has four parts: <strong>Name and logo</strong>, <strong>Colours and fonts</strong>,{' '}
        <strong>Your own fonts</strong> and <strong>Other designs</strong>. Beside the first two you see the
        website with your brand on it, changing as you type. What you typed stays while you look at another
        part, whose name then says <em>not saved</em> beside it, and leaving the page asks first.
      </P>

      <H3>Colours and fonts</H3>
      <P>
        <strong>Start from an idea</strong> fills in the colours and fonts: tap a ready-made one, or{' '}
        <strong>Make it from a picture</strong>, your logo or a photo (see Website Builder, Make a look from a
        picture). Then change any of the seven colours: <strong>Main colour</strong> (buttons, headings, links),{' '}
        <strong>Accent</strong>, <strong>Page</strong>, <strong>Cards</strong>, <strong>Text</strong>,{' '}
        <strong>Quiet text</strong> and <strong>Lines</strong>. Tap a colour to pick another, or type its code if
        you have one, with or without the #. A line under a colour says when words will be hard to read with it.
        Nothing changes until you press <strong>Save colours and fonts</strong>; <strong>Undo changes</strong> goes
        back to what is saved, and <strong>Start again from the standard look</strong> (at the end) fills in the
        colours and fonts you began with.
      </P>
      <P>
        The website shows a new logo, colours or fonts once you publish: until then a line on the page says so,
        with <strong>Go to Publish</strong>. The designers and the office use them straight away.
      </P>

      <H3>The brand name</H3>
      <P>
        The <strong>Brand name</strong> is your group&apos;s name, the one guests see: in the website&apos;s
        header and footer, its tab titles and search results, both booking widgets, the preview and the
        samples of a new look. A new brand name shows on the website at once, with nothing to publish. Leave it
        empty and everything uses your <strong>account name</strong> (the name Macaroonie set up your account
        with); the line under the box says which name is in use. A venue with its own look can have a name of its
        own (Website, Look and layout).
      </P>

      <H3>Changing the brand with Pepper</H3>
      <P>
        Ask Pepper what the brand looks like now, or to change it: <em>"Make our main colour a darker red"</em>,{' '}
        <em>"Use Lora for headings"</em>, <em>"Give the website rounder corners and more space between
        sections"</em>, <em>"Start again from Fresh greens"</em>, or attach your logo and say{' '}
        <em>"Use this as our logo and pick colours to match"</em>. Pepper can change the name, tagline, logo,
        browser icon and sharing picture, the seven colours, the fonts, the sizes and corners, and how wide the
        website&apos;s pages are with the space round them. A picture you attach is kept in Media too.
      </P>
      <P>
        You see a card first, with how it is now and how it will be, the colours drawn beside their codes and a
        warning when words would be hard to read. Nothing changes until you confirm, and <strong>Undo</strong> on
        the card puts it back for 10 minutes. The website shows it once you publish; ask Pepper to, when you are
        ready. It needs Manage on Website and a login that has every venue. Pepper doesn&apos;t put the brand on
        your kiosk, customer display, signage screen or printed menu designs (Other designs does), and you add a font of your own
        on this page.
      </P>

      <H3>New designs start in your brand</H3>
      <P>
        A new kiosk design, signage screen, printed menu or gift voucher card has your colours and fonts on it when it
        opens, with your logo where it shows one. Until you make a kiosk design, your kiosks are in your brand too. The page where a
        guest pays a booking&apos;s deposit, and the one where they change the booking, follow your published website. On a
        bright colour such as orange or amber the words are dark, so that guests can read them. While you have set no colours or
        fonts here, new designs start in Macaroonie&apos;s own.
      </P>

      <H3>Putting the brand on other designs</H3>
      <P>
        A design you made before keeps the look it has when you change your brand.{' '}
        <strong>Other designs</strong> lists your kiosk and customer display designs, signage screens and printed menus
        (the ones your role can change), with their colours now. Tick the ones that should take the brand, press{' '}
        <strong>Use the brand on 3 designs</strong> (it counts them), then <strong>Yes, use the brand</strong>. Each
        design takes the brand&apos;s colours and fonts and keeps everything else: its layout, pictures and words.
        The colours and fonts it had aren&apos;t kept. Each one says Done, or why it wasn&apos;t changed.
      </P>
      <P>
        In the kiosk designer, the signage screen designer and the printed menu designer, <strong>Make a look</strong>{' '}
        has <strong>Use the brand</strong> beside it: it fills that design&apos;s colours and fonts from
        the brand, and nothing is saved until you save the design. The customer display designer has{' '}
        <strong>Use the brand</strong> under This design. The window that makes a look also shows{' '}
        <strong>Your brand</strong>.
      </P>
      <InfoBox type="info">
        The website&apos;s own settings stay on the Website page: its layout, the header and footer, the picture
        people see when a page is shared, and a venue&apos;s own look and name (Look and layout, Give a venue its
        own look). The legal business name, the privacy contact email
        and the company details are in Settings &gt; Your business.
      </InfoBox>
    </section>
  )
}
