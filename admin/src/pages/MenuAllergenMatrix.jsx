// src/pages/MenuAllergenMatrix.jsx
//
// Menus > Allergen matrix (/menus/allergens): every dish of a menu against
// every dietary / allergen tag, toggled cell by cell. The grid itself is
// AllergenMatrixEditor (components/menus/AllergenMatrix.jsx), shared code
// with the dashboard Allergen lookup.

import { AllergenMatrixEditor } from '@/components/menus/AllergenMatrix'
import { PageHeader, ViewOnly } from '@/components/kit'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'

function MenuAllergenMatrix() {
  const perm = usePermission('menus')
  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader title="Allergens by dish"
        says={perm.canManage ? 'Tap a box: contains, may contain, can be made without it, no. Then Save.' : 'Which dishes have each allergen and diet tag.'}><ViewOnly perm={perm} /></PageHeader>
      <div className="flex-1 min-h-0 px-4 sm:px-6 pb-4">
        <AllergenMatrixEditor canEdit={perm.canManage} />
      </div>
    </div>
  )
}

export default inRole('menus', 'Allergens by dish', MenuAllergenMatrix)
