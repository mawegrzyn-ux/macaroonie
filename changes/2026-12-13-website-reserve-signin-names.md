# auth and login can't be a website's address

- `auth` and `login` are now kept for signing in to Macaroonie, so a group can't choose either as its website's address (Website, Domain), like names such as `office` and `pos`.
- Website, Domain now says why an address is refused: typing a reserved name shows "That subdomain is reserved" under the field (it showed nothing), and a refused Save gives the same reason (it said only "Validation error"), as does Verify DNS when it saves a new domain along with the address. Every Save bar on the Website pages now shows a refused field's own reason the same way.
- A visit to `auth.macaroonie.com` or `login.macaroonie.com` (or their staging and preview addresses) never shows a group's website.
- No migration.
