// src/services/navTree.js — a person's own main menu.
//
// The menu (nav_items) as one person sees it: links whose module they can't
// open, or that are hidden from their role, are left out, and sections left
// empty go with them. /api/me sends it to the admin (nav_tree), and the pins
// (routes/pins.js) and Pepper's open_page check against it, so nothing offers a
// page the person can't open.
//
//   navItemVisible(item, permissions, roleId, isPlatformAdmin)
//   buildNavTree(items)                        flat nav_items rows -> tree
//   pruneNavTree(nodes, permissions, roleId, isPlatformAdmin)
//   navTreeFor(req)                            the caller's pruned tree
//   navTreeForRole(tenantId, role)             the tree a member of one of the
//                                              group's roles sees (GET /api/access/
//                                              roles/:roleId/pages)
//   navLinksOf(tree)                           its links, flat, with where they sit
//                                              and what each page is for
//   strandedLinksFor(req)                      the links the caller may open that the menu
//                                              can't show, a page above them being hidden

import { withTenant } from '../config/db.js'
import { groupWordFor } from './menuReleases.js'
import { renameMenusLinks } from '../../../shared/catalogue.js'
import { MODULE_KEYS, resolvePermission } from '../config/modules.js'
import { permissionLevels } from '../middleware/auth.js'
import { effectiveRoleId } from './roles.js'
import { navDescription, placeText } from '../../../shared/navSearch.js'

// A link item is visible when its module (if any) isn't 'none' for this
// user AND their effective role isn't in hidden_role_ids. A section is
// pure grouping — always "passes" its own check — but is pruned if it
// ends up with no visible children. Platform admins bypass both checks
// (same as they bypass module permissions generally). A hidden link's
// children are unreachable and dropped too, not hoisted up.
export function navItemVisible(item, permissions, effectiveRoleId, isPlatformAdmin) {
  if (isPlatformAdmin) return true
  if (item.module && (permissions[item.module] ?? 'manage') === 'none') return false
  if (effectiveRoleId && item.hidden_role_ids?.includes(effectiveRoleId)) return false
  return true
}

export function buildNavTree(items, parentId = null) {
  return items
    .filter(i => i.parent_id === parentId)
    .sort((a, b) => a.sort_order - b.sort_order)
    .map(i => ({ ...i, children: buildNavTree(items, i.id) }))
}

export function pruneNavTree(nodes, permissions, effectiveRoleId, isPlatformAdmin) {
  const out = []
  for (const n of nodes) {
    const children = pruneNavTree(n.children, permissions, effectiveRoleId, isPlatformAdmin)
    if (n.kind === 'section') {
      if (children.length) out.push({ ...n, children })
      continue
    }
    if (navItemVisible(n, permissions, effectiveRoleId, isPlatformAdmin)) out.push({ ...n, children })
  }
  return out
}

// The group's menu as stored: its links, the modules switched off and the
// word for menus (renameMenusLinks()).
async function loadMenu(tenantId) {
  return withTenant(tenantId, async tx => ({
    words: await groupWordFor(tx, tenantId),
    items: await tx`SELECT * FROM nav_items WHERE tenant_id = ${tenantId} AND is_active = true`,
    off: new Set((await tx`
      SELECT module_key FROM tenant_modules WHERE tenant_id = ${tenantId} AND NOT is_enabled
    `).map(r => r.module_key)),
  }))
}

// The stored menu pruned for one set of levels and role: a module switched
// off for the group is 'none' whatever the role says.
function menuFor({ items, off, words }, levels, roleId, isPlatformAdmin) {
  const permissions = {}
  for (const k of MODULE_KEYS) permissions[k] = off.has(k) ? 'none' : levels[k]
  return renameMenusLinks(pruneNavTree(buildNavTree(items), permissions, roleId, isPlatformAdmin), words.word)
}

/**
 * The caller's menu, pruned exactly as /api/me prunes it: a module switched
 * off for the group is 'none', else the caller's role decides; platform
 * admins see every link (navItemVisible()).
 */
export async function navTreeFor(req) {
  if (!req.tenantId) return []
  const isPlatformAdmin = !!req.isPlatformAdmin
  const menu = await loadMenu(req.tenantId)
  const levels = isPlatformAdmin
    ? Object.fromEntries(MODULE_KEYS.map(k => [k, 'manage']))
    : await permissionLevels(req, MODULE_KEYS)
  const roleId = isPlatformAdmin ? null : await effectiveRoleId(req)
  return menuFor(menu, levels, roleId, isPlatformAdmin)
}

/**
 * The links the caller may open that their menu leaves out only because a page
 * they sit under is hidden from them (Inventory under Purchasing, for someone
 * who manages Supplier orders setup and has no Purchasing view): navLinksOf()'s
 * shape. The menu itself is left as it is; Home's set-up gaps point there.
 */
export async function strandedLinksFor(req) {
  if (!req.tenantId || req.isPlatformAdmin) return []
  const [{ items, off }, levels, roleId] = await Promise.all([loadMenu(req.tenantId), permissionLevels(req, MODULE_KEYS), effectiveRoleId(req)])
  const permissions = Object.fromEntries(MODULE_KEYS.map(k => [k, off.has(k) ? 'none' : levels[k]]))
  const out = []
  const walk = (nodes, hiddenAbove) => {
    for (const n of nodes) {
      const seen = n.kind === 'section' || navItemVisible(n, permissions, roleId, false)
      if (hiddenAbove && seen && n.kind !== 'section') out.push(...navLinksOf([{ ...n, children: [] }]))
      walk(n.children, hiddenAbove || !seen)
    }
  }
  walk(buildNavTree(items), false)
  return out
}

/**
 * The menu a member of one of the group's roles sees, pruned the same way:
 * the role's own levels (resolvePermission(), a built-in role's defaults
 * where it has no entry, as GET /api/access/roles shows them) and its
 * hidden_role_ids. role: a tenant_roles row ({ id, key, is_builtin,
 * permissions }) the caller has already checked is the group's.
 */
export async function navTreeForRole(tenantId, role) {
  if (!tenantId || !role?.id) return []
  const menu = await loadMenu(tenantId)
  const levels = Object.fromEntries(MODULE_KEYS.map(k => [k, resolvePermission(k, role.permissions, role.is_builtin ? role.key : null)]))
  return menuFor(menu, levels, role.id, false)
}

/**
 * The tree's links, flat, in menu order: { label, route, icon, path,
 * description } (the entry's own description, else its page's standard one).
 */
export function navLinksOf(tree) {
  const out = []
  const walk = (list, path) => {
    for (const n of list || []) {
      if (n.kind !== 'section' && n.route) {
        out.push({ label: n.label || '', route: n.route, icon: n.icon || null, path: placeText(path), description: navDescription(n) })
      }
      if (n.children?.length) walk(n.children, [...path, n.label || ''])
    }
  }
  walk(tree, [])
  return out
}
