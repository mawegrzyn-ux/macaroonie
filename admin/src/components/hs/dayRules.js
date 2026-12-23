// Which day a Health and safety page is on. No React: api/test reads this file.

/** The day shown: the one the person picked, else the venue's today as it was when they came to it. */
export const dayShown = ({ picked, opened, today }) => picked ?? opened ?? today

/** Midnight has passed since: the page stays where the work is, and says so. */
export const newDayBegan = ({ picked, opened, today }) => !picked && !!opened && opened < today
