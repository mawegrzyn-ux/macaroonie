// src/components/platform/ImageKeysCard.jsx
//
// Platform page, AI usage tab, under a group's row (migration 336): the
// group's own key for each image maker Pepper may use to make pictures
// (ChatGPT, Gemini, Grok: shared/imageMakers.js), a row each, opened in a
// window to change. The group pays the maker for its pictures. A key is
// checked with the maker before it is saved and is never sent back: only its
// last four characters.
// GET/PUT/DELETE /api/ai/images/platform/:tenantId[/:provider], POST .../test.
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Ask, Btn, Check, Chip, ErrorNote, Field, Modal, inputCls } from '@/components/kit'
import { IMAGE_MAKERS } from '@shared/imageMakers.js'
import { checkNotice, failed, Notice, Spinner } from './parts'
import { makerLine } from './platformWords'

export default function ImageKeysCard({ tenantId }) {
  const api = useApi()
  const [open, setOpen] = useState(null)   // the maker being changed
  const { data, isLoading, error } = useQuery({ queryKey: ['ai-image-keys', tenantId], queryFn: () => api.get('/ai/images/platform/' + tenantId) })
  if (isLoading) return <Spinner />
  if (error) return <ErrorNote error={error} />
  const maker = data.makers.find(m => m.provider === open)
  return (
    <div className="space-y-3" data-testid="image-keys">
      <p className="text-sm text-muted-foreground">
        Pepper makes pictures for {data.tenant.name} with these and puts them in its Media library. The group pays the maker for each one, on its own account.
        {' '}{data.month.made} {data.month.made === 1 ? 'picture' : 'pictures'} made this month{data.month.failed ? ', ' + data.month.failed + ' failed' : ''}.
      </p>
      <div className="rounded-xl border bg-background divide-y">
        {data.makers.map(m => (
          <div key={m.provider} className="flex flex-wrap items-center gap-3 px-4 py-3" data-testid={'image-key-' + m.provider}>
            <div className="flex-1 min-w-[14rem]">
              <p className="text-base font-semibold flex flex-wrap items-center gap-2">{m.label} {m.has_key && <Chip tone={m.enabled ? 'done' : 'plain'}>{m.enabled ? 'On' : 'Off'}</Chip>}</p>
              <p className="text-sm text-muted-foreground break-words" data-testid="image-key-state">{makerLine(m)}</p>
            </div>
            <Btn onClick={() => setOpen(m.provider)} aria-label={(m.has_key ? 'Change ' : 'Add a key for ') + m.label}>{m.has_key ? 'Change' : 'Add a key'}</Btn>
          </div>
        ))}
      </div>
      {maker && <MakerWindow key={maker.provider} tenantId={tenantId} maker={maker} group={data.tenant.name} onClose={() => setOpen(null)} />}
    </div>
  )
}

