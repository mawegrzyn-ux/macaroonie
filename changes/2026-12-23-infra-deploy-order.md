# Updates go live more safely: built first, the database last, one at a time

- While an update goes live, the app now works on the old database for all but the last seconds. Before, the database changed first and the app caught up two to five minutes later, and in that time a save could fail (a fridge reading, for example).
- The office and the till apps change over in one go, at the end. An update that can't be built, or whose database change fails, leaves them as they were.
- Two updates close together go live one after the other. The second waits for the first.
