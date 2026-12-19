# Online orders: a restart no longer loses an order on its way to the kitchen or to ready

- Kitchen screens and online orders: if Macaroonie restarts at the moment a guest's order is paid (or placed to pay at the counter) at a venue that accepts orders as they come, the order still comes onto the kitchen screens within about a minute, once only. Before, it could be paid and accepted yet never reach the kitchen.
- When the kitchen bumps an online order at the moment Macaroonie restarts, the order is still marked Ready within about a minute and the guest gets the ready email once. Before, it stayed In progress on the Online orders board, and the kitchen screen sending its bump again didn't change that. An order moved on this way says "Kitchen screen (caught up)" in its history.
- Guests' order confirmation and ready emails go once per order: one that was never queued is sent within about a minute, and one already sent isn't sent again when its job runs twice.
- Migration 366 (indexes for the minute check; nothing else changes).
- An online order cancelled while it was on its way to the kitchen no longer stays on the kitchen screens: the kitchen copy is made from the order as it is at that moment, and a cancel that came in meanwhile follows it.
