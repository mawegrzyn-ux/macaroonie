// src/reports/catalogue/vouchers.js
//
// Gift vouchers in the report catalogue (gift vouchers step V1, migration
// 327; docs/VOUCHERS.md 11). No subjects yet: the vouchers, their history and
// sales become subjects in step P1, with the liability (voucherSvc
// liabilityAt()) as a work. Until then each table the area adds has its
// decision here, in the step that adds it (the catalogue test fails on a
// table with none). Holds, issues, emails, tries and batches (V4 to V6) are
// decided out when they come: batches are (V4), emails are (V5), holds,
// issues and tries are (V6).

/** Where these subjects come in the catalogue (index.js gathers this folder by it, then by file name). */
export const order = 95

/** This area's tables that no subject reads yet, and why (decisions.js gathers them). */
export const decisions = {
  // How the group sells vouchers: on or off, guest accounts, words, the send hour.
  settings: ['voucher_settings'],
  out: {
    // A run of printed cards (V4, migration 328): its cards are vouchers
    // (form card), reported with the vouchers; the run itself is how many
    // were made and who downloaded the files.
    'Print runs: their cards are reported as vouchers': ['voucher_batches'],
    // The voucher emails' outbox (V5, migration 329): each email waiting, sent
    // or given up, with its tries; a voucher's drawer lists them and Today
    // (P2) the ones that couldn't be sent. Nothing to count.
    // Holds and till sales reserved for a check (V6, migration 330): each
    // reserved, used or released within minutes, the spend and the sale itself
    // recorded in voucher_history (P1's subjects). Nothing to count.
    'Working state that changes from minute to minute': ['voucher_emails', 'voucher_holds', 'voucher_issues'],
    // Wrong codes counted per device (V6) to lock a guesser out (D14).
    'Tokens, codes and sessions': ['voucher_tries'],
  },
  planned: {
    vouchers: {
      // Movements of value and money: what was sold, redeemed, expired (P1).
      happen: ['voucher_history', 'voucher_sales'],
      // The vouchers themselves and what they were sold as, to group by (P1).
      group: ['vouchers', 'voucher_designs'],
    },
  },
}

export const subjects = []
