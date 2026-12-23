// src/pages/Settings.jsx
//
// Settings (/settings, ?tab=): the group's settings that have no page of
// their own, the person's own (notices, PIN), and this device's. Each part is
// a file of its own, loaded when it is opened (the main bundle stays under
// the precache limit). The group's parts need View on Settings; the person's
// and the device's are everyone's.

import { lazy, Suspense } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { PageHeader, Tabs, ViewOnly } from '@/components/kit'
import { usePermission } from '@/hooks/usePermission'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'

const named = (load, name) => lazy(() => load().then(m => ({ default: m[name] })))
const BusinessDetails = lazy(() => import('@/components/settings/BusinessDetails'))
const OfficeLook = lazy(() => import('@/components/settings/OfficeLook'))
const TimelineLook = lazy(() => import('@/components/settings/TimelineLook'))
const NoticeSettings = lazy(() => import('@/components/notices/NoticeSettings'))
const CustomFieldSettings = named(() => import('@/components/forms/CustomFields'), 'CustomFieldSettings')
const RuleSettings = named(() => import('@/components/ai/RuleSettings'), 'RuleSettings')
const SharedDeviceSettings = named(() => import('@/components/SharedDevice'), 'SharedDeviceSettings')
const OfficePinSettings = named(() => import('@/components/SharedDevice'), 'OfficePinSettings')

const PARTS = [
  { key: 'business', label: 'Your business', says: 'The company behind your brand, for the wording guests agree to and your Privacy page.', group: true, draw: () => <BusinessDetails /> },
  { key: 'look', label: 'Look', says: 'The office\'s colour, for everyone.', group: true, draw: () => <OfficeLook /> },
  { key: 'fields', label: 'Your own fields', says: 'Things you want to note that aren\'t here yet, on customers, staff, suppliers and inventory items. Reports and Pepper know them too.', group: true, draw: () => <CustomFieldSettings /> },
  { key: 'rules', label: 'Rules', says: 'When this happens, do that: written in a sentence.', group: true, module: 'ai_assistant', draw: () => <RuleSettings /> },
  { key: 'devices', label: 'Shared devices', says: 'A tablet or phone several people use, where each says who they are with a PIN.', draw: () => <><SharedDeviceSettings /><OfficePinSettings /></> },
  { key: 'notices', label: 'My notices', says: 'What reaches your own phone or computer when a task is due or late.', draw: () => <NoticeSettings /> },
  { key: 'device', label: 'This device', says: 'How the Timeline looks and opens here.', draw: () => <TimelineLook /> },
]

export default function Settings() {
  const perm = usePermission('settings')
  const [params, setParams] = useSearchParams()
  const leave = useLeaveQuestion()
  const pepper = usePermission('ai_assistant')
  const parts = PARTS.filter(p => (!p.group || perm.canView) && (!p.module || pepper.canView))
  const part = parts.find(p => p.key === params.get('tab')) ?? parts[0]
  if (!perm.loaded) return null
  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Settings" says={part.says}>{part.group && <ViewOnly perm={perm} />}</PageHeader>
      <div className="px-4 sm:px-6 pb-3 shrink-0">
        <Tabs value={part.key} tabs={parts} onChange={k => { if (k !== part.key) leave(() => setParams({ tab: k }, { replace: true })) }} />
      </div>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-3xl space-y-6" key={part.key}>
          <Suspense fallback={<Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />}>{part.draw()}</Suspense>
        </div>
      </div>
    </div>
  )
}
