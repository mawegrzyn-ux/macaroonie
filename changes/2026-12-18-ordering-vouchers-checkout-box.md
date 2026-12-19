# Gift vouchers at the online checkout

- Guests can pay for an online order with a money gift voucher: a Gift voucher box at checkout, above Payment, takes up to two codes and shows what each pays and what is left to pay. A voucher only pays up to the order's total; the rest of its balance stays on it.
- Vouchers that cover the whole order need no payment method: the order comes in paid. Otherwise the guest pays the rest by card, or when they collect (the order shows Take £X when the guest collects).
- The voucher is held for the order before the card payment and only taken off when the order is placed. A failed card, an order left unpaid, rejected or cancelled lets the voucher go again (at once when the card payment could not even be started); refunds go back to the card first, then onto the voucher, and the cancelled email says each part on its own.
- Clear answers for codes that can't be used (wrong code, used, not for online, printed cards and item vouchers at the till only), and a limit on wrong codes. A voucher held for an order still waiting for payment says so, with when it is free again.
- A card payment is never left under the card minimum (30p): the voucher pays a little less instead, and the box says why.
- Gift voucher is its own tender on the Transactions tab, the Online orders report has a Paid by gift voucher figure, and the order emails and the guest's order page show the voucher part and any amount still to pay (also when a voucher could not be taken at placement). A voucher waiting for payment shows as held, and one let go as not used.
- Migration 358 (`orders.voucher_pence`, `orders.voucher_settled_key`).
