// src/pages/docs/loyalty.jsx
// The Docs page's "Loyalty" section. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, DataTable } from './parts.jsx'

export const id = 'loyalty'
export const label = 'Loyalty'
export const order = 330

export function Section() {
  return (
    <section id="loyalty" data-doc="">
      <H2>Loyalty</H2>
      <P>
        Migration 211. Points, stamp cards and rewards, earned and spent at every venue of a tenant taking part,
        on the till, the self-order kiosks and online ordering; a guest web app with an emailed sign-in code;
        Apple Wallet and Google Wallet cards; a members list (basic CRM) with export and erasure. The rules live
        once in <Mono>shared/loyalty.js</Mono> (used by the API, the till, the kiosk, the guest ordering page and
        the admin); the service is <Mono>api/src/services/loyaltySvc.js</Mono>, the wallet cards{' '}
        <Mono>api/src/services/walletSvc.js</Mono>. Admin: <Mono>pages/Loyalty.jsx</Mono> (<Mono>/loyalty</Mono>,
        see The office page, below), Platform → Wallet
        (<Mono>components/platform/WalletCard.jsx</Mono>).
      </P>
      <H3>The office page (pages/Loyalty.jsx)</H3>
      <P>
        Redrawn 23 Dec 2026 (Counter step 7, <Mono>docs/OFFICE_UI.md</Mono>). Tabs in the address:{' '}
        <Mono>?tab=members</Mono> (where it opens for someone with Loyalty members; <Mono>&amp;member=&lt;id&gt;</Mono>{' '}
        opens one), <Mono>overview</Mono>, <Mono>rewards</Mono>, <Mono>stamps</Mono> and <Mono>programme</Mono>{' '}
        (Settings); <Mono>?tab=wallet</Mono> is Settings&apos; last part. Each part is its own file in{' '}
        <Mono>components/loyalty/</Mono>:
      </P>
      <DataTable
        head={['File', 'What it holds']}
        rows={[
          ['Members.jsx, MemberPage.jsx', 'The find box, the filters and the CSV behind one button, Add a member; one member: points and rewards in windows, what they hold, history, details, closing, a new card code, erasure. The list stays mounted (hidden) under an open member, so the search is still there on the way back.'],
          ['Overview.jsx', 'The figures, what needs sorting out (toSortOut()), where guests find their card, what is on.'],
          ['Rewards.jsx, StampCards.jsx', 'The lists and the windows that make or change one.'],
          ['Settings.jsx', 'The programme, Where it works, Joining (WordsBox) and The card: one draft and one SaveRow for PUT /programme, kept while moving between the parts. A refused joining word opens Joining.'],
          ['CardLooks.jsx, Wallets.jsx, WalletForms.jsx', 'The card\'s colours and the looks; whose Apple and Google accounts sign the cards (each saves on its own); the two account forms, shared with Platform.'],
          ['loyaltyWords.js', 'The page in words, with no React: loyaltySentence() (GET /programme), loyaltyFigures(), toSortOut(), rewardLine(), stampCardLine(), memberState(), ledgerLine(). Test: api/test/loyalty-office-pages.test.mjs.'],
        ]}
      />
      <H3>Tenant programmes and the network programme</H3>
      <P>
        A programme is a <Mono>loyalty_programmes</Mono> row with a scope: <Mono>tenant</Mono> (one per tenant,
        made on first read by <Mono>ensureProgramme()</Mono>, starts switched off) or <Mono>network</Mono>{' '}
        (Macaroonie&apos;s own, <Mono>tenant_id</Mono> NULL, seeded switched off). Only tenant programmes are
        built. Cross-group loyalty is switched off (migration 369, the owner&apos;s decision of 19 Dec 2026):
        nothing links a guest&apos;s memberships of different groups. Until then every join wrote{' '}
        <Mono>loyalty_identities</Mono> (the plain sha-256 of the email) and the member&apos;s{' '}
        <Mono>identity_id</Mono>; 369 removed every identity and link. Kept as scaffolding for a future network
        programme: the network row (off), the group&apos;s <Mono>network</Mono> feature switch (the Programme
        tab&apos;s Macaroonie loyalty, disabled; <Mono>PUT /api/loyalty/programme</Mono> stores false),{' '}
        <Mono>loyalty_identities</Mono> (empty) and <Mono>loyalty_members.identity_id</Mono> (NULL).
      </P>
      <P>
        The off switch is in the schema: <Mono>CHECK loyalty_members_network_off (identity_id IS NULL)</Mono>{' '}
        refuses a link from a tenant&apos;s transaction and from system mode alike, so a seed, a script or copied
        code fails loudly. <Mono>loyalty_identities</Mono> is a new kind of global table: no{' '}
        <Mono>tenant_id</Mono>, RLS forced with one policy, <Mono>system_only</Mono>{' '}
        (<Mono>app.bypass_rls = &apos;on&apos;</Mono>), so a tenant&apos;s transaction reads no row and can&apos;t
        write one; its <Mono>email_hmac</Mono> is to hold an HMAC-SHA256 of the trimmed, lower-cased email under
        a platform key, never a plain sha-256. <Mono>linkNetworkIdentity(tenantId, memberId)</Mono>{' '}
        (<Mono>services/loyaltySvc.js</Mono>) is the one seam a network step fills: it returns{' '}
        <Mono>{'{ linked: false, reason: \'off\' }'}</Mono> and nothing calls it. Its doc comment lists the four
        conditions it must check then (the network row on, the group taking part, the guest&apos;s own consent
        in their signed-in web app, the platform key); outstanding 439 lists what turning it on needs.
      </P>
      <H3>Tables</H3>
      <DataTable
        head={['Table', 'Holds']}
        rows={[
          ['loyalty_programmes', 'enabled, accounts_open (guest accounts with the programme off, migration 325; only Vouchers sets it), settings (normaliseProgramme(): name, points { label, per_pound, min_spend_pence, welcome, expiry_months }, features { points, stamps, rewards, wallet_apple, wallet_google, web_app, network }, channels { till | kiosk | online: { earn, redeem } }, venue_ids (null = every venue), signup { ask_phone, terms_text, marketing_text, welcome_text, account_terms_text }, card colours), member_seq.'],
          ['loyalty_rewards', 'data (normaliseReward(): kind amount_off | percent_off | free_item, value, item_ids / section_ids, min_spend_pence, channels, valid_days, image), points_cost (null = not for points), is_active, sort_order.'],
          ['loyalty_stamp_cards', 'data (normaliseStampCard(): stamps_needed, earn { per item | visit, item_ids, section_ids, min_spend_pence, max_per_sale }), reward_id (ON DELETE RESTRICT).'],
          ['loyalty_members', 'The guest\'s account: member_no (9 digits, Luhn), card_token (the QR code, unique), status active | closed | erased, name, email, email_hash, phone, points, points_earned / spent, visits, spend_pence, consents ({ terms, account, marketing }), notes, tags, customer_id, identity_id (the cross-group link: always NULL, CHECK loyalty_members_network_off, migration 369), wallet_token (sealed) and wallet times, joined_at (the account made), loyalty_joined_at (in the programme since; NULL = an account only, migration 325), joined_channel (web | till | kiosk | online | staff | voucher).'],
          ['loyalty_ledger', 'Every change of points or stamps: kind earn | redeem | release | adjust | welcome | expire | stamps | card_full, points, stamps, stamp_card_id, source (check | order | redemption | staff | join | expiry | stamp_card + source_id), venue, channel, spend. A redemption takes and gives back points once (partial unique index).'],
          ['loyalty_member_rewards', 'Rewards a member holds (from a full stamp card or given by staff): available | reserved | used | expired | cancelled, expires_at.'],
          ['loyalty_redemptions', 'A reward taken out to spend: reserved (points taken at once) → used (on a check or an order) or released (points / held reward back). channel, venue, check_id or order_id, discount (what it may take off), used_event_id, expires_at (2 hours; an online order\'s 1 day).'],
          ['loyalty_identities', 'Cross-group scaffolding (migration 369): global (no tenant_id), RLS forced with one policy system_only (system mode only), empty; email_hmac (an HMAC-SHA256 of the email under a platform key, never a plain sha-256), created_at. Nothing writes it; the minute sweep deletes any identity no member uses.'],
          ['loyalty_codes / loyalty_sessions', 'The web app\'s emailed codes (hash of email + code, attempts, 15 minutes) and sign-ins (hash of the token, 120 days).'],
          ['loyalty_wallet_settings / loyalty_wallet_devices', 'A tenant\'s own Apple / Google accounts (sealed) and the Apple devices holding a member\'s pass (push tokens sealed).'],
          ['pos_checks / orders', 'loyalty_member_id and loyalty_settled_key (what settling last saw).'],
        ]}
      />
      <P>
        Every table has forced RLS. Modules <Mono>loyalty</Mono> (programme, rewards, stamp cards, wallet) and{' '}
        <Mono>loyalty_members</Mono> (the members list: personal data), group <Mono>loyalty</Mono>; the
        migration adds a Loyalty link after Customers in every tenant&apos;s main menu.
      </P>
      <H3>Earning: settling a sale</H3>
      <P>
        Points and stamps are never added by the device. <Mono>settleCheck(tenantId, venueId, checkId)</Mono>{' '}
        and <Mono>settleOrder(tenantId, orderId)</Mono> work out what a sale should give its member now
        (<Mono>pointsFor()</Mono> on the spend after discounts, without tips or charges, less refunds;{' '}
        <Mono>stampsFor()</Mono> per active card; nothing while the channel doesn&apos;t earn at the venue) and
        add the difference from what the ledger already holds for that source (<Mono>settleSource()</Mono>,
        under an advisory lock per source). So a refund, a member put on after paying, or a member changed on
        the check all settle by themselves, and running it twice changes nothing. A till check earns once{' '}
        <Mono>closed</Mono>; an online order once paid (or completed). A full stamp card gives its reward
        (<Mono>fillStampCard()</Mono>, one held reward per filling, keyed so it is given once) and the extra
        stamps carry on.
      </P>
      <P>
        Calls: <Mono>settleChangedChecks()</Mono> after <Mono>POST /pos-api/events</Mono> (checks with a member
        or a reward), <Mono>settleLoyalty()</Mono> after every online order change in{' '}
        <Mono>orderSvc.js</Mono>, both not awaited. <Mono>sweepLoyalty()</Mono> in the minute hold sweep
        settles anything whose <Mono>loyalty_settled_key</Mono> is behind (checks of the last 30 days, orders
        of 60), releases reservations past their time that are on no check, takes off points past the
        programme&apos;s expiry (the whole balance after the months with no activity), marks held rewards past
        their date expired, and deletes old codes and sessions; then, in its own try, deletes cross-group
        identities no member uses, 500 at a time; then <Mono>pushWalletUpdates()</Mono>.
      </P>
      <P>
        The identities delete is two statements in one system-mode <Mono>READ COMMITTED</Mono> transaction
        (<Mono>withSystem()</Mono>). The first selects the unused identities <Mono>FOR UPDATE SKIP LOCKED</Mono>,
        passing over any a linking transaction holds (its foreign-key check&apos;s key share lock). Its snapshot
        can be from before a link that commits while it runs, and that row is then free to lock, so the second
        statement deletes only the locked ids that are still unused, read with a fresh snapshot once the locks
        are held: a link committed meanwhile keeps its identity, and a link tried after the locks waits and then
        fails (<Mono>23503</Mono>). One <Mono>DELETE ... WHERE NOT EXISTS</Mono> statement, even with{' '}
        <Mono>SKIP LOCKED</Mono>, would read the old snapshot and delete the identity, and{' '}
        <Mono>ON DELETE SET NULL</Mono> would clear the new link without an error. Nothing links today (the
        CHECK), so this is for the network step to rely on.
      </P>
      <H3>Spending: reserve, use, release</H3>
      <P>
        <Mono>reserveReward()</Mono> takes a reward out for a member at a venue and channel: points off now
        (ledger <Mono>redeem</Mono>) or the held reward reserved, and a <Mono>loyalty_redemptions</Mono> row
        with the discount it may give. The till and kiosk then put the member on the check (event{' '}
        <Mono>check.member_set</Mono>) and the reward on it (<Mono>discount.applied</Mono> with{' '}
        <Mono>loyalty_redemption_id</Mono>, made by <Mono>tillDiscount()</Mono>). The sequencer asks{' '}
        <Mono>loyaltyNeed()</Mono> / <Mono>loyaltyProblem()</Mono> against the store&apos;s{' '}
        <Mono>loadLoyaltyRedemption()</Mono> (same venue, same member, not used by another event, not
        released, the discount no bigger than allowed and on a dish it covers) and marks it used once with{' '}
        <Mono>useLoyaltyRedemption()</Mono>. A store without them (the venue hub) refuses: rewards need the
        internet. A member can&apos;t be taken off a check while a reward is on it. Settling releases a
        redemption whose discount came off, whose check was voided or merged, or that never made it onto a
        closed check (<Mono>releaseRedemption()</Mono>: points or held reward back, once).
      </P>
      <P>
        Kiosk orders are built by <Mono>kioskOrder()</Mono> with <Mono>opts.loyalty</Mono>{' '}
        (<Mono>{'{ member, rewards: [{ redemption_id, reward }] }'}</Mono>): the member event, then a discount per
        reward; one that no longer fits the basket is left off (<Mono>skipped</Mono>) and goes back when the
        order closes. <Mono>KIOSK_EVENTS</Mono> takes <Mono>check.member_set</Mono> and only loyalty discounts.
        Online, the quote prices picked rewards with <Mono>rewardDiscount()</Mono> inside{' '}
        <Mono>priceBasket()</Mono> (last, on what combos and promotions left; error code <Mono>reward</Mono>),
        and <Mono>createOrder()</Mono> reserves them in the order&apos;s transaction (all rolled back if
        anything refuses), with the order&apos;s <Mono>loyalty_member_id</Mono>; cancelling, rejecting or
        expiring releases them.
      </P>
      <H3>Guest accounts apart from the programme (migration 325)</H3>
      <P>
        A <Mono>loyalty_members</Mono> row is the guest&apos;s account (docs/VOUCHERS.md section 3): one per email
        per tenant, with its sign-in and consents. It is in the points programme once{' '}
        <Mono>loyalty_joined_at</Mono> is set; without it, it is an account only, made for gift vouchers while
        the programme is off (or with the account words while it is on), which earns nothing, holds no rewards
        and has no card. The rules are in <Mono>shared/loyalty.js</Mono>: <Mono>accountsOpen(p)</Mono>{' '}
        (<Mono>p.enabled || p.accounts_open</Mono>), <Mono>inProgramme(m)</Mono>{' '}
        (<Mono>!!m.loyalty_joined_at</Mono>), <Mono>accountParts(programme, member, {'{ vouchers }'})</Mono>{' '}
        ({'{ card, points, stamps, rewards, wallet, join, vouchers }'}: the card and the rest only while the
        programme is on and they are in it, join while it is on and they aren&apos;t, vouchers while accounts are
        open and the caller says Gift vouchers are on: from step A2 <Mono>routes/loyaltyApi.js</Mono> passes{' '}
        <Mono>vouchersHere()</Mono>, vouchers&apos; <Mono>siteVouchers()</Mono> read live, not{' '}
        <Mono>accounts_open</Mono>).
      </P>
      <H3>Joining words and the names rule (docs/BUSINESS_NAMES.md, PR 5)</H3>
      <P>
        The three wording boxes, <Mono>signup.terms_text</Mono>, <Mono>signup.marketing_text</Mono> and{' '}
        <Mono>signup.account_terms_text</Mono>, are stored as typed (trimmed; <Mono>&apos;&apos;</Mono> when empty, never cut)
        and filled in when they are read: <Mono>signupWords(settings, names)</Mono> in <Mono>shared/loyalty.js</Mono> gives{' '}
        {'{ terms_text, marketing_text, account_terms_text }'} with <Mono>{'{brand}'}</Mono> and{' '}
        <Mono>{'{legal_name}'}</Mono> filled by <Mono>fillNames()</Mono> from <Mono>names.values</Mono>. An empty box gives its
        default (<Mono>DEFAULT_TERMS</Mono>, <Mono>DEFAULT_ACCOUNT_TERMS</Mono>); an empty newsletter box gives the
        group&apos;s newsletter sentence, <Mono>names.newsletter.filled</Mono> (decision 13).{' '}
        <Mono>signupProblems(signup)</Mono> runs <Mono>wordingProblems()</Mono> on each box with its limit in{' '}
        <Mono>SIGNUP_BOXES</Mono> (600, 400, 600) and returns {'{ [box]: [sentences] }'} for the boxes with problems.
      </P>
      <P>
        The names come from <Mono>loadBusinessNames(tx, tenantId)</Mono> (no venue: loyalty uses the group&apos;s Brand
        name, decision 15), read live (decision 3). <Mono>joiningWords(tx, tenantId, programme)</Mono> in{' '}
        <Mono>services/loyaltySvc.js</Mono> is the one server read: joinMember(), joinLoyalty() and joinAnswers() record
        its filled words in <Mono>consent.terms</Mono> / <Mono>consent.account</Mono> / <Mono>consent.marketing</Mono>, so a
        member keeps what they saw. <Mono>tenantSite()</Mono> carries <Mono>names</Mono> and its <Mono>name</Mono> is{' '}
        <Mono>names.brand.name</Mono> (no Site name, no account name of its own): the web app&apos;s title, the sign-in email,
        the wallet passes and <Mono>deviceLoyalty()</Mono>&apos;s <Mono>signup</Mono> (the till&apos;s join form, the kiosk and
        the ordering page) all read it.
      </P>
      <P>
        The privacy link (decision 12): <Mono>privacyUrl()</Mono> in <Mono>routes/loyaltyApi.js</Mono> is ordering&apos;s{' '}
        <Mono>loadPrivacy()</Mono> (the group Privacy page the live site serves, <Mono>privacyPagePath()</Mono>) made absolute on <Mono>tenantSite().origin</Mono>, or null.{' '}
        <Mono>GET /t/:slug</Mono> returns it as <Mono>signup.privacy_url</Mono> (the web app shows{' '}
        <Mono>See our privacy policy</Mono> on both join forms), and the web joins record it as{' '}
        <Mono>policy_url</Mono> beside the agreed words. The till&apos;s join records none.
      </P>
      <DataTable
        head={['Function (services/loyaltySvc.js)', 'Does']}
        rows={[
          ['setAccountsOpen(tx, tenantId, on)', 'Public, for Vouchers: opens or closes accounts while the programme is off. Nothing else sets accounts_open; the programme\'s PUT leaves it alone.'],
          ['joinMember(tx, { ..., loyalty, policyUrl })', 'Refused only while accounts are closed. loyalty (the programme tick, default true) joins the programme, with its welcome points, only while it is on; otherwise an account only, consent.account = the account words (joiningWords(), filled in) with the time and, from the web, policy_url. An active account only coming back with loyalty while the programme is on joins it ({ created: false, joined: true }), and joinAnswers() keeps what the form gave: the name and phone typed (the customer row too; a blank phone keeps theirs) and a newsletter yes with consent.marketing (a no never unsubscribes). A closed membership coming back with loyalty keeps its first loyalty_joined_at; coming back on the account words (loyalty false or the programme off) it is an account only: loyalty_joined_at NULL, the old consent.terms dropped (consent.account kept), its points left on the row, hidden until it joins again (D18). Writes no cross-group link (identity_id NULL; a membership coming back drops one, migration 369).'],
          ['linkNetworkIdentity(tenantId, memberId)', 'Cross-group loyalty, switched off (migration 369): returns { linked: false, reason: \'off\' } and writes nothing; nothing calls it. The seam the network step fills, after dropping CHECK loyalty_members_network_off; its doc comment lists the conditions it must then check (outstanding 439).'],
          ['joinLoyalty(tx, member, { programme, channel, by, policyUrl })', 'A later join (the guest\'s Join, the till, staff): loyalty_joined_at = now(), consent.terms (the filled words) recorded with the channel and, from the web, policy_url, welcome points once (giveWelcome() checks the ledger for a welcome row).'],
          ['settleCheck() / settleOrder()', 'Earning targets only for a member inProgramme, and only for a sale that became theirs at or after loyalty_joined_at: a check by the later of its first check.closed event and the last check.member_set naming the member (pos_events.created_at, the server\'s clock, so a till\'s clock doesn\'t matter; a card shown after paying still counts); an order by placed_at. A sale settled again after a late join gives nothing for before it. A member on a sale who doesn\'t earn for it is passed to settleSource() in upTo: they keep no more than the ledger already gave for that source (a sale of a membership closed before keeps its points less refunds; nothing is ever added, and no visit is counted). Otherwise unchanged: what the sale should give now minus the ledger.'],
          ['memberSummary()', 'An account only: { id, member_no, name, email, phone, status, joined_at, marketing_opt_in, in_programme: false, account_only: true } (no card token, points, stamps or rewards). spendableRewards() is empty and reserveReward() refuses (422).'],
          ['exportMember()', 'Adds account { in_programme, joined_programme_at, account_consent, programme_consent } and the loyalty_joined_at column.'],
          ['requestSignInCode()', 'Open while accountsOpen(); the guest email kind loyalty.code (below). With the programme off the email says "your account at <brand>" (tenantSite().name, the names rule).'],
          ['joiningWords(tx, tenantId, programme)', 'signupWords() with loadBusinessNames(): the joining words as guests see them and as recorded.'],
        ]}
      />
      <P>
        The sign-in code email (the email designer&apos;s PR 4) is the kind <Mono>loyalty.code</Mono> in{' '}
        <Mono>shared/emails/loyalty.js</Mono>: one design for the group (venue false), details required (a{' '}
        <Mono>code</Mono> part, drawn large), subject fields <Mono>brand</Mono>, <Mono>account_name</Mono> and{' '}
        <Mono>code</Mono>, its own fields <Mono>account_name</Mono>, <Mono>what_words</Mono>, <Mono>minutes</Mono>{' '}
        and <Mono>code</Mono>. <Mono>fieldsFor()</Mono> fills them from the programme&apos;s on switch and name and the
        business (the brand, else the mail venue&apos;s name, else us): the programme&apos;s name and name at business
        while it is on, business account and your account at business while it is off.{' '}
        <Mono>detailsFor()</Mono> gives the code part. <Mono>requestSignInCode()</Mono> stores the code, picks the sender
        with <Mono>mailVenue(tx, tenantId)</Mono> of <Mono>services/guestEmails.js</Mono> (a venue with email settings
        first, then the booking widget&apos;s venue, then the oldest) and calls <Mono>buildGuestEmail()</Mono>, all
        inside its <Mono>withTenant()</Mono>; after it, <Mono>renderGuestEmail()</Mono> gives the subject, the HTML and
        the plain text, and <Mono>sendEmail()</Mono> sends them with <Mono>mailFrom(settings, business)</Mono> (the
        settings&apos; From name, else the brand). The send is not awaited: the reply is the same whether it goes or
        not. The code emails are not in <Mono>email_log</Mono>.
      </P>
      <P>
        Pages: <Mono>loyaltyPageData(tenantId, slug, base, {'{ accounts }'})</Mono> serves mode{' '}
        <Mono>account</Mono> (title Your account) when the programme is off and accounts are open, only for{' '}
        <Mono>loyalty.{'{root}'}/&lt;slug&gt;</Mono> (<Mono>routes/loyaltySite.js</Mono> passes{' '}
        <Mono>accounts: true</Mono>), so the guest&apos;s account needs no published site. The site&apos;s own{' '}
        <Mono>/loyalty</Mono> stays the programme&apos;s only. In <Mono>loyaltyApp.js</Mono>,{' '}
        <Mono>mountLoyalty()</Mono> draws the account (details, data, delete; Join while the programme is on;
        from step A2 two tabs, Vouchers and Settings, while it shows gift vouchers) whenever{' '}
        <Mono>me.parts.card</Mono> is false, and <Mono>mountSignIn(root, {'{ slug, api, title, onSession }'})</Mono>{' '}
        is the sign-in steps on their own (one implementation, <Mono>signInFlow()</Mono>, through{' '}
        <Mono>setSession()</Mono> and the <Mono>mcrn-loyalty-session</Mono> event), for the voucher blocks.
        Till: while the programme is off, the till looks nobody up; while it is on, <Mono>lookup</Mono> returns
        an account only with <Mono>in_programme: false</Mono> (a kiosk never gets one), and{' '}
        <Mono>LoyaltyModal.jsx</Mono> opens Join with their name and email. Reports: the{' '}
        <Mono>loyalty.members</Mono> subject has <Mono>in_programme</Mono> and <Mono>joined_programme_at</Mono>,
        its day is the programme join (the account&apos;s for an account only), and the members starter is
        filtered to In the programme, its drill rows starting with <Mono>joined_programme_at</Mono>. Its
        measures count people in the programme (<Mono>members</Mono>, <Mono>joined</Mono>,{' '}
        <Mono>points_balance</Mono>, <Mono>average_points</Mono>, <Mono>on_newsletter</Mono>,{' '}
        <Mono>in_wallets</Mono> all have <Mono>loyalty_joined_at IS NOT NULL</Mono>), as the Loyalty page&apos;s
        figures do, and <Mono>accounts_only</Mono> counts active accounts only.
      </P>
      <H3>Gift vouchers on the card (gift vouchers step A2, no migration)</H3>
      <P>
        The card&apos;s <Mono>Vouchers</Mono> tab is the guest account&apos;s gift vouchers (docs/VOUCHERS.md
        section 3). It shows when the host asks for it (<Mono>opts.parts.vouchers</Mono>, off unless true: the web
        app <Mono>views/site/loyalty.eta</Mono> asks, the <Mono>loyalty_card</Mono> block asks unless{' '}
        <Mono>show_vouchers</Mono> is false; the voucher balance block mounts the account mode under its own
        list and doesn&apos;t), and <Mono>GET /loyalty-api/t/:slug</Mono>&apos;s <Mono>account.vouchers</Mono> and
        the member&apos;s <Mono>parts.vouchers</Mono> are true: Gift vouchers on with the site&apos;s address
        (<Mono>vouchersHere()</Mono> in <Mono>routes/loyaltyApi.js</Mono>, vouchers&apos; public{' '}
        <Mono>siteVouchers()</Mono>) and accounts open (<Mono>accountParts()</Mono>), which is when{' '}
        <Mono>/voucher-api</Mono>&apos;s account routes answer. Tabs: in the programme My card, History, Vouchers,
        Settings; an account only Vouchers (first) and Settings.
      </P>
      <P>
        The tab calls vouchers&apos; routes with the same sign-in (<Mono>Authorization: Loyalty &lt;session&gt;</Mono>,{' '}
        <Mono>vcall()</Mono>; a 401 signs the card out): <Mono>GET /voucher-api/t/:slug/me/vouchers</Mono> when the
        tab opens (listed again each time: the lazy attach), <Mono>GET .../me/vouchers/:id/code</Mono> for Show code
        (the code and <Mono>qrSvg()</Mono> of its QR text, hidden on leaving the tab), <Mono>POST .../me/vouchers</Mono>{' '}
        for Add a gift voucher. The server decides and words everything shown (<Mono>voucherLookup.js</Mono>{' '}
        <Mono>accountView()</Mono>: held vouchers in full, gifts sent without their balance, D15); the card only
        draws it (<Mono>heldVoucherHtml()</Mono>, <Mono>giftHtml()</Mono>, <Mono>voucherHistoryHtml()</Mono>, CSS{' '}
        <Mono>mloy-v-*</Mono>, <Mono>mloy-more</Mono> with its marker as <Mono>display: list-item</Mono>). A
        voucher&apos;s heading is <Mono>voucherHeading()</Mono>, the same rule as <Mono>whatOf()</Mono> in{' '}
        <Mono>voucherApp.js</Mono>. A voucher&apos;s page (<Mono>/v/&lt;token&gt;</Mono>) is on the tenant&apos;s site,
        so on <Mono>loyalty.{'{root}'}</Mono> the page passes <Mono>voucherSite</Mono>, the site&apos;s address
        (<Mono>loyaltyPageData()</Mono>&apos;s <Mono>siteOrigin</Mono> from <Mono>tenantSite().origin</Mono>), and the
        card makes the link absolute; on the site it stays relative. <Mono>routes/loyaltySite.js</Mono> passes{' '}
        <Mono>/voucher-api/</Mono> through on the loyalty address (beside <Mono>/loyalty-api/</Mono>), and answers
        its 404 page only while the reply hasn&apos;t gone (<Mono>reply.sent</Mono>: <Mono>serveLoyaltyApp()</Mono>{' '}
        answers with the reply, which <Mono>await</Mono> unwraps to undefined).
      </P>
      <P>
        Every action on the tab draws the whole tab again (<Mono>render()</Mono> replaces the card&apos;s HTML), so
        its state lives in <Mono>vs</Mono>: what is typed in Add a gift voucher is copied into{' '}
        <Mono>vs.addCode</Mono> / <Mono>vs.addEmail</Mono> on every input (A2 review fixes), and Show code and
        Hide the code redraw through <Mono>redrawVouchers()</Mono>, which puts the focus and the caret back in the
        box the guest was typing in. Add&apos;s words (<Mono>vs.addError</Mono>, <Mono>vs.addMsg</Mono>) are about
        the add just made: <Mono>clearAddWords()</Mono> runs on Show code, Hide the code and a tab switch. What was
        typed stays until it is added or the guest signs out (<Mono>resetVouchers()</Mono>).
      </P>
      <P>
        Builder: <Mono>editors/LoyaltyCardEditor.jsx</Mono> has the Vouchers tab option; the canvas{' '}
        <Mono>LoyaltyCardCanvas</Mono> frames the real card (Website CMS, Live blocks in the builder). Signed in
        (sample), while Gift vouchers are on (<Mono>bundle.site_vouchers</Mono>), gives the sample member a gift
        voucher: <Mono>sampleHeldVoucher()</Mono> (<Mono>services/blockPreview.js</Mono>, the shape of a held voucher
        from <Mono>/me/vouchers</Mono>, worded by <Mono>balanceWords()</Mono>, <Mono>expiryWords()</Mono> and{' '}
        <Mono>spendWords()</Mono> from <Mono>shared/vouchers.js</Mono>) reaches the card as{' '}
        <Mono>opts.sampleVouchers</Mono>, and its Vouchers tab shows it without asking the API. Its preview chips
        (Signed out, Signed in (sample)) are 48 px buttons with <Mono>touch-manipulation</Mono>. Tests: the A2 test in <Mono>api/test/loyalty-page.test.mjs</Mono> (the
        block&apos;s option, <Mono>account.vouchers</Mono> with Gift vouchers on and off, the account page on{' '}
        <Mono>loyalty.{'{root}'}/&lt;slug&gt;</Mono> with the programme off listing, showing and refusing through{' '}
        <Mono>/voucher-api</Mono> there) and the loyalty test in <Mono>system-paths.test.mjs</Mono>.
      </P>
      <H3>Device routes (routes/loyaltyPos.js, inside the /pos-api device scope)</H3>
      <DataTable
        head={['Route', 'Does']}
        rows={[
          ['POST /pos-api/loyalty/lookup', '{ code } (a scanned card, ML1.<token>, or a member number) or { q } (tills only: exact email by hash, phone, name, member number). Returns members (memberSummary(): points, stamps, rewards to spend; a kiosk gets the first name only, no email or phone) and whether earn / redeem are on here.'],
          ['POST /pos-api/loyalty/members', 'Tills only, the programme on: join a guest (agreed: true required), 201 new or 200 the existing member ({ created, joined }: joined = an account only with that email joined the programme now).'],
          ['POST /pos-api/loyalty/redemptions', '{ member_id, reward_id | member_reward_id, check_id }: reserve a reward for this device\'s venue and channel.'],
          ['POST /pos-api/loyalty/redemptions/:id/release', 'Put back a reward that never went on the check.'],
        ]}
      />
      <P>
        <Mono>deviceLoyalty(tx, tenantId, venueId, channel)</Mono> puts <Mono>loyalty</Mono> (null = off here)
        into <Mono>tillConfig()</Mono>, <Mono>kioskConfig()</Mono> and the ordering page&apos;s venue reply.
        Till: <Mono>pos/src/components/LoyaltyModal.jsx</Mono> (check actions → the programme&apos;s name;{' '}
        <Mono>QrScan.jsx</Mono> uses <Mono>BarcodeDetector</Mono> where the browser has it, else a scanner
        typing into the box). Kiosk: <Mono>pos/src/kiosk/Loyalty.jsx</Mono> (<Mono>LoyaltyBlock</Mono> on the
        order page, the scan sheet, the join QR code), <Mono>state.loyalty</Mono> and{' '}
        <Mono>loyaltyForOrder()</Mono> in <Mono>kiosk/store.js</Mono>, words <Mono>loyalty_*</Mono> in{' '}
        <Mono>shared/kioskText.js</Mono> (nine languages). Previews show the block but never take a reward out.
      </P>
      <H3>The guest web app and its API (routes/loyaltyApi.js, /loyalty-api)</H3>
      <P>
        The guest&apos;s card, sign-in and join are one module, <Mono>api/src/assets/loyaltyApp.js</Mono>,
        served as <Mono>/loyalty-api/app.js</Mono>: <Mono>mountLoyalty(el, opts)</Mono> draws into any element
        (styles scoped to <Mono>.mloy</Mono>, coloured by <Mono>--mloy-*</Mono> variables the host sets; opts{' '}
        <Mono>slug</Mono>, <Mono>title</Mono>, <Mono>alwaysTitle</Mono>, <Mono>intro</Mono>, <Mono>titleTag</Mono>,{' '}
        <Mono>parts</Mono> {'{ how, stamps, rewards, history, settings, wallet, vouchers }'}, <Mono>voucherApi</Mono>,{' '}
        <Mono>voucherSite</Mono>, <Mono>autofocus</Mono>). Two
        hosts use it: the stand-alone web app <Mono>views/site/loyalty.eta</Mono> (served by{' '}
        <Mono>serveLoyaltyApp()</Mono> in <Mono>services/loyaltyPage.js</Mono> with its own manifest and a small
        service worker) at <Mono>loyalty.{'{root}'}/&lt;site slug&gt;</Mono> (<Mono>routes/loyaltySite.js</Mono>,
        platform host kind <Mono>loyalty</Mono>, reserved subdomain), and the website&apos;s{' '}
        <Mono>loyalty_card</Mono> block (below) on the built-in Loyalty page <Mono>/loyalty</Mono> or any page.
        The session is kept in <Mono>localStorage</Mono> <Mono>mcrn_loyalty_&lt;slug&gt;</Mono>; the ordering page
        reads the same key, so one sign-in covers both on the tenant&apos;s site. A sign-in or sign-out
        dispatches <Mono>mcrn-loyalty-session</Mono> on <Mono>window</Mono> (and other tabs see the storage
        event), so every card block and the ordering page on the page follow it.
      </P>
      <DataTable
        head={['Route', 'Does']}
        rows={[
          ['GET /t/:slug', 'The programme in public words: name, points (label, per pound, welcome), how (earnText()), rewards for points, stamp cards, the sign-up words (signupWords(): terms_text, marketing_text, account_terms_text, the names filled in) and privacy_url (the published Privacy page, or null), web_app, which wallets are on, and account { loyalty (the programme on), vouchers (Gift vouchers on and accounts open: the card\'s Vouchers tab, step A2) }. With the programme off and accounts open, nothing of the programme. 404 while both are closed (accountsOf()). Signing in needs the web app on, or online ordering earning or spending, or accounts open.'],
          ['POST /t/:slug/code', 'Email a six-digit code (15 minutes; the reply is the same for members and others; at most 4 an hour per address, 6 a minute per IP), the loyalty.code email from the guest email designer.'],
          ['POST /t/:slug/verify', 'A member gets { session, member }; anyone else a join ticket (30 minutes). Five wrong tries end the code.'],
          ['POST /t/:slug/join', 'With the join ticket, a name, agreed: true and loyalty (the programme tick: true = the programme\'s words, the default; false = the account\'s), optional phone and newsletter: 201. In the programme (with the welcome points) only while it is on and loyalty is true; otherwise an account only.'],
          ['POST /t/:slug/me/join-loyalty', '{ agreed: true }: an account only joins the programme (422 while it is off); the card, the welcome points.'],
          ['GET /t/:slug/me, /me/rewards', 'The card (Authorization: Loyalty <session>): points, stamps, held rewards, history, the QR code, and parts (accountParts()). Without the card (an account only, or the programme off): { id, name, email, phone, marketing_opt_in, joined_at, in_programme, account_only: true, parts, history: [] }. /me/rewards (the ordering page) also returns the member\'s name, email, phone and in_programme to fill checkout. The wallet routes refuse an account only (409).'],
          ['GET /app.js, /qr.js', 'assets/loyaltyApp.js (the card for the web app and the Loyalty card block) and shared/qr.js. Public, cached 5 minutes.'],
          ['PATCH /t/:slug/me, POST /me/new-card, GET /me/export, POST /me/delete, POST /me/signout', 'Their details and newsletter, a new card token, their data as JSON, erase themselves, sign out.'],
          ['POST /t/:slug/me/wallet/apple, GET /pass/loyalty.pkpass', 'A signed link (15 minutes) to the member\'s .pkpass (applePass(): pass.json, icons drawn in the brand\'s colours, manifest, PKCS#7 signature by openssl, zipped without dependencies).'],
          ['POST /t/:slug/me/wallet/google', 'The Add to Google Wallet link (googleSaveUrl(): a loyalty class and object in an RS256 JWT).'],
          ['/apple/v1/...', 'Apple\'s pass web service: register / unregister a device, the serials updated since, the latest pass, the log. The pass\'s serial is the member id; its authenticationToken is the sealed wallet_token.'],
        ]}
      />
      <H3>Wallet accounts</H3>
      <P>
        Macaroonie&apos;s Apple Pass Type ID (certificate, key, Apple WWDR) and Google Wallet issuer (service
        account) are saved on the Platform page (<Mono>platform_secrets</Mono> <Mono>wallet_apple</Mono> /{' '}
        <Mono>wallet_google</Mono>, sealed JSON; <Mono>/api/loyalty/platform/wallet[/:kind]</Mono>). A tenant may
        save its own instead (<Mono>PUT /api/loyalty/wallet/:kind</Mono>, owner or admin;{' '}
        <Mono>loyalty_wallet_settings</Mono>), checked before saving (the key belongs to the certificate, not
        run out). Cards are in the tenant&apos;s brand (<Mono>cardColours()</Mono> in <Mono>shared/loyalty.js</Mono>: the
        programme&apos;s card colours, else <Mono>tenant_site.theme.colors</Mono>), or the member&apos;s own look
        (migration 264, 22 Nov 2026): <Mono>settings.themes</Mono> (up to <Mono>MAX_CARD_THEMES</Mono> 8,{' '}
        <Mono>{'{ id, name, background, text, accent }'}</Mono>, kept by <Mono>normaliseProgramme()</Mono>, ids kept as
        sent or made from the name), <Mono>loyalty_members.card_theme</Mono> (null = standard), and{' '}
        <Mono>memberCardColours()</Mono> (the look while it is offered, else the standard colours) for the Apple pass
        and the Google object&apos;s <Mono>hexBackgroundColor</Mono> (also patched). <Mono>GET /loyalty-api/t/:slug</Mono>{' '}
        gives <Mono>card.standard</Mono> and <Mono>card.themes</Mono> in full (<Mono>themeColours()</Mono>);{' '}
        <Mono>PATCH /me {'{ theme }'}</Mono> picks one (422 when not offered) and marks the wallet for an update;{' '}
        <Mono>memberSummary()</Mono> gives <Mono>card_theme</Mono>; the export includes it; <Mono>mountLoyalty()</Mono>{' '}
        sets the card&apos;s <Mono>--mloy-card-*</Mono> from it and offers the looks in Settings. Admin: Loyalty →
        Settings → The card (<Mono>CardLooks</Mono> in <Mono>components/loyalty/CardLooks.jsx</Mono>). <Mono>pushWalletUpdates()</Mono> sends an
        APNs push (HTTP/2, the pass certificate) to the devices of members whose{' '}
        <Mono>wallet_updated_at</Mono> is after <Mono>wallet_pushed_at</Mono>, and patches their Google object.
        Env (only changed for stand-in servers): <Mono>APPLE_APNS_URL</Mono>, <Mono>GOOGLE_WALLET_API_URL</Mono>,{' '}
        <Mono>GOOGLE_OAUTH_TOKEN_URL</Mono>.
      </P>
      <H3>Staff API (routes/loyalty.js, /api/loyalty)</H3>
      <DataTable
        head={['Route', 'Permission']}
        rows={[
          ['GET /programme, /catalog, /wallet', 'loyalty view (GET /programme also returns names { values, newsletter } for the Joining card\'s Guests see lines)'],
          ['PUT /programme; POST / PUT / DELETE /rewards[/:id], PATCH /rewards/reorder; /stamp-cards', 'loyalty manage (a reward someone used can\'t be deleted: switch it off; PUT /programme refuses joining words with a misspelt placeholder or over a limit: 400, code signup_words, problems { [box]: [sentences] })'],
          ['GET /teaser', 'website or loyalty view (the Loyalty block\'s preview: loyaltyTeaser())'],
          ['GET /members (?programme=in | account), /members/:id', 'loyalty_members view (rows carry in_programme and loyalty_joined_at; the list also returns accounts_only, how many of the matches have an account only; the programme\'s figures, points_out too, count members in it, accounts_only the rest)'],
          ['POST /members, PATCH /members/:id, POST .../adjust, .../rewards, DELETE .../rewards/:rid, POST .../new-card, .../redemptions/:rid/release, GET .../export, /members.csv', 'loyalty_members manage (adjust and rewards refuse an account only, 409)'],
          ['POST /members/:id/join-loyalty', 'loyalty_members manage: { agreed: true }, an account only joins the programme (422 while it is off)'],
          ['POST /members/:id/erase', 'loyalty_members manage + owner or admin'],
          ['PUT /wallet/:kind', 'loyalty manage + owner or admin'],
          ['/platform/wallet[/:kind]', 'platform admin'],
        ]}
      />
      <P>
        Reward and stamp card dishes are kept only when they are the tenant&apos;s (another tenant&apos;s
        ids are dropped), and so is a stamp card&apos;s reward that isn&apos;t the tenant&apos;s.
      </P>
      <H3>The Loyalty page and the Loyalty card block (migration 214)</H3>
      <P>
        <Mono>website_pages.system_key</Mono> takes <Mono>'loyalty'</Mono> beside <Mono>'order'</Mono>: the
        built-in Loyalty page, seeded for every site by migration 214 and by <Mono>ensureSystemPages()</Mono>{' '}
        (<Mono>services/systemPages.js</Mono>, which replaced <Mono>orderPage.js</Mono>) for new ones, with one{' '}
        <Mono>loyalty_card</Mono> block. <Mono>/loyalty</Mono> on the tenant&apos;s site renders it through{' '}
        <Mono>page.eta</Mono> with <Mono>loyaltyPwa</Mono> (the head links <Mono>/loyalty/manifest.webmanifest</Mono>{' '}
        and marks it noindex), 404 while <Mono>bundle.site_loyalty</Mono> is null; a snapshot from before 214
        uses <Mono>DEFAULT_LOYALTY_PAGE</Mono>. The pages API guards it like the ordering page (no delete,
        unpublish, modal or slug change, 422). Addresses of built-in pages come only from{' '}
        <Mono>pagePath()</Mono> / <Mono>SYSTEM_PAGES</Mono> in <Mono>shared/sitePages.js</Mono> (site routes,
        sitemap and llms.txt, LinkPicker, the Pages list); the sitemap leaves <Mono>/loyalty</Mono> out.
      </P>
      <P>
        The block: <Mono>views/site/blocks/loyalty_card.eta</Mono> renders a container and a module script calling{' '}
        <Mono>mountLoyalty()</Mono> with its options as JSON (<Mono>&lt;</Mono> escaped); nothing while{' '}
        <Mono>site_loyalty</Mono> is null. Data: heading (blank: the programme name, signed out only; set:
        also on the card, <Mono>alwaysTitle</Mono>), intro, show_how / show_stamps / show_rewards /
        show_wallet / show_history / show_settings / show_vouchers (on unless false; show_vouchers is the Vouchers
        tab, step A2, passed as <Mono>parts.vouchers</Mono>), container narrow | boxed | wide,
        boxed_step, accent (buttons) and panel (boxes) as theme roles or codes, card_bg / card_text (blank:
        the programme&apos;s card colours, <Mono>loyaltyTeaser().card</Mono> from <Mono>cardColours()</Mono>).
        Canvas <Mono>LoyaltyCardCanvas</Mono> in <Mono>canvas/dataBlocks.jsx</Mono>: the partial itself in a
        live preview frame (Website CMS, Live blocks in the builder), Signed out or Signed in (sample:
        <Mono>opts.sample</Mono> in <Mono>mountLoyalty()</Mono>, <Mono>sampleMember(info)</Mono> from the
        programme, only the programme read, actions and forms answered with a note, no session kept), editor{' '}
        <Mono>editors/LoyaltyCardEditor.jsx</Mono>.
      </P>
      <H3>Checkout: member or guest</H3>
      <P>
        In <Mono>views/site/shared/ordering.eta</Mono>, checkout with loyalty on (<Mono>data.loyalty</Mono>) and
        nobody signed in starts with <Mono>whoHtml()</Mono> (Sign in or join, with what the order earns, or
        Continue as a guest) and the order summary only. <Mono>loy.who</Mono> is <Mono>member</Mono> |{' '}
        <Mono>guest</Mono> | null: a guest pick is kept in <Mono>sessionStorage</Mono>{' '}
        <Mono>mcrn_order_who_&lt;slug&gt;</Mono> for the visit; member shows the sign-in steps (gated
        <Mono> loyaltyHtml(q, true)</Mono> with Continue as a guest instead) until signed in; a session already
        in <Mono>localStorage</Mono> skips the question. <Mono>loadLoyalty()</Mono> fills empty name, email and
        phone from <Mono>/me/rewards</Mono> and remembers what it filled (<Mono>loy.filled</Mono>); sign out
        clears those fields (unless the guest changed them) and asks again.
      </P>
      <H3>The Loyalty website block (loyalty_cta)</H3>
      <P>
        <Mono>views/site/blocks/loyalty_cta.eta</Mono>, canvas <Mono>LoyaltyCtaCanvas</Mono> in{' '}
        <Mono>canvas/dataBlocks.jsx</Mono>, editor <Mono>editors/LoyaltyCtaEditor.jsx</Mono>. Data: heading,
        text, show_rewards, button_text, style banner | card, bg / fg (theme roles or a code), container. The
        words come from <Mono>bundle.site_loyalty</Mono> (<Mono>loyaltyTeaser()</Mono>, added to every site
        render in <Mono>loadOrRender404()</Mono>, live like promotions), null while loyalty or the web app is
        off, and then the block renders nothing.
      </P>
      <H3>GDPR</H3>
      <P>
        <Mono>exportMember()</Mono>: the member&apos;s columns (not the card token), points history, rewards,
        redemptions. <Mono>eraseMember()</Mono>: releases reserved rewards, deletes sessions, codes and wallet
        devices, cancels held rewards, clears staff notes on the ledger and the member&apos;s name, email,
        email_hash, phone, notes, tags, consents, newsletter, customer and identity links; a new random card
        token stops the card; status <Mono>erased</Mono>. Pepper&apos;s chats and its record of changes that hold their email or member
        number lose those, their name, phone and notes too (<Mono>eraseFromAi()</Mono>; WhatsApp chats go with the customer). The ledger keeps its numbers. The minute sweep deletes
        a cross-group identity no member uses (none exist while cross-group loyalty is off; before migration 369
        the erase&apos;s own delete ran on a second connection before its transaction committed, so it never
        deleted one). A staff email change clears <Mono>identity_id</Mono> too. Customers → Anonymise calls <Mono>eraseMembersOfCustomer()</Mono> in the same
        transaction (by customer id or any of the emails it anonymises). The newsletter is set only by the
        guest (joining, the web app); staff can only take it off.
      </P>
    </section>
  )
}
