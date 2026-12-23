// src/pages/MenuDietaryTags.jsx
//
// Menus > Allergen and diet tags (/menus/dietary-tags): the tenant's
// allergens, diet tags and the allergy notice under its menus. Dishes get
// them in the menu editor and Allergens by dish. All of it is
// DietaryTagsManager.

import { DietaryTagsManager } from '@/components/menus/DietaryTagsManager'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'

function MenuDietaryTags() {
  const perm = usePermission('menus')
  return <DietaryTagsManager perm={perm} />
}

export default inRole('menus', 'Allergen and diet tags', MenuDietaryTags)
