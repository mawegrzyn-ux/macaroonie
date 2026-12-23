// The frame of a Store tech page (/pos/<key>, pages/PosSetup.jsx): its name, a
// sentence that says how it stands, its tools, then the page. Each part draws
// its own, so its sentence and its tools can go by what it knows.
//
//   <TechPage says="2 tills. 1 hasn't been seen since Monday." tools={<Btn kind="main">…</Btn>}>
//
// People with View see everything with its controls off; `readOnly` is for a
// page that only shows (no View only mark). `wide` for a board or a designer.

import { createContext, useContext } from 'react'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { PageHeader, ViewOnly } from '@/components/kit'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'

/** The page being drawn: { label, readOnly, wide } (TABS in pages/PosSetup.jsx). */
export const TechTab = createContext({})

export function TechPage({ title, says, tools, wide, readOnly, children }) {
  const tab = useContext(TechTab)
  const perm = usePermission('pos_setup')
  const shows = readOnly ?? tab.readOnly
  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title={title ?? tab.label} says={says}>{!shows && <ViewOnly perm={perm} />}{tools}</PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <ReadOnlyFieldset disabled={!perm.canManage && !shows} className={cn('space-y-6', wide ?? tab.wide ? 'max-w-6xl' : 'max-w-4xl')}>{children}</ReadOnlyFieldset>
      </div>
    </div>
  )
}
