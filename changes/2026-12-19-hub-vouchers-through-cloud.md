# Gift vouchers at a venue with a hub: the hub passes them to Macaroonie

- At a venue whose tills work through the venue hub, selling a gift voucher, paying with one, a dish voucher and refunding an order that sold one now work while the internet is up: the hub sends them to Macaroonie, which checks the voucher, and answers the till at once.
- Without the internet the till says Gift vouchers need the internet (card machine payments and loyalty rewards keep their own words): take cash or card, or record the voucher as Other voucher (one of yours by its number or last 4, then adjust it in Gift vouchers afterwards).
- On a busy night with a slow line a voucher, a card machine payment or a loyalty reward can be refused for a few seconds while the hub is still sending that order's own changes: the till says The venue hub is still sending this order: try again in a moment. Other tills' orders never hold it up. Nothing is lost: try again a moment later.
- Once Macaroonie has taken a payment or a voucher through the hub, the till gets that answer even if the hub's catch-up just after it fails.
- A hub older than version 1.4.0 has hub first off until it updates, whether gift vouchers are on or not, and its row in Store tech → Venue hub says why. Devices use Macaroonie meanwhile and the hub keeps printing.
- No migration.
