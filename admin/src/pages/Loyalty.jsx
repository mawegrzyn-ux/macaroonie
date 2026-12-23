// src/pages/Loyalty.jsx
//
// Loyalty (/loyalty, migration 211): the group's programme. Tabs in the
// address (?tab=), the everyday ones first:
//   members    find someone and see what they have (?member=<id> opens one)
//   overview   how it is doing, and what needs sorting out
//   rewards    what guests can have (drag = the order they see)
//   stamps     stamp cards
//   programme  Settings: set up once, in five parts; wallet is its last part
// With no tab it opens on Members, or on the Overview without that module.
//
// Modules: loyalty (everything but members), loyalty_members (the members
// list). The rules are shared/loyalty.js; the API is routes/loyalty.js; the
// page's words are components/loyalty/loyaltyWords.js.
//
// A member row is the guest's account (migration 325): someone with an
// account only (made for gift vouchers) isn't in the programme, earns
// nothing and shows as Account only; staff can join them when they agree.

import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { Btn, Chip, ErrorNote, PageHeader, Tabs, ViewOnly } from '@/components/kit'
import { signupWords } from '@shared/loyalty.js'
import { loyaltySentence } from '@/components/loyalty/loyaltyWords'
import { Spinner } from '@/components/loyalty/parts'
import { MembersTab, AddMember } from '@/components/loyalty/Members'
import { MemberPage } from '@/components/loyalty/MemberPage'
import { Overview } from '@/components/loyalty/Overview'
import { RewardsTab } from '@/components/loyalty/Rewards'
import { StampCardsTab } from '@/components/loyalty/StampCards'
import { LoyaltySettings } from '@/components/loyalty/Settings'

const TABS = [
  { key: 'members', label: 'Members' },
  { key: 'overview', label: 'Overview' },
  { key: 'rewards', label: 'Rewards' },
  { key: 'stamps', label: 'Stamp cards' },
  { key: 'programme', label: 'Settings' },
]

function Loyalty() {
  const api = useApi()
  const leave = useLeaveQuestion()
  const [params, setParams] = useSearchParams()
  const perm = usePermission('loyalty')
  const members = usePermission('loyalty_members')
  const tabs = TABS.filter(t => t.key !== 'members' || members.canView)
  const first = tabs[0].key
  // ?tab=wallet is the last part of Settings.
  const [asked, setAsked] = [params.get('tab'), t => setParams(p => { const n = new URLSearchParams(p); n.set('tab', t); return n }, { replace: true })]
  const tab = asked === 'wallet' ? 'programme' : tabs.some(t => t.key === asked) ? asked : first
  const [part, setPart] = useState(asked === 'wallet' ? 'wallet' : 'programme')
  const memberId = tab === 'members' ? params.get('member') : null
  // The Members list's In the programme filter lives in the address, so the
  // Overview can open it on Account only and it holds while a member is open.
  const programmeFilter = ['in', 'account'].includes(params.get('programme')) ? params.get('programme') : ''
  const setProgrammeFilter = v => setParams(p => { const n = new URLSearchParams(p); if (v) n.set('programme', v); else n.delete('programme'); return n })
  // Settings may hold changes not saved: the office's question asks first.
  const setTab = (t, { programme } = {}) => leave(() => {
    setPart(t === 'wallet' ? 'wallet' : 'programme')
    setAdding(null)
    setParams(p => {
      const n = new URLSearchParams(p)
      n.delete('member'); n.delete('programme')
      if (programme) n.set('programme', programme)
      if (t === first) n.delete('tab'); else n.set('tab', t)
      return n
    })
  })
  const showPart = v => { setPart(v); setAsked(v === 'wallet' ? 'wallet' : 'programme') }
  const openMember = id => setParams(p => { const n = new URLSearchParams(p); n.set('tab', 'members'); n.set('member', id); return n })
  const closeMember = () => setParams(p => { const n = new URLSearchParams(p); n.delete('member'); return n })
  const [adding, setAdding] = useState(null)   // 'member' | the reward or stamp card open, or 'new'

  const { data, isLoading, error } = useQuery({ queryKey: ['loyalty', 'programme'], queryFn: () => api.get('/loyalty/programme') })
  const { data: catalog } = useQuery({ queryKey: ['loyalty', 'catalog'], queryFn: () => api.get('/loyalty/catalog'), staleTime: 60_000 })
  const here = tab === 'members' ? members : perm
  // An empty list has its own first step: the page's button waits for something to be there.
  const add = !data || !here.canManage || memberId ? null
    : tab === 'members' && (data.figures.members || data.figures.accounts_only) ? { label: 'Add a member', what: 'member', testid: 'loy-add-member' }
    : tab === 'rewards' && data.rewards.length ? { label: 'Add a reward', what: 'new', testid: 'loy-add-reward' }
    : tab === 'stamps' && data.stamp_cards.length ? { label: 'Add a stamp card', what: 'new', testid: 'loy-add-card' } : null
  const edit = { catalog, data, canManage: perm.canManage, editing: adding === 'member' ? null : adding, onEdit: setAdding }

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Loyalty" says={data ? loyaltySentence(data) : ' '}>
        <ViewOnly perm={here} />
        {data && <Chip tone={data.programme.enabled ? 'done' : 'plain'} testid="loy-status">{data.programme.enabled ? 'Switched on' : 'Switched off'}</Chip>}
        {add && <Btn kind="main" onClick={() => setAdding(add.what)} data-testid={add.testid}><Plus className="w-4 h-4" /> {add.label}</Btn>}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-4xl space-y-4">
          <Tabs value={tab} tabs={tabs} onChange={t => setTab(t)} label="Loyalty" testid="loy-tabs" />
          <ErrorNote error={error} />
          {isLoading && <Spinner />}
          {data && tab === 'members' && (
            <>
              {/* Kept while a member is open, so the search and the filters are still there on the way back. */}
              <div hidden={!!memberId}>
                <MembersTab perm={members} onOpen={openMember} label={data.programme.settings.points.label} programme={programmeFilter} onProgramme={setProgrammeFilter} onAdd={() => setAdding('member')} />
              </div>
              {memberId && <MemberPage key={memberId} id={memberId} onBack={closeMember} perm={members} data={data} />}
            </>
          )}
          {data && tab === 'overview' && <Overview data={data} onTab={setTab} />}
          {data && tab === 'rewards' && <RewardsTab {...edit} />}
          {data && tab === 'stamps' && <StampCardsTab {...edit} onSettings={() => setTab('programme')} />}
          {data && tab === 'programme' && (
            <LoyaltySettings data={data} catalog={catalog} part={part} onPart={showPart} canManage={perm.canManage} canManageWallets={perm.canManage && perm.isOwnerOrAdmin} />
          )}
        </div>
      </div>
      {adding === 'member' && <AddMember venues={catalog?.venues || []} words={signupWords(data?.programme?.settings, data?.names).terms_text} onClose={() => setAdding(null)} onAdded={m => { setAdding(null); openMember(m.id) }} />}
    </div>
  )
}

export default inRole('loyalty', 'Loyalty', Loyalty)
