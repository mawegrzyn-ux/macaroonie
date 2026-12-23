// src/components/dashboards/TitleRename.jsx
//
// The name of a dashboard's card (HSDashboard.jsx) or an Overview tile
// (Dashboard.jsx) while its layout is being changed. Its own Save; an empty
// name takes the custom one off (title_override = null), so the built-in name
// shows again. Save keeps its place, and "Its usual name" answers nothing just
// after a save: a double tap on Save would take the new name off.

import { useEffect, useRef, useState } from 'react'
import { Btn, Field, inputCls } from '@/components/kit'
import { answersNow } from '@/components/kit/rules'

export function TitleRename({ title, defaultTitle, isCustom, maxLength = 100, onSave, isSaving }) {
  const [value, setValue] = useState(title ?? '')
  useEffect(() => setValue(title ?? ''), [title])
  const trimmed = value.trim()
  const changed = trimmed !== (title ?? '').trim()
  const savedAt = useRef(0)
  const save = () => {
    if (!changed) return
    savedAt.current = Date.now()
    onSave(trimmed && trimmed !== defaultTitle ? trimmed : null)
  }
  const usual = () => { if (answersNow(savedAt.current, Date.now())) onSave(null) }
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Name" className="flex-1 min-w-[min(100%,9rem)]">
          <input value={value} maxLength={maxLength} placeholder={defaultTitle} onChange={e => setValue(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') save() }} className={inputCls} />
        </Field>
        <Btn onClick={save} disabled={!changed} busy={isSaving}>Save</Btn>
      </div>
      {isCustom && <Btn kind="quiet" onClick={usual} disabled={isSaving}>Its usual name</Btn>}
    </div>
  )
}
