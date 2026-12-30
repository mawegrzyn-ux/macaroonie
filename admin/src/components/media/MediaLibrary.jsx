// src/components/media/MediaLibrary.jsx
//
// The group's pictures and videos (routes/media.js), in two shapes:
//
//   <MediaLibraryModal open={...} onClose={...} mode="picker"
//                      scope="website:hero"          // what an upload here is added for
//                      onPick={(url, item) => ...} /> // a window: tap a picture, then Use this picture
//
//   <MediaLibraryModal open inline mode="manager" />  // the Media page: folders, files, and one file's details
//
//   kind="image" | "video" | "all"   what it lists and takes (a picker:
//     pictures unless told; the page: everything). Videos (MP4 / WebM, 150 MB)
//     are for signage screens and kiosks.
//
// The window is drawn in <body>: picture fields sit in fieldsets, forms and
// scrolled panels. What both share is useLibrary.js; the side parts are
// MediaDetails.jsx; the words mediaWords.js.

import { useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft, Check as Tick, CheckSquare, Film, Folder, FolderOpen, FolderPlus, Image as ImageIcon, LayoutGrid, List, Loader2, Pencil, Trash2, Upload, X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useFileDrop } from '@/lib/fileDrop'
import { usePermission } from '@/hooks/usePermission'
import { Btn, btnCls, EmptyPage, ErrorNote, IconBtn, Modal, Note, PageHeader, Pick, Segmented, ViewOnly, inputCls } from '@/components/kit'
import { ImageEditor } from './ImageEditor'
import { Adding, DeleteFolder, FileDetails, FolderWindow, SeveralFiles, scopeOptions } from './MediaDetails'
import { ANY, NO_FOLDER, useLibrary } from './useLibrary'
import { addedFor, isVideo, kindWord, mediaSentence, sizeWords } from './mediaWords'

// .ico files (browser icons) may have no type.
const ACCEPT = { image: 'image/*,.ico', video: 'video/mp4,video/webm', all: 'image/*,.ico,video/mp4,video/webm' }
const TAKES = { image: ['image'], video: ['video'], all: ['image', 'video'] }

export function MediaLibraryModal({ open, inline = false, mode = 'manager', kind, ...props }) {
  if (!open) return null
  const what = kind || (mode === 'picker' ? 'image' : 'all')
  if (inline) return <MediaPage kind={what} {...props} />
  // Taps and drops in the window aren't the field's it was opened from.
  const stop = e => e.stopPropagation()
  return createPortal(
    <div onClick={stop} onDragEnter={stop} onDragOver={stop} onDragLeave={stop} onDrop={stop}>
      <MediaWindow kind={what} picker={mode === 'picker'} {...props} />
    </div>,
    document.body,
  )
}

// Files dropped anywhere on it are added; each one that can't be says why.
function useDrop(lib) {
  const { over, dropProps } = useFileDrop({
    kinds: TAKES[lib.kind], disabled: !lib.canUpload,
    onFiles: (_files, e) => lib.add(e.dataTransfer.files), onRefused: lib.say,
  })
  return { dropProps, sign: over && (
    <div className="absolute inset-0 z-20 rounded-xl border-4 border-dashed border-primary bg-background/80 flex items-center justify-center pointer-events-none">
      <p className="text-lg font-extrabold inline-flex items-center gap-2"><Upload className="w-6 h-6" /> Drop to add {lib.kind === 'video' ? 'a video' : lib.kind === 'image' ? 'a picture' : 'files'}</p>
    </div>
  ) }
}

function UploadButton({ lib, main, children }) {
  return (
    <label className="inline-flex">
      <input type="file" accept={ACCEPT[lib.kind]} multiple className="sr-only peer" data-testid="media-file"
        onChange={e => { lib.add(e.target.files); e.target.value = '' }} />
      <span className={btnCls(main ? 'main' : 'plain', 'cursor-pointer peer-focus-visible:ring-2 peer-focus-visible:ring-primary/40')}>
        <Upload className="w-4 h-4" /> {children}
      </span>
    </label>
  )
}

// ── The files ───────────────────────────────────────────────────

