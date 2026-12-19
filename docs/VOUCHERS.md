# Gift vouchers (design)

The design for gift vouchers: money and item vouchers, digital and physical, sold on the website, at the till and from the office, spent at the till, the kiosk and online checkout, with one guest account for vouchers and loyalty. Written 30 Nov 2026 from the owner's request and decisions, a survey of the code, a design, a critic and a revision. Each step below is built, reviewed and merged in order; what each step actually did is in `docs/claude/history/vouchers.md` (and the other areas' history files), and what is left in `docs/claude/outstanding/vouchers.md`.

## The owner's words

- 29 Nov 2026: "build me a voucher function, with option to sell it via website ( a block), option to design it (like menu designer), function to track it open, option to redeem on till/kiosk/website." and "voucher is both digital and phisycal".
- 30 Nov 2026: "need a block for user to look up voucher value - two methods - with voucher code and email used during purchase or if registered for account during sale with the account. combine the voucher account and loyalty account into one model".

## Steps

| Step | What | Areas | Migration | After | Estimate (min) |
|---|---|---|---|---|---|
| A1 | Guest accounts apart from the points programme (loyalty) | loyalty | 325_loyalty_guest_accounts.sql | - | 150 |
| M1 | Print grid core shared by menus and vouchers (menus) | menus | - | - | 60 |
| T0 | Export mediaBytes() for voucher PDFs (till) | till | - | - | 20 |
| V1 | Vouchers area, module, core tables and the voucher rule (vouchers) | vouchers | 327_vouchers_core.sql | A1 | 140 |
| V2 | The voucher record in the office: list, detail, history, office issue, extend, adjust, cancel, freeze, new code, forget (vouchers) | vouchers | - | V1 | 120 |
| V3 | The voucher card designer (vouchers) | vouchers | - | V1, M1 | 170 |
| V4 | Print files: one voucher at home or the venue, printed card batches for a print shop (vouchers) | vouchers | 328_vouchers_batches.sql | V2, V3, T0 | 150 |
| V5 | Voucher emails and the guest's voucher page (vouchers) | vouchers | 329_vouchers_emails.sql | V2, V3 | 140 |
| V6 | Holds, issues and the sequencer's voucher check: the device side (vouchers) | vouchers | 330_vouchers_holds.sql | V2, V5 | 170 |
| T1 | Till: vouchers on a check, the rules and the totals (till) | till | 334_till_vouchers.sql | V6 | 300 |
| H1 | Hub: voucher events go through the cloud, and old hubs are kept off hub first (hub) | hub | - | T1 | 90 |
| T2 | Till screens: sell, pay, scan, refund and receipts, waiting for the cloud's answer (till) | till | - | T1, H1, V4, V5 | 190 |
| C1 | Cash Recon: money in that counts in the cash-up but isn't sales (cash) | cash | 326_cash_income_not_sales.sql | - | 60 |
| R1 | Figures: vouchers in the X and Z, day figures and Cash Recon (reports, till) | reports, till | - | T1, C1 | 120 |
| K1 | Kiosk: pay by gift voucher, part or whole (kiosk) | kiosk | - | T1, H1 | 160 |
| O1 | Online ordering: a gift voucher box at checkout (ordering) | ordering | 333_ordering_vouchers.sql | V6 | 200 |
| W1 | Selling vouchers on the website: the public API, Stripe, fraud limits and disputes (vouchers) | vouchers | - | V5 | 190 |
| W2 | The voucher shop block and the /vouchers page (website, vouchers) | vouchers, website | 331_website_vouchers_page.sql | W1, A1 | 190 |
| W3 | Balance look-up block and vouchers on the guest's account (vouchers) | vouchers | - | W2 | 150 |
| A2 | Your vouchers on the loyalty card and the account page (loyalty) | loyalty | - | W3 | 90 |
| P1 | Reports: vouchers, history, sales and the liability (reports, vouchers) | reports | - | T1, R1, O1, W1 | 130 |
| P2 | Pepper and Today for vouchers (vouchers, pepper, shell) | vouchers | - | V2, V5, T1, W1 | 120 |

Migration numbers are given at merge time (the next after the highest on main), so they can differ from the ones in the plan text below.

Order changed on 30 Nov 2026 at the owner's request: selling on the website first (W1, W2); spending anywhere (the till, the kiosk, online checkout) and selling at the till wait for the week after. The migration numbers above and in section 17 follow the new order (W2 331, O1 333, T1 334, given again at merge time); the plan text below keeps the old numbers in places. Moved on 1 Dec 2026 from O1 332 and T1 333: 332 went to a group's own Stripe account (332_ordering_stripe_own_account.sql, outside this plan).

## The plan

