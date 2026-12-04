# Website builder: columns with their own widths, and an order on phones

- A Columns block can now share its row unequally: for two columns 1/3 and 2/3, 2/3 and 1/3, 1/4 and 3/4 or 3/4 and 1/4, and for three columns a wide middle, left or right column.
- Columns stack by the block's own width, so the page builder's phone preview shows them one under the other as a phone would, and columns in a narrow pop-up stack too.
- Order when stacked: drag the columns into the order they should stack in (a picture on the right can come first on a phone). Duplicating the block keeps it.
- A block inside a column has no Container width setting any more: it takes the column's width. FAQ, Allergens, PDF menus, Loyalty, AI chat, Contact, Opening hours and Guestplan keep theirs, since they size themselves narrower than the column by it.
- Browsers without container queries still stack the columns by the window's width.
- The block settings' Width buttons and anchor box are bigger to tap.
- No migration.
