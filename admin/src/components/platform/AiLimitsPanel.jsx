// src/components/platform/AiLimitsPanel.jsx
//
// Platform page, "AI usage" tab (migration 148): the Anthropic API key
// (AiKeyCard, migration 149), then each group's chat use this month against
// its monthly limit, AI app calls, and the limit itself (the platform pays
// for chats, so only a platform admin sets it). Use and limit are units:
// tokens weighted by price (migration 174, usageUnits() in ai/context.js).
// GET/PATCH /api/ai/platform/tenants. Under each group, its image maker keys
// (ImageKeysCard, migration 336), opened from the row.
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, ChevronDown } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { Btn, ErrorNote, Field, Section, inputCls } from '@/components/kit'
import AiKeyCard from './AiKeyCard'
import ImageKeysCard from './ImageKeysCard'
import { Spinner } from './parts'
import { limitOf, monthWords, usageLine, usedPct } from './platformWords'
import { IMAGE_MAKERS, IMAGE_MAKER_KEYS } from '@shared/imageMakers.js'

export default function AiLimitsPanel() {
  const api = useApi()
  const { data, isLoading, error } = useQuery({ queryKey: ['ai-platform'], queryFn: () => api.get('/ai/platform/tenants') })
  return (
    <div className="space-y-4">
      <AiKeyCard />
      <Section title={'Each group\'s use' + (data ? ' in ' + monthWords(data.month) : '')} hint="The platform pays for the chats, so each group has a limit for the month. Pepper stops when it is reached." bodyClass="px-4 py-0 space-y-0 divide-y">
        {isLoading && <div className="py-4"><Spinner /></div>}
        {error && <div className="py-4"><ErrorNote error={error} /></div>}
        {data?.tenants.map(t => <GroupRow key={t.id} t={t} />)}
      </Section>
    </div>
  )
}

function GroupRow({ t }) {
  const api = useApi()
  const qc = useQueryClient()
  const [limit, setLimit] = useState(String(t.monthly_token_limit))
  const value = limitOf(limit)
  const dirty = value !== t.monthly_token_limit
  useUnsavedWork(dirty)
  const save = useMutation({
    mutationFn: n => api.patch('/ai/platform/tenants/' + t.id, { monthly_token_limit: n }),
    onSuccess: (r, n) => {
      qc.setQueryData(['ai-platform'], old => (old ? { ...old, tenants: old.tenants.map(x => (x.id === t.id ? { ...x, monthly_token_limit: n } : x)) } : old))
      qc.invalidateQueries({ queryKey: ['ai-platform'] })
    },
  })
  const [pictures, setPictures] = useState(false)
  const pct = usedPct(t)
  const keys = t.image_keys || []
  const makers = IMAGE_MAKER_KEYS.filter(p => keys.some(k => k.provider === p && k.enabled))
    .map(p => IMAGE_MAKERS[p].short + (keys.find(k => k.provider === p)?.is_default ? ' (first choice)' : ''))
  return (
    <div className="py-4 space-y-3" data-testid="ai-group">
      <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
        <div className="flex-1 min-w-[16rem] space-y-1.5">
          <h3 className="text-base font-bold break-words">{t.name}</h3>
          <div className="h-2.5 rounded-full bg-foreground/10 overflow-hidden" role="img" aria-label={pct + '% of the limit used'}>
            <div className={cn('h-full', pct >= 90 ? 'bg-red-600' : pct >= 70 ? 'bg-amber-500' : 'bg-foreground')} style={{ width: pct + '%' }} />
          </div>
          <p className="text-sm text-muted-foreground">
            {usageLine(t)}
            {t.web_searches > 0 && <span data-testid="ai-platform-searches"> {t.web_searches.toLocaleString('en-GB')} web {t.web_searches === 1 ? 'search' : 'searches'}.</span>}
          </p>
        </div>
        <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); if (dirty && value != null && !save.isPending) save.mutate(value) }}>
          <Field label="Limit for a month, in units">
            <input inputMode="numeric" value={limit} onChange={e => setLimit(e.target.value.replace(/[^\d,\s]/g, ''))} className={cn(inputCls, 'w-44 tabular-nums')} aria-label={'Limit for ' + t.name} />
          </Field>
          <Btn type="submit" kind={dirty && value != null ? 'main' : 'plain'} busy={save.isPending} disabled={!dirty || value == null}>Save the limit</Btn>
        </form>
      </div>
      {value == null && <p className="text-sm text-red-700" role="alert">Type a whole number, a billion at most. 0 stops this group&apos;s chats.</p>}
      {save.isSuccess && !dirty && <p className="text-sm text-emerald-700 font-medium inline-flex items-center gap-1" role="status"><Check className="w-4 h-4" />Saved</p>}
      <ErrorNote error={save.error} />
      {/* kit-ok: the whole row opens the group's picture makers */}
      <button type="button" onClick={() => setPictures(v => !v)} aria-expanded={pictures} data-testid="image-keys-toggle"
        className="w-full flex items-center gap-3 min-h-[48px] py-2 px-3 rounded-lg border bg-background text-sm text-left hover:bg-accent touch-manipulation">
        <span className="font-semibold">Image makers</span>
        <span className="text-muted-foreground flex-1 min-w-0">
          {makers.length ? makers.join(', ') : 'None set up'}
          {t.pictures > 0 && '. ' + t.pictures.toLocaleString('en-GB') + (t.pictures === 1 ? ' picture' : ' pictures') + ' this month'}
        </span>
        <ChevronDown className={cn('w-5 h-5 shrink-0 transition-transform', pictures && 'rotate-180')} />
      </button>
      {pictures && <ImageKeysCard tenantId={t.id} />}
    </div>
  )
}
