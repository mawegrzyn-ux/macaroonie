# Gift vouchers: the groundwork for tills and kiosks taking vouchers

- Nothing changes at the till or the kiosk yet: they can't take or sell gift vouchers until the till's next updates. This update gets the server ready for them.
- When a till or kiosk takes a gift voucher, the server sets the amount aside on the voucher until the payment is on the check, so two tills (or two venues) can never spend the same value twice. An amount set aside and not used goes back after 2 hours at a till, or 30 minutes at a kiosk (24 hours once the kiosk's order is paid).
- When a till sells a voucher, the voucher is made straight away (Waiting in the Vouchers list) and only becomes active when the check is paid; a sale taken off the check is cancelled with nothing on it, and the details typed for it are cleared. A printed card sold at a till waits the same way, and goes back to Not sold yet if the sale is taken off.
- A till or kiosk that tries too many wrong codes is locked out of voucher look-ups for 10 minutes (a kiosk after 10, a till after 30).
- Cancelling a voucher, putting it on hold or giving it a new code in the office also frees any amount a till had set aside on it.
- Vouchers now expire on their own once their last day has passed: what was left on them is recorded as expired in their history. Extending one brings that value back, as before.
- Migration 330 (voucher_holds, voucher_issues, voucher_tries).
