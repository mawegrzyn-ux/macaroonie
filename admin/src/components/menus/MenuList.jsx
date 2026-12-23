// src/components/menus/MenuList.jsx
//
// The Menus page's list (/menus): every menu with whether it is live, and its
// Print, Dietary list, Make a copy and Delete. New menu starts from nothing or
// from an example; From a photo or PDF reads one (MenuImport.jsx). What the
// group calls its menus (Menus, Catalogues or both, migration 269) is set at
// the foot. The words are menuWords.js.

import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { BookOpen, ChevronRight, Copy, Leaf, Loader2, Plus, Printer, Sparkles, Trash2 } from 'lucide-react'
import { format } from 'date-fns'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { MenuImportModal } from '@/components/menus/MenuImport'
import { useOpenPreview } from '@/components/menus/MenuPublish'
import { addressFrom, menuState, menusSentence } from '@/components/menus/menuWords'
import { needsAllergens, menuWord, groupWord } from '@shared/catalogue.js'
import {
  Ask, Btn, Chip, EmptyPage, ErrorNote, Field, Modal, PageHeader, Pick, SaveRow, Section, ViewOnly, btnCls, inputCls,
} from '@/components/kit'

const EXAMPLES = [{ slug: 'onethai-dinner', label: 'The example dinner menu' }, { slug: 'onethai-lunch', label: 'The example lunch menu' }]
const when = at => format(new Date(at), 'EEE d MMM, HH:mm')

/** A menu's state as chips: also in the editor's header. */
export const MenuChips = ({ menu }) => menuState(menu, when).map(s => <Chip key={s.label} tone={s.tone}>{s.label}</Chip>)

export function MenuList({ onEdit }) {
  const api = useApi()
  const perm = usePermission('menus')
  const { canManage } = perm
  const [creating, setCreating] = useState(false)
  const [importing, setImporting] = useState(false)
  // ?status=1: live, changes waiting and scheduled, per menu (migration 165).
  const q = useQuery({ queryKey: ['menus', 'status'], queryFn: () => api.get('/menus?status=1') })
  const menus = q.data ?? []
  const { data: venues = [] } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  // What the group calls its menus: its setting, else from the menus' types.
  const { data: words } = useQuery({ queryKey: ['menus', 'word'], queryFn: () => api.get('/menus/word') })
  const byType = groupWord(menus.map(m => m.item_type))
  const word = words?.word || byType
  const many = word.toLowerCase(), one = many === 'catalogues' ? 'catalogue' : 'menu'

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title={<span data-testid="menus-word">{word}</span>} says={q.data ? menusSentence(menus, one, many) : ' '}>
        <ViewOnly perm={perm} />
        {canManage && <>
          <Btn onClick={() => setImporting(true)} data-testid="menus-import"><Sparkles className="w-4 h-4" /> From a photo or PDF</Btn>
          <Btn kind="main" onClick={() => setCreating(true)}><Plus className="w-4 h-4" /> New {one}</Btn>
        </>}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-4xl space-y-6">
          <ErrorNote error={q.error} />
          {q.isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />}
          {q.data && !menus.length && (
            <EmptyPage icon={BookOpen} title={'No ' + many + ' yet'} text="Take a photo of the menu you print, or start with the first dish. Nothing is shown to guests until you publish it.">
              {canManage && <Btn kind="main" onClick={() => setCreating(true)}><Plus className="w-4 h-4" /> New {one}</Btn>}
            </EmptyPage>
          )}
          {menus.length > 0 && (
            <div className="space-y-3">{menus.map(m => <MenuRow key={m.id} menu={m} onEdit={onEdit} canManage={canManage} />)}</div>
          )}
          {canManage && words && menus.length > 0 && <CallThem key={words.setting || ''} setting={words.setting || ''} byType={byType} />}
        </div>
      </div>
      {creating && <NewMenu one={one} venues={venues} onClose={() => setCreating(false)} onCreated={m => { setCreating(false); onEdit(m.id) }} />}
      {importing && <MenuImportModal venues={venues} onClose={() => setImporting(false)} onCreated={r => { setImporting(false); onEdit(r.menu_id) }} />}
    </div>
  )
}

