# Timeline: dragging a booking no longer changes its time by accident, and a move can be undone

- Dragging a booking to another table keeps its time, even with a small wobble sideways and wherever the tile is on the screen. Before, a tile near the edge of the grid could jump by hours.
- While you drag, a label above the tile says what letting go will save, for example "19:00 to 20:30 · T3". What it says is what is saved.
- To reach a time that is off the screen, drag the tile sideways to the edge and hold it there: the grid scrolls at a steady pace.
- After a move, a line says what was saved and who was moved to make room, with Undo. Undo puts the booking back on its old table and time, and the others back on theirs. If one of them has been changed since, it leaves them all as they are and says so.
- A move that can't be saved says why, as before.
- Fixed: with a booking across two joined tables, other bookings on the second table couldn't be opened or dragged all day, and an empty time on it couldn't be tapped.
