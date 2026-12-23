// The venue to work at: the one chosen, while it is still one of the
// group's; else the first. '' while there are none.
export const chosenVenue = (venues, id) => (venues.some(v => v.id === id) ? id : (venues[0]?.id ?? ''))