function MenuRow({ menu: m, onEdit, canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const openPreview = useOpenPreview()
  const [asking, setAsking] = useState(false)
  const again = () => qc.invalidateQueries({ queryKey: ['menus'] })
  const del = useMutation({ mutationFn: () => api.delete(`/menus/${m.id}`), onSuccess: () => { setAsking(false); again() } })
  const copy = useMutation({ mutationFn: () => api.post(`/menus/${m.id}/duplicate`), onSuccess: c => { again(); onEdit(c.id) } })
  // Print shows the live version; a menu never published prints its draft.
  const live = !!m.publish?.live_at
  const print = (view, Icon, label) => live
    ? <a href={`/api/menus/${m.id}/print` + (view ? '?view=' + view : '')} target="_blank" rel="noopener" className={btnCls('quiet')}><Icon className="w-4 h-4" /> {label}</a>
    : <Btn kind="quiet" onClick={() => openPreview(m.id, { view })} title={label + ' (as it is now: not live yet)'}><Icon className="w-4 h-4" /> {label}</Btn>
  return (
    <div className="rounded-xl border bg-background overflow-hidden" data-testid="menu-row">
      {/* kit-ok: a whole row that opens a menu */}
      <button type="button" onClick={() => onEdit(m.id)} className="w-full flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pt-3 pb-2 min-h-[64px] text-left hover:bg-muted touch-manipulation">
        <span className="flex-1 min-w-[12rem]">
          <span className="block text-base font-extrabold">{m.name}</span>
          <span className="block text-sm text-muted-foreground">
            {[m.venue_name || (m.venue_id ? 'A venue since removed' : 'Every venue'), !needsAllergens(m.item_type) && menuWord(m.item_type), m.tagline].filter(Boolean).join(', ')}
          </span>
        </span>
        <span className="flex flex-wrap gap-1.5"><MenuChips menu={m} /></span>
        <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
      </button>
      <div className="flex flex-wrap items-center gap-x-1 px-1 pb-1">
        {print(null, Printer, m.print_design_id ? 'Print your design' : 'Print')}
        {print('dietary', Leaf, 'Print allergens')}
        {canManage && <>
          <Btn kind="quiet" busy={copy.isPending} onClick={() => copy.mutate()}>{!copy.isPending && <Copy className="w-4 h-4" />} Make a copy</Btn>
          <Btn kind="quiet" onClick={() => setAsking(true)} aria-label={'Delete ' + m.name} data-testid="menu-delete"><Trash2 className="w-4 h-4" /> Delete</Btn>
        </>}
      </div>
      {copy.error && <div className="px-4 pb-3"><ErrorNote error={copy.error} /></div>}
      {asking && (
        <Ask className="mx-4 mb-4" title={'Delete ' + m.name + '?'} yes="Yes, delete" busy={del.isPending} error={del.error} onYes={() => del.mutate()} onNo={() => setAsking(false)}
          text={live ? 'It comes off the website, online ordering and the till straight away, and every version you published goes too.' : 'It goes with every dish on it.'} />
      )}
    </div>
  )
}

/** New menu: its name, where it is sold, and what it starts with. Its web address follows the name until it is typed. */
function NewMenu({ one, venues, onClose, onCreated }) {
  const api = useApi()
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [slug, setSlug] = useState(null)     // null: from the name
  const [venueId, setVenueId] = useState('')
  const [from, setFrom] = useState('')
  const address = slug ?? addressFrom(name)
  const create = useMutation({
    mutationFn: () => from
      ? api.post(`/menus/seed/${from}`, { venue_id: venueId || null })
      : api.post('/menus', { name: name.trim(), slug: address, tagline: '', is_published: true, sort_order: 0, print_columns: 4, venue_id: venueId || null }),
    onSuccess: m => { qc.invalidateQueries({ queryKey: ['menus'] }); onCreated(m) },
  })
  return (
    <Modal title={'New ' + one} onClose={onClose}
      footer={<><Btn kind="main" busy={create.isPending} disabled={!from && !(name.trim() && address)} onClick={() => create.mutate()}>{'Make the ' + one}</Btn><Btn onClick={onClose}>Cancel</Btn></>}>
      <Field label="Start with">
        <Pick label="Start with" value={from} onChange={setFrom} className="w-full" options={[{ value: '', label: 'Nothing: I will add the dishes' }, ...EXAMPLES.map(e => ({ value: e.slug, label: e.label }))]} />
      </Field>
      {from ? <p className="text-sm text-muted-foreground">A made-up Thai menu with sections, dishes and allergens, to look around in or change into yours.</p> : (
        <Field label="Name">
          <input value={name} onChange={e => setName(e.target.value)} autoFocus placeholder="e.g. Dinner" className={inputCls} />
        </Field>
      )}
      {venues.length > 1 && (
        <Field label="Where it is sold">
          <Pick label="Where it is sold" value={venueId} onChange={setVenueId} className="w-full" options={[{ value: '', label: 'Every venue' }, ...venues.map(v => ({ value: v.id, label: 'Only ' + v.name }))]} />
        </Field>
      )}
      {!from && (
        <Field label="Its web address" hint="Made from the name. Lower case letters, digits and hyphens.">
          <span className="flex items-center gap-1 text-sm"><span className="text-muted-foreground shrink-0">/menus/</span>
            <input value={address} onChange={e => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))} aria-label="Its web address" className={inputCls} /></span>
        </Field>
      )}
      <ErrorNote error={create.error} />
    </Modal>
  )
}

/** What this group calls its menus, on this page and in the menu. */
function CallThem({ setting, byType }) {
  const api = useApi()
  const qc = useQueryClient()
  const [value, setValue] = useState(setting)
  const save = useMutation({
    mutationFn: () => api.put('/menus/word', { setting: value || null }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['menus', 'word'] }); qc.invalidateQueries({ queryKey: ['me'] }) },
  })
  return (
    <Section title="What you call them" hint="On this page and in the menu on the left.">
      <Pick label="What you call them" value={value} onChange={setValue} data-testid="menus-word-setting"
        options={[{ value: '', label: 'By what they sell (' + byType + ')' }, { value: 'menus', label: 'Menus' }, { value: 'catalogues', label: 'Catalogues' }, { value: 'menus_and_catalogues', label: 'Menus & catalogues' }]} />
      <SaveRow dirty={value !== setting} mutation={save} onSave={() => save.mutate()} />
    </Section>
  )
}
