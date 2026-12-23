// Editor for the Tabs block: the tab list (name, optional link anchor,
// drag to reorder, add, remove) and how the tab strip looks. What goes in
// each tab is edited on the canvas: pick a tab there and add blocks to it.

import { Plus } from 'lucide-react'
import { Btn, ConfirmDelete, Field, SortableRows } from '@/components/kit'
import { blocks } from '../builderWords'
import { sanitizeAnchorId } from '../blockRegistry'
import { Box, Choice, ColourRow, Fold } from './parts'

const MAX_TABS = 10

export function TabsEditor({ data, onChange }) {
  const tabs = Array.isArray(data.tabs) ? data.tabs : []
  const set = (k) => (v) => onChange({ ...data, [k]: v })

  const patchTab = (id, patch) => set('tabs')(tabs.map(t => (t.id === id ? { ...t, ...patch } : t)))
  const addTab = () => set('tabs')([...tabs, { id: crypto.randomUUID(), label: `Tab ${tabs.length + 1}`, anchor: '', blocks: [] }])
  const removeTab = (id) => set('tabs')(tabs.filter(t => t.id !== id))
  const reorder = (ids) => set('tabs')(ids.map(id => tabs.find(t => t.id === id)).filter(Boolean))

  return (
    <div className="space-y-4">
      <Field group label="Tabs" hint="To put blocks behind a tab, tap the tab on the page and add them there.">
        <div className="space-y-2">
          <SortableRows items={tabs} onReorder={reorder} renderItem={t => {
            const count = (t.blocks || []).length
            return (
              <div className="py-1 space-y-1">
                <Box name="Tab name" value={t.label} onChange={v => patchTab(t.id, { label: v })} />
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="text-sm text-muted-foreground">{count ? blocks(count) : 'Empty'}</span>
                  {tabs.length > 1 && (
                    <ConfirmDelete label={'Take off ' + (t.label || 'this tab')} confirmLabel={count ? 'Yes, and its ' + blocks(count) : 'Yes, take it off'}
                      onConfirm={() => removeTab(t.id)} />
                  )}
                </div>
              </div>
            )
          }} />
          <Btn busy={false} onClick={addTab} disabled={tabs.length >= MAX_TABS}><Plus className="w-4 h-4" /> Add a tab</Btn>
        </div>
      </Field>

      <Choice label="How the tabs look" value={data.style || 'underline'} onChange={set('style')}
        options={[['underline', 'Underlined'], ['pills', 'Rounded'], ['boxed', 'Boxed']]} />
      <Choice label="Where they sit" value={data.align || 'center'} onChange={set('align')}
        options={[['left', 'Left'], ['center', 'Middle'], ['stretch', 'Full width']]} />
      <Choice label="On phones" hint="Tabs in a row can be moved sideways. Opening sections show each tab's name, one under the other."
        value={data.mobile || 'tabs'} onChange={set('mobile')}
        options={[['tabs', 'Tabs in a row'], ['accordion', 'Opening sections']]} />

      <div>
        <Fold id="tabs-colour" title="Colour of the open tab" says={data.active_colour ? 'Its own.' : 'Your main colour.'}>
          <ColourRow label="Colour" none="Main colour" value={data.active_colour || ''} onChange={set('active_colour')} />
        </Fold>
        <Fold id="tabs-links" title="Links to a tab" says="A name for each tab, so a link can open it.">
          {tabs.map((t, i) => (
            <Field key={t.id} label={t.label || 'Tab ' + (i + 1)} hint={t.anchor ? 'A link to #' + t.anchor + ' opens it.' : null}>
              <Box name={'Name in the link for ' + (t.label || 'tab ' + (i + 1))} placeholder="Such as lunch" value={t.anchor}
                onChange={v => patchTab(t.id, { anchor: sanitizeAnchorId(v) })} />
            </Field>
          ))}
        </Fold>
      </div>
    </div>
  )
}
