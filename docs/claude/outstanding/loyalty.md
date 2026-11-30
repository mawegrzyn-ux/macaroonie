# Outstanding: loyalty

What is not built, known limits and follow-ups in this area (`docs/claude/areas/loyalty.md`). Item numbers are the old CLAUDE.md numbering, kept so earlier references still work; a new item takes the next number after the highest in any file of this folder. Check the live code before calling anything here pending.

**34. Loyalty — follow-ups** *(shipped with migration 211)*
- The Macaroonie-wide (network) programme is data model only: the `network` programme row, `loyalty_identities` and the feature switch exist, nothing earns, spends or shows across tenants yet.
- Wallet cards are tested only against stand-in Apple and Google servers; not yet with a real Pass Type ID, a real Google issuer or a phone. First real use: add a pass on an iPhone and a card on Android, then check the balance updates within a minute of a sale.
- Rewards need the internet: the venue hub (offline) refuses loyalty discounts, and a till or kiosk can't look a member up offline.
- No points for bookings, reviews or referrals; no tiers; no birthday rewards; no marketing emails to members (the newsletter consent is recorded only).
- Staff search by email needs the whole address (matched by its hash); there is no partial email search.
- GloriaFood, Loyverse and Deliveroo orders don't earn.
- The kiosk and till QR scanners use `BarcodeDetector` where the browser has it (Chrome on Android); elsewhere a USB / Bluetooth scanner typing into the box. Not tried on real kiosk hardware.
- Sign-in codes come from the venue's email settings (the booking widget's venue first); a group with no email set up uses the platform's sender.

**101. Guest accounts: follow-ups** *(shipped with migration 325, gift vouchers step A1)*
- Nothing sets `accounts_open` yet: Vouchers' settings ("Offer guest accounts", V1 onwards) call `setAccountsOpen()`. Until then the account-only mode is reachable only in tests.
- The online ordering checkout (ordering area, `views/site/shared/ordering.eta`) doesn't know an account only: signed in, it shows them like a member with 0 points and "what the order earns", though they earn nothing. `/me/rewards` now returns `member.in_programme`, for the checkout to offer Join there.
- With the programme on but its web app off, `loyalty.<root>/<slug>` stays closed even while accounts are open: the account page exists only with the programme off (`loyaltyPageData()`). Decide in A2 / W3 where such a tenant's guests see their vouchers.
- The delete-account page on macaroonie.com (shell) tells guests to open Settings and tap Leave and delete my account; an account only sees its details straight away and a Delete my account button. Add a line for them when the page is next changed.
- A sale is judged by when it reached the server (the first `check.closed` event): a hub-first venue's check closed offline before the guest joined, synced after they joined online elsewhere, would earn. Rare (the member must have been put on the check while an account only), and left as it is.

