# The Z's Cash Recon fill and SumUp payments hold when the server restarts at the wrong moment

- A till that sends its Z again, because the server restarted before it answered, now has the day filled into Cash Recon. The day is filled once, and any figure a manager typed in between stays as it is.
- A SumUp payment whose start never got an answer is looked for on the card machine by its own reference. The till never sends it to the machine a second time. Until the platform sets up its SumUp link, such a payment fails with "look at the card machine before taking the payment again".
- Remote access: device ids that don't exist no longer use up the server's memory.
- No migration.
