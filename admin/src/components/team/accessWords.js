// Roles and access in words. Relative imports only: api/test reads this file.
// What a role can do is lib/roleSummary.js; what a switch asks, lib/accessAsks.js.

const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])

/** "Loyalty is", "Menus are", "Staff & rota are". */
export const areaIs = label => label + (/s$| & | and /.test(label) ? ' are' : ' is')

/** The sentence under the page's name: the roles there are, and which areas are off. */
export function accessSentence(roles, groups) {
  const own = roles.filter(r => !r.is_builtin).length
  const off = groups.filter(g => !g.is_enabled).map(g => g.label)
  return (roles.length === 1 ? '1 role' : roles.length + ' roles') + (own ? ', ' + own + ' of your own' : '') + '.'
    + (off.length ? ' ' + (off.length > 3 ? off.length + ' areas are' : off.length === 1 ? areaIs(off[0]) : list(off) + ' are') + ' switched off for everyone.' : '')
}

/** What each level lets someone do, for the line over the list. */
export const LEVEL_WORDS = { none: 'None', view: 'View', use: 'Use', manage: 'Manage' }

/** A new role's short name for files and links, from its name. */
export const keyFrom = name => String(name).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40)

/** A new role's own short name: a number after it when another role has it (one since renamed), or when its name has no letters for one (Thai). */
export function keyFor(name, roles) {
  const from = keyFrom(name) || 'role', taken = new Set(roles.map(r => r.key))
  let key = from
  for (let n = 2; taken.has(key); n++) key = from + '_' + n
  return key
}

/** Two roles can't be told apart by the same name. */
export const nameTaken = (name, roles) => roles.some(r => r.label.trim().toLowerCase() === name.trim().toLowerCase())

/** The modules under the areas they are switched by, in the areas' order; the rest (always on) last. */
export function byArea(modules, groups) {
  const left = new Set(modules.map(m => m.key))
  const out = groups.map(g => ({
    key: g.key, label: g.label, off: !g.is_enabled,
    modules: g.moduleKeys.map(k => modules.find(m => m.key === k)).filter(m => m && left.delete(m.key)),
  }))
  const rest = modules.filter(m => left.has(m.key))
  return [...out, { key: 'always', label: 'Always there', off: false, modules: rest }].filter(g => g.modules.length)
}
