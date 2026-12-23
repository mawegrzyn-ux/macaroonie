// src/pages/docs/brand-fonts.jsx
// The Docs page's "Brand fonts" section. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, DataTable, InfoBox } from './parts.jsx'

export const id = 'brand-fonts'
export const label = 'Brand fonts'
export const order = 433

export function Section() {
  return (
    <section id="brand-fonts" data-doc="">
      <H2>Brand fonts</H2>
      <P>
        Migration 377, 22 Dec 2026. A group uploads its own font files on Brand &amp; theme (one row of{' '}
        <Mono>brand_fonts</Mono> per weight and style of a family) and picks them wherever fonts are picked. One rule
        decides names everywhere: a font&apos;s name is any name <Mono>isFontName()</Mono> (shared/fonts.js) takes, 1
        to 60 letters, digits, spaces and hyphens, never a name every object has. A setting keeps such a name as it
        keeps a Google one; only a Google name (<Mono>isGoogleFont()</Mono>) goes into a Google Fonts address; a
        group&apos;s own is drawn by <Mono>@font-face</Mono> rules from <Mono>fontFaceCss()</Mono>{' '}
        (shared/brandFonts.js). A family the group uploads can never be a Google one&apos;s name.
      </P>

      <H3>Pieces</H3>
      <DataTable
        head={['Piece', 'What it does']}
        rows={[
          ['brand_fonts (migration 377)', 'family, weight 100 to 900, style normal | italic, format woff2 | woff | ttf | otf (from the file\'s first bytes), url and storage_key (storageSvc.js put(tenant, \'fonts\', ...)), bytes, filename, licence_by (the email of who ticked the licence), created_by. UNIQUE (tenant_id, family, weight, style). RLS forced. Report decision: settings.'],
          ['shared/brandFonts.js', 'BRAND_FONT_LIMITS (20 files, 2 MB), FONT_FORMATS, FONT_WEIGHT_LIST, WEIGHT_NAMES, FONT_STYLES, FONT_MODULES, fontFormat(bytes), familyProblem(name, { listed }) (a Google font\'s name refused whatever its capitals, as CSS matches names; listed: the kiosk\'s and menu screens\' display fonts, which the upload route passes so the admin\'s copy stays small), brandFamilies(fonts), faceLabel(font), fontFaceCss(fonts, { names, base, data, display }) (safe names and addresses only; base makes /uploads addresses absolute, for emails; data: true also takes a data:font/...;base64 address, for the voucher print file; display block or swap).'],
          ['shared/fonts.js', 'isFontName(), cleanFontName(), isGoogleFont(); googleFontsUrl() asks Google for its own names only; themeFonts() takes a group\'s own accent font; themeFontName() any font\'s name. The theme save (routes/website.js ThemeSchema) checks the accent font (script_font) with isFontName(), so a group\'s own font saves as the Accent font, from Brand & theme or a theme kit.'],
          ['GET /api/website/fonts', 'routes/brandFonts.js. View on any of FONT_MODULES (website, menus, screens, pos_setup, vouchers, email_templates).'],
          ['POST /api/website/fonts', 'Multipart family, weight, style, licence = yes, file. Website Manage. 400 a field or the licence, 413 past 2 MB, 422 not a font file or 20 files, 400 a Google font\'s name, 409 the face already there. A family uploaded before in other capitals is used as first written, so \'acme sans\' joins Acme Sans. Tells tills and kiosks (tillsMayNeedConfig()) and menu screens (screens.changed) to read their config again.'],
          ['DELETE /api/website/fonts/:id', 'Website Manage. The row and its file; 404 another group\'s.'],
          ['services/brandFontsSvc.js', 'loadBrandFonts(tx, tenantId) and brandFontsOf(tenantId) (system mode, for renderers that found their tenant themselves).'],
          ['Website', 'siteRenderer.js renderSite() and the block preview add brandFontCss and brandFamilies; shared/head.eta writes the rules after the Google link. The booking widget (reservations_widget.eta) takes a group\'s own family by name (_knownFont()) and writes its rules; the widget block passes only a name the frame can draw. blockFont(), normaliseDesign()\'s Type and the hero, heading and CTA strip take any font\'s name.'],
          ['Admin', 'useBrandFonts() (website-builder/useBrandFonts.js, public): the list and one <style id="maca-brand-fonts"> with every face; FontPicker (a box that opens a window with every font and the same words in each) lists Your own fonts first; ThemeFrame and the four designers (menu screens, printed menus, kiosk, vouchers) call it. BrandFonts.jsx is Your own fonts on Brand & theme (/brand?part=fonts) and under BrandThemeSection in New venue (the group only; fonts={false} leaves it out).'],
          ['Kiosk', 'shared/kiosk.js normaliseDesign() keeps any font\'s name; kioskSvc.js kioskConfig() adds fonts (the design\'s); KioskApp.jsx useOwnFonts() writes them; pos/vite.config.js keeps same-origin font files (kiosk-own-fonts cache).'],
          ['Menu screens', 'shared/screenLayout.js knownFont() and fontFamily() take any font\'s name, boardFonts() lists them; screenSvc.js screenConfig() adds fonts (the boards\'); screen/player.js ownFontsFor(); screen/sw.js already keeps /uploads.'],
          ['Printed menus', 'routes/menus.js FontName (any font\'s name) for the layout\'s fonts and a block\'s; shared/menuLayout.js; the designed print page carries fontCss for layoutFonts().'],
          ['Gift vouchers', 'shared/voucherLayout.js isCardFontName() (isCardFont() stays Google\'s, for fontsAsData()); voucherPrint.js ownFontRows() on each job and ownFontsAsData() (each file read with mediaBytes(), as data through fontFaceCss() with data and display block; OWN_FONT_FILE_MAX, the 2 MB an upload may be, and OWN_FONTS_MAX 8 MB in all); the guest\'s page (voucher_app.eta) carries ownFontCss; CardDesignerParts.jsx lists Your fonts.'],
          ['Guest emails', 'The look\'s fonts (shared/emailDesign.js LOOK_FONTS, look.fonts standard | brand); emailContext() adds brand.fonts (Brand & theme\'s heading and body, the group\'s own faces at absolute addresses); emailMjml.js emailFonts() puts each name before FONT_STACK, mj-font for a Google one and mj-style @font-face for the group\'s own. The look editor\'s Fonts card.'],
          ['Theme kits', 'shared/themeKit.js normaliseKit() and Use the brand keep any font\'s name; the theme maker\'s answers are kept to the lists in themeAi.js (its schema names only those).'],
        ]}
      />

      <InfoBox>
        Uploads are served by the API from /uploads on every host (the site, a custom domain, the office, the kiosk
        and player addresses), so font files are same-origin and need no CORS. With STORAGE_DRIVER=s3 their addresses
        are the bucket&apos;s: the bucket must send Access-Control-Allow-Origin for font files, or browsers refuse them
        (outstanding, website). The live website reads brand_fonts as it is, not from a published copy. Tests:
        shared/test/brandFonts.test.mjs, api/test/website-brand-fonts.test.mjs, and the font cases in the kiosk,
        theme kit, voucher layout, email and block style tests.
      </InfoBox>
    </section>
  )
}
