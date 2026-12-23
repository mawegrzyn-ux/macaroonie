// src/components/dashboards/TitleRename.jsx
//
// The name of a dashboard's card (HSDashboard.jsx) or an Overview tile
// (Dashboard.jsx) while its layout is being changed. Its own Save; an empty
// name takes the custom one off (title_override = null), so the built-in name
// shows again.

import { useEffect, useState } from 'react'
import { Btn, Field, inputCls } from '@/components/kit'

export function TitleRename({ title, defaultTitle, isCustom, maxLength = 100, onSave, isSaving }) {
  const [value, setValue] = useState(title ?? '')
  useEffect(() => setValue(title ?? ''), [title])
  const trimmed = value.trim()
  const changed = trimmed !== (title ?? '').trim()
  const save = () => { if (changed) onSave(trimmed && trimmed !== defaultTitle ? trimmed : null) }
  return (
    <div className="flex items-end gap-2">
      <Field label="Name" className="flex-1 min-w-0">
        <input value={value} maxLength={maxLength} placeholder={defaultTitle} onChange={e => setValue(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') save() }} className={inputCls} />
      </Field>
      {(changed || !isCustom) && <Btn onClick={save} disabled={!changed} busy={isSaving}>Save</Btn>}
      {isCustom && !changed && <Btn kind="quiet" onClick={() => onSave(null)} busy={isSaving}>Its usual name</Btn>}
    </div>
  )
}
