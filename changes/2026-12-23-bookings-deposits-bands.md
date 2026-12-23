# Deposits by party size and by sitting, and holds that know test from live

- Booking rules, Deposit: **Bands by party size and sitting** ([bookings.deposit-bands]). Add a band for each rule, for example 1 to 5 guests nothing, 6 to 9 guests £10 a guest, 10 or more £20 a guest; give a band times (from 17:00 until 23:00) to make it one sitting. The first band from the top that fits the party and the time sets the deposit; drag a band by its grip to move it; a party no band fits pays the amount above (which can now be left empty). **Try it** shows what a party at a time would pay. Saved with Save deposit rules.
- The booking widget works the deposit out for the party and the time picked, and books a party that pays nothing as usual.
- A table held while the guest pays now remembers whether its payment was made with test or live Stripe keys ([bookings.holds-test-live]). If the keys change between test and live meanwhile, the payment isn't cancelled or checked at Stripe in the wrong mode: the guest is asked to call the restaurant, and the reason is logged in words.
- Migration 390 (`deposit_rules.bands`, `booking_holds.stripe_livemode`).
