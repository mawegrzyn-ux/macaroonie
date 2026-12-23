// The rail's rules, with no React in them (Rail.jsx draws it;
// api/test/shell-rail.test.mjs): which of the menu's sections get a key,
// which one the person is in, and a section's icon.

/** A key and the space under it, and what the rail keeps for the mark, More and the person. */
export const KEY_PX = 66
const KEPT_PX = 74 + KEY_PX * 2
export const KEYS_MAX = 8

/** How many sections have a key on a rail this tall: up to eight, never fewer than two. */
export function keysThatFit(height, sections) {
  const room = Math.max(2, Math.min(KEYS_MAX, Math.floor((height - KEPT_PX) / KEY_PX)))
  return Math.min(room, sections)
}

const linksOf = node => {
  const own = node.route ? [node] : []
  return own.concat((node.children || []).flatMap(linksOf))
}

/** A section's rows in its panel: its pages, a section inside it opened out into its own. A page's sub-pages stay under it. */
export const rowsOf = node => (node.route ? [node] : (node.children || []).flatMap(rowsOf))

/** A menu's top level for the rail: sections with a page in them, and links that stand alone. */
export function railSections(tree) {
  return (tree || [])
    .map(n => ({ node: n, id: n.id || n.route || n.label, label: n.label, links: linksOf(n) }))
    .filter(s => s.links.length)
}

const under = (path, route) => path === route || (route !== '/' && path.startsWith(route + '/'))

/** The page the person is on, by the menu: the link with the longest address the path is at or under. */
export function linkAt(sections, path) {
  let best = null
  for (const s of sections) {
    for (const l of s.links) {
      if (under(path, l.route) && (!best || l.route.length > best.link.route.length)) best = { section: s, link: l }
    }
  }
  return best
}

/**
 * A section's icon: the group's own pick, the standard menu's by its name
 * (`standard`: shared/nav/sections.js), else its first page's.
 */
export const sectionIcon = (s, standard) => s.node.icon || standard.find(x => x.label === String(s.label || '').trim())?.icon || s.links[0]?.icon || 'Circle'

/** Two letters for a group with no logo: "Thai House" is TH, "Nando" is Na. */
export function initials(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean)
  if (!words.length) return 'M'
  return words.length > 1 ? (words[0][0] + words[1][0]).toUpperCase() : words[0].slice(0, 2)
}