```text
GIFT VOUCHERS: IMPLEMENTATION PLAN, REVISED AFTER THE CRITIC (30 Nov 2026, from main at 4c9db6d, highest migration 324)

0. THE SHAPE IN BRIEF
A new area, vouchers, owns the voucher record, its history (the ledger), its designs, its print files, its emails and its public pages. Selling and spending plug into the areas that already move money, each change a PR in that area:
- the till: a voucher sale sits on the check as a list of its own, not as a line; a voucher payment is a new tender that names a hold the server reserved; the till waits for the cloud's answer to every voucher event, and a check can't close while one is unconfirmed;
- the hub: passes voucher events to the cloud; hub first is off at a venue whose hub is too old to know them;
- the kiosk and online checkout: spend money vouchers;
- cash: an income source that counts in the cash-up but isn't sales, so a voucher sold isn't counted as income twice;
- the website: a shop block, a balance look-up block, a built-in /vouchers page and a page for each voucher, none of which needs a published site;
- reports, Today and Pepper.
The guest's account is the loyalty member account, separated from the points programme so it also works with loyalty off.
One rules file, shared/vouchers.js, decides codes, validity, the spendable amount and the sequencer's check. One service, api/src/services/voucherSvc.js, is the only place a balance changes, through addHistory(), which writes the history row and the balance together, as loyalty's addPoints() does.

1. DECISIONS AND DEFAULTS
The owner's decisions (asked and answered):
(1) Both kinds: money vouchers (a value, spent over several visits, balance carried over, VAT when spent) and item vouchers (a set dish or experience, used once, VAT when sold).
(2) "Track it open" means outstanding vouchers: balances, expiry dates, the total owed, and a full history for each voucher.
(3) Physical: printed cards in batches (designed, unique codes and QR codes, a print-ready PDF for a print shop, inactive until activated with a value when sold at the till) and one voucher printed at home or at the venue (A4 or A6). Nothing prints on the till's receipt printer at sale. Digital: an email plus a web page with the code and QR.
(4) Where valid: each design chooses every venue, or only the venues it lists.
(5) A balance look-up block with two methods: the code plus an email, or the guest's account, which they can make or sign in to while buying.
(6) One guest account for vouchers and loyalty, which also works with the points programme off.

Defaults I chose. Each can be overruled; the plan is built on them:
D1 Expiry: 12 months, set per design (1 to 60). It runs from activation, or from the send date when a gift is sent later, whichever is later, so a gift never arrives at the end of its life. Staff with Manage can extend; extending an expired voucher puts its lapsed balance back.
D2 VAT (an accountant must confirm; Help and Docs say so):
- Money vouchers are multi-purpose (MPV). The sale is outside the scope of VAT (not a 0% row). The dishes they pay for carry their normal VAT. Every voucher sells at face value (no promotions), so VAT on what is bought is right.
- Item vouchers are single-purpose (SPV), with VAT at sale, but only when the VAT is known at sale. A dish's rate depends on venue, revenue stream and order type (shared/tax.js taxFor(); afternoon tea can be 0% cold to take away and 20% eaten in). So when an item design is saved, voucherSvc.itemVat() runs taxFor() for every covered dish in every venue, revenue stream and order type the design can be spent in, from the live menus (loadMenuVersions(), rule 14). One rate: that is the design's rate, stored, never typed. More than one: the design can't be saved, and it says which dishes and which contexts differ. A design can limit its order types (for example eat in) to reach one rate. Item vouchers whose VAT isn't known (MPV item vouchers) are left for later.
- Spending an item voucher takes the covered dishes to zero with a discount of a new kind, 'voucher', so VAT isn't charged twice. Voucher discounts stay out of discount totals and show as Item vouchers redeemed.
D3 Offline: redeeming and selling need the internet, like card machines and loyalty rewards. At a hub-first venue the hub passes these events to the cloud (needsCloud). Offline, staff can take the untracked Other voucher tender. Its box takes our voucher number (V...) or the last 4 characters, and refuses a whole code, which would sit in plain text in the till's events. Until the office adjusts it, the voucher can be spent again somewhere else. Help says so, and Today lists each Other voucher payment that names one of our vouchers and hasn't been adjusted. The adjust still records the spend if the voucher has been used since: it takes what is left and records the rest as lost.
D4 Tenders: today's untracked 'voucher' keeps its key and becomes 'Other voucher', for third-party schemes. Migration 331 rewrites saved 'Voucher' labels, and the test sales generator labels its payments 'Other voucher'. The new tracked tender is gift_voucher ('Gift voucher'). Tills offer it only from T2, which builds its Pay screen. Test sales never make real vouchers.
D5 No cash change from a voucher. A money balance carries over.
D6 A voucher may be sold on a check with food. It must be paid for with cash, card or the card machine. Refunds can't turn voucher value into money (D9).
D7 Channels:
- the till sells (and activates printed cards) and redeems both kinds;
- the kiosk redeems money vouchers, alone or with a card for the rest. With Pay at the counter it says "Show your voucher at the counter", where the till takes it;
- online checkout redeems money vouchers in a Gift voucher box of its own: alone, with a card for the rest, or with Pay when you collect for the rest;
- item vouchers redeem at the till only;
- printed cards are spent at the till only (D24).
D8 Website sale through the shop block. Fixed amounts and/or an amount the buyer types between a minimum and a maximum; buyer and recipient names and emails; a message; a send date from today to 12 months ahead, sent at 09:00 (D25); a copy to the buyer. One voucher per purchase. Paid through the tenant's Stripe Connect account.
D9 Refunds:
- The part of a check paid by gift voucher can be refunded only to tender gift_voucher, naming that payment. The refund is at most what the payment paid less its earlier refunds, and it goes back on the voucher.
- A refund in money (cash, card, card machine) is at most the money paid, less the vouchers sold on the check that haven't been sale-refunded, less earlier money refunds. So a £50 voucher sold for cash can't come back as £50 cash while the voucher stays live, and a meal paid by voucher can't be refunded in cash.
- A voucher sold on a check comes back only through a sale refund that names it. It must be unused, and it is cancelled in the same event.
- A website or office purchase is refunded only while the voucher is unused, to the original payment, with the platform fee given back (refund_application_fee).
- An online order paid partly by voucher refunds the card first, then the voucher.
D10 Loyalty points come from spending only. No promotions, rewards or discounts on buying a voucher.
D11 Not in v1: wallet passes, posting cards, complimentary vouchers (a discount for VAT, so not cheap to do right).
D12 The tenant (the master franchisee) holds the liability. Reports show sold and redeemed by venue, with cross-venue settlement as a report. Website and office sales count as Head office.
D13 Codes are stored hashed for look-up and sealed for display (the guest's page, the account, the emails and the print files show the code again). Lists show the last 4 only. In the office, printing a voucher (which shows its code) needs Manage. Use can re-send to the address on file.
D14 Brute force is limited in Postgres (voucher_tries) on every route that takes a code, purchases and order placement included, not only by the per-process rate limit.
D15 The look-up rule, one rule everywhere:
- The code is a bearer credential for spending, like cash. The till, the kiosk and checkout take it on its own. The till shows the balance, expiry, where it is valid and the recipient's first name. The kiosk shows what it takes off and what is left. Checkout shows only what it would take off this order. Help says this.
- The public balance look-up never answers on a code alone. With the code and the holder's email (the recipient's; the buyer's when they bought it for themselves; or the email given for a card at the till) it shows status, balance or uses, expiry, where valid and history. With the code and the buyer's email on a gift: the value and "Sending on 12 Dec" before delivery, then status and expiry only, never the balance or history. A wrong code and a wrong email get the same answer.
- The buyer's receipt for a gift carries no code: it has the number, the value, the recipient's first name and the send date. A buyer who bought for themselves gets the voucher itself. (V5 review fixes: a gift whose email went to its recipient stays a gift once the recipient is forgotten or their email taken off: loadVoucher() and voucherView() carry sent_to_recipient and holderRole() then names nobody, never the buyer, so Send again is refused and a new code is shown once to the office. W3's look-up and Add a voucher treat it as a gift too.)
- The account shows held vouchers in full, with Show code. Gifts sent show the recipient's first name, the value, the delivery state, the status and the expiry, never the balance.
- Add a voucher (signed in) needs the code and the holder's email. It moves the holder to this account, recorded in history. The buyer's email on a gift doesn't work, so a buyer can't take over a gift. Vouchers sent to the account's own email attach by themselves.
D16 Platform fee: on website voucher sales at tenants.ordering_fee_percent, like online orders. On an online order paid partly by voucher, only on the card part. Refunds give the fee back.
D17 A digital voucher sold at the till needs an email, because that is how it reaches its holder. A printed card sold at the till can take an optional email for balance checks. Without one, its balance is checked at a till.
D18 With the points programme on, making an account means joining the programme on its terms, as today. With it off, an account is account-only, on account terms. Account-only people are invited to join when the programme comes on.
D19 Selling vouchers needs no new till role permission. A venue can make it need a manager (MANAGER_ACTIONS sell_voucher). Refunding a voucher sale uses the existing refund permission and switch.
D20 Office issue, paid outside Macaroonie (bank transfer, invoice, a card terminal Macaroonie doesn't run, cash at the office): Manage plus owner or admin. It is recorded as a sale on channel office, outside any till day and Cash Recon.
D21 Personal details on a voucher are cleared 24 months after it ends (used, expired or cancelled). The figures stay. Erasing a person clears only that person's own details. Erasing the buyer clears the buyer's name, email, account link, the from name and the message; the gift still arrives and still works. Erasing the recipient clears the recipient's details and the message; the buyer's record stays.
D22 An item voucher covers the dish's own price at the redeeming venue, up to the design's units, so a price rise doesn't cost the guest. Options and upgrades are paid extra. It is used whole, at once: its whole face comes off the balance.
D23 A voucher can't be spent at a venue whose currency differs from its own (every venue is GBP today).
D24 Printed cards: the full code and QR are on the card and in the print shop's files, so anyone who copied them could spend a card once it is sold. In v1 printed cards are spent at the till only, where staff see the card, and their online balance look-up needs the email given at the sale. A design can mark a scratch-off panel over the code and QR (a 'panel' block the print shop is told about). A PIN for spending cards online and on the kiosk is left for later. Other choices the owner may prefer: a PIN under the panel now, or cards spendable everywhere with the risk accepted.
D25 A gift is sent at 09:00 on its send date in the selling venue's time zone. For website sales that is the tenant's default widget venue.
D26 A website buyer becomes a customer (the customers upsert online orders use, with the buyer's own marketing tick), so Customers > Anonymise finds them. The recipient never becomes one.
D27 Card fraud on the shop: purchase attempts are counted in Postgres (5 an hour per IP, 3 purchases a day per buyer email; W2 review fixes: a purchase the buyer gives up before a card is tried on it, Change something, is not counted against the email). The PaymentIntent asks for 3D Secure. A chargeback (charge.dispute.created) freezes what is left on the voucher. If the dispute is won the voucher is active again; if it is lost, what is left is cancelled.
D28 Every voucher event on the till (a voucher sold, a gift voucher payment, an item voucher discount) is sent at once, and the till waits for the cloud's answer. A check can't close while one is unconfirmed. The sequencer judges a hold by its status, not its clock.
D29 Vouchers need the tenant's website address (a tenant_site row), not a published website. The voucher page, the stand-alone /vouchers page and the guest's account all work without a published site.

2. AREA, MODULE AND FILES
New area: vouchers.
- areas.json: an entry for the vouchers paths. Loyalty's api/src/assets/** narrows to api/src/assets/loyalty*.js, so api/src/assets/voucherApp.js can belong to vouchers.
- Public files: shared/vouchers.js, shared/voucherLayout.js, api/src/services/voucherSvc.js, api/src/services/voucherSales.js, shared/nav/vouchers.js.
- Notes: docs/claude/areas/vouchers.md, history/vouchers.md, outstanding/vouchers.md, a row in CLAUDE.md's area table, and docs/VOUCHERS.md (this plan as the design document).
- Template files: api/src/areas/vouchers.js (routes /api/vouchers and /voucher-api), admin/src/routes/vouchers.jsx, shared/nav/vouchers.js (added by hand to shared/nav/index.js's imports), shared/registry/vouchers.js (in registry files.js), api/src/forms/vouchers.js, api/test/support/fixtures/vouchers.mjs (order after loyalty), api/src/reports/catalogue/vouchers.js (decisions from V1, subjects in P1; in catalogue/files.js and AREAS; V1: like every catalogue file it belongs to the reports area in areas.json, not vouchers).
Other files:
- Services: voucherSvc.js, voucherSales.js, voucherPrint.js, voucherEmails.js, voucherPage.js (the stand-alone pages).
- Routes: vouchers.js (office), voucherApi.js (public), voucherPos.js (device routes, registered inside posApi.js's device scope like loyaltyPos.js).
- Jobs: api/src/jobs/vouchers.js (every minute).
- Views: views/voucher_print.eta, views/site/voucher_app.eta (the voucher page and the stand-alone /vouchers), and the block partials views/site/blocks/voucher_shop.eta and voucher_balance.eta.
- Admin: admin/src/pages/Vouchers.jsx, VoucherDesigner.jsx, components/vouchers/**, the block editors and canvas/voucherBlocks.jsx.
- Help and Docs: pages/help/vouchers.jsx and pages/docs/vouchers.jsx.
Module: vouchers (levels view, use, manage), in a new group 'vouchers' in api/src/config/modules.js.
- View: look up vouchers, history and reports.
- Use: also re-send emails to the address on file.
- Manage: also designs, settings, printing a voucher, printed card batches, extend, change the recipient, a new code.
- Manage plus requireRole('admin', 'owner'): office issue, adjust, cancel, freeze and unfreeze, forget a person, batch print files, batch cancel, sale refunds.
- Defaults: owner and admin manage, operator use, viewer none.
- Migration 327 turns the module on for every tenant (Vouchers itself starts switched off in voucher_settings) and gives custom roles their level of the loyalty module, as migration 305 does.

3. THE GUEST ACCOUNT (decision 6)
Model: a guest account is one loyalty_members row per email per tenant. That row already is the account: its loyalty_identities link (global, email hashes only); sign-in through loyalty_codes and loyalty_sessions; consents, card token and wallet token. Tables aren't renamed. Pre-production would allow it, but renaming 11 tables and about 25 files buys no behaviour. The docs and screens call it the guest account.
Restructure, migration 325 (A1):
- loyalty_programmes.accounts_open (boolean, default false): accounts stay open while the points programme is off. Only Vouchers sets it, through loyaltySvc.setAccountsOpen(tx, tenantId, on), when its settings turn accounts on.
- loyalty_members.loyalty_joined_at (timestamptz): when the person joined the points programme. NULL means an account only. Backfilled to joined_at for every existing member.
- joined_channel gains 'voucher'.
- consent gains an account entry ({ text, at }) for account-only joins. consent.terms stays the programme's terms.
Rules, shared/loyalty.js:
- accountsOpen(p) = p.enabled || p.accounts_open; inProgramme(m) = !!m.loyalty_joined_at.
- accountParts(programme, member, { vouchers }): the QR card, points, stamps, rewards and wallet show only when the programme is on and the person is in it. "Join <programme>" shows when the programme is on and they aren't in it. Vouchers show when accounts are open. (A2, a departure: and the vouchers flag is Gift vouchers on, vouchersHere() in loyaltyApi.js from siteVouchers(), not accounts_open, which is false with the programme on and Offer guest accounts off although the account routes answer then.)
- normaliseProgramme() gains signup.account_terms_text (DEFAULT_ACCOUNT_TERMS: "I agree to make an account with <brand>. My name and email are used to keep my vouchers. I can delete my account at any time.").
Service, loyaltySvc.js:
- joinMember({ loyalty }) refuses only when accounts are closed. It joins the programme, with welcome points, only when the programme is on.
- joinLoyalty(tx, member) for a later join, recording the programme's consent.
- requestSignInCode, verifySignInCode and sessionMember open whenever accountsOpen.
- settleCheck and settleOrder build earning targets only for members inProgramme, and only from sales closed or paid after loyalty_joined_at. A check settled again after a late join gives nothing for visits before it. Their rule is otherwise unchanged: what a sale should give now, minus the ledger.
- memberSummary has an account-only shape (no card token, no points).
- eraseMember, the identity clean-up and forDevice() are unchanged; a device never sees more than today. From W3, eraseMember also calls voucherSvc.forgetVoucherPerson() (section 13). (W3: done, for both roles by the member's email hash and id, before the row is anonymised; a dynamic import, since voucherSvc.js imports loyaltySvc.js.)
Routes, loyaltyApi.js:
- programmeOf() becomes accountsOf().
- GET /t/:slug adds account { loyalty, vouchers } and the account terms.
- /join takes the programme tick.
- New: POST /me/join-loyalty.
Pages:
- loyaltyPage.js loyaltyPageData() serves an account-only mode when accounts are open and the programme is off. So loyalty.<root>/<slug> is the guest's account page with no published site needed.
- The /loyalty page on the tenant's site stays programme-only (features.web_app).
Till: an account-only person found while the programme is on is offered Join, which sets loyalty_joined_at. While the programme is off the till doesn't look accounts up; a digital voucher's email then makes the link later (lazy attach).
Card module, loyaltyApp.js:
- an account-only mode: Your vouchers (added in A2), details, data download, delete; (A2: two tabs, Vouchers and Settings; a member in the programme gets a Vouchers tab beside My card, History and Settings. The tab is asked for by its host, parts.vouchers: the web app and the Loyalty card block, show_vouchers, ask, and the balance block, which lists the same vouchers itself, doesn't. A departure: the card also has Add a gift voucher, as the account below has, so loyalty.<root>/<slug> can add one.)
- the Join prompt;
- export mountSignIn(root, { slug, onSession }): the email, code, verify and join steps with the right terms. It goes through setSession() and the mcrn-loyalty-session event, so every card on the page follows. The voucher shop and balance blocks use it: one sign-in implementation.
Reports: an 'In the programme' field in the loyalty catalogue, with the loyalty starters filtered on it, so member counts don't include account-only people.
Vouchers on the account:
- vouchers.holder_account_id (whose it is) and vouchers.buyer_account_id (who bought it). A buyer signed in on the website is the buyer, and also the holder when buying for themselves; a gift shows under Gifts you sent. A loyalty member on a till check that sells a voucher becomes its buyer.
- Attaching is lazy, when the account lists its vouchers: unclaimed vouchers whose holder email hash (the recipient's, or the buyer's for themselves) equals the account's email hash attach. The sign-in code proves the account's email, so whoever controls that inbox owns what was sent to it. (W3, a departure: a gift attaches only once it has gone, delivered or its send time passed, so a gift for a later day never shows early with its code; sold vouchers only; each attach writes history recipient. W3 review fixes: "gone" is sent, or active with its send time come (giftGone()); a gift cancelled, used or expired before it went never attaches.)
- Add a voucher: the code plus the holder's email (D15). (W3: it moves holder_account_id only, never buyer_account_id, and counts its failures in the look-up's tries. W3 review fixes, a departure: an account that added it from another email isn't the holder's own (holderAccountIsOwn()): a new code takes the voucher off it, and erasing either person never clears the other's details.)
- Held vouchers show balance, expiry, history and Show code (the code and QR, to spend it). Gifts sent show the recipient's first name, the value, the delivery state, the status and the expiry, never the balance.
- A tenant without the points programme: Vouchers settings "Offer guest accounts" (default on) sets accounts_open. The account is the balance block's My account tab and loyalty.<root>/<slug> in account mode.

4. DATA MODEL
Every tenant table enables and forces RLS in its own migration, with the standard policy. Money is integer pence. Dates go out as ::text where they are map keys. Columns named *_secret are sealed with seal(). They are added to vault.js SEALED in the same PR as the column: vault seals existing values at start-up by querying each listed table (vault.js:117-120), so an entry can't land before its table. SECRET_COLUMN keeps them out of reports. Columns named *_hash are sha256.

325_loyalty_guest_accounts.sql (A1): as in section 3.

327_vouchers_core.sql (V1):
- voucher_settings: tenant_id (primary key); enabled (default false; switching it on needs a tenant_site row, D29); settings jsonb (normaliseVoucherSettings: accounts, validity_months 12, terms_text, tender_label, site words, email from_name and reply_to, send_hour 9); voucher_seq bigint; updated_by; updated_at.
- voucher_designs: id, tenant_id, name, kind (money | item), status (draft | on_sale | retired), product jsonb, layout jsonb (normaliseVoucherLayout), sort_order, created_by, created_at, updated_at.
  - product is normaliseProduct: amounts in pence (up to 8, ordered; V1: an item design has exactly one, its price); open { min, max } or null; item { label, item_ids, section_ids, qty, order_type_ids (empty = any), vat_rate (worked out by itemVat(), never typed) } or null; validity_months; venue_ids (null = every venue); sell { web, till, office }; spend { till, kiosk, online } (item: till only); description; terms.
- vouchers:
  - who and what: id, tenant_id, voucher_no ('V' + 7 sequence digits + a Luhn digit; unique per tenant; for staff, receipts and Pepper; never accepted to spend or look up), design_id (RESTRICT), batch_id, sale_id, kind, form (digital | card);
  - status: inactive | pending | active | frozen | used | expired | cancelled;
  - the code: code_hash (unique per tenant), code_hint (last 4), code_secret, page_token_hash (unique);
  - value: face_value_pence, balance_pence (>= 0), uses_left (1 for item vouchers, null for money), currency;
  - rules jsonb: the design's rules at issue (kind, venue_ids, spend, item, vat { kind mpv | spv, rate }, validity_months, terms). Later design edits never change a sold voucher. Also vat_kind and vat_rate columns;
  - the sale: sold_channel (till | web | office), sold_venue_id, sold_check_id, sold_by;
  - the people: buyer_name, from_name (the name on the gift), buyer_email_hash/_hint/_secret, recipient_name, recipient_email_hash/_hint/_secret (for a card, the email given at the sale), message (300 characters);
  - delivery: deliver_on (date), deliver_at (timestamptz: 09:00 local on deliver_on), delivered_at, first_viewed_at, views;
  - accounts: holder_account_id and buyer_account_id (loyalty_members, ON DELETE SET NULL; forgetVoucherPerson clears them itself because eraseMember anonymises the row in place);
  - dates: activated_at, expires_at, last_used_at, ended_at, cancel_reason, created_at, updated_at;
  - indexes: (tenant_id, status, expires_at), the email hashes, holder, and (tenant_id, sold_venue_id, activated_at).
- voucher_history: id, tenant_id, voucher_id, kind, amount_pence (signed), uses (signed), lost_pence (default 0), source_kind (check | order | sale | hold | refund | payment | dispute | staff | expiry | batch), source_id, venue_id, channel, created_by (V1: named as loyalty_ledger names it; the plan said by), note, created_at.
  - kind is a value kind (issue, redeem, credit, expire, reinstate, adjust, cancel) or a note with amount 0 (extend, resend, reissue, recipient, printed, viewed, shortfall with lost_pence, frozen, unfrozen, forgotten).
  - The balance is the sum of amount_pence. An item voucher's use is redeem -face and -1 use, so its balance and the liability fall.
  - A unique index on (voucher_id, kind, source_id) WHERE source_kind IN ('hold', 'refund', 'check', 'order', 'sale', 'payment', 'dispute'): a hold takes once and gives back once.
- voucher_sales:
  - id, tenant_id, channel (web | office), status (pending | paid | failed | expired | refunded | partially_refunded | disputed), venue_id (whose Stripe and email settings);
  - items jsonb (design, amount, for_me, deliver_on; no names or emails, which are on the pending voucher);
  - money: total_pence, vat_pence, platform_fee_pence, stripe_account, gateway_ref (unique), status_token_hash, paid_at, refunded_pence, refunds jsonb, disputes jsonb;
  - the buyer: buyer_name, buyer_email_hash/_hint/_secret, customer_id, account_id;
  - office: paid_by (bank_transfer | invoice | card_terminal | cash | other), reference;
  - consent jsonb, created_by, created_at, updated_at.
- Also: the tenant_modules rows, the custom role levels and the nav link after /loyalty.

328_vouchers_batches.sql (V4): voucher_batches (id, tenant_id, design_id, name, count 1 to 1000, value_pence (null = the value is set at sale within the design's amounts), status made | cancelled, made_by, made_at, downloads jsonb [{ by, at, what }], cancelled_at), and the vouchers.batch_id foreign key. (V4: also cancelled_by and cancel_reason, for the record; each download is { by, at, what: pdf | sheet | csv, part }; a check that only a form card has a batch_id. A card is made inactive with face value 0 or the batch's value, nothing on it and no rules, by voucherSvc.makeCards(), the one maker of inactive cards; its rules are taken when the till sells it.)

329_vouchers_emails.sql (V5): voucher_emails (id, tenant_id, voucher_id, sale_id, kind buyer | recipient | resend, to_secret, to_hint, due_at, sent_at, tries, last_error, created_at), with a partial index on due_at WHERE sent_at IS NULL. (V5: also to_role buyer | recipient, so a forget clears the right person's emails; failed_at, an email given up after its tries; created_by. The code is never stored there: the job reads it from the voucher when it sends.)

330_vouchers_holds.sql (V6):
- voucher_holds: id, tenant_id, voucher_id, kind money | item, amount_pence, uses, channel till | kiosk | online, venue_id, check_id, payment_id, line_ids jsonb, order_id, device_id, staff_id, status reserved | used | released, used_event_id, reserved_at, expires_at, kept_at, used_at, released_at, release_reason. expires_at is 2 hours for the till; 30 minutes for the kiosk, kept to 24 hours once the order is paid; for online orders, the order's expiry plus 15 minutes.
- voucher_issues (a sale reserved on a till check): id, tenant_id, voucher_id, kind, form, amount_pence, vat_rate (copied from the voucher; the projection takes them from here), venue_id, check_id, device_id, staff_id, status reserved | on_check | done | released, event_id, expires_at, reserved_at, done_at, released_at, release_reason. (V6: also copy_to_buyer, the buyer's copy asked for at the till, queued when the sale activates at the close (T1); updated_at on all three tables; expires_at 2 hours, as a till's hold.)
- voucher_tries: primary key (tenant_id, key); failures, window_from, locked_until. (V6: devices count under the key 'device:<id>'.)

331_till_vouchers.sql (T1, till):
- pos_checks.vouchers_pence (the projection of what was sold on the check) and voucher_settled_key, with a partial index for the sweep's query (like loyalty's);
- pos_check_discounts kind CHECK adds 'voucher';
- pos_payments.voucher_no (an Other voucher payment that names one of our vouchers);
- saved tender labels 'Voucher' become 'Other voucher'.

326_cash_income_not_sales.sql (C1, cash): cash_income_sources.counts_as_sales (boolean, default true).

333_ordering_vouchers.sql (O1, ordering; 332 until 1 Dec 2026, when 332 went to a group's own Stripe account): orders.voucher_pence and orders.voucher_settled_key. order_payments.gateway is free text, so no constraint changes.

333_website_vouchers_page.sql (W2): the website_pages system_key CHECK becomes ('order', 'loyalty', 'vouchers'), and a /vouchers page with the shop and balance blocks is seeded for every tenant with a site ('gift-vouchers' where 'vouchers' is taken). (W2: merged as 331_website_vouchers_page.sql. Both blocks are seeded now, so W3 needs no migration; the balance block has no renderer until W3, so it draws nothing on the site, and the builder shows a placeholder and never offers it.)

The numbers are in merge order, each one above main's highest when its branch starts. If another branch merges first, renumber.

5. THE VOUCHER RULE: shared/vouchers.js
No I/O. Used by the API, the till, the kiosk, the hub's refusal, the ordering page, the blocks, the office and shared/pos/checks.js.
Codes:
- 16 characters in Crockford base32 (0-9 A-Z without I L O U): 15 random characters (75 bits, made with crypto in voucherSvc.newCode()) and a Luhn mod 32 check character.
- formatCode(): shown in groups of four, K7QD-2M9X-HV4T-8RWC.
- normaliseCode(): uppercase, spaces and dashes dropped, O read as 0, I and L as 1, check character verified. codeHint() gives the last 4.
- CODE_PREFIX 'MV1.'; qrText(code) = 'MV1.' + code. parseVoucherCode(raw) accepts the prefixed QR or a typed code with a valid check character. It never confuses loyalty's 'ML1.' or 9-digit member numbers, or product barcodes (digits only, other lengths).
- voucherNo() and validVoucherNo().
Normalisers:
- normaliseVoucherSettings();
- normaliseProduct() and productProblems(): amounts within 1 to 100,000 pounds, min below max, an item cover for item vouchers, item spend at the till only, order types named on item designs where the VAT needs them;
- rulesAtIssue(design, settings, venue): the snapshot;
- expiryFor(rules, activatedAt, deliverAt, { tz }): from the later of the two. (V1 review fixes: in calendar months of the selling venue's time zone, tz, so a voucher sold just after local midnight never loses a day; the plan had no time zone. V2 review fixes: to the end of that local day, dayEnd(), the day shown and printed as the last it can be spent, as an extend sets it.)
The one validity rule:
- voucherState(v, at): the status, with 'expired' worked out from expires_at before the sweep writes it.
- available(v, holds, at, { except }): the balance (or uses) less live reserved holds, leaving out the named hold; 0 when not spendable.
- spendProblem(v, { channel, venue_id, currency, order_type_id, at, amount, holds, except }) returns words or null. It checks, in order:
  - an inactive card: "This card hasn't been sold yet";
  - pending;
  - frozen: "This voucher is on hold: ask the venue";
  - used, expired, cancelled;
  - currency;
  - channel (rules.spend; a printed card: the till only);
  - venue (rules.venue_ids);
  - an item voucher: the till only, and the check's order type in rules.item.order_type_ids;
  - amount <= available.
- itemCoverProblem(rules, check, line_ids, value): the lines are covered dishes, each once (V1 review fixes: a line id sent twice is refused), at most rules.item.qty units, not comped, and the value is at most those units' own dish price.
The sequencer's check:
- voucherNeed(event, checks) returns:
  - { kind: 'hold', id, payment | discount, check } for payment.added with tender gift_voucher, or discount.applied with voucher_hold_id;
  - { kind: 'issue', id, voucher } for voucher.added;
  - { kind: 'sale_refund', voucher_ids, refund } for refund.added with voucher_ids.
- voucherProblem(event, need, row) judges the row by its ids, amounts and status, never by its clock and never by spendProblem. Validity was checked when the hold was reserved, under the row lock. Releasing late holds is the sweep's job. It checks:
  - the row was found (the loader filters by tenant);
  - venue and check id match;
  - payment id or line ids match;
  - the amount is exact. For an issue, the kind, form and VAT rate equal the issue row's, so a wrong till payload can't put wrong VAT on the Z;
  - the status is reserved (or used / on_check by this same event id, for replay);
  - for a sale refund: each voucher active, sold on this check, balance equal to its face value (uses full), and no live holds. (V6: also each voucher named once and the refund's amount the vouchers' face value; a voucher this same event cancelled, refund_event_id from its history, is the event's replay. An issue's need also checks the design when the event names one. saleProblem(design, { channel, venue_id, form, amount }) joins the rules: the designs the till sells, used by the issue route.)
Words: voucherText(v) ("Gift voucher ...8RWC, £12.50 left") and the status words.
Unit tests: shared/test/vouchers.test.mjs, plus shared/pos/test/vouchers.test.mjs for the check rules.

6. MONEY FLOWS
6.1 Selling at the till (T2 screens, T1 rules, V6 service)
- Sell voucher is a till button action (sell_voucher) and an item in a check's actions.
- The sheet lists the designs on sale at the till at this venue (tillConfig's vouchers block, tillVoucherConfig()). The amount is a chip, or typed within the open range.
- Digital: recipient name and email (or the buyer's own email), message, send date, copy to the buyer.
- Printed card: scan its QR or type its code. The look-up says it is an inactive card of design X, with the batch's fixed value if it has one. An optional email for balance checks.
- The till sends the check's waiting events first (sendCheck, as cardStart does). POST /pos-api/vouchers/issues then reserves the sale: a digital voucher row with status pending and its code, or the card taken from inactive. It returns { issue_id, voucher_no, hint, kind, form, amount, vat_rate }. (V6: also design_id, name, for (the recipient's first name), status and expires_at. A digital voucher is made pending by makeVoucher(), split out of issueVoucher(), with no expiry until it is activated; a card keeps its face value as its batch made it and the issue holds the amount, which T1's activation puts on. A sale taken off before it is on the check cancels a digital voucher with nothing on it and clears its people at once; a card goes back to inactive with no rules, sale or email. Wave 3 merge fixes: a card with a fixed value sells at that value whatever amounts the design offers now, and only at a venue in the card's own currency (saleProblem() with card and currency); the card's page token is set when the sale is reserved and cleared when it is taken off; cancelling a batch also cancels its cards on a till's sale (pending), taking the sale off first.)
- The till dispatches voucher.added { voucher: { id: issue_id, design_id, kind, form, amount, vat_rate, name, for, hint } } and waits for the cloud's answer (D28):
  - accepted: the sheet closes;
  - refused: the sheet shows why and releases the issue;
  - no answer within 12 s: the voucher shows Waiting on the check. The check can't close until it is confirmed, or until staff take it off.
- The check holds c.vouchers. It can't close until cash, card or card machine payments cover the vouchers sold.
- When it closes, settleVoucherCheck() activates each voucher:
  - status active, history issue +face at the selling venue;
  - expires_at from the later of now and deliver_at;
  - buyer_account_id from c.loyalty.member_id;
  - a digital voucher's emails are queued: the recipient's at deliver_at, the buyer's copy if asked. A card works at once.
- A close that reaches the cloud late activates when it arrives. For example, the voucher was confirmed and then the till lost its connection before the close. Help says so.
- The receipt prints "Gift voucher £50.00, card ...8RWC" or "Gift voucher £50.00 for Sam, emailed 12 Dec". There is no voucher slip (decision 3).

6.2 Spending at the till
Money voucher:
- Pay > Gift voucher > scan or type the code. POST /pos-api/vouchers/lookup shows the balance, expiry and "valid here".
- The amount defaults to the lesser of what is available and the food still to pay.
- The till sends the check first. POST /pos-api/vouchers/holds { code, check_id, payment_id, amount } then reserves the amount after spendProblem, under the voucher row lock.
- The till dispatches payment.added { tender: 'gift_voucher', voucher_hold_id, amount, label: 'Gift voucher ...8RWC (£5.00 left)' } and waits for the answer, as in 6.1. A refusal releases the hold. There is no tip, no tendered amount and no change.
- The till's scanner (Check.jsx): an MV1. scan is looked up. An active voucher opens Pay with it filled in; an inactive card opens Sell.
Item voucher:
- The look-up says what it covers. "Use on this check" picks covered lines, up to qty units, on a check whose order type the design allows.
- POST /pos-api/vouchers/holds { code, check_id, line_ids } reserves it.
- The till dispatches discount.applied { scope 'line', line_ids, type 'amount', value (those units' dish price), name 'Gift voucher: Afternoon tea for two', voucher_hold_id } and waits for the answer. The sequencer checks it like a loyalty free-dish reward.
Offline: Other voucher, with the voucher number or last 4 (D3).

6.3 Voids, refunds, merges, cancels, reopening
The rules are in shared/pos/checks.js, so the till, the hub and the cloud agree. The value goes back in settleVoucherCheck.
- payment.voided of a gift voucher payment needs the existing void permission. The settle writes a credit to the voucher (+amount, source 'void:<payment id>').
- Refunds follow D9:
  - a refund of a gift voucher payment has tender gift_voucher and names payment_id, a new field the shape requires for gift_voucher and refuses for other tenders. It only adds value, so the hub may decide it offline; the credit is written when the event reaches the cloud;
  - a refund in money is capped at the money paid less the vouchers sold that haven't been refunded, less earlier money refunds;
  - a sale refund is refund.added with voucher_ids, the amount equal to their face, in a money tender of the check (card machine with card_refund_id), with the existing refund permission and manager switch. The cloud checks each voucher is unused and cancels it in the event's transaction.
- discount.removed of an item voucher discount gives the use back.
- Lines under an item voucher discount can't be voided, deleted, comped, moved or lowered below the units it covers ("Take the gift voucher off first"). An item voucher can't go on a comped line.
- voucher.removed is allowed only while the check hasn't been closed since the voucher went on. It releases the issue: a digital voucher is cancelled with no value; a card goes back to inactive.
- Cancel order needs vouchers, gift voucher payments and item voucher discounts off first.
- check.merged, lines.moved and a table join that merges checks are refused while vouchers sold, gift voucher payments or item voucher discounts are on either check.
- check.reopened is allowed; vouchers already sold stay locked.
- As a backstop, settleVoucherCheck works out each item voucher discount's effective amount from checkTotals(). A use that came to nothing, because a promotion or a comp took the line first, is given back.
- A hold that never reached the check is released once the check closes, or by the sweep.

6.4 Sequencer, store, settle, sweep
- shared/pos/sequencer.js, beside card and loyalty: vneed = voucherNeed(stored, before).
  - With no store.loadVoucher: refuse with 'Gift vouchers need the internet', code 'voucher'.
  - Otherwise voucherProblem(stored, vneed, await store.loadVoucher(vneed)), and store.useVoucher(vneed, stored) after saveChecks, in the same transaction.
- posSvc.js implements loadVoucher and useVoucher by calling voucherSvc.loadForEvent and useForEvent inside the event's transaction.
- Locks are taken in one order everywhere: the voucher row FOR UPDATE first, then its holds. The reserve route uses the same order. Each venue's sequencer holds only its own advisory lock, so this row lock is what stops two venues spending one voucher.
- useForEvent:
  - a hold becomes used, with history redeem (money: -amount; item: -face and -1 use; source 'hold:<id>'); the status becomes used when nothing is left;
  - an issue becomes on_check;
  - a sale refund cancels its vouchers (history cancel -face).
- After each batch, posApi.js calls settleChangedVoucherChecks() beside settleChangedChecks(). It is fire and forget and idempotent; the unique history index stops doubles.
- Office cancel, freeze and reissue release the voucher's reserved holds first. The device's event is then refused, and the till, waiting for its answer, shows it. (V6: cancel also takes a reserved sale off, so nothing activates a cancelled voucher. V6 review fixes, a departure: an adjust releases them too when a minus would leave less than they hold, heldOn(), since their redeem through addHistory() can't go below 0; one that leaves enough keeps them.)
- The minute job (api/src/jobs/vouchers.js) runs in system mode, filtered by the tenant found. It:
  - releases reserved holds and issues past expires_at that no cloud check or order names. The till can't close a check with an unconfirmed voucher event, so a hold released this way belongs to a check that never reached the cloud and was never closed; (V6: named means the hold's check_id is a pos_checks row or its order_id an orders row; a hold on a check the cloud has waits for its event or T1's close. Each row is acted on in its tenant's transaction under the voucher's row lock and looked at again there, rather than claimed with a lease as the emails are: nothing slow happens between, so a second run finds it done. T2 review fixes, a departure: named means the cloud check's state carries a payment or discount with the hold's id, holdNamed(), so a hold whose till lost the reply or left it after a refusal is released past its time even on an open cloud check; a sale the check doesn't carry likewise.)
  - settles checks and orders whose voucher_settled_key differs;
  - expires vouchers past expires_at (history expire -balance: breakage), but not while a hold is live;
  - expires pending website sales after 30 minutes: their pending vouchers are cancelled with no value and their people cleared; (W1: voucherSales.js expireSales(), after sweepVouchers(); the PaymentIntent is read first and one Stripe has paid is settled instead; the buyer's email hash stays a day, for the purchase limit)
  - sends due emails;
  - clears personal details 24 months after a voucher ends.

6.5 Hub and offline (H1)
- shared/pos/mirror.js needsCloud() adds voucherNeed(), so a hub-first venue passes voucher sales, voucher payments, item voucher discounts and sale refunds to the cloud (throughCloud).
- hub/src/venue.js picks its refusal by kind ('Gift vouchers need the internet'). Today every refusal that isn't loyalty reads as a card one.
- Minimum hub version. An older hub's eventProblem doesn't refuse fields it doesn't know (checks.js:342-374). It would therefore decide an item voucher discount (discount.applied with voucher_hold_id) as a typed discount, and a sale refund (refund.added with voucher_ids) as a plain refund, offline. (It already refuses the new tender and the new event types: an unknown tender, and 'Not handled'.) So H1 adds HUB_VOUCHERS_FROM in hubFirstSvc.js. While a venue's hub is older, hub first is off at that venue: devices use the cloud and the hub still prints, as HUB_FLOWS_FROM does (hubFirstSvc.js:50). This holds whether vouchers are on or not (H1's review, 19 Dec 2026): switching them off stops new sales only, and a voucher sold before still comes back to the till as a sale refund, an item voucher on a dish or a payment. Store tech's Venue hub says why. The hub release ships in H1, before T2 makes voucher events reachable.
- The hub refuses a pass-through while the events the cloud needs first still wait to upload: from H1's review (19 Dec 2026) only those of the checks the event touches and a day closed (mirror toSendBefore()), never other tills' orders, and in words of their own ('The venue hub is still sending this order: try again in a moment', code hub_busy) while the cloud answers; 'Gift vouchers need the internet' only when it doesn't. Once the cloud has answered the event, its answer stands even if following the cloud afterwards fails. Help says so.
- docs/POS.md's cloud-only table (11.2) gains vouchers.

6.6 Kiosk (K1)
- payMethods() offers Gift voucher where deviceVouchers() says this kiosk's venue spends money vouchers and the design's pay_voucher is on.
- The guest scans with QrScan, or types the code inside data-jprivate, out of journeys. The kiosk shows what it takes off and what will be left; no names. A printed card is refused: "Use this card at the counter".
- The hold is reserved for the check id the kiosk makes in advance (as loyalty does), for the lesser of what is available and the total, for 30 minutes. It is kept to 24 hours (V6: from when it was reserved, never longer, however often it is kept), so a paid order waiting in the outbox isn't refused when resent, in two cases: when the card attempt for that check is approved (cardSvc), and, for an order the voucher pays in full, when the guest presses Pay (POST /pos-api/vouchers/holds/:id/keep).
- The voucher alone, or with a card for the rest. cardSvc's amount check allows the total less the kiosk's holds.
- With Pay at the counter the kiosk takes no hold. It says "Show your voucher at the counter", and the counter's till takes it.
- kioskOrder() adds payment.added gift_voucher, then the card payment. kioskProblem() allows gift_voucher with voucher_hold_id and no tip.
- Start again releases the hold. A release that fails leaves it locked 30 minutes, not 24 hours.
- A resend refused after 24 hours becomes a manager's conflict, as today's loyalty exposure does.

6.7 Online checkout (O1)
- A Gift voucher box sits under payment, apart from promo codes. Codes are never kept in localStorage.
- POST /order-api/venues/:id/voucher { code } (rate-limited, with tries) answers what it would take off this order, never the balance. Printed cards, item vouchers and other venues get words.
- createOrder() takes up to two codes in its one transaction. For each it locks the voucher row, runs spendProblem (channel online), takes the lesser of what is available and what is still due, inserts a hold with order_id, and inserts an order_payments row with gateway 'gift_voucher' and status pending. orders.voucher_pence holds the total. Wrong codes count in tries, so placing orders isn't a free way to test codes.
- The voucher part sits beside the venue's payment methods and is not one of them. What is left goes to the method chosen:
  - Stripe charges total_pence - voucher_pence, with the platform fee worked out on that part;
  - with Pay when you collect, the holds are used and the voucher payments marked succeeded when the order is placed, and the rest is due at collection (markPaid already takes total less paid);
  - if the vouchers cover everything, the order is placed with no gateway.
- A gift_voucher gateway is registered for refunds: refund() writes a credit.
- startPayment(), applyPaymentResult() and the paid mark use paid_pence >= total_pence. When the card succeeds, the holds are used and the voucher payments marked succeeded in the same transaction.
- expireStaleOrders(), reject and cancel release the holds (or credit them, if used) through settleOrderVouchers(). The job calls it too.
- refundOrder() keeps newest first. The voucher payment rows are written first, so the card is refunded first.
- Order emails and the status page show the voucher part. onlineSalesSvc gains the tender key gift_voucher.
- Loyalty earns on the food, whatever paid for it.

6.8 Website sale (W1, W2)
- POST /voucher-api/t/:slug/purchases checks the design is on sale for the web, the amount, the recipient and send date, the buyer and the consent. It also checks the purchase tries (D27). It writes:
  - a voucher_sales row (pending);
  - the voucher itself as pending: code, number, rules snapshot, the buyer's and recipient's details sealed, deliver_at;
  - a PaymentIntent on the tenant's Connect account, from the tenant's default widget venue's context: metadata kind 'voucher', voucher_sale_id and tenant_id; the application fee; an idempotency key per sale; redirects off; 3D Secure requested.
  Everything the sale needs is stored before payment, so a sale settled only by the webhook still reaches the recipient.
- settleVoucherSale() settles it once, under an advisory lock per PaymentIntent, from either:
  - POST /purchases/:id/confirm, which reads the PaymentIntent from Stripe, never the browser; (W1: with the purchase's key k in its body, as GET /purchases/:id takes ?k=, so only the buyer reaches it)
  - the webhook: a parseWebhook branch in paymentGateways/stripe.js and a dispatch in orderApi.js's webhook route, returning 500 on error so Stripe retries.
- Settling:
  - activates the voucher: history issue on channel web with no venue; expires_at from the later of now and deliver_at;
  - sets buyer_account_id (and the holder, when for themselves) from the loyalty session sent with the purchase;
  - upserts the buyer as a customer with their own tick (D26);
  - queues the emails;
  - marks the sale paid.
- If activating fails, the payment is refunded at once with a fixed idempotency key.
- Disputes. charge.dispute.created for a voucher PaymentIntent freezes the voucher (status frozen, holds released, history frozen) and puts it on Today (W1: the freeze, the release of its holds and the history are built; the Today item is P2's, outstanding 110; a won dispute takes off hold only what that dispute put on hold). charge.dispute.closed: if won, the voucher is active again; if lost, what is left is cancelled (history cancel, source 'dispute:<id>'). The Connect webhook endpoint must have the dispute events switched on in Stripe (an infra note in outstanding).
- The office refunds a website sale while it is unused, to the stripe_account it was paid to (the deposit pattern), with refund_application_fee. (W1: unused means never spent from, no redeem and no minus adjust, whatever its status now; the voucher stays locked through the call to Stripe and is cancelled in the same transaction.)

6.9 Office issue (V2)
- POST /api/vouchers/issue (Manage plus owner or admin): a design, an amount, 1 to 50 vouchers, each to a recipient (emailed once V5 lands) or "give me the codes", which shows them once with Copy and Print. (V5: a voucher with a recipient email is emailed, at the send hour on deliver_on or at once, and its code isn't returned; copy_to_buyer sends the buyer a copy, for one voucher; with no recipient email the codes are shown once, as in V2.)
- paid_by and reference are recorded on a voucher_sales row (channel office, paid). The vouchers are active at once. (V2: with no emails until V5, every issue shows the codes once; a recipient's name and email are recorded for one voucher at a time.)

6.10 Expiry, extend, adjust, cancel, freeze, new code, forget
- extend (Manage, with a reason) writes history extend. On an expired voucher, also reinstate +balance. (V2 review fixes: reinstate what the latest expire took less the reinstates since, lapsedValue(); a used voucher can be extended once its date has passed, so a correction can be added after.)
- adjust (Manage plus owner or admin; a signed amount, a reason, and optionally the Other voucher payment it settles). It is for an offline spend or a correction. A minus adjust larger than the balance takes the balance and records the rest as lost (history shortfall, lost_pence). Naming a payment makes it happen once (source 'payment:<id>') and takes it off Today. (V2 review fixes: on an expired voucher a minus comes out of what expired first, history reinstate of that much then the adjust, so it is neither lost nor given back by a later extend; nothing is added to a voucher past its expiry, whatever its status.)
- cancel (Manage plus owner or admin, typed CANCEL, a reason) writes history cancel -balance.
- freeze and unfreeze (Manage plus owner or admin, a reason), also used for disputes.
- reissue (Manage) makes a new code and page token, for a lost or exposed code. The old ones stop working, and the new code is emailed to the holder on file. (V2: with no emails yet, the new code is shown once to the office, as at office issue; the page token is cleared, and V5 makes a new one when it sends the code. Office issue leaves it empty too. V5: the new code is emailed to the holder on file, or taken by an email to them still waiting; it is shown once to the office only when there is no address on file. Wave 3 merge fixes: also when no email can go now, an expired voucher or one on hold past its date, reissueRole().)
- forget (Manage plus owner or admin, typed): clears the buyer's or the recipient's details on one voucher (D21). (V2: and that same person, found by their email or account, wherever else they are a buyer or a recipient; the other person on the voucher keeps theirs. Staff reasons in those vouchers' history are cleared too. V2 review fixes: for the buyer, every voucher of the same purchase too; every note in those vouchers' history whatever its source, and the cancel reason; a recipient with the buyer's email or account is the same person and is cleared with them.)

7. TOTALS, VAT, X/Z, CASH RECON, LOYALTY
checkTotals() (shared/pos/pricing.js):
- vouchers = { total, vat: [{ rate, net, vat, gross }] (item vouchers only), list };
- due = total + vouchers.total, and balance = due - paid;
- subtotal, net, VAT on lines, discounts, promotions, charges and the lines are untouched. Vouchers aren't lines, so they never reach the kitchen, stock usage, menu engineering, recipe coverage, promotions, check discounts, service charge or loyalty earning (settleCheck uses t.net).
- Every reader of "to pay" switches to due or balance: PayModal, CheckPanel, Check.jsx, the totals block of bills and receipts, and cardSvc's balance check.
- pos_checks.vouchers_pence is projected, so readers of pos_checks can see why paid can exceed total.
Item voucher discounts: checkBreakdowns() gives a discount with voucher_hold_id the kind 'voucher' (migration 331 adds it to the CHECK). It takes the covered dishes to zero, so they carry no VAT at redemption (the SPV sale carried it), but it stays out of discount totals.
dayFigures() (shared/pos/reports.js):
- vouchers { sold { count, amount, by_kind { money, item { count, gross, net, vat } } }, redeemed { count, amount } (the gift_voucher tender), items_redeemed { count, cover (the voucher discounts), face } };
- sales leave vouchers out. A dish covered by an item voucher counts its units with net 0;
- discounts leave kind 'voucher' out;
- tenders include gift_voucher. Takings keep their meaning (every tender plus tips, less refunds);
- the VAT by rate includes item vouchers sold, marked as such (each voucher's VAT is voucherVat() in shared/pos/pricing.js, the rule the check's own totals use);
- a closed check with no dishes that only sold vouchers counts in vouchers.checks, never in the checks closed, the average check, covers, order types or staff (R1's review, 19 Dec 2026);
- CHECK_BREAKDOWNS_V is raised.
The X and Z (dayReportTicket): Vouchers sold (money and item), Gift vouchers taken, Item vouchers redeemed, "Money taken (without gift vouchers)", and VAT on item vouchers sold.
Cash Recon, in two steps:
- C1 (cash area, before R1). Today a counted 'Vouchers sold' source would balance the day but count as income: Cash Recon's Total income (widgets.jsx:471, :498) and the cash reports' income_total would count the sale, and then the meal it pays for, as income twice. So cash_income_sources gains counts_as_sales (default true). In shared/cashRecon.js, reconSetup() splits counted sources into sales and other money. cashDay() then works out expected = counted sales income + counted other money + the service charge adjustment. income (every Total income) is sales only, and a new other_in figure shows the rest. shared/cashRecon.js, unclaimed in areas.json today, is claimed for cash. The fixture's 'Vouchers sold' source becomes counted and not sales.
- R1: reconValues() (posSvc.js) gains the income terms 'money_vouchers_sold' and 'item_vouchers_sold' (split in R1's review, 19 Dec 2026). Help says to map money vouchers to a counted, not-sales source 'Vouchers sold' (C1's double count holds for them: the meal they pay for is the income), item vouchers to a source that counts as sales (the dish an item voucher covers is sold at nothing, and its VAT is on the day it is sold, so that day is when its money is income), and gift_voucher to a non-cash takings channel (counts_as_cash false). The admin recon map adds the choices.
- Examples: a voucher sold for £50 cash balances (expected £50 of other money, takings £50 cash). A meal paid by voucher balances (income from the food, takings on the voucher channel). An item voucher redemption balances (the dish is zero, no takings).
- Website and office sales never reach a till day or Cash Recon (online orders don't either).
VAT: MPV sales appear in no VAT figure. SPV sales appear in the day's VAT at their rate, as item vouchers. SPV redemptions carry no VAT. Unused MPVs carry none; SPV VAT stays paid.
Loyalty: points from spending only (D10). An account-only person earns nothing (section 3).

8. DESIGNER, PRINT, PDF, WEB PAGE, EMAILS
Which designer, and why: build on the menu print designer. A card is a fixed-size printed artefact with positioned artwork, a code and a QR. It needs what that designer already has: free placement on a mm snap grid, one renderer for the canvas and the print page, Google fonts, Media library pictures and an explicit Save. The others don't fit. The receipt designer is an ordered list of blocks for 58/80 mm thermal paper, and decision 3 rules out the receipt printer. The kiosk designer is a settings form. The board designer is pixel screens with animation.
M1 first lifts the grid core out of shared/menuLayout.js into shared/printGrid.js, with page sizes in mm and bleed, so menus and vouchers share one geometry (rule 12). menuLayout keeps its own blocks and context.
shared/voucherLayout.js (public) is the one renderer:
- Sizes: card 85.6x54, A6 105x148, DL 99x210, A4 210x297; portrait or landscape; margin; grid; bleed 0 or 3 mm.
- Faces: a front and an optional back. Each has a background (a colour, or a Media picture with fit) and blocks { id, type, x, y, w, h, opts }.
- Block types: logo, image, text (with {value} {recipient} {from} {message} {expiry} {number} {valid_at} {item}), value, item, code, qr, number, expiry, recipient, from, message, valid_at, terms, line, and panel. A panel is a scratch-off area: a dashed outline on proofs and in the designer, left out of print-shop files, and listed in the batch's print notes.
- normaliseVoucherLayout() and layoutProblems(), with bounds from printGrid. The API refuses what the designer clamps, on the same geometry.
- contextFor(voucher, design, site) and sampleContext(design, site): the real brand, marked Sample. (V3: contextFor(voucher, design, site, { tz, value_pence }) words the expiry on the selling venue's calendar, shows no value on an inactive card (its face value is the column's 0) unless value_pence gives the batch's fixed value (V3 review fixes), site is { name, logo_url, venues, terms }, and the caller unseals the code into voucher.code; sampleContext(design, site, { amount, at }) uses a digits-only sample code that is never a voucher.)
- renderFaceHtml(layout, ctx, face, { bleed, scale }), with the QR as inline SVG from shared/qr.js (no fetch). (V3: also { shop, pictures }: shop leaves the panels out of a print shop's file; pictures, each picture's address to a data URI, draws pictures from that map only, so a print file fetches nothing. A panel is drawn only for a sample context, never on a real voucher printed at home; panelNotes() gives the print shop its place.)
- VOUCHER_LAYOUT_CSS sets every property explicitly with strong selectors, because Tailwind's preflight is in the designer and not on the print page. print-color-adjust: exact, in both forms.
VoucherDesigner.jsx (/vouchers/designs/:id):
- MenuDesigner's UX on printGrid: pointer drag on the snap grid, a tray, an inspector, size and grid setup, a Front/Back switch;
- the background from MediaLibraryModal (taking the row as its second argument; a picture must be the tenant's); (V3: kept as { media_id, url } on a face's background and on image blocks; the API refuses a media_id that isn't the tenant's picture, 422 code picture, and stores the library's own address)
- fonts from shared/fonts.js; (V3: a plain list of FONT_OPTIONS, since the website's FontPicker is a private website file)
- "Use the brand" (GET /api/vouchers/brand: tenant_site logo, brandColours() from themeColours.js); (V3: it also gives the website's heading and body fonts when shared/fonts.js has them, and the settings' terms)
- a preview with a sample amount, an explicit Save (whole design), 48 px targets, usable at 1015 px;
- default layouts for money and item designs.
- media.js's upload permission list gains vouchers (a website file, named in the PR). The theme maker target is left for later.
Print and PDF (voucherPrint.js, V4):
- printHtml(layout, { paper: a4 | a6 | sheet | shop, bleed, pdf }) on renderFaceHtml, with page boxes of 100vw x 100vh and the content shifted, as menu_print_designed.eta does, so real printers don't add blank sheets. (V4: the boxes are for a browser's print only. A server PDF has its pages at their exact size: its browser has no margins, and the print shop's file starts with an A4 page of notes, a named page that viewport units can't follow. The shop always gets 3 mm bleed, whatever the card's bleed setting. The paper is voucherPage(), sheetFor(), backCell() and cropMarks() in shared/voucherLayout.js.)
- One voucher on A4 or A6, from the office only (Manage, recorded in history): the print page (the browser's Print / Save as PDF), or a server PDF through pdfBrowser htmlToPdf() (reports, public). (V4: each side on its own page, centred, made smaller only when it doesn't fit, with crop marks; the office prints the page from a hidden frame. Never a printed card not sold yet, nor a pending or cancelled voucher (actionProblem() print): a card's codes are its batch's files, for an owner or admin.)
- fontsAsData(fonts): the server fetches the chosen Google Fonts' files once, caches them on disk and inlines them as data, so the PDF page fetches nothing (CSP font-src data:, img-src data:). If the fetch fails it uses system fonts and the PDF is still made. (V4: latin and latin-ext only, each @font-face rebuilt from its parts, kept in PRIVATE_DIR/cache/fonts and in memory; a failure is tried again after 10 minutes.)
- Pictures go in once per document as data, read from local or S3 storage through printDesignSvc's mediaBytes(), which T0 exports. (V4: in a PDF each place a picture is drawn names a see-through dot and one CSS rule, img[data-vp] { content: url(data) }, draws it, which the server's Chrome does; a browser's print page holds one voucher and keeps the data on each img. The logo is the Media library row at tenant_site.logo_url, else left off. V4 review fixes: once per document wasn't enough. The server's browser takes time for a picture's pixels on every card that draws it, so a phone photo in full ran a part of 100 cards past 30 seconds; each picture is first made the size it prints at with sharp, 300 dpi of the largest box it is drawn in (pictureBoxes()), all smaller together past 100 million pixels a file (PRINT_PIXELS), turned by its EXIF tag.)
- Printed card batches:
  - a print-shop PDF: one face per page at trim plus 3 mm bleed (front, then back), in parts of 100 cards to stay inside pdfBrowser's 30 seconds and 12 MB, with the panel notes; (V4: the notes are a first A4 page, not a card, so the cards start on page 2; each card is drawn as it was made, the batch's value or none, never a sold card's details; V4 review fixes: the parts of 100 hold those limits only with the pictures sized (above), and a card given a new code since it was made is left out of every file, named in the notes, so a reissued code never reaches a print shop;)
  - A4 sheets of 10 cards (2 x 5) without bleed and with crop marks, for venue printers. With bleed, 10 don't fit: 5 x 60 mm = 300 mm, more than A4's 297; (V4: in parts of 100 cards too; each sheet's backs on the next page with the columns turned, so they land behind the fronts printed on both sides; crop marks on the fronts only; other sizes as many as fit on A4 inside a 5 mm margin;)
  - a CSV of number, formatted code, QR text and value, for a print house's variable-data run. (V4: every card in one file, every cell quoted and made safe for a spreadsheet; an item card's value is what it buys.)
- 422 when the server has no browser; the HTML print path still works. (V4: code no_pdf, in words for a voucher or a batch, checked before pdfBrowser, whose own words are a report's; the file is made outside the transaction and the print or download recorded after it. The Vouchers list leaves printed cards never sold, not sold yet or cancelled with their batch, out unless searched for or filtered by their status; from the website steps' merge fixes every voucher cancelled before it was sold, a website purchase given up too, with a Never sold filter.)
The guest's voucher page (/v/:token, V5):
- It is in siteRenderer.js, so it sits behind the staging password, and it is noindex. (V5 review fixes: the password covers it on the staging- address only; the emails link to tenantSite().origin, the live address or a verified custom domain, which never asks, so guests open their voucher while the site is in staging.)
- The tenant is found from tenant_site by the host in system mode, as loyaltyApp() does (siteRenderer.js:497-505), never from the published snapshot. So it works for a tenant that has never published a site; in production loadTenantBundle returns null without a snapshot (siteDataSvc.js:294).
- It is drawn by views/site/voucher_app.eta through voucherPage.js, with the brand only (logo, colours, name).
- It shows: the designed faces scaled to the screen, the code and QR, the balance (or what it buys), expiry, where valid, a short history, and the browser's Print / Save as PDF. (V5 review fixes: the print page is one A4 sheet, the faces side by side at most 110 mm high with the code and the details side by side below.)
- There is no public server PDF. pdfBrowser makes one PDF at a time per machine (pdfBrowser.js:48-53), so a public route would let anyone with a link, or a mail link scanner, hold up reports and batches.
- It is found by a 32-character token whose hash is stored. It stamps first_viewed_at and views. The screens call this "opened (approximate)", because mail link scanners open links too. No email pixels. (V5: the token is worked out with vault.js deriveKey() from the tenant, the voucher and its code_hash, pageToken(), so it is never stored and the email job can work it out again; a new code gives a new token. The print page isn't counted as a view.)
Emails (voucherEmails.js, V5):
- Built-in HTML in the brand's colours: the buyer's receipt (for a gift with no code, D15), the recipient's voucher, and resend. The designed face isn't drawn in email; mail apps can't render it reliably. (The email designer's PR 3, 16 Dec 2026: the three emails are kinds of the guest email designer, shared/emails/vouchers.js, voucher.gift, voucher.own and voucher.receipt, one design for the group each, edited on the Emails page and sent with a plain-text part. The receipt kind has no code, QR or page field and is never handed them.)
- The value or what it buys, from, the message, the code as text, a hosted QR picture (GET /voucher-api/qr/:token.png from qrBitmap() and bitmapPng(); mail apps block data pictures), a View your voucher button, expiry, where valid and terms.
- The recipient's email goes at 09:00 local on the send date (D25).
- Sent with emailSvc sendEmail() and the tenant's mail venue settings, from voucher_emails rows, with retries and the last error. The code is never logged. (V5: voucher emails are not written to email_log, which is bookings' log and report subject; voucher_emails is their record. The code, its formatted form and the page token are taken out of a provider's error before it becomes last_error. V5 review fixes: so is the address, put back as its hint, and a forget clears the reason on that person's emails given up already; an email for a voucher on hold waits until it is taken off hold; a code or an address changed while an email was with the provider sends it again.)
- The recipient's email is used only to deliver. They are never opted in.

9. WEBSITE: BLOCKS, PAGES, BALANCE LOOK-UP
- api/src/assets/voucherApp.js (CSS scoped to .mvch) is served at /voucher-api/app.js with voucherLayout.js and its whole import tree (printGrid.js, fonts.js, qr.js; the browser-modules test). It uses mountSignIn() from /loyalty-api/app.js. (V3: voucherLayout.js also imports vouchers.js, for the code, QR text, money and day words and the expiry, and so localInfo.js and links.js: serve those too. W2: the files are listed by hand, SHOP_FILES in routes/voucherApi.js, since utils/importClosure.js is the screens area's private file; mountSignIn() is loaded with a dynamic import only when the guest asks to sign in; the live face is shared/voucherLayout.js shopContext(), always a sample with SAMPLE_CODE, and the shop checks a purchase with purchaseProblem() in the browser before starting one, on a product the shop view now sends for each design.)
- Shop block (voucher_shop):
  - pick a design, then an amount;
  - For me, or For someone else (name, email, message, send date, copy to me);
  - the face drawn live with the amount and name;
  - your details: from the account when signed in; otherwise "Sign in or create an account" (mountSignIn) or "Continue as a guest";
  - the Stripe Payment Element, mounted once;
  - a confirmation with what happens next, and "Make an account to keep it". (W2 review fixes: offered only for a voucher bought for the buyer: a gift attaches to its recipient's account, never the buyer's, section 3. Change something on the Pay step gives the purchase up on the server, its PaymentIntent cancelled; once Stripe has taken the card the page only asks the server again.)
- Balance block (voucher_balance), with two tabs:
  - Code and email: POST /voucher-api/t/:slug/balance, by the D15 rule, with one answer for a wrong code or email ("We couldn't find a voucher with that code and email"). It never shows names, emails or the message;
  - My account: mountSignIn when signed out; signed in, the account's vouchers and Add a voucher; with the programme off, the loyalty card module's account mode. (W3: mountVoucherBalance() in voucherApp.js; the tab shows while accounts are open, siteVouchers() accounts; with the programme on, the sign-in's own box and Sign out stay and the account's details are the loyalty card's.)
- Each block takes: a registry entry, a canvas mirror (canvas/voucherBlocks.jsx, drawing real faces with voucherLayout), an Eta partial with its renderer.eta line, and an editor of display options only. Each is offered only while vouchers are on and renders nothing when off. (W2: the canvas and the editor, editors/VoucherShopEditor.jsx, are website files in areas.json, because they need the website's private ThemeColourPicker and boxedLayout; they draw cards through vouchers' CardFace.jsx, made public. The page builder reads GET /api/vouchers/shop, Website or Gift vouchers View, to know whether Vouchers are on and to draw the designs.)
- Live data comes from bundle.site_vouchers (siteVouchers(), a vouchers public function) per request, never from the publish snapshot. (W2: siteVouchers() is in services/voucherSales.js, read only; siteRenderer.js fills it with the other live data in addLiveData().)
- The built-in /vouchers page needs all five parts: SYSTEM_PAGES and pagePath in shared/sitePages.js; ensurePage in systemPages.js (both loyalty files, named); the CHECK in migration 333; the route in siteRenderer.js; the guards in routes/website.js. The route answers 404 while vouchers are off, then, in order:
  - the page from the published snapshot;
  - DEFAULT_VOUCHERS_PAGE (the shop and balance blocks) when the site is published but the page is newer than the snapshot, as /loyalty uses DEFAULT_LOYALTY_PAGE;
  - with no published site, the stand-alone voucher_app.eta with the brand and both modules mounted. (W2: voucher_app.eta's shop view mounts the shop module; the balance module is added there by W3. The tenant is found from tenant_site by the host, as for /v/:token. The sitemap and llms.txt list /vouchers only while Vouchers are on.)
- The guest's account is on /vouchers (My account) and at loyalty.<root>/<slug> in account mode (A1), so a vouchers-only account needs no published site either. (A2: the card's Vouchers tab calls /voucher-api there, passed through by routes/loyaltySite.js, and links a voucher's page to the site's own address, voucherSite. With the programme on but its web app off, the account's vouchers are on /vouchers' My account only.)

10. ROUTES AND GUARDS
Every preHandler guard is async, and every id is checked to be the caller's tenant's.
Office, /api/vouchers (routes/vouchers.js):
- view: GET /settings; GET /catalog (V1: dishes, venues and order types for the design form); GET /designs; GET /designs/:id (V1: the parameter is :designId everywhere, the tenant sweep's id kind); GET /brand; GET / (list: q, status, design, kind, form, channel, venue, expiring); GET /summary; GET /:id; GET /:id/history; GET /batches; GET /batches/:id; GET /sales; GET /sales/:id. (V2: the parameters are :voucherId and :saleId, the tenant sweep's id kinds; also GET /other-payments, the tills' Other voucher payments no adjust has settled, for the adjust's picker.)
- use: POST /:id/resend (5 a day, to the address on file). (V5: the parameter is :voucherId; 5 in 24 hours, 429 resend_cap; also GET /:voucherId/emails at view, the voucher's emails for the drawer, hints only.)
- manage: PUT /settings (whole; also sets accounts_open; enabling needs a tenant_site); POST /designs; PUT /designs/:id (whole: product and layout; itemVat()); POST /designs/:id/copy; PUT /designs/order (drag); DELETE /designs/:id (only with no vouchers, else retire); GET /:id/print?paper=a4|a6&format=pdf|html (recorded); PATCH /:id/recipient; POST /:id/extend; POST /:id/reissue; POST /batches.
- manage plus owner or admin: POST /issue; POST /:id/adjust; POST /:id/cancel (typed CANCEL); POST /:id/freeze; POST /:id/unfreeze; POST /:id/forget (typed); GET /batches/:id/print?format=pdf|csv|sheet&part= (recorded); POST /batches/:id/cancel; POST /sales/:id/refund. (V4: the parameter is :batchId, the tenant sweep's id kind; a voucher's print defaults to format html, a batch's to pdf, part 1 to 10; batch cancel takes { reason, confirm: 'CANCEL' }.)
Device, /pos-api/vouchers (routes/voucherPos.js, inside posApi.js's device scope; 60 a minute, plus Postgres tries per device; the code always in the body):
- POST /lookup (terminal, kiosk): a kiosk sees spendable facts only; a till also sees the recipient's first name;
- POST /holds, POST /holds/:id/release, POST /holds/:id/keep (terminal, kiosk; the kiosk ones go into KIOSK_ROUTES in K1); (V6: the kiosk's look-up, hold, release and keep are in KIOSK_ROUTES from V6, so its spendable-facts view and its 30-minute hold and keep are tested now; the kiosk app sends nothing until K1. The parameters are :holdId and :issueId, the fixtures' id kinds. A release or keep is the device's own: another device's hold answers 404.)
- POST /issues and POST /issues/:id/release (terminal only).
- The device's venue and check id are recorded, and the sequencer checks them again. Nothing goes in HUB_PATHS.
Public, /voucher-api (routes/voucherApi.js): the tenant is found by slug in system mode, then withTenant. It is added to the tenant sweep's PUBLIC list, so these routes get cross-tenant tests of their own.
- GET /app.js and the shared files; GET /qr/:token.png; (W2: and, for the office, GET /api/vouchers/shop: the page builder's preview, Website or Gift vouchers View, { on: false } while off;)
- GET /t/:slug;
- POST /t/:slug/purchases (10 a minute, plus purchase tries); POST /t/:slug/purchases/:id/confirm; GET /t/:slug/purchases/:id?k=;
- POST /t/:slug/balance (20 a minute, plus tries);
- GET /t/:slug/me/vouchers, POST /t/:slug/me/vouchers, GET /t/:slug/me/vouchers/:id/code (Authorization: Loyalty <session>, through loyaltySvc.sessionMember). (W3: the parameter is :voucherId; the code route also gives the voucher page's link; services/voucherLookup.js.)
Site, siteRenderer.js: GET /vouchers, GET /v/:token, GET /v/:token/print.
Ordering: POST /order-api/venues/:id/voucher. The Stripe webhook is the existing POST /webhooks/payments/:gateway.

11. REPORTS, TODAY, PEPPER
Report decisions: api/src/reports/catalogue/vouchers.js exists from V1. Each step adds the decision for each table it adds, so the catalogue test (reports-catalogue.test.mjs:52-56) stays green. Holds, issues, emails, tries and batches stay decided out ("Tokens, codes and sessions" or operational).
Reports (P1):
- Subjects:
  - vouchers.vouchers: one row per voucher (number, design, kind, form, status, face, balance now, sold channel, venue and date, expiry, whether the holder has an account);
  - vouchers.history: one row per movement, with measures sold, redeemed, credited, expired, adjusted, cancelled and lost;
  - vouchers.sales.
- A work, voucher_balances: the liability as at a date or at period end, by design, kind, channel and selling venue, from voucherSvc.liabilityAt(), the one balance function. It gives gross, the SPV VAT already paid, and net. A reconciliation test checks it against GET /api/vouchers/summary.
- Starters: Outstanding vouchers; Sold and redeemed by venue; Cross-venue settlement (redeemed at each venue, of vouchers sold at another; website and office as Head office); Expiring in the next 30 days; Expired value by month (breakage); Website voucher sales; Item vouchers redeemed.
- Synonyms gift card and gift voucher. smart.js stops mapping voucher to discount.
Today (P2):
- a vouchers source in opsToday.js. It lists: vouchers with value expiring in the next 7 days; voucher emails that couldn't be sent; vouchers frozen by a card dispute; Other voucher payments naming one of our vouchers (pos_payments.voucher_no) that haven't been adjusted;
- TASK_AREAS, Home's AREA_NAMES and KIND_ICON, and the pinned tests (shell files, named).
Pepper (P2), api/src/ai/tools/vouchers.js:
- find_voucher (read: by number, last 4 with a name, buyer or recipient name, or a whole email);
- voucher_summary (read);
- resend_voucher (consequential, Use, to the address on file);
- extend_voucher (consequential, Manage);
- cancel_voucher (destructive: a typed word, never voice; Manage plus owner or admin).
- Pepper never takes or shows a code, because audit() stores a tool's input. Nothing goes to the guest chat.
- ACTION_LABELS, changeDetail(), registry objects vouchers.vouchers and vouchers.designs, and forms (issue a voucher, extend).
Till reports: T1 adds EVENT_LABELS for voucher.added and voucher.removed (catalogue/till.js, a reports file named in its PR), so the test at reports-catalogue.test.mjs:290-295 stays green.

12. PERMISSIONS
- Office: the vouchers module, as in section 2. Admin screens check usePermission('vouchers') and show ReadOnlyNotice for View. The API's gates are the real check.
- Seeing a code in the office (printing a voucher) needs Manage. Use only re-sends to the address on file.
- Till: no new role permission (D19). MANAGER_ACTIONS gains sell_voucher (off by default). Sale refunds use refund and its manager switch; voids use void.
- Kiosk: a device, with no staff permissions.
- The Media library's upload list gains vouchers (manage).

13. SECURITY AND PRIVACY
Codes:
- 75 random bits plus a check character.
- Stored as a sha256 hash (unique per tenant), a sealed copy and a 4-character hint.
- Never in a list route, a URL (the page has its own token), a log, Pepper's input, kiosk journeys, email_log, or an Other voucher payment (its box refuses codes).
- The full code appears only on the guest's page and account, in the emails (not the buyer's receipt for a gift), at office issue (shown once), in print files (Manage, recorded) and in batch files (owner or admin, recorded). (V2: also at a new code, shown once to Manage, until V5 emails it. V5: office issue shows it only for a voucher not emailed to a recipient, and a new code only when there is no address on file or no email can go now.)
Printed cards (D24):
- worthless until activated;
- spent at the till only;
- balance look-up only with the email given at the sale;
- batch files are as valuable as the cards: Help says to send them only to a print shop under contract;
- the panel block marks a scratch-off area.
Tries (voucher_tries, in Postgres, so they hold across PM2 processes):
- public look-up: 10 failures an hour per IP hash, then locked an hour; 5 failures in 24 hours per code, then that code's online look-up is locked 24 hours (spending still works); 200 failures an hour per tenant, then online look-ups pause 15 minutes; (W3: keys look-ip:<sha256>, look-code:<code_hash>, look-tenant, decided under advisory locks in that order; the tenant's pause shorter than its window through countFailure()'s lock_minutes, an option W3 added to V6's function; Add a voucher counts in the same keys. W3 review fixes: the address key is addressKey(), an HMAC under a vault-derived key, not a plain sha256; a lock ends its window, so the count starts again after the pause; rows with no live lock are swept a day after their window started. Website steps' merge fixes: only the address's and the code's keys are locked; look-tenant, which every look-up of a site shares, is checked and counted last without a lock, so one slow look-up never queues the site)
- the checkout box and order placement: 10 an hour per IP;
- purchases: 5 attempts an hour per IP, 3 purchases a day per buyer email; (W1: the attempts in voucher_tries under buy-ip:<a keyed hash of the address, addressKey() from the W3 review fixes>, counted before the body is read; the purchases per email counted from voucher_sales, the website sales made for it in 24 hours, under an advisory lock per email)
- devices: a kiosk 10 in 10 minutes, a till 30 in 10 minutes. (V6: then locked 10 minutes from the failure that reaches it; a card's code at the till's sale counts too. V6 review fixes: the lock-out check and the count are one step in one transaction under the key's advisory lock, behindTries(), so codes sent at once can't pass the limit.)
- Unknown and wrong get the same answer. Successful look-ups don't count.
Tenancy:
- Every public look-up finds the tenant by slug, host, venue or device, then filters tenant_id itself. A code typed on tenant A's site never finds tenant B's voucher (tested).
- Fixtures give every new table rows through the API, with kinds { voucherId, designId, batchId, saleId, holdId, issueId }.
Stripe:
- settled once under a lock; confirm reads Stripe; idempotency keys; 3D Secure on voucher PaymentIntents;
- refunds go to the account the money was paid to, with refund_application_fee;
- disputes freeze; the webhook returns 500 on error.
GDPR:
- forgetVoucherPerson() clears only the erased person's own fields (D21) and detaches the account links itself. (W3 review fixes: a person's fields are found by their emails, the one given and their account's own; an account that only holds a voucher sent to someone else's email is detached from it, never taken for that person.) It runs on Customers > Anonymise, on eraseMember() (account deletion and staff erasure), from the office's forget, and 24 months after a voucher ends;
- a pending sale that expires clears its people at once;
- the recipient is never opted in and never becomes a customer; only the buyer's own tick counts;
- loyalty_identities stays global with hashes only.
Money:
- every balance change goes through addHistory();
- holds are taken under the voucher row lock and used once in the sequencer's transaction, judged by status;
- refunds can't turn voucher value into money (D9);
- test sales (is_generated) never make vouchers.

14. TESTS (each step adds its own; CI runs them all)
Shared:
- vouchers.test.mjs: codes, check character, parse, numbers, normalisers, the spendProblem table (frozen, cards till only, item order types), available with and without the event's own hold, expiry from the later of activation and delivery, item cover, voucherNeed, and voucherProblem judging status only;
- voucherLayout.test.mjs and a printGrid test (an A4 sheet of 10 cards fits);
- shared/pos/test/vouchers.test.mjs: events, totals and due; the cover rule and covered lines refused; close; cancel and merge refusals; both refund caps; a gift voucher refund naming its payment; sale refunds; replay;
- mirror.test.mjs: needsCloud;
- kiosk tests: orders with a voucher part, the whole, and counter;
- breakdowns: dayFigures, the 'voucher' discount kind, CHECK_BREAKDOWNS_V;
- cashRecon tests: a not-sales source balances the day and stays out of income;
- loyalty tests: accounts, and earning after joining only.
API:
- vouchers.test.mjs: settings (enabling needs a site address), designs (an item design with two rates refused, then saved when limited to eat in), office issue, no list ever with a code, history sum equals balance, liability equals summary, adjust past the balance records the loss, permissions (print needs Manage), anonymise and forget by role.
- vouchers-print: the PDF unavailable, the batch CSV owner or admin, cancel.
- vouchers-emails: due at 09:00 local on the date; the buyer's gift receipt has no code; the resend cap; the page by token, also for a tenant with no published site.
- vouchers-holds: two holds can't exceed the balance (racing); keep; a late hold not yet swept is accepted; tries lock across processes; another tenant's code.
- vouchers-till, through /pos-api/events: sell digital and card; activate on close; remove and void release; redeem; double spend across two venues refused; void credits; refund to the voucher; a cash refund of a voucher sold for cash refused; a cash refund of a meal paid by voucher refused; sale refund only while unused; item voucher; a covered line's void refused; a reserve, then offline past 2 hours with no sweep, then send: the payment is accepted; the hub's refusal; the old-hub gate.
- vouchers-kiosk: keep on card approval; a resend within 24 hours accepted; counter takes no hold.
- vouchers-online: part card, part voucher; part voucher with pay at collection; whole; expiry releases; cancel credits; refund order; loyalty earns on food; wrong codes at placement lock out.
- vouchers-web, with the stand-in Stripe: confirm and webhook settle once; a webhook-only settle reaches the recipient; an activation failure refunds; refund only unused, with the fee back; the fee; disputes freeze and a lost one cancels; purchase limits; the buyer becomes a customer and the recipient doesn't.
- vouchers-lookup: the holder's email shows everything; the buyer's email on a delivered gift shows status and expiry only; generic answers; lockouts; cross-tenant.
- vouchers-account: account-only with loyalty off (also at loyalty.<root>/<slug>: A2's, in loyalty-page.test.mjs, and system-paths.test.mjs for /voucher-api on the loyalty address); attach; a buyer can't add a gift; gifts show no balance; deleting the account forgets only that person's details and the gift still works.
- loyalty.test.mjs: account-only rules; no points for a check closed before joining.
- cash: the API tests with the new fixture.
- The reports catalogue test, the reports reconciliation and the tenant sweep, green at every step.
Browser checks: the designer (1280, 1015); till selling and paying, also with the server slow (the Waiting state); the kiosk; the shop and balance blocks (390, 1280), also on a tenant with no published site; the loyalty card with vouchers.

15. DOCS AND NOTES (each step updates its own)
- Help: help/vouchers.jsx for operators: selling, spending, printed cards (till only, the panel, the print shop's files), emails, outstanding, Cash Recon set-up, the accountant note, offline and the Other voucher exposure, the code as a bearer credential. Plus the till, kiosk, online ordering, loyalty and cash sections.
- Docs: docs/vouchers.jsx for tables, routes, services and the rules, plus the till, hub, ordering, loyalty, cash and website sections.
- Area notes:
  - vouchers.md: key files, and mistakes to avoid: balance only through addHistory(); holds only through the sequencer, judged by status; codes never in lists, URLs, Other voucher payments or Pepper; the renderer is one file; spending needs the internet; SEALED entries go with their table; each table's report decision and fixture go in its own step;
  - entries in the till, hub, kiosk, ordering, loyalty, website, cash and reports notes.
- Corrections:
  - POS.md: tenders, voucher events, the 11.2 cloud-only table, and the stale line that says the kiosk has no loyalty;
  - outstanding/kiosk.md item 9 (stale);
  - Promotions' nav keyword 'vouchers', moved to the Vouchers record.
- Per step: history entries, changelog files and an estimates row. The rows are titled 'Vouchers <id>' so they don't clash with earlier V1, H1, T1, U1 and X1 rows.

16. LEFT FOR LATER (into docs/claude/outstanding/vouchers.md)
- Wallet passes, with Google giftCard and an Apple pass in its own serial namespace.
- Complimentary vouchers, as a discount.
- Item vouchers whose VAT isn't known at sale (MPV item vouchers), and item vouchers on the kiosk and online.
- A PIN under the scratch panel, so printed cards can be spent online and on the kiosk.
- Several vouchers in one purchase.
- Posting physical cards.
- Editable email templates, expiry reminder emails, and a "your gift was opened" note to the buyer.
- A cached, rate-limited server PDF on the public page.
- A theme maker 'voucher' target.
- One shared Stripe Payment Element module (the shop is the third copy).
- A Vouchers dashboard widget, and a phone app look-up page.
- Top-ups.
- A real Stripe test-mode run, including disputes; switching the dispute events on for the Connect webhook endpoint (infra).
- A real print shop's proof of the batch PDF (Chrome's PDF is RGB: no CMYK).
- Counting unused balances as income (an accountant's question for the reports).

17. STEP ORDER AND KEEPING MAIN GREEN
Merged in this order: A1 (325), M1, T0, C1 (326) in wave 1 (30 Nov 2026), then V1 (327), V2, V3, V4 (328), V5 (329), V6 (330), then selling on the website first at the owner's request (30 Nov 2026): W1, W2 (331), then the balance look-up and the account (W3, A2), then spending and selling at the till the week after: O1 (333), T1 (334), H1, T2, R1, K1, P1, P2 (moved up one on 1 Dec 2026: 332 is a group's own Stripe account, 332_ordering_stripe_own_account.sql). (Planned before the change: T1 (331), H1, T2, R1, K1, O1 (332), W1, W2 (333), W3, A2, P1, P2.) M1, T0 and C1 can be built beside the others; C1 only has to merge before R1.
Each step leaves CI green:
- every table gets its report decision in the step that adds it, in catalogue/vouchers.js (V1 makes the file with decisions only; P1 adds subjects);
- every table and id route gets a fixture row through the API in its step: V2 an office-issued voucher, V4 a batch, V5 an email through resend, V6 a hold and an issue through the device routes, W1 a sale through the stand-in Stripe;
- T1 adds EVENT_LABELS for its new event types.
What is safe in between:
- before T1, holds can be made but no device sends voucher events;
- between T1 and T2, the tender stays off and no screen sends voucher events. H1's version gate is in place before T2 makes them reachable;
- between T1 and R1, the Z shows voucher money among the tenders without the voucher lines.
Other areas' files: each step names them in its PR title. The one change that can go first on its own is the mediaBytes export (T0). The rest call into the new area, so they go with it. vault.js SEALED entries must go with their table (section 4).
Estimates are compared with whole times in docs/claude/estimates.md, review and merge included:
- I1, a new area with a module, tables, a shared rule and a page: 106 min in all (its 106 already includes the 9 min merge);
- 4a, an area with its ledger, page, Today, Pepper and reports: 142 (131 + 11);
- B1 and B2 together: 49.5;
- H1 Store tech, a large UI: 113;
- U1, designer blocks printed through the hub: about 200;
- X1, one change through the sequencer and the hub with a second review on replay: about 310.
Each other-area file named in a step adds about 10 to 15 minutes for its review and the CI round, and that is in each step's figure. Total: about 3,110 minutes (about 52 hours).

18. THE CRITIC'S GAPS AND WHERE EACH IS ANSWERED
All 18 important gaps were checked against the code and hold. The nits are taken.
- Till events are decided on the till first: D28, 6.1, 6.2, 6.4, voucherProblem judges status (section 5), and the vouchers-till offline test.
- Refunds turning voucher value into money: D9, 6.3, T1's tests.
- Old hubs deciding voucher events: 6.5, HUB_VOUCHERS_FROM in H1, merged before T2.
- Red CI: per-step decisions, fixtures and EVENT_LABELS (sections 11 and 17).
- SPV VAT unknown at sale, and figures: D2, itemVat(), the 'voucher' discount kind, the item use as -face, liability net of SPV VAT, cover at the dish price (D22).
- Item voucher discounts lost or doubled: covered lines locked, merges refused, and settle's effective-amount backstop (6.3).
- A gift arriving on its expiry day: D1, D25, deliver_at.
- Pages needing a published site: D29, 8, 9, and loyalty.<root>/<slug> in account mode.
- The recipient's details before payment: the voucher is made pending at purchase (6.8).
- Erasing the buyer erasing the gift: D21, forgetVoucherPerson by role.
- The look-up rule and gift takeover: D15.
- Printed cards spent by whoever copied them: D24.
- The offline fallback: D3, the Other voucher box, pos_payments.voucher_no, the Today item, adjust with lost.
- Pay at venue and orders paid wholly by voucher: 6.7.
- Cash Recon counting voucher sales as income: step C1 (section 7).
- Card fraud and chargebacks: D27, 6.8.
- Operators printing codes: D13, section 12.
- Estimates: section 17 and the steps.
- Nits: the kiosk's 30-minute hold kept on payment, and Pay at the counter (6.6); the tender off until T2 and the label rewrite (D4); the event's own hold left out of available(), and the issue row's kind and VAT (section 5); no public server PDF and opens marked approximate (8); the mediaBytes export (T0); loyalty figures and late joins (3); refund_application_fee and tries at order placement (D9, D14); A4 sheets without bleed (8); the buyer as a customer (D26).
```
