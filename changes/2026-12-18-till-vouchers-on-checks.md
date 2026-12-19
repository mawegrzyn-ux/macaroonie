# Gift vouchers on till orders: the rules and the totals

- A till order can sell a gift voucher: it adds to what the guest pays, not to the order's sales, and is paid in cash, card or card machine. The voucher works from when the paid order reaches the cloud: its history shows it sold at the venue, an email voucher goes to the person it is for (and the buyer), and a printed card takes the value it was sold for. Taken off the order before it is paid, it is cancelled; a printed card goes back on the shelf.
- A till order can be paid with a gift voucher, and a dish voucher takes its dish off the order whole. Taking the payment or the dish voucher off puts the value back on the voucher. A payment already refunded can't be taken off, nor a cash or card payment the order's sold vouchers were paid with (refund the voucher sale first). The dish under a voucher can't be deleted, voided, re-priced or moved, and no other discount or comp goes on it.
- Refunds: what was paid with a voucher goes back on that voucher; cash and card refunds are at most what was paid in cash and card, less vouchers sold on the order that are still live. A voucher sold on an order can be refunded whole while nothing has been spent from it.
- Orders with gift vouchers can't be merged, have items moved, or be cancelled. A voucher already on a till order that is being paid can't be cancelled in the office (nor its batch) until the order closes.
- A refund that lands on an expired voucher keeps it expired; Extend gives back all that lapsed, the refund included.
- The Voucher way to pay is now Other voucher, for someone else's vouchers or one of yours while the till is offline: it takes the voucher's number or last 4 characters, never its whole code.
- Store tech → Receipts and payments → Needs a manager every time has Selling gift vouchers.
- Gift vouchers need the internet: a till working through the venue hub without it takes cash or card instead.
- The till's buttons for all this come with the next till update.
- Migration 357 (`pos_checks.vouchers_pence`, `voucher_settled_key`, `pos_payments.voucher_no`, discount kind voucher, the Other voucher label).
