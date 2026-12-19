# Gift vouchers in the X, the Z, Till reports and Cash Recon

- The X and Z print a Gift vouchers block when the day had any: Vouchers sold (money and item), Vouchers sold refunded, Gift vouchers taken (less any money put back on them), Item vouchers redeemed (and what they were sold for), and Money taken (without gift vouchers) under the total taken. Lines with nothing on them are left out.
- Vouchers sold are no longer sales, and an item voucher spent on a dish is no longer a discount: the dish counts as sold, at no money. The VAT on item vouchers sold is its own line under VAT by rate (an item voucher's VAT is paid when it is sold; a money voucher carries none).
- Till reports and the till's Reports screen show the same Gift vouchers lines.
- An order that only sold gift vouchers isn't counted in Checks, Average check, guests, order types or staff.
- A voucher sold on an order opened again after its day's Z, with nothing paid that day, is on that day's Z and Cash Recon.
- Cash Recon: the till link fills two new figures. Map Money vouchers sold to a counted income source with Counts as sales off (Vouchers sold), Item vouchers sold (dish vouchers) to a source that counts as sales (their money is income on the day they are sold), and Gift vouchers taken to a takings channel that isn't cash.
- Migration 365 (till: the stored per-check figures are worked out again once, so discounts that were item vouchers are told apart).
