// src/components/pos/PrintersSection.jsx
//
// Store tech > Printers (/pos/printers, migration 191): the venue's printers,
// how each one is, its tickets and a test print. A network printer (an
// address on the venue's network) is printed by the venue hub, a small
// program on a mini PC by the printers (hub/; installed, linked and watched
// on its own page, Store tech > Venue hub, HubSection.jsx). A USB printer
// plugged into the hub's own computer is printed by the hub too (migration
// 195: connection 'device', device_id = the hub, local_id = which of the
// printers it found). A printer plugged into a till, kitchen screen or kiosk
// is printed by that device's browser. Kitchen tickets go where the kitchen
// flow sends dishes: a Kitchen printer box in the Kitchen flow designer.
// Bills and receipts go to each device's receipt printer (its settings on
// Tills or Kiosks), or print in the device's own browser.

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Printer, RotateCcw, Usb, Check as Tick, Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Check, Chip, EmptyPage, ErrorNote, Field, Modal, Note, NumberBox, PageLink, Pick, Segmented, ViewOnly, inputCls } from '@/components/kit'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { usePermission } from '@/hooks/usePermission'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { Fold } from './shared'
import { TechPage } from './TechPage'
import { AskFirst, WindowFoot, useAtVenue, useLiveSetup, useSetupChanged } from './deviceParts'
import { DEVICE_WORDS, JOB_WORDS, agoWords, printerNow, printerPlace, printerUsers, printersSentence, testPrintWords } from '@shared/deviceWords.js'
import { deviceOnline, printerState, onHub, liveHubs } from '@shared/techBoard.js'

const KINDS = [
  { value: 'station', label: 'Kitchen and bar tickets' },
  { value: 'receipt', label: 'Receipts' },
]
// The commands the venue hub sends (pos_printers.language, migration 254).
const LANGUAGES = [
  { value: 'escpos', label: 'Epson and most others' },
  { value: 'star', label: 'Star' },
]
// A name that sounds like a Star printer (a USB printer the hub found).
const looksStar = name => /\bstar\b|\btsp ?\d|\bsp ?7\d\d|mc-?print/i.test(name || '')

// 'hub_usb' is the form's own word for connection 'device' + a venue hub.
const CONNECTIONS = [
  { value: 'hub', label: 'By network cable or Wi-Fi' },
  { value: 'hub_usb', label: 'Plugged into the venue hub' },
  { value: 'device', label: 'Plugged into a till or screen' },
]
const PLUG_KINDS = ['terminal', 'kds', 'kiosk']

/** The devices a printer can be plugged into (the hub has its own option). */
const plugDevices = setup => setup.devices.filter(d => !d.revoked_at && PLUG_KINDS.includes(d.kind))
/** The hub a new USB printer starts on: one that found USB printers, else the first. */
const defaultHub = hubs => (hubs.find(h => h.info?.local_printers?.length) || hubs[0])?.id || ''
/** The hub has been heard from in the last few minutes. */
export const hubOnline = d => deviceOnline(d)   // shared/techBoard.js
// How a printer reads, whether it is on a hub's computer and the hubs it can
// print through are Device status's rules too (28 Nov 2026):
// shared/techBoard.js printerState(), onHub(), liveHubs().
export { printerState, onHub, liveHubs }

