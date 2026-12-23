// The Media page's and the picture window's side parts: one file and what can
// be changed about it, several files at once, a folder's window, and what is
// being added.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Check as Tick, Crop, Film, Loader2, Sparkles, Trash2, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Ask, Btn, ErrorNote, Field, IconBtn, Modal, Note, Pick, SaveRow, inputCls } from '@/components/kit'
import { answersNow } from '@/components/kit/rules'
import { useEdits } from '@/components/website/useEdits'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { addedFor, deleteWords, duplicateWords, fileWords, filesWords, folderDeleteWords, isVideo } from './mediaWords'

const day = at => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

export function Preview({ item, className }) {
  if (isVideo(item)) return <video src={item.url} controls muted playsInline preload="metadata" className={cn('w-full object-contain bg-black', className)} />
  return <img src={item.url} alt={item.alt_text || item.filename} draggable={false} className={cn('w-full object-contain', className)} />
}

const folderOptions = (folders, none = 'No folder') => [{ value: '', label: none }, ...folders.map(f => ({ value: f.id, label: f.name }))]

/**
 * One file: its picture, name, what it shows, folder and what it was added
 * for, saved together; crop, delete. `leaving` is a move that waits for an
 * answer about what isn't saved: { go, stay }.
 */
export function FileDetails({ item, lib, onDirty, onCrop, onDeleted, onSaved, leaving, children }) {
  const api = useApi()
  const { canEdit, folders, scopes } = lib
  const video = isVideo(item)
  const saved = useMemo(() => ({ filename: item.filename, alt_text: item.alt_text || '', category_id: item.category_id || null, scope: item.scope }),
    [item.filename, item.alt_text, item.category_id, item.scope])
  const form = useEdits(saved)
  const { filename, alt_text: alt, category_id: folder, scope } = form.values
  const { dirty } = form
  useEffect(() => { onDirty(dirty); return () => onDirty(false) }, [dirty])   // eslint-disable-line react-hooks/exhaustive-deps
  const [asking, setAsking] = useState(false)

  const save = useMutation({
    mutationFn: edits => {
      const body = { ...edits }
      if ('filename' in body) body.filename = body.filename.trim()
      if ('alt_text' in body) body.alt_text = body.alt_text.trim() || null
      return api.patch('/media/items/' + item.id, body)
    },
    onSuccess: (row, edits) => {
      onSaved({ ...row, category_name: folders.find(f => f.id === row.category_id)?.name || null })
      if (form.kept(edits)) save.reset()   // typed while it was saving: not saved yet
    },
  })
  const remove = useMutation({ mutationFn: () => api.delete('/media/items/' + item.id), onSuccess: () => onDeleted(item) })

  // Pepper writes what it shows from the picture (POST
  // /api/ai/media/items/:id/alt-text): the words go in the box, unsaved, for
  // the person to check and save. (This part is drawn anew for each file, so
  // an answer for another one never lands here.)
  const { data: ai } = useQuery({ queryKey: ['ai-status'], queryFn: () => api.get('/ai/status'), staleTime: 60_000, enabled: canEdit })
  const [written, setWritten] = useState(false)
  const write = useMutation({
    mutationFn: () => api.post('/ai/media/items/' + item.id + '/alt-text', {}),
    onSuccess: res => { form.put('alt_text', res.alt_text || ''); setWritten(true) },
  })
  const writing = write.isPending
  const altChanged = alt.trim() !== (item.alt_text || '')

  const facts = (
    <p className="text-xs text-muted-foreground">{fileWords(item)}{item.created_at && ', added ' + day(item.created_at)}.</p>
  )
  if (!canEdit) {
    return (
      <div className="space-y-3">
        <Preview item={item} className="max-h-60 rounded-lg bg-background" />
        <p className="text-sm font-semibold break-words">{item.filename}</p>
        {!video && item.alt_text && <p className="text-sm">{item.alt_text}</p>}
        <p className="text-sm">{item.category_name ? 'In the folder ' + item.category_name + '.' : 'In no folder.'} Added for: {addedFor(item.scope).toLowerCase()}.</p>
        {facts}
        {children}
      </div>
    )
  }

  const noName = !filename.trim()
  return (
    <div className="space-y-4">
      <Preview item={item} className="max-h-60 rounded-lg bg-background" />
      {facts}
      {children}
      {leaving && (
        <Ask title="Leave without saving?" text={'What you changed about ' + item.filename + ' is lost.'} yes="Leave without saving" no="Keep editing"
          onYes={leaving.go} onNo={leaving.stay} testid="media-leave" />
      )}
      <Field label="Name" error={noName ? 'Give it a name.' : null}>
        <input value={filename} maxLength={255} onChange={e => form.put('filename', e.target.value)} className={inputCls} data-testid="media-name" />
      </Field>
      {!video && (
        <div>
          {/* Read only while Pepper writes: its answer replaces the box, so typing then would be lost. */}
          <Field label="What it shows (alt text)" hint="Read out to people who can't see it, and read by search engines.">
            <textarea value={alt} rows={2} maxLength={300} readOnly={writing} aria-busy={writing} data-testid="media-alt"
              onChange={e => { form.put('alt_text', e.target.value); setWritten(false) }} placeholder="Such as: Pad Thai with prawns"
              className={cn(inputCls, 'h-auto py-2', writing && 'opacity-60')} />
          </Field>
          {ai?.can_chat && (
            <Btn className="mt-2 w-full" busy={writing} onClick={() => write.mutate()} data-testid="media-alt-write">
              {!writing && <Sparkles className="w-4 h-4" />}
              {writing ? ASSISTANT_NAME + ' is looking at it' : written ? 'Write it again with ' + ASSISTANT_NAME : 'Write it with ' + ASSISTANT_NAME + (alt.trim() ? ' instead' : '')}
            </Btn>
          )}
          {written && altChanged && (
            <p data-testid="media-alt-written" className="text-xs text-muted-foreground mt-1">
              {ASSISTANT_NAME} wrote this from the picture. Check it says what matters, change anything, then save it.
            </p>
          )}
          {write.error && <div data-testid="media-alt-error" className="mt-2"><ErrorNote error={write.error} /></div>}
        </div>
      )}
      <Field label="Folder">
        <Pick className="w-full" value={folder || ''} onChange={v => form.put('category_id', v || null)} options={folderOptions(folders)} data-testid="media-folder" />
      </Field>
      <Field label="Added for" hint="Only to find it again: any file can be used anywhere.">
        <Pick className="w-full" value={scope} onChange={v => form.put('scope', v)} options={scopeOptions(scopes, scope)} />
      </Field>
      <SaveRow dirty={dirty} mutation={save} disabled={noName || writing} label="Save" testid="media-save"
        onSave={() => save.mutate(form.edits)} />
      <div className="flex flex-wrap gap-2 pt-1">
        {!video && <Btn onClick={onCrop}><Crop className="w-4 h-4" /> Crop or turn</Btn>}
        {!asking && <Btn kind="quiet" onClick={() => { remove.reset(); setAsking(true) }} data-testid="media-delete"><Trash2 className="w-4 h-4" /> Delete</Btn>}
      </div>
      {asking && (
        <Ask title={'Delete ' + item.filename + '?'} text={deleteWords(1)} yes="Yes, delete it" busy={remove.isPending} error={remove.error}
          onYes={() => remove.mutate()} onNo={() => setAsking(false)} testid="media-delete-confirm" />
      )}
    </div>
  )
}

