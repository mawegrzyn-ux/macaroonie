// src/pages/docs/website-cms.jsx
// The Docs page's "Website CMS" section. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, Code, DataTable, InfoBox } from './parts.jsx'

export const id = 'website-cms'
export const label = 'Website CMS'
export const order = 430

export function Section() {
  return (
    <section id="website-cms" data-doc="">
      <H2>Website CMS</H2>
      <P>
        Multi-tenant website builder. Each tenant gets a branded public site served
        server-side by the Fastify API at <Mono>{'{slug}.macaroonie.com'}</Mono> or a
        verified custom domain. All content is tenant-scoped via the existing RLS model.
      </P>

      <H3>Database schema</H3>
      <P>Six tables introduced across migrations 025 + 026. All RLS-enabled:</P>
      <DataTable
        head={['Table', 'Purpose']}
        rows={[
          ['website_config',         'Singleton per tenant (UNIQUE tenant_id). 60+ columns covering identity, branding, hero, about, find-us, contact, social, ordering, delivery, SEO, analytics, feature toggles, + custom_domain, custom_domain_verified, template_key, theme (JSONB).'],
          ['website_opening_hours',  '7-day grid with multiple sessions per day (day_of_week, opens_at, closes_at, is_closed, label, sort_order).'],
          ['website_gallery_images', 'Not used since 23 Dec 2026: the Gallery block picks its pictures from Media (outstanding 762).'],
          ['website_pages',          'Custom CMS pages and modals: the group\'s (venue_id null) or a location\'s. A slug is unique per scope (migration 043\'s two partial indexes). parent_id and path (migration 378): a page inside a page, see Pages inside pages below. Content is free HTML; blocks is the builder\'s.'],
          ['website_menu_documents', 'PDF menu uploads with labels, per location (website_config_id). website_config.show_menu (default true) gates them: off, the venue bundle loads none, so the menu_pdfs block renders nothing, /locations/:slug/menu is 404 and JSON-LD hasMenu is left out. The page builder hides the block from its picker (BlockAvailabilityContext in canvas/BlockInserter.jsx, computed in PageBuilder.jsx from the page\'s venue or the only venue) and its canvas shows a Hidden placeholder. Every PAGE_TEMPLATES starter except From scratch includes the block.'],
          ['website_allergen_info',  'Singleton per config; info_type = document | structured. Structured data is a JSONB array of {dish, allergens[], notes}.'],
        ]}
      />
      <InfoBox type="info">
        The subdomain slug is a <strong>global</strong> namespace (UNIQUE on
        website_config.subdomain_slug). Separate from tenants.slug (Auth0 lookup).
        Use <Mono>GET /api/website/tenant-site/slug-available?slug=...</Mono> before POSTing.
      </InfoBox>

      <H3>Theme JSONB shape</H3>
      <P>
        <Mono>website_config.theme</Mono> stores per-tenant styling. Any missing key
        falls back to defaults hard-coded in <Mono>views/site/shared/head.eta</Mono>.
      </P>
      <Code>{`{
  "colors":     { primary, accent, background, background_image, surface, text, muted, border },
  "typography": { heading_font, body_font, base_size_px, heading_scale,
                  heading_weight, body_weight, line_height, letter_spacing },
  "spacing":    { container_max_px, section_y_px, section_y_mobile_px, gap_px,
                  boxed_step, boxed_step_mobile, boxed_steps },
  "radii":      { sm_px, md_px, lg_px },
  "logo":       { height_px, show_name_beside },
  "buttons":    { radius_px, padding_y_px, padding_x_px, weight },
  "hero":       { overlay_opacity, min_height_px }
}`}</Code>
      <InfoBox type="warn">
        PATCH semantics are <strong>column overwrite</strong>, not deep-merge.
        The admin's ThemeSection holds the FULL merged theme in local state and PATCHes
        the whole object. Never PATCH a partial theme — missing keys become null.
      </InfoBox>

      <H3>Boxed-inset step values (theme.spacing.boxed_steps)</H3>
      <P>
        <Mono>boxed_step</Mono> (theme-wide default) and <Mono>boxed_step_mobile</Mono>{' '}
        (mobile-portrait-only override — swap to a <em>different step index</em> on
        mobile) — plus every block's own per-block <Mono>boxed_step</Mono> override — are
        step <em>numbers</em> (1-5) that index into <Mono>boxed_steps</Mono>: an array of
        exactly 5{' '}
        <Mono>{'{ value, unit: \'px\' | \'%\', mobile_value?, mobile_unit? }'}</Mono>{' '}
        entries, Zod-validated with <Mono>.length(5)</Mono>. Falls back to the standard
        16/24/40/64/96px scale (<Mono>DEFAULT_BOXED_STEPS</Mono> in{' '}
        <Mono>boxedLayout.js</Mono> / <Mono>head.eta</Mono>) when a tenant hasn't
        customised it. Units can be mixed freely per step — e.g. step 1 = 20px, step 3 = 5%.
      </P>
      <P>
        <Mono>mobile_value</Mono>/<Mono>mobile_unit</Mono> are optional per-step overrides —
        a step can resolve to a different length on phone portrait (≤600px) without
        touching any other step, e.g. step 1 = 16px desktop, 8px mobile. This is distinct
        from <Mono>boxed_step_mobile</Mono> (which points the theme DEFAULT at a different
        step index on mobile) — both can be used together. Both fields have to be listed
        in <Mono>ThemeSchema</Mono>'s <Mono>boxed_steps</Mono> entry in{' '}
        <Mono>routes/website.js</Mono>: Zod strips unknown keys, and until they were added
        every save silently dropped them (the Layout card saved, then reverted). In the
        office (<Mono>BrandLayoutFields.jsx</Mono>, How wide your pages are) they are the five
        sizes: Space at the sides, On a phone held upright, and Change what the five sizes are.
      </P>
      <P>
        Every consumer resolves through 5 shared CSS variables (
        <Mono>--boxed-step-1</Mono> … <Mono>--boxed-step-5</Mono>) emitted once in{' '}
        <Mono>head.eta</Mono>'s <Mono>:root</Mono>, with a single{' '}
        <Mono>@media (max-width: 600px) and (orientation: portrait)</Mono> block overriding
        whichever steps have a <Mono>mobile_value</Mono> set. The theme default (
        <Mono>--boxed-pad</Mono>) is just <Mono>var(--boxed-step-N)</Mono>, and all 19{' '}
        <Mono>api/src/views/site/blocks/*.eta</Mono> partials resolve their own per-block{' '}
        <Mono>boxed_step</Mono> override the same way (
        <Mono>{"pad = 'var(--boxed-step-' + step + ')'"}</Mono>) instead of computing a
        literal px/% value — so a per-step mobile value applies everywhere that step is
        used, block overrides included, with no per-block media query needed. On the admin
        canvas, <Mono>boxedLayout.js</Mono> exports the matching{' '}
        <Mono>boxedStepVarCss</Mono>/<Mono>boxedStepVarsCss</Mono>/
        <Mono>boxedStepMobileVarsCss</Mono> helpers, called from{' '}
        <Mono>themeResolver.js</Mono> and emitted by <Mono>ThemeFrame.jsx</Mono>.
      </P>
      <InfoBox type="info">
        The canvas's "Approximate mobile preview" toggle (<Mono>PageBuilder.jsx</Mono>)
        narrows a container div, not the real browser viewport, so it does not retrigger{' '}
        <Mono>@media</Mono> rules — a per-step mobile value only visibly differs in the
        canvas if the admin's actual browser window is narrowed below 600px. This is a
        pre-existing limitation of the preview mode, unrelated to boxed-step resolution.
      </InfoBox>
      <P>
        The canvas's template and theme come from <Mono>brandConfig</Mono> in{' '}
        <Mono>PageBuilder.jsx</Mono>, not from the record being edited: the tenant home
        uses <Mono>tenant_site</Mono>; every other page (location page, extra page or
        modal) uses <Mono>tenant_site</Mono> too, with the venue's{' '}
        <Mono>BRAND_OVERRIDE_FIELDS</Mono> laid over it when that venue's{' '}
        <Mono>website_config.use_brand_override</Mono> is on (a venue-level page fetches
        the venue's config as <Mono>['website-config', venueId]</Mono>). This mirrors{' '}
        <Mono>mergeLocationConfig()</Mono> in <Mono>siteDataSvc.js</Mono>; keep the field
        list in both files the same.
      </P>
      <InfoBox type="warn">
        <Mono>boxedLayout.js</Mono>'s current step values live in a module-level variable
        (<Mono>currentBoxedSteps</Mono>), not React Context — deliberate, since there is
        only ever one <Mono>&lt;ThemeFrame&gt;</Mono> mounted at a time (the page-builder
        canvas). If a second concurrent canvas is ever added, this needs to become a
        Context instead or two tenants' step values will collide.
      </InfoBox>
      <InfoBox type="warn">
        Every canvas component under <Mono>admin/src/components/website-builder/canvas/</Mono>{' '}
        is a second, independent implementation of what its matching SSR{' '}
        <Mono>.eta</Mono> partial renders — there's no shared renderer between them. Any
        conditional-display data flag added to a block (a menu-level toggle, a per-block
        option, a venue setting) must be ported into the canvas version too, or the
        editor's preview silently drifts from the published page. Caught once already:{' '}
        <Mono>MenuInlineCanvas</Mono> (<Mono>dataBlocks.jsx</Mono>) ignored a menu's{' '}
        <Mono>hide_zero_priced_variants</Mono> / <Mono>hide_unpriced_variants</Mono> toggles
        for a while after <Mono>menu_inline.eta</Mono> already had them.
      </InfoBox>

      <H3>The Brand &amp; theme page (/brand)</H3>
      <P>
        Since 20 Oct 2026 the group's brand has its own page, <Mono>pages/Brand.jsx</Mono> (route{' '}
        <Mono>/brand</Mono>, catalogue entry with module <Mono>website</Mono>), because kiosks, menu screens,
        printed menus and the phone app's card headings use it too. Its four parts are in the address (
        <Mono>?part=</Mono>name, look, fonts, designs). It renders{' '}
        <Mono>BrandIdentitySection part="brand"</Mono> (brand_name, tagline, logo_url, favicon_url) and{' '}
        <Mono>BrandThemeSection</Mono> (ideas, colours, fonts) from <Mono>components/website/brand.jsx</Mono>, inside a{' '}
        <Mono>ReadOnlyFieldset</Mono> for people without Website manage. Both stay in the page while another part is
        open, and hold only what was changed (<Mono>useEdits.js</Mono> over the saved copy; the rules,{' '}
        <Mono>withEdit()</Mono> and <Mono>leftAfter()</Mono>, are in <Mono>brandWords.js</Mono>), so the other part's
        save or a fresh copy never takes back words being typed, and a save takes away only what it sent. Given{' '}
        <Mono>beside</Mono> (the other one's values, from its <Mono>onDraft</Mono>) a part shows{' '}
        <Mono>BrandPreview</Mono> and its Save beside the form; without it (New venue, a venue's own look) they are
        in one column. <Mono>onDirty(dirty)</Mono> tells the page around it. Tests:{' '}
        <Mono>api/test/website-brand-words.test.mjs</Mono>. Storage is unchanged:{' '}
        <Mono>tenant_site</Mono> through <Mono>/website/brand-defaults</Mono>, so the public site shows a new logo,
        colours or fonts after Publish, while <Mono>/api/me</Mono>'s <Mono>site_theme</Mono> (swatches, card
        headers) and the designers' Use the brand read the saved draft straight away. The Brand name is read live
        by the names rule (Business names): it is in no publish list. Each identity part saves only its own fields
        (<Mono>IDENTITY_PARTS</Mono>: brand, site, all). <Mono>BrandThemeSection</Mono> also writes the legacy{' '}
        <Mono>primary_colour</Mono> / <Mono>font_family</Mono> columns from the theme.
      </P>
      <P>
        <Mono>components/brand/ApplyBrand.jsx</Mono> (<Mono>ApplyBrandCard</Mono>, "Use the brand on other designs")
        lists kiosk designs (Store tech manage), menu screen boards (Menu screens manage) and printed menu designs
        (Menus manage, from <Mono>GET /api/menus/print-designs</Mono>); the ticked ones take{' '}
        <Mono>kitFromBrand(tenant_site)</Mono> (<Mono>shared/themeKit.js</Mono>, source <Mono>brand</Mono>)
        through the mappers <Mono>kioskBrandFromKit()</Mono> / <Mono>boardFromKit()</Mono> /{' '}
        <Mono>printFromKit()</Mono>, saved with each design's own PUT. Each design is read again just before (the PUT sends the
        whole design, so an old copy would undo what was changed since). In the designers, <Mono>ThemeMakerButton</Mono> shows Use the brand (<Mono>useBrandKit()</Mono>)
        and the theme maker lists Your brand for every target but the website.
      </P>
      <P>
        What a guest sees starts from the brand, and CI checks it. <Mono>scripts/check-brand.mjs</Mono> (the Areas job) counts
        the fixed colours in each file that may draw for a guest against <Mono>scripts/brand-baseline.json</Mono>: a count may
        fall and never rise. A colour with a meaning says so (<Mono>brand-ok: an error is red</Mono>), and a file only staff see is
        named under <Mono>STAFF</Mono> with why. <Mono>shared/test/guest-brand.test.mjs</Mono> makes each new design for two
        brands and fails when both look the same, or when a designer, device app, kind of device or table of designs isn&apos;t
        named there.
      </P>
      <H3>Brand & theme — tenant default + per-venue site overrides</H3>
      <P>
        <Mono>website_config.use_brand_override</Mono> (migration 098, boolean, default{' '}
        <Mono>false</Mono>) is the single switch deciding whether a venue's own brand/theme
        fields apply. When <Mono>false</Mono> (the default, and the only state for
        single-venue tenants), every field in{' '}
        <Mono>BRAND_OVERRIDE_FIELDS</Mono> (<Mono>shared/siteConfig.js</Mono>) — tagline,
        logo_url, favicon_url, primary_colour, secondary_colour, font_family,
        template_key, theme — is read from <Mono>tenant_site</Mono> only (a location&apos;s own{' '}
        <Mono>site_name</Mono> is not merged: the names rule reads it live, while{' '}
        <Mono>use_brand_override</Mono> is on); the venue's own
        stored values (if any, from a previously-removed override) are ignored entirely.
        When <Mono>true</Mono>, the venue's own values replace the tenant's wholesale — no
        per-field blending. <Mono>mergeLocationConfig()</Mono> in <Mono>siteDataSvc.js</Mono>{' '}
        is the one place this resolves.
      </P>
      <P>
        Admin UI: <Mono>BrandSection</Mono> in <Mono>components/website/brand.jsx</Mono> (rendered under{' '}
        <Mono>tenant-brand</Mono>, Look and layout) offers The whole website and each venue with a look of its
        own, when the group has more than one venue.
        The whole website shows a card pointing at <Mono>/brand</Mono>, <Mono>BrandIdentitySection part="site"</Mono>{' '}
        (the Sharing picture only: the group Site name was dropped by migration 338, Business names) and{' '}
        <Mono>BrandLayoutSection</Mono>; a venue shows identity (part all: the venue&apos;s
        own name on its pages with its Using line), theme and layout for that venue.{' '}
        <Mono>Give a venue its own look</Mono> calls <Mono>POST /website/config</Mono> (ensures the
        venue's row exists) then <Mono>PATCH /website/config?venue_id=X</Mono> with{' '}
        <Mono>use_brand_override: true</Mono> and every look field COPIED from the
        tenant's current values at that moment — a snapshot, not a live link; editing the
        tenant default afterwards does not change an already-created override. The name is not copied
        (nor by the New location wizard, <Mono>storeSetup.js</Mono> ownLook): an empty location Site name
        shows the Brand name, live.{' '}
        <Mono>Stop its own look</Mono> just flips the flag back to <Mono>false</Mono> after a question; the
        venue's stored values are left in place, and giving it its own look again copies the group's over them. <Mono>BrandIdentitySection</Mono>,{' '}
        <Mono>BrandThemeSection</Mono>, and <Mono>BrandLayoutSection</Mono> all take an
        optional <Mono>venueId</Mono> prop — <Mono>null</Mono> (default) edits{' '}
        <Mono>tenant_site</Mono> via <Mono>/website/brand-defaults</Mono> exactly as before;
        a venue id edits that venue's <Mono>website_config</Mono> via{' '}
        <Mono>/website/config?venue_id=X</Mono> instead, using the identical form fields.
      </P>
      <P>
        Saving the tenant default (<Mono>PATCH /website/tenant-site</Mono>,{' '}
        <Mono>PATCH</Mono> / <Mono>POST /website/brand-defaults</Mono>) writes{' '}
        <Mono>tenant_site</Mono> only and never touches a venue's{' '}
        <Mono>website_config</Mono>. Until 20 Oct 2026 both routes also stripped{' '}
        <Mono>colors</Mono> / <Mono>typography</Mono> from every venue's theme and set its{' '}
        <Mono>template_key</Mono> to NULL (left over from before migration 098). The column is
        NOT NULL, so every save that sent a template (Name and logo always does) failed with
        a 500 once a venue had website settings, and theme saves emptied overrides' colours
        and fonts.
      </P>
      <InfoBox type="warn">
        This replaces an earlier per-field sparse-inheritance model (
        <Mono>BRAND_INHERITABLE</Mono>, and a <Mono>brandTheme.js</Mono> helper that forced
        tenant colours/typography to always win regardless of what a venue had stored) that
        let a stale, half-filled venue theme silently bleed into the live site. Both are
        deleted — there is no code path left that blends tenant and venue brand/theme
        field-by-field. A venue's brand/theme is either the tenant's, in full, or its own,
        in full.
      </InfoBox>
      <InfoBox type="info">
        The standalone per-venue "Identity" page (site name/tagline/logo/favicon only, no
        theme) that used to sit under the venue Pages nav is gone (2026-09-25). It never
        actually had any effect beyond logo/favicon — <Mono>mergeLocationConfig()</Mono>{' '}
        never read its site_name/tagline back out for rendering — and is now fully
        superseded by the Brand & theme override above, which covers strictly more (theme,
        typography, layout too) with an explicit on/off switch instead of silent
        per-field inheritance.
      </InfoBox>

      <H3>API routes</H3>
      <DataTable
        head={['Method + Path', 'Auth', 'Purpose']}
        rows={[
          ['GET /api/website/config',             'auth',  'Fetch singleton config for the current tenant. Returns {} when no row exists yet.'],
          ['POST /api/website/config',            'admin', 'Create config row (first-time setup). Requires subdomain_slug.'],
          ['PATCH /api/website/config',           'admin', 'Partial update. Mutating custom_domain clears custom_domain_verified.'],
          ['GET /api/website/tenant-site/slug-available', 'auth',  'Global uniqueness check across ALL tenants (system mode, not withTenant()): { available }. An address SlugSchema refuses answers 400 with the schema\'s own reason as error ("Macaroonie keeps that address for itself. Try another"), which Web address shows under the field.'],
          ['POST /api/website/tenant-site/verify-domain', 'admin', 'DNS-resolves custom_domain, matches A records to platformIps() (what the site\'s own address and the root resolve to, plus APP_PUBLIC_IPS) and/or a CNAME ending in PUBLIC_ROOT_DOMAIN. Updates the verified flag (verified also writes the domain sync\'s kick file); returns server_status, server_auto and server_state. What to say when it finds nothing is recordWanted() (components/website/websiteWords.js).'],
          ['GET/POST/PATCH/DELETE /api/website/gallery',    'auth/admin', 'Gallery CRUD + /gallery/reorder. Needs ?venue_id=. Not called by the office since 23 Dec 2026 (outstanding 762).'],
          ['GET/POST/PATCH/DELETE /api/website/pages',      'auth/admin', 'Custom pages CRUD (?venue_id=tenant|<uuid>), and PATCH /pages/reorder: parent_id, the tree\'s refusals and the reorder body are under Pages inside pages below.'],
          ['GET/POST/DELETE /api/website/menus',            'auth/admin', 'PDF menu docs CRUD. GET and POST need ?venue_id= (without it GET returns [] and POST 404s, which is why the admin page could never upload before it sent one).'],
          ['GET/POST /api/website/opening-hours',           'auth/admin', 'Bulk upsert (POST replaces the whole set).'],
          ['GET/POST /api/website/allergens',                'auth/admin', 'Upsert allergen info (document or structured). Needs ?venue_id= (without it GET returns {} and POST 404s).'],
          ['POST /api/website/upload',            'admin', 'multipart/form-data. Fields: file, kind (images | menus | docs). Delegates to storageSvc.'],
          ['GET /api/site/:slug',                 'public', 'Full site bundle (JSON). 404 when not published. Short cache headers.'],
          ['GET /api/site/:slug/sitemap.xml',     'public', 'Dynamic sitemap.'],
          ['GET /api/site/:slug/robots.txt',      'public', 'robots.txt pointing at the sitemap.'],
        ]}
      />

      <H3>SSR renderer &amp; templates</H3>
      <P>
        <Mono>src/routes/siteRenderer.js</Mono> activates on requests whose Host header
        matches <em>either</em> <Mono>{'{slug}.{PUBLIC_ROOT_DOMAIN}'}</Mono> with a
        non-reserved slug, <em>or</em> a verified <Mono>custom_domain</Mono>. Everything
        else falls through to <Mono>/api/*</Mono>.
      </P>
      <Code>{`// host resolution
resolveSiteHost(host) → { slug, customDomain } | null

// reserved subdomains bypass the renderer entirely, with their
// staging- and preview- addresses (RESERVED_SUBDOMAINS), and SlugSchema
// refuses them as an address ("Macaroonie keeps that address for itself...")
www, api, admin, app, mail, static, assets, cdn, ws,
stripe, webhook, webhooks              // infrastructure
office, ops, pos, kitchen, kds, kiosk, hub,
screens, installer, loyalty            // platform hosts
auth, login                            // sign-in: Auth0 custom domain, Cognito plan

// routes (relative to the matched host)
GET /                  → site/templates/{template_key}/index.eta
GET /menu              → templates/{key}/menu.eta   (list)
GET /menu/:id          → templates/{key}/menu.eta   (active PDF)
GET /p/*               → templates/{key}/page.eta   (a page at its path: /p/menus/lunch)
GET /locations/:venueSlug/p/*                       (a location's page, the same way)
GET /sitemap.xml
GET /robots.txt`}</Code>
      <P>
        The built-in pages (<Mono>website_pages.system_key</Mono>, <Mono>SYSTEM_PAGES</Mono> in{' '}
        <Mono>shared/sitePages.js</Mono>): <Mono>/order</Mono> (migration 126), <Mono>/loyalty</Mono> (214) and{' '}
        <Mono>/vouchers</Mono> (331, gift vouchers step W2), each rendered with page.eta from the bundle&apos;s page,
        else its <Mono>DEFAULT_*</Mono> copy for a site published before the page existed. <Mono>/vouchers</Mono> is
        not found while Vouchers are off, and with no published site it is the stand-alone shop page
        (voucher_app.eta, see Gift vouchers). Blocks that read live data on every request, never the snapshot, are
        filled by <Mono>addLiveData()</Mono>: <Mono>ordering_venues</Mono>, <Mono>site_promotions</Mono>,{' '}
        <Mono>site_loyalty</Mono> and <Mono>site_vouchers</Mono>. The sitemap leaves the Loyalty page out and lists{' '}
        <Mono>/vouchers</Mono> (and llms.txt) only while it is open.
      </P>
      <P>
        How wide it is, on the Look tab of a block&apos;s settings (Normal, Wide, Edge to edge), writes{' '}
        <Mono>data.container</Mono> (boxed, wide, full).
        A block whose own editor sets its width is listed in <Mono>OWN_WIDTH_BLOCKS</Mono>{' '}
        (<Mono>blockRegistry.js</Mono>; the gift voucher shop and balance and the loyalty card: narrow, boxed or
        wide): the settings leave the row out for it, so two rows never write the same field and full (which its
        partial doesn&apos;t draw) is never offered, and keep Space at the sides (<Mono>boxed_step</Mono>). <Mono>NO_CONTAINER_BLOCKS</Mono> leaves out both. Shared helpers the
        partials call reach them as <Mono>it.siteBlocks</Mono> (<Mono>SITE_BLOCKS</Mono> in{' '}
        <Mono>siteRenderer.js</Mono>), so a partial and its canvas share one rule: the shop&apos;s button words are{' '}
        <Mono>shopInk()</Mono> (<Mono>shared/voucherLayout.js</Mono>) in both. <Mono>/vouchers</Mono> and{' '}
        <Mono>/v/:token</Mono> find a site with no published snapshot by <Mono>hostTenant()</Mono>, an active tenant
        only, as <Mono>resolveTenantSite()</Mono> does for the rest of the site.
      </P>

      <H3>Pages inside pages</H3>
      <P>
        Nested pages (22 Dec 2026), migration <Mono>378_website_nested_pages.sql</Mono>: a page can sit inside
        another page and its address says so (<Mono>/p/menus/lunch</Mono>); the Page builder&apos;s menu lists the
        pages under <strong>Pages</strong> and the modals apart under <strong>Modals</strong>; pages drag to
        reorder among their siblings, and modals among modals. The decisions: a slug is used once per scope (the
        group&apos;s pages, or one location&apos;s), as before; 3 levels at most; a moved page&apos;s old address
        forwards (302) and the check before publishing warns about each link to one.
      </P>
      <DataTable
        head={['Piece', 'What it does']}
        rows={[
          ['website_pages.parent_id, path', 'parent_id uuid REFERENCES website_pages(id) ON DELETE SET NULL: the page it sits inside, null at the top level (a parent row deleted on its own sends its pages to the top level; the API never does that, it refuses). Partial index website_pages_parent_idx. path text NOT NULL: its slugs from the top joined by / (menus/lunch), the address below /p/. The trigger works it out from the parent: no writer sets it (one sent is overwritten). Existing rows got path = slug. sort_order now counts within one sibling group (siblingGroup()), from 0.'],
          ['Trigger website_pages_tree', 'BEFORE INSERT OR UPDATE OF slug, parent_id, kind, system_key, venue_id, tenant_id, path. No parent: path = slug. A parent: read FOR SHARE (same tenant_id, venue_id IS NOT DISTINCT FROM), so two moves at once can\'t make a loop between them; path = the parent\'s path / slug. Raises check_violation (23514) with a message starting website_pages_tree: for a page inside itself; a parent that isn\'t a page of the same site or location; a modal or built-in page (system_key) with a parent; a parent that is a modal or built-in page; a parent inside the page (a loop, on UPDATE); more than 3 levels (MAX_PAGE_DEPTH written as 3); a page with pages inside becoming a modal or built-in page. It mirrors nestingProblem(): the API checks first, in words; the trigger is the backstop.'],
          ['Trigger website_pages_tree_children', 'AFTER UPDATE FOR EACH ROW WHEN (OLD.path IS DISTINCT FROM NEW.path): UPDATE website_pages SET parent_id = parent_id on the pages inside, so each works its path out again, and theirs in turn: a rename or move reaches the grandchildren. Not an UPDATE OF trigger, as a path the BEFORE trigger sets is not a column the UPDATE named.'],
          ['Migration 378', '378_website_nested_pages.sql: the two columns, the index, both triggers, and every published copy (website_publishes.snapshot: tenant_pages and each list in venue_pages) given parent_id null and path = slug on each page, as every page was at the top level (a field a copy lacks would show the draft\'s, listed()). Tested by hand: a parent\'s rename reaches the grandchild; a 4th level, a loop, another tenant\'s parent and a location page under a group page are refused; deleting a parent row alone sends its pages to the top; a location or tenant delete takes its nested pages.'],
          ['shared/pageTree.js', 'Website, public. The one implementation of the tree\'s rules (rule 12) for the routes, the site, the check, the roll back and the admin. MAX_PAGE_DEPTH (3). childPath(parent, slug). pathSlugs(rest): the slugs of an address below /p/ (one trailing slash allowed), null for a part that isn\'t a slug or more than 3 parts. findPageAt(pages, slugs): { page, moved: false } for the page at that path; { page, moved: true } when none is there but a page has the last slug (an old address: a slug is used once per scope, so it is that page); else null. pageTree(pages): [{ page, depth }] in the builder\'s order (sort_order, title, id; a page whose parent isn\'t in the list at the top; a loop still lists each page once). siblingGroup(pages, { kind, parent_id }): every modal, or the pages directly inside parent_id (null: the top level, built-in pages included), in order. pageTrail(page, pages): the titles above it. nestingProblem(page, parentId, pages): why not, in words, or null (a modal or built-in page given any parent; a parent not in the scope; a modal or built-in parent; a loop; deeper than 3 counting the pages below it; a page with pages inside becoming a modal). parentChoices(page, pages): the Inside choices. settlePages(rows, { prefer }): see Roll back. Tests: shared/test/pageTree.test.mjs.'],
          ['shared/sitePages.js', 'pathOf(p) (p.path, else p.slug: a copy from before 378), pagePath(p, anchor) (/p/<path>; a built-in page at its own address), locationPagePath(venueSlug, p, anchor) (/locations/<venue>/p/<path>). Every address goes through these: the site\'s routes, sitemap and llms.txt (publicSite.js), the footer\'s legal links and the cookie banner\'s link (pagePath in SITE_BLOCKS, it.siteBlocks.pagePath), businessNamesSvc.js privacyPagePath() (COALESCE(path, slug) in its SQL), pageAssistAi.js pageFacts() (Pepper in the builder: each page at its address, a built-in page once at its own), the reports catalogue\'s Address (and its Inside link, parent_id to the same subject), the publish change list and Show changes, the check, and the admin.'],
          ['Page routes', 'routes/website.js. PageBody takes parent_id (uuid or null); sort_order is no longer taken (Zod strips it, so an old client isn\'t refused). GET /pages returns each row with parent_id and path (SELECT *). A write that changes the tree (POST; PATCH sending parent_id, kind or slug; DELETE; the reorder) runs in treeWrite(): lockPageScope() locks the scope\'s rows (FOR UPDATE, in id order) and reads them afresh, then refuseNesting() (nestingProblem(): 422, code nesting, its words) and refuseSlugTaken() (409, code slug_taken: <slug> is already the address of <title> (<address>): each page needs its own, even inside different pages), then the write. A check_violation from the trigger that still gets through is 409, code pages_changed (The pages changed while you saved: reload the list and try again), never the generic 500. POST: the new page goes last among its siblings (lastAmong()). PATCH: a built-in page refuses a parent_id (422, in its own words), as it refuses being a modal or unpublished, and slug, kind, is_published and parent_id are then dropped from its write; a page whose parent or kind changes goes last in its new group. DELETE: 404 unknown, 422 a built-in page, 409 code has_pages_inside (It has pages inside it: move them out or delete them first) while any page has it as parent. POST /legal-pages is unchanged (top-level pages only).'],
          ['PATCH /api/website/pages/reorder', '?venue_id=tenant|<uuid> (pageVenueFilter()), website manage, registered before /pages/:id. Body { kind: page | modal, parent_id: uuid | null, ids: uuid[] (1 to 1000) }: one sibling group in its new order. A whole-list save (rule 13): ids must be exactly siblingGroup(scope pages, { kind, parent_id })\'s (parent_id ignored for modals), else 409 code list_changed with ids (the list as it is now), and the admin reads it again. Writes sort_order = index only where it changes (one UPDATE ... FROM VALUES; updated_at untouched) and answers { ok: true, changed }.'],
          ['The site', 'routes/siteRenderer.js: GET /p/* and GET /locations/:venueSlug/p/* replace the :pageSlug routes (PREVIEW_ROUTES has the new keys). The path is read from the raw address (req.raw.url, before decoding, the query cut off), so %2F or any % is no page\'s; pathSlugs() then findPageAt() among the bundle\'s pages (the location bundle\'s location_pages for /locations/...). A page at its path is drawn (a built-in page\'s /p/<slug> 302s to its own address, as before). A moved page answers 302 to pagePath() or locationPagePath() with the query kept, and is drawn instead where that is the address asked for, so a copy whose pages carry no path can\'t loop. Else Page not found (renderNotFound(), 404): /p/ alone, 4 parts, an encoded slash. siteDataSvc.js selects parent_id and path in the staging and location page lists; the live lists come from the copy.'],
          ['Publish', 'services/publishSvc.js. PAGE_CONTENT_FIELDS has parent_id and path, so a copy holds each page\'s place. buildPublishSnapshot() sorts pages by sort_order, title, then id (ties are common now that each group counts from 0, and the same rows must give the same copy, or a publish of nothing new adds a History row). diffPages() (changesBetween(), the change list and a History row\'s changes) through pageDiffers(), which leaves path out: a page whose parent_id changed is <Page "X"> moved to <address> (kind changed, with its ref); pages whose only change is sort_order make one entry per scope, Page order (<Location>: page order; no ref, no blocks changed); a page whose only change is its path (a page above it moved or was renamed) is left to that page while it is listed, but when the page it sits inside is in neither copy (a draft both times) it is listed as <Page "X"> now at <address> (kind changed, with its ref), or the live address would go stale with nothing to publish. changesBetween() takes venueSlug ({ [venue id]: slug }, from venueMaps()) for a location page\'s address. publishChanges() (Show changes) gives live_path and staging_path through pagePath() and locationPagePath().'],
          ['Roll back', 'planRestore() settles each scope\'s tree with settlePages(rows, { prefer: the version\'s page ids as written }). rows: the version\'s pages, parent_id mapped through the ids the restore gives (newPageId() may give a new one; a parent the version lacks, a draft then, is staging\'s page with that id where it is kept), and the kept pages with their staging parent_id under any new slug. settlePages() keeps each parent where the rules allow; where they don\'t (the parent gone, a modal or built-in page, the page one itself, a loop, deeper than 3) it moves a page to the top level, one not in prefer where there is one (a kept draft before a version\'s page), in id order, so the same rows give the same answer (Put live now makes the plan twice and compares). Returns { parent, path, moved }. Each write\'s page then carries the settled parent_id and path (plan.places), so applyRestore(), replacedPages(), liveTarget() and Put live now\'s copy read one value; plan.moved lists the kept pages it moves. applyRestore(): one UPDATE first sets parent_id null on every written page that exists and every moved kept page (so no page passes through a place the trigger refuses on the way to its settled one), then the moves and renames as before, then the writes by the depth of their settled path (parents first), parent_id in the UPDATE and the INSERT. path is never written (pageContent() leaves it out: the trigger\'s), and overwrittenWork() compares parent_id, not path (a derived path is not the operator\'s work). draftsOf(plan, st, live) gives each kept draft path, venue_slug, renamed_to (its new path), moved_to_top and new_path (its path after whenever it changes, also when a page above it moves or is renamed); PublishHistory.jsx draftMove() words them as addresses (a modal by #modal/<slug>).'],
          ['The check', 'shared/publishCheck.js. brokenLink() reads /p/<path> and /locations/<venue>/p/<path> through pathSlugs() and findPageAt() among non-built-in pages: found at its path, or as moved, is not broken (an #anchor is looked for on the page it forwards to); /p/<built-in slug> as before. movedLink(href, unit, site): the new address when a link goes to a moved page\'s old address, else null. moved_link (warning): has a link that goes to /p/lunch, which now lives at /p/menus/lunch: the old address forwards there, but change the link; for each block link, and for the header\'s and footer\'s own links (tenant_site.header_config and footer_config through linksOf(); only old addresses there, their broken links aren\'t looked for: outstanding 129), placed on section tenant-header or tenant-footer with block_type header or footer and no block id. parent_draft (warning): a published page whose parent isn\'t among the published pages: lives inside "Menus", which isn\'t published: /p/menus shows Page not found while this page is live; in a version\'s check (Put live now: no drafts in the copy) lives inside a page that isn\'t published, with the page\'s address less its last part. publishCheckSvc.js checkBundle() gives page units path (their address) and parent_id, and checkSite() header, tenantDrafts and venueDrafts (the pages that don\'t go live).'],
          ['storeSetup.js', 'Kitchen area: the New location wizard\'s copy of a location (Like a venue you have) copies its pages one depth at a time (the depth from path, 1 to MAX_PAGE_DEPTH), so each parent is in, its new id in s.ids, before the pages inside it (copyTable() remaps parent_id); the table works the paths out again. Built-in pages are not copied, as before.'],
          ['Admin: the keys', 'components/website-builder/pages/shell.js. A page or pop-up (kind modal) opens as its own section: tenant-p:<id> for the group\'s, p:<id> for a venue\'s (pageItemKey(), pageItemId()). All pages and All pop-ups are tenant-pages or pages and tenant-modals or modals (listKey()); Home is tenant-page, a venue\'s own page page. isBuilderKey() is the one test for a Page builder key (?section on the wrong page). sectionOf(section, page): ?section=tenant-pages|pages&page=<id> (the check\'s Go to and Pepper\'s links, pop-ups too) opens that page\'s own section, with the block target. PagesShellContext: open(key, { guard, made }), startNew({ tenant, kind, parentId }), creating and doneCreating(), ask and setAsk (a new page\'s brief for Pepper), made (a page just made, so its editor doesn\'t read it as gone), hideList(on) and listAway (the list of pages, LIST_PX wide, makes way while a block\'s settings are open and there is no room for both).'],
          ['Admin: the list', 'pages/PagesRail.jsx, on the left of components/website/builder.jsx. Pages: Home (Its own page for a venue), then pageTree() of the scope\'s pages, built-in included, indented 12 px a level, Draft under a draft\'s title, a page with pages inside with a chevron, All pages, New page (Manage); branches are closed unless they hold the open page, and opening a page drops the hand toggles of the pages above it. Pop-ups: each modal in siblingGroup() order, All pop-ups, New pop-up. With several venues a choice above it (pages-of-site, pages-of-venue) says whose pages it lists: the website\'s [website-pages, tenant] or the venue\'s in the bar at the top [website-pages, <venue id>], never the last venue\'s while it loads; a failed read says why with Try again; a venue not set up shows its card (VenueSetUp.jsx) and no pages. With one venue the list is the group\'s pages only (that venue\'s own pages are not reachable from it: outstanding).'],
          ['Admin: a page', 'pages/PageEditor.jsx (React.lazy, keyed per page). PageHead (pages/pageForm.jsx): the title, Draft or Built in, a summary line (addressOf(): pagePath(), locationPagePath() or #modal/<slug>, and the pages it sits inside). Details opens a window (page-details): title, Address (AddressField), How it opens (a pop-up is off with nestingProblem()\'s reason while pages sit inside), Inside another page (InsideField: parentChoices(), each with its trail and the address it would give, and why when none fits), Goes live when you next publish (is_published), On Google and in shared links, HTML while it has no blocks. Closing it with changes asks; a save closes it only when nothing was typed since. New page inside while depth allows; Delete (ConfirmDelete; none while pages sit inside, with a line in Details, and none for built-in pages). PATCH sends parent_id only when it changes (null for a modal), so a plain save doesn\'t move a page last. A new slug or a move of a page with pages inside says so before saving (with a new slug: the pages inside forward, its own old address goes nowhere). A page deleted elsewhere stays on screen read only with Go to All pages. View: every part of the builder keeps to it by itself (PageEditor\'s Details opens read only; the builder shows the page and changes nothing, so Computer, Phone and Blocks still work). A failed read of the pages: why, with Try again.'],
          ['Admin: All pages, All pop-ups', 'pages/PageLists.jsx (React.lazy). The tree with the kit\'s SortableRows once per parent, nested in the parent\'s row, so a drag stays among siblings and a parent drags with its pages; locked without Manage (the row\'s button is Open for View). A drop sends PATCH /pages/reorder and sets the cache at once; a refusal shows its reason and draws the list afresh as the server has it. NewPageWindow (title, Address, which follows the title through slugFrom() until someone types one, Inside, Goes live, the Pepper brief): on create the row goes into [website-pages, scope], the brief to the shell, and the page\'s own section opens without the leave question. useScopePages(), addressOf(), addressInside(), pagesInside(), PageHead, AddressField, InsideField and PageSeoFields are in pages/pageForm.jsx.'],
          ['LinkPicker.jsx', 'One of four kinds (KINDS): A page of yours, A web address, Phone, Email; it opens on the kind of the link there is, with it in the box. A page: Your pages, then Pages of <venue> for the venue being edited, in pageTree() order, indented by depth (their anchors one more), On this page (left out with currentLabel: null in the context) and Pop-ups (left out with popups: false). pageHref() through pagePath() and locationPagePath(). summarise() and missingAnchor() find a page as the site does (findPageAt()): a link to an old address reads <title> (old address), with where it lives now and Use the new address.'],
          ['Tests', 'shared/test/pageTree.test.mjs; shared/test/publishCheck.test.mjs (nested links and old addresses, moved_link in blocks and in the header and footer, parent_draft); api/test/website-nested-pages.test.mjs (each refusal through the API, a rename and a move reaching the pages inside, delete with pages inside, the slug words, the reorder, the site at /p/a/b and /locations/v/p/a/b, the 302 with its query, a trailing slash, %2F and 4 parts 404, a built-in slug, the sitemap, a plain-SQL 4th level); api/test/website-nested-restore.test.mjs (the change list, Copy to staging bringing a tree back, the settled cases, Put live now\'s copy matching staging, a version from before nesting); api/test/website-publish-check.test.mjs; api/test/store-openings.test.mjs (pages copied parents first); api/test/reports-content.test.mjs. The fixture (api/test/support/fixtures/website.mjs) makes a page inside the about page and a reorder, so the cross-tenant sweep replays both as tenant B.'],
        ]}
      />

      <H3>Template &amp; theme structure</H3>
      <Code>{`api/src/views/site/
├── shared/
│   └── head.eta            ← converts theme JSONB → CSS vars
├── not-found.eta            ← 404 for missing / unpublished sites
└── templates/
    ├── classic/             ← warm, traditional layout
    │   ├── index.eta  menu.eta  page.eta
    │   └── partials/{header,footer}.eta
    └── modern/              ← full-bleed editorial layout
        ├── index.eta  menu.eta  page.eta
        └── partials/{header,footer}.eta`}</Code>
      <P>
        Both templates consume the same CSS custom properties
        (<Mono>--c-*</Mono> colours, <Mono>--f-*</Mono> fonts, <Mono>--r-*</Mono> radii,
        etc.) emitted by <Mono>shared/head.eta</Mono>. A theme change applies regardless
        of which template the tenant picks.
      </P>
      <InfoBox type="tip">
        To add a new theme knob: update <Mono>ThemeSchema</Mono> in
        <Mono>routes/website.js</Mono>, <Mono>STANDARD_LOOK</Mono> and <Mono>lookLines()</Mono> in{' '}
        <Mono>shared/brandLook.js</Mono>, and the CSS-variable block in
        <Mono>shared/head.eta</Mono> together (and <Mono>change_look</Mono> in{' '}
        <Mono>ai/tools/brand.js</Mono> for Pepper to change it).
      </InfoBox>

      <H3>Pepper and the brand</H3>
      <P>
        <Mono>api/src/ai/tools/brand.js</Mono> (area <Mono>brand</Mono>, module website) covers Brand &amp; theme
        and Look and layout, through the pages&apos; own routes as the person. Its rules are{' '}
        <Mono>shared/brandLook.js</Mono>, which the two pages read as well: the seven colours and{' '}
        <Mono>colourProblems()</Mono>, <Mono>STANDARD_LOOK</Mono>, <Mono>READY_LOOKS</Mono>, the five spaces,{' '}
        <Mono>lookColumns()</Mono> (what a save writes, the older colour and font columns too),{' '}
        <Mono>ownLookCopy()</Mono> and <Mono>changeTheme()</Mono>, which changes part of a theme, keeps the rest
        (a theme is saved whole) and says what changed in words.
      </P>
      <DataTable
        head={['Tool', 'Does', 'Detail']}
        rows={[
          ['brand_look (read, website view)', 'The group\'s brand or a venue\'s own look in words', 'Name in use, tagline, pictures by their Media names, every line of lookLines(), hard_to_read, venues with a look of their own, what waits for Publish, the fonts (the group\'s own first) and READY_LOOKS'],
          ['change_brand (confirm, reversible)', 'Name, tagline, logo, browser icon, sharing picture', 'A picture is { attached }, { media } or { remove }: found by name (attachedPictures(), mediaPictures() in tools/util.js, make_picture\'s too). pictureUrl() puts an attached one in the Media library on Confirm (callApi() with file, POST /api/media/items/upload), unless the same file (hash) is there already'],
          ['change_look (confirm, reversible)', 'Colours, fonts, sizes, corners, picture behind the page, page width, side and section spaces', 'start_from: standard or a READY_LOOKS key, then what else was given. A font must be on the list or the group\'s own. The card warns with colourProblems() when a colour changes'],
          ['set_own_look (confirm, reversible)', 'Gives a venue its own look, or takes it back', 'ownLookCopy() of the group\'s brand; needs two venues. Undo of giving puts back what an earlier look of its own had left in the row'],
        ]}
      />
      <P>
        Undo (<Mono>putBack()</Mono>) writes the old columns back, and refuses when they aren&apos;t what the
        change saved. A venue with no look of its own has nothing to change: the tool says to change the
        group&apos;s, or to give it one first; naming a group&apos;s only venue is the group&apos;s brand. A login
        limited to certain venues has View at most, so it reads and never gets a card. Tests:{' '}
        <Mono>api/test/pepper-brand.test.mjs</Mono>, <Mono>shared/test/brandLook.test.mjs</Mono>.
      </P>

      <H3>Pluggable storage</H3>
      <P>
        <Mono>src/services/storageSvc.js</Mono> exposes a single{' '}
        <Mono>getStorage().put(tenantId, kind, ext, mimetype, buffer)</Mono> contract.
        Driver is selected via <Mono>STORAGE_DRIVER</Mono> env var.
      </P>
      <DataTable
        head={['Driver', 'Behaviour', 'Env vars']}
        rows={[
          ['local (default)', 'Writes to UPLOAD_DIR. Served at /uploads/* by @fastify/static.', 'UPLOAD_DIR'],
          ['s3',              'Writes to any S3-compatible bucket. Lazy-imports @aws-sdk/client-s3 (optionalDependencies).', 'S3_BUCKET, S3_REGION, S3_ENDPOINT (opt., DO Spaces / R2), S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_PUBLIC_URL_BASE, S3_FORCE_PATH_STYLE'],
        ]}
      />
      <InfoBox type="warn">
        Switching driver mid-flight <strong>orphans existing upload URLs</strong>.
        Migrate files between backends first if needed.
      </InfoBox>

      <H3>The site and the builder: one rule each</H3>
      <P>
        The site draws blocks with Eta partials (<Mono>api/src/views/site/blocks/</Mono>) and the page
        builder with React canvases (<Mono>admin/src/components/website-builder/canvas/</Mono>). Where both
        need a rule it lives in <Mono>shared/</Mono> and the partials get it as <Mono>it.siteBlocks</Mono>{' '}
        (<Mono>SITE_BLOCKS</Mono> in <Mono>routes/siteRenderer.js</Mono>, added to every render by{' '}
        <Mono>renderSite()</Mono>). Website builder steps B1 and B2 (<Mono>docs/WEBSITE_BUILDER.md</Mono>).
      </P>
      <DataTable
        head={['Piece', 'What it does']}
        rows={[
          ['it.siteBlocks', 'headingLayout, styleString (shared/headingBlock.js), ctaLayout (shared/ctaBlock.js), blockStyle, blockClass, blockBaseCss, siteColours, onColour, whiteWords, INK, UNSTYLED_BLOCKS (shared/blockStyle.js), googleFontsUrl, allergenKey, shopInk, menuItemPrices, menuCurrency (shared/menuBlock.js), sanitizeAnchorId, resolveBlockAnchor, claimAnchor (shared/blockAnchors.js), findUsContent, contactHasContent, contactSocials, SOCIAL_LABELS (shared/placeBlocks.js), siteLink, scriptJson (shared/links.js), faqAnswerLines, faqPageSchema (shared/faqBlock.js), siteLanguage (shared/siteConfig.js), themeFontName (shared/fonts.js), pagePath (shared/sitePages.js: the footer\'s legal links and the cookie banner\'s link, at a page\'s path).'],
          ['shared/blockAnchors.js', 'ANCHOR_FALLBACK (reservations_widget reservations, opening_hours hours, find_us find-us, contact contact), sanitizeAnchorId(raw) (letters, digits, - and _, at most 60), resolveBlockAnchor(type, data), claimAnchor(used, id) (the first to ask keeps the id; \'\' after). blockRegistry.js re-exports the first three for the builder. Tests: shared/test/blockAnchors.test.mjs.'],
          ['shared/menuBlock.js', 'menuItemPrices(item, menu, { currency, hidePrices }) -> { price, groups: [{ name, options: [{ label, price }] }] }: the headline price ("from" when the options set it, a combo through comboMenuPrice) and the option groups, from orderPricing.js (itemChoices, fromPrice, priceVaries, optionPriceText, formatPence), so the menu\'s hide unpriced / zero-priced settings apply. menuCurrency(menu, pageVenue, venues): the menu\'s venue\'s currency, else the page\'s venue\'s, else the first venue\'s, else GBP. Used by menu_inline.eta and MenuInlineCanvas (which reads [\'venues\'] for the currencies). Tests: shared/test/menuBlock.test.mjs.'],
          ['shared/placeBlocks.js', 'findUsContent(config, data) -> { addressLines, showAddress, showPhone, showEmail, directionsHtml, directionsUrl, mapsSrc, has }: what Find us shows (has is false when every part is hidden or empty). contactHasContent(config): a phone, an email or a social link. contactSocials(config) -> [{ key, label, url }]: the social links the site draws, in SOCIAL_LABELS order, each through siteLink() (a refused one is left out); contact.eta and the builder\'s Contact block both list them from it. hasText(html) (a cleared rich text field, <p></p>, is empty), mapsEmbedSrc(raw) (the src out of a pasted iframe, &amp; decoded; only a web address through webLink(), else null), directionsUrl(c) (the address, else the coordinates), SOCIAL_LABELS. Used by find_us.eta, contact.eta and canvas/dataBlocks.jsx. Tests: shared/test/placeBlocks.test.mjs.'],
          ['shared/siteConfig.js', 'mergeLocationConfig(tenantSite, venueConfig) and BRAND_OVERRIDE_FIELDS: a location\'s config laid over the tenant site. siteDataSvc.js draws location pages (and a one-location group\'s tenant pages) with it; PageBuilder.jsx builds the canvas\'s config with it, so a block previews with what the site will use. SITE_BANNER_FIELDS (banner_enabled, banner_text, banner_link_url, banner_link_text, banner_severity: the one list of the emergency banner\'s columns), BANNER_SEVERITIES (info, warn, alert: the route\'s and Pepper\'s enum, the admin\'s chips) and siteBanner(tenantSite) -> null or { text, severity, link_url, link_text } (off or no words: null; an unknown severity: info). Tests: shared/test/siteConfig.test.mjs.'],
          ['it.anchorsUsed', 'A Set made per render by renderSite() and shared by every include ({...it, block}); each pop-up (shared/modals.eta, drawn from head.eta before the body) gets its own. renderer.eta draws the partial first (include(\'./\' + t, it), types listed in _TYPES) and claims the block\'s anchor only when the output isn\'t blank; tabs.eta claims a tab\'s span id. Both use claimAnchor(), so the first on the page keeps it. Partials write no id of their own.'],
          ['it.faqSchema', 'A list made per render by renderSite() (as anchorsUsed): blocks/faq.eta pushes its questions, shared/chrome_footer.eta (the end of every page) writes one FAQPage JSON-LD from faqPageSchema(). shared/modals.eta passes faqSchema: null, so pop-ups add nothing; a render without renderSite() (the block preview) has none.'],
          ['Empty blocks', 'find_us, contact, opening_hours and reviews_band render nothing when they have nothing to show (an _has test round the section). reviews_band\'s note to the operator shows only with it.blockPreview. find_us and contact take _has from shared/placeBlocks.js. The canvas shows EmptyPanel with offSite ("Not shown on your site until then", or "Not shown on this page" for hours with no location; canvas/LiveBlockFrame.jsx).'],
          ['it.requestPath, head.eta', 'baseCtx() sets requestPath (the address without its query or a trailing slash). head.eta: canonical and og:url are siteUrl + requestPath; the title is an extra page\'s own meta_title as typed, else the page\'s own (an extra page, kind custom or page, "Title – Site"; a location "Venue – Site"), then meta_title, then the site name. An extra page\'s meta_description and og_image_url win over the site\'s; og:image is made a full address (a /uploads/ path gets siteUrl); robots noindex for staging, the block preview and a page with noindex (the loyalty page\'s own noindex only when not already written). <html lang> and og:locale come from siteLanguage(config.language). analyticsOn (const analyticsOn = !it.isStaging && !it.blockPreview) is the one decision on GA4 and the Meta pixel: both blocks need it and their ID in config, so staging (baseCtx() isStaging: the staging- address; a custom domain never) and the block preview run neither, and the cookie banner still shows on staging. No other template writes tracking code (website-banner-live.test.mjs walks views and assets). The emergency banner is it.banner (bundle.banner, null when off), its link through siteLink(); the block preview draws none. collectBlockFonts walks home, location, page and modal page blocks for their own fonts, and loads the theme\'s accent font (themeFonts() in shared/fonts.js) when a block in ACCENT_BLOCKS (menu_inline, story_with_stamp, dish_list, hero, order_options, scrolling_text) is on the page, a block\'s data names "@script", or the template is Onethai. The page\'s :root sets --f-heading, --f-body, --f-script (fontStack(), written with <%~ %>: Eta would escape its quotes) and --f-script-style (normal for a handwriting font, else italic).'],
          ['hero.eta', 'The background is the wrapper\'s (data.design, below); the section paints var(--blk-bg, transparent). Words are white when whiteWords(design) (a picture or gradient with no scheme), else the theme\'s or the scheme\'s; the primary button\'s words are var(--c-on-primary, #fff). New heroes and the templates\' start with HERO_DESIGN (blockRegistry.js), the primary to accent gradient. Full height is 100vh in both. Every style is heroLayout(data) in shared/heroBlock.js, as HeroCanvas; the words in <em> are drawn by HERO_ACCENT_CSS from the heading\'s own --hero-em-font, --hero-em-style and --hero-em-colour. A font the hero names is loaded by its own link (googleFontsUrl(h.fonts)).'],
          ['blockTree.js', 'copyOfBlock(block): a deep copy with fresh ids and no anchors (cloneWithFreshIds(block, { clearAnchors: true })); duplicateBlock(tree, id, copy) puts it after the original at any depth, and PageBuilder selects it.'],
          ['canvas/BlockInserter.jsx', 'The "+" of a gap (24 px high, always there, with its words on either side of the selected block) and the dashed box of an empty column, tab or page end. Both call openPicker({ nested, onPick }) from BlockAvailabilityContext. offeredBlocks(hidden, nested): never a block the page can\'t use, and no Columns or Tabs inside a column or tab. The window is BlockPicker.jsx; findBlocks() (builderWords.js) ranks: the name, names that start with it, a word of the name, another word for the block (its old name too), then its line. Enter adds the best match while searching.'],
          ['LinkPicker.jsx', 'missingAnchor(href, ...): the anchor a #x, /#x, /p/<path>#x or #modal/slug:x link names when no block on that page has it (collectAnchors(), which follows ANCHOR_FALLBACK). Not judged: #x in the header and footer (currentBlocks empty) and built-in pages. Order online is listed once (the fixed row only while there is no system order page). PageBuilder passes currentPath (/, /locations/slug, pagePath() or locationPagePath(): /p/<path>, /locations/slug/p/<path>; #modal/slug; null on built-in pages) and the live currentBlocks in the picker\'s context, so a link to the page being edited is judged against the blocks on screen. The list opens upward when there is more room above.'],
        ]}
      />
      <P>
        Tests: <Mono>api/test/website-site-matches-builder.test.mjs</Mono> (the hero gradient, empty blocks,
        one id per page, a pop-up that takes none of the page&apos;s anchors, tab anchors, an extra page&apos;s title,
        canonical and font, a euro location&apos;s menu prices and title).
      </P>

      <H3>The Look tab: data.design and the block wrapper</H3>
      <P>
        Website builder step D1 (<Mono>docs/WEBSITE_BUILDER.md</Mono>). Every block but the header and
        footer (<Mono>UNSTYLED_BLOCKS</Mono>) can carry <Mono>data.design</Mono>, the same shape for every
        block, nested ones too. It is <Mono>design</Mono>, not <Mono>style</Mono>: four blocks already use{' '}
        <Mono>data.style</Mono> for their own look. One implementation, <Mono>shared/blockStyle.js</Mono>,
        used by <Mono>blocks/renderer.eta</Mono> on the site and <Mono>DesignWrap</Mono> in{' '}
        <Mono>canvas/BlockNode.jsx</Mono> in the builder; the panel is <Mono>canvas/DesignPanel.jsx</Mono>,
        the Look tab of <Mono>canvas/BlockInspector.jsx</Mono> (What it says, Look with the width, More with the
        link&apos;s name). &quot;As usual&quot; there is a setting left out.
      </P>
      <DataTable
        head={['Part', 'Detail']}
        rows={[
          ['Shape', '{ scheme: light | dark | brand | accent, bg: { type: colour, colour } | { type: gradient, from, to, angle (0 to 315 by 45) } | { type: image, image_url, focal: [x, y] 0 to 1, overlay: { colour, opacity 0.05 to 0.9 } }, space: { top, bottom, mobile: { top, bottom } } (steps 0 to 5), visibility: { devices: [desktop] or [mobile] } }. Colours are theme roles or #rrggbb. normaliseDesign() drops anything else; a picture not picked yet ({ type: image, image_url: null }, kept by the panel while Picture is chosen) draws nothing; both devices is no visibility.'],
          ['blockStyle(design, colours)', '{ css, attrs }. A scheme sets --c-bg, --c-surface, --c-text, --c-muted, --c-border, --c-primary, --c-accent and --c-on-primary from schemeColours() (worked out from the theme\'s colours with themeKit\'s contrast(), so the words and buttons read), plus color and background. A background paints the wrapper (backgroundCss(): a picture is url("...") X% Y% / cover with the shade as a linear-gradient layer over it; backgroundImageUrl() takes a site path or a web address through typedLink() and refuses anything that could end the url()). Either sets --blk-bg: transparent, so a section with its own background lets the wrapper show. Spacing sets --blk-pt-d / --blk-pb-d / --blk-pt-m / --blk-pb-m (var(--boxed-step-N), 0px). attrs: data-bg (scheme, colour, gradient, image) and data-hide (the device it is hidden on).'],
          ['blockBaseCss({ preview })', 'Once per page: head.eta on the site, ThemeFrame.jsx with preview in the builder. .blk resets every --blk- variable to initial (a block inside a designed container starts from the theme) and sets --blk-pt / --blk-pb from the desktop values. The site: at 700 px or less (MOBILE_MAX) the phone values win and data-hide="mobile" is display:none; above, data-hide="desktop" is. The builder: [data-preview="mobile"] takes the phone values, and a block hidden on the device previewed fades to .35 (never hidden, so it can be selected), with a note (.blk-note).'],
          ['Partials', 'Section padding is padding: var(--blk-pt, Npx) 0 var(--blk-pb, Npx), each with its old value as the fallback; sections with a background of their own use background: var(--blk-bg, <own>). order_options, reviews_band and scrolling_text draw cards and rules with INK (tints of var(--c-text)), so they read on any scheme. Not yet on the variables: divider, online_ordering, empty_state.'],
          ['Words on colour', 'onColour(design): a Dark, Brand or Accent scheme, or a picture or gradient with no scheme (ctaBlock.js picks the CTA strip\'s words and main button from it). whiteWords(design): a picture or gradient with no scheme; the hero writes in white then. designContrast(design, colours, type) is the panel\'s warning under 4.5: the scheme\'s text (white for WHITE_WORD_BLOCKS, hero and cta_strip, when whiteWords) on the colour, a gradient at its middle; null for a picture.'],
          ['withPicture(design, url)', 'A picture background: a first picture centred under a 40% black shade, a new one keeping the old focal point and shade. Used by the panel, the hero\'s picker on the canvas and a picture file dropped on a hero (PICTURE_PATCH in PageBuilder.jsx).'],
          ['siteColours(config)', 'The theme\'s seven colours with their defaults: the one resolution head.eta, canvas/themeResolver.js and the schemes use.'],
          ['Defaults and bands', 'DEFAULT_GRADIENT (primary to accent, 135: a new gradient and HERO_DESIGN in blockRegistry.js), DEFAULT_SHADE (black at 0.4: a first picture), BAND (the colours order_options and reviews_band draw with, partial and canvas). Light sets --c-on-primary: initial, so a Light block inside a coloured one goes back to the page\'s button ink (var(--c-on-primary, #fff)). backgroundImageUrl() writes brackets, quotes and spaces as %-codes.'],
          ['Live frames', 'Blocks drawn by the site in a frame (canvas/LiveBlockFrame.jsx: reviews band from the list, online ordering, loyalty card, AI chat, Guestplan) follow the builder\'s preview, not the frame\'s width: PageBuilder provides PreviewModeContext, the frame\'s address ends #desktop or #mobile, block_preview.eta sets data-preview on its html from it, head.eta uses blockBaseCss({ preview: true }) and renderer.eta writes no data-hide there (the builder fades the frame itself).'],
          ['Generic padding', 'section.block { padding: var(--blk-pt, var(--sy)) 0 var(--blk-pb, var(--sy)) } (var(--sy-m) at 700 px and below) in head.eta and ThemeFrame.jsx: a section with no padding of its own (online ordering, empty states) takes Spacing too. divider.eta and DividerCanvas split their size above and below on the variables.'],
          ['Templates', 'onethai/partials/styles.eta (and ThemeFrame\'s onethaiCss) declares its colour names (--plum, --ink, --paper and the rest) again on .blk[data-bg="scheme"], so its headings follow a block\'s scheme; its alternating cream band skips wrappers with data-bg, and #booking:not([data-bg]) keeps a Design background.'],
          ['Migration 333', '333_website_block_design.sql converted the old options into data.design wherever blocks are stored (home_blocks, published_snapshot, page_blocks, website_pages.blocks; inside columns and tabs too) and removed them: text, tabs and columns background (surface: a surface colour, accent: the Accent scheme); heading background (a colour); order_options (default dark), reviews_band, scrolling_text and cta_strip (default primary) bg_style (primary: Brand, accent, dark, surface or light: a surface colour); hero bg_style, image_url, overlay_opacity (a picture with a black shade at the old opacity, 0.4 when unset; no picture or gradient: the primary to accent gradient; surface; transparent: nothing). Tests: api/test/website-block-design.test.mjs runs its function on sample blocks.'],
          ['Tests', 'shared/test/blockStyle.test.mjs; the design test in api/test/website-site-matches-builder.test.mjs (the wrapper, its variables, data-hide, the anchor on the wrapper, a refused picture).'],
        ]}
      />
      <P>
        Step D2 adds three parts to the shape, the same rule for the site and the builder. The
        wrapper writes variables and names what is set in <Mono>data-set</Mono>; page-wide rules in{' '}
        <Mono>blockBaseCss()</Mono> (<Mono>designCss()</Mono>) reach the block&apos;s headings, words, links
        and buttons with <Mono>!important</Mono>, over the partials&apos; own inline styles, so no partial
        changed beyond marking its buttons <Mono>data-btn</Mono> (<Mono>data-btn=&quot;2&quot;</Mono> an
        outline button: hero, cta_strip, loyalty_cta, promo_cta, find_us, allergens, and their canvas
        twins).
      </P>
      <DataTable
        head={['Part', 'Detail']}
        rows={[
          ['colours', '{ heading, text, link, button: { bg, fg }, card }, each a theme role or #rrggbb. heading sets --blk-heading (data-set heading), link --blk-link (link: a:not([data-btn])), button --blk-btn-bg and --blk-btn-fg (fg left out: inkOn() of the button colour; data-set button). text sets --c-text, --c-muted (72% of it) and color, so the partials that use the theme variables follow; never a variable set to itself (Text leaves --c-text alone, Muted leaves --c-muted), which would be invalid and lose the colour. card sets --blk-card, which BAND.card reads. A scheme starts --blk-heading, --blk-link and the button at its own colours, so blocks inside it don\'t take an outer block\'s.'],
          ['type', '{ heading: { font, size sm..xl (HEADING_SIZES, clamp()), weight 400..900, case none | upper }, text: { font, size sm..xl (TEXT_SIZES) } }. A font is a theme key (@heading, @body, @script) or a font in shared/fonts.js (blockFont()). It is written as --blk-hf / --blk-tf, which the hfont and tfont rules read, and as --f-heading / --f-body for the partials\' own var(--f-...), except where that would set a variable to itself (@heading for headings) or two to each other (@body for headings with @heading for text). data-set flags: hfont, hsize (h1 and h2), hweight, hupper or hcase, tfont, tsize (p, li, blockquote, dd, dt, figcaption, td, th). designFonts(design) lists the Google Fonts to load: renderer.eta writes a stylesheet link before the wrapper, DesignWrap uses useBlockFont(). OWN_FONT_BLOCKS (hero, heading, cta_strip, scrolling_text) keep their fonts in Content: the panel shows a note instead of Type.'],
          ['box', '{ border: { width 1, 2, 4 or 8, colour (border when not given) }, radius none..lg (RADII; anything but none adds overflow: hidden), shadow sm..lg, width narrow 720 | medium 960 | wide 1200 (max-width: min(Npx, calc(100% - 2 * var(--boxed-pad, 16px))), centred), min_height sm 240px..screen 100vh (the wrapper becomes a centred flex column, display: flex inline, which is why the page-wide data-hide rules are display: none !important) }. The panel calls width Largest width (No limit, 720, 960, 1200 px) and min_height Minimum height (Short, Medium, Tall, Full screen).'],
          ['designContrasts(design, colours, type)', '[{ part, what, ratio }] for each pair set that can be measured: words (only once a scheme, background or text colour is set), headings, links (against the block\'s background), button words (against the button). Pictures are skipped. The panel warns under MIN_CONTRAST (4.5, shared/blockStyle.js) next to the part; the check before publishing lists them (code contrast). designContrast() is its words entry.'],
          ['data.css_class', 'Its settings, More. blockCssClass(raw): up to 3 names, each starting with a letter, letters, digits, - and _, at most 40 characters, none starting blk- (the site\'s own). renderer.eta and DesignWrap add it to the wrapper\'s class.'],
          ['Tests', 'shared/test/blockStyle.test.mjs (D2 parts), api/test/website-publish-check.test.mjs (the published wrapper: class, data-set, variables, the font link and the page-wide rule).'],
        ]}
      />

      <H3>Links on the site, and the booking widget&apos;s address</H3>
      <P>
        Every link a tenant types (block buttons, header and footer menus, order cards, the banner,
        social links, the widget&apos;s confirmation buttons) is drawn through <Mono>siteLink()</Mono>{' '}
        (<Mono>shared/links.js</Mono>, rule 18) and falls back to <Mono>#</Mono> when refused. Anything
        put inside a <Mono>&lt;script&gt;</Mono> goes through <Mono>scriptJson()</Mono>, never a bare{' '}
        <Mono>JSON.stringify()</Mono>, which lets a value end the script.
      </P>
      <DataTable
        head={['Piece', 'What it does']}
        rows={[
          ['siteLink(text)', 'Takes #anchor (and #modal/slug:anchor), /path, a web address (a bare example.com gets https://), mailto: and tel:. Spaces in a tel: number are dropped and in a mailto: written %20. Refuses javascript:, data:, vbscript:, //host, and any < > " ` or backslash. Returns the link or null. The partials (hero, promo_cta, header, footer, order_options, contact, head.eta\'s banner), shared/ctaBlock.js, contactHasContent() and LinkPicker.jsx use it.'],
          ['scriptJson(value)', 'JSON.stringify with every < written as \\u003c, so </script> or <!-- in a value can\'t end or change the script. Used by reservations_widget.eta, head.eta\'s ld+json and gallery.eta.'],
          ['The widget\'s address', '/reservations/:venueId and /reservations/tenant/:tenantId take their look and confirmation from query parameters that anyone can write. Values for the page\'s script go through scriptJson. Fonts are used only when they are in the widget\'s own list (_FONT_WEIGHTS). confBody goes through confirmHtmlFromAddress() in siteRenderer.js, which keeps p, br, strong, b, em, i, u, ul, ol, li, h2 to h4 and a (its href, &amp; decoded, through siteLink, opening in a new tab) with no attributes, draws a div as a p, an h1 as an h2 and an h5 or h6 as an h4, and leaves out other tags while keeping their text. A confBody that is exactly the tenant\'s saved confirmation_body_html (isSavedConfirmText(), the Share & embed link copies it into the address) is the saved text: the page uses that as written, as on the tenant\'s own site. ctas keep only links siteLink takes. Merge field values ({{guest_name}} and the rest) are HTML-escaped before they go in.'],
          ['On the way in', 'routes/website.js: social_links values go through typedLink() then webLink() (a bare instagram.com/name is saved with https://; anything else gives a 400). banner_link_url, widget_settings.confirmation_ctas[].url and a document_url pass SiteLinkSchema (siteLink()); a gallery image_url and a menu file_url too, and must not be empty. widget_settings lists confirmation_heading, confirmation_body_html and confirmation_ctas: before 4 Dec 2026 Zod dropped them (z.object() strips keys it doesn\'t list), so the widget\'s confirmation was never saved.'],
          ['LinkPicker.jsx', 'typedAs(kind, text) on Use it or Enter: a web address through siteLink() (a bare one gets https://), a phone number as tel:, an email as mailto:; anything else is refused in words. A saved value siteLink refuses says so under the box.'],
        ]}
      />
      <P>
        Tests: <Mono>api/test/website-links.test.mjs</Mono> (refused on the way in, no refused link on a
        published page, the widget&apos;s address, the widget&apos;s saved confirmation),{' '}
        <Mono>shared/test/links.test.mjs</Mono>, <Mono>shared/test/placeBlocks.test.mjs</Mono>.
      </P>

      <H3>Page builder: undo, saving and leaving</H3>
      <P>
        Website builder step E1 (<Mono>docs/WEBSITE_BUILDER.md</Mono>). <Mono>PageBuilder.jsx</Mono> keeps the
        page in one history: <Mono>{'{ blocks, showHeader, showFooter, style }'}</Mono>, where style is a
        template&apos;s look not yet saved (<Mono>template_key</Mono>, <Mono>theme_defaults</Mono>), Home only.
      </P>
      <DataTable
        head={['Piece', 'What it does']}
        rows={[
          ['shared/editHistory.js', 'startHistory(present), change(h, next, { merge, now }) (no step when nothing changed; the same merge key within MERGE_MS, 1 s, replaces the last step), undo, redo, canUndo, canRedo, mapHistory(h, fn), HISTORY_LIMIT 100. sameValue compares through stableJson (object keys sorted, as jsonb reorders them), the one in shared/externalSales.js, re-exported. Tests: shared/test/editHistory.test.mjs.'],
          ['setPage / setBlocks', 'Every change goes through change(). patch() (canvas typing) and replace() (block settings) merge by editKey(id, before, after) (shared/editHistory.js): edit:<block id>:<the fields changed>, a data key, one level into a plain object (design.bg), other block keys as @key. Typing in one field keeps one key (one step until a pause); a size then a weight are two steps however quick. The header and footer switches change the flag and the block in one step. remove() shows the block\'s name, deleted, with Undo while the page is as the delete left it (block-deleted, 8 s).'],
          ['savedState, baseline, elsewhere', 'savedState is the record as loaded (EMPTY_BLOCKS when it has none); baseline is what unsaved changes are measured from (the last save, or the record as last loaded); dirty = !sameValue(present, baseline). A record equal to the last one seen (the seen ref) does nothing: an extra page\'s config is a new object every render, and the list isn\'t read again until after onSuccess. A new record: equal to the baseline, or to the page being saved (the saving ref, set in mutationFn, cleared onSettled), nothing; different with nothing unsaved, loaded and the history started again; different with unsaved changes, the banner (Load the saved page, a step; Keep my changes, the baseline moves). The banner (builder-elsewhere) and why a save was refused (builder-refused) sit in the bar, which stays at the top.'],
          ['Save', 'Beside it builder-saved says Saved, Not saved yet, Saving or Not saved: saveState() (the kit\'s) on dirty, which is measured against what was last sent, so what is typed while a save runs reads as not saved. save.mutate(present) sends the blocks, both flags and templateLook(style, tenant theme) (template_key, and theme_defaults merged over the tenant\'s theme as it is at save, deepMergeTheme). onSuccess makes what was sent the baseline, clears the banner when it shows that page, and clears that same style through the history (mapHistory; another template\'s style picked and undone stays).'],
          ['The bar', 'builder-bar in PageBuilder.jsx: the page\'s name and pageSays() (builderWords.js), Undo and Redo, Computer or Phone, Blocks, Ask Pepper, More and Save, the one filled button. Two rows while the builder is narrow. MorePanel (BuilderMore.jsx) holds the header and footer choice (setHeaderMode(), setFooterMode()), the ready-made pages, Go back to the last save, Full screen, the live website and the keys. View sees the page and the list with nothing to change them.'],
          ['Add a block', 'One window for every way in (BlockPicker.jsx): the "+" of a gap or of an empty column, and a block\'s More, call openPicker({ nested, onPick }) from BlockAvailabilityContext; PageBuilder draws it outside ThemeFrame, so the website\'s fonts don\'t reach it. The names, lines, groups and other words for a block are BLOCK_WORDS in builderWords.js (no React: api/test/website-builder-words.test.mjs), read by blockRegistry.js; findBlocks() ranks the search. added() selects the new block, opens its settings and brings it into view, and ignores a tap on the page for 400 ms (the second of a double tap on the window).'],
          ['Templates', 'The window of ready-made pages (ReadyMadePages, BuilderMore.jsx) asks before it replaces blocks and says when the look of the whole website changes (Home). applyTemplate() is one change (blocks, both flags on, style from templateStyle(): Home only, { template_key, theme_defaults }). The canvas previews templateLook(style, brandConfig.theme) over brandConfig (shownBrand) and the block config. Nothing is saved until Save.'],
          ['Keys', 'Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z and Ctrl+Y redo, on the document. Not while typing (typingIn(): a textarea, contenteditable, or an input other than a checkbox, radio, range, button, colour or file) and not while an aria-modal, dialog or alertdialog is open.'],
          ['leaveGuard.jsx', 'Since 23 Dec 2026 only names for the office\'s own guard (components/layout/leaveGuard.jsx: Navigation, The leave guard): useReportUnsaved is useUnsavedWork, useGuard is useLeaveQuestion, useUnsavedCheck() is leaveGuarded(window), for the Publish window\'s note and a roll back. So the website\'s list, the venue in the bar, the menu, the search, a reload and a closed tab all ask about the same thing: PageBuilder, a page\'s details, the new page window and every SaveRow with dirty. useLeaveGuardRoot() and LeaveGuardProvider stay for the kitchen designer and Emails, with nothing to draw. No router blocker: the browser\'s Back leaves without asking.'],
          ['One builder per record', 'components/website/builder.jsx gives a venue\'s own page\'s PageBuilder key={venueId} and a page\'s or pop-up\'s PageEditor a key of its scope and id (its PageBuilder inside), so another record starts a new history instead of reading as saved elsewhere.'],
        ]}
      />

      <H3>Live blocks in the builder</H3>
      <P>
        Blocks whose look comes from live data drawn in the guest&apos;s browser are rendered by the site
        itself in the page builder, not copied in React: <Mono>online_ordering</Mono>,{' '}
        <Mono>loyalty_card</Mono>, <Mono>ai_chat</Mono>, <Mono>guestplan_widget</Mono> and{' '}
        <Mono>reviews_band</Mono> with <Mono>source: 'db'</Mono> (<Mono>PREVIEW_BLOCK_TYPES</Mono> in{' '}
        <Mono>api/src/services/blockPreview.js</Mono>). The other data blocks keep their React canvases
        (inline heading editing).
      </P>
      <DataTable
        head={['Piece', 'What it does']}
        rows={[
          ['POST /api/website/block-preview', '{ block: { id, type, data }, venue_id?, sample? } -> { url } (website view). A signed link (previewLinks.js kind block_preview, 2 hours, payload up to 7000 characters: readLink(kind, token, { max })) carrying the tenant, the site slug, the page\'s venue and the block as the builder has it (saved or not); block JSON up to 4000 characters (422). venue_id and any venue in the block\'s data are checked by refuseOtherTenantsVenues. 422 without a subdomain. In production the url is on https://{slug}.{root}, elsewhere relative (the admin dev server proxies /_preview, /order-api, /loyalty-api, /ai-api, /uploads).'],
          ['GET /_preview/block?t=', 'routes/siteRenderer.js: readBlockPreview(); the draft bundle (loadTenantBundle({ slug, isStaging: true }), loadLocationBundle() for the venue), addLiveData() (ordering venues, promotions, loyalty, gift vouchers), loadReviewsForBlocks() for the block; renders views/site/block_preview.eta. A loyalty card in sample mode also gets sample_vouchers (sampleHeldVoucher()) while Gift vouchers are on. Cache-Control no-store, X-Robots-Tag noindex, CSP frame-ancestors \'self\' + officeOrigin(), helmet\'s X-Frame-Options removed. In production only on the site\'s own host (not staging, not another tenant\'s), and the link\'s tenant must own the slug.'],
          ['views/site/block_preview.eta', 'shared/head (it.blockPreview: analyticsOn false, no cookie banner or emergency banner, noindex), the block through blocks/renderer, <base target="_blank">, and a script posting { type: \'mcrn:block-preview\', height } (the main element\'s height, ResizeObserver + looks for 10 s) to the parent.'],
          ['LiveBlockFrame (canvas/LiveBlockFrame.jsx)', 'Asks for the link 450 ms after the block\'s data settles (query key has the data\'s JSON, keepPreviousData, refreshed every 80 minutes), frames it, sets the height from the frame\'s messages (checked against its contentWindow) between minHeight and maxHeight (then it scrolls inside), a cover until the block is selected (the first tap selects it), and once selected a note and a 48 px Reload. Used by OnlineOrderingCanvas, LoyaltyCardCanvas, AiChatCanvas, GuestplanWidgetCanvas and ReviewsBandCanvas (db source). The file also holds EmptyPanel, the data blocks\' dashed placeholder; it is public in areas.json (the loyalty card\'s canvas sits in a loyalty file).'],
        ]}
      />
      <P>
        What the frame does is real (orders, loyalty sign-ins, chats), apart from the loyalty card&apos;s
        sample. Guestplan&apos;s third-party script only ever runs in the frame, on the restaurant&apos;s own
        address: never inside the admin. Tests: <Mono>api/test/block-preview.test.mjs</Mono>.
      </P>
      <P>
        <strong>The AI chat&apos;s Confirm window</strong> (<Mono>views/site/blocks/ai_chat.eta</Mono>, 16 Dec
        2026). A card waiting for Confirm (an action item with <Mono>status: 'pending'</Mono> from{' '}
        <Mono>/ai-api</Mono>) is a line with Review and confirm in the chat, and opens as a window once a reply
        has finished: after <Mono>send()</Mono>, <Mono>reload()</Mono> and <Mono>decide()</Mono>{' '}
        (<Mono>offerChoice()</Mono>, the newest waiting card; a closed launcher chat waits until it is opened).
        The window (<Mono>.aic-modal</Mono>, z-index 10050) is made by the script and appended to the body, so
        no transformed ancestor can trap its <Mono>position: fixed</Mono>; it copies{' '}
        <Mono>--aic-accent</Mono> from the chat. <Mono>role="dialog"</Mono>, <Mono>aria-modal</Mono>, labelled
        by the card&apos;s title; Tab stays inside, Escape is Back to chat (never Cancel), the page&apos;s
        overflow is hidden while it is open and put back after. The decline reads No, thanks (No, keep my
        booking when the card is <Mono>destructive</Mono>), never a second Cancel. Review fixes (16 Dec
        2026): Confirm and the decline ignore clicks for 500 ms after the window opens (<Mono>openedAt</Mono>,{' '}
        <Mono>SETTLE_MS</Mono>), since the second tap of a double tap on Review and confirm lands on
        Confirm on a phone; <Mono>decide()</Mono> doesn&apos;t reopen the window on success (another waiting
        card stays a Review line until the next reply); <Mono>offerChoice()</Mono> keeps the open card
        (and its error) while it is pending and closes the window when it isn&apos;t, never swapping cards;
        and a refused <Mono>send()</Mono> doesn&apos;t call it. Confirm and the decline post to{' '}
        <Mono>/ai-api/actions/:id/confirm|cancel</Mono> as before; an error shows in the window and the
        conversation is read again, which closes the window when the card is no longer pending. The card
        carries no expiry, so there is no countdown. The chat&apos;s items have{' '}
        <Mono>flex-shrink: 0</Mono>: in the column flex scroll box a card with <Mono>overflow: hidden</Mono>{' '}
        was squashed to its border once the chat overflowed. The partial is rendered on every request, so the
        change reaches live sites without a publish.
      </P>

      <H3>Block colours: theme roles or a custom code</H3>
      <P>
        <Mono>ThemeColourPicker</Mono> (<Mono>components/website-builder/ThemeColourPicker.jsx</Mono>)
        stores a theme role name (<Mono>primary</Mono>, <Mono>accent</Mono>, <Mono>background</Mono>,{' '}
        <Mono>surface</Mono>, <Mono>text</Mono>, <Mono>muted</Mono>, <Mono>border</Mono>) for a
        swatch, or <Mono>#rrggbb</Mono> for a colour of its own (the rainbow swatch, with a code box
        while one is in use; <Mono>allowCustom</Mono> turns it off). The roles' names in the office (Main colour,
        Accent, Page, Cards, Text, Quiet text, Lines) are <Mono>BRAND_COLOURS</Mono> in{' '}
        <Mono>components/website/brandWords.js</Mono>, for this field, <Mono>ColourPicker</Mono> and Brand &amp; theme. Every reader resolves both: a
        role to <Mono>var(--c-*)</Mono> (background is <Mono>--c-bg</Mono>), a code as it is.
        Readers: <Mono>shared/headingBlock.js</Mono> <Mono>roleColour()</Mono>,{' '}
        <Mono>tabs.eta</Mono> / <Mono>tabColour()</Mono>, <Mono>ai_chat.eta</Mono>,{' '}
        <Mono>promo_cta.eta</Mono> / <Mono>promoColour()</Mono> (dark text on a light custom
        background too), <Mono>online_ordering.eta</Mono> <Mono>_colour()</Mono>,{' '}
        <Mono>ordering.eta</Mono> <Mono>boxColour()</Mono>, <Mono>scrolling_text.eta</Mono>,{' '}
        <Mono>footer.eta</Mono> (custom codes since this change; the canvas in{' '}
        <Mono>siteBlocks.jsx</Mono> too) and the booking widget (<Mono>resolveRoleHex()</Mono>,
        in the block and in <Mono>resolveWidgetDefaults()</Mono> in <Mono>siteRenderer.js</Mono>,
        which now also resolves the tenant default confirmation buttons; a role there used to
        reach the page as <Mono>#primary</Mono>).
      </P>
      <InfoBox type="warn">
        A new block colour field that uses <Mono>ThemeColourPicker</Mono> must accept both
        shapes in its SSR partial and its canvas (or pass <Mono>allowCustom={'{false}'}</Mono>):
        a reader that only maps role names silently drops a custom colour on the live site.
      </InfoBox>

      <H3>Theme maker (a picture and words to a theme)</H3>
      <P>
        One look for four designers: Brand &amp; theme (Make it from a picture), the kiosk
        designer&apos;s Brand panel, the menu screen designer&apos;s board panel and the printed
        menu designer&apos;s Page setup (Colours). <Mono>shared/themeKit.js</Mono> holds the
        rules; a <strong>kit</strong> is <Mono>{'{ name, about, colors: { background, surface, text, muted, border, primary, primary_text, accent, accent_text }, fonts: { heading, body, script, display }, shape: square | soft | round, heading_case: upper | normal, source }'}</Mono>.
      </P>
      <DataTable
        head={['Piece', 'What it does']}
        rows={[
          ['normaliseKit(raw)', 'The only way a kit is made: a font that isn\'t a font name (isFontName()) replaced, so a list font or one of the group\'s own stays (only list fonts go into the Google address, kitFontsUrl()), and contrast fixed by readableOn() (moves lightness, keeps the hue): text 4.5 on page and surface, muted 3, primary_text / accent_text 4.5, primary 3 against the page.'],
          ['extractPalette(rgba)', 'A picture\'s main colours from canvas pixels: median cut to 16 boxes, colours closer than 26 merged, see-through pixels (alpha < 128) ignored; [{ hex, share, h, s, l }].'],
          ['kitsFromPalette(palette)', 'Light, dark and bold kits from the palette alone (no AI): used when Pepper isn\'t available and shown at once while it works.'],
          ['websiteThemeFromKit / kioskBrandFromKit / boardFromKit / printFromKit', 'A kit into each designer\'s own settings, keeping everything a kit doesn\'t cover (background picture, spacing, logo...). Website: the primary carries white button text (head.eta .btn) and stands out 3:1 from the page when any shade can (websitePrimary()). Board: a light kit gets a deep background with words at 7:1. Print: inks readable on the paper (PRINT_PAPER) at 7 / 4.5; a dark brand\'s ink is its page colour.'],
          ['brandKit(site)', 'The kit a new guest design starts from, or null when the group has set no colour and no font (the design\'s own standard look stands in). useBrandKit() in the office; on the API with brandSite(tx, tenantId, venueId) (services/themeColours.js). voucherLookFromKit(kit) is the gift voucher card\'s.'],
          ['shared/colour.js', 'The colour rules on their own (contrast, inkOn, readableOn, mix...), with no imports, so the scripts a guest\'s browser loads can use them (/order-api/colour.js, /voucher-api/colour.js). themeKit.js hands them on.'],
          ['kitFrom*(current) / kitFromCurrent(target, current)', 'A designer\'s current look as a kit, sent to Pepper so "make it warmer" starts from it.'],
        ]}
      />
      <P>
        <Mono>POST /api/ai/themes</Mono> (<Mono>routes/themes.js</Mono>, under /api/ai for the longer
        proxy timeout): body <Mono>{'{ target: website | kiosk | board | print, prompt, image: { media_type, data (base64) }, palette: [{ hex, share }], current, like, count (1-4) }'}</Mono>,
        answer <Mono>{'{ kits, notes }'}</Mono>. Needs Pepper (ai_assistant view, staff_enabled, a key)
        and Manage on the target&apos;s page (<Mono>TARGET_MODULE</Mono>: website, pos_setup, screens,
        menus). The picture is checked by its bytes (<Mono>detectFile()</Mono>, 5 MB) and never stored.{' '}
        <Mono>services/themeAi.js</Mono> <Mono>suggestThemes()</Mono>: one call to the main model with the
        picture, the measured colours (exact, so the model doesn&apos;t guess them), the brand name,
        current / liked kits; structured output (<Mono>THEMES_SCHEMA</Mono>, every property required,
        fonts as enums), falling back to plain JSON if the schema is refused; counted with{' '}
        <Mono>addUsage()</Mono> (channel staff_chat, the person&apos;s daily share); every theme goes
        through <Mono>normaliseKit()</Mono>.
      </P>
      <P>
        Admin: <Mono>components/themes/ThemeMaker.jsx</Mono>. <Mono>ThemeMakerButton</Mono> (shown only
        with Manage) opens <Mono>ThemeMaker</Mono> in a portal in <Mono>{'<body>'}</Mono> (designers sit in
        fieldsets and scrolled panels). <Mono>readPicture()</Mono> shrinks the picture to 1024 px on a
        canvas, measures the palette before a white backing, sends a JPEG; Choose one of yours and Use our logo
        fetch the file first (same origin). Previews per place (<Mono>KitPreview</Mono>) draw through the
        same mappers, so a preview is what Use this gives. Use this calls the designer&apos;s{' '}
        <Mono>onApply(kit)</Mono>, which fills its form; Save stays the designer&apos;s. Kits used are kept
        in <Mono>maca_theme_kits</Mono> (8, this device) for the other designers.
      </P>
      <P>
        Alongside: the website <Mono>ThemeSchema</Mono> now keeps <Mono>colors.background_image</Mono> (Zod
        dropped it on every theme save); Brand &amp; theme shows the ready-made themes and the live preview
        (the unreferenced <Mono>ThemeSection</Mono> that held them was removed); printed menu designs take{' '}
        <Mono>ink_color</Mono> / <Mono>accent_color</Mono> / <Mono>muted_color</Mono> (null = standard),
        which <Mono>pageStyle()</Mono> in <Mono>shared/menuLayout.js</Mono> writes as <Mono>--ink</Mono>,{' '}
        <Mono>--plum</Mono> (+ <Mono>--plum-soft</Mono>, <Mono>--line</Mono>) and <Mono>--muted</Mono>.
      </P>
      <InfoBox type="warn">
        A new designer that takes themes needs a mapper and a <Mono>kitFrom*</Mono> in{' '}
        <Mono>themeKit.js</Mono> (checked against that designer&apos;s own normaliser in{' '}
        <Mono>shared/test/themeKit.test.mjs</Mono>), a target in <Mono>KIT_TARGETS</Mono>,{' '}
        <Mono>TARGET_MODULE</Mono> and the prompt&apos;s <Mono>TARGETS</Mono>, and a preview in{' '}
        <Mono>KitPreview</Mono>.
      </InfoBox>

      <H3>Heading block (heading)</H3>
      <P>
        <Mono>blocks/heading.eta</Mono>, editor <Mono>HeadingEditor.jsx</Mono>, canvas{' '}
        <Mono>HeadingCanvas</Mono> (<Mono>canvas/blockCanvas.jsx</Mono>). Every style comes from one
        file, <Mono>shared/headingBlock.js</Mono>: <Mono>headingLayout(data)</Mono> returns the tag, the
        decoration flags and objects of CSS properties; the partial writes them with{' '}
        <Mono>styleString()</Mono>, the canvas with <Mono>styleObject()</Mono>. The partial reaches it as{' '}
        <Mono>it.siteBlocks</Mono>, which <Mono>renderSite()</Mono> in <Mono>siteRenderer.js</Mono> adds to
        every site render (<Mono>headingLayout</Mono>, <Mono>styleString</Mono>,{' '}
        <Mono>googleFontsUrl</Mono>); a new block can share its styles the same way instead of keeping a
        second copy in the canvas. Data: heading, eyebrow, subheading, level h1-h4, size auto | sm | md |
        lg | xl | xxl (lg and up capped by vw), align, font_family (empty = theme heading font, @body =
        theme body font, @script = the theme&apos;s accent font, else a font from shared/fonts.js, loaded by the block's own stylesheet link so
        it works in columns, pages and modals), font_weight, italic, uppercase, colour / sub_colour /
        decoration_colour (theme roles; the background is data.design since D1), decoration none | bar |
        rules, spacing sm | md | lg, container, boxed_step. Defaults: <Mono>HEADING_DEFAULTS</Mono>. The
        block renders nothing when heading, eyebrow and subheading are all empty.
      </P>

      <H3>Theme fonts, Accent and the hero&apos;s fonts</H3>
      <P>
        The theme has three fonts: <Mono>typography.heading_font</Mono>, <Mono>body_font</Mono> and{' '}
        <Mono>script_font</Mono> (the accent font, set on Brand &amp; theme; ThemeSchema in{' '}
        <Mono>routes/website.js</Mono> takes only a name in FONT_WEIGHTS). <Mono>themeFonts(typography, siteFont)</Mono>{' '}
        in <Mono>shared/fonts.js</Mono> is the one reading of them: heading and body fall back to the
        site&apos;s font, then Inter; the accent font is Caveat (<Mono>ACCENT_FONT_DEFAULT</Mono>) unless it
        is a known name, so nothing else reaches the page&apos;s CSS. head.eta and the builder&apos;s{' '}
        <Mono>ThemeFrame</Mono> (through <Mono>themeResolver.js</Mono>) set <Mono>--f-script</Mono> and{' '}
        <Mono>--f-script-style</Mono>; <Mono>accentFontStyle()</Mono> decides the style (normal for a handwriting font, else italic; the hero&apos;s accent words use it too). The theme kit carries
        it as <Mono>fonts.script</Mono> (<Mono>shared/themeKit.js</Mono>). Blocks that had Caveat written in
        (dish_list, menu_inline, order_options, story_with_stamp, scrolling_text, the Onethai styles) use{' '}
        <Mono>var(--f-script)</Mono>. Migration 334 set a stored scrolling_text font_family of Caveat to empty,
        wherever blocks are stored (the function walks every value, as 333; test{' '}
        <Mono>api/test/website-scrolling-text-accent.test.mjs</Mono>). Onethai forces no font on block headings
        (<Mono>onethai/partials/styles.eta</Mono> and <Mono>onethaiCss()</Mono> in <Mono>ThemeFrame.jsx</Mono> set only
        colour and letter spacing): its theme defaults set the heading font to Fraunces and script_font to Caveat.
      </P>
      <P>
        Italics: <Mono>googleFontsUrl(names, {'{ italic: true }'})</Mono> asks for each font&apos;s italic
        letters too (<Mono>ital,wght@0,…;1,…</Mono>; Fraunces with its opsz axis), except the fonts in{' '}
        <Mono>NO_ITALIC</Mono> (Caveat, Space Grotesk, Manrope: Google refuses the whole stylesheet when one
        font asked for has no italics). The site (<Mono>siteFontsUrl</Mono> in siteRenderer.js, so every{' '}
        <Mono>it.siteBlocks.googleFontsUrl</Mono>), <Mono>themeResolver.js</Mono> and{' '}
        <Mono>useBlockFont</Mono> ask with it; the voucher print and the menu print designer don&apos;t, so
        their addresses (and the voucher print&apos;s font cache) are unchanged. The booking widget runs
        in an iframe with no theme, so its font, calFont and slotFont parameters are font names:{' '}
        <Mono>themeFontName(value, typography, siteFont)</Mono> turns @heading, @body and @script into the
        theme&apos;s font, a listed name stays, anything else is null (the widget&apos;s default);{' '}
        <Mono>blocks/reservations_widget.eta</Mono> and the canvas (<Mono>dataBlocks.jsx</Mono>) both use it.
        Its editor offers <Mono>FontChoice</Mono> with <Mono>inheritLabel=&quot;Widget default&quot;</Mono>{' '}
        (all three theme fonts offered, empty = the widget&apos;s own).
      </P>
      <P>
        A block&apos;s font for one part goes through <Mono>blockFont(value, themeVar)</Mono> in{' '}
        <Mono>shared/headingBlock.js</Mono>: empty = themeVar (the part&apos;s theme font), a key of{' '}
        <Mono>THEME_FONT_VARS</Mono> (<Mono>@heading</Mono>, <Mono>@body</Mono>, <Mono>@script</Mono>) =
        that theme variable, a FONT_WEIGHTS name = its stack and the Google font to load, anything else =
        themeVar. The editors use <Mono>FontChoice</Mono> (<Mono>website-builder/FontChoice.jsx</Mono>,{' '}
        <Mono>part</Mono> heading | body | accent): the part&apos;s theme font, the other two (Heading font, Text font,
        Accent font), or Another font (FontPicker). Canvases load a picked font with <Mono>useBlockFont(name)</Mono>{' '}
        (<Mono>canvas/useBlockFont.js</Mono>).
      </P>
      <P>
        The hero: <Mono>heroLayout(data)</Mono> in <Mono>shared/heroBlock.js</Mono> returns headingHtml or
        heading, buttons (links through <Mono>siteLink()</Mono>, else #), fontNames, fonts (the Google fonts
        to load) and objects of CSS properties (section, inner, eyebrow, divider, logoRow, logo, flourish,
        heading, sub, buttons, buttonPrimary, buttonSecondary); <Mono>blocks/hero.eta</Mono> writes them with{' '}
        <Mono>styleString()</Mono>, <Mono>HeroCanvas</Mono> with <Mono>styleObject()</Mono>. Data
        (defaults <Mono>HERO_FONT_DEFAULTS</Mono>): heading_font, heading_size sm | md | lg | xl
        (<Mono>HERO_SIZES</Mono>; md is the size every hero had), heading_weight (empty = the theme&apos;s{' '}
        <Mono>--fw-heading</Mono>, else a HEADING_WEIGHTS value), heading_italic, heading_caps, accent_font
        (the words in &lt;em&gt;; empty = the theme&apos;s accent font, standing as{' '}
        <Mono>--f-script-style</Mono> says; a picked handwriting font upright, any other italic),
        text_font (the line above and the line below), text_size sm | md | lg, text_italic, button_font,
        button_caps. The &lt;em&gt; words take their font, style and colour from variables on their own
        heading (<Mono>HERO_ACCENT_CSS</Mono>, at weight 600 as before), so two heroes on a page keep their own. The
        inner box is width 100%, so Left alignment shows in the flex section. Tests:{' '}
        <Mono>shared/test/heroBlock.test.mjs</Mono> and the accent font test in{' '}
        <Mono>api/test/website-site-matches-builder.test.mjs</Mono>.
      </P>

      <H3>Search and sharing, alt text, FAQ and the site&apos;s language</H3>
      <P>
        Website builder step S1 (<Mono>docs/WEBSITE_BUILDER.md</Mono>), migration 335.
      </P>
      <DataTable
        head={['Piece', 'What it does']}
        rows={[
          ['website_pages', 'meta_title, meta_description, og_image_url (text, null = the site\'s) and noindex (boolean, default false). PageBody in routes/website.js: text trimmed, empty to null (optText); og_image_url a /uploads/ path or a web address through webLink() (PageImageSchema); POST /pages inserts them, PATCH sets the ones sent (built-in pages too). PAGE_CONTENT_FIELDS (publishSvc.js) puts them in the published snapshot and a roll back from History (applyRestore()) writes them back. The site\'s page selects (siteDataSvc.js) read them.'],
          ['noindex', 'head.eta writes robots noindex, nofollow; listedPages() (sitemap.xml, llms.txt in siteRenderer.js) and the /api/site/:slug sitemap and llms.txt (publicSite.js) leave the page out. Migration 335 adds noindex: false to every page already in a published snapshot (tenant_pages and venue_pages), keeping one the snapshot has, so publishStatus() doesn\'t report every page as changed.'],
          ['tenant_site.language', 'A BCP 47 tag from SITE_LANGUAGES (shared/siteConfig.js; null = DEFAULT_SITE_LANGUAGE, en-GB). TenantSiteBody takes z.enum(SITE_LANGUAGE_CODES). In TENANT_SITE_CONTENT_FIELDS (published with the site) and the SEO group of TENANT_AREAS. The live site lays the snapshot\'s tenant_site over the draft row (buildPublishedTenantBundle), so migration 335 writes language: null into snapshots made before it; without the key a draft language reached the live site unpublished. siteLanguage(code) -> { lang, locale } for <html lang> and og:locale. Website, SEO has the select.'],
          ['media_items.alt_text', 'PATCH /api/media/items/:id takes alt_text (at most 300, trimmed, empty = null). loadGalleryItemsForBlocks selects it: gallery.eta\'s alt and lightbox alt are alt_text, else the file name, and with show_captions the band along a picture\'s bottom shows it when the picture has no words of its own (galleryOverlay(), shared/galleryBlock.js); the canvas\'s gallery the same. Pepper can write it: POST /api/ai/media/items/:id/alt-text (the Media Library section). loadMediaAltForBlocks(tenantId, ...blockArrays) walks the blocks (Columns and Tabs too) for image blocks without alt and hero logo_url, and returns { url: alt_text } for the media items at those addresses; the tenant bundle (live and published, as media stays live) and the location bundle (merged) carry it as media_alt. image.eta: data.alt, else media_alt[url]; hero.eta\'s logo: media_alt[logo_url], else the heading. MediaLibrary.jsx DetailSingle has the field with its own Save.'],
          ['shared/faqBlock.js', 'faqAnswerLines(answer): lines of parts { text } or { text, href }; a link is [words](address), the address through siteLink() (else the words alone; spaces allowed, so tel:0123 456 works). faqAnswerText(answer): the words, links as their words. faqLink(words, href): what FaqEditor\'s Add a link writes, or null; a bracket in the address is stored as %28 / %29, as the link ends at the first ). faqPageSchema(items): FAQPage with the questions that have both a question and an answer, or null. faq.eta and FaqCanvas (when the block isn\'t selected) draw answers with it. Tests: shared/test/faqBlock.test.mjs.'],
          ['FaqEditor.jsx', 'Questions in a @dnd-kit sortable list (Pointer, Touch and Keyboard sensors; the rows carry no ids, so ids are faq-<index>), Add a link (words and LinkPicker), Remove. All 48 px. The open Add a link box is held by the editor as { at, count } and closes when the list is reordered or the number of questions changes, so it never moves under another question.'],
          ['FaqCanvas', 'Selected, the answer is an InlineText with lineBreaks: it reads and writes innerText, so Enter makes a new line (textContent drops the <div> or <br> Enter adds). Not selected, the answer is drawn with faqAnswerLines() as the site draws it.'],
          ['A page\'s details', 'PageSeoFields (pages/pageForm.jsx): the four fields for a page that isn\'t a pop-up. All pages marks a noindex page Not on Google.'],
        ]}
      />
      <P>
        Tests: <Mono>api/test/website-page-seo.test.mjs</Mono> (a page&apos;s title, description, picture and
        noindex on the site, the sitemap and llms.txt; the language before and after publishing; alt text on the
        Gallery, Image (inside Columns too) and hero logo; FAQ links, line breaks and one FAQPage; the migration&apos;s
        snapshot update), <Mono>shared/test/faqBlock.test.mjs</Mono>, <Mono>shared/test/siteConfig.test.mjs</Mono>.
      </P>

      <H3>CTA strip (cta_strip)</H3>
      <P>
        <Mono>blocks/cta_strip.eta</Mono>, editor <Mono>CtaStripEditor.jsx</Mono>, canvas{' '}
        <Mono>CtaStripCanvas</Mono> (<Mono>canvas/blockCanvas.jsx</Mono>). One rule,{' '}
        <Mono>shared/ctaBlock.js</Mono>: <Mono>ctaLayout(data, &#123; preview &#125;)</Mono> returns what
        shows (has, the trimmed heading and text, buttons with words, the icon&apos;s place: sides only with
        a heading), the alignment, the visual (none | icon | image, falling back to none when the icon key
        or picture address is not usable; with preview, Picture chosen and none yet keeps the picture&apos;s
        layout for the canvas&apos;s upload box), the icon&apos;s address, key and whether it is the
        tenant&apos;s own, the picture&apos;s address, side and description, the Google fonts to load and
        objects of CSS properties (section, inner, row, media,
        image, body, iconAbove, iconSide, iconSideRight, headingRow, heading, headingInRow, sub, buttons,
        buttonPrimary, buttonSecondary). The partial reaches it as <Mono>it.siteBlocks.ctaLayout</Mono>{' '}
        and writes it with <Mono>styleString()</Mono>; the canvas uses <Mono>styleObject()</Mono>. Data:
        heading, subheading, ctas [&#123; text, link, style &#125;] (up to 3), design (the Look tab; a new
        strip is the Brand scheme; onColour() picks white or the scheme&apos;s words and the main
        button&apos;s colours), align, visual, icon (a key in <Mono>CTA_ICONS</Mono>, files in{' '}
        <Mono>template-assets/onethai/icons/</Mono>), icon_url (the tenant&apos;s own, shown as an img),
        icon_place above | sides, icon_size sm | md | lg (40, 64, 96 px; either side of the heading at most
        16% of the row), image_url, image_side left | right, image_alt, heading_font / text_font / button_font (empty = the theme&apos;s font for
        that part, @heading, @body or @script = that theme font, else a font from shared/fonts.js), heading_size
        (HEADING_SIZES; fonts through blockFont() and weights from HEADING_WEIGHTS in headingBlock.js), heading_weight, heading_italic, heading_caps, text_size sm |
        md | lg, text_italic, button_caps, container. A built-in icon is a span with a CSS mask in the
        band&apos;s icon colour (white on primary, accent and dark; the brand colour on light), mirrored on
        the right; addresses go through <Mono>typedLink()</Mono> (shared/links.js). Buttons use{' '}
        <Mono>--btn-r</Mono>. The picture layout is a wrapping flex row with no media queries, so the
        builder&apos;s phone preview matches. The partial renders nothing without a heading, text or a
        button with words. Defaults: <Mono>CTA_DEFAULTS</Mono>; a new button <Mono>CTA_NEW_BUTTON</Mono>. A
        picture file dropped onto a strip becomes its picture (<Mono>PICTURE_PATCH</Mono> in PageBuilder.jsx). Tests: shared/test/ctaBlock.test.mjs and
        api/test/website-site-matches-builder.test.mjs.
      </P>

      <H3>Gallery block: words and buttons on the pictures</H3>
      <P>
        One rule, <Mono>shared/galleryBlock.js</Mono>, read by <Mono>blocks/gallery.eta</Mono> (through{' '}
        <Mono>it.siteBlocks</Mono>, added in <Mono>siteRenderer.js</Mono>), the canvas{' '}
        (<Mono>GalleryCanvas</Mono> in <Mono>canvas/dataBlocks.jsx</Mono>), the editor{' '}
        (<Mono>GalleryOverlaysEditor</Mono> in <Mono>SiteBlockEditors.jsx</Mono>) and the publish check.
      </P>
      <DataTable
        head={['Piece', 'What it does']}
        rows={[
          ['Data', 'data.overlays = { [media item id]: { text, link, icon, label } } (text at most OVERLAY_TEXT_MAX 140, label OVERLAY_LABEL_MAX 60, icon a key in GALLERY_ICONS); overlay_style shade | dark | light | brand (GALLERY_OVERLAY_STYLES), overlay_size sm | md | lg (13, 15, 18 px). Keyed by the media item, so in a category gallery a picture\'s words follow it; the editor drops a picture\'s entry when it leaves an items gallery (toggleItem), and cleanOverlays() drops empty entries (an icon picked before the link stays).'],
          ['galleryOverlay(data, item)', '{ text, href, icon, label } or null. Its own words, else with show_captions the alt text, else the file name. href is siteLink() of the link (null for what may not be opened: javascript:, data:, //host), so no button; label is its own, else the icon\'s (galleryIconLabel()). Entries are looked up with hasOwnProperty (an id named constructor is its own entry).'],
          ['galleryOverlayLook(data)', 'Objects of CSS properties { bar, text, button }: the bar absolute along the bottom, a wrapping flex row, pointer-events none (a tap on the words reaches the picture\'s lightbox button); the words flex 1 1 7em; the button 44 x 44, round, pointer-events auto. The partial writes them with styleString(), the canvas with styleObject().'],
          ['galleryIconSvg(key, px)', 'The fixed SVG of an icon (Lucide shapes), aria-hidden, size kept to 8 to 64. The live site writes it with <%~ %>; the canvas with dangerouslySetInnerHTML (only these fixed strings).'],
          ['Markup', 'Each picture is a div.BLOCK-item[data-gallery-item] holding a button.BLOCK-open (the picture; the lightbox script selects .BLOCK-open; its focus ring is an ::after layer over the picture, as the wrapper\'s overflow clips an outline) and, beside it, div[data-gallery-bar] with the words span and a.BLOCK-act[data-gallery-action] (href, aria-label, title). A link is never inside the button.'],
          ['Columns', 'GALLERY_BREAKS { two: 800, one: 500 } and galleryColumnsAt(cols, width). gallery.eta\'s media queries use the breaks (the screen\'s width); the canvas measures the page it stands for, the builder\'s preview box ([data-preview], else its own section), with a ResizeObserver, so a narrow canvas shows the columns a phone would and a gallery inside a column keeps the site\'s.'],
          ['Publish check', 'linksOf() skips data.overlays on a gallery; galleryLinks(data, items) gives the links of the pictures the unit\'s ctx.gallery_items_by_block shows, so a stored entry for a picture that left the gallery isn\'t checked.'],
          ['Tests', 'shared/test/galleryBlock.test.mjs, api/test/website-gallery-overlays.test.mjs, api/test/website-page-seo.test.mjs (captions).'],
        ]}
      />

      <H3>Container blocks: Columns and Tabs</H3>
      <P>
        A container holds other blocks in slots. <Mono>SLOT_FIELD</Mono> in{' '}
        <Mono>website-builder/blockTree.js</Mono> names each container's slot list (<Mono>columns</Mono> →{' '}
        <Mono>data.columns</Mono>, <Mono>tabs</Mono> → <Mono>data.tabs</Mono>); each slot is{' '}
        <Mono>{'{ id, blocks, ...extra }'}</Mono> (a tab adds <Mono>label</Mono> and <Mono>anchor</Mono>). Every
        tree helper (find, map, remove, duplicate, insert, move, reorder) goes through{' '}
        <Mono>slotsOf()</Mono>, and a block's parent inside any container is{' '}
        <Mono>{"{ kind: 'column', blockId, columnId }"}</Mono>. Drop ids: <Mono>col:block:slot</Mono> is a slot
        body, <Mono>tab:block:slot</Mono> (<Mono>tabKey()</Mono>) a tab button, which drops the block at the end
        of that tab; <Mono>parseParentKey()</Mono> reads both. No container inside a container: enforced in{' '}
        <Mono>PageBuilder.jsx</Mono>'s drag end, <Mono>addInColumn</Mono> / <Mono>insertAfter</Mono>, and{' '}
        <Mono>BlockInserter</Mono>'s <Mono>nested</Mono> prop (hides <Mono>isContainer</Mono> blocks).
      </P>
      <P>
        Columns (website builder step L1): <Mono>shared/columnsBlock.js</Mono> is the layout for{' '}
        <Mono>blocks/columns.eta</Mono> and <Mono>ColumnsCanvas</Mono>. <Mono>columnsLayout(data)</Mono> gives
        the grid template from <Mono>data.ratio</Mono> (<Mono>COLUMN_RATIOS</Mono>: two columns equal, 1-2, 2-1,
        1-3, 3-1; three columns equal, 1-2-1, 2-1-1, 1-1-2; a ratio that doesn&apos;t fit the count is equal,
        each column <Mono>minmax(0, Nfr)</Mono>), the gap, the alignment, <Mono>stackAt</Mono> (STACK_AT:
        mobile 700, tablet 900, never 0) and each column&apos;s <Mono>order</Mono> once stacked
        (<Mono>stackOrder()</Mono> from <Mono>data.mobile_order</Mono>, column ids; unknown and repeated ids
        left out, unlisted columns after, in the row&apos;s order). <Mono>columnsCss(cls, layout, {'{ scope }'})</Mono>{' '}
        writes the block&apos;s style: <Mono>container-type: inline-size</Mono> on the block, the grid, and an{' '}
        <Mono>@container (max-width: stackAt)</Mono> rule with one column and the orders, on classes{' '}
        <Mono>cols-col-N</Mono>, and the same rule in <Mono>@supports not (container-type: inline-size)</Mono>{' '}
        as an <Mono>@media</Mono> rule for older browsers. <Mono>columnsClass(id)</Mono> is <Mono>cols-</Mono> and the id kept to letters,
        digits, - and _. The builder passes the scope <Mono>[data-preview=&quot;mobile&quot;]</Mono>{' '}
        (<Mono>PageBuilder.jsx</Mono> sets <Mono>data-preview</Mono> on the preview box), so only the mobile
        preview stacks. <Mono>ColumnsEditor.jsx</Mono>: count (equal widths and the phone order of the
        remaining columns after a change), widths, gap, align, stack on, the phone order (a dnd-kit list,
        pointer, touch and keyboard; shown when every column has an id); the background is the Look tab&apos;s.{' '}
        <Mono>cloneWithFreshIds()</Mono> (Duplicate) maps <Mono>mobile_order</Mono> to the copy&apos;s column
        ids. <Mono>BlockInspector</Mono>&apos;s <Mono>nested</Mono> prop (the block&apos;s parent is a column or
        tab) leaves out How wide it is, except for <Mono>CAPPED_WIDTH_BLOCKS</Mono> (blockRegistry.js: their
        partials cap their width by it), and its Escape ignores a key already used (a keyboard drag
        cancelled). Tests:{' '}
        <Mono>shared/test/columnsBlock.test.mjs</Mono>, the columns test in{' '}
        <Mono>api/test/website-site-matches-builder.test.mjs</Mono>.
      </P>
      <P>
        Tabs: editor <Mono>TabsEditor.jsx</Mono> (tab list via <Mono>SortableRows</Mono>, style underline |
        pills | boxed, align left | center | stretch, active_colour theme role, mobile tabs | accordion;
        the background is the Look tab&apos;s), canvas <Mono>TabsCanvas</Mono> in <Mono>canvas/blockCanvas.jsx</Mono> (shows one slot at a
        time), SSR <Mono>blocks/tabs.eta</Mono>: ARIA tablist with arrow keys, accordion at 700px and below
        when mobile = accordion, first panel visible without JS, and a URL hash matching a tab's anchor or any
        element inside a panel opens that panel. Server code that walks blocks for data (the three loaders in{' '}
        <Mono>siteDataSvc.js</Mono>, <Mono>collectBlockFonts</Mono> in <Mono>head.eta</Mono>) walks{' '}
        <Mono>data.columns</Mono> and <Mono>data.tabs</Mono>; a new container type must be added there and to{' '}
        <Mono>SLOT_FIELD</Mono>, and <Mono>collectAnchors()</Mono> in <Mono>blockRegistry.js</Mono> lists tab
        anchors for the link picker.
      </P>
      <P>
        Full screen: <Mono>PageBuilder.jsx</Mono> state in localStorage <Mono>maca_builder_fullscreen</Mono>.
        The root becomes <Mono>fixed inset-0 z-[45]</Mono> (over the menus, below windows at z-50), and the page
        and <Mono>BlockInspector</Mono> each scroll on their own.
      </P>

      <H3>Guestplan block (guestplan_widget)</H3>
      <P>
        Embeds Guestplan&apos;s own loader (<Mono>cdn.guestplan.com/widget.js</Mono>, <Mono>window._gstpln.accessKey</Mono>),
        loaded with the page. Guestplan mounts its own floating button and booking form outside the block (on a desktop
        it may open the form by itself); we don&apos;t draw a button. With no heading the block outputs only the script
        (and the optional custom CSS), so it adds no empty band; with a heading it renders a section holding just the
        heading. A second Guestplan block on a page only re-sets the access key.
      </P>
      <P>
        The earlier &quot;Start closed&quot; option (<Mono>data.launcher_mode</Mono>: our own floating button that loaded
        Guestplan on the first tap and then clicked Guestplan&apos;s launcher for the visitor) is gone: on the live site the
        click never opened the form, so visitors had to tap twice. Migration 163 removes <Mono>launcher_mode</Mono> from
        every stored and published block, and clears <Mono>heading</Mono> on blocks that had it on (it was the button&apos;s
        label there).
      </P>

      <H3>Page builder: moving, keys, the outline, hidden and locked blocks</H3>
      <P>
        Website builder steps E2 and E3 (<Mono>docs/WEBSITE_BUILDER.md</Mono>). A block is{' '}
        <Mono>{'{ id, type, data, name?, hidden?, locked? }'}</Mono>: <Mono>name</Mono> (at most 60
        characters), <Mono>hidden</Mono> and <Mono>locked</Mono> are on the block, not in its data, and
        BlockSchema in <Mono>routes/website.js</Mono> lists them (Zod drops keys it doesn&apos;t list).
      </P>
      <DataTable
        head={['Piece', 'What it does']}
        rows={[
          ['blockTree.js', 'stepMove(tree, id, dir): past a neighbour; into a Columns block next to it (the last column\'s end going up, the first column\'s start going down); column to column; out of a container at either end. Tabs are stepped over (STEP_INTO is columns only); a container never goes into another. canStep(): false only at the page\'s own ends. moveTargets(tree, id): top:start, top:end, then every column and tab ({ key: parentKey(parent), parent, at: end, container, slot, slotIndex, current }); only the page for a container. moveToTarget(). SLOT_FIELD now comes from shared/blockAnchors.js. copyOfBlock() clears anchors and locked at every level.'],
          ['BlockShell.jsx: a block\'s tools', 'Since 23 Dec 2026 the selected block\'s tools (BlockBar, block-tools) are keys of 64 by 54 px with their words, in the canvas\'s left margin: a portal into BlockBarContext.host (the page-canvas box, PageBuilder), placed level with the block by measuring both (a ResizeObserver and every render), sticky under the builder\'s bar, so a tall block keeps them in view. Move holds the drag listeners (the grip), then Settings, Copy, Delete (aria-disabled on a locked block: still tappable, so the tap gets the lock note) and More (a role menu, block-more: Add a block above it or below it, Move it to another place (move-to: Columns, column 1; Tabs, behind Lunch; (locked) on a locked container), up or down one place, the Columns or Tabs block around it). Taps in the first 400 ms after the tools come up do nothing (a double tap on Copy made two). A block that isn\'t selected has a drag handle in the same margin (pcf-drag-handle), one in a column or a tab only its Move key. The margins add up to 96 px (76 left, 20 right) as they did before, so the page is as wide as it was. The selected block\'s name sits on the gap above it. A locked block\'s content sits under an inert layer (locked-layer) with a Locked pill (locked-block-note); a hidden one shows Hidden from guests and is faded by ThemeFrame.'],
          ['Keys (PageBuilder.jsx)', 'One document listener through a ref of the latest handlers: Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl+Y; with a block selected Delete or Backspace, Ctrl/Cmd+D, Alt+Up and Alt+Down, Escape (closes the settings, preventDefault so BlockInspector\'s own window listener skips it; then deselects). Skipped while typing (typingIn(): text boxes, contentEditable and selects, whose Alt+Down opens them), the block keys also while the focus is in the block\'s settings (Delete on a focused button there isn\'t Delete the block), while a dialog is open (the windows and the bar\'s More are role dialog; a block\'s More takes Escape first) and while a drag is under way (dragging, set by onDragStart, onDragEnd and onDragCancel of the canvas and the list). A move scrolls the page by as much as the block moved (keepInPlace()), so it stays where it was on the screen. The canvas DndContext and the list\'s have a KeyboardSensor with sortableKeyboardCoordinates.'],
          ['Hero in place', 'canvas/InlineAccentText.jsx edits heading_html as one line: the DOM is replaced only while it isn\'t focused; on input and blur it is read through heroHeadingHtml() (shared/heroBlock.js: words, <em> (an <i> becomes <em>) and <br>, every attribute and other tag dropped, open <em> closed); Ctrl/Cmd+I runs execCommand(italic), as does the Accent words button (accent-bar) drawn above the heading while it is focused (absolutely placed from its offsetTop and offsetLeft in the hero\'s positioned inner box; mousedown is prevented so the focus stays, and the last selection in the heading is put back first); paste is plain text; heading is kept as the plain words (accentPlain()). heroLayout() draws heading_html through heroHeadingHtml too, so the site never prints it raw. The eyebrow and the buttons\' words are InlineText.'],
          ['Outline.jsx', 'Blocks in the bar: the page as a tree: rows (outline-row, data-block-id) with a grip, the name and type, Hide (not for header and footer) and Lock (owners and admins; others see a padlock on locked rows, aria-disabled so a tap gets the lock note; buttons 48 px); a row per column or tab (outline-slot, a droppable with the id parentKey(parent), so a drop on it puts the block at its end). Its own DndContext with SortableContext ids outline:<parentKey>, ending in PageBuilder\'s handleAnyDragEnd, the same drop rule as the canvas. The selected block\'s row is scrolled into view. It shares the right-hand column (builder-side, 340 px) with BlockInspector (up to 40% of it when both are open), remembered in localStorage maca_builder_outline. Where the builder is under 860 px wide (a tablet beside the menus) the column lies over the page\'s right side (data-over), so the page isn\'t squeezed.'],
          ['BlockInspector.jsx', 'Three tabs. What it says: the block\'s editor (editors/, drawn with editors/parts.jsx: Line, Words, List, Choice, Tick, ColourRow, PictureRow, FontRow, LinkRow, Group, Fold, Rows, ButtonRows), what a guest reads first, the rare things in folds (Fold keeps what was opened open on the next block). Look: DesignPanel, then the width. More: the block\'s name, Hide from guests (not header or footer), Lock (owners and admins) and, folded, the name a link finds it by and the CSS class name (styled blocks). A locked block\'s settings (and one inside a locked block) are in a disabled, inert fieldset with a note naming who can unlock it.'],
          ['Hidden', 'blockShown(b) in shared/blockStyle.js: not hidden, or a header or footer (the chrome draws those whatever the flag). renderer.eta (through it.siteBlocks) draws nothing for a block it refuses (its children with it), and the check before publishing (shownBlocks()) skips the same; the builder gives them no anchor.'],
          ['shared/blockLocks.js', 'LOCK_ROLES (owner, admin), canLockBlocks(role), lockedIds(blocks) (locked blocks and everything inside them), lockedChanges(before, after): [{ id, type, name, what }] with what changed, removed, unlocked or locked, comparing type, data, name, hidden, locked and how the blocks around it are shown (hidden, design.visibility) through a canonical JSON (keys sorted, nulls dropped); a move is not a change unless it goes into or out of a hidden or one-device block, and a second block with a locked block\'s id is a change. lockedChangesText().'],
          ['The lock on the API', 'refuseLockedChanges(req, before, after) in routes/website.js: 403 with code locked_blocks and locked_ids, unless the caller is a platform admin or an owner or admin (and, signed in on a shared office device, the PIN person is one too). Every save of blocks there: PATCH /tenant-site (home_blocks), PATCH /config (page_blocks), POST, PATCH and DELETE /pages. A roll back from History (POST /tenant-site/publishes/:id/restore and /put-live) runs refuseLocked() in publishSvc.js first: lockedChanges() over each block list it replaces (home, each location page in the version, each page it overwrites) against the version\'s, never a page it keeps as a draft. PATCH and POST /brand-defaults drop home_blocks (Brand & theme sends only the look). The role test is canLockBlocks(role) from shared/blockLocks.js for the account and the PIN person. storeSetup\'s copy mode writes blocks without it (outstanding).'],
          ['The lock in the builder', 'usePermission(website).isOwnerOrAdmin is canLock. setPage() refuses a change that lockedChanges() finds (with the lock-note toast) unless opts.lock (the lock switch) or opts.restore (Go back to the last save, Load the saved page); remove(), duplicate(), insertAfter() and addInColumn() check before changing the selection. Undo and redo go through stepHistory(): for someone who can\'t lock, a step that lockedChanges() finds (back past a lock that Load the saved page brought) is refused with the note.'],
          ['Tests', 'shared/test/blockLocks.test.mjs, api/test/website-publish-check.test.mjs (the refusals for an operator with Website Manage, an admin\'s changes, pages, pop-ups and location pages, hidden blocks on the site).'],
        ]}
      />

      <H3>The check before publishing</H3>
      <P>
        Website builder step S2. <Mono>GET /website/tenant-site/publish-check</Mono> (Website View) →{' '}
        <Mono>publishCheck(tenantId)</Mono> in <Mono>services/publishCheckSvc.js</Mono>: the staging site as a
        publish would make it live, from the same bundles the site draws with (<Mono>loadTenantBundle()</Mono>{' '}
        by the tenant&apos;s own slug, staging, checked to be the caller&apos;s tenant; <Mono>loadLocationBundle()</Mono>{' '}
        four locations at a time), run through <Mono>checkSite()</Mono> in <Mono>shared/publishCheck.js</Mono>.
        Answers <Mono>{'{ checked, errors, warnings }'}</Mono>; checked is false while the site has no address.
      </P>
      <DataTable
        head={['Piece', 'What it does']}
        rows={[
          ['Units', 'Home (place section tenant-page), each published page and pop-up (tenant-pages, page_id), each location page (page, venue_id; not for a group with one location, whose /locations/{slug} goes home: links into it are checked against the home page) and each location\'s published pages (pages). Each with its ctx: config, opening hours, menus, gallery items, reviews, media alt text, colours.'],
          ['Errors (decision 4)', 'test_page: a page or pop-up whose title or address matches TEST_PAGE_WORDS (test, dummy, temp, tmp, untitled, lorem, ipsum, asdf as whole words). broken_link: brokenLink(href, unit, site) over each shown block\'s link fields (link, url, href, cta_url, button_link, link_url), href="..." in its text and ](...) in FAQ answers, and a Gallery\'s shown pictures\' button links (galleryLinks()): #anchor on the page, #modal/slug(:anchor), /, /p/<path> (pathSlugs() and findPageAt(): a page at its path, or a moved page\'s old address, which forwards and is moved_link, not broken), the system pages (/order, /loyalty, /vouchers), /locations/slug (#anchor, /menu, /order, /p/<path>), a path with #modal/slug; other sites, mailto:, tel:, files, /uploads, /reservations and the site\'s own addresses are left alone.'],
          ['Warnings', 'empty_block (emptyBlock(): the partials\' own rules, e.g. findUsContent(), contactHasContent(), ctaLayout().has), missing_alt (Image without alt and no Media library alt; Gallery pictures without alt_text), no_description (home without the site\'s, a page without its own), duplicate_anchor (anchorsOf(), the second asker), contrast (designContrasts() under MIN_CONTRAST 4.5, from shared/blockStyle.js, which the Look tab warns with too), name_placeholder (misspeltNames(text, keys): a word in braces that looks like a name key but is none, through fillNames() from shared/businessNames.js; in the site footer\'s copyright_text (site.footer, place Footer, section tenant-footer), a footer block\'s copyright_text (FOOTER_KEYS), a legal page\'s HTML while it has no blocks, and a legal page\'s block text, blockTexts() (WORDING_KEYS)). publishCheckSvc.js gives page units content and is_legal and the site its footer_config. moved_link (a link to a moved page\'s old address, also the header\'s and footer\'s own links) and parent_draft (a published page inside a page that isn\'t): see Pages inside pages.'],
          ['An issue', '{ level, code, text, place: { label, section, venue_id, page_id }, block_id, block_type, block_name }.'],
          ['Publishing', 'POST /tenant-site/publish and POST /tenant-site/schedule-publish take accept_errors; without it, errors give 409 with code publish_check (refuseOnErrors()). A check that throws is logged and the publish goes ahead (the window offers no tick then). A scheduled publish is checked when it is scheduled, not when the job runs. Pepper\'s publish_website (ai/tools/site.js) lists the check\'s errors on its card (checkLine()) and sends accept_errors: true once confirmed. A pop-up is a page at /p/slug too (siteRenderer.js), so the check takes those addresses; a path with #modal/slug looks for the pop-up in the location the path goes to.'],
          ['Admin', 'PublishCheck.jsx: usePublishCheck() (query publish-check, fetched each time the window opens), the lists (6 shown, then Show all), Check again, the Publish anyway tick (publish-anyway). The Publish window sends accept_errors with Publish now and a publish at a set time, both off while there are errors and no tick; a 409 fetches the check again and unticks. A problem\'s button goes to issuePlace() (components/website/websiteWords.js: the page builder with section, venue, page and block; the Header or Footer part of Website; On Google for the home page\'s missing description) through the leave question. builder.jsx turns the address into a GoToContext target (goTo.js): sectionOf() (pages/shell.js) opens the page\'s own section, PageBuilder selects the block, opens its settings and scrolls it into view (looking for it for up to 3 s). The server says each change and problem in the names the Website page has; changeName() is there for publishes kept from before 23 Dec 2026, whose rows hold the older names (SEO, location page).'],
          ['Tests', 'shared/test/publishCheck.test.mjs, api/test/website-publish-check.test.mjs.'],
        ]}
      />

      <H3>Publishing (admin)</H3>
      <P>
        <Mono>pages/Website.jsx</Mono> loads two shells from <Mono>components/website/</Mono> with{' '}
        <Mono>React.lazy</Mono>: <Mono>settings.jsx</Mono> (<Mono>/website</Mono>) and <Mono>builder.jsx</Mono>{' '}
        (<Mono>/website/builder</Mono>). <Mono>settings.jsx</Mono> keeps the part that is open in the address
        (<Mono>?section=</Mono>; none is the overview, <Mono>Overview.jsx</Mono>) and its parts are{' '}
        <Mono>PARTS</Mono> in <Mono>websiteWords.js</Mono>: a <Mono>tenant-</Mono> key is the whole
        website&apos;s, the rest the office venue&apos;s (<Mono>VenueInBar</Mono> makes the bar offer the venues
        while one is on screen; <Mono>?venue=</Mono> sets the office&apos;s venue and leaves the address). A page
        builder key, <Mono>tenant-widget</Mono> and the old gallery, ordering and delivery sections are sent to
        the page that has them.
      </P>
      <P>
        Each part is a file of its own beside them (<Mono>hours.jsx</Mono>, <Mono>findUs.jsx</Mono>,{' '}
        <Mono>legal.jsx</Mono>...). <Mono>usePart()</Mono> (<Mono>parts.jsx</Mono>) holds what was typed over what
        is kept: a fresh copy changes only the boxes nobody touched (<Mono>settleDraft()</Mono>), another venue
        starts afresh, and after a save only what was typed since is unsaved. <Mono>SavePart</Mono> is its Save and
        asks before the part is left. The hours, map and link rules are in <Mono>partsWords.js</Mono>.
      </P>
      <P>
        Both open with <Mono>useSiteBar()</Mono> (<Mono>siteBar.jsx</Mono>): the sentence (<Mono>siteSentence()</Mono>:
        the address, whether guests can see it, what waits), See the website (<Mono>siteHost()</Mono>: the
        group&apos;s own address only once our server serves it), Preview (<Mono>staging-button</Mono>) and Publish
        (<Mono>publish-button</Mono>), the last two for Manage only. Their windows load when opened.{' '}
        <Mono>previewWindow.jsx</Mono> (<Mono>staging-window</Mono>): the address with Copy
        (<Mono>staging-address</Mono>), Open the preview (<Mono>staging-open</Mono>, through{' '}
        <Mono>useOpenPreview()</Mono>&apos;s signed link when a password is on; one that fails says why) and the
        password. <Mono>publishWindow.jsx</Mono> (<Mono>publish-window</Mono>) has five tabs (testids{' '}
        <Mono>publish-tab-publish</Mono>, <Mono>-changes</Mono>, <Mono>-check</Mono>, <Mono>-history</Mono>,{' '}
        <Mono>-links</Mono>). Publish is the summary (<Mono>publish-summary</Mono>: <Mono>summary-changes</Mono>,{' '}
        <Mono>summary-check</Mono>, <Mono>publish-blocked-note</Mono> in its place while errors stop it), a publish
        already set (<Mono>publish-scheduled</Mono>) and When (<Mono>publish-schedule</Mono>): Now with{' '}
        <Mono>publish-now</Mono>, or a day and a time with <Mono>publish-later</Mono> (<Mono>scheduleTime()</Mono>,{' '}
        <Mono>scheduleRefusal()</Mono>). Changes is <Mono>PendingChanges</Mono>, Check is <Mono>PublishCheck</Mono>;
        the check&apos;s query and the tick are held by the window, so the counts show on every tab and the tick
        stays while moving between them. The status is read afresh as the window opens, so it never says nothing
        waits from half a minute ago, and Publish now still works when it says so (the API answers{' '}
        <Mono>identical</Mono>, <Mono>publish-identical</Mono>). &quot;Published&quot; goes once something else
        waits.
      </P>
      <P>
        <Mono>POST /website/tenant-site/publish</Mono> answers <Mono>{'{ publish, identical }'}</Mono> and
        invalidates <Mono>tenant-site</Mono>, <Mono>publish-status</Mono>, <Mono>publish-check</Mono>,{' '}
        <Mono>publishes</Mono>, <Mono>publish-version</Mono>, <Mono>publish-changes</Mono> and{' '}
        <Mono>preview-links</Mono> (a publish tidies the copies); <Mono>POST|DELETE
        /website/tenant-site/schedule-publish</Mono> answer the site&apos;s row. History is{' '}
        <Mono>components/website-builder/PublishHistory.jsx</Mono> and Preview links <Mono>PreviewLinks.jsx</Mono>,
        each loaded when its tab opens. Who and when are worded in <Mono>publishWords.js</Mono>{' '}
        (<Mono>whenLabel()</Mono>, <Mono>whenInWords()</Mono>, <Mono>publishedBy()</Mono>,{' '}
        <Mono>restoredFrom()</Mono>, <Mono>pageAddress()</Mono>), everything else the two pages say in{' '}
        <Mono>websiteWords.js</Mono>, both without React (<Mono>api/test/website-page-words.test.mjs</Mono>). Undo
        what isn&apos;t published (Copy to staging on the live row) keeps what a roll back keeps
        (<Mono>keptFields()</Mono>) and pages made since as drafts, so an unpublished change to those stays waiting.
      </P>
      <P>
        Web address (<Mono>tenant-domain</Mono>, <Mono>domain.jsx</Mono>) has the subdomain, the group&apos;s own
        domain and the <Mono>is_published</Mono> switch with one Save, which sends only what changed. Connecting a
        domain follows <Mono>domainStage()</Mono>: none, records (<Mono>dnsRecords()</Mono> picks a CNAME or A
        records, <Mono>dnsMessage()</Mono> words them for whoever looks after it, Check it now is{' '}
        <Mono>verify-domain</Mono>), checking, opening, waiting, failed, manual (platform admins get the command)
        and open.
      </P>
      <P>
        Publish status: <Mono>GET /website/tenant-site/publish-status</Mono> → <Mono>publishStatus()</Mono> in{' '}
        <Mono>services/publishSvc.js</Mono> builds the snapshot Publish would save (<Mono>buildPublishSnapshot()</Mono>)
        and compares it with the live History row&apos;s <Mono>snapshot</Mono> (<Mono>tenant_site.live_publish_id</Mono>)
        through <Mono>canonical()</Mono> (<Mono>shared/blockLocks.js</Mono>: keys sorted, null and missing keys
        dropped, so jsonb key order and fields added to the lists since don&apos;t count). It returns{' '}
        <Mono>{'{ exists, publish_id, published_at, how, by_name, scheduled_publish_at, never_published, in_sync, changes: [{ label, kind, ref? }] }'}</Mono>{' '}
        (the length of <Mono>changes</Mono>, <Mono>waitingCount()</Mono>, is the number on the Publish button,{' '}
        <Mono>PublishButton</Mono> in <Mono>components/website/publish.jsx</Mono>):
        tenant fields grouped by <Mono>TENANT_AREAS</Mono> (Home page, Header, Footer, Brand &amp; theme, On Google, …,
        anything else Other settings; rows made before 23 Dec 2026 hold the older names, which <Mono>changeName()</Mono> in{' '}
        <Mono>components/website/websiteWords.js</Mono> shows as these), pages by id (added / changed / moved to / now at / removed or hidden, and one Page order entry per scope: see Pages inside pages), per location its page
        (<Mono>page_blocks</Mono>, header/footer switches), its own brand (only while <Mono>use_brand_override</Mono>{' '}
        is on, since a tenant theme save strips colours from every location) and other details
        (<Mono>changesBetween()</Mono>, also the change list a publish records).{' '}
        <Mono>usePublishStatus()</Mono> in <Mono>components/website/publish.jsx</Mono> refetches 600 ms after any
        successful mutation (mutation cache subscription), every 30 s and on focus; <Mono>siteSentence()</Mono> says
        the count, <Mono>PendingChanges</Mono> the list in the publish window&apos;s Changes tab. Each change carries a{' '}
        <Mono>ref</Mono> when it is one page&apos;s blocks (<Mono>home</Mono>, <Mono>{'page:<id>'}</Mono> for a
        page or pop-up, <Mono>{'venue:<id>'}</Mono> for a location page), and <Mono>PendingChanges</Mono> gives
        those a Show changes toggle (testid <Mono>show-changes</Mono>, see Preview links below). Fixed alongside:{' '}
        <Mono>use_brand_override</Mono> was missing from <Mono>WEBSITE_CONFIG_CONTENT_FIELDS</Mono>, so a
        location&apos;s own Brand &amp; theme never showed on production (it does after the next publish).
      </P>
      <P>
        Names are in no publish list (Business names, decision 3): <Mono>brand_name</Mono> is out of{' '}
        <Mono>TENANT_SITE_CONTENT_FIELDS</Mono> and the Brand &amp; theme area (the group{' '}
        <Mono>site_name</Mono> column is gone, migration 338), and a location&apos;s <Mono>site_name</Mono> out of <Mono>WEBSITE_CONFIG_CONTENT_FIELDS</Mono> and{' '}
        <Mono>VENUE_BRAND_FIELDS</Mono>. <Mono>listed(part, fields)</Mono> keeps only the listed fields of a
        published part, so <Mono>publishStatus()</Mono> never compares the names an older snapshot still holds and
        a roll back (<Mono>planRestore()</Mono>) never writes them back (it writes listed fields only, so
        a saved copy holding a dropped column is safe). Every field on the three lists is a column (the lists
        are exported; <Mono>website-business-names.test.mjs</Mono> checks it). Migration 338 also took the old
        names and the header&apos;s <Mono>brand_text</Mono> out of every saved published copy.
      </P>
      <P>
        The notice across the site is in no publish list either (Website S3 part 1): its five columns,{' '}
        <Mono>SITE_BANNER_FIELDS</Mono> in <Mono>shared/siteConfig.js</Mono>, are out of{' '}
        <Mono>TENANT_SITE_CONTENT_FIELDS</Mono>, and <Mono>TENANT_AREAS</Mono> has no row for it, so
        a publish copies none of it, <Mono>publishStatus()</Mono> never lists it and a roll back from History
        never writes it back. Both bundle builders in{' '}
        <Mono>siteDataSvc.js</Mono> set <Mono>banner: siteBanner(ts)</Mono> from the live{' '}
        <Mono>tenant_site</Mono> row, by name, never from the published copy laid over it
        (<Mono>tenantSiteFrozen</Mono>), so a banner shows on staging and on the live site the moment it is saved
        and goes the moment it is switched off. <Mono>loadLocationBundle()</Mono> spreads the tenant bundle, so
        every location page has it; locations have no banner columns of their own. <Mono>head.eta</Mono> draws{' '}
        <Mono>it.banner</Mono> (the old <Mono>it.brand</Mono> alias is gone), and{' '}
        <Mono>GET /api/site/:slug</Mono> returns <Mono>banner</Mono>. Migration 339 took the five keys out of
        every saved <Mono>published_snapshot.tenant_site</Mono> (only rows holding one; a second run changes
        nothing), the copy migration 340 then moved into <Mono>website_publishes</Mono>. Pepper&apos;s <Mono>set_website_banner</Mono> and <Mono>website_status</Mono> read the same
        rule. Tests: <Mono>api/test/website-banner-live.test.mjs</Mono>.
      </P>

      <H3>Publish history</H3>
      <P>
        Website S3 part 2 (<Mono>docs/WEBSITE_BUILDER.md</Mono>), migration{' '}
        <Mono>340_website_publish_history.sql</Mono>. Every publish is a row; the live site serves the one{' '}
        <Mono>tenant_site.live_publish_id</Mono> names, so History&apos;s Live badge can never disagree with what
        is served. <Mono>tenant_site.published_snapshot</Mono> and <Mono>published_at</Mono> are dropped; each
        site&apos;s copy so far became its first row (<Mono>how = 'first'</Mono>, no name, no change list).
      </P>
      <DataTable
        head={['Piece', 'What it is']}
        rows={[
          ['website_publishes', 'id, tenant_id, kind (publish: a History row; frozen: a preview link\'s copy of what Publish would put live, never in History), snapshot (jsonb, what buildPublishSnapshot() makes), how (now, scheduled, pepper, put_live, first), by_name (the name shown: whoDid(), a PIN person\'s or the account\'s email, never a sub; for a scheduled publish who scheduled it; for Pepper\'s the person), published_at, changes (jsonb [{ label, kind, venue_id?, page_id? }], changesBetween() against the live copy it replaced), check_errors (int, null when the check didn\'t run), restored_from (uuid, on delete set null) and restored_from_at (kept when that row goes). RLS enabled and forced. Index (tenant_id, kind, published_at desc).'],
          ['tenant_site.live_publish_id', 'The row the live site serves (on delete set null). scheduled_publish_at stays on tenant_site.'],
          ['publishLocked()', 'Every publish, restore and Put live now first locks the site\'s tenant_site row (lockSite(), FOR UPDATE), so two go one after the other. A copy the same as the live one (canonical()) adds no row, leaves Last published alone and answers identical: true. Otherwise it inserts the row, points live_publish_id at it and runs tidyCopies() (History keeps the last 10 and the live one; see Preview links). It clears scheduled_publish_at unless keepSchedule.'],
          ['publishTenantSite(tenantId, { how, by, checkErrors })', 'Publish now (how now, or pepper when viaPepper(req)), Pepper\'s publish_website and the scheduled job (jobs/website-publish.js runScheduledPublish({ tenantId, by }): the job carries who scheduled it; jobs queued before part 2 have no by).'],
          ['historyIds(tx, tenantId)', 'The one rule for what History holds, as a subquery for IN and NOT IN: the last HISTORY_KEPT (10) kind publish rows, newest first, and always the live one (never NULL). listPublishes(), loadVersion() (so the preview, Copy to staging and Put live now 404 a version off History, even one a link keeps), inHistory() (a new link\'s version), the links list\'s in_history and tidyCopies() all read it.'],
          ['listPublishes()', 'The rows historyIds() holds, newest first, without their copies: { id, published_at, how, by_name, changes, check_errors, restored_from, restored_from_at, is_live }.'],
          ['restorePreview(tenantId, id, { brand })', 'What a roll back would do, writing nothing: version, brand_differs and brand_differs_live (brandDiffers(): the version\'s brand fields, the site\'s and each location\'s, against staging\'s and against the live copy\'s, on the fields both hold, a location\'s own brand fields (BRAND_OVERRIDE_FIELDS) only while either side uses its own look (ownLook(), both from shared/siteConfig.js): venueBrandDiffers(), the rule changesBetween() lists a location\'s own brand by; Copy to staging offers the brand tick on the first, Put live now on either, as it writes both and keeps each one\'s brand unless ticked), kept (keptWords()), lost ([{ label, kind }]: staging\'s changes since the last publish that it overwrites, by one test over the plan\'s writes, overwrittenWork(): a field it writes with a value other than staging\'s where staging\'s differs from the live copy\'s (or the live copy hasn\'t the page or location at all), so a change staging shares with the version, a kept field and a field the version lacks never count. Settings by lostSettings(): changesBetween() over staging\'s site and each location\'s config in the plan, against the same with each overwritten field put back as the live copy has it, so an area is named only for work it loses (a location\'s own brand by the change list\'s rule); on the Live row (the version is the live copy) that is every unpublished change it writes over. Pages by replacedPages() from the plan\'s writes, so the list is what applyRestore() does (pageContent(), the version\'s content, and is_published true), against the live copy\'s page (by id, or by system_key for a built-in page): a draft with work it overwrites (kind draft: its unpublished work is replaced and it is published again); a page on the live copy that staging hid since with no work of its own lost, its words as the live copy\'s or the version\'s (kind removed, Page "X" hidden: the hide is the work lost), or deleted since (kind removed, Page "X" deleted), which the version brings back; a published page whose edits since it overwrites (kind changed). A draft whose content it leaves as it is that the live copy hasn\'t either is not listed (staging and the live site agree it is off), nor are pages kept as drafts; a version\'s page on neither staging nor the live copy comes back unlisted), drafts (draftsOf(): each page kept as a draft with was_live, whether its id is in the live copy, never staging\'s is_published, so a page made since the last publish never reads as coming off the live site; path, venue_slug, renamed_to, moved_to_top and new_path, see Pages inside pages), missing_files { count, words, urls } (storage.exists(), 8 at a time, our own uploads only, on takenFiles(): fileAddresses() of what the roll back takes from the version, the plan\'s tenantFields, venueFields and pageContent() of its writes, which Copy to staging writes into staging and Put live now into staging and, through liveTarget(), onto the live site; one list for both actions, so a field a roll back keeps, such as the logo with the brand unticked, never counts, staging\'s or the live copy\'s, and the count follows the brand tick. A location\'s own brand fields (VENUE_BRAND_FIELDS) count only while the config it writes, its fields over staging\'s, uses its own look (ownLook()): otherwise they show nowhere, and would have been filed under Home as the site\'s look), scheduled_publish_at, check (checkBundle() over what Put live now would put live, with the files gone among takenFiles() over the live copy\'s configs, the same list unless the version predates use_brand_override in the copies; { checked: false } when it can\'t run).'],
          ['planRestore(snap, staging, { brand, seed })', 'The write plan. Kept fields: keptFields() from KEEP_TENANT_SITE (analytics, widget settings and default widget location), KEEP_WEBSITE_CONFIG (each location\'s address, map, phone, email, opening hours source, analytics and widget fields) and, unless brand, TENANT_BRAND_FIELDS and use_brand_override with VENUE_BRAND_FIELDS (BRAND_OVERRIDE_FIELDS, shared/siteConfig.js). Scope: the version\'s locations that still exist (one deleted since skipped, one added since left alone). Pages: each version page replaces the staging page with its id, or a built-in page with its system_key; one whose id staging uses elsewhere gets newPageId(seed) (a hash of the version, location, page id and slug, so the plan Put live now checks and the one it writes match). Staging pages not replaced are kept as drafts (built-in pages as they are); a draft whose slug a restored page takes is renamed -2, -3. Each scope\'s tree is then settled with settlePages() (places, moved: see Pages inside pages). lockPairs: home, each location page and each replaced page.'],
          ['restoreVersion() and applyRestore()', 'Copy to staging, in one locked transaction: refuseLocked() (403 locked_blocks below owner or admin), the tenant and location columns, parent_id cleared first on every written page that exists and every kept page the settle moves, pages moving address parked on restore-<id> (so two can swap), kept pages set is_published false, renames, each page updated or inserted, parents first (by the depth of the settled path), then ensureSystemPages(). Nothing goes live.'],
          ['putLiveNow()', 'Reads the plan and liveTarget() (the version laid over the live copy: what a roll back keeps comes from the live copy, never staging, so nothing unpublished slips out; locations outside the version stay as they are live), checks it first (409 publish_check without accept_errors; nothing written), then in the locked transaction reads it again and refuses with 409 site_changed when it differs, restores staging and publishes the target (how put_live, restored_from the version, keepSchedule unless cancel_scheduled).'],
          ['How the live site reads its row', 'siteDataSvc.js resolveTenantSite() joins website_publishes on live_publish_id and tenant_id (system mode, the site is found by slug or domain) and reads its snapshot as live_snapshot; buildPublishedTenantBundle(ts, snapshot) lays it over the draft row, and a published bundle carries it as snapshot so a location page reads its frozen config and pages from the same copy. No row: 404. businessNamesSvc.js and publishCheckSvc.js read the same row.'],
          ['The Pepper mark', 'api/src/middleware/via.js (core): PEPPER_HEADER x-maca-via, AS_PEPPER, viaPepper(req), believed only beside the internal-call secret. publish_website sends AS_PEPPER, so its row reads Pepper, for <name>; website_status lists the last three publishes.'],
          ['Admin', 'PublishHistory.jsx (lazy): query publishes; each row shows whenLabel, publishedBy and restoredFrom, the first 5 changes then and N more (history-more-changes, a 48 px button on its own line under them), Published with N check errors, the Live badge (publish-live-badge). See it (history-preview: a 1-hour own link opened in a new tab, the tab opened during the tap; history-preview-error) and Share a link (history-share: onShare(id), the Preview links tab with that version chosen) on every row (part 3). Copy to staging (history-copy: Bring it back, or Undo what isn\'t published on the Live row), Put it live now (history-put-live) on all but the Live one. VersionConfirm (scrolled into view, its Yes deaf for the first 400 ms) reads publish-version [id, brand] (placeholderData keeps the panel while the brand tick refetches): lost changes, the drafts it replaces (history-drafts-replaced: lost entries of kind draft, each said to be replaced and published again, on staging or on staging and the live site), the brand tick (history-brand: Copy to staging only when brand_differs, Put live now when brand_differs or brand_differs_live, naming whose brand differs and every place the brand is read), kept, drafts (comes off the live site only for was_live), missing files (history-missing-files: missing_files, worded as put into staging or put live), the scheduled publish with a cancel tick (history-cancel-scheduled), and for Put live now the check (PublishCheck with heading and anyway props) and a second Are you sure? (history-put-live-go, then history-put-live-yes). Refused while useUnsavedCheck() finds changes not saved (history-unsaved). After either, it closes the confirm, invalidates publishes, publish-status, publish-check, publish-changes, preview-links, tenant-site, brand-defaults, website-config, website-configs, website-pages (and me with the brand), then removes the publish-version queries no confirm reads (never invalidated: Put live now can push the version out of History, and the closing confirm would read it again for a 404), and calls onRestored: settings.jsx and builder.jsx key what is open on a counter, so the open part and its page builder start afresh and undo can\'t put the old blocks back. A Put live now answered identical: true (the live site already showed the version) says the live site stays as it is and staging has the version now. What it did (publish-history-done, role status) shows under the row acted on, in place of its confirm, and is scrolled into view (scrollIntoView, block nearest, a scroll margin for the window\'s sticky header) when it appears and again once History has been read again, as Put live now adds a row at the top; at the top of the list only when that row has left History. The row: the words take the full width with the buttons under them.'],
          ['Tests', 'api/test/website-publish-history.test.mjs (who, how, changes and check errors, an identical publish, the last 10, Pepper\'s mark and a browser\'s refused, a scheduled publish\'s name, Copy to staging\'s keep lists, drafts and renames (was_live from the live copy, a page made since never live), built-in pages and a deleted location, locks, Put live now checked first and nothing written on a refusal, its brand tick judged against the live site (unticked keeps the live brand, ticked brings the version\'s), the preview\'s missing files, check and scheduled publish, a draft of a page the version has listed as replaced and replaced by both roll backs (a live page, the site\'s or a location\'s, hidden since as it is listed as hidden, on a version\'s row and the Live row; a draft matching the version that the live site hasn\'t either not listed; a page deleted since listed as deleted), the missing files counted among what the roll back takes from the version with the brand ticked and not (the version\'s logo gone counts only when ticked, the live site\'s own logo gone never), a location\'s own brand counted by the tick only while it shows, a setting listed as lost only where the roll back overwrites a change since the last publish (staging set back to the version\'s words lists nothing, a change staging shares with the version is not lost though the version writes another field of the area, the Live row lists every one, the brand ticked when staging already has the version\'s), a live page only hidden listed as hidden though the version\'s words differ, a location\'s own-look picture gone counted only while its own look is on after the roll back, View against Manage and another group\'s version), shared/test/publishCheck.test.mjs (fileAddresses, filesWords, missing_file).'],
        ]}
      />
      <DataTable
        head={['Route', 'Permission', 'Answer']}
        rows={[
          ['GET /api/website/tenant-site/publish-status', 'website view', '{ exists, publish_id, published_at, how, by_name, scheduled_publish_at, never_published, in_sync, changes }'],
          ['POST /api/website/tenant-site/publish { accept_errors? }', 'website manage', '{ publish, identical }; 409 publish_check'],
          ['GET /api/website/tenant-site/publishes', 'website view', 'The last 10 rows, newest first'],
          ['GET /api/website/tenant-site/publishes/:publishId?brand=true|false', 'website view', 'restorePreview(); 404 once the row is no longer kept or is another tenant\'s'],
          ['POST /api/website/tenant-site/publishes/:publishId/restore { brand?, cancel_scheduled? }', 'website manage', '{ version, drafts }; 403 locked_blocks with locked_ids; 404'],
          ['POST /api/website/tenant-site/publishes/:publishId/put-live { brand?, accept_errors?, cancel_scheduled? }', 'website manage', '{ publish, identical, drafts }; 409 publish_check or site_changed; 403 locked_blocks; 404'],
        ]}
      />
      <InfoBox type="warn">
        The saved copies now live in <Mono>website_publishes.snapshot</Mono>, up to 10 a site. A change that
        rewrites published copies (a field renamed, an old block shape converted, a key taken out) must rewrite
        every row there, or a roll back brings back a shape the site no longer reads.
      </InfoBox>

      <H3>Preview links</H3>
      <P>
        Website S3 part 3 (<Mono>docs/WEBSITE_BUILDER.md</Mono>), migration{' '}
        <Mono>341_website_preview_links.sql</Mono>. A link anyone can open, with no password or sign-in, showing
        one fixed copy of the site on the site&apos;s preview address <Mono>{'preview-{slug}.{root}'}</Mono>: a
        History version, or a frozen copy of what Publish would put live when the link was made. Never staging,
        never the live site, never on a custom domain. Service: <Mono>services/sitePreviewSvc.js</Mono>.
      </P>
      <DataTable
        head={['Piece', 'What it is']}
        rows={[
          ['website_preview_links', 'id, tenant_id, publish_id (the website_publishes row it shows, on delete cascade), label (80 at most), token_hash (sha256 of the token, unique; the token itself is never kept), token_hint (its last 4 characters, for the list), own (someone\'s own 1-hour Preview from History, left out of the list once it ends), ends_at, stopped_at, stopped_by, created_by (whoDid()), created_at. RLS enabled and forced.'],
          ['website_publishes kind frozen', 'how frozen: a copy of buildPublishSnapshot() made when a link to what Publish would put live is made. Never in History.'],
          ['tenant_site_slug_not_preview_prefix', 'A CHECK on every row (validated, as 082\'s staging- one): no address may start preview- (the preview address of foo is preview-foo; resolveSiteHost() reads such a host as a preview). A site already called preview-... stops migration 341, and the deploy, until its address changes. SlugSchema refuses it first, with staging- and over 55 characters (PREVIEW_SLUG_MAX: a DNS label is 63 at most).'],
          ['createPreviewLink(tenantId, { publishId, days, label, own, by })', 'Locks tenant_site (FOR UPDATE, one at a time with publishes and restores), 422 with no address or one too long, tidyCopies(), 422 past LINKS_RUNNING_MAX (50 running, own ones too), 404 for a publishId not inHistory() (another tenant\'s too); null publishId inserts the frozen row. A token of 192 random bits (32 characters). Lasts 1, 7 or 30 days, own 1 hour, by the database clock. -> { id, url, ends_at, hint, own }: the only time the token leaves the API.'],
          ['listPreviewLinks(), stopPreviewLink(), stopAllPreviewLinks()', 'The list: running links, and ended or stopped ones for a day (as tidyCopies() keeps them), own ones only while they run, newest first, never a token; each with shows (frozen or version), version_at, in_history and state (live, ended, stopped). Stop: stopped_at now. Stop all: inside PATCH /tenant-site when subdomain_slug changes (the links are on the old address), which answers stopped_previews.'],
          ['tidyCopies(tx, tenantId)', 'publishSvc.js, the one place copies are deleted, on each publish and each link made: links that ended or were stopped over a day ago; publish rows not in historyIds() (the last 10 and the live one) that no link shows; frozen rows no link shows. A version a link shows is kept past History\'s 10 while the link is kept, for the link only: History\'s routes 404 it.'],
          ['previewCopy(version, live)', 'publishSvc.js: the copy shown is the version laid over the live copy, never over staging. Every content field is set (the version\'s, else the live copy\'s, else null), so the bundle spread over the draft row never shows an unpublished value; a location the version lacks is as live. Names, the banner and live data (menus, hours, reviews, promotions) are read live, as on the live site.'],
          ['The preview address', 'routes/siteRenderer.js resolveSiteHost(): preview-{slug} gives isPreview. previewGate() runs first on every request there: X-Robots-Tag noindex, Cache-Control no-store, Referrer-Policy no-referrer. PREVIEW_ROUTES maps each route path to page (the copy), unavailable (Not available in a preview: /v/:token, its print, an order\'s status, the loyalty app\'s files) or open (robots.txt, disallow everything); every other route and every method but GET and HEAD is not found. ?preview= wins over the cookie: a running link sets mcrn_preview (host-only, until the link ends) and 302s to the same URL without the token; an ended or stopped one answers 410 with views/site/preview_ended.eta and clears the cookie; a token that finds no link answers 404 with the same view (it.gone: the link has ended, or it isn\'t the whole link, as one tidied away a day after it ended can\'t be told from one cut short), clearing the cookie when the token came from it; no token or cookie at all is not found. readPreviewLink(slug, token) is system mode and matches the token to that address\'s site only (an active tenant\'s). loadPreviewCopy() then puts the copy on req.siteHost.preview and loadTenantBundle() draws it.'],
          ['On the page', 'views/site/shared/preview_band.eta at the top of every page (previewBand(): which version, menus and prices as today, when the link ends). blocks/renderer.eta draws a block on _PREVIEW_OFF (online_ordering, loyalty_card, voucher_shop, voucher_balance, ai_chat, guestplan_widget, reservations_widget) as blocks/preview_off.eta: its heading and Not available in a preview. The block preview (/_preview/block) and the voucher shop refuse a preview address.'],
          ['Show changes', 'publishChanges(tenantId, ref) in publishSvc.js: one changed page\'s blocks, the live copy against buildPublishSnapshot(), through pageBlockChanges() (shared/blockChanges.js, the one compare): added, removed, changed, moved (dir up or down: the longest run that kept its order stays put) and parentChanged (into, out of or between Columns and Tabs, with from and to). live_path and staging_path: the page\'s address on each (/ for home, /locations/<slug> for a location page, pagePath() from shared/sitePages.js for a page, under /locations/<slug> for a location\'s own page), null where it isn\'t served (not live yet; deleted on staging).'],
          ['Admin', 'publishWindow.jsx: the Preview links tab renders PreviewLinks.jsx (lazy). It holds madeLink (the link just made, shown once with Copy the link and Open it, testids preview-link-url and preview-link-copy, kept while moving between tabs; closing the window asks until it was copied or opened, onUsed) and shareFrom (History\'s Share a link). PreviewLinks: the form (preview-link-new: preview-shows-frozen or preview-shows-version with the preview-version select over the publishes query, preview-days-1/7/30, the label, preview-link-make, preview-link-error), preview-links-no-address with no or too long an address, the list (preview-link-row with data-state; Stop it preview-link-stop, its confirm preview-link-stop-confirm and preview-link-stop-yes), preview-links-empty. PendingChanges: Show changes per change with a ref renders BlockChanges.jsx (lazy, query publish-changes [ref]; block-changes, block-change, block-changes-none, As it is now block-changes-live and As it will be block-changes-staging through useOpenPreview().open(e, path); both addresses through pageAddress() from publishWords.js, as staging-access\'s url ends in a slash and the paths start with one). blockLabel.js names a block as the outline does (Outline.jsx imports it too). TenantDomainSection: the slug check (55 at most, no preview- or staging-, worked out as the address is typed; slug-available answers whether it is free, or refuses it with its reason (a reserved name), shown under the field, in an effect that sets state when the answer comes; the reserved list is the API\'s alone). The Save (inWords() in formParts.jsx) and the check show a refusal\'s reason through refusalText(): a field\'s Zod issue (body.issues) before ApiError\'s message, which is only body.error ("Validation error"), slug-stops-previews before the save with the running count, slug-stopped-previews after it. The save sends only what changed, so a site whose address is longer than 55 (allowed before 341) still saves its other settings, and a switch someone else moved meanwhile isn\'t put back. Check it now saves nothing: it shows once the address is saved.'],
          ['Tests', 'api/test/website-preview-links.test.mjs (a link shown once; the token, its cookie and redirect serving the version, not live or staging; every route on a preview address; no link or another site\'s; the version over the live copy; a frozen copy staying as made; stopped and ended links with an own link; View against Manage and another group\'s version or link; reserved and too long addresses; auth and login refused as an address and never served as a site, even from a row that holds one; a password change keeping links and an address change stopping them; tidyCopies keeping a version past the 10 while a link shows it, and History\'s routes refusing it, then a removed link\'s page saying it has ended or isn\'t the whole link; the CHECK validated; Show changes with its paths; whenLabel() ahead and pageAddress()), shared/test/blockChanges.test.mjs (pageBlockChanges).'],
        ]}
      />
      <DataTable
        head={['Route', 'Permission', 'Answer']}
        rows={[
          ['GET /api/website/tenant-site/preview-links', 'website view', '{ links: [{ id, label, hint, own, shows, publish_id, version_at, in_history, ends_at, stopped_at, stopped_by, created_by, created_at, state }], slug, origin, can_share }'],
          ['POST /api/website/tenant-site/preview-links { publish_id, days, label, own }', 'website manage', '201 { id, url, ends_at, hint, own }; 404 a version not in History; 422 no address, too long, or 50 running'],
          ['POST /api/website/tenant-site/preview-links/:previewLinkId/stop', 'website manage', 'The link, stopped; 404 another tenant\'s'],
          ['GET /api/website/tenant-site/publish-changes?ref=', 'website view', '{ ref, label, live_path, staging_path, blocks: { added, removed, changed, moved, parentChanged, count } }; 400 a ref of another shape; 404 another tenant\'s page or location'],
          ['PATCH /api/website/tenant-site { subdomain_slug }', 'website manage', 'The row, with stopped_previews when the address changed'],
        ]}
      />
      <InfoBox type="warn">
        A new block that takes orders, money, bookings or a guest&apos;s details goes on <Mono>_PREVIEW_OFF</Mono>{' '}
        in <Mono>blocks/renderer.eta</Mono>, and a new route in <Mono>siteRenderer.js</Mono> is refused on a
        preview address until it is added to <Mono>PREVIEW_ROUTES</Mono>. Copies are deleted only by{' '}
        <Mono>tidyCopies()</Mono>.
      </InfoBox>

      <H3>Staging password</H3>
      <P>
        Migration 158: <Mono>staging_access</Mono> (one row per tenant: <Mono>password_hash</Mono>,{' '}
        <Mono>updated_by</Mono>, <Mono>updated_at</Mono>, RLS). No row = staging is open as before. Kept out of{' '}
        <Mono>tenant_site</Mono> because that row is read with <Mono>SELECT *</Mono> by the renderer and returned whole
        by the admin routes. <Mono>services/stagingAccess.js</Mono>: <Mono>hashPassword()</Mono> /{' '}
        <Mono>checkPassword()</Mono> (scrypt, random salt, <Mono>s1$salt$hash</Mono>), <Mono>cookieValue()</Mono> /{' '}
        <Mono>cookieOk()</Mono> (cookie <Mono>mcrn_staging</Mono> = issued-at + HMAC, 30 days, host-only, HttpOnly,
        SameSite=Lax, Secure on https), <Mono>previewKey()</Mono> / <Mono>previewKeyOk()</Mono> (expiry + HMAC, 10
        minutes), <Mono>safeNext()</Mono> (same-host paths only, read through <Mono>sameOriginPath()</Mono> from{' '}
        <Mono>shared/links.js</Mono> as the browser reads the Location: <Mono>//host</Mono>, a backslash, a tab or new
        line inside, or a full URL all go to <Mono>/</Mono>). Every HMAC is keyed by the stored hash, so changing
        or removing the password ends all cookies and links, and one tenant&apos;s cookie means nothing on another
        tenant&apos;s staging host.
      </P>
      <P>
        Gate: the <Mono>onRequest</Mono> hook in <Mono>routes/siteRenderer.js</Mono>, staging hosts only, every route
        in that plugin except <Mono>/robots.txt</Mono>, <Mono>/bimi.svg</Mono> and the login route. No valid cookie:
        a <Mono>?staging_key=</Mono> that checks out sets the cookie and 302s to the same URL without the key;
        otherwise 401 with <Mono>views/site/staging_login.eta</Mono> (noindex, <Mono>no-store</Mono>).{' '}
        <Mono>POST /_staging/login</Mono> (form <Mono>password</Mono> + <Mono>next</Mono>, 10 a minute per IP) sets the
        cookie and 303s back. Staging pages are sent <Mono>Cache-Control: private, no-cache</Mono>. Other plugins on the
        same host (<Mono>/order-api</Mono>, <Mono>/widget-api</Mono>, <Mono>/uploads</Mono>) aren&apos;t gated: they
        serve the same live data as production.
      </P>
      <P>
        Admin API (<Mono>routes/website.js</Mono>): <Mono>GET /website/tenant-site/staging-access</Mono> →{' '}
        <Mono>{'{ protected, updated_at, updated_by, url }'}</Mono> (never the hash);{' '}
        <Mono>PUT</Mono> the same with <Mono>{'{ password }'}</Mono> (6-200 characters, not blank) or{' '}
        <Mono>{'{ password: null }'}</Mono> to remove, owner/admin; <Mono>POST /website/tenant-site/staging-link</Mono>{' '}
        → the staging URL, with a preview key when protected. Admin UI in <Mono>components/website/previewWindow.jsx</Mono>:{' '}
        <Mono>usePreviewAccess()</Mono>, <Mono>Password</Mono> in the Preview window, and{' '}
        <Mono>useOpenPreview()</Mono> on that window&apos;s Open the preview and Show changes&apos; As it will be (opens
        the tab during the click, then sends it to the signed link, opener cleared; <Mono>(e, path)</Mono> puts the
        page&apos;s path on the link, since the key works on any staging path and the gate drops it once the cookie is
        set; a link that couldn&apos;t be made closes the tab and says why).
        The password has nothing to do with preview links: they are on another address with their own token, so
        adding, changing or removing it leaves them working (decision 17). The window says so
        (testid <Mono>staging-password-previews</Mono>).
      </P>

      <H3>Admin page</H3>
      <P>
        <Mono>admin/src/pages/Website.jsx</Mono> is two pages, <Mono>/website</Mono> and{' '}
        <Mono>/website/builder</Mono>: see Publishing (admin) above. A venue with no config row gets{' '}
        <Mono>VenueSetUp.jsx</Mono>, which POSTs <Mono>/website/config</Mono>. The parts draw with the office kit;
        what the page parts still share of their own is in{' '}
        <Mono>components/website-builder/pages/formParts.jsx</Mono> (<Mono>refusalText()</Mono>,{' '}
        <Mono>FileUpload</Mono> and <Mono>ImageField</Mono>).
      </P>

      <H3>Custom domain lifecycle</H3>
      <Code>{`1. Tenant saves tenant_site.custom_domain (PATCH /website/tenant-site).
   cleanCustomDomain(): lower case, no scheme / path / port / trailing dot,
   must be a hostname, refuses our own root and *.root (422), and another
   tenant's domain (409). Only a CHANGED domain sets
   custom_domain_verified = false (Web address sends the domain
   with every save).
2. Tenant adds DNS:
     CNAME www → {slug}.{root}
     OR
     A     @   → the IPs platformIps() returns: what {slug}.{root} and
                 the root resolve to, plus APP_PUBLIC_IPS if set.
3. Verify DNS → POST /website/tenant-site/verify-domain: resolves the
   domain's CNAME / A records, compares, sets custom_domain_verified,
   and when verified writes /var/lib/macaroonie-domains/kick.
4. The domain sync (scripts/custom-domains-sync.sh, a systemd timer every
   minute, started at once by the kick) runs the domain script:
     scripts/nginx-custom-domain.sh <domain> [www / bare twin]
   which writes sites-available/macaroonie-domain-<domain> (everything
   proxied to the API) and gets a certificate (certbot certonly --webroot).
5. siteRenderer matches the Host header to tenant_site.custom_domain
   (verified, site published).`}</Code>
      <P>
        Step 4 is what makes the domain reach the site: nginx only sends a host to the API when a
        server block names it. Without one a request for the domain lands on nginx&apos;s default
        server for the port, which on this server is certbot&apos;s port-80 block for the apex (
        <Mono>return 404</Mono>), so the guest gets a bare nginx 404 however the app is set up.
      </P>
      <H3>The domain sync</H3>
      <P>
        <Mono>scripts/install-domain-sync.sh</Mono> runs on every deploy (deploy.yml, with sudo). It
        copies both scripts to root-owned <Mono>/usr/local/sbin/macaroonie-domains-sync</Mono> and{' '}
        <Mono>/usr/local/sbin/macaroonie-domain</Mono>, makes <Mono>/var/lib/macaroonie-domains</Mono>{' '}
        (its <Mono>kick</Mono> file owned by the app user) and enables{' '}
        <Mono>macaroonie-domains.timer</Mono> (every minute) and <Mono>macaroonie-domains.path</Mono>{' '}
        (runs the service when <Mono>kick</Mono> is written). The API never runs anything as root: it
        only reads the state directory and writes <Mono>kick</Mono>.
      </P>
      <DataTable
        head={['Each run', 'What happens']}
        rows={[
          ['Reads', 'SELECT lower(custom_domain), custom_domain_verified FROM tenant_site (psql, api/.env\'s DATABASE_URL) in system mode (PGOPTIONS -c app.bypass_rls=on, as systemSql: tenant_site has forced row-level security, migration 176, and without it the query sees no rows). If that fails, or tenant_site has no rows at all, it exits 1 and changes nothing.'],
          ['Removes', 'Every macaroonie-domain-* block whose domain no tenant has saved (any verification state), with its certificate (REMOVE=1 DELETE_CERT=1) and state. The database decides, so a block made by hand for a domain nobody saved goes too.'],
          ['Switches on', 'Each verified domain without a 443 block: DNS must point only at this server (every A record in what the root resolves to plus APP_PUBLIC_IPS; any AAAA record too). Otherwise state waiting_dns with the reason, checked again every run (no certificate request, so no Let\'s Encrypt attempt). Then the domain script with the domain and its www / bare twin when the twin points here and no other tenant saved it.'],
          ['Twin later', 'For a domain already on https, the twin is added once its DNS points here. The domain script keeps https on for the main name while it asks for the bigger certificate and if that fails.'],
          ['Retries', 'A failed certificate waits 5 min, 15 min, 1 h, 6 h, then a day (Let\'s Encrypt allows 5 failed checks per name per hour). A kick retries sooner, but not within 2 minutes of the last try. Twins keep their own backoff in twins/<name>.'],
          ['Reports', '<domain>.json (status working | waiting_dns | http | error | https, message: certbot\'s Detail line or the DNS reason, attempts, last_try, next_try) and last-run, all world-readable.'],
          ['Stops', 'touch /var/lib/macaroonie-domains/disabled. One run at a time (flock); logs: journalctl -u macaroonie-domains.'],
        ]}
      />
      <P>
        <Mono>GET /website/tenant-site/dns-setup</Mono> and the verify response carry{' '}
        <Mono>server_status</Mono> from <Mono>domainServerStatus()</Mono> (reads{' '}
        <Mono>/etc/nginx/sites-enabled/macaroonie-domain-&lt;domain&gt;</Mono>: <Mono>https</Mono> when it
        listens on 443, <Mono>http</Mono> before the certificate, <Mono>none</Mono> without the file,
        null when the API isn&apos;t on the nginx server), plus <Mono>server_auto</Mono> (the sync&apos;s{' '}
        <Mono>last-run</Mono> is under 5 minutes old) and <Mono>server_state</Mono> (its{' '}
        <Mono>&lt;domain&gt;.json</Mono>, <Mono>next_try</Mono> in ms). Web address shows the
        progress while <Mono>server_auto</Mono> is on (refetching every 10 seconds until https), the
        manual command for platform admins when it is off, and links the domain only once it is{' '}
        <Mono>https</Mono>. <Mono>DOMAIN_SYNC_DIR</Mono> and <Mono>NGINX_SITES_ENABLED</Mono> override
        the paths (tests).
      </P>
      <DataTable
        head={['scripts/nginx-custom-domain.sh', 'What it does']}
        rows={[
          ['Arguments', 'The site\'s address first (as saved in Website > Domain), then any names that redirect to it (the www or bare version). All names need DNS pointing at the server. Run by the sync; by hand only to add a name the sync doesn\'t, or with the sync off.'],
          ['Certificate', 'CERT_NAME if given, else an existing certificate in /etc/letsencrypt/live covering every name, else certbot certonly --webroot (cert name = the first name; renewed by certbot\'s timer with a nginx reload). Certbot never edits the file.'],
          ['No certificate yet', 'If certbot fails (DNS not here yet, Cloudflare orange cloud), the HTTP-only block stays on, so the site works on http://, and the script exits 1 saying why. When a certificate for the main name already exists (adding a twin), https stays on with it and only the new name is left out.'],
          ['Checks', 'Warns (doesn\'t stop) when no tenant has the first name saved, when it isn\'t verified, or when the site isn\'t live (psql with api/.env\'s DATABASE_URL).'],
          ['REMOVE=1 / DRY_RUN=1', 'Take the domain off (DELETE_CERT=1 also deletes the certificate) / print the config.'],
          ['Lock', 'One run at a time (flock on /run/lock/macaroonie-domain.lock); children get the lock closed so a restarted nginx never holds it.'],
        ]}
      />
      <P>
        Tested against a local nginx, Postgres and the API with certbot stubbed: saved but not
        verified left alone, a failed certificate (http:// only, backoff, kick), https, the twin added
        later, a twin that fails keeping https, DNS pointing elsewhere and a stray AAAA record, removal
        when the domain changes or nobody saved it, the API&apos;s kick and status fields, a bad
        database URL, the off switch, the lock, and the installer (systemd-analyze verify).
      </P>
      <H3>Wildcard pieces (tenant subdomains)</H3>
      <ul className="list-disc ml-5 space-y-1.5 text-sm text-muted-foreground mb-4">
        <li>Nginx: wildcard server block for <Mono>*.macaroonie.com</Mono> proxying to the API.</li>
        <li>DNS: wildcard A record for <Mono>*.macaroonie.com</Mono> → app IP.</li>
        <li>SSL: wildcard cert via Certbot DNS-01 (Lightsail DNS hook scripts; see docs/claude/areas/infra.md).</li>
      </ul>
    </section>
  )
}
