// src/pages/docs/business-names.jsx
// The Docs page's "Business names" section (migration 337,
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
        (<Mono>docs/BUSINESS_NAMES.md</Mono>, migration 337, 6 Dec 2026). The rule is{' '}
        <Mono>shared/businessNames.js</Mono> (website area, public); the server reads its inputs in one query
        through <Mono>api/src/services/businessNamesSvc.js</Mono> (public too). Nothing else works a group&apos;s
        name out. Pull request 1 of 12 made the rule, the data and Settings, Your business; each area&apos;s
        readers move onto it in the pull requests after it (listed in the website outstanding notes).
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
        <Mono>accountTerms()</Mono> fills its <Mono>{'{brand}'}</Mono> through <Mono>fillNames()</Mono>.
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
        Each step runs on the draft and on the published copy (<Mono>tenant_site.published_snapshot</Mono>), so the
        Publish window shows no change nobody made; running it again changes nothing.
      </P>
      <ol className="space-y-1.5 text-sm text-muted-foreground list-decimal list-inside ml-2 mb-4">
        <li>Blank names (spaces, empty text) become NULL.</li>
        <li>A location&apos;s Site name equal (once trimmed, letter case counting) to the group&apos;s old Site name, Brand name or Account name, in the draft or the published copy, is cleared, before step 3 changes the Brand name. A name that differs only in letter case was typed on purpose and stays.</li>
        <li>The group&apos;s Site name is copied into its Brand name where it is set and the Brand name is empty or different (Site name wins).</li>
        <li>The header&apos;s Brand text (<Mono>header_config.brand_text</Mono>) is cleared.</li>
      </ol>
      <P>
        The group Site name column stays until pull request 12 removes it. Tests:{' '}
        <Mono>shared/test/businessNames.test.mjs</Mono>, <Mono>api/test/shell-business-details.test.mjs</Mono> (routes
        and loader) and <Mono>api/test/website-business-names.test.mjs</Mono> (the migration on the old shapes).
      </P>
    </section>
  )
}
