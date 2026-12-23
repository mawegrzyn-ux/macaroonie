// What the Media page and the picture window share: the files with their
// filters, what is chosen, and adding files. The API is routes/media.js.
//
// Files come 200 at a time, newest first (more() asks for the next), and the
// search is the server's, so a file older than those is still found.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { fileProblem, notUploaded } from './mediaWords'

export const ANY = '__any__'          // added for anything
export const NO_FOLDER = '__none__'   // in no folder; null is every folder
const PAGE = 200
const HASH_MOST = 30 * 1024 * 1024    // reading a big video in the browser is slow

async function sha256(file) {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('')
}

export function useLibrary({ kind, scope: ownScope = 'shared', openItem = null, openCategory = null, picker = false }) {
  const api = useApi()
  const qc = useQueryClient()
  // Uploading and changing files needs Website, Menus, Menu screens, Store
  // tech, Gift vouchers or Guest emails manage (the API's rule,
  // routes/media.js: the card designer and the email designer pick their
  // pictures here); everyone else can look.
  const website = usePermission('website')
  const menus = usePermission('menus')
  const screens = usePermission('screens')
  const tills = usePermission('pos_setup')
  const vouchers = usePermission('vouchers')
  const emails = usePermission('email_templates')
  const recipes = usePermission('recipes')
  const canEdit = website.canManage || menus.canManage || screens.canManage || tills.canManage || vouchers.canManage || emails.canManage
  // Recipes manage alone adds a recipe's photo, and nothing else.
  const canUpload = canEdit || (recipes.canManage && ownScope === 'recipes')

  const [typed, setTyped] = useState('')
  const [search, setSearch] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setSearch(typed.trim()), 250)
    return () => clearTimeout(t)
  }, [typed])
  const [scope, setScope] = useState(ANY)
  const [folder, setFolder] = useState(openCategory)
  const [chosen, setChosen] = useState([])      // the files' rows, kept while a filter hides them
  const held = useRef(false)                    // something typed about the chosen file isn't saved: nothing takes its place

  const { data: folders = [] } = useQuery({ queryKey: ['media-categories'], queryFn: () => api.get('/media/categories') })
  const { data: scopes = ['shared'] } = useQuery({ queryKey: ['media-scopes'], queryFn: () => api.get('/media/items/scopes') })
  const files = useInfiniteQuery({
    queryKey: ['media-items', { scope, folder, kind }, search],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => {
      const q = new URLSearchParams()
      if (scope !== ANY) q.set('scope', scope)
      if (kind !== 'all') q.set('kind', kind)
      if (folder) q.set('category_id', folder === NO_FOLDER ? 'none' : folder)
      if (search) q.set('search', search)
      if (pageParam) q.set('offset', pageParam)
      return api.get('/media/items?' + q.toString())
    },
    getNextPageParam: (last, all) => (last.length === PAGE ? all.length * PAGE : undefined),
    // While a search is on its way what was there stays; another folder's files never do.
    placeholderData: (was, q) => (q && JSON.stringify(q.queryKey[1]) === JSON.stringify({ scope, folder, kind }) ? was : undefined),
    staleTime: 5_000,
  })
  const items = useMemo(() => {
    const seen = new Map()   // a file added since moves the next page along by one
    for (const i of (files.data?.pages || []).flat()) seen.set(i.id, i)
    const words = typed.trim().toLowerCase()
    return [...seen.values()].filter(i => !words || i.filename.toLowerCase().includes(words))
  }, [files.data, typed])

  const refresh = useCallback(() => {
    qc.invalidateQueries({ queryKey: ['media-items'] })
    qc.invalidateQueries({ queryKey: ['media-categories'] })
    qc.invalidateQueries({ queryKey: ['media-scopes'] })
  }, [qc])

  // The file the page was opened at (/media?item=), chosen once its list is in.
  const opened = useRef(null)
  const [gone, setGone] = useState(false)
  useEffect(() => {
    if (!openItem || opened.current === openItem || files.isPending || files.isPlaceholderData) return
    const item = items.find(i => i.id === openItem)
    if (!item) { if (!files.hasNextPage) setGone(true); return }
    opened.current = openItem
    setGone(false)
    setChosen([item])
    requestAnimationFrame(() => document.querySelector('[data-media-item="' + openItem + '"]')?.scrollIntoView({ block: 'center' }))
  }, [openItem, items, files.isPending, files.isPlaceholderData, files.hasNextPage])

  const live = chosen.map(c => ({ ...c, ...(items.find(i => i.id === c.id) || {}) }))

  // ── Adding files ─────────────────────────────────────────
  //
  // One at a time, in the order they came: a file like one that is there
  // asks first (question). What can't be added says why until it is closed.
  const [uploads, setUploads] = useState([])     // [{ id, name, state: 'waiting' | 'uploading' | 'done' | 'error', error }]
  const [question, setQuestion] = useState(null) // { file, existing, hash, answer }
  const nextId = useRef(0)
  const queue = useRef(Promise.resolve())
  const mark = (id, more) => setUploads(u => (more ? u.map(x => (x.id === id ? { ...x, ...more } : x)) : u.filter(x => x.id !== id)))
  const say = error => setUploads(u => [...u, { id: ++nextId.current, name: null, state: 'error', error }])

  async function addOne(row, to) {
    mark(row.id, { state: 'uploading' })
    let hash = null
    if (row.file.size <= HASH_MOST) { try { hash = await sha256(row.file) } catch { /* no hash here: the name alone is compared */ } }
    let existing = []
    try { existing = await api.post('/media/items/check-duplicate', { filename: row.file.name, hash: hash || undefined, scope: to.scope }) } catch { /* the check is a help: the upload goes on without it */ }
    let answer = 'keep'
    if (existing.length) {
      answer = await new Promise(resolve => setQuestion({ file: row.file, existing, hash, answer: resolve }))
      setQuestion(null)
    }
    if (answer === 'skip') { mark(row.id, null); return null }
    if (answer === 'have') {
      mark(row.id, null)
      const there = existing.find(e => hash && e.hash === hash) || existing[0]
      if (!held.current) setChosen([there])
      return there
    }
    try {
      const item = await api.upload('/media/items/upload', row.file, { scope: to.scope, ...(to.folder ? { category_id: to.folder } : {}) })
      let kept = null
      if (answer === 'replace') {
        // Only now that the new one is there: a failed upload never costs the old one.
        for (const e of existing.filter(x => x.filename.toLowerCase() === row.file.name.toLowerCase())) {
          try { await api.delete('/media/items/' + e.id) } catch { kept = e }
        }
      }
      mark(row.id, kept ? { state: 'error', error: 'It was added, but the old one couldn\'t be deleted.' } : { state: 'done' })
      if (!kept) setTimeout(() => mark(row.id, null), 4000)
      return item
    } catch (e) {
      mark(row.id, { state: 'error', error: notUploaded(e) })
      return null
    }
  }

  function add(list) {
    if (!canUpload) return
    const to = canEdit
      ? { scope: scope === ANY ? ownScope : scope, folder: folder && folder !== NO_FOLDER ? folder : null }
      : { scope: 'recipes', folder: null }
    const rows = Array.from(list || []).map(file => {
      const error = fileProblem(file, kind)
      return { id: ++nextId.current, file, name: file.name || 'A file', state: error ? 'error' : 'waiting', error }
    })
    if (!rows.length) return
    setUploads(u => [...u, ...rows.map(({ file: _file, ...r }) => r)])
    queue.current = queue.current.then(async () => {
      let last = null
      for (const row of rows.filter(r => !r.error)) last = (await addOne(row, to)) || last
      refresh()
      // In the window the one just added is the one wanted.
      if (last && picker && !held.current) setChosen([last])
    })
  }

  return {
    kind, canEdit, canUpload, folders, scopes, items, files, gone, refresh,
    typed, setTyped, scope, setScope, folder, setFolder,
    chosen: live, setChosen, held,
    uploads, dismiss: id => mark(id, null), say, question, add,
  }
}