function Thumb({ item, chosen, several, onTap }) {
  return (
    // kit-ok: a picture, the whole tile is one tap target
    <button type="button" onClick={onTap} data-media-item={item.id} aria-pressed={chosen} title={item.filename}
      className={cn('min-w-0 rounded-xl p-1.5 text-left touch-manipulation', chosen ? 'bg-accent ring-2 ring-foreground' : 'hover:bg-muted')}>
      <span className="relative block aspect-square rounded-lg overflow-hidden bg-muted">
        {isVideo(item)
          ? <video src={item.url + '#t=0.5'} muted playsInline preload="metadata" className="absolute inset-0 w-full h-full object-cover bg-black pointer-events-none" />
          : <img src={item.url} alt="" loading="lazy" draggable={false} className="absolute inset-0 w-full h-full object-cover" />}
        {isVideo(item) && <span className="absolute bottom-1 right-1 inline-flex items-center gap-1 text-xs bg-black/75 text-white rounded px-1.5 py-0.5"><Film className="w-3 h-3" /> Video</span>}
        {(several || chosen) && (
          <span className={cn('absolute top-1 left-1 w-7 h-7 rounded-lg border-2 flex items-center justify-center', chosen ? 'bg-foreground border-foreground text-background' : 'bg-background border-foreground/50')}>
            {chosen && <Tick className="w-4 h-4" />}
          </span>
        )}
      </span>
      <span className="block text-xs truncate mt-1 px-0.5">{item.filename}</span>
    </button>
  )
}