function MakerWindow({ tenantId, maker, group, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const [key, setKey] = useState('')
  const [model, setModel] = useState(maker.model || '')
  const [enabled, setEnabled] = useState(maker.has_key ? maker.enabled : true)
  const [isDefault, setDefault] = useState(maker.is_default)
  const [notice, setNotice] = useState(null)
  const [asking, setAsking] = useState(false)
  const base = '/ai/images/platform/' + tenantId + '/' + maker.provider
  const onError = err => setNotice(failed(err))
  const fresh = view => {
    qc.setQueryData(['ai-image-keys', tenantId], view)
    qc.invalidateQueries({ queryKey: ['ai-platform'] })
  }
  const modelChanged = (model.trim() || null) !== (maker.model || null)
  const dirty = !!key.trim() || (maker.has_key && (modelChanged || enabled !== maker.enabled || isDefault !== maker.is_default))
  const touched = fn => v => { fn(v); setNotice(null) }

  const save = useMutation({
    mutationFn: ({ typed }) => {
      const body = {}
      if (typed) body.api_key = typed
      if (modelChanged) body.model = model.trim() || null
      if (!maker.has_key || enabled !== maker.enabled) body.enabled = enabled
      // A new key leaves first choice to the server (the group's first key
      // becomes it) unless the box is ticked.
      if (maker.has_key ? isDefault !== maker.is_default : isDefault) body.is_default = isDefault
      return api.put(base, body)
    },
    onSuccess: (res, { typed, model: sent }) => {
      const now = res.makers.find(x => x.provider === maker.provider)
      setKey(k => (k.trim() === typed ? '' : k))
      setModel(m => (m === sent ? now?.model || '' : m))
      fresh(res)
      // The first key of a group becomes its first choice on the server: follow it, or the box counts as changed.
      setDefault(!!now?.is_default)
      setNotice(res.warning ? { tone: 'due', text: res.warning } : { tone: 'done', text: typed ? 'Key checked with ' + maker.short + ' and saved.' : 'Saved.' })
    },
    onError,
  })
  const check = useMutation({ mutationFn: () => api.post(base + '/test', {}), onSuccess: res => setNotice(checkNotice(res)), onError })
  const remove = useMutation({
    mutationFn: () => api.delete(base),
    onSuccess: res => { fresh(res); onClose() },
  })
  const id = 'ik-' + tenantId + '-' + maker.provider
  const ready = dirty && (maker.has_key || !!key.trim())
  return (
    <Modal title={maker.label} onClose={onClose} dirty={dirty}
      footer={<>
        <Btn kind="main" type="submit" form={id} busy={save.isPending} disabled={!ready}>{key.trim() ? 'Check and save' : 'Save'}</Btn>
        <Btn onClick={onClose}>{notice?.tone === 'done' && !dirty ? 'Done' : 'Cancel'}</Btn>
      </>}>
      <form id={id} className="space-y-4" autoComplete="off" onSubmit={e => { e.preventDefault(); if (ready && !save.isPending) { setNotice(null); save.mutate({ typed: key.trim(), model }) } }}>
        <p className="text-sm" data-testid="image-key-window-state">{maker.has_key ? makerLine(maker) : 'No key yet, so Pepper can\'t use ' + maker.short + ' for ' + group + '.'}</p>
        <Field label={maker.has_key ? 'Replace the key' : 'The group\'s key'} hint={(IMAGE_MAKERS[maker.provider]?.keyFrom || '') + ' It is checked before it is saved, and never shown again.'}>
          <input type="password" autoComplete="new-password" spellCheck={false} value={key} onChange={e => touched(setKey)(e.target.value)}
            placeholder={maker.has_key ? 'Leave empty to keep it' : 'Paste the key'} className={cn(inputCls, 'font-mono')} />
        </Field>
        <Field label="Model" hint={'Empty uses ' + maker.default_model + '.'}>
          <input list={id + '-models'} value={model} onChange={e => touched(setModel)(e.target.value)} placeholder={maker.default_model} spellCheck={false} className={cn(inputCls, 'font-mono')} />
        </Field>
        <datalist id={id + '-models'}>{maker.models.map(m => <option key={m} value={m} />)}</datalist>
        <Check checked={enabled} onChange={touched(setEnabled)} label="Switched on" hint="Off keeps the key, and Pepper doesn't use it." />
        <Check checked={isDefault} onChange={touched(setDefault)} label="Pepper's first choice" hint="Used when nobody asks for another maker." />
        <Notice notice={notice} />
      </form>
      {maker.has_key && (asking ? (
        <Ask title={'Remove the ' + maker.short + ' key?'} text={'Pepper stops using ' + maker.short + ' for ' + group + '. Pictures already made stay in its Media library.'} yes="Yes, remove it" no="Keep it"
          busy={remove.isPending} error={remove.error} onYes={() => remove.mutate()} onNo={() => { remove.reset(); setAsking(false) }} testid="image-key-remove-confirm" />
      ) : (
        <div className="flex flex-wrap gap-2 border-t pt-4">
          <Btn busy={check.isPending} onClick={() => { setNotice(null); check.mutate() }}>Check the key now</Btn>
          <Btn onClick={() => setAsking(true)}>Remove the key</Btn>
        </div>
      ))}
    </Modal>
  )
}
