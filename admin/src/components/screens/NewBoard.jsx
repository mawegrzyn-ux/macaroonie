// A new board: what it is for, each drawn as it would come out in the group's own
// colours and fonts (shared/screenBoards.js startBoard()), then its name and size.

import { useMemo, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Field, Modal, Pick, inputCls } from '@/components/kit'
import { WindowFoot } from '@/components/pos/deviceParts'
import { useBrandKit } from '@/components/themes/ThemeMaker'
import { BoardPreview, useScreenData } from './shared'
import { WhosePick, useLimited } from './content'
import { BOARD_STARTS, startBoard } from '@shared/screenBoards.js'
import { boardFromKit } from '@shared/themeKit.js'

// A picture still to be picked, as a plain shape in the small picture of a start.
const drawn = l => ({ ...l, blocks: l.blocks.map(b => (b.type === 'image' ? { ...b, type: 'box', opts: { color: l.accent_color || '#f5b301', alpha: 45, radius: 0 } } : b)) })

export function NewBoard({ venues, venueId, onClose, onMade, sizePick: SizePick }) {
  const api = useApi()
  const kit = useBrandKit()
  const limited = useLimited()
  const { data } = useScreenData({ venueId })
  const menus = useMemo(() => (data?.menus || []).filter(m => m.sections.some(s => s.items.length)), [data])
  const [kind, setKind] = useState('')
  const [menuId, setMenuId] = useState('')
  const [name, setName] = useState('')
  const [size, setSize] = useState({ width: 1920, height: 1080 })
  const [whose, setWhose] = useState(null)
  const look = useMemo(() => (kit ? boardFromKit(kit, {}) : {}), [kit])
  const starts = BOARD_STARTS.filter(s => !s.needs || menus.length)
  const start = starts.find(s => s.key === kind)
  const menu = menus.find(m => m.id === menuId) || menus[0]
  const layouts = useMemo(() => Object.fromEntries(starts.map(s => [s.key, startBoard(s.key, { ...size, look, menu })])), [starts.map(s => s.key).join(), size, look, menu]) // eslint-disable-line react-hooks/exhaustive-deps
  const make = useMutation({
    mutationFn: () => api.post('/screens/designs', { name: (name.trim() || start.name).slice(0, 120), ...size, layout: layouts[kind], venue_id: limited ? venueId : whose }),
    onSuccess: onMade,
  })
  const named = name.trim() || start?.name
  const go = () => { if (start && named && !make.isPending) make.mutate() }
  const wide = size.width >= size.height
  return (
    <Modal title="New board" wide onClose={onClose} testid="new-board"
      footer={<WindowFoot label="Make the board" onSave={go} busy={make.isPending} disabled={!start || !named} onCancel={onClose} error={make.error} testid="new-board-save" />}>
      <SizePick value={size} onChange={p => setSize(s => ({ ...s, ...p }))} hint="As the screen it is for. Portrait is for a screen that hangs on its side." />
      <Field group label="What is it for?" hint="You can change everything on it afterwards.">
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(158px, 1fr))' }}>
          {starts.map(s => (
            // kit-ok: a whole card with its picture is one choice
            <button key={s.key} type="button" onClick={() => setKind(s.key)} aria-pressed={kind === s.key} data-testid="board-start" data-key={s.key}
              className={cn('rounded-xl border p-2 text-left touch-manipulation flex flex-col justify-start', kind === s.key ? 'bg-foreground text-background border-foreground' : 'bg-background hover:bg-muted')}>
              <span className="flex items-center justify-center h-[84px]">
                <BoardPreview design={{ ...size, layout: drawn(layouts[s.key]) }} data={data} width={wide ? Math.min(140, Math.round(82 * size.width / size.height)) : Math.round(82 * size.width / size.height)} />
              </span>
              <span className="block text-sm font-semibold mt-2">{s.label}</span>
              <span className={cn('block text-xs', kind !== s.key && 'text-muted-foreground')}>{s.hint}</span>
            </button>
          ))}
        </div>
      </Field>
      {kind === 'menu' && menus.length > 1 && <Field label="Which menu"><Pick className="w-full" label="Which menu" value={menu?.id || ''} onChange={setMenuId} options={menus.map(m => ({ value: m.id, label: m.name }))} /></Field>}
      <Field label="Name"><input className={inputCls} value={name} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') go() }} maxLength={120} placeholder={start?.name || 'e.g. Lunch, left screen'} data-testid="new-board-name" /></Field>
      <WhosePick venues={venues} venueId={venueId} value={whose} onChange={setWhose} what="board" />
    </Modal>
  )
}
