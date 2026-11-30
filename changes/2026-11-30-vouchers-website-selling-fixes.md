# Gift vouchers: website selling fixes

- The limit of 5 purchase attempts an hour from one address now counts the guest's real address. Before, a buyer could get round it, and round the app's other limits per address, by sending a made-up address with each request. Several purchases started at the same moment from one address are now held to the same 5.
- When one email reaches its limit, the guest is told it has started 3 gift voucher purchases in the last 24 hours, paid or not. Before, it said they had bought 3, even when none were paid.
- If Stripe won't start a card payment (for example after the platform's Stripe key changes), the guest sees "Gift vouchers can't be bought online here just now", or is asked to try again when Stripe can't be reached. Stripe's own reason is kept on the cancelled voucher for the office to see.
- The **Sales** tab shows 50 sales at a time, with **Show more** for older ones. Purchases given up before they were paid are left off the list, so they no longer push paid sales down. Use **Show** to see the given-up ones, every sale, or sales in one state.
- A voucher's drawer has **Open its sale**, so you can reach any sale from the Vouchers tab's search, however old it is.
- A sale whose voucher has been spent from says why it can't be refunded, with no **Refund** button. Before, the refund was turned down only after you typed a reason and confirmed twice.
- Putting a sale's voucher on hold, cancelling it or making another change from its drawer now shows on the sale as soon as the drawer closes.
- No migration.
