// One station's own page in the office (?tab=stations&station=): what it is
// for, a picture, its kit, always and never, and beside it everything done
// there. A draft until Save changes, with Undo, as a process is
// (WorkEditor.jsx). Someone who can't change it reads StationFacts.
//
// API: GET and PUT /work/stations/:id (the whole page, with its version).

import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus, Printer, Trash2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { DesignerBar, freshCopy, useUndo } from '@/components/layout/designer'
import { Btn, ErrorNote, Field, IconBtn, Note, PageHeader, Section, SortableRows, inputCls } from '@/components/kit'
import { PicturePick } from '@/components/media/PicturePick'
import { sameValue } from '@shared/editHistory.js'
import { PAGE_LIMITS as MOST } from '@shared/work/book.js'
import { printStation } from './paper'
import { DoneHere, StationFacts } from './StationFacts'

// Each line has an id of this page's own, to drag it by; the server keeps none.
const draftOf = p => ({
  about: p.about, picture: p.picture, kit: p.kit.map((k, i) => ({ id: 'k' + i, ...k })),
  always: p.always.map((text, i) => ({ id: 'a' + i, text })), never: p.never.map((text, i) => ({ id: 'n' + i, text })),
})
const textsOf = rows => rows.map(r => r.text.trim()).filter(Boolean)
const bodyOf = d => ({ about: d.about.trim(), picture: d.picture, kit: d.kit.map(k => ({ name: k.name.trim(), note: k.note.trim() })).filter(k => k.name || k.note), always: textsOf(d.always), never: textsOf(d.never) })

let n = 0
const newRow = row => ({ id: 'new-' + ++n, ...row })

/** what: "Always" or "Never", which each box is called by with its number. */
function Lines({ what, rows, onChange, canAdd, placeholder, testid }) {
  const last = rows.at(-1)
  return (
    <div className="space-y-3" data-testid={testid}>
      {!!rows.length && (
        <SortableRows items={rows} onReorder={ids => onChange(ids.map(id => rows.find(r => r.id === id)))} renderItem={r => (
          <div className="flex items-center gap-2">
            <input value={r.text} onChange={e => onChange(rows.map(x => (x.id === r.id ? { ...x, text: e.target.value } : x)))} maxLength={MOST.rule} placeholder={placeholder} aria-label={what + ', line ' + (rows.indexOf(r) + 1)}
              autoFocus={r === last && r.id.startsWith('new-') && !r.text} className={inputCls} />
            <IconBtn icon={Trash2} danger label={'Take line ' + (rows.indexOf(r) + 1) + ' off ' + what} onClick={() => onChange(rows.filter(x => x.id !== r.id))} />
          </div>
        )} />
      )}
      <Btn onClick={() => onChange([...rows, newRow({ text: '' })])} disabled={!canAdd}><Plus className="w-4 h-4" /> Add a line</Btn>
    </div>
  )
}