function Rows({ lib, isChosen, onTap }) {
  return (
    <div className="border rounded-xl overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-muted-foreground border-b">
            <th className="px-3 py-2 font-medium" scope="col">Name</th>
            <th className="px-3 py-2 font-medium" scope="col">Folder</th>
            <th className="px-3 py-2 font-medium" scope="col">Added for</th>
            <th className="px-3 py-2 font-medium text-right" scope="col">Size</th>
            <th className="px-3 py-2 font-medium" scope="col">Added</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {lib.items.map(item => (
            <tr key={item.id} onClick={e => onTap(item, e)} className={cn('cursor-pointer', isChosen(item) ? 'bg-accent' : 'hover:bg-muted')}>
              <td className="px-3 py-1">
                {/* kit-ok: the row's name, which the whole row opens too */}
                <button type="button" aria-pressed={isChosen(item)} data-media-item={item.id} onClick={e => { e.stopPropagation(); onTap(item, e) }}
                  className="min-h-[48px] inline-flex items-center gap-3 text-left touch-manipulation">
                  {isVideo(item) ? <Film className="w-10 h-10 p-2 shrink-0 rounded-lg bg-muted" /> : <img src={item.url} alt="" loading="lazy" className="w-10 h-10 shrink-0 rounded-lg object-cover bg-muted" />}
                  <span className="break-all">{item.filename}</span>
                </button>
              </td>
              <td className="px-3 py-1">{item.category_name || <span className="text-muted-foreground">No folder</span>}</td>
              <td className="px-3 py-1">{addedFor(item.scope)}</td>
              <td className="px-3 py-1 text-right tabular-nums whitespace-nowrap">{sizeWords(item.bytes)}</td>
              <td className="px-3 py-1 whitespace-nowrap">{new Date(item.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Files({ lib, view = 'grid', several = false, onTap, onAll, first }) {
  const { files, items, kind } = lib
  const isChosen = item => lib.chosen.some(c => c.id === item.id)
  if (files.isPending) return <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />
  if (files.error && !files.data) return <ErrorNote error={files.error} />
  const narrowed = !!lib.typed.trim() || lib.scope !== ANY || !!lib.folder
  if (!items.length && !narrowed) {
    return (
      <EmptyPage icon={ImageIcon} title={kind === 'video' ? 'No videos yet' : 'No pictures yet'} testid="media-empty"
        text={kind === 'video' ? 'Videos are MP4 or WebM files, 150 MB at most, for signage screens and kiosks.'
          : 'Dishes, the restaurant, your logo: what you add here can be used on every page, menu, kiosk and screen.'}>
        {first}
      </EmptyPage>
    )
  }
  if (!items.length) {
    return (
      <EmptyPage icon={FolderOpen} title={lib.typed.trim() ? 'Nothing here is called "' + lib.typed.trim() + '"' : 'Nothing here yet'} testid="media-none"
        text={lib.typed.trim() ? (lib.folder || lib.scope !== ANY ? 'It may be in another folder.' : 'Try part of its name.') : lib.canUpload && lib.scope === ANY ? 'What you add while this folder is open goes in it.' : undefined}>
        <Btn onClick={onAll}>Show everything</Btn>
      </EmptyPage>
    )
  }
  return (
    <div className="space-y-4">
      {view === 'list' ? <Rows lib={lib} isChosen={isChosen} onTap={onTap} /> : (
        <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))' }}>
          {items.map(item => <Thumb key={item.id} item={item} chosen={isChosen(item)} several={several} onTap={e => onTap(item, e)} />)}
        </div>
      )}
      {files.hasNextPage && <Btn busy={files.isFetchingNextPage} onClick={() => files.fetchNextPage()}>Show older ones</Btn>}
      {files.error && <ErrorNote error={files.error} />}
    </div>
  )
}

const Find = ({ lib, className }) => (
  <input type="search" value={lib.typed} onChange={e => lib.setTyped(e.target.value)} aria-label="Find by name" placeholder="Find by name"
    data-testid="media-search" className={cn(inputCls, className)} />
)
const AddedForPick = ({ lib, onChange }) => lib.scopes.length > 1 && (
  <Pick label="Added for" value={lib.scope} onChange={onChange} className="max-w-[13rem]" data-testid="media-scope">
    <option value={ANY}>Added for anything</option>
    {scopeOptions(lib.scopes).map(o => <option key={o.value} value={o.value}>{o.value === 'shared' ? 'No one place' : o.label}</option>)}
  </Pick>
)
const everyWord = kind => (kind === 'video' ? 'All videos' : kind === 'image' ? 'All pictures' : 'Everything')

// ── The Media page ──────────────────────────────────────────────

function MediaPage({ kind, openItem, openCategory }) {
  const lib = useLibrary({ kind, openItem, openCategory })
  const perm = usePermission('website')
  const { dropProps, sign } = useDrop(lib)
  const [view, setView] = useState('grid')
  const [several, setSeveral] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [move, setMove] = useState(null)        // what waits for an answer about what isn't saved
  const [cropping, setCropping] = useState(null)
  const [folderWindow, setFolderWindow] = useState(null) // { folder } or {} for a new one
  const [askFolder, setAskFolder] = useState(false)
  const { chosen, setChosen, folders, folder, canEdit } = lib
  const one = !several && chosen.length === 1 ? chosen[0] : null
  const held = d => { lib.held.current = d; setDirty(d); if (!d) setMove(null) }
  const leave = go => { if (dirty) setMove(() => go); else go() }

  const openFolder = id => leave(() => { setAskFolder(false); setChosen([]); lib.setFolder(id) })
  const tap = (item, e) => {
    if (several || e.ctrlKey || e.metaKey || e.shiftKey) {
      leave(() => { setSeveral(true); setChosen(c => (c.some(x => x.id === item.id) ? c.filter(x => x.id !== item.id) : [...c, item])) })
    } else if (item.id !== one?.id) leave(() => setChosen([item]))
  }
  const all = () => leave(() => { lib.setTyped(''); lib.setScope(ANY); lib.setFolder(null); setChosen([]) })
  const inFolder = folders.find(f => f.id === folder)
  const plainView = !lib.typed.trim() && lib.scope === ANY && !folder
  const empty = plainView && lib.files.isSuccess && !lib.items.length
  const panel = several || one

  const folderRow = (id, name, Icon, count) => (
    // kit-ok: a folder, the whole row opens it
    <button key={id || 'all'} type="button" aria-current={folder === id ? 'true' : undefined} onClick={() => openFolder(id)}
      className={cn('w-full min-h-[48px] px-3 rounded-lg flex items-center gap-2 text-sm text-left touch-manipulation', folder === id ? 'bg-accent font-semibold' : 'hover:bg-muted')}>
      <Icon className="w-4 h-4 shrink-0" /><span className="flex-1 min-w-0 break-words">{name}</span>
      {count != null && <span className="text-xs text-muted-foreground tabular-nums">{count}</span>}
    </button>
  )

  return (
    <div className="h-full flex flex-col overflow-hidden relative" {...dropProps} data-testid="media-page">
      <PageHeader title="Media" says={plainView && lib.files.data ? mediaSentence({ items: lib.items, folders: folders.length, more: lib.files.hasNextPage }) : ' '}>
        {!canEdit && <ViewOnly perm={{ loaded: perm.loaded, canManage: false }} />}
        {lib.canUpload && !empty && <UploadButton lib={lib} main>Upload</UploadButton>}
      </PageHeader>
      <div className="flex-1 min-h-0 flex flex-col gap-3 px-4 sm:px-6 pt-1 pb-4">
        {!empty && (
          <div className="flex flex-wrap items-center gap-2">
            <Find lib={lib} className="flex-1 min-w-[12rem] max-w-md" />
            <span className="md:hidden"><Pick label="Folder" value={folder || ''} onChange={v => openFolder(v || null)}
              options={[{ value: '', label: everyWord(kind) }, { value: NO_FOLDER, label: 'In no folder' }, ...folders.map(f => ({ value: f.id, label: f.name }))]} /></span>
            <AddedForPick lib={lib} onChange={v => leave(() => { setChosen([]); lib.setScope(v) })} />
            <Segmented label="How they are shown" value={view} onChange={setView} options={[{ value: 'grid', label: 'Pictures', icon: LayoutGrid }, { value: 'list', label: 'List', icon: List }]} />
            {canEdit && <Btn aria-pressed={several} onClick={() => leave(() => { setSeveral(v => !v); setChosen([]) })} data-testid="media-several"><CheckSquare className="w-4 h-4" /> {several ? 'Done choosing' : 'Choose several'}</Btn>}
          </div>
        )}
        <div className="shrink-0 max-h-[40vh] overflow-y-auto space-y-2 empty:hidden"><Adding lib={lib} /></div>
        {lib.gone && <Note tone="info" testid="media-gone">That picture isn&apos;t here any more: it was deleted or moved to another folder.</Note>}
        <div className="flex-1 min-h-0 flex gap-4">
          <nav aria-label="Folders" className="hidden md:block w-[196px] shrink-0 overflow-y-auto space-y-1">
            {folderRow(null, everyWord(kind), Folder)}
            {folderRow(NO_FOLDER, 'In no folder', Folder)}
            {folders.map(f => folderRow(f.id, f.name, folder === f.id ? FolderOpen : Folder, f.item_count))}
            {canEdit && <Btn kind="quiet" className="w-full justify-start" onClick={() => setFolderWindow({})} data-testid="media-new-folder"><FolderPlus className="w-4 h-4" /> New folder</Btn>}
          </nav>
          <div className={cn('flex-1 min-w-0 overflow-y-auto space-y-3 p-1', panel && 'max-md:hidden')}>
            {inFolder && (
              askFolder ? <DeleteFolder folder={inFolder} onNo={() => setAskFolder(false)} onDeleted={() => { setAskFolder(false); lib.setFolder(null); setChosen([]); lib.refresh() }} /> : (
                <div className="flex items-center gap-1">
                  <h2 className="text-lg font-extrabold flex-1 min-w-0 break-words">{inFolder.name}</h2>
                  {canEdit && <>
                    <IconBtn icon={Pencil} label="Rename the folder" onClick={() => setFolderWindow({ folder: inFolder })} />
                    <IconBtn icon={Trash2} label="Delete the folder" danger onClick={() => leave(() => setAskFolder(true))} />
                  </>}
                </div>
              )
            )}
            <Files lib={lib} view={view} several={several} onTap={tap} onAll={all}
              first={lib.canUpload && <UploadButton lib={lib} main>Upload the first</UploadButton>} />
          </div>
          {panel && (
            <aside aria-label={one ? 'About ' + one.filename : 'The files chosen'} className="w-full md:w-[300px] shrink-0 overflow-y-auto rounded-2xl bg-muted p-4" data-testid="media-details">
              {one ? (
                <>
                  <div className="flex items-center gap-2 -mt-1 mb-2">
                    <h2 className="text-base font-extrabold flex-1">About this {kindWord(isVideo(one) ? 'video' : 'image')}</h2>
                    <IconBtn icon={X} label="Close" onClick={() => leave(() => setChosen([]))} />
                  </div>
                  <FileDetails key={one.id} item={one} lib={lib} onDirty={held} onCrop={() => leave(() => setCropping(one))}
                    leaving={move && { go: () => { const go = move; held(false); go() }, stay: () => setMove(null) }}
                    onSaved={row => { setChosen([row]); lib.refresh() }} onDeleted={() => { held(false); setChosen([]); lib.refresh() }} />
                </>
              ) : chosen.length ? (
                <SeveralFiles items={chosen} lib={lib} onDone={deleted => { if (deleted) setChosen([]) }} />
              ) : <p className="text-sm text-muted-foreground">Tap the files you want. Then you can put them in a folder or delete them together.</p>}
            </aside>
          )}
        </div>
      </div>
      {sign}
      {folderWindow && (
        <FolderWindow folder={folderWindow.folder} onClose={() => setFolderWindow(null)}
          onSaved={f => { setFolderWindow(null); lib.refresh(); if (!folderWindow.folder) openFolder(f.id) }} />
      )}
      {cropping && <ImageEditor item={cropping} onClose={() => setCropping(null)} onSaved={row => { setChosen([row]); lib.refresh() }} />}
    </div>
  )
}

// ── The window a picture field opens ────────────────────────────

function MediaWindow({ kind, picker, scope, onClose, onPick }) {
  const lib = useLibrary({ kind, scope, picker })
  const { dropProps, sign } = useDrop(lib)
  const [about, setAbout] = useState(false)     // the chosen one's details in place of the files
  const [dirty, setDirty] = useState(false)
  const [move, setMove] = useState(null)
  const [cropping, setCropping] = useState(null)
  const [newFolder, setNewFolder] = useState(false)
  const { chosen, setChosen, folders } = lib
  const one = chosen[0] || null
  const word = kindWord(kind)
  const held = d => { lib.held.current = d; setDirty(d); if (!d) setMove(null) }
  const leave = go => { if (dirty) setMove(() => go); else go() }
  const all = () => { lib.setTyped(''); lib.setScope(ANY); lib.setFolder(null) }
  return (
    <>
      <div {...dropProps}>
        <Modal title={about && one ? one.filename : picker ? 'Choose a ' + word : 'Media'} onClose={onClose} wide dirty={dirty} testid="media-window"
          footer={about ? (
            <Btn onClick={() => leave(() => setAbout(false))}><ArrowLeft className="w-4 h-4" /> Back to the {kindWord(kind, 2)}</Btn>
          ) : <>
            {picker && <Btn kind="main" disabled={!one} onClick={() => { onPick?.(one.url, one); onClose() }} data-testid="media-use">Use this {word}</Btn>}
            <Btn onClick={onClose}>{picker ? 'Cancel' : 'Close'}</Btn>
            {one && !isVideo(one) && lib.canEdit && <Btn kind="quiet" onClick={() => setCropping(one)}>Crop or turn it</Btn>}
            {one && <Btn kind="quiet" onClick={() => setAbout(true)}>About it</Btn>}
          </>}>
          {sign}
          {about && one ? (
            <FileDetails key={one.id} item={one} lib={lib} onDirty={held} onCrop={() => leave(() => setCropping(one))}
              leaving={move && { go: () => { const go = move; held(false); go() }, stay: () => setMove(null) }}
              onSaved={row => { setChosen([row]); lib.refresh() }} onDeleted={() => { held(false); setAbout(false); setChosen([]); lib.refresh() }} />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Find lib={lib} className="flex-1 min-w-[11rem]" />
                {(folders.length > 0 || lib.canEdit) && (
                  <Pick label="Folder" className="max-w-[13rem]" value={lib.folder || ''} data-testid="media-window-folder"
                    onChange={v => { if (v === '__new__') setNewFolder(true); else { setChosen([]); lib.setFolder(v || null) } }}>
                    <option value="">{everyWord(kind)}</option>
                    <option value={NO_FOLDER}>In no folder</option>
                    {folders.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
                    {lib.canEdit && <option value="__new__">New folder</option>}
                  </Pick>
                )}
                <AddedForPick lib={lib} onChange={v => { setChosen([]); lib.setScope(v) }} />
                {lib.canUpload && <UploadButton lib={lib}>Upload a {word}</UploadButton>}
              </div>
              <Adding lib={lib} />
              <Files lib={lib} onAll={all} onTap={item => setChosen([item])} />
            </>
          )}
        </Modal>
      </div>
      {newFolder && <FolderWindow onClose={() => setNewFolder(false)} onSaved={f => { setNewFolder(false); lib.refresh(); setChosen([]); lib.setFolder(f.id) }} />}
      {cropping && <ImageEditor item={cropping} onClose={() => setCropping(null)} onSaved={row => { setChosen([row]); lib.refresh() }} />}
    </>
  )
}
