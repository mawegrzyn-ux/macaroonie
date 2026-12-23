// src/pages/Changelog.jsx
//
// What's new (/changelog, module changelog): what changed in the app, newest
// first, a month at a time, with the whole text of each entry. Platform
// admins write the entries here: a draft first, then Publish shows it to every
// restaurant group. The words, and how an entry's text is read (headings,
// lists, **bold**), are components/platform/feedbackWords.js.

import { Fragment, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Newspaper, Pencil, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { inRole } from '@/components/InRole'
import { blocksOf, CHANGE_KINDS, changesByMonth, changesSentence, dayWords, draftsOf, piecesOf } from '@/components/platform/feedbackWords'
import { Ask, Btn, Chip, ConfirmDelete, Drawer, EmptyPage, ErrorNote, Field, PageHeader, Pick, SaveRow, Section, inputCls } from '@/components/kit'

const Line = ({ text }) => piecesOf(text).map((p, i) => (p.bold ? <strong key={i}>{p.text}</strong> : p.slant ? <em key={i}>{p.text}</em> : <Fragment key={i}>{p.text}</Fragment>))

function Body({ body }) {
  return (
    <div className="space-y-2 text-base leading-relaxed max-w-prose">
      {blocksOf(body).map((b, i) => (
        b.kind === 'heading' ? <h4 key={i} className="font-bold pt-1"><Line text={b.text} /></h4>
          : b.kind === 'list' ? <ul key={i} className="list-disc pl-5 space-y-1">{b.items.map((t, n) => <li key={n}><Line text={t} /></li>)}</ul>
            : <p key={i} className="whitespace-pre-line"><Line text={b.text} /></p>
      ))}
    </div>
  )
}

function Entry({ entry, onEdit }) {
  const kind = CHANGE_KINDS[entry.type]
  return (
    <article className="space-y-2" data-testid="change-entry">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <div className="flex-1 min-w-[14rem]">
          <h3 className="text-lg font-bold break-words">{entry.title}</h3>
          <p className="text-sm text-muted-foreground flex flex-wrap items-center gap-2 mt-1">
            <Chip tone={kind?.tone}>{kind?.label ?? entry.type}</Chip>
            <span>{entry.is_published ? dayWords(entry.published_at || entry.created_at) : 'Written ' + dayWords(entry.created_at)}{entry.version ? ', version ' + entry.version : ''}</span>
          </p>
        </div>
        {onEdit && <Btn onClick={() => onEdit(entry)} aria-label={'Change ' + entry.title}><Pencil className="w-4 h-4" /> Change</Btn>}
      </div>
      {entry.body && <Body body={entry.body} />}
    </article>
  )
}

/** Writing an entry: Save keeps it, Publish shows it to every group. */
function Editor({ first, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const [entry, setEntry] = useState(first)   // null until a new one is saved
  const [f, setF] = useState({ title: first?.title ?? '', version: first?.version ?? '', type: first?.type ?? 'feature', body: first?.body ?? '' })
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))
  const [asking, setAsking] = useState(false)
  const payload = { title: f.title.trim(), version: f.version.trim() || null, type: f.type, body: f.body.trim() || null }
  const dirty = ['title', 'version', 'type', 'body'].some(k => (payload[k] || null) !== (entry?.[k] || (k === 'type' && !entry ? 'feature' : null)))
  const done = row => { setEntry(row); setAsking(false) }
  const onSettled = () => qc.invalidateQueries({ queryKey: ['changelog'] })
  const save = useMutation({ mutationFn: () => (entry ? api.patch('/changelog/' + entry.id, payload) : api.post('/changelog', payload)), onSuccess: done, onSettled })
  const show = useMutation({
    mutationFn: () => (entry.is_published ? api.patch('/changelog/' + entry.id, { is_published: false }) : api.patch('/changelog/' + entry.id + '/publish')),
    onSuccess: done, onSettled,
  })
  const remove = useMutation({ mutationFn: () => api.delete('/changelog/' + entry.id), onSuccess: onClose, onSettled })
  const out = !!entry?.is_published
  return (
    <Drawer wide title={entry ? 'Change an entry' : 'New entry'} subtitle={out ? 'Every restaurant group sees it.' : 'Only platform admins see it until you publish it.'} onClose={onClose} dirty={dirty}>
      <Field label="What changed, in a line"><input value={f.title} onChange={e => set('title', e.target.value)} maxLength={300} className={inputCls} placeholder="e.g. Rotas can be copied to next week" /></Field>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Kind"><Pick value={f.type} onChange={v => set('type', v)} options={Object.entries(CHANGE_KINDS).map(([value, k]) => ({ value, label: k.label }))} className="w-full" /></Field>
        <Field label="Version (optional)"><input value={f.version} onChange={e => set('version', e.target.value)} maxLength={50} className={inputCls} placeholder="e.g. 2.4.0" /></Field>
      </div>
      <Field label="The rest of it" hint="Start a line with ## for a heading or - for a list. Put ** round words to make them bold.">
        <textarea value={f.body} onChange={e => set('body', e.target.value)} rows={12} className={cn(inputCls, 'h-auto py-2')} />
      </Field>
      {f.body.trim() && (
        <Section title="How it reads"><Body body={f.body} /></Section>
      )}
      <SaveRow dirty={dirty} mutation={save} mine={!(save.isSuccess && dirty)} onSave={() => save.mutate()} disabled={!f.title.trim()} label={out ? 'Save changes' : 'Save the draft'} />
      {entry && (
        <div className="border-t pt-4 space-y-3">
          {asking ? (
            <Ask danger={out} title={out ? 'Take this entry down?' : 'Show this entry to every restaurant group?'}
              text={out ? 'Nobody but platform admins sees it until you publish it again.' : 'It shows on their What\'s new page at once.'}
              yes={out ? 'Yes, take it down' : 'Yes, publish it'} busy={show.isPending} error={show.error} onYes={() => show.mutate()} onNo={() => { show.reset(); setAsking(false) }} testid="change-publish" />
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <Btn kind={out ? 'plain' : 'next'} disabled={dirty || save.isPending} onClick={() => setAsking(true)}>{out ? 'Take it down' : 'Publish'}</Btn>
              <ConfirmDelete label="Delete this entry" text="Delete" confirmLabel="Yes, delete it" disabled={remove.isPending} onConfirm={() => remove.mutate()} />
              {dirty && <span className="text-sm text-muted-foreground">Save first: only what is saved is published.</span>}
            </div>
          )}
          <ErrorNote error={remove.error} />
        </div>
      )}
    </Drawer>
  )
}

