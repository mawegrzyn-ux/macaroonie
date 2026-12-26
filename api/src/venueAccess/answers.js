// src/venueAccess/answers.js: the words index.js reads.

const each = (routes, answer) => Object.fromEntries(routes.map(r => [r, answer]))

export const open = (...routes) => each(routes, { is: 'open' })
export const group = (...routes) => each(routes, { is: 'group' })
export const later = (...routes) => each(routes, { is: 'later' })
export const except = (fields, ...routes) => each(routes, { is: 'open', except: fields })
