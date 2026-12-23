// Which of a page's changes was tried last: its error is the one to show. An
// older one's error outlives it (a mutation keeps its error until it is tried
// again), and "Not moved" beside something saved since is wrong.

/** The mutation with the latest submittedAt; the first of them when none was tried. */
export const lastTried = (...mutations) => mutations.reduce((a, b) => ((b.submittedAt || 0) > (a.submittedAt || 0) ? b : a))