export default function StationPage({ id, perm, onClose, onOpen }) {
  const api = useApi()
  const qc = useQueryClient()
  const { canManage } = perm
  const key = ['work', 'station', id]
  const { data, error } = useQuery({ queryKey: key, queryFn: () => api.get('/work/stations/' + id) })
  const [draft, setDraft] = useState(null)
  const [base, setBase] = useState(null)
  const [others, setOthers] = useState(false)
  const [holdPrint, setHoldPrint] = useState(false)
  const version = useRef(null)
  const history = useUndo(draft, setDraft, { key: id, off: !canManage })
  const now = useRef(draft)
  now.current = draft

  // The server's copy, first and whenever it comes back changed.
  useEffect(() => {
    if (!data) return
    const fresh = draftOf(data.page)
    version.current = data.version
    if (!base) { setBase(fresh); setDraft(fresh); return }
    const how = freshCopy({ base, draft: now.current, fresh })
    if (how === 'same') return
    setBase(fresh)
    setOthers(how === 'theirs')
    if (how === 'take') history.takeIn({ draft: now.current, fresh }, () => setDraft(fresh))
  }, [data]) // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = !!draft && !!base && !sameValue(draft, base)
  useUnsavedWork(dirty)
  useEffect(() => { if (!dirty) setHoldPrint(false) }, [dirty])
  const save = useMutation({
    mutationFn: sent => api.put('/work/stations/' + id, { ...bodyOf(sent), version: version.current }),
    onSuccess: (res, sent) => {
      version.current = res.version
      const fresh = draftOf(res.page)
      // Changed while it was being saved: what is on screen stays, still to save.
      if (now.current === sent) history.quietly(() => setDraft(fresh))
      setBase(fresh)
      setOthers(false)
      qc.setQueryData(key, res)
      qc.invalidateQueries({ queryKey: ['work', 'stations'] })
    },
    onError: e => { if (e.body?.code === 'stale') qc.invalidateQueries({ queryKey: key }) },
  })

  if (error && !data) return <div className="h-full flex flex-col"><PageHeader title="Stations"><Btn onClick={onClose}>Back to the stations</Btn></PageHeader><div className="px-6"><ErrorNote error={error} /></div></div>
  if (!data || !draft) return <div className="p-6"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" /></div>

  const set = patch => setDraft(d => ({ ...d, ...patch }))
  const patchKit = (k, patch) => set({ kit: draft.kit.map(x => (x.id === k.id ? { ...x, ...patch } : x)) })
  const noName = draft.kit.some(k => !k.name.trim() && k.note.trim())

  return (
    <div className="h-full flex flex-col overflow-hidden" data-testid="station-page">
      <DesignerBar name={data.station.name} back="Stations" onBack={onClose} dirty={dirty} history={history} save={save} saveOff={noName} saveTestid="station-save"
        onSave={() => save.mutate(draft)} onDiscard={() => { setDraft(base); setOthers(false) }} others={others ? 'this station\'s page' : null} perm={perm}>
        <IconBtn icon={Printer} label="Print this page" onClick={() => (dirty ? setHoldPrint(true) : printStation(data))} data-testid="station-print" />
      </DesignerBar>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-[76rem] space-y-4">
          {holdPrint && dirty && <Note testid="station-print-hold">Save your changes first. Paper shows what is saved, as the phones do.</Note>}
          {!canManage ? <div className="max-w-3xl"><StationFacts data={data} onOpen={onOpen} /></div> : (
            <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] items-start">
              <div className="space-y-4">
                <Section title="What it is for" hint="What someone new at this station reads first, on the phone or on paper.">
                  <Field label="In a sentence or two">
                    <textarea value={draft.about} onChange={e => set({ about: e.target.value })} rows={3} maxLength={MOST.about} placeholder="Everything that is fried is cooked and drained here." className={inputCls + ' h-auto min-h-[90px] py-2'} data-testid="station-about" />
                  </Field>
                  <Field group label="Picture">
                    <div className="flex items-center gap-3">
                      <PicturePick url={draft.picture} onChange={picture => set({ picture: picture || null })} scope="recipes" label="picture of this station" testId="station-picture" />
                      <p className="text-sm text-muted-foreground">How it looks when it is ready for work.</p>
                    </div>
                  </Field>
                </Section>
                <Section title="What you need here" hint="The tools, and what each is for, such as a red board for raw meat only.">
                  {!!draft.kit.length && (
                    <SortableRows items={draft.kit} onReorder={ids => set({ kit: ids.map(i => draft.kit.find(k => k.id === i)) })} renderItem={k => (
                      <div className="flex items-center gap-2" data-testid="station-tool">
                        <input value={k.name} onChange={e => patchKit(k, { name: e.target.value })} maxLength={MOST.kitName} placeholder="Tool, with its colour" aria-label="Tool" autoFocus={k.id.startsWith('new-') && !k.name && !k.note && k === draft.kit.at(-1)} className={inputCls + ' flex-1 min-w-0'} />
                        <input value={k.note} onChange={e => patchKit(k, { note: e.target.value })} maxLength={MOST.kitNote} placeholder="What it is for" aria-label={'What ' + (k.name || 'the tool') + ' is for'} className={inputCls + ' flex-1 min-w-0'} />
                        <IconBtn icon={Trash2} danger label={'Take ' + (k.name || 'it') + ' off the list'} onClick={() => set({ kit: draft.kit.filter(x => x.id !== k.id) })} />
                      </div>
                    )} />
                  )}
                  {noName && <p className="text-sm text-amber-800">Give every tool a name first.</p>}
                  <Btn onClick={() => set({ kit: [...draft.kit, newRow({ name: '', note: '' })] })} disabled={draft.kit.length >= MOST.kit} data-testid="station-add-tool"><Plus className="w-4 h-4" /> Add a tool</Btn>
                </Section>
                <Section title="Always" hint="What holds for everything done here, whatever the dish.">
                  <Lines what="Always" rows={draft.always} onChange={always => set({ always })} canAdd={draft.always.length < MOST.rules} placeholder="Drain before you salt" testid="station-always" />
                </Section>
                <Section title="Never">
                  <Lines what="Never" rows={draft.never} onChange={never => set({ never })} canAdd={draft.never.length < MOST.rules} placeholder="Leave the fryer alone while it is on" testid="station-never" />
                </Section>
              </div>
              <DoneHere here={data.here} onOpen={onOpen} />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
