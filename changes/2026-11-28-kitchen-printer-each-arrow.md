# A kitchen printer prints a dish on each arrow into it

- A Kitchen printer box in the kitchen flow now prints a dish each time an arrow brings it there: an arrow from Orders in prints it when the order is sent (held courses as HOLD, then FIRE), an arrow from a kitchen screen prints it when that screen bumps it, an arrow from a Sleeper when the wait is over.
- So a printer with arrows from Orders in and from the pass prints a ticket when the order is sent and another when the pass bumps it. Before, it printed each dish only once.
- Arrows that bring a dish at the same moment print it once (an arrow through a Setter comes with the arrow into the Setter), and arrows from the stations a Splitter shares between print it once, from the station it picked. A dish voided after printing still prints one VOID ticket; a meal deal's lists only the parts that printed at that printer. A station after the printer still gets the dish once every arrow in has brought it.
- Check a dish in the kitchen flow designer says when each printer on a dish's way prints it, counting those same rules. Arrows count for orders sent after the flow is saved.
- Dishes that printed before this change don't print again.
