// src/pages/docs/business-names.jsx
// The Docs page's "Business names" section (migrations 337 and 338,
// docs/BUSINESS_NAMES.md). Docs.jsx gathers every file in this folder
// (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, Code, DataTable, InfoBox } from './parts.jsx'

export const id = 'business-names'
export const label = 'Business names'
export const order = 432

export function Section() {
  return (
    <section id="business-names" data-doc="">
      <H2>Business names</H2>
      <P>
        One rule says which name a group goes by, and fills the name placeholders in wording guests read
        (<Mono>docs/BUSINESS_NAMES.md</Mono>, migrations 337 and 338, 6 Dec 2026). The rule is{' '}
        <Mono>shared/businessNames.js</Mono> (website area, public); the server reads its inputs in one query
        through <Mono>api/src/services/businessNamesSvc.js</Mono> (public too). Nothing else works a group&apos;s
        name out. Pull request 1 of 12 made the rule, the data and Settings, Your business; each area&apos;s
        readers moved onto it in pull requests 2 to 11, and pull request 12 dropped the group Site name
        (migration 338, below).
      </P>

      <H3>The three names</H3>
      <DataTable
        head={['Name', 'Where it comes from', 'Empty']}
        rows={[
          ['Brand name', 'tenant_site.brand_name (Brand & theme), trimmed', 'The Account name, tenants.name (Platform)'],
          ['Website name', 'A location\'s own website_config.site_name, only while website_config.use_brand_override is on (ownLook() in shared/siteConfig.js, the same test mergeLocationConfig() makes)', 'The Brand name'],
          ['Legal business name', 'tenant_business_details.legal_name (Settings, Your business)', 'The Brand name'],
        ]}
      />
      <P>
        <Mono>businessNames(input)</Mono> returns <Mono>{'{ account, brand, website, legal, values, newsletter }'}</Mono>:
        each name is <Mono>{'{ name, source }'}</Mono>, source <Mono>account</Mono>, <Mono>brand</Mono>,{' '}
        <Mono>location</Mono> or <Mono>legal</Mono>. <Mono>usingLine(entry, box)</Mono> turns it into the line under
        a box left empty (&quot;Using your brand name: One Thai&quot;), null when the box has its own value.{' '}
        <Mono>values</Mono> is what the placeholders become; <Mono>newsletter</Mono> is the group&apos;s sentence
        (its own or <Mono>DEFAULT_NEWSLETTER</Mono>) with <Mono>filled</Mono>, the words guests see.
      </P>

      <H3>Placeholders</H3>
      <P>
        <Mono>fillNames(text, values, {'{ keys, html }'})</Mono> fills <Mono>{'{brand}'}</Mono> and{' '}
        <Mono>{'{legal_name}'}</Mono> (<Mono>WORDING_KEYS</Mono>), and <Mono>{'{year}'}</Mono> only where the box
        takes it (<Mono>FOOTER_KEYS</Mono>, the footer). It returns <Mono>{'{ text, unknown, used }'}</Mono>, the
        shape of <Mono>fillQrText()</Mono>. With <Mono>html</Mono> the names are escaped. A word in braces close to a
        name (another case or spacing, a letter or two off, more or less on the end: <Mono>nameKeyLike()</Mono>) stays
        as typed and is listed in <Mono>unknown</Mono>; any other word in braces is left alone, so the ordering
        block&apos;s <Mono>{'{venue}'}</Mono>, voucher cards&apos; <Mono>{'{from}'}</Mono> and <Mono>{'{value}'}</Mono>, the
        kiosk&apos;s <Mono>{'{name}'}</Mono> and booking emails&apos; <Mono>{'{{venue_name}}'}</Mono> are never filled or
        reported. <Mono>wordingProblems(text, {'{ keys, max, what }'})</Mono> gives a box&apos;s problems in words
        before Save; text is never cut short. Its over-the-limit sentence is{' '}
        <Mono>lengthProblem(text, max, what)</Mono> (counted once trimmed, null when it fits), which the Your business
        route also uses for the plain details.
      </P>
      <Code>{"wordingProblems('Send me the {brnad} news', { max: NEWSLETTER_MAX })\n// ['{brnad} isn\\'t a name we can fill in: use {brand} or {legal_name}']"}</Code>
      <P>
        The two default sentences are <Mono>DEFAULT_VOUCHER_CONSENT</Mono> (limit <Mono>VOUCHER_CONSENT_MAX</Mono>,
        600) and <Mono>DEFAULT_NEWSLETTER</Mono> (limit <Mono>NEWSLETTER_MAX</Mono>, 400). Loyalty&apos;s{' '}
        <Mono>signupWords()</Mono> fills its three joining boxes through <Mono>fillNames()</Mono> (Docs, Loyalty).
      </P>
      <InfoBox type="warn">
        <Mono>shared/loyalty.js</Mono> imports the rule, and the rule imports <Mono>shared/siteConfig.js</Mono>. Pages
        that load shared files without a bundler follow them: the online ordering page serves both from{' '}
        <Mono>SHARED_JS</Mono> in <Mono>routes/orderApi.js</Mono>; the menu screen player and the venue hub find
        them through <Mono>importClosure()</Mono>. <Mono>test/browser-modules.test.mjs</Mono> checks each tree.
      </InfoBox>

      <H3>The loader</H3>
      <P>
        <Mono>loadBusinessNames(tx, tenantId, {'{ venueId }'})</Mono> runs one query in the caller&apos;s transaction
        (tenants, tenant_site, tenant_business_details and, with a venue, that venue&apos;s website_config, read live:
        names don&apos;t wait for Publish) and returns the rule&apos;s answer with <Mono>details</Mono> (the saved card)
        and <Mono>inputs</Mono> (<Mono>account_name</Mono>, <Mono>brand_name</Mono>). Null for a tenant that
        doesn&apos;t exist.
      </P>
      <P>
        The same file holds the two other things every guest form with words to tick needs, so no area works them out
        again: <Mono>wordsFingerprint(...texts)</Mono>, the first 16 hex of sha256 of the texts joined by line breaks
        (the page sends it back, and a sale whose words changed since the page opened is refused so the guest ticks
        again, decision 8), and <Mono>privacyPagePath(tx, tenantId)</Mono>, <Mono>/p/&lt;slug&gt;</Mono> of the
        group&apos;s privacy page as the live site serves it, or null (decision 12). It reads what{' '}
        <Mono>GET /p/:pageSlug</Mono> reads: the <Mono>tenant_pages</Mono> of the live History row&apos;s copy
        (<Mono>website_publishes</Mono> through <Mono>tenant_site.live_publish_id</Mono>, migration 340), only while <Mono>tenant_site.is_published</Mono> is on (the slug privacy first,
        else a legal page whose slug holds privacy), never the draft <Mono>website_pages</Mono> rows. Unlike the
        names, it waits for Publish: a page made with Make legal pages, or renamed, since the last Publish isn&apos;t
        linked until it is served, so a guest is only pointed at a page they can open. Online ordering&apos;s{' '}
        <Mono>loadPrivacy()</Mono>, the loyalty join forms and the gift voucher shop all call it.
      </P>

      <H3>Table and routes</H3>
      <DataTable
        head={['Table', 'Purpose']}
        rows={[
          ['tenant_business_details', 'One row per group (tenant_id is the key), made on the first save: legal_name, privacy_email, company_number, registered_office, newsletter_text (empty: the default), updated_by, updated_at. RLS forced. A report decision under settings (catalogue/website.js).'],
        ]}
      />
      <DataTable
        head={['Route', 'Permission', 'What']}
        rows={[
          ['GET /api/business-details', 'settings view', '{ details, inputs, names }: the card as saved, the names it comes from, the rule\'s answer.'],
          ['PUT /api/business-details', 'settings manage', 'The whole card (every field, null or empty for none), trimmed. 400 code <field> in words (lengthProblem()) for a detail over its limit once trimmed (DETAIL_MAX: legal name 200, email 254, company number 40, registered office 400); 400 code privacy_email for an address that isn\'t one; 400 code newsletter_text with problems (words) for a misspelt placeholder or over 400 characters. Zod only stops a runaway body (10,000 characters a field). Replies as GET.'],
        ]}
      />

      <H3>Migration 337</H3>
      <P>
        Each step runs on the draft and on the published copy (<Mono>tenant_site.published_snapshot</Mono>, which
        migration 340 moved into <Mono>website_publishes</Mono>), so the Publish window shows no change nobody made;
        running it again changes nothing.
      </P>
      <ol className="space-y-1.5 text-sm text-muted-foreground list-decimal list-inside ml-2 mb-4">
        <li>Blank names (spaces, empty text) become NULL.</li>
        <li>A location&apos;s Site name equal (once trimmed, letter case counting) to the group&apos;s old Site name, Brand name or Account name, in the draft or the published copy, is cleared, before step 3 changes the Brand name. A name that differs only in letter case was typed on purpose and stays.</li>
        <li>The group&apos;s Site name is copied into its Brand name where it is set and the Brand name is empty or different (Site name wins).</li>
        <li>The header&apos;s Brand text (<Mono>header_config.brand_text</Mono>) is cleared.</li>
      </ol>
      <P>
        Tests: <Mono>shared/test/businessNames.test.mjs</Mono> and{' '}
        <Mono>api/test/shell-business-details.test.mjs</Mono> (routes and loader). The test that ran 337 on the old
        shapes went with the column in pull request 12 (it set <Mono>tenant_site.site_name</Mono>):{' '}
        <Mono>api/test/website-business-names.test.mjs</Mono> tests the dropped column (below).
      </P>

      <H3>Migration 338 (pull request 12)</H3>
      <P>
        <Mono>338_website_drop_site_name.sql</Mono> drops the group Site name, <Mono>tenant_site.site_name</Mono>.
        The Brand name and a location&apos;s own Site name (<Mono>website_config.site_name</Mono>, decision 9) stay.
        Like 337, each step runs on the draft and on the published copy and touches only rows with something to
        change; running it again changes nothing.
      </P>
      <ol className="space-y-1.5 text-sm text-muted-foreground list-decimal list-inside ml-2 mb-4">
        <li>The header&apos;s Brand text (<Mono>data.brand_text</Mono>) goes from every saved header: <Mono>tenant_site.header_config</Mono>, and each header block at any depth (Columns and Tabs hold blocks) in <Mono>tenant_site.home_blocks</Mono>, <Mono>website_config.page_blocks</Mono> and <Mono>website_pages.blocks</Mono>, and the same places in the published copy. A function made for the file (<Mono>mcrn_tmp_drop_brand_text</Mono>) walks the blocks and is dropped at its end. A key of that name on any other block stays.</li>
        <li>The names leave every published copy: <Mono>site_name</Mono> and <Mono>brand_name</Mono> from <Mono>published_snapshot.tenant_site</Mono> (since migration 340 the copies are <Mono>website_publishes</Mono> rows), and <Mono>site_name</Mono> from each <Mono>venue_configs</Mono> entry. Publish has written none of them since pull request 2.</li>
        <li>The column is dropped. No view, function, index or policy names it.</li>
      </ol>
      <P>
        <Mono>PATCH /api/website/tenant-site</Mono> and <Mono>/brand-defaults</Mono> drop a <Mono>site_name</Mono>{' '}
        in the body like any key their Zod schema doesn&apos;t name (a body with nothing else gets the usual 400, No
        fields to update), and their GETs no longer carry it. Website, Look &amp; layout&apos;s Whole website pill
        shows the Sharing picture only (<Mono>IDENTITY_PARTS.site</Mono> in <Mono>Website.jsx</Mono>). The publish
        lists in <Mono>publishSvc.js</Mono> (<Mono>TENANT_SITE_CONTENT_FIELDS</Mono>,{' '}
        <Mono>WEBSITE_CONFIG_CONTENT_FIELDS</Mono>, <Mono>PAGE_CONTENT_FIELDS</Mono>, exported for the test) hold
        columns only, and <Mono>listed()</Mono> means a roll back from publish History (Copy to staging, Put live
        now) writes back only listed fields, never a field an older snapshot still holds. The widget API&apos;s public <Mono>site_name</Mono>{' '}
        (<Mono>widgetApi.js</Mono>) is the rule&apos;s Website name, unchanged. Test:{' '}
        <Mono>api/test/website-business-names.test.mjs</Mono> (Publish and Copy to staging without the column, the
        Look &amp; layout save keeping every other field, every Help and Docs section that names{' '}
        <Mono>tenant_site.site_name</Mono> saying migration 338 dropped it). Its replay of 338 on the old shapes was
        retired with migration 340: the file&apos;s steps name <Mono>tenant_site.published_snapshot</Mono>, which is gone.
      </P>

      <H3>The website on the rule (pull request 2)</H3>
      <DataTable
        head={['Piece', 'What it does']}
        rows={[
          ['publicNames(n)', 'businessNamesSvc.js: { brand, website, legal, values, details: { privacy_email, company_number, registered_office } }, what a page may show (no inputs, no newsletter).'],
          ['it.names', 'siteDataSvc.js puts publicNames() on every bundle: the live and published tenant bundles (with the venue when the group has one location) and each location bundle (with that venue, so its own name counts while use_brand_override is on). Read live, never from the snapshot. head.eta (title, Restaurant JSON-LD, breadcrumb, og:site_name), header.eta, footer.eta and empty_state.eta read it.names.website.name; header_config.brand_text was read nowhere (migration 338 took it out of every saved header) and the group site_name column is gone (migration 338).'],
          ['The footer', 'copyrightLine(text, values) (shared/businessNames.js): the typed line or DEFAULT_COPYRIGHT (the copyright sign, {year} {legal_name}.), with {year}, {brand} and {legal_name} filled (FOOTER_KEYS). companyLine({ legal_name, company_number, registered_office }): the company line, or null when neither detail is filled. Both reach the partial through it.siteBlocks, and the canvas footer (canvas/siteBlocks.jsx) calls the same two.'],
          ['Legal pages', 'isLegalPage(page) and LEGAL_SLUGS (shared/sitePages.js): terms, privacy, cookies, or website_pages.is_legal. page_body.eta fills a legal page\'s rendered blocks and its content with fillPageNames(html, values) (fillNames with html: true, so the names are escaped). Other pages are never filled. defaultLegalContent(kind, ctx) in routes/website.js writes {brand} and {legal_name}, and the contact email and company details as they are at the time (escaped).'],
          ['POST /api/website/legal-pages', 'Website manage. Body { fresh?: boolean }. Makes the missing pages; with fresh: true it first runs refuseLockedChanges(req, every legal page\'s blocks, []) (403 locked_blocks for someone who can\'t lock), then rewrites each page\'s content, sets blocks NULL and is_legal true. Answers { pages: [{ slug, status: created | exists | refreshed }] }.'],
          ['GET /api/website/names', 'Website view. ?venue_id= optional (refuseOtherTenantsVenues checks it). { account, brand, website, legal, values, details }. The office reads it through useWebsiteNames(venueId) (components/website-builder/siteNames.js, public in areas.json, query key [website-names, venueId or group]); useRefreshNames() after a name changes; SiteNamesContext carries the names of the page being built to the canvas (PageBuilder).'],
          ['Saving a footer', 'refuseFooterNameTypos() in routes/website.js: 422 code name_placeholder with problems (wordingProblems() with FOOTER_KEYS) for a misspelt placeholder in footer_config.copyright_text or any footer block\'s, children included: PATCH /tenant-site, PATCH and POST /brand-defaults, PATCH /config, POST and PATCH /pages.'],
          ['Other readers', 'siteRenderer.js: the order, loyalty and voucher page titles, llms.txt (and publicSite.js\'s), both booking widgets (siteName: a venue\'s own name with a venue), the staging login (stagingName()). routes/themes.js sends the Brand name to the theme maker. The office: the theme maker, the wizard summary, the widget page and booking block Header text, SEO Meta title and a page\'s title hint, each with its Using line.'],
          ['Tests', 'api/test/website-names-live.test.mjs (the site, widgets, llms.txt, staging, the footer, legal pages, publishing), shared/test/publishCheck.test.mjs (name_placeholder), shared/test/businessNames.test.mjs (copyrightLine, companyLine), shared/test/siteConfig.test.mjs (no name merged, legal pages).'],
        ]}
      />
    </section>
  )
}
