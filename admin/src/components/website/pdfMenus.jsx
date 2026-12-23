// Website > PDF menus: menus a venue only has as a file
// (website_menu_documents). A menu built on the Menus page shows on the site
// through the Menu block and has its own printable PDF. show_menu switches
// the PDFs on the site on or off: off, the PDF menus block shows nothing and
// isn't offered in the page builder, and /locations/:slug/menu is not found.

import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { FileText } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { useShellLeave } from '@/components/layout/leaveGuard'
import { FileUpload } from '@/components/website-builder/pages/formParts'
import { ConfirmDelete, ErrorNote, Field, Section, btnCls, inputCls } from '@/components/kit'
import { Loading, OnOff, OnPages, SavePart, usePart } from './parts'

const NO_MENUS = []

export function MenuSection({ config }) {
  const api = useApi()
  const qc = useQueryClient()
  const leave = useShellLeave()
  const { canManage } = usePermission('website')
  const venueId = config.venue_id
  const { data: menus = NO_MENUS, isLoading, error } = useQuery({
    queryKey: ['website-menus', venueId],
    queryFn: () => api.get('/website/menus?venue_id=' + venueId),
    enabled: !!venueId,
  })
  // Menus built in the app that this venue can show: its own and the group's.
  const { data: appMenus = NO_MENUS } = useQuery({ queryKey: ['menus'], queryFn: () => api.get('/menus') })
  const builtHere = appMenus.filter(m => m.is_published && (!m.venue_id || m.venue_id === venueId))
  const [label, setLabel] = useState('')

  const refresh = id => {
    qc.invalidateQueries({ queryKey: ['website-menus', id] })
    qc.invalidateQueries({ queryKey: ['menu-pdfs-preview', id] })
  }
  const saved = useMemo(() => ({ on: config.show_menu !== false }), [config])
  const part = usePart({
    id: venueId,
    saved,
    send: (v, venue_id) => api.patch('/website/config', { venue_id, show_menu: v.on }),
    done: cfg => qc.setQueryData(['website-config', cfg.venue_id], cfg),
  })
  const add = useMutation({
    mutationFn: ({ id, body }) => api.post('/website/menus?venue_id=' + id, body),
    onSuccess: (_, { id }) => { refresh(id); setLabel('') },
  })
  const del = useMutation({
    mutationFn: ({ menu }) => api.delete('/website/menus/' + menu),
    onSettled: (_, __, { id }) => refresh(id),
  })

  return (
    <div className="space-y-4">
      <Section title="PDF menus" hint="For a menu you only have as a file, such as a wine list. One you made on the Menus page doesn't need a PDF here: the Menu block shows it, with a PDF of its own.">
        {builtHere.length > 0 && (
          <p className="text-sm text-muted-foreground">
            Made on the <Link to="/menus" onClick={leave.link('/menus')} className="underline">Menus</Link> page for this venue: {builtHere.map(m => m.name).join(', ')}.
          </p>
        )}
        <ErrorNote error={error || del.error} />
        {isLoading && <Loading />}
        {!isLoading && !error && menus.length === 0 && <p className="text-sm text-muted-foreground">No PDF menus yet.</p>}
        {menus.length > 0 && (
          <div className="rounded-xl bg-background divide-y" data-testid="pdf-menus">
            {menus.map(m => (
              <div key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 min-h-[64px]">
                <FileText className="w-5 h-5 text-muted-foreground shrink-0" />
                <p className="flex-1 basis-40 min-w-0 text-sm font-semibold break-words">{m.label}</p>
                <a href={m.file_url} target="_blank" rel="noopener noreferrer" className={btnCls('quiet')}>Open the PDF</a>
                {canManage && (
                  <ConfirmDelete label={'Remove ' + m.label} confirmLabel="Yes, remove it" disabled={del.isPending}
                    onConfirm={() => del.mutate({ id: venueId, menu: m.id })} />
                )}
              </div>
            ))}
          </div>
        )}
        {canManage && (
          <div className="flex flex-wrap items-end gap-3 pt-1">
            <Field label="Add one: what is it called?" className="flex-1 min-w-[14rem] max-w-sm">
              <input value={label} onChange={e => setLabel(e.target.value)} maxLength={100} placeholder="Wine list" className={inputCls} />
            </Field>
            {label.trim()
              ? <FileUpload kind="menus" accept="application/pdf" label="Choose the PDF"
                  onUploaded={r => add.mutate({ id: venueId, body: { label: label.trim(), file_url: r.url, sort_order: menus.length } })} />
              : <p className="text-sm text-muted-foreground h-12 flex items-center">Then choose the PDF, up to 25 MB.</p>}
          </div>
        )}
        <ErrorNote error={add.error} />
      </Section>
      <Section title="On the website">
        <OnOff title="Guests can open these PDFs" checked={part.value.on} onChange={on => part.set({ on })}
          hint={part.value.on ? 'They are listed wherever a page has the PDF menus block.' : 'The PDF menus block shows nothing, and this venue\'s menu page is off.'} />
        <p className="text-sm text-muted-foreground">Guests see this switch change once you publish. A PDF you add or remove above shows at once.</p>
        {part.value.on && <OnPages>Not on your page yet? Add the PDF menus block.</OnPages>}
        <SavePart part={part} loose />
      </Section>
    </div>
  )
}
