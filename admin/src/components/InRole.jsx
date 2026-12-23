// src/components/InRole.jsx
//
// A page for people whose role can open it. Reached by its address without
// View on the module, a page used to draw itself empty: a cash-up full of
// £0.00, "Nobody here yet" on Staff. It says it isn't in their role instead,
// and asks the server for nothing.
//
//   export default inRole('cash_recon', 'Cash-up', CashRecon)

import { Lock } from 'lucide-react'
import { usePermission } from '@/hooks/usePermission'
import { EmptyPage, PageHeader } from '@/components/kit'

export function inRole(module, title, Page) {
  return function InRole(props) {
    const perm = usePermission(module)
    if (!perm.loaded) return null
    if (perm.canView) return <Page {...props} />
    return (
      <div className="h-full flex flex-col overflow-hidden">
        <PageHeader title={title} />
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
          <div className="max-w-3xl">
            <EmptyPage icon={Lock} title={title + " isn't in your role"} text="Ask an owner or admin if you need it." testid="not-in-role" />
          </div>
        </div>
      </div>
    )
  }
}
