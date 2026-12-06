// src/components/platform/ImageKeysCard.jsx
//
// Platform page, AI usage tab, under a group's row (migration 336): the
// group's own key for each image maker Pepper may use to make pictures
// (ChatGPT, Gemini, Grok: shared/imageMakers.js). The group pays the maker
// for its pictures. A key is checked with the maker before it is saved and
// is never sent back: only its last four characters. Each maker has its own
// Save; Remove asks first.
// GET/PUT/DELETE /api/ai/images/platform/:tenantId[/:provider], POST .../test.
import { useEffect, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { Loader2, CircleAlert, CircleCheck } from 'lucide-react'
import { useApi } from '@/lib/api'
import { IMAGE_MAKERS } from '@shared/imageMakers.js'
import { cn } from '@/lib/utils'

export default function ImageKeysCard({ tenantId }) {
  const api = useApi()
  const { data, isLoading, error } = useQuery({
    queryKey: ['ai-image-keys', tenantId],
    queryFn: () => api.get('/ai/images/platform/' + tenantId),
  })
  if (isLoading) return <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
  if (error) return <p className="text-sm text-destructive">{error.message}</p>
  return (
    <div className="space-y-3" data-testid="image-keys">
      <p className="text-xs text-muted-foreground">
        Pepper makes pictures for {data.tenant.name} with these, into its Media library. The group pays the
        maker for each picture, on its own account. {data.month.made} {data.month.made === 1 ? 'picture' : 'pictures'} made this month
        {data.month.failed ? ', ' + data.month.failed + ' failed' : ''}.
      </p>
      <div className="grid gap-3 lg:grid-cols-3">
        {data.makers.map(m => <MakerForm key={m.provider} tenantId={tenantId} maker={m} />)}
      </div>
    </div>
  )
}

function MakerForm({ tenantId, maker }) {
  const api = useApi()
  const qc  = useQueryClient()
  const [key, setKey]           = useState('')
  const [model, setModel]       = useState(maker.model || '')
  const [enabled, setEnabled]   = useState(maker.has_key ? maker.enabled : true)
  const [isDefault, setDefault] = useState(maker.is_default)
  const [notice, setNotice]     = useState(null)   // { tone: 'ok' | 'warn' | 'error', text }
  const [confirmRemove, setConfirmRemove] = useState(false)
  const base = '/ai/images/platform/' + tenantId + '/' + maker.provider
  // Another maker made first choice clears this one on the server: follow it,
  // or this form would count as changed and send it back on its next Save.
  useEffect(() => { setDefault(maker.is_default) }, [maker.is_default])

  const fresh = view => {
    qc.setQueryData(['ai-image-keys', tenantId], view)
    qc.invalidateQueries({ queryKey: ['ai-platform'] })
    const now = view.makers.find(x => x.provider === maker.provider)
    setModel(now?.model || '')
    setEnabled(now?.has_key ? now.enabled : true)
    setDefault(!!now?.is_default)
  }

  const dirty = !!key.trim() || (maker.has_key && (
    (model.trim() || null) !== (maker.model || null) || enabled !== maker.enabled || isDefault !== maker.is_default))

  const save = useMutation({
    mutationFn: () => {
      const body = {}
      if (key.trim()) body.api_key = key.trim()
      if ((model.trim() || null) !== (maker.model || null)) body.model = model.trim() || null
      if (!maker.has_key || enabled !== maker.enabled) body.enabled = enabled
      // A new key leaves first choice to the server (the group's first key
      // becomes it) unless the box is ticked.
      if (maker.has_key ? isDefault !== maker.is_default : isDefault) body.is_default = isDefault
      return api.put(base, body)
    },
    onSuccess: res => {
      setKey('')
      fresh(res)
      setNotice(res.warning ? { tone: 'warn', text: res.warning }
        : { tone: 'ok', text: key.trim() ? 'Key checked with ' + maker.short + ' and saved.' : 'Saved.' })
    },
    onError: err => setNotice({ tone: 'error', text: err.message }),
  })
  const test = useMutation({
    mutationFn: () => api.post(base + '/test', {}),
    onSuccess: res => setNotice(!res.ok ? { tone: 'error', text: res.message }
      : res.warning ? { tone: 'warn', text: res.warning } : { tone: 'ok', text: 'The key works.' }),
    onError: err => setNotice({ tone: 'error', text: err.message }),
  })
  const remove = useMutation({
    mutationFn: () => api.delete(base),
    onSuccess: res => { setConfirmRemove(false); fresh(res); setNotice({ tone: 'ok', text: 'Key removed.' }) },
    onError: err => setNotice({ tone: 'error', text: err.message }),
  })

  const id = 'ik-' + tenantId + '-' + maker.provider
  return (
    <form className="rounded-md border p-3 space-y-3" autoComplete="off" data-testid={'image-key-' + maker.provider}
      onSubmit={e => { e.preventDefault(); if (dirty && (maker.has_key || key.trim())) { setNotice(null); save.mutate() } }}>
      <div>
        <div className="text-sm font-semibold">{maker.label}</div>
        <div className="text-xs text-muted-foreground" data-testid="image-key-state">
          {maker.has_key
            ? <>Key ending <span className="font-mono">{maker.key_hint}</span>{' · '}{maker.enabled ? 'on' : 'off'}{maker.is_default ? ' · Pepper\'s first choice' : ''}
                {maker.updated_at && <> · saved{maker.updated_by ? ' by ' + maker.updated_by : ''} {format(parseISO(maker.updated_at), 'd MMM yyyy')}</>}</>
            : 'No key'}
        </div>
      </div>
      <label className="block text-sm" htmlFor={id + '-key'}>
        <span className="font-medium">{maker.has_key ? 'Replace the key' : 'The group\'s key'}</span>
        <input id={id + '-key'} type="password" autoComplete="new-password" spellCheck={false}
          value={key} onChange={e => setKey(e.target.value)} placeholder={maker.has_key ? 'Leave empty to keep it' : 'Paste the key'}
          className="mt-1 w-full rounded-md border bg-background px-3 min-h-[48px] text-sm font-mono" />
        {IMAGE_MAKERS[maker.provider]?.keyFrom && <span className="text-xs text-muted-foreground">{IMAGE_MAKERS[maker.provider].keyFrom}</span>}
      </label>
      <label className="block text-sm" htmlFor={id + '-model'}>
        <span className="font-medium">Model</span>
        <input id={id + '-model'} type="text" list={id + '-models'} value={model} onChange={e => setModel(e.target.value)}
          placeholder={maker.default_model} spellCheck={false}
          className="mt-1 w-full rounded-md border bg-background px-3 min-h-[48px] text-sm font-mono" />
        <datalist id={id + '-models'}>{maker.models.map(m => <option key={m} value={m} />)}</datalist>
        <span className="text-xs text-muted-foreground">Empty uses {maker.default_model}.</span>
      </label>
      <div className="flex flex-wrap gap-2">
        <label className="flex items-center gap-2 min-h-[48px] px-3 rounded-md border text-sm touch-manipulation cursor-pointer">
          <input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} className="w-5 h-5" />
          Switched on
        </label>
        <label className="flex items-center gap-2 min-h-[48px] px-3 rounded-md border text-sm touch-manipulation cursor-pointer">
          <input type="checkbox" checked={isDefault} onChange={e => setDefault(e.target.checked)} className="w-5 h-5" />
          Pepper's first choice
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={!dirty || (!maker.has_key && !key.trim()) || save.isPending}
          className="min-h-[48px] px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium disabled:opacity-40 touch-manipulation">
          {save.isPending ? <span className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> {key.trim() ? 'Checking' : 'Saving'}</span>
            : key.trim() ? 'Check and save' : 'Save'}
        </button>
        {maker.has_key && (
          <button type="button" onClick={() => { setNotice(null); test.mutate() }} disabled={test.isPending}
            className="min-h-[48px] px-4 rounded-md border text-sm font-medium hover:bg-accent disabled:opacity-40 touch-manipulation">
            {test.isPending ? <span className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Checking</span> : 'Check the key'}
          </button>
        )}
        {maker.has_key && !confirmRemove && (
          <button type="button" onClick={() => setConfirmRemove(true)}
            className="min-h-[48px] px-4 rounded-md border text-sm font-medium text-destructive hover:bg-destructive/10 touch-manipulation">
            Remove
          </button>
        )}
      </div>
      {confirmRemove && (
        <div className="rounded-md border border-red-300 bg-red-50 px-3 py-2 space-y-2" data-testid="image-key-remove-confirm">
          <p className="text-sm text-red-800">Remove the {maker.short} key? Pepper stops using {maker.short} for this group. Pictures already made stay in its Media library.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => remove.mutate()} disabled={remove.isPending}
              className="min-h-[48px] px-4 rounded-md bg-destructive text-destructive-foreground text-sm font-medium touch-manipulation">
              {remove.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Yes, remove'}
            </button>
            <button type="button" onClick={() => setConfirmRemove(false)}
              className="min-h-[48px] px-4 rounded-md border text-sm touch-manipulation">Keep it</button>
          </div>
        </div>
      )}
      {notice && (
        <div role="status" className={cn('rounded-md border px-3 py-2 text-sm flex items-start gap-2',
          notice.tone === 'ok'    && 'border-green-300 bg-green-50 text-green-800',
          notice.tone === 'warn'  && 'border-amber-300 bg-amber-50 text-amber-800',
          notice.tone === 'error' && 'border-red-300 bg-red-50 text-red-800')}>
          {notice.tone === 'ok' ? <CircleCheck className="w-4 h-4 shrink-0 mt-0.5" /> : <CircleAlert className="w-4 h-4 shrink-0 mt-0.5" />}
          <span>{notice.text}</span>
        </div>
      )}
    </form>
  )
}
