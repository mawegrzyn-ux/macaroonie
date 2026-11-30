# Gift vouchers: balance look-up and guest account fixes

- **New code** now also takes a voucher off a guest account that added it on your website with its code and an email that isn't the account's own, so whoever saw an exposed code never sees the new one. The person it is for sees it in their own account again, or adds it with the new code.
- Deleting a guest account that added someone else's voucher only takes the voucher off that account: the name, email and message of the person it is for stay. Forgetting the person a voucher is for leaves the account that added it, and that account's own vouchers, alone.
- A gift cancelled or refunded before it was sent no longer appears in its recipient's account. Someone who bought a gift sees where it is until it has been sent: the day it goes, on its way, on hold, or not sent (cancelled, or the email didn't go through, with a word to ask you to send it again); never "it went to the person it is for" before it did.
- Used and cancelled vouchers no longer say "Can be spent until", a voucher on hold says so, and an item voucher on hold isn't "Ready to use".
- After the 15 minute pause that follows 200 wrong checks in an hour, counting starts again, so one typo after the pause doesn't pause everyone again. Addresses that get a check wrong are kept only as a scrambled code, and cleared after a day.
- In the balance block, History shows its arrow, and an item voucher doesn't repeat its dish as both heading and value.
- No migration.
