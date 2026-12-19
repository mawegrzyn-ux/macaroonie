# Loyalty: a guest's memberships of different restaurant groups are no longer linked

- Nothing changes on screen. Every loyalty join used to keep a link, from the guest's email, between their memberships of different restaurant groups on Macaroonie, ready for a Macaroonie-wide programme that was never built. The link is switched off and every existing one removed, as the Privacy policy says. The Macaroonie loyalty switch on the Programme tab stays unavailable.
- Erasing a member (the guest's Delete, staff's Erase, Customers > Anonymise) used to leave the code made from their email in that cross-group link; none is kept now.
- Migration 369 (cross-group identities and links removed; the database now refuses a link; the identities table kept, empty and readable in system mode only, for a future Macaroonie-wide programme; the network programme stays off). While the deploy runs, a join with a new email can fail for a few minutes, until the API restarts.