export function scopeOptions(scopes, also) {
  const keys = [...new Set(['shared', ...scopes, ...(also ? [also] : [])])]
  return keys.map(k => ({ value: k, label: addedFor(k) })).sort((a, b) => (a.value === 'shared' ? -1 : b.value === 'shared' ? 1 : a.label.localeCompare(b.label)))
}

/** Several files at once: into a folder, for another place, or deleted. */
export function SeveralFiles({ items, lib, onDone }) {
  const api = useApi()
  const [folder, setFolder] = useState(null)     // null until picked; '' is no folder
  const [scope, setScope] = useState('')
  const [asking, setAsking] = useState(false)
  const [said, setSaid] = useState(null)
  const ids = items.map(i => i.id)
  const words = filesWords(items)
  const act = useMutation({
    mutationFn: ({ body }) => api.post('/media/items/bulk', { ...body, ids }),
    onMutate: () => setSaid(null),
    onSuccess: (_r, { say, deleted }) => { setSaid(say); setAsking(false); setFolder(null); setScope(''); lib.refresh(); onDone(deleted) },
  })
  if (!lib.canEdit) return <p className="text-sm font-semibold">{words} chosen</p>
  return (
    <div className="space-y-4">
      <p className="text-base font-extrabold">{words} chosen</p>
      <Field label="Put them in a folder">
        <Pick className="w-full" value={folder ?? '?'} onChange={v => { setSaid(null); setFolder(v) }}>
          <option value="?" disabled>Choose a folder</option>
          {folderOptions(lib.folders).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Pick>
      </Field>
      {folder !== null && (
        <Btn kind="main" busy={act.isPending} onClick={() => act.mutate({ body: { action: 'move-category', category_id: folder || null },
          say: words + (folder ? ' moved to ' + (lib.folders.find(f => f.id === folder)?.name || 'the folder') : ' taken out of the folder') + '.' })}>
          {folder ? 'Move them' : 'Take them out'}
        </Btn>
      )}
      <Field label="Added for" hint="Only to find them again.">
        <Pick className="w-full" value={scope} onChange={v => { setSaid(null); setScope(v) }}>
          <option value="" disabled>Choose</option>
          {scopeOptions(lib.scopes).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Pick>
      </Field>
      {scope && <Btn busy={act.isPending} onClick={() => act.mutate({ body: { action: 'move-scope', scope }, say: words + ' changed.' })}>Change them</Btn>}
      {asking ? (
        <Ask title={'Delete ' + words + '?'} text={deleteWords(ids.length)} yes="Yes, delete them" busy={act.isPending} error={act.error}
          onYes={() => act.mutate({ body: { action: 'delete' }, deleted: true })} onNo={() => setAsking(false)} testid="media-delete-confirm" />
      ) : (
        <Btn kind="quiet" onClick={() => { act.reset(); setAsking(true) }} data-testid="media-delete"><Trash2 className="w-4 h-4" /> Delete them</Btn>
      )}
      {!asking && <ErrorNote error={act.error} />}
      {said && <p className="text-sm text-emerald-700" role="status">{said}</p>}
    </div>
  )
}

/** A new folder, or another name for one. */
export function FolderWindow({ folder, onClose, onSaved }) {
  const api = useApi()
  const [name, setName] = useState(folder?.name || '')
  const save = useMutation({
    mutationFn: () => (folder ? api.patch('/media/categories/' + folder.id, { name: name.trim() }) : api.post('/media/categories', { name: name.trim() })),
    onSuccess: onSaved,
  })
  const ready = name.trim() && name.trim() !== folder?.name
  // The API's own words are about a record that is there already.
  const error = save.error && (save.error.status === 409 ? { message: 'There is a folder called ' + name.trim() + ' already.' } : save.error)
  return (
    <Modal title={folder ? 'Rename the folder' : 'New folder'} onClose={onClose} dirty={!!ready}
      footer={<>
        <Btn kind="main" busy={save.isPending} disabled={!ready} onClick={() => save.mutate()} data-testid="media-folder-save">{folder ? 'Save the name' : 'Make the folder'}</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>}>
      <Field label="Name">
        <input value={name} maxLength={100} autoFocus onChange={e => { setName(e.target.value); if (save.error) save.reset() }} placeholder="e.g. The restaurant" className={inputCls}
          onKeyDown={e => { if (e.key === 'Enter' && ready && !save.isPending) { e.preventDefault(); save.mutate() } }} />
      </Field>
      <ErrorNote error={error} />
    </Modal>
  )
}

/** The question before a folder goes. */
export function DeleteFolder({ folder, onNo, onDeleted }) {
  const api = useApi()
  const remove = useMutation({ mutationFn: () => api.delete('/media/categories/' + folder.id), onSuccess: onDeleted })
  return (
    <Ask title={'Delete the folder ' + folder.name + '?'} text={folderDeleteWords(folder.item_count)} yes="Yes, delete the folder" busy={remove.isPending} error={remove.error}
      onYes={() => remove.mutate()} onNo={onNo} testid="media-cat-confirm" />
  )
}

/** What is being added: one line while it goes, what went wrong until it is closed, and a file like one that is there asks. */
export function Adding({ lib }) {
  const { uploads, question, dismiss } = lib
  const going = uploads.filter(u => u.state === 'waiting' || u.state === 'uploading')
  const now = going.find(u => u.state === 'uploading') || going[0]
  const done = uploads.filter(u => u.state === 'done').length
  return (
    <>
      {question && <SameFile key={question.file.name + question.file.size} {...question} />}
      {now && !question && (
        <p className="text-sm inline-flex items-center gap-2" role="status" data-testid="media-uploading">
          <Loader2 className="w-4 h-4 animate-spin shrink-0" /> Uploading {now.name}{going.length > 1 && ', then ' + (going.length - 1) + ' more'}
        </p>
      )}
      {!going.length && done > 0 && <p className="text-sm text-emerald-700 inline-flex items-center gap-1" role="status" data-testid="media-added"><Tick className="w-4 h-4" /> {done === 1 ? 'Added' : done + ' added'}</p>}
      {uploads.filter(u => u.state === 'error').map(u => (
        <Note key={u.id} tone="late" testid="media-upload-error" className="flex items-center gap-2">
          <span className="flex-1 min-w-0 break-words" role="alert">{u.name && <span className="font-semibold">{u.name}: </span>}{u.error}</span>
          <IconBtn icon={X} label="Close this message" onClick={() => dismiss(u.id)} />
        </Note>
      ))}
    </>
  )
}

function SameFile({ file, existing, hash, answer }) {
  const openedAt = useRef(Date.now())
  const say = v => () => { if (answersNow(openedAt.current, Date.now())) answer(v) }   // not the second tap of what opened it
  const { title, text, same } = duplicateWords(file, existing, hash)
  const shown = same || existing[0]
  return (
    <div role="group" aria-label={title} data-testid="media-duplicate" className="rounded-lg border border-amber-300 bg-amber-50 text-amber-900 px-4 py-3 flex flex-wrap gap-4">
      {!isVideo(shown) ? <img src={shown.url} alt="" className="w-20 h-20 rounded-lg object-cover bg-background" /> : <Film className="w-8 h-8" />}
      <div className="flex-1 min-w-[14rem] space-y-2">
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-sm">{text}{!same && ' Deleting the old one takes it off every page, menu and screen that shows it.'}</p>
        <div className="flex flex-wrap gap-2 text-foreground">
          {same ? (
            <>
              <Btn kind="main" onClick={say('have')}>Use the one there</Btn>
              <Btn onClick={say('keep')}>Add it again</Btn>
            </>
          ) : (
            <>
              <Btn kind="main" onClick={say('keep')}>Keep both</Btn>
              <Btn onClick={say('skip')}>Don&apos;t add it</Btn>
              <Btn kind="danger" onClick={say('replace')}>Delete the old one</Btn>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
