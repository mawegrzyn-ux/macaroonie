// src/pages/MenuVariantGroups.jsx
//
// Menus > Dish options (/menus/variant-groups): the tenant's option groups
// (Protein, Size...), made once and given to any dish on any menu. All of it
// is VariantGroupsManager.

import { VariantGroupsManager } from '@/components/menus/VariantGroupsManager'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'

function MenuVariantGroups() {
  const perm = usePermission('menus')
  return <div className="h-full flex flex-col overflow-hidden"><VariantGroupsManager perm={perm} /></div>
}

export default inRole('menus', 'Dish options', MenuVariantGroups)
