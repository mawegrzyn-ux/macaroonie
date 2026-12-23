// src/pages/MenuPrintDesigns.jsx
//
// Menus > Menu print designer (/menus/print-designs, its own main menu entry
// since migration 241). Every menu with its print designs: which one the
// print page uses, each design's paper and pages, and a way into the
// designer (/menus/print-designs/:menuId, MenuDesigner.jsx; ?design=<id>
// opens one design). A menu with no design prints in the automatic layout,
// and its button opens the designer's start screen.
//
// Read-only here: designs are made, copied, renamed and deleted in the
// designer itself. Menus view opens them, Menus manage saves there.
// Data: GET /api/menus (print_design_id, design_count) and
// GET /api/menus/print-designs (every design with its layout).

import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { BookOpenText, ChevronRight, Loader2, Plus, Search } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { printSentence } from '@/components/menus/menuWords'
import { Chip, EmptyPage, ErrorNote, PageHeader, Section, ViewOnly, btnCls, inputCls } from '@/components/kit'
import { normalizeLayout } from '@shared/menuLayout.js'

// "A4 landscape, 2 pages, folded"
export function designSummary(layout) {
  const l = normalizeLayout(layout)
  const pages = l.pages.length
  return [
    `${l.paper_size} ${l.orientation}`,
    `${pages} page${pages === 1 ? '' : 's'}`,
    l.fold !== 'none' ? 'folded' : null,
  ].filter(Boolean).join(', ')
}

const day = iso => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

function MenuPrintDesigns() {
  const api = useApi()
  const perm = usePermission('menus')
  const { canManage } = perm
  const [q, setQ] = useState('')

  const menus = useQuery({ queryKey: ['menus'], queryFn: () => api.get('/menus') })
  const designs = useQuery({ queryKey: ['menu-print-designs'], queryFn: () => api.get('/menus/print-designs') })

  const byMenu = useMemo(() => {
    const m = new Map()
    for (const d of designs.data || []) {
      if (!m.has(d.menu_id)) m.set(d.menu_id, [])
      m.get(d.menu_id).push(d)
    }
    return m
  }, [designs.data])

  const words = q.trim().toLowerCase()
  const shown = (menus.data || []).filter(m => {
    if (!words) return true
    if (m.name.toLowerCase().includes(words)) return true
    return (byMenu.get(m.id) || []).some(d => d.name.toLowerCase().includes(words))
  })
  const loading = menus.isLoading || designs.isLoading
  const all = menus.data || []

  return (
    <div className="flex flex-col h-full overflow-hidden" data-testid="menu-print-designs">
      <PageHeader title="Menu print designer" says={loading ? ' ' : printSentence(all, (designs.data || []).length)}><ViewOnly perm={perm} /></PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-4xl space-y-4">
          <ErrorNote error={menus.error || designs.error} />
          {loading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />}
          {menus.data && designs.data && !all.length && (
            <EmptyPage icon={BookOpenText} title="No menus yet" text="Make a menu first, then design how it prints." testid="mpd-empty">
              <Link to="/menus" className={btnCls('main')}>Open Menus</Link>
            </EmptyPage>
          )}
          {all.length > 3 && (
            <label className="relative block max-w-md">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input value={q} onChange={e => setQ(e.target.value)} placeholder="Find a menu or a design" aria-label="Find a menu or a design"
                data-testid="mpd-search" className={cn(inputCls, 'pl-9')} />
            </label>
          )}
          {all.length > 0 && !loading && !shown.length && <p className="text-sm text-muted-foreground py-6" data-testid="mpd-none">No menu or design matches &quot;{q.trim()}&quot;.</p>}
          {!loading && shown.map(m => {
            const list = byMenu.get(m.id) || []
            const to = '/menus/print-designs/' + m.id
            const prints = list.find(d => d.id === m.print_design_id)
            return (
              <div key={m.id} data-testid="mpd-menu" data-menu={m.id}>
                <Section title={<span data-testid="mpd-menu-name">{m.name}</span>}
                  hint={<span data-testid="mpd-menu-prints">{(m.venue_name || 'Every venue') + '. ' + (prints ? 'Prints with ' + prints.name + '.' : 'Prints in the automatic layout.')}</span>}
                  bodyClass={list.length ? undefined : 'p-0'}
                  actions={(canManage || list.length > 0) && <Link to={to} data-testid="mpd-open-menu" className={btnCls('plain')}>
                    {!list.length && <Plus className="w-4 h-4" />}{!canManage ? 'Look at them' : list.length ? 'Open the designer' : 'Start a design'}
                  </Link>}>
                  {list.length > 0 && (
                    <ul className="rounded-xl divide-y overflow-hidden bg-background">
                      {list.map(d => (
                        <li key={d.id} data-testid="mpd-design" data-design={d.id}>
                          <Link to={to + '?design=' + d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 min-h-[64px] py-2 hover:bg-accent touch-manipulation">
                            <span className="flex-1 basis-48 min-w-0">
                              <span className="text-base font-semibold flex flex-wrap items-center gap-2"><span data-testid="mpd-design-name">{d.name}</span>
                                {m.print_design_id === d.id && <Chip tone="done" testid="mpd-printing">Prints with this</Chip>}</span>
                              <span className="block text-sm text-muted-foreground"><span data-testid="mpd-design-summary">{designSummary(d.layout)}</span>{d.updated_at ? '. Changed ' + day(d.updated_at) : ''}</span>
                            </span>
                            <ChevronRight className="w-5 h-5 text-muted-foreground shrink-0" aria-hidden="true" />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </Section>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export default inRole('menus', 'Menu print designer', MenuPrintDesigns)