function Changelog() {
  const api = useApi()
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 120_000 })
  const isPlatformAdmin = me?.is_platform_admin ?? false
  const [editing, setEditing] = useState(null)   // an entry, or 'new'
  const { data: entries, isLoading, error } = useQuery({ queryKey: ['changelog'], queryFn: () => api.get('/changelog'), enabled: !!me })
  const months = changesByMonth(entries || [])
  const drafts = draftsOf(entries || [])
  const edit = isPlatformAdmin ? setEditing : null
  const add = isPlatformAdmin && <Btn kind="main" onClick={() => setEditing('new')}><Plus className="w-4 h-4" /> New entry</Btn>

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="What's new" says={entries ? changesSentence(entries) : ' '}>
        {entries?.length > 0 && add}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-4xl space-y-6">
          <ErrorNote error={error} />
          {isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
          {entries && !months.length && !drafts.length && (
            <EmptyPage icon={Newspaper} title="Nothing here yet" text="When something in the app changes, it says so here.">{add}</EmptyPage>
          )}
          {drafts.length > 0 && (
            <Section title="Not published yet" hint="Only platform admins see these." bodyClass="p-4 space-y-6">
              {drafts.map(e => <Entry key={e.id} entry={e} onEdit={edit} />)}
            </Section>
          )}
          {months.map(m => (
            <section key={m.month} className="space-y-4">
              <h2 className="text-base font-semibold text-muted-foreground border-b pb-2">{m.month}</h2>
              <div className="space-y-8">{m.entries.map(e => <Entry key={e.id} entry={e} onEdit={edit} />)}</div>
            </section>
          ))}
        </div>
      </div>
      {editing && <Editor first={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

export default inRole('changelog', "What's new", Changelog)