export function PrinterModal({ venueId, setup, printer, preset, onClose }) {
  const atVenue = useAtVenue(venueId)
  const api = useApi()
  const changed = useSetupChanged(venueId)
  const hubs = liveHubs(setup)
  const startOnHub = printer ? onHub(printer, setup) : preset?.connection === 'hub_usb'
  const [start] = useState(() => ({
    name: printer?.name || preset?.name || '', kind: printer?.kind || 'station',
    connection: startOnHub ? 'hub_usb' : (printer?.connection || 'hub'),
    device_id: printer?.device_id || preset?.device_id || (startOnHub ? defaultHub(hubs) : ''),
    local_id: printer?.local_id || preset?.local_id || '',
    host: printer?.host || '', port: printer?.port ?? 9100, columns: printer?.columns ?? 42,
    language: printer?.language || (looksStar(preset?.name) ? 'star' : 'escpos'),
    impact: !!printer?.impact,
    backup_printer_id: printer?.backup_printer_id || '', is_active: printer ? printer.is_active : true,
  }))
  const [form, setForm] = useState(start)
  const set = patch => setForm(f => ({ ...f, ...patch }))
  const dirty = JSON.stringify(form) !== JSON.stringify(start)
  const onNetwork = form.connection === 'hub'
  const usb = form.connection === 'hub_usb'
  const hubId = usb ? (form.device_id && hubs.some(h => h.id === form.device_id) ? form.device_id : defaultHub(hubs)) : ''
  const bodyOf = (f, deviceId) => ({
    name: f.name.trim(), kind: f.kind, is_active: f.is_active,
    connection: f.connection === 'hub' ? 'hub' : 'device',
    host: f.connection === 'hub' ? (f.host.trim() || null) : null,
    device_id: f.connection === 'hub' ? null : deviceId || null,
    local_id: f.connection === 'hub_usb' ? f.local_id || null : null,
    port: f.port || 9100, columns: f.columns || 42, language: f.language, impact: f.impact,
    backup_printer_id: f.connection === 'device' ? null : (f.backup_printer_id || null),
  })
  const body = () => bodyOf(form, usb ? hubId : form.device_id)
  // Something to save: what would be sent isn't what the printer has. Not the same as `dirty`: a printer whose
  // hub was taken off is to move to the hub there is now with nothing touched in the form.
  const changes = !printer || JSON.stringify(body()) !== JSON.stringify(bodyOf(start, start.device_id))
  const movesHub = !!printer && usb && start.device_id && form.device_id === start.device_id && hubId && hubId !== start.device_id
  const save = useMutation({
    mutationFn: () => printer ? api.patch(`/pos/printers/${printer.id}`, body()) : api.post(`/pos/venues/${venueId}/printers`, body()),
    onSuccess: () => { changed(); onClose() },
  })
  const remove = useMutation({ mutationFn: () => api.delete(`/pos/printers/${printer.id}`), onSuccess: () => { changed(); onClose() } })
  useUnsavedWork(dirty && !save.isSuccess && !remove.isSuccess)
  const devices = plugDevices(setup)
  const why = !form.name.trim() ? 'Give the printer a name.' : usb && !(hubId && form.local_id) ? 'Pick which printer on the hub it is.' : !onNetwork && !usb && !form.device_id ? 'Pick what it is plugged into.' : null
  // Backups: printers the hub prints (network, or USB on a hub).
  const backups = setup.printers.filter(p => p.id !== printer?.id && (p.connection !== 'device' || onHub(p, setup)))
  const users = printer ? printerUsers(printer.id, setup) : []
  const busy = save.isPending || remove.isPending
  return (
    <Modal title={printer ? start.name + ' settings' : 'Add a printer' + atVenue} onClose={onClose} dirty={dirty}
      footer={(
        <WindowFoot label={printer ? 'Save changes' : 'Add the printer'} busy={save.isPending} disabled={!!why || busy || !changes} onSave={() => save.mutate()} onCancel={onClose}
          error={save.error} why={dirty || printer ? why : null} testid="printer-save" />
      )}>
      <ReadOnlyFieldset disabled={busy} className="space-y-4">
        <Field label="Name"><input className={inputCls} value={form.name} maxLength={60} onChange={e => set({ name: e.target.value })} placeholder="e.g. Grill printer" data-testid="printer-name" /></Field>
        <Field group label="It prints"><Segmented value={form.kind} options={KINDS} onChange={v => set({ kind: v })} /></Field>
        <Field label="How it is connected" hint={onNetwork ? 'The venue hub prints on it. You link the hub on the Venue hub page.' : undefined}>
          <Pick value={form.connection} label="How it is connected" options={CONNECTIONS} className="w-full" data-testid="printer-connection"
            onChange={v => set({ connection: v, ...(v === 'hub_usb' && !hubs.some(h => h.id === form.device_id) ? { device_id: defaultHub(hubs) } : {}) })} />
        </Field>
        {onNetwork && (
          <Field label="Its address on the network" hint="Four numbers with dots, on the page the printer prints as it starts. Ask whoever looks after the router to keep it the same.">
            <input className={inputCls} value={form.host} maxLength={120} onChange={e => set({ host: e.target.value })} placeholder="e.g. 192.168.1.50" inputMode="decimal" data-testid="printer-host" />
          </Field>
        )}
        {movesHub && <Note testid="printer-moves-hub">The hub it was plugged into has been taken off. Save changes to print through {hubs.find(h => h.id === hubId)?.name}.</Note>}
        {usb && <HubPrinterPick setup={setup} hubs={hubs} hubId={hubId} localId={form.local_id}
          selfId={printer?.id} onHub={id => set({ device_id: id, local_id: '' })} onPick={(id, name) => set({ local_id: id, ...(!form.name.trim() && name ? { name } : {}), ...(looksStar(name) ? { language: 'star' } : {}) })} />}
        {form.connection === 'device' && (
          <>
            <Field label="Plugged into" hint="By USB or Bluetooth, set up as that device's own printer. To print without asking each time, start Chrome there with --kiosk-printing.">
              <Pick className="w-full" value={form.device_id} onChange={v => set({ device_id: v })} label="Plugged into" data-testid="printer-device"
                options={[{ value: '', label: 'Pick a device' }, ...devices.map(d => ({ value: d.id, label: d.name + ' (' + DEVICE_WORDS[d.kind].one + ')' }))]} />
            </Field>
            {!devices.length && <Note>There is no till or kitchen screen here yet. Add it first, then its printer.</Note>}
            {setup.devices.find(d => d.id === form.device_id)?.kind === 'kiosk' && <Note tone="info">A kiosk's printer prints that kiosk's receipts only.</Note>}
          </>
        )}
        {(onNetwork || usb) && (
          <Field label="If it doesn't answer, print on">
            <Pick className="w-full" value={form.backup_printer_id} onChange={v => set({ backup_printer_id: v })} label="If it doesn't answer, print on"
              options={[{ value: '', label: 'Nothing else: the tickets wait' }, ...backups.map(p => ({ value: p.id, label: p.name }))]} />
          </Field>
        )}
        {printer && <Check label="In use" hint="Off: nothing prints on it, and its settings are kept." checked={form.is_active} onChange={v => set({ is_active: v })} />}
        <Fold id="printer-details" title="If the print looks wrong" says="Its make, the width of its paper, a printer with a ribbon.">
          {(onNetwork || usb) && (
            <Field group label="Its make" hint="Odd ! and B characters on every line, or a wrong £ sign, mean it is the other one. Star printers are the TSP, SP700 and mC-Print.">
              <Segmented value={form.language} options={LANGUAGES} onChange={v => set({ language: v })} testid="printer-language" />
            </Field>
          )}
          <Field label="Characters on a line" hint="42 for 80 mm paper (48 on some), 32 for 58 mm.">
            <NumberBox value={form.columns} min={24} max={64} onChange={v => set({ columns: v })} ariaLabel="Characters on a line" />
          </Field>
          <Check label="It prints with a ribbon" checked={form.impact} onChange={v => set({ impact: v })} testid="printer-impact"
            hint="Such as an Epson TM-U220 or a Star SP700. Logos and QR codes are left off, as it can't print pictures." />
          {onNetwork && <Field label="Port" hint="9100 on almost every printer."><NumberBox value={form.port} max={65535} min={1} onChange={v => set({ port: v })} ariaLabel="Port" /></Field>}
        </Fold>
        {printer && (
          <AskFirst label="Delete the printer" title={'Delete ' + start.name + '?'} yes="Yes, delete it" mutation={remove} disabled={busy} testid="printer-delete"
            text={(users.length ? users.join(' and ') + (users.length === 1 ? ' prints' : ' print') + ' on it, and will have no printer. ' : '') + 'Tickets still waiting for it won\'t print. To stop using it for a while, turn off In use instead.'} />
        )}
      </ReadOnlyFieldset>
    </Modal>
  )
}

