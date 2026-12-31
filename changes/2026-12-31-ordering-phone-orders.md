# Take an order over the phone, and text a link to pay

- The till has a **Phone** page: tap the dishes, choose collection or delivery, take the guest's name, mobile, address, time and allergies, and text them a link.
- The guest sees the order in your brand and pays on their phone. Then it goes to the kitchen, and the till says so.
- Each waiting order shows how long the guest has left, with Send again, Change and Cancel. A payment that comes too late goes back to the card by itself.
- Switch it on under Online ordering setup, Taking orders. It works while online orders are off or paused. A till role has its own **Take phone orders** permission.
- Fixed: a website order paid twice at the same moment kept both payments. The second now goes back by itself.
- Migration 445 (`orders`, `ordering_settings`, `text_links`, `text_messages`, `pos_roles`).
