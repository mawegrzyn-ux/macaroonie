// src/components/InRole.jsx
//
// A page for people whose role can open it. Reached by its address without
// View on the module, a page used to draw itself empty: a cash-up full of
// £0.00, "Nobody here yet" on Staff. It says it isn't in their role instead,
// and asks the server for nothing. An area switched off for the whole group
// (/me enabled_modules) is nobody's role, not even the owner's: it says that,
// with the way to its switch for an owner, who alone can turn it.
//
//   export default inRole('cash_recon', 'Cash-up', CashRecon)
//
// { owners: true }: an owner gets in whatever the role says (Logins, Roles and
// access), so nobody can shut the page that would put it right.
// { also: ['purchasing_approve'] }: View on one of these opens the page too
// (Supplier orders, which somebody who only approves reaches from their tasks).

import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Lock, PowerOff } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { EmptyPage, PageHeader, btnCls } from '@/components/kit'
import { areaIs } from '@/components/team/accessWords'

function Closed({ title, children }) {
  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title={title} />
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10"><div className="max-w-3xl">{children}</div></div>
    </div>
  )
}

/** The page's area is off for everyone: named as Areas on or off names it. */
function AreaOff({ module, title, isOwner }) {
  const api = useApi()
  const { data: groups, isLoading } = useQuery({ queryKey: ['access-module-groups'], queryFn: () => api.get('/access/module-groups') })
  if (isLoading) return <Closed title={title} />
  const area = groups?.find(g => g.moduleKeys.includes(module))?.label ?? title
  return (
    <Closed title={title}>
      <EmptyPage icon={PowerOff} title={areaIs(area) + ' switched off for everyone'} testid="area-off"
        text={isOwner ? 'Nothing in it is deleted. Switch it on again and it is all there.' : 'Ask an owner if you need this page.'}>
        {isOwner && <Link to="/access?tab=areas" className={btnCls('main')}>Areas on or off</Link>}
      </EmptyPage>
    </Closed>
  )
}

export function inRole(module, title, Page, { owners = false, also = [] } = {}) {
  return function InRole(props) {
    const api = useApi()
    const perm = usePermission(module)
    const others = also.map(m => usePermission(m))   // the same modules at every draw
    const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 60_000 })
    if (!perm.loaded) return null
    if (perm.canView || others.some(p => p.canView) || (owners && perm.isOwner)) return <Page {...props} />
    if (me?.enabled_modules && !me.enabled_modules.includes(module)) return <AreaOff module={module} title={title} isOwner={perm.isOwner} />
    return (
      <Closed title={title}>
        <EmptyPage icon={Lock} title="This page isn't in your role" text="Ask an owner or admin if you need it." testid="not-in-role" />
      </Closed>
    )
  }
}