/** Which hub, and which of the USB printers it found (from its last report). */
function HubPrinterPick({ setup, hubs, hubId, localId, selfId, onHub: pickHub, onPick }) {
  const hub = hubs.find(h => h.id === hubId)
  if (!hubs.length) return <Note>There is no venue hub here yet. Link one on the Venue hub page, then plug the printer into its mini PC.</Note>
  const found = hub?.info?.local_printers || []
  const missing = localId && !found.some(p => p.id === localId)
  const used = new Map(setup.printers.filter(p => p.id !== selfId && onHub(p, setup) && p.device_id === hubId).map(p => [p.local_id, p.name]))
  return (
    <>
      {hubs.length > 1 && (
        <Field label="Which hub">
          <Pick className="w-full" value={hubId} onChange={pickHub} label="Which hub" data-testid="printer-hub" options={hubs.map(h => ({ value: h.id, label: h.name }))} />
        </Field>
      )}
      <Field group label="Which printer" hint="Switch the printer on and plug it into the hub's mini PC. It shows here within a minute.">
        <div className="space-y-2" data-testid="hub-usb-printers">
          {!!found.length && (
            <div className="rounded-xl border divide-y overflow-hidden">
              {found.map(p => {
                const on = localId === p.id
                const more = [p.escpos === false ? 'may not be a receipt printer' : null, used.has(p.id) ? 'already set up as ' + used.get(p.id) : null].filter(Boolean).join(', ')
                return (
                  // kit-ok: a whole row that picks a printer
                  <button key={p.id} type="button" onClick={() => onPick(p.id, p.name)} data-testid="hub-usb-printer" aria-pressed={on}
                    className={cn('w-full text-left px-3 py-2 min-h-[52px] touch-manipulation flex items-center gap-3', on ? 'bg-foreground text-background' : 'bg-background hover:bg-muted')}>
                    <Usb className="w-4 h-4 shrink-0" />
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-medium break-words">{p.name}</span>
                      {(more || p.path) && <span className={cn('block text-xs break-words', !on && 'text-muted-foreground')}>{more || p.path}</span>}
                    </span>
                    {on && <Tick className="w-4 h-4 shrink-0" />}
                  </button>
                )
              })}
            </div>
          )}
          {!found.length && (
            <p className="text-sm text-muted-foreground">
              {hub?.info ? 'The hub hasn\'t found a printer plugged into it.' : 'The hub hasn\'t said yet. It does once a minute when it is running.'}
            </p>
          )}
          {missing && <p className="text-sm text-amber-800" data-testid="hub-usb-missing">The printer picked here before isn't plugged in now ({localId}).</p>}
        </div>
      </Field>
    </>
  )
}

/**
 * A printer's tickets of the last day, with Print again for those that didn't
 * print, and a test print (POST /pos/print-designs/:id/test-print, on the
 * design this printer's tickets use here) that says whether it came out.
 */
function TicketsModal({ venueId, setup, printer, canManage, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const [testId, setTestId] = useState(null)
  const key = ['pos-print-jobs', venueId]
  const jobs = useQuery({
    queryKey: key,
    queryFn: () => api.get(`/pos/venues/${venueId}/print-jobs`),
    refetchInterval: q => (testId && !['printed', 'failed', 'cancelled'].includes(q.state.data?.find(j => j.id === testId)?.status) ? 2000 : 5000),
  })
  const refresh = () => { qc.invalidateQueries({ queryKey: key }); qc.invalidateQueries({ queryKey: ['pos-setup', venueId] }) }
  const again = useMutation({ mutationFn: id => api.post(`/pos/print-jobs/${id}/again`, {}), onSuccess: refresh })
  const kind = printer.kind === 'receipt' ? 'receipt' : 'kitchen'
  const designs = useQuery({ queryKey: ['print-designs', venueId], queryFn: () => api.get('/pos/print-designs?venue_id=' + venueId), enabled: canManage })
  const uses = designs.data?.uses || {}
  const designId = uses.venue?.[kind] || uses.company?.[kind] || (designs.data?.designs || []).find(d => d.kind === kind)?.id
  const test = useMutation({
    mutationFn: () => api.post(`/pos/print-designs/${designId}/test-print`, { printer_id: printer.id }),
    onSuccess: job => { setTestId(job.id); refresh() },
  })
  const list = (jobs.data || []).filter(j => j.printer_id === printer.id).slice(0, 40)
  const [words, tone] = testId ? testPrintWords(list.find(j => j.id === testId), printer.name, printerNow(setup.printers.find(p => p.id === printer.id) || printer, setup)) : []
  const now = Math.max(Date.now(), jobs.dataUpdatedAt)
  return (
    <Modal title={'Tickets on ' + printer.name} onClose={onClose} dirty={false}
      footer={<>
        {canManage && designId && printer.is_active && <Btn busy={test.isPending} onClick={() => test.mutate()} data-testid="printer-test"><Printer className="w-4 h-4" /> Print a test</Btn>}
        <Btn onClick={onClose}>Close</Btn>
      </>}>
      {test.error && <ErrorNote error={test.error} />}
      {words && <Note tone={tone} testid="printer-test-result">{words}</Note>}
      {canManage && designs.data && !designId && (
        <p className="text-sm text-muted-foreground">To print a test, make a {kind === 'receipt' ? 'receipt' : 'kitchen ticket'} design first, on <Link to="/pos/print-designs" className="font-medium text-primary underline">Receipt &amp; ticket designer</Link>.</p>
      )}
      {jobs.isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
      {jobs.error && !jobs.data && <ErrorNote error={jobs.error} />}
      {jobs.data && !list.length && <p className="text-sm text-muted-foreground">Nothing has been sent to it lately.</p>}
      <ErrorNote error={again.error} />
      {!!list.length && (
        <div className="rounded-xl border divide-y" data-testid="printer-tickets">
          {list.map(j => {
            const [word, how] = JOB_WORDS[j.status] || [j.status, 'plain']
            return (
              <div key={j.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
                <div className="flex-1 min-w-[12rem]">
                  <p className="text-sm font-medium break-words">{j.title || (j.kind === 'receipt' ? 'Receipt' : 'Ticket')}</p>
                  <p className="text-xs text-muted-foreground">Sent {agoWords(j.created_at, now)}{j.error ? '. ' + j.error : ''}</p>
                </div>
                <Chip tone={how}>{word}</Chip>
                {canManage && ['failed', 'cancelled'].includes(j.status) && (
                  <Btn onClick={() => again.mutate(j.id)} busy={again.isPending && again.variables === j.id} disabled={again.isPending} data-testid="print-again"><RotateCcw className="w-4 h-4" /> Print again</Btn>
                )}
              </div>
            )
          })}
        </div>
      )}
    </Modal>
  )
}

function Printers({ venueId, setup: read, canManage }) {
  const { setup, now } = useLiveSetup(venueId, read)
  const perm = usePermission('pos_setup')
  const [editing, setEditing] = useState(null)
  const [tickets, setTickets] = useState(null)
  const hubs = liveHubs(setup)
  const printers = setup.printers
  const byHub = printers.some(p => p.is_active && p.connection !== 'device')
  const add = canManage && <Btn kind="main" onClick={() => setEditing('new')} data-testid="printer-add"><Plus className="w-4 h-4" /> Add a printer</Btn>
  return (
    <TechPage says={printersSentence(printers, setup, now)} readOnly /* View reads the tickets too; Settings is off for it */
      tools={<><ViewOnly perm={perm} />{!!printers.length && add}</>}>
      {!printers.length ? (
        <EmptyPage icon={Printer} title="No printers here yet" text="Add the printers in the kitchen, at the bar and at the tills. A till with no printer prints its receipts through its own browser.">{add}</EmptyPage>
      ) : (
        <div className="rounded-xl border bg-background divide-y overflow-hidden">
          {printers.map(p => {
            const st = printerNow(p, setup, now)
            const jobs = p.jobs || { waiting: 0, failed: 0 }
            const backup = p.backup_printer_id && printers.find(x => x.id === p.backup_printer_id)?.name
            return (
              <div key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3" data-testid="printer-row">
                <div className="flex-1 min-w-[15rem]">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="text-base font-semibold break-words min-w-0">{p.name}</span> <Chip tone={st.tone} testid="printer-state">{st.word}</Chip></p>
                  <p className="text-sm text-muted-foreground">{p.kind === 'receipt' ? 'Receipts' : 'Kitchen and bar tickets'}, {printerPlace(p, setup)}.{backup ? ' If it doesn\'t answer, ' + backup + ' prints.' : ''}</p>
                  {st.todo ? <p className="text-sm mt-1">{st.todo}</p> : <p className="text-sm text-muted-foreground">{st.says}</p>}
                  {(jobs.waiting > 0 || jobs.failed > 0) && (
                    <p className="text-sm font-medium" data-testid="printer-jobs">
                      {jobs.waiting > 0 && <span className="text-amber-800">{jobs.waiting} waiting to print. </span>}
                      {jobs.failed > 0 && <span className="text-red-700">{jobs.failed} didn&apos;t print today.</span>}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Btn onClick={() => setTickets(p)} title={'Tickets on ' + p.name} data-testid="printer-tickets-open">{canManage && p.is_active ? 'Tickets and test print' : 'Tickets'}</Btn>
                  <Btn onClick={() => setEditing(p)} disabled={!canManage} title={'Settings for ' + p.name} data-testid="printer-settings">Settings</Btn>
                </div>
              </div>
            )
          })}
        </div>
      )}
      <PageLink to="/pos/printing" title="What prints where" label="Open">Which printer the receipts and kitchen tickets come out of, and with which design.</PageLink>
      <PageLink to="/pos/hub" testId="printers-hub-link" title="Venue hub" label="Open">
        {hubs.length ? (hubs.length === 1 ? hubs[0].name + ' prints' : 'The venue hubs print') + ' on the network printers here.' : byHub ? 'Printers on the network can\'t print until there is one here.' : 'You need one for printers on the network.'}
      </PageLink>
      {editing && <PrinterModal key={editing.id || 'new'} venueId={venueId} setup={setup} printer={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {tickets && <TicketsModal venueId={venueId} setup={setup} printer={tickets} canManage={canManage} onClose={() => setTickets(null)} />}
    </TechPage>
  )
}

export default function PrintersSection(props) {
  return <Printers key={props.venueId} {...props} />
}
