# Gift vouchers in the X, the Z, Till reports and Cash Recon

- The X and Z print a Gift vouchers block when the day had any: Vouchers sold (money and item), Vouchers sold refunded, Gift vouchers taken (less any money put back on them), Item vouchers redeemed (and what they were sold for), and Money taken (without gift vouchers) under the total taken. Lines with nothing on them are left out.
- Vouchers sold are no longer sales, and an item voucher spent on a dish is no longer a discount: the dish counts as sold, at no money. The VAT on item vouchers sold is its own line under VAT by rate (an item voucher's VAT is paid when it is sold; a money voucher carries none).
- Till reports and the till's Reports screen show the same Gift vouchers lines.
- Cash Recon: the till link fills a new figure, Vouchers sold. Map it to a counted income source with Counts as sales off (Vouchers sold), and map Gift vouchers taken to a takings channel that isn't cash.
- Migration 365 (till: the stored per-check figures are worked out again once, so discounts that were item vouchers are told apart).
