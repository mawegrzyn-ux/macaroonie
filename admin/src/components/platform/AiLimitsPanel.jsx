// src/components/platform/AiLimitsPanel.jsx
//
// Platform page, "AI usage" tab (migration 148): the Anthropic API key
// (AiKeyCard, migration 149), then each tenant's chat use this month against
// its monthly limit, AI app calls, and the limit itself (the platform pays
// for chats, so only a platform admin sets it). Use and limit are units:
// tokens weighted by price (migration 174, usageUnits() in ai/context.js).
// GET/PATCH /api/ai/platform/tenants. Under each group, its image maker keys
// (ImageKeysCard, migration 336), opened from the row.
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, ChevronDown } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import AiKeyCard from './AiKeyCard'
import ImageKeysCard from './ImageKeysCard'
import { IMAGE_MAKERS, IMAGE_MAKER_KEYS } from '@shared/imageMakers.js'

export default function AiLimitsPanel() {
  const api = useApi()
  const { data, isLoading } = useQuery({ queryKey: ['ai-platform'], queryFn: () => api.get('/ai/platform/tenants') })
  if (isLoading) return <Loader2 className="w-5 h-5 animate-spin text-muted-foreground mx-auto" />
  const tenants = data?.tenants ?? []
  return (
    <div className="space-y-4">
      <AiKeyCard />
      <section className="rounded-lg border bg-background overflow-hidden">
        <div className="px-5 py-3 section-head font-semibold text-sm">AI usage, {data?.month?.slice(0, 7)}</div>
        <ul className="divide-y">
          {tenants.map(t => <TenantRow key={t.id} t={t} />)}
        </ul>
      </section>
    </div>
  )
}

function TenantRow({ t }) {
  const api = useApi()
  const qc  = useQueryClient()
  const [limit, setLimit] = useState(String(t.monthly_token_limit))
  const value = Number(limit)
  const valid = limit.trim() !== '' && Number.isInteger(value) && value >= 0
  const dirty = valid && value !== t.monthly_token_limit
  const save = useMutation({
    mutationFn: () => api.patch('/ai/platform/tenants/' + t.id, { monthly_token_limit: value }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['ai-platform'] }),
  })
  const [pictures, setPictures] = useState(false)
  const pct = t.monthly_token_limit ? Math.min(100, Math.round((t.chat_units / t.monthly_token_limit) * 100)) : 100
  const keys = t.image_keys || []
  const makers = IMAGE_MAKER_KEYS.filter(p => keys.some(k => k.provider === p && k.enabled))
    .map(p => IMAGE_MAKERS[p].short + (keys.find(k => k.provider === p)?.is_default ? ' (first choice)' : ''))
  return (
    <li className="px-5 py-3 flex flex-wrap items-center gap-3">
      <div className="flex-1 min-w-[200px]">
        <div className="text-sm font-medium">{t.name}</div>
        <div className="h-2 rounded-full bg-muted overflow-hidden my-1">
          <div className={cn('h-full', pct >= 90 ? 'bg-destructive' : pct >= 70 ? 'bg-amber-500' : 'bg-primary')} style={{ width: pct + '%' }} />
        </div>
        <div className="text-xs text-muted-foreground">
          {pct}% · {t.chat_units.toLocaleString()} chat units · {t.mcp_calls.toLocaleString()} AI app calls
          {' · '}{[t.staff_enabled && 'staff', t.guest_mcp_enabled && 'guest apps', t.guest_chat_enabled && 'website chat',
            t.staff_enabled && t.web_search && 'web search'].filter(Boolean).join(', ') || 'all off'}
          {t.web_searches > 0 && <span data-testid="ai-platform-searches"> · {t.web_searches.toLocaleString()} web {t.web_searches === 1 ? 'search' : 'searches'}</span>}
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <span className="text-muted-foreground">Monthly limit</span>
        <input type="text" inputMode="numeric" value={limit} onChange={e => setLimit(e.target.value.replace(/[^\d]/g, ''))}
          className="w-32 rounded-md border bg-background px-2 min-h-[44px] text-sm text-right" />
      </label>
      <button type="button" disabled={!dirty || save.isPending} onClick={() => save.mutate()}
        className="min-h-[44px] px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium disabled:opacity-40 touch-manipulation">
        {save.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Save'}
      </button>
      {save.error && <span className="text-xs text-destructive w-full">{save.error.message}</span>}
      <button type="button" onClick={() => setPictures(v => !v)} aria-expanded={pictures} data-testid="image-keys-toggle"
        className="w-full flex items-center gap-2 min-h-[48px] px-3 rounded-md border text-sm text-left hover:bg-accent touch-manipulation">
        <span className="font-medium">Image makers</span>
        <span className="text-muted-foreground flex-1 truncate">
          {makers.length ? makers.join(', ') : 'none set up'}
          {t.pictures > 0 && ' · ' + t.pictures.toLocaleString() + (t.pictures === 1 ? ' picture' : ' pictures') + ' this month'}
        </span>
        <ChevronDown className={cn('w-4 h-4 shrink-0 transition-transform', pictures && 'rotate-180')} />
      </button>
      {pictures && <div className="w-full"><ImageKeysCard tenantId={t.id} /></div>}
    </li>
  )
}
