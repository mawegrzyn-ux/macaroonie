// src/components/dashboards/RoleVisibilityModal.jsx
//
// "Who can see it": a tick per role, ticked = sees it. Saves the roles left
// unticked as hidden_role_ids (Overview tiles, dashboards). Roles come from
// GET /api/access/roles; a role made later sees it until someone unticks it.
// Who sees it in words: dashboardWords.js seenByWords().

import { useState } from 'react'
import { Btn, Check, ErrorNote, Modal } from '@/components/kit'

export function RoleVisibilityModal({ title, note, hiddenRoleIds, roles, onClose, onSave, isSaving, error }) {
  const [hidden, setHidden] = useState(hiddenRoleIds ?? [])
  const toggle = id => setHidden(ids => (ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]))
  const dirty = [...hidden].sort().join() !== [...(hiddenRoleIds ?? [])].sort().join()
  return (
    <Modal title={title} onClose={onClose} dirty={dirty} testid="role-visibility"
      footer={<>
        <Btn kind="main" busy={isSaving} disabled={!dirty} onClick={() => onSave(hidden)} data-testid="role-visibility-save">Save</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>}>
      <p className="text-sm">Untick a role to hide it from the people in it. A role you make later sees it.</p>
      <div>{roles.map(r => <Check key={r.id} checked={!hidden.includes(r.id)} onChange={() => toggle(r.id)} label={r.label} testid="role-visibility-row" />)}</div>
      {note && <p className="text-sm text-muted-foreground">{note}</p>}
      <ErrorNote error={error} />
    </Modal>
  )
}
