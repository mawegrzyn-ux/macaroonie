# The email monitor shows one venue's emails, or every venue's

- Email monitor: with a venue picked, the sent and failed figures and the send log are that venue's own emails, those for its bookings and its online orders. Before, every venue showed the whole group's figures, and its log mixed in every online order email and test email.
- A new Every venue choice in the picker shows the whole group's send log, with a Venue column, the test emails sent from the email designer or the Widget test page (No venue) among them. SendGrid's figures and suppressions are read with a venue's own SendGrid key, so Every venue leaves them out.
- SendGrid's figures and suppression lists are labelled as the SendGrid account of the venue's key: they are everything sent with that key, so venues that share a key show the same figures, test emails included. The Sent and Failed cards beside them are the venue's own emails.
- A venue with no SendGrid key of its own no longer shows Macaroonie's shared SendGrid account (every group's sends and their guests' addresses): it shows the no-key banner, and its suppressions can't be removed from there.
- The send log shows the newest 100 emails, and Show more under it adds the 100 before them, so a busy venue's older emails can be read too. Before, the page showed the newest 200 and no more.
- Refresh reads the log again as well as the figures.
- Today's failed booking emails at a venue still list only its booking emails.
- No migration.
