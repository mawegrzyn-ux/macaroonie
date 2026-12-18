# Gift vouchers at the online checkout

- Guests can pay for an online order with a money gift voucher: a Gift voucher box at checkout, above Payment, takes up to two codes and shows what each pays and what is left to pay. A voucher only pays up to the order's total; the rest of its balance stays on it.
- Vouchers that cover the whole order need no payment method: the order comes in paid. Otherwise the guest pays the rest by card, or when they collect (the order shows Take £X when the guest collects).
- The voucher is held for the order before the card payment and only taken off when the order is placed. A failed card, an order left unpaid, rejected or cancelled lets the voucher go again; refunds go back to the card first, then onto the voucher.
- Clear answers for codes that can't be used (wrong code, used, being used on another order, not for online, printed cards and item vouchers at the till only), and a limit on wrong codes.
- Gift voucher is its own tender on the Transactions tab, the Online orders report has a Paid by gift voucher figure, and the order emails and the guest's order page show the voucher part.
- Migration 358 (`orders.voucher_pence`, `orders.voucher_settled_key`).
